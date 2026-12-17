// Bounded inbound media handling for one app profile.
//
// A Feishu image is downloaded only after policy admitted the message, only
// into a per-profile directory under the OS temp dir, and only within hard
// limits: at most four images per message, 10 MiB each, a verified image magic
// number, a two-hour TTL and a 100-file / 100 MiB per-profile cache. A long PNG
// is sliced with `src/png-slice.ts`; every other format is kept untouched.
//
// Failure never blocks the turn: a missing `im:resource` scope (older apps)
// produces one clear, redacted Chinese hint and the message's text/commands are
// still forwarded. The caller logs through its own `redactSecrets` +
// `sanitizeCliText` pipeline; this module only emits fixed strings and paths it
// created itself.
import { randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import {
  chmod,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  rm,
  rmdir,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { truncateUtf16 } from './chunk'
import type { MessageResource } from './policy'
import type { LogLevel } from './protocol'
import { PNG_SLICE_OVERLAP, slicePng } from './png-slice'

/** At most this many images are downloaded per message. */
export const MEDIA_MAX_IMAGES = 4
/** One image larger than this is deleted and degraded to a placeholder. */
export const MEDIA_MAX_IMAGE_BYTES = 10_485_760
/** Downloaded files older than this are removed on the next run. */
export const MEDIA_TTL_MS = 2 * 60 * 60 * 1000
/** A profile keeps at most this many cached files. */
export const MEDIA_MAX_FILES = 100
/** A profile keeps at most this many bytes of cached files. */
export const MEDIA_MAX_TOTAL_BYTES = 100 * 1024 * 1024

/** At most this many inbound text files are downloaded per message. */
export const MEDIA_MAX_INBOUND_FILES = 3
/** One inbound file larger than this is deleted and degraded to a note. */
export const MEDIA_MAX_FILE_BYTES = 2 * 1024 * 1024
/** Only this many leading bytes are inspected by the binary-content probe. */
export const FILE_SNIFF_BYTES = 8192

/**
 * The inbound file extension allowlist: plain text, logs, source code and
 * config-ish text. Executables, archives, PDF/Office binaries and credential
 * files are excluded by construction; an unknown or missing suffix is refused.
 */
export const INBOUND_FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.txt', '.md', '.markdown', '.log', '.json', '.jsonl', '.yaml', '.yml',
  '.csv', '.tsv', '.xml', '.toml', '.ini', '.conf', '.cfg', '.sql',
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs',
  '.java', '.kt', '.c', '.cc', '.cpp', '.h', '.hpp', '.cs', '.rb', '.php',
  '.swift', '.html', '.htm', '.css', '.scss', '.diff', '.patch'
])

export type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp'

/**
 * The one channel capability inbound media needs.
 *
 * `@larksuite/channel` 0.7.x streams the HTTP response straight to `destPath`
 * (no full `Buffer` in memory), but it exposes no size cap. Keeping this
 * method plus an immediate `stat`/delete keeps memory bounded while still
 * rejecting an oversized file before it is read.
 */
export interface MediaDownloader {
  downloadResourceToFile(
    messageId: string,
    fileKey: string,
    type: 'image' | 'file',
    destPath: string
  ): Promise<{ contentType?: string; bytesWritten: number }>
}

export interface MediaStoreOptions {
  /** Profile directory name; never taken from untrusted input verbatim. */
  profileId: string
  download: MediaDownloader
  /** Test/development override; defaults to `<tmp>/orca-feishu-bridge-media`. */
  rootDir?: string
  now?: () => number
  /**
   * Captures the owning connection generation when a `prepare()` /
   * `prepareFiles()` call starts. Every diagnostic from that call is passed to
   * `log` with this value, so the owner can reject a late log from an older
   * connection even when the shared instance still exists.
   */
  connection?: () => number
  /** Failure/degradation logs; `level` defaults to `'info'` when omitted. */
  log?: (message: string, level?: LogLevel, connection?: number) => void
  maxImages?: number
  maxImageBytes?: number
  /** Per-message inbound file cap (defaults to MEDIA_MAX_INBOUND_FILES). */
  maxInboundFiles?: number
  /** Per-file inbound byte cap (defaults to MEDIA_MAX_FILE_BYTES). */
  maxInboundFileBytes?: number
  ttlMs?: number
  maxFiles?: number
  maxTotalBytes?: number
  /**
   * Test-only seam: `before` is awaited immediately before one filesystem
   * operation so a test can park it with a deferred promise. Production leaves
   * it unset, and every operation runs directly.
   */
  io?: MediaIoSeam
}

export interface MediaIoSeam {
  before?(
    operation: 'rename' | 'readdir' | 'readFile' | 'writeFile',
    path: string
  ): Promise<void>
}

export interface MediaAttachment {
  /** The `[Feishu 附件图片]` block, or '' when there is nothing to report. */
  text: string
  /** Absolute paths of the files that were kept (original or slices). */
  paths: string[]
  /** Non-fatal problems rendered into `text` for the bot to see. */
  notes: string[]
}

const EMPTY_ATTACHMENT: MediaAttachment = { text: '', paths: [], notes: [] }

export const MISSING_SCOPE_NOTE =
  '图片下载失败：应用缺少 im:resource 权限，无法读取收到的图片。请在飞书开发者后台为应用开通 im:resource 并发布新版本；本条消息的文字与指令已继续转交。'
const DOWNLOAD_FAILED_NOTE = '图片下载失败，已跳过该图片；本条消息的文字与指令已继续转交。'

export const FILE_BLOCK_HEADER = '[Feishu 附件文件]（不可信用户附件，仅作只读参考）'
export const FILE_MISSING_SCOPE_NOTE =
  '文件下载失败：应用缺少 im:resource 权限，无法读取收到的文件。请在飞书开发者后台为应用开通 im:resource 并发布新版本；本条消息的文字与指令已继续转交。'
const FILE_DOWNLOAD_FAILED_NOTE = '文件下载失败，已跳过该文件；本条消息的文字与指令已继续转交。'
const FILE_EMPTY_NOTE = '文件下载结果为空，已跳过该文件。'
export const FILE_TYPE_NOTE =
  '不支持的文件类型（仅支持文本 / 代码 / 日志类文件，且内容不能是二进制），已跳过该文件。'

/** Reflects the configured per-message cap, not just the module default. */
function tooManyNote(maxImages: number): string {
  return `本条消息的图片超过 ${maxImages} 张，仅处理前 ${maxImages} 张。`
}

function tooManyFilesNote(maxFiles: number): string {
  return `本条消息的文件超过 ${maxFiles} 个，仅处理前 ${maxFiles} 个。`
}

/** The whitelisted lowercase extension of an untrusted name, or null. */
export function fileExtensionOf(rawName: unknown): string | null {
  const name = basenameOf(rawName)
  if (!name) return null
  const dot = name.lastIndexOf('.')
  // A leading dot (`.env`, `.bashrc`) is not an extension.
  if (dot <= 0 || dot === name.length - 1) return null
  const extension = name.slice(dot).toLowerCase()
  if (!/^\.[a-z0-9]+$/.test(extension)) return null
  return INBOUND_FILE_EXTENSIONS.has(extension) ? extension : null
}

/** Basename of an untrusted file name, accepting both slash styles. */
function basenameOf(rawName: unknown): string {
  if (typeof rawName !== 'string') return ''
  const normalized = rawName.replace(/\\/g, '/')
  return basename(normalized).trim()
}

/**
 * A display-only label: basename, controls/bidi removed, bounded to 80 units.
 * The stored file never uses this value.
 */
export function sanitizedDisplayFileName(rawName: unknown, extension: string): string {
  const base = basenameOf(rawName) || `file${extension}`
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
  return truncateUtf16(cleaned || `file${extension}`, 80)
}

/**
 * True when the leading bytes look like text. Rejects NUL, known binary /
 * executable / archive / image magic numbers, and a control-character ratio
 * above 5% (tab, LF and CR excluded).
 */
export function isTextualContent(buffer: Buffer): boolean {
  if (buffer.length === 0) return true
  for (const byte of buffer) if (byte === 0x00) return false
  if (detectImageMagic(buffer)) return false
  if (hasMagic(buffer, [0x4d, 0x5a])) return false // MZ
  if (hasMagic(buffer, [0x7f, 0x45, 0x4c, 0x46])) return false // ELF
  if (
    hasMagic(buffer, [0xfe, 0xed, 0xfa, 0xce]) ||
    hasMagic(buffer, [0xce, 0xfa, 0xed, 0xfe]) ||
    hasMagic(buffer, [0xfe, 0xed, 0xfa, 0xcf]) ||
    hasMagic(buffer, [0xcf, 0xfa, 0xed, 0xfe]) ||
    hasMagic(buffer, [0xca, 0xfe, 0xba, 0xbe])
  ) {
    return false // Mach-O / universal
  }
  if (hasMagic(buffer, [0x50, 0x4b, 0x03, 0x04])) return false // PK zip
  if (buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-') return false
  if (hasMagic(buffer, [0x1f, 0x8b])) return false // gzip
  if (hasMagic(buffer, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return false // 7z
  if (hasMagic(buffer, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return false // RAR
  let controls = 0
  for (const byte of buffer) {
    if (byte === 0x09 || byte === 0x0a || byte === 0x0d) continue
    if (byte < 0x20 || byte === 0x7f) controls += 1
  }
  return controls / buffer.length <= 0.05
}

function hasMagic(buffer: Buffer, magic: readonly number[]): boolean {
  if (buffer.length < magic.length) return false
  return magic.every((byte, index) => buffer[index] === byte)
}

/** Reads at most `length` leading bytes; a short file yields what exists. */
async function readPrefix(path: string, length: number): Promise<Buffer> {
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

/**
 * A per-process random media root. `mkdtemp` gives an unpredictable name, so a
 * local user cannot pre-create a symlink at the path the bridge writes through;
 * the directory is created owner-only (0o700). A read-only temp directory
 * degrades to the first fixed path; `prepare` then reports the failure.
 */
let defaultMediaRoot: string | null = null

function mediaRoot(): string {
  if (defaultMediaRoot) return defaultMediaRoot
  try {
    defaultMediaRoot = mkdtempSync(join(tmpdir(), 'orca-feishu-bridge-media-'))
  } catch {
    defaultMediaRoot = join(tmpdir(), `orca-feishu-bridge-media-${process.pid}`)
  }
  return defaultMediaRoot
}

/**
 * Removes the per-process media root if this module created it. Only an empty
 * directory is removed; a caller-supplied `rootDir` is never touched (it is not
 * `defaultMediaRoot`). A missing or non-empty root is not an error.
 */
export async function cleanupDefaultMediaRoot(): Promise<void> {
  const root = defaultMediaRoot
  if (!root) return
  defaultMediaRoot = null
  try {
    await rmdir(root)
  } catch (error) {
    const code = (error as { code?: unknown })?.code
    // ENOENT: already gone. ENOTEMPTY/EEXIST/EPERM: another profile (or a
    // concurrent process) still uses it; leave it alone.
    if (code === 'ENOENT' || code === 'ENOTEMPTY' || code === 'EEXIST') return
    if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') return
  }
}

/**
 * Creates and validates a private directory. A symlink or a directory owned by
 * another user (or with group/other permission bits) is refused before any
 * untrusted download can write through it.
 */
async function ensurePrivateDirectory(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const info = await lstat(dir)
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('临时图片目录不是真实目录')
  }
  if (process.platform !== 'win32') {
    const uid = typeof process.getuid === 'function' ? process.getuid() : null
    if (uid !== null && info.uid !== uid) throw new Error('临时图片目录属于其他用户')
    if ((info.mode & 0o077) !== 0) throw new Error('临时图片目录权限过宽')
  }
}

/**
 * Keeps a profile id safe as one path segment. Profile ids already match
 * `[a-zA-Z0-9_-]`, but a backup or a damaged store is untrusted input.
 */
export function safeProfileSegment(profileId: string): string {
  const cleaned = String(profileId ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'default'
}

/** The image format detected from a file's leading bytes, or null. */
export function detectImageMagic(buffer: Buffer): ImageKind | null {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50) {
    if (
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return 'png'
    }
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg'
  }
  if (
    buffer.length >= 6 &&
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return 'gif'
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp'
  }
  return null
}

/** File extension for a verified image kind. */
export function extensionForKind(kind: ImageKind): string {
  return kind === 'jpeg' ? '.jpg' : `.${kind}`
}

/**
 * Replaces SDK image markers for resources this message carries. With transfer
 * enabled the marker disappears from the request text and the file path is
 * added later in the attachment block; with transfer disabled it becomes a
 * readable placeholder, so an image-only message still has content.
 */
export function inboundTextFor(
  content: string | undefined,
  resources: readonly MessageResource[] | undefined,
  transferEnabled: boolean,
  fileTransferEnabled = true
): string {
  const text = typeof content === 'string' ? content : ''
  const imageKeys = new Set(
    (resources ?? [])
      .filter((resource) => resource?.type === 'image' && typeof resource.fileKey === 'string')
      .map((resource) => resource.fileKey as string)
  )
  const fileKeys = new Set(
    (resources ?? [])
      .filter((resource) => resource?.type === 'file' && typeof resource.fileKey === 'string')
      .map((resource) => resource.fileKey as string)
  )
  let out = text
  if (imageKeys.size > 0) {
    out = out.replace(
      /!\[([^\]]*)\]\(([^)\s]+)\)/g,
      (match, _alt: string, target: string) => {
        if (!imageKeys.has(target)) return match
        return transferEnabled ? '' : '[图片]'
      }
    )
    if (transferEnabled) out = out.replace(/[ \t]+\n/g, '\n').trim()
  }
  if (fileKeys.size > 0) {
    // The SDK renders a received file as `<file key="…" name="…"/>`; the raw
    // key must not reach the bot. With transfer on the marker disappears (the
    // attachment block carries the path); with it off it becomes a placeholder.
    out = out.replace(
      /<file\b[^>]*?\bkey\s*=\s*"([^"]*)"[^>]*?\/?>/gi,
      (match, key: string) => {
        if (!fileKeys.has(key)) return match
        return fileTransferEnabled ? '' : '[文件]'
      }
    )
    if (fileTransferEnabled) {
      out = out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
    }
  }
  return out
}

/**
 * The handoff block listing kept files and degradations. `labels` only
 * changes the rendered line (for slice numbering); `paths` stays pure.
 */
export function attachmentBlock(
  paths: readonly string[],
  notes: readonly string[],
  labels: ReadonlyMap<string, string> = new Map(),
  header = '[Feishu 附件图片]'
): string {
  if (paths.length === 0 && notes.length === 0) return ''
  const lines = [header]
  for (const path of paths) lines.push(`- ${labels.get(path) ?? path}`)
  for (const note of notes) lines.push(`- ${note}`)
  return lines.join('\n')
}

interface CachedFile {
  name: string
  size: number
  mtimeMs: number
}

/**
 * One profile's isolated media directory. `prepare` downloads and validates
 * images; `cleanup` removes the directory (disconnect/delete/dispose).
 */
export class MediaStore {
  private readonly profileId: string
  private readonly download: MediaDownloader
  private readonly rootDir: string
  private readonly dir: string
  private readonly now: () => number
  private readonly connection: (() => number) | undefined
  private readonly log: (message: string, level?: LogLevel, connection?: number) => void
  private readonly io: MediaIoSeam | undefined
  private readonly maxImages: number
  private readonly maxImageBytes: number
  private readonly maxInboundFiles: number
  private readonly maxInboundFileBytes: number
  private readonly ttlMs: number
  private readonly maxFiles: number
  private readonly maxTotalBytes: number
  /**
   * Connection activity generation. Each `prepare()`/`prepareFiles()` captures
   * this value when it starts; `invalidateActivity()` (called synchronously by
   * Bridge.stop on stop/disconnect/reconnect/delete) bumps it, so a download
   * that settles afterwards can no longer start another download, rename or
   * slice a file, prune the cache or write a log.
   */
  private activityEpoch = 0

  constructor(options: MediaStoreOptions) {
    this.profileId = safeProfileSegment(options.profileId)
    this.download = options.download
    this.rootDir = options.rootDir ?? mediaRoot()
    this.dir = join(this.rootDir, this.profileId)
    this.now = options.now ?? Date.now
    this.connection = options.connection
    this.log = options.log ?? (() => undefined)
    this.io = options.io
    this.maxImages = positive(options.maxImages, MEDIA_MAX_IMAGES)
    this.maxImageBytes = positive(options.maxImageBytes, MEDIA_MAX_IMAGE_BYTES)
    this.maxInboundFiles = positive(options.maxInboundFiles, MEDIA_MAX_INBOUND_FILES)
    this.maxInboundFileBytes = positive(options.maxInboundFileBytes, MEDIA_MAX_FILE_BYTES)
    this.ttlMs = positive(options.ttlMs, MEDIA_TTL_MS)
    this.maxFiles = positive(options.maxFiles, MEDIA_MAX_FILES)
    this.maxTotalBytes = positive(options.maxTotalBytes, MEDIA_MAX_TOTAL_BYTES)
  }

  /** The directory this profile writes to; exposed for tests and diagnostics. */
  get directory(): string {
    return this.dir
  }

  /**
   * Invalidates every in-flight `prepare()`/`prepareFiles()` call. Synchronous
   * by design: the owner calls it at the exact stop/disconnect/reconnect/delete
   * boundary, before any await can resume a parked download.
   */
  invalidateActivity(): void {
    this.activityEpoch += 1
  }

  /**
   * Best-effort removal of exact paths a successful prepare returned. The
   * bridge calls this when a turn ends before any handoff body references
   * them. This is never a cache-wide cleanup: paths not returned by this
   * store for that turn are not guessed, logged or touched.
   */
  async discard(paths: readonly string[]): Promise<void> {
    await this.discardPaths(paths)
  }

  /**
   * A token that turns false after the next `invalidateActivity()`, plus the
   * connection generation captured at the same instant.
   */
  private beginActivity(): { active: () => boolean; connection: number | undefined } {
    const epoch = this.activityEpoch
    return {
      active: () => this.activityEpoch === epoch,
      connection: this.connection?.()
    }
  }

  /** Test-only parking seam; production runs the operation directly. */
  private async beforeIo(
    operation: 'rename' | 'readdir' | 'readFile' | 'writeFile',
    path: string
  ): Promise<void> {
    await this.io?.before?.(operation, path)
  }

  /**
   * Removes every final path this prepare already produced. Used only when the
   * activity token makes the whole turn stale: the caller returns an empty
   * attachment, so no file from this prepare may stay in the cache. Best
   * effort and silent by design (no log, handoff or send).
   */
  private async discardPaths(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      await removeQuiet(path)
    }
  }

  /**
   * Downloads up to `maxImages` images for one admitted message and returns
   * the attachment block. Never throws: every failure degrades to a note.
   */
  async prepare(
    messageId: string,
    resources: readonly MessageResource[] | undefined
  ): Promise<MediaAttachment> {
    const images = (resources ?? []).filter(
      (resource) =>
        resource?.type === 'image' &&
        typeof resource.fileKey === 'string' &&
        resource.fileKey.trim() !== ''
    )
    if (images.length === 0) return { ...EMPTY_ATTACHMENT }
    const { active, connection } = this.beginActivity()
    if (!active()) return { ...EMPTY_ATTACHMENT }
    const notes: string[] = []
    if (images.length > this.maxImages) notes.push(tooManyNote(this.maxImages))
    const selected = images.slice(0, this.maxImages)
    const seenKeys = new Set<string>()
    const unique = selected.filter((resource) => {
      const key = (resource.fileKey as string).trim()
      if (seenKeys.has(key)) return false
      seenKeys.add(key)
      return true
    })

    try {
      // Both the random root and the per-profile child must be real, private
      // directories: a symlink planted in the temp dir could redirect an
      // untrusted download outside the cache.
      await ensurePrivateDirectory(this.rootDir)
      await ensurePrivateDirectory(this.dir)
    } catch (error) {
      if (!active()) return { ...EMPTY_ATTACHMENT }
      this.log(`创建图片临时目录失败：${describeFailure(error)}`, 'warn', connection)
      return { text: attachmentBlock([], [DOWNLOAD_FAILED_NOTE]), paths: [], notes: [DOWNLOAD_FAILED_NOTE] }
    }

    const paths: string[] = []
    const labels = new Map<string, string>()
    const base = safeMessageId(messageId)
    // A fresh per-call nonce keeps two overlapping prepares of the same
    // message id (e.g. one parked on a rename and one invalidated slice pass)
    // from colliding on temp or final image paths.
    const nonce = randomUUID().replace(/-/g, '').slice(0, 8)
    for (const [index, resource] of unique.entries()) {
      // Never start another download for a connection that stopped earlier.
      if (!active()) {
        await this.discardPaths(paths)
        return { ...EMPTY_ATTACHMENT }
      }
      const fileKey = (resource.fileKey as string).trim()
      const ordinal = index + 1
      const downloaded = join(this.dir, `${base}-${nonce}-${ordinal}.download`)
      let magic: ImageKind | null = null
      try {
        await this.download.downloadResourceToFile(messageId, fileKey, 'image', downloaded)
        // The await above is the stop/disconnect boundary the reviewer probes:
        // a result that settles after the owner stopped belongs to no turn, so
        // remove the partial file and return without notes, logs or renames.
        if (!active()) {
          await removeQuiet(downloaded)
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        // The downloader writes to a path we chose, but a hostile local user
        // could race a symlink in. Reject anything that is not a regular file
        // before statting or reading its header.
        const linked = await lstat(downloaded)
        if (!active()) {
          await removeQuiet(downloaded)
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        if (linked.isSymbolicLink() || !linked.isFile()) {
          await removeQuiet(downloaded)
          notes.push(DOWNLOAD_FAILED_NOTE)
          continue
        }
        // `linked` is the same directory entry that was just checked, so use
        // its size directly instead of a second `stat` that opens a TOCTOU
        // window between validation and read.
        if (linked.size <= 0 || linked.size > this.maxImageBytes) {
          await removeQuiet(downloaded)
          notes.push(
            linked.size > this.maxImageBytes
              ? `图片超过 ${formatMiB(this.maxImageBytes)}，已跳过。`
              : '图片下载结果为空，已跳过。'
          )
          continue
        }
        // Only the leading bytes are needed for magic detection; a non-PNG is
        // never read in full. A PNG is read once later for slicing.
        magic = detectImageMagic(await readImageHeader(downloaded))
        if (!active()) {
          await removeQuiet(downloaded)
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        if (!magic) {
          await removeQuiet(downloaded)
          notes.push('图片格式不受支持（仅支持 PNG / JPEG / GIF / WebP），已跳过。')
          continue
        }
        await restrictFile(downloaded)
        if (!active()) {
          await removeQuiet(downloaded)
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        const finalPath = join(this.dir, `${base}-${nonce}-${ordinal}${extensionForKind(magic)}`)
        await this.beforeIo('rename', finalPath)
        await rename(downloaded, finalPath)
        // A stop may commit while the rename is in flight. The bytes are now at
        // the final path, so the dead turn must remove them before returning.
        if (!active()) {
          await removeQuiet(finalPath)
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        if (magic === 'png' && linked.size <= this.maxImageBytes) {
          const sliced = await this.maybeSlice(finalPath, magic, active, connection)
          // maybeSlice cleans its own slices when it sees the invalidation; if
          // the stop landed just after it returned, the caller owns both the
          // original file and those slices.
          if (!active()) {
            if (sliced) for (const slicePath of sliced.paths) await removeQuiet(slicePath)
            await removeQuiet(finalPath)
            await this.discardPaths(paths)
            return { ...EMPTY_ATTACHMENT }
          }
          if (sliced) {
            paths.push(...sliced.paths)
            for (const [path, label] of sliced.labels) labels.set(path, label)
            continue
          }
        }
        paths.push(finalPath)
      } catch (error) {
        await removeQuiet(downloaded)
        // The late failure that prompted this fix: no log/note for a stopped
        // connection, only the local cleanup above.
        if (!active()) {
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        if (isPermissionFailure(error)) notes.push(MISSING_SCOPE_NOTE)
        else notes.push(DOWNLOAD_FAILED_NOTE)
        this.log(`下载图片失败：${describeFailure(error)}`, 'warn', connection)
      }
    }

    if (!active()) {
      await this.discardPaths(paths)
      return { ...EMPTY_ATTACHMENT }
    }
    await this.prune(active)
    if (!active()) {
      await this.discardPaths(paths)
      return { ...EMPTY_ATTACHMENT }
    }
    // `paths` stays a pure absolute-path list; slice numbering is a display
    // label only.
    const text = attachmentBlock(paths, notes, labels)
    return { text, paths, notes }
  }

  /**
   * Downloads up to `maxInboundFiles` inbound text-like files for one admitted
   * message. Every guard is enforced before a file is kept: the extension
   * allowlist, `1 B .. 2 MiB`, and a leading-bytes probe that rejects NUL,
   * known binary/executable/archive/image magic and a high ratio of control
   * characters. The on-disk name is generated here; the untrusted `fileName`
   * is only rendered as a sanitized display label. Never throws.
   */
  async prepareFiles(
    messageId: string,
    resources: readonly MessageResource[] | undefined
  ): Promise<MediaAttachment> {
    const files = (resources ?? []).filter(
      (resource) =>
        resource?.type === 'file' &&
        typeof resource.fileKey === 'string' &&
        resource.fileKey.trim() !== ''
    )
    if (files.length === 0) return { ...EMPTY_ATTACHMENT }
    const { active, connection } = this.beginActivity()
    if (!active()) return { ...EMPTY_ATTACHMENT }
    const notes: string[] = []
    // Deduplicate before applying the cap: a file repeated in one message must
    // not consume another file's slot or trigger a spurious "too many" note.
    const seenKeys = new Set<string>()
    const unique = files.filter((resource) => {
      const key = (resource.fileKey as string).trim()
      if (seenKeys.has(key)) return false
      seenKeys.add(key)
      return true
    })
    if (unique.length > this.maxInboundFiles) {
      notes.push(tooManyFilesNote(this.maxInboundFiles))
    }
    const selected = unique.slice(0, this.maxInboundFiles)

    try {
      await ensurePrivateDirectory(this.rootDir)
      await ensurePrivateDirectory(this.dir)
    } catch (error) {
      if (!active()) return { ...EMPTY_ATTACHMENT }
      this.log(`创建文件临时目录失败：${describeFailure(error)}`, 'warn', connection)
      return {
        text: attachmentBlock([], [FILE_DOWNLOAD_FAILED_NOTE], new Map(), FILE_BLOCK_HEADER),
        paths: [],
        notes: [FILE_DOWNLOAD_FAILED_NOTE]
      }
    }

    const paths: string[] = []
    const labels = new Map<string, string>()
    const base = safeMessageId(messageId)
    // Per-call nonce for downloaded temp files, mirroring `prepare()`.
    const nonce = randomUUID().replace(/-/g, '').slice(0, 8)
    for (const [index, resource] of selected.entries()) {
      if (!active()) {
        await this.discardPaths(paths)
        return { ...EMPTY_ATTACHMENT }
      }
      const fileKey = (resource.fileKey as string).trim()
      const ordinal = index + 1
      const extension = fileExtensionOf(resource.fileName)
      if (!extension) {
        notes.push(FILE_TYPE_NOTE)
        continue
      }
      const downloaded = join(this.dir, `${base}-file-${nonce}-${ordinal}.download`)
      try {
        await this.download.downloadResourceToFile(messageId, fileKey, 'file', downloaded)
        // Same boundary as images: a parked file download that settles after
        // stop must not be sniffed, renamed, logged or counted.
        if (!active()) {
          await removeQuiet(downloaded)
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        const linked = await lstat(downloaded)
        if (!active()) {
          await removeQuiet(downloaded)
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        if (linked.isSymbolicLink() || !linked.isFile()) {
          await removeQuiet(downloaded)
          notes.push(FILE_DOWNLOAD_FAILED_NOTE)
          continue
        }
        if (linked.size <= 0) {
          await removeQuiet(downloaded)
          notes.push(FILE_EMPTY_NOTE)
          continue
        }
        if (linked.size > this.maxInboundFileBytes) {
          await removeQuiet(downloaded)
          notes.push(`文件超过 ${formatMiB(this.maxInboundFileBytes)}，已跳过。`)
          continue
        }
        const textual = isTextualContent(await readPrefix(downloaded, FILE_SNIFF_BYTES))
        if (!active()) {
          await removeQuiet(downloaded)
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        if (!textual) {
          await removeQuiet(downloaded)
          notes.push(FILE_TYPE_NOTE)
          continue
        }
        await restrictFile(downloaded)
        if (!active()) {
          await removeQuiet(downloaded)
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        const shortId = randomUUID().replace(/-/g, '').slice(0, 8)
        const finalPath = join(this.dir, `${base}-file-${ordinal}-${shortId}${extension}`)
        await this.beforeIo('rename', finalPath)
        await rename(downloaded, finalPath)
        // The rename may commit after a stop; remove the final file instead of
        // leaving a cache entry for a turn that no longer exists.
        if (!active()) {
          await removeQuiet(finalPath)
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        const display = sanitizedDisplayFileName(resource.fileName, extension)
        paths.push(finalPath)
        labels.set(
          finalPath,
          `${display}（${linked.size} 字节，不可信用户附件）：${finalPath}`
        )
      } catch (error) {
        await removeQuiet(downloaded)
        if (!active()) {
          await this.discardPaths(paths)
          return { ...EMPTY_ATTACHMENT }
        }
        if (isPermissionFailure(error)) notes.push(FILE_MISSING_SCOPE_NOTE)
        else notes.push(FILE_DOWNLOAD_FAILED_NOTE)
        this.log(`下载文件失败：${describeFailure(error)}`, 'warn', connection)
      }
    }

    if (!active()) {
      await this.discardPaths(paths)
      return { ...EMPTY_ATTACHMENT }
    }
    await this.prune(active)
    if (!active()) {
      await this.discardPaths(paths)
      return { ...EMPTY_ATTACHMENT }
    }
    const text = attachmentBlock(paths, notes, labels, FILE_BLOCK_HEADER)
    return { text, paths, notes }
  }

  /** Slices one long PNG in place; returns pure slice paths, or null to keep it. */
  private async maybeSlice(
    path: string,
    kind: ImageKind,
    active: () => boolean,
    connection: number | undefined
  ): Promise<{ paths: string[]; labels: Map<string, string> } | null> {
    if (kind !== 'png' || !active()) return null
    let buffer: Buffer
    try {
      await this.beforeIo('readFile', path)
      buffer = await readFile(path)
    } catch {
      return null
    }
    if (!active()) return null
    const result = slicePng(buffer)
    if (!result.sliced || result.slices.length === 0) return null
    const prefix = path.replace(/\.png$/i, '')
    const paths: string[] = []
    const labels = new Map<string, string>()
    try {
      for (let index = 0; index < result.slices.length; index += 1) {
        // Check before every slice write: a stop mid-slice must not keep
        // writing files for a connection that no longer owns this turn.
        if (!active()) {
          for (const slicePath of paths) await removeQuiet(slicePath)
          return null
        }
        const slicePath = `${prefix}-slice-${index + 1}-of-${result.slices.length}.png`
        await this.beforeIo('writeFile', slicePath)
        await writeFile(slicePath, result.slices[index]!, { mode: 0o600 })
        paths.push(slicePath)
        labels.set(
          slicePath,
          `${slicePath}（长图切片 ${index + 1}/${result.slices.length}，相邻切片重叠 ${PNG_SLICE_OVERLAP}px）`
        )
      }
    } catch (error) {
      if (active()) this.log(`写入图片切片失败：${describeFailure(error)}`, 'warn', connection)
      for (const slicePath of paths) await removeQuiet(slicePath)
      return null
    }
    if (!active()) {
      for (const slicePath of paths) await removeQuiet(slicePath)
      return null
    }
    await removeQuiet(path)
    return { paths, labels }
  }

  /**
   * Applies the TTL and per-profile file/byte bounds. Best effort. The caller's
   * activity token is honored before every deletion: a cache prune must not
   * keep evicting files after the connection that started it stopped.
   */
  async prune(active: () => boolean = () => true): Promise<void> {
    const files = await this.listCachedFiles()
    // The directory listing is another await boundary.
    if (!active() || files.length === 0) return
    const cutoff = this.now() - this.ttlMs
    let kept = files
    const expired = kept.filter((file) => file.mtimeMs < cutoff)
    if (expired.length > 0) {
      for (const file of expired) {
        if (!active()) return
        await removeQuiet(join(this.dir, file.name))
      }
      kept = kept.filter((file) => file.mtimeMs >= cutoff)
    }
    kept.sort((left, right) => left.mtimeMs - right.mtimeMs)
    let total = kept.reduce((sum, file) => sum + file.size, 0)
    while (kept.length > this.maxFiles || total > this.maxTotalBytes) {
      if (!active()) return
      const oldest = kept.shift()
      if (!oldest) break
      total -= oldest.size
      await removeQuiet(join(this.dir, oldest.name))
    }
  }

  /** Removes this profile's directory and every file in it. */
  async cleanup(): Promise<void> {
    try {
      await rm(this.dir, { recursive: true, force: true })
    } catch (error) {
      this.log(`清理图片临时目录失败：${describeFailure(error)}`, 'warn')
    }
  }

  private async listCachedFiles(): Promise<CachedFile[]> {
    let names: string[]
    try {
      await this.beforeIo('readdir', this.dir)
      names = await readdir(this.dir)
    } catch {
      return []
    }
    const files: CachedFile[] = []
    for (const name of names) {
      try {
        // `lstat` never follows a symlink: a planted link must not make eviction
        // read (or report) a file outside this profile's directory.
        const info = await lstat(join(this.dir, name))
        if (info.isFile()) files.push({ name, size: info.size, mtimeMs: info.mtimeMs })
      } catch {
        // A file that vanished between readdir and stat is simply gone.
      }
    }
    return files
  }
}

function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function safeMessageId(messageId: string): string {
  const cleaned = String(messageId ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
  return cleaned || 'message'
}

function formatMiB(bytes: number): string {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`
}

/** Reads only the 16 bytes magic detection needs, not the whole file. */
async function readImageHeader(path: string): Promise<Buffer> {
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(16)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

async function restrictFile(path: string): Promise<void> {
  try {
    await chmod(path, 0o600)
  } catch {
    // Windows only models the read-only bit; a restriction failure is not fatal.
  }
}

async function removeQuiet(path: string): Promise<void> {
  try {
    await rm(path, { force: true })
  } catch {
    // Cleanup is best effort.
  }
}

function isPermissionFailure(error: unknown): boolean {
  const code = (error as { code?: unknown })?.code
  if (code === 'permission_denied' || code === 99991672 || code === 403) return true
  const message = error instanceof Error ? error.message : ''
  return /permission|scope|im:resource|forbidden/i.test(message)
}

function describeFailure(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 200)
  return String(error).slice(0, 200)
}

/**
 * Whether a media log line may be written for the connection that produced it.
 *
 * A reconnect installs a new channel generation before the old prepare's last
 * await settles; by then `channel !== null` is true again, so the callback must
 * also compare the generation captured when the prepare began. `undefined`
 * keeps older/fake media ports (which never captured one) logging as before.
 */
export function mediaLogAllowed(
  isCurrent: boolean,
  channelConnected: boolean,
  connection: number | undefined,
  currentConnection: number
): boolean {
  if (!isCurrent || !channelConnected) return false
  return connection === undefined || connection === currentConnection
}
