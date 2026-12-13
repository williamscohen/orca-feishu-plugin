// Safe extraction of local files from one assistant reply.
//
// Only explicit Markdown links to an absolute local path are considered:
// `[label](/abs/path.ext)` or `[label](file:///abs/path.ext)`. Image syntax,
// remote URLs, other schemes, relative targets, bare paths, fenced code blocks
// and inline code are ignored. Accepted files must survive the shared outbound
// guard chain (denied paths, realpath inside an allowed root, sensitive path
// segments, a document/text/code extension, a regular file, 1 B–20 MiB, one
// bounded read through one handle). A rejected link never blocks the reply: it
// becomes a short notice that never repeats the local path.
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { extname } from 'node:path'
import {
  defaultOutboundImageRoots,
  isDeniedOutboundPath,
  isInsideRoot,
  localPathOf,
  normalizeRefKey,
  positive,
  tidyText
} from './outbound-image'

/** At most this many files are uploaded from one reply. */
export const OUTBOUND_MAX_FILES = 3
/** One outbound file larger than this is refused. */
export const OUTBOUND_MAX_FILE_BYTES = 20 * 1024 * 1024
/** The rendered-name limit; the stored path is never affected. */
export const OUTBOUND_FILE_NAME_MAX = 120

/**
 * Documents, reports, text, code and export bundles are allowed. Executables,
 * installers, secrets and anything not listed here are refused.
 */
export const OUTBOUND_FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.txt', '.md', '.markdown', '.log', '.json', '.jsonl', '.yaml', '.yml',
  '.csv', '.tsv', '.xml', '.html', '.htm', '.css', '.toml', '.ini', '.sql',
  '.diff', '.patch', '.ts', '.tsx', '.js', '.jsx', '.py', '.go', '.rs',
  '.java', '.c', '.cpp', '.h', '.pdf', '.doc', '.docx', '.xls', '.xlsx',
  '.ppt', '.pptx', '.rtf', '.odt', '.ods', '.svg', '.zip', '.gz', '.tgz', '.tar'
])

/** Directory segments that must never be read from, wherever they appear. */
const DENIED_SEGMENTS = new Set(['.git', '.ssh', '.aws', '.gnupg', '.kube'])
/** Credential-like extensions and well-known key file names. */
const DENIED_EXTENSIONS = new Set(['.pem', '.key', '.p12', '.pfx', '.jks', '.kdbx'])
const DENIED_FILE_NAMES = new Set(['id_rsa', 'id_ed25519'])

export interface LocalFileRef {
  /** The whole `[label](target)` occurrence. */
  raw: string
  label: string
  /** A local absolute path (after `file://` conversion). */
  path: string
  /** Offsets of `raw` in the original reply, so only this occurrence changes. */
  start: number
  end: number
}

export type OutboundFileRejectReason =
  | 'not-absolute'
  | 'denied-path'
  | 'outside-root'
  | 'sensitive'
  | 'extension'
  | 'missing'
  | 'not-file'
  | 'empty'
  | 'too-large'

const REJECT_TEXT: Record<OutboundFileRejectReason, string> = {
  'not-absolute': '仅支持本地绝对路径',
  'denied-path': '该路径类型不允许读取',
  'outside-root': '路径不在允许的临时或 Orca 会话目录内',
  sensitive: '该路径包含敏感目录或凭据文件',
  extension: '不支持的文件类型',
  missing: '文件不存在',
  'not-file': '不是普通文件',
  empty: '文件为空',
  'too-large': '文件超过 20 MB'
}

export interface OutboundFileOptions {
  allowedRoots?: readonly string[]
  rootsProvider?: () => Promise<readonly string[]>
  maxFiles?: number
  maxBytes?: number
  env?: Record<string, string | undefined>
}

export interface OutboundFile {
  source: Buffer
  fileName: string
}

export interface OutboundFileCollection {
  /** The reply text with accepted markers removed and rejected ones annotated. */
  text: string
  files: OutboundFile[]
}

/** The one bridge dependency outbound files expose. */
export interface OutboundFilePort {
  collect(text: string): Promise<OutboundFileCollection>
}

// `(?<!!)` excludes image syntax; a label cannot span a line break.
const MARKDOWN_LINK = /(?<!!)\[([^\]\r\n]*)\]\(([^)\r\n]+)\)/g

/**
 * Replaces every character inside a fenced code block or inline code span with
 * a space, preserving length and newlines. Link extraction runs on this mask,
 * so code samples never upload a file, while `match.index` still maps back to
 * the original text.
 */
export function maskCodeSpans(text: string): string {
  const masked = text.split('')
  const blank = (start: number, end: number): void => {
    for (let index = start; index < end && index < masked.length; index += 1) {
      if (masked[index] !== '\n' && masked[index] !== '\r') masked[index] = ' '
    }
  }
  const ranges: Array<[number, number]> = []
  let offset = 0
  let fence: { char: string; length: number; start: number } | null = null
  for (const line of text.split('\n')) {
    const end = offset + line.length
    const match = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (!fence) {
      if (match) fence = { char: match[1]![0]!, length: match[1]!.length, start: offset }
    } else if (match && match[1]![0] === fence.char && match[1]!.length >= fence.length) {
      ranges.push([fence.start, end])
      fence = null
    }
    offset = end + 1
  }
  if (fence) ranges.push([fence.start, text.length])
  for (const [start, end] of ranges) blank(start, end)

  // Inline code only outside the fences that were just blanked.
  const withoutFences = masked.join('')
  for (const match of withoutFences.matchAll(/(`+)[\s\S]*?\1/g)) {
    const start = match.index ?? 0
    blank(start, start + match[0].length)
  }
  return masked.join('')
}

/** Extracts every explicit local absolute file link, in order. */
export function extractLocalFileRefs(text: string): LocalFileRef[] {
  const masked = maskCodeSpans(text)
  const out: LocalFileRef[] = []
  for (const match of masked.matchAll(MARKDOWN_LINK)) {
    const start = match.index ?? 0
    // The mask preserves offsets; slice the original so the raw marker is
    // exact even if the masked copy differs (it never does outside code).
    const raw = text.slice(start, start + match[0].length)
    const label = match[1] ?? ''
    const target = match[2] ?? ''
    const path = localPathOf(target)
    // `localPathOf` returns remote/relative targets too; only absolute local
    // paths are candidates. Everything else stays exactly as written.
    if (!path || !isAbsoluteLocal(path)) continue
    out.push({ raw, label, path, start, end: start + match[0].length })
  }
  return out
}

function isAbsoluteLocal(path: string): boolean {
  if (/^[a-zA-Z]:[\\/]/.test(path)) return true
  return path.startsWith('/') || path.startsWith('\\\\') || path.startsWith('//')
}

/** Sensitive directories and credential file names, checked on the real path. */
export function isSensitiveOutboundPath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/')
  const segments = normalized.split('/').filter(Boolean)
  for (const segment of segments) {
    if (DENIED_SEGMENTS.has(segment.toLowerCase())) return true
  }
  const base = (segments[segments.length - 1] ?? '').toLowerCase()
  if (!base) return true
  if (base === '.env' || base.startsWith('.env.')) return true
  if (DENIED_FILE_NAMES.has(base)) return true
  return DENIED_EXTENSIONS.has(extname(base))
}

/** A render-time file name: basename only, no controls/bidi, bounded length. */
export function safeOutboundFileName(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  const base = normalized.slice(normalized.lastIndexOf('/') + 1)
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
  return cleaned.slice(0, OUTBOUND_FILE_NAME_MAX) || 'file'
}

export type ValidateFileResult =
  | { ok: true; path: string; buffer: Buffer; fileName: string }
  | { ok: false; reason: OutboundFileRejectReason }

/**
 * Runs every outbound file guard for one candidate path. The order matters:
 * cheap shape checks, then `realpath`, then the sensitive/root/extension
 * checks on the resolved target, and finally one bounded read.
 */
export async function validateOutboundFile(
  path: string,
  options: { allowedRoots: readonly string[]; maxBytes?: number }
): Promise<ValidateFileResult> {
  if (!isAbsoluteLocal(path)) return { ok: false, reason: 'not-absolute' }
  if (isDeniedOutboundPath(path)) return { ok: false, reason: 'denied-path' }
  let resolved: string
  try {
    resolved = await realpath(path)
  } catch {
    return { ok: false, reason: 'missing' }
  }
  if (isDeniedOutboundPath(resolved)) return { ok: false, reason: 'denied-path' }
  if (isSensitiveOutboundPath(resolved)) return { ok: false, reason: 'sensitive' }
  const roots = await Promise.all(
    options.allowedRoots.map(async (root) => {
      try {
        return await realpath(root)
      } catch {
        return root
      }
    })
  )
  if (!roots.some((root) => isInsideRoot(root, resolved))) {
    return { ok: false, reason: 'outside-root' }
  }
  const fileName = safeOutboundFileName(resolved)
  const extension = extname(fileName).toLowerCase()
  if (!OUTBOUND_FILE_EXTENSIONS.has(extension)) {
    return { ok: false, reason: 'extension' }
  }
  const maxBytes = options.maxBytes ?? OUTBOUND_MAX_FILE_BYTES
  let handle
  try {
    // O_NOFOLLOW is absent on Windows (see outbound-image.ts). The canonical
    // `realpath` result is what gets opened, and the open handle's `fstat`
    // decides what may be read; there is no separate `lstat` fallback.
    const flags =
      process.platform === 'win32'
        ? 'r'
        : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    handle = await open(resolved, flags)
  } catch {
    return { ok: false, reason: 'missing' }
  }
  try {
    const info = await handle.stat()
    if (!info.isFile()) return { ok: false, reason: 'not-file' }
    if (info.size <= 0) return { ok: false, reason: 'empty' }
    if (info.size > maxBytes) return { ok: false, reason: 'too-large' }
    const buffer = Buffer.alloc(Math.min(info.size + 1, maxBytes + 1))
    let total = 0
    while (total < buffer.length) {
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, total)
      if (bytesRead === 0) break
      total += bytesRead
    }
    if (total > maxBytes) return { ok: false, reason: 'too-large' }
    return { ok: true, path: resolved, buffer: buffer.subarray(0, total), fileName }
  } catch {
    return { ok: false, reason: 'missing' }
  } finally {
    await handle.close().catch(() => undefined)
  }
}

/**
 * Collects local files in one reply and rewrites the text so no accepted local
 * path remains. Rejected links become a notice with a reason but never repeat
 * the path.
 */
export class OutboundFileCollector implements OutboundFilePort {
  private readonly roots: readonly string[] | null
  private readonly rootsProvider: () => Promise<readonly string[]>
  private readonly maxFiles: number
  private readonly maxBytes: number

  constructor(options: OutboundFileOptions = {}) {
    this.roots = options.allowedRoots ?? null
    const env = options.env ?? process.env
    this.rootsProvider =
      options.rootsProvider ?? (() => defaultOutboundImageRoots(env))
    this.maxFiles = positive(options.maxFiles, OUTBOUND_MAX_FILES)
    this.maxBytes = positive(options.maxBytes, OUTBOUND_MAX_FILE_BYTES)
  }

  async collect(input: string): Promise<OutboundFileCollection> {
    const source = typeof input === 'string' ? input : ''
    const refs = extractLocalFileRefs(source)
    if (refs.length === 0) return { text: source, files: [] }
    const groups = new Map<string, LocalFileRef[]>()
    for (const ref of refs) {
      const key = normalizeRefKey(ref.path)
      const group = groups.get(key)
      if (group) group.push(ref)
      else groups.set(key, [ref])
    }
    const files: OutboundFile[] = []
    const uploaded = new Set<string>()
    const roots = this.roots ?? (await this.rootsProvider())
    // Replace by offset, not by `raw` text: an identical-looking link inside a
    // code block is not a ref at all, and must survive untouched.
    const edits: Array<{ start: number; end: number; replacement: string }> = []
    const strip = (group: readonly LocalFileRef[], replacement: string): void => {
      for (const ref of group) edits.push({ start: ref.start, end: ref.end, replacement })
    }
    for (const group of groups.values()) {
      if (files.length >= this.maxFiles) {
        strip(group, this.notice(group[0]!, `文件数量超过 ${this.maxFiles} 个，已省略`))
        continue
      }
      const result = await validateOutboundFile(group[0]!.path, {
        allowedRoots: roots,
        maxBytes: this.maxBytes
      })
      if (!result.ok) {
        strip(group, this.notice(group[0]!, REJECT_TEXT[result.reason]))
        continue
      }
      if (!uploaded.has(result.path)) {
        uploaded.add(result.path)
        files.push({ source: result.buffer, fileName: result.fileName })
      }
      strip(group, '')
    }
    let text = source
    edits.sort((left, right) => right.start - left.start)
    for (const edit of edits) {
      text = text.slice(0, edit.start) + edit.replacement + text.slice(edit.end)
    }
    return { text: tidyText(text), files }
  }

  private notice(ref: LocalFileRef, reason: string): string {
    // A label is shown only when it carries no path separator or drive-like
    // token; otherwise the notice stays generic so nothing local leaks.
    const label = ref.label.trim()
    const showLabel =
      label !== '' &&
      !/[\\/]/.test(label) &&
      !/^[a-zA-Z]:/.test(label) &&
      !label.includes('..') &&
      label.length <= 40
    return showLabel
      ? `[文件：${label}]（未发送：${reason}）`
      : `[文件]（未发送：${reason}）`
  }
}
