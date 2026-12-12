// Test-only PNG encoder used to exercise the filter decoder and slicer. It
// emits real PNGs with chosen scanline filters; production never imports it.
import { deflateSync } from 'node:zlib'
import { crc32 } from '../src/png-slice'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function channelsFor(colorType: number): number {
  if (colorType === 0) return 1
  if (colorType === 2) return 3
  if (colorType === 4) return 2
  return 4
}

function paeth(left: number, up: number, upperLeft: number): number {
  const estimate = left + up - upperLeft
  const dl = Math.abs(estimate - left)
  const du = Math.abs(estimate - up)
  const dul = Math.abs(estimate - upperLeft)
  if (dl <= du && dl <= dul) return left
  if (du <= dul) return up
  return upperLeft
}

function filterRow(
  filter: number,
  row: Buffer,
  previous: Buffer,
  channels: number
): Buffer {
  const out = Buffer.alloc(row.length + 1)
  out[0] = filter
  for (let index = 0; index < row.length; index += 1) {
    const left = index >= channels ? row[index - channels]! : 0
    const up = previous[index] ?? 0
    const upperLeft = index >= channels ? (previous[index - channels] ?? 0) : 0
    let predicted: number
    switch (filter) {
      case 1:
        predicted = left
        break
      case 2:
        predicted = up
        break
      case 3:
        predicted = Math.floor((left + up) / 2)
        break
      case 4:
        predicted = paeth(left, up, upperLeft)
        break
      default:
        predicted = 0
    }
    out[index + 1] = (row[index]! - predicted) & 0xff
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

export interface PngFixtureOptions {
  width: number
  height: number
  colorType?: 0 | 2 | 3 | 4 | 6
  interlace?: number
  bitDepth?: number
  filterFor?: (row: number) => number
  corruptCrc?: boolean
}

/** Builds a valid PNG; pixel bytes are deterministic (`(x*7+y*13+c) & 0xff`). */
export function makePng(options: PngFixtureOptions): Buffer {
  const colorType = options.colorType ?? 6
  const channels = channelsFor(colorType)
  const { width, height } = options
  const stride = width * channels
  const filterFor = options.filterFor ?? (() => 0)
  const rows: Buffer[] = []
  let previous = Buffer.alloc(stride)
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(stride)
    for (let x = 0; x < stride; x += 1) row[x] = (x * 7 + y * 13 + (x % channels)) & 0xff
    rows.push(filterRow(filterFor(y), row, previous, channels))
    previous = row
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = options.bitDepth ?? 8
  ihdr[9] = colorType
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = options.interlace ?? 0
  const idat = chunk('IDAT', deflateSync(Buffer.concat(rows)))
  if (options.corruptCrc && idat.length > 0) {
    // Flip one CRC byte of the IDAT chunk (the last four bytes).
    idat[idat.length - 1] ^= 0xff
  }
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    idat,
    chunk('IEND', Buffer.alloc(0))
  ])
}

/**
 * A structurally valid PNG header with a tiny IDAT. Used to prove the size
 * guard runs before any large allocation (the payload is not the real size).
 */
export function makePngHeaderOnly(width: number, height: number, colorType = 0): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = colorType
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.from([0]))),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** The plain pixel bytes of a fixture (no filter bytes), for slice comparisons. */
export function fixturePixels(width: number, height: number, colorType = 6): Buffer {
  const channels = channelsFor(colorType)
  const stride = width * channels
  const out = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < stride; x += 1) {
      out[y * stride + x] = (x * 7 + y * 13 + (x % channels)) & 0xff
    }
  }
  return out
}
