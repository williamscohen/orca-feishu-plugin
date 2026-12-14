// Safe extraction of local images from one assistant reply.
//
// Only explicit Markdown image syntax with an absolute local path is
// considered: `![alt](/abs/path.png)` or `![alt](file:///abs/path.png)`.
// Bare paths, remote http(s) URLs and every other scheme are left exactly as
// written. Accepted files must survive the whole guard chain: no UNC/device or
// system virtual paths, `realpath` (symlink escape), an allowed root, a regular
// file, a whitelisted extension, 1 B–10 MiB, and a real PNG/JPEG/GIF/WebP magic
// number. A rejected image never blocks the reply: its Markdown is replaced by
// a short readable notice and the rest of the text is still delivered.
import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { maskCodeSpans } from './code-mask'
import { fileURLToPath } from 'node:url'
import { detectImageMagic, MEDIA_MAX_IMAGE_BYTES, type ImageKind } from './media'

/** At most this many images are uploaded from one reply. */
export const OUTBOUND_MAX_IMAGES = 4
const ALLOWED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])

export interface LocalImageRef {
  /** The whole `![alt](target)` occurrence. */
  raw: string
  alt: string
  /** A local absolute path (after `file://` conversion). */
  path: string
  /** Offsets of `raw` in the original reply, so only this occurrence changes. */
  start: number
  end: number
}

export type OutboundRejectReason =
  | 'not-local'
  | 'denied-path'
  | 'not-absolute'
  | 'outside-root'
  | 'missing'
  | 'not-file'
  | 'empty'
  | 'too-large'
  | 'extension'
  | 'magic'

const REJECT_TEXT: Record<OutboundRejectReason, string> = {
  'not-local': '仅支持本地绝对路径',
  'denied-path': '该路径类型不允许读取',
  'not-absolute': '仅支持本地绝对路径',
  'outside-root': '路径不在允许的临时或 Orca 会话目录内',
  missing: '文件不存在',
  'not-file': '不是普通文件',
  empty: '文件为空',
  'too-large': '文件超过 10 MB',
  extension: '仅支持 png/jpg/jpeg/webp/gif',
  magic: '文件内容不是受支持的图片'
}

export interface OutboundImageOptions {
  /** Test/construction seam; production derives these from the OS and Orca. */
  allowedRoots?: readonly string[]
  /** Async provider used when `allowedRoots` is absent. */
  rootsProvider?: () => Promise<readonly string[]>
  maxImages?: number
  maxBytes?: number
  env?: Record<string, string | undefined>
}

export interface OutboundImage {
  source: Buffer
  kind: ImageKind
}

export interface OutboundCollection {
  /** The reply text with accepted markers removed and rejected ones annotated. */
  text: string
  images: OutboundImage[]
}

/** The one bridge dependency outbound images expose. */
export interface OutboundImagePort {
  collect(text: string): Promise<OutboundCollection>
}

// Allow spaces in the destination: CommonMark's `<...>` form and real local
// paths (macOS `Application Support`, Windows user names, screenshot names)
// both need them. Remote URLs with spaces are still rejected by the scheme
// check below, and relative targets fail the absolute-path check.
const MARKDOWN_IMAGE = /!\[([^\]\r\n]*)\]\(([^)\r\n]+)\)/g

/** Converts one Markdown target to a local path, or null when it is not local. */
export function localPathOf(target: string): string | null {
  let value = target.trim()
  if (value.startsWith('<') && value.endsWith('>')) value = value.slice(1, -1).trim()
  if (!value) return null
  // `C:\…` and `C:/…` are Windows drive paths, not URI schemes.
  if (/^[a-zA-Z]:[\\/]/.test(value)) return value
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    if (!/^file:/i.test(value)) return null
    try {
      // `fileURLToPath` handles `%20`; literal spaces are encoded first so the
      // same path works whether the agent wrote it as a URI or a URL.
      return fileURLToPath(value.replace(/ /g, '%20'))
    } catch {
      return null
    }
  }
  return value
}

/**
 * Extracts every explicit local image ref in order. Duplicates are kept: the
 * collector must strip *all* occurrences of a path (different alt text, or a
 * `file://` and plain-path mix) so no local path can leak in a second marker.
 * Remote URLs, bare paths and relative paths are ignored on purpose.
 */
export function extractLocalImageRefs(text: string): LocalImageRef[] {
  const masked = maskCodeSpans(text)
  const out: LocalImageRef[] = []
  for (const match of masked.matchAll(MARKDOWN_IMAGE)) {
    const start = match.index ?? 0
    // The mask preserves offsets; slice the original so the raw marker is exact
    // even if the masked copy differs (it never does outside code).
    const raw = text.slice(start, start + match[0].length)
    const alt = match[1] ?? ''
    const target = match[2] ?? ''
    const path = localPathOf(target)
    if (!path || !isAbsolute(path)) continue
    out.push({ raw, alt, path, start, end: start + match[0].length })
  }
  return out
}

/**
 * UNC (`\\server\share`, `//server/share`), device (`\\.\`, `\\?\`) and
 * POSIX virtual filesystems are refused before any filesystem call.
 */
export function isDeniedOutboundPath(path: string): boolean {
  if (typeof path !== 'string' || path === '') return true
  if (path.includes('\0')) return true
  const normalized = path.replace(/\\/g, '/')
  if (normalized.startsWith('//')) return true
  if (normalized === '/dev' || normalized.startsWith('/dev/')) return true
  if (normalized === '/proc' || normalized.startsWith('/proc/')) return true
  if (normalized === '/sys' || normalized.startsWith('/sys/')) return true
  return false
}

export function isInsideRoot(root: string, target: string): boolean {
  let rel: string
  try {
    rel = relative(root, target)
  } catch {
    return false
  }
  if (rel === '') return true
  if (isAbsolute(rel)) return false
  return rel !== '..' && !rel.startsWith(`..${sep}`)
}

/**
 * The Orca session directories allowed by default: each `<userData>/agy-sessions/<id>`
 * child's `brain` and `artifacts` directories. The user data root itself (which
 * holds config, caches and credentials) is never allowed.
 */
export async function defaultOutboundImageRoots(
  env: Record<string, string | undefined> = process.env,
  options: { platform?: NodeJS.Platform; home?: string } = {}
): Promise<string[]> {
  const roots = [tmpdir()]
  const platform = options.platform ?? process.platform
  const home = options.home ?? homedir()
  const candidates: string[] = []
  const push = (dir: string | undefined): void => {
    const value = typeof dir === 'string' ? dir.trim() : ''
    if (value && !candidates.includes(value)) candidates.push(value)
  }
  // Mirror the journal's discovery so the desktop app (which usually does not
  // export an env var) can still forward a session screenshot.
  push(env.ORCA_USER_DATA_PATH)
  push(env.ORCA_DEV_USER_DATA_PATH)
  if (platform === 'win32') {
    push(env.APPDATA ? join(env.APPDATA, 'orca') : undefined)
  } else if (platform === 'darwin') {
    push(join(home, 'Library', 'Application Support', 'orca'))
  } else {
    push(join(env.XDG_CONFIG_HOME?.trim() || join(home, '.config'), 'orca'))
  }
  for (const userData of candidates) {
    const sessions = join(userData, 'agy-sessions')
    try {
      for (const entry of await readdir(sessions, { withFileTypes: true })) {
        // A session entry that is itself a link is not a session we can trust.
        if (!entry.isDirectory() || entry.isSymbolicLink()) continue
        const sessionPath = join(sessions, entry.name)
        let sessionReal: string
        try {
          sessionReal = await realpath(sessionPath)
        } catch {
          continue
        }
        for (const leaf of ['brain', 'artifacts']) {
          const root = join(sessionPath, leaf)
          // `readdir`'s Dirent does not follow links, but Windows junctions and
          // other reparse points still need an explicit lstat. A real directory
          // whose realpath escapes the session would widen the allowed roots to
          // userData/home, so reject it here instead of adding it.
          try {
            const info = await lstat(root)
            if (!info.isDirectory() || info.isSymbolicLink()) continue
            const rootReal = await realpath(root)
            if (rootReal === sessionReal || !isInsideRoot(sessionReal, rootReal)) continue
            if (!roots.includes(root)) roots.push(root)
          } catch {
            continue
          }
        }
      }
    } catch {
      // No session directory yet for this candidate; try the next one.
    }
  }
  // The user-data root itself (config, caches, credentials) is never allowed.
  return roots
}

export type ValidateResult =
  | { ok: true; path: string; buffer: Buffer; kind: ImageKind }
  | { ok: false; reason: OutboundRejectReason }

/**
 * Runs every outbound guard for one candidate path. `realpath` is resolved
 * first, so a symlink inside an allowed root cannot point at a secret outside.
 * Stat and read go through one file handle, so the bytes validated are the
 * bytes uploaded; the read itself is capped at `maxBytes + 1`.
 */
export async function validateOutboundImage(
  path: string,
  options: { allowedRoots: readonly string[]; maxBytes?: number }
): Promise<ValidateResult> {
  if (!isAbsolute(path)) return { ok: false, reason: 'not-absolute' }
  if (isDeniedOutboundPath(path)) return { ok: false, reason: 'denied-path' }
  let resolved: string
  try {
    resolved = await realpath(path)
  } catch {
    return { ok: false, reason: 'missing' }
  }
  if (isDeniedOutboundPath(resolved)) return { ok: false, reason: 'denied-path' }
  // Resolve the roots too: on macOS `/var` is a symlink to `/private/var`, so
  // comparing a resolved target against an unresolved temp root would wrongly
  // reject every file under the OS temp directory.
  const roots = await Promise.all(
    options.allowedRoots.map(async (root) => {
      try {
        return await realpath(root)
      } catch {
        return root
      }
    })
  )
  const inside = roots.some((root) => isInsideRoot(root, resolved))
  if (!inside) return { ok: false, reason: 'outside-root' }
  if (!ALLOWED_EXTENSIONS.has(extname(resolved).toLowerCase())) {
    return { ok: false, reason: 'extension' }
  }
  const maxBytes = options.maxBytes ?? MEDIA_MAX_IMAGE_BYTES
  let handle
  try {
    // O_NOFOLLOW closes the last realpath→open swap on POSIX; Windows does not
    // expose the flag, but the handle still makes stat and read one object.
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
    // Read at most one byte past the stat size (and never past the cap): a
    // racing grow is still detected as `too-large` without over-allocating.
    const buffer = Buffer.alloc(Math.min(info.size + 1, maxBytes + 1))
    let total = 0
    while (total < buffer.length) {
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, total)
      if (bytesRead === 0) break
      total += bytesRead
    }
    if (total > maxBytes) return { ok: false, reason: 'too-large' }
    const data = buffer.subarray(0, total)
    const kind = detectImageMagic(data.subarray(0, 16))
    if (!kind) return { ok: false, reason: 'magic' }
    return { ok: true, path: resolved, buffer: data, kind }
  } catch {
    return { ok: false, reason: 'missing' }
  } finally {
    await handle.close().catch(() => undefined)
  }
}

/**
 * Collects the local images in one reply and rewrites the text so no local
 * path or accepted marker remains. Reads files only after every guard passed.
 */
export class OutboundImageCollector implements OutboundImagePort {
  private readonly roots: readonly string[] | null
  private readonly rootsProvider: () => Promise<readonly string[]>
  private readonly maxImages: number
  private readonly maxBytes: number

  constructor(options: OutboundImageOptions = {}) {
    this.roots = options.allowedRoots ?? null
    const env = options.env ?? process.env
    this.rootsProvider =
      options.rootsProvider ?? (() => defaultOutboundImageRoots(env))
    this.maxImages = positive(options.maxImages, OUTBOUND_MAX_IMAGES)
    this.maxBytes = positive(options.maxBytes, MEDIA_MAX_IMAGE_BYTES)
  }

  async collect(input: string): Promise<OutboundCollection> {
    const source = typeof input === 'string' ? input : ''
    const refs = extractLocalImageRefs(source)
    if (refs.length === 0) return { text: source, images: [] }
    // Group equivalent spellings (`file:///…` vs a plain path, case on
    // Windows) so one file is validated and uploaded at most once, while every
    // marker in the group is still stripped from the outgoing text.
    const groups = new Map<string, LocalImageRef[]>()
    for (const ref of refs) {
      const key = normalizeRefKey(ref.path)
      const group = groups.get(key)
      if (group) group.push(ref)
      else groups.set(key, [ref])
    }
    const images: OutboundImage[] = []
    const uploaded = new Set<string>()
    // Resolve the allowed roots once per collect: a reply with several images
    // must not re-scan the session directory for each one.
    const roots = this.roots ?? (await this.rootsProvider())
    // Replace by offset, not by `raw` text: an identical-looking image inside
    // a code block is not a ref at all, and must survive untouched.
    const edits: Array<{ start: number; end: number; replacement: string }> = []
    const strip = (group: readonly LocalImageRef[], replacement: string): void => {
      for (const ref of group) edits.push({ start: ref.start, end: ref.end, replacement })
    }
    for (const group of groups.values()) {
      if (images.length >= this.maxImages) {
        strip(group, this.notice(group[0]!, '图片数量超过 4 张，已省略'))
        continue
      }
      const result = await this.validate(group[0]!.path, roots)
      if (!result.ok) {
        strip(group, this.notice(group[0]!, REJECT_TEXT[result.reason]))
        continue
      }
      if (!uploaded.has(result.path)) {
        uploaded.add(result.path)
        images.push({ source: result.buffer, kind: result.kind })
      }
      strip(group, '')
    }
    let text = source
    edits.sort((left, right) => right.start - left.start)
    for (const edit of edits) {
      text = text.slice(0, edit.start) + edit.replacement + text.slice(edit.end)
    }
    return { text: tidyText(text), images }
  }

  private async validate(path: string, roots: readonly string[]): Promise<ValidateResult> {
    return validateOutboundImage(path, { allowedRoots: roots, maxBytes: this.maxBytes })
  }

  private notice(ref: LocalImageRef, reason: string): string {
    const label = ref.alt.trim() ? `：${ref.alt.trim()}` : ''
    return `[图片${label}]（未发送：${reason}）`
  }
}

/** Stable key for equivalent path spellings; Windows is case-insensitive. */
export function normalizeRefKey(path: string): string {
  const absolute = resolve(path)
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute
}

export function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

/** Collapses the blank lines a removed image marker can leave behind. */
export function tidyText(text: string): string {
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}
