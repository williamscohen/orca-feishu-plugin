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
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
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

const MARKDOWN_IMAGE = /!\[([^\]\r\n]*)\]\(([^()\s]+)\)/g

/** Converts one Markdown target to a local path, or null when it is not local. */
function localPathOf(target: string): string | null {
  const value = target.trim()
  if (!value) return null
  // `C:\…` and `C:/…` are Windows drive paths, not URI schemes.
  if (/^[a-zA-Z]:[\\/]/.test(value)) return value
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    if (!/^file:/i.test(value)) return null
    try {
      return fileURLToPath(value)
    } catch {
      return null
    }
  }
  return value
}

/**
 * Extracts explicit local image refs, in order, deduplicated by path. Remote
 * URLs, bare paths and relative paths are ignored on purpose.
 */
export function extractLocalImageRefs(text: string): LocalImageRef[] {
  const seen = new Set<string>()
  const out: LocalImageRef[] = []
  for (const match of text.matchAll(MARKDOWN_IMAGE)) {
    const raw = match[0]
    const alt = match[1] ?? ''
    const target = match[2] ?? ''
    const path = localPathOf(target)
    if (!path || !isAbsolute(path)) continue
    if (seen.has(path)) continue
    seen.add(path)
    out.push({ raw, alt, path })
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

function isInsideRoot(root: string, target: string): boolean {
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
  env: Record<string, string | undefined> = process.env
): Promise<string[]> {
  const roots = [tmpdir()]
  const userData = (env.ORCA_USER_DATA_PATH ?? '').trim()
  if (!userData) return roots
  const sessions = join(userData, 'agy-sessions')
  try {
    for (const entry of await readdir(sessions, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      roots.push(join(sessions, entry.name, 'brain'))
      roots.push(join(sessions, entry.name, 'artifacts'))
    }
  } catch {
    // No session directory yet: the temp dir remains the only allowed root.
  }
  return roots
}

export type ValidateResult =
  | { ok: true; path: string; buffer: Buffer; kind: ImageKind }
  | { ok: false; reason: OutboundRejectReason }

/**
 * Runs every outbound guard for one candidate path. `realpath` is resolved
 * first, so a symlink inside an allowed root cannot point at a secret outside.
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
  let info
  try {
    info = await stat(resolved)
  } catch {
    return { ok: false, reason: 'missing' }
  }
  if (!info.isFile()) return { ok: false, reason: 'not-file' }
  if (info.size <= 0) return { ok: false, reason: 'empty' }
  const maxBytes = options.maxBytes ?? MEDIA_MAX_IMAGE_BYTES
  if (info.size > maxBytes) return { ok: false, reason: 'too-large' }
  const extension = extname(resolved).toLowerCase()
  if (!ALLOWED_EXTENSIONS.has(extension)) return { ok: false, reason: 'extension' }
  let buffer: Buffer
  try {
    buffer = await readFile(resolved)
  } catch {
    return { ok: false, reason: 'missing' }
  }
  if (buffer.length > maxBytes) return { ok: false, reason: 'too-large' }
  const kind = detectImageMagic(buffer.subarray(0, 16))
  if (!kind) return { ok: false, reason: 'magic' }
  return { ok: true, path: resolved, buffer, kind }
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
    const notified = new Set<string>()
    const images: OutboundImage[] = []
    let text = source
    for (const ref of refs) {
      if (images.length >= this.maxImages) {
        text = text.split(ref.raw).join(this.notice(ref, '图片数量超过 4 张，已省略'))
        continue
      }
      // A path repeated by a second marker is already handled: remove the dup.
      if (notified.has(ref.path)) {
        text = text.split(ref.raw).join('')
        continue
      }
      notified.add(ref.path)
      const result = await this.validate(ref.path)
      if (!result.ok) {
        text = text.split(ref.raw).join(this.notice(ref, REJECT_TEXT[result.reason]))
        continue
      }
      images.push({ source: result.buffer, kind: result.kind })
      text = text.split(ref.raw).join('')
    }
    return { text: tidyText(text), images }
  }

  private async validate(path: string): Promise<ValidateResult> {
    const roots = this.roots ?? (await this.rootsProvider())
    return validateOutboundImage(path, { allowedRoots: roots, maxBytes: this.maxBytes })
  }

  private notice(ref: LocalImageRef, reason: string): string {
    const label = ref.alt.trim() ? `：${ref.alt.trim()}` : ''
    return `[图片${label}]（未发送：${reason}）`
  }
}

function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

/** Collapses the blank lines a removed image marker can leave behind. */
function tidyText(text: string): string {
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** True when a candidate string looks like an explicit local image marker. */
export function hasLocalImageMarker(text: string): boolean {
  return extractLocalImageRefs(text).length > 0
}
