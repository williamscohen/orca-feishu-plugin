// Dependency-free long-PNG slicing.
//
// Feishu displays an image with a limited aspect ratio, so a very tall chat
// screenshot becomes unreadable. This module parses a PNG, reverses its
// scanline filters, and re-encodes horizontal slices as independent PNGs using
// only `node:zlib`. It intentionally supports the common 8-bit non-interlaced
// color types (0, 2, 4, 6) and refuses anything else by returning the original
// bytes to the caller, which then forwards the file untouched.
//
// Safety: the parser is bounded before allocating or inflating anything. A
// width*height or inflated-scanline size over the documented limits aborts and
// the caller keeps the original file, so a crafted PNG cannot exhaust memory.
import { deflateSync, inflateSync } from 'node:zlib'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Refuse to process images larger than this many pixels. */
export const PNG_MAX_PIXELS = 16_000_000
/** Refuse to inflate more scanline data than this (64 MiB). */
export const PNG_MAX_RAW_BYTES = 64 * 1024 * 1024
/** A tall image is always sliced. */
export const PNG_LONG_HEIGHT = 2200
/** A narrower image is sliced earlier when it is at least this tall… */
export const PNG_NARROW_LONG_HEIGHT = 1600
/** …and this much taller than it is wide. */
export const PNG_NARROW_RATIO = 2.5
/** Target height of one output slice. */
export const PNG_SLICE_HEIGHT = 1400
/** Neighbouring slices overlap by this many rows. */
export const PNG_SLICE_OVERLAP = 100
/** Hard cap on output slices; the final slice covers the remainder. */
export const PNG_MAX_SLICES = 6

export type PngSkipReason =
  | 'not-png'
  | 'unsupported'
  | 'too-large'
  | 'not-long'
  | 'corrupt'

export interface PngSliceResult {
  /** True when `slices` holds re-encoded PNGs covering the whole image. */
  sliced: boolean
  width: number
  height: number
  slices: Buffer[]
  reason?: PngSkipReason
}

interface PngHeader {
  width: number
  height: number
  bitDepth: number
  colorType: number
  interlace: number
  channels: number
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

/** Standard PNG CRC-32 over a slice of `buffer`. */
export function crc32(buffer: Buffer, start = 0, end = buffer.length): number {
  let crc = 0xffffffff
  for (let index = start; index < end; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function channelsFor(colorType: number): number | null {
  switch (colorType) {
    case 0:
      return 1
    case 2:
      return 3
    case 4:
      return 2
    case 6:
      return 4
    default:
      return null
  }
}

interface HeaderResult {
  width: number
  height: number
  /** Null when the PNG is valid but uses a format this slicer does not handle. */
  header: PngHeader | null
}

/**
 * Reads the PNG signature and IHDR. `null` means "not a PNG" or a structurally
 * invalid header; a valid PNG in an unsupported format (16-bit, indexed color,
 * interlaced) still reports its real dimensions with `header: null`.
 */
function readHeader(buffer: Buffer): HeaderResult | null {
  if (buffer.length < 33) return null
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null
  const length = buffer.readUInt32BE(8)
  if (buffer.toString('ascii', 12, 16) !== 'IHDR' || length !== 13) return null
  if (buffer.length < 16 + 13 + 4) return null
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  const bitDepth = buffer[24]!
  const colorType = buffer[25]!
  const compression = buffer[26]!
  const filter = buffer[27]!
  const interlace = buffer[28]!
  // Compression and filter methods other than 0 are invalid PNGs, not merely
  // unsupported variants.
  if (width <= 0 || height <= 0 || compression !== 0 || filter !== 0) return null
  const channels = channelsFor(colorType)
  if (bitDepth !== 8 || channels === null || interlace !== 0) {
    return { width, height, header: null }
  }
  return { width, height, header: { width, height, bitDepth, colorType, interlace, channels } }
}

interface ParsedPng {
  header: PngHeader
  idat: Buffer
}

/** Walks the chunk list, checks CRCs, and concatenates every IDAT payload. */
function parseChunks(buffer: Buffer, header: PngHeader): ParsedPng | null {
  const idat: Buffer[] = []
  let sawIhdr = false
  let sawIend = false
  let offset = 8
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const typeStart = offset + 4
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    const crcEnd = dataEnd + 4
    if (dataEnd < dataStart || crcEnd > buffer.length) return null
    const type = buffer.toString('ascii', typeStart, dataStart)
    const expectedCrc = buffer.readUInt32BE(dataEnd)
    const actualCrc = crc32(buffer, typeStart, dataEnd)
    if (expectedCrc !== actualCrc) return null
    if (type === 'IHDR') {
      if (sawIhdr) return null
      sawIhdr = true
    } else if (type === 'IDAT') {
      idat.push(buffer.subarray(dataStart, dataEnd))
    } else if (type === 'IEND') {
      sawIend = true
      break
    }
    offset = crcEnd
  }
  if (!sawIhdr || !sawIend || idat.length === 0) return null
  return { header, idat: Buffer.concat(idat) }
}

function paeth(left: number, up: number, upperLeft: number): number {
  const estimate = left + up - upperLeft
  const distanceLeft = Math.abs(estimate - left)
  const distanceUp = Math.abs(estimate - up)
  const distanceUpperLeft = Math.abs(estimate - upperLeft)
  if (distanceLeft <= distanceUp && distanceLeft <= distanceUpperLeft) return left
  if (distanceUp <= distanceUpperLeft) return up
  return upperLeft
}

/** Reverses the five PNG scanline filters into one contiguous pixel buffer. */
function defilter(
  inflated: Buffer,
  width: number,
  height: number,
  channels: number
): Buffer | null {
  const stride = width * channels
  const expected = (stride + 1) * height
  if (inflated.length < expected) return null
  const out = Buffer.alloc(height * stride)
  for (let row = 0; row < height; row += 1) {
    const filter = inflated[row * (stride + 1)]!
    const inputOffset = row * (stride + 1) + 1
    const outputOffset = row * stride
    const previousOffset = outputOffset - stride
    for (let index = 0; index < stride; index += 1) {
      const raw = inflated[inputOffset + index]!
      const left = index >= channels ? out[outputOffset + index - channels]! : 0
      const up = row > 0 ? out[previousOffset + index]! : 0
      const upperLeft =
        row > 0 && index >= channels ? out[previousOffset + index - channels]! : 0
      let value: number
      switch (filter) {
        case 0:
          value = raw
          break
        case 1:
          value = raw + left
          break
        case 2:
          value = raw + up
          break
        case 3:
          value = raw + Math.floor((left + up) / 2)
          break
        case 4:
          value = raw + paeth(left, up, upperLeft)
          break
        default:
          return null
      }
      out[outputOffset + index] = value & 0xff
    }
  }
  return out
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuffer = Buffer.from(type, 'ascii')
  const crcInput = Buffer.concat([typeBuffer, data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(crcInput), 0)
  return Buffer.concat([length, typeBuffer, data, crc])
}

/** Encodes one 8-bit non-interlaced PNG from already-defiltered rows. */
function encodePng(header: PngHeader, rows: Buffer): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(header.width, 0)
  ihdr.writeUInt32BE(header.height, 4)
  ihdr[8] = header.bitDepth
  ihdr[9] = header.colorType
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  // Filter type 0 (None) keeps the encoder trivial and the output valid.
  const stride = header.width * header.channels
  const scanlines = Buffer.alloc((stride + 1) * header.height)
  for (let row = 0; row < header.height; row += 1) {
    scanlines[row * (stride + 1)] = 0
    rows.copy(scanlines, row * (stride + 1) + 1, row * stride, (row + 1) * stride)
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(scanlines)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** True when the image is tall enough to be split into readable slices. */
export function shouldSlicePng(width: number, height: number): boolean {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return false
  }
  if (height > PNG_LONG_HEIGHT) return true
  return height > PNG_NARROW_LONG_HEIGHT && height / width >= PNG_NARROW_RATIO
}

interface SlicePlan {
  start: number
  end: number
}

/**
 * Plans slice ranges. The last allowed slice always extends to the bottom so
 * no pixel row is dropped even when six 1400px slices cannot cover the image.
 *
 * Trade-off: with the 6-slice cap (`PNG_MAX_SLICES`) a very tall image yields
 * a final slice taller than `PNG_SLICE_HEIGHT` (it runs to the bottom). That
 * keeps every row reachable and avoids silently dropping the tail; Feishu may
 * still downscale that one tall slice, which is preferable to data loss.
 */
export function planSlices(height: number): SlicePlan[] {
  if (!Number.isFinite(height) || height <= 0) return []
  const plan: SlicePlan[] = []
  let start = 0
  while (start < height && plan.length < PNG_MAX_SLICES) {
    let end = Math.min(start + PNG_SLICE_HEIGHT, height)
    if (plan.length === PNG_MAX_SLICES - 1 && end < height) end = height
    plan.push({ start, end })
    if (end >= height) break
    start = end - PNG_SLICE_OVERLAP
  }
  return plan
}

/**
 * Slices a long PNG. Any unsupported or unsafe input returns `sliced: false`
 * with a reason and no buffers, so the caller keeps the original file.
 */
export function slicePng(buffer: Buffer): PngSliceResult {
  const head = readHeader(buffer)
  if (!head) {
    return { sliced: false, width: 0, height: 0, slices: [], reason: 'not-png' }
  }
  const base = {
    width: head.width,
    height: head.height,
    slices: [] as Buffer[]
  }
  if (!head.header) {
    return { ...base, sliced: false, reason: 'unsupported' }
  }
  const header = head.header
  if (!shouldSlicePng(header.width, header.height)) {
    return { ...base, sliced: false, reason: 'not-long' }
  }
  if (header.width * header.height > PNG_MAX_PIXELS) {
    return { ...base, sliced: false, reason: 'too-large' }
  }
  const stride = header.width * header.channels
  if ((stride + 1) * header.height > PNG_MAX_RAW_BYTES) {
    return { ...base, sliced: false, reason: 'too-large' }
  }
  const parsed = parseChunks(buffer, header)
  if (!parsed) return { ...base, sliced: false, reason: 'corrupt' }
  let inflated: Buffer
  try {
    inflated = inflateSync(parsed.idat, {
      maxOutputLength: PNG_MAX_RAW_BYTES
    })
  } catch (error) {
    // Distinguish a decompression bomb (the output cap was hit) from a damaged
    // deflate stream. Node reports the cap as a `RangeError`
    // (ERR_BUFFER_TOO_LARGE). `Z_BUF_ERROR` means a truncated/incomplete
    // stream, which is corruption, not an oversized output.
    const code = (error as { code?: unknown })?.code
    const tooLarge = error instanceof RangeError || code === 'ERR_BUFFER_TOO_LARGE'
    return { ...base, sliced: false, reason: tooLarge ? 'too-large' : 'corrupt' }
  }
  const pixels = defilter(inflated, header.width, header.height, header.channels)
  if (!pixels) return { ...base, sliced: false, reason: 'corrupt' }

  const slices: Buffer[] = []
  for (const { start, end } of planSlices(header.height)) {
    const sliceHeight = end - start
    const sliceHeader: PngHeader = { ...header, height: sliceHeight }
    slices.push(
      encodePng(sliceHeader, pixels.subarray(start * stride, end * stride))
    )
  }
  return { ...base, sliced: slices.length > 0, slices }
}
