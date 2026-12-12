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
  stat,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MessageResource } from './policy'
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
    type: 'image',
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
  log?: (message: string) => void
  maxImages?: number
  maxImageBytes?: number
  ttlMs?: number
  maxFiles?: number
  maxTotalBytes?: number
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

/** Reflects the configured per-message cap, not just the module default. */
function tooManyNote(maxImages: number): string {
  return `本条消息的图片超过 ${maxImages} 张，仅处理前 ${maxImages} 张。`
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
  transferEnabled: boolean
): string {
  const text = typeof content === 'string' ? content : ''
  const keys = new Set(
    (resources ?? [])
      .filter((resource) => resource?.type === 'image' && typeof resource.fileKey === 'string')
      .map((resource) => resource.fileKey as string)
  )
  if (keys.size === 0) return text
  const replaced = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (match, _alt: string, target: string) => {
    if (!keys.has(target)) return match
    return transferEnabled ? '' : '[图片]'
  })
  return transferEnabled ? replaced.replace(/[ \t]+\n/g, '\n').trim() : replaced
}

/**
 * The handoff block listing kept files and degradations. `labels` only
 * changes the rendered line (for slice numbering); `paths` stays pure.
 */
export function attachmentBlock(
  paths: readonly string[],
  notes: readonly string[],
  labels: ReadonlyMap<string, string> = new Map()
): string {
  if (paths.length === 0 && notes.length === 0) return ''
  const lines = ['[Feishu 附件图片]']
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
  private readonly log: (message: string) => void
  private readonly maxImages: number
  private readonly maxImageBytes: number
  private readonly ttlMs: number
  private readonly maxFiles: number
  private readonly maxTotalBytes: number

  constructor(options: MediaStoreOptions) {
    this.profileId = safeProfileSegment(options.profileId)
    this.download = options.download
    this.rootDir = options.rootDir ?? mediaRoot()
    this.dir = join(this.rootDir, this.profileId)
    this.now = options.now ?? Date.now
    this.log = options.log ?? (() => undefined)
    this.maxImages = positive(options.maxImages, MEDIA_MAX_IMAGES)
    this.maxImageBytes = positive(options.maxImageBytes, MEDIA_MAX_IMAGE_BYTES)
    this.ttlMs = positive(options.ttlMs, MEDIA_TTL_MS)
    this.maxFiles = positive(options.maxFiles, MEDIA_MAX_FILES)
    this.maxTotalBytes = positive(options.maxTotalBytes, MEDIA_MAX_TOTAL_BYTES)
  }

  /** The directory this profile writes to; exposed for tests and diagnostics. */
  get directory(): string {
    return this.dir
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
      this.log(`创建图片临时目录失败：${describeFailure(error)}`)
      return { text: attachmentBlock([], [DOWNLOAD_FAILED_NOTE]), paths: [], notes: [DOWNLOAD_FAILED_NOTE] }
    }

    const paths: string[] = []
    const labels = new Map<string, string>()
    const base = safeMessageId(messageId)
    for (const [index, resource] of unique.entries()) {
      const fileKey = (resource.fileKey as string).trim()
      const ordinal = index + 1
      const downloaded = join(this.dir, `${base}-${ordinal}.download`)
      let magic: ImageKind | null = null
      try {
        await this.download.downloadResourceToFile(messageId, fileKey, 'image', downloaded)
        // The downloader writes to a path we chose, but a hostile local user
        // could race a symlink in. Reject anything that is not a regular file
        // before statting or reading its header.
        const linked = await lstat(downloaded)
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
        if (!magic) {
          await removeQuiet(downloaded)
          notes.push('图片格式不受支持（仅支持 PNG / JPEG / GIF / WebP），已跳过。')
          continue
        }
        await restrictFile(downloaded)
        const finalPath = join(this.dir, `${base}-${ordinal}${extensionForKind(magic)}`)
        await rename(downloaded, finalPath)
        if (magic === 'png' && linked.size <= this.maxImageBytes) {
          const sliced = await this.maybeSlice(finalPath, magic)
          if (sliced) {
            paths.push(...sliced.paths)
            for (const [path, label] of sliced.labels) labels.set(path, label)
            continue
          }
        }
        paths.push(finalPath)
      } catch (error) {
        await removeQuiet(downloaded)
        if (isPermissionFailure(error)) notes.push(MISSING_SCOPE_NOTE)
        else notes.push(DOWNLOAD_FAILED_NOTE)
        this.log(`下载图片失败：${describeFailure(error)}`)
      }
    }

    await this.prune()
    // `paths` stays a pure absolute-path list; slice numbering is a display
    // label only.
    const text = attachmentBlock(paths, notes, labels)
    return { text, paths, notes }
  }

  /** Slices one long PNG in place; returns pure slice paths, or null to keep it. */
  private async maybeSlice(
    path: string,
    kind: ImageKind
  ): Promise<{ paths: string[]; labels: Map<string, string> } | null> {
    if (kind !== 'png') return null
    let buffer: Buffer
    try {
      buffer = await readFile(path)
    } catch {
      return null
    }
    const result = slicePng(buffer)
    if (!result.sliced || result.slices.length === 0) return null
    const prefix = path.replace(/\.png$/i, '')
    const paths: string[] = []
    const labels = new Map<string, string>()
    try {
      for (let index = 0; index < result.slices.length; index += 1) {
        const slicePath = `${prefix}-slice-${index + 1}-of-${result.slices.length}.png`
        await writeFile(slicePath, result.slices[index]!, { mode: 0o600 })
        paths.push(slicePath)
        labels.set(
          slicePath,
          `${slicePath}（长图切片 ${index + 1}/${result.slices.length}，相邻切片重叠 ${PNG_SLICE_OVERLAP}px）`
        )
      }
    } catch (error) {
      this.log(`写入图片切片失败：${describeFailure(error)}`)
      for (const slicePath of paths) await removeQuiet(slicePath)
      return null
    }
    await removeQuiet(path)
    return { paths, labels }
  }

  /** Applies the TTL and per-profile file/byte bounds. Best effort. */
  async prune(): Promise<void> {
    const files = await this.listCachedFiles()
    if (files.length === 0) return
    const cutoff = this.now() - this.ttlMs
    let kept = files
    const expired = kept.filter((file) => file.mtimeMs < cutoff)
    if (expired.length > 0) {
      for (const file of expired) await removeQuiet(join(this.dir, file.name))
      kept = kept.filter((file) => file.mtimeMs >= cutoff)
    }
    kept.sort((left, right) => left.mtimeMs - right.mtimeMs)
    let total = kept.reduce((sum, file) => sum + file.size, 0)
    while (kept.length > this.maxFiles || total > this.maxTotalBytes) {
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
      this.log(`清理图片临时目录失败：${describeFailure(error)}`)
    }
  }

  private async listCachedFiles(): Promise<CachedFile[]> {
    let names: string[]
    try {
      names = await readdir(this.dir)
    } catch {
      return []
    }
    const files: CachedFile[] = []
    for (const name of names) {
      try {
        const info = await stat(join(this.dir, name))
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
