import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync, inflateSync } from 'node:zlib'
import {
  crc32,
  PNG_LONG_HEIGHT,
  PNG_MAX_RAW_BYTES,
  PNG_MAX_SLICES,
  PNG_NARROW_LONG_HEIGHT,
  PNG_SLICE_HEIGHT,
  PNG_SLICE_OVERLAP,
  planSlices,
  shouldSlicePng,
  slicePng
} from '../src/png-slice'
import { fixturePixels, makePng, makePngHeaderOnly } from './png-fixture'

function outputPixels(png: Buffer, channels: number): { width: number; height: number; pixels: Buffer } {
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  const idat: Buffer[] = []
  let offset = 8
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('ascii', offset + 4, offset + 8)
    const start = offset + 8
    if (type === 'IDAT') idat.push(png.subarray(start, start + length))
    if (type === 'IEND') break
    offset = start + length + 4
  }
  const inflated = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const pixels = Buffer.alloc(stride * height)
  for (let row = 0; row < height; row += 1) {
    assert.equal(inflated[row * (stride + 1)], 0, 'slices are re-encoded with filter 0')
    inflated.copy(pixels, row * stride, row * (stride + 1) + 1, row * (stride + 1) + 1 + stride)
  }
  return { width, height, pixels }
}

test('the long-image trigger and slice plan respect the documented thresholds', () => {
  assert.equal(PNG_LONG_HEIGHT, 2200)
  assert.equal(PNG_NARROW_LONG_HEIGHT, 1600)
  assert.equal(shouldSlicePng(100, 2201), true)
  assert.equal(shouldSlicePng(1000, 2100), false)
  assert.equal(shouldSlicePng(500, 1700), true) // ratio 3.4
  assert.equal(shouldSlicePng(900, 1700), false) // ratio 1.89
  assert.equal(shouldSlicePng(0, 3000), false)

  const plan = planSlices(3200)
  assert.equal(plan[0]!.start, 0)
  assert.equal(plan[0]!.end, PNG_SLICE_HEIGHT)
  assert.equal(plan[1]!.start, PNG_SLICE_HEIGHT - PNG_SLICE_OVERLAP)
  assert.equal(plan[plan.length - 1]!.end, 3200)
  // The six-slice cap still covers the bottom row.
  const capped = planSlices(20_000)
  assert.equal(capped.length, PNG_MAX_SLICES)
  assert.equal(capped[capped.length - 1]!.end, 20_000)
})

test('a long PNG is sliced into valid PNGs that cover every row', () => {
  const png = makePng({ width: 20, height: 2300, colorType: 6 })
  const result = slicePng(png)
  assert.equal(result.sliced, true)
  assert.equal(result.width, 20)
  assert.equal(result.height, 2300)
  assert.ok(result.slices.length >= 2)
  const expected = fixturePixels(20, 2300, 6)
  const stride = 20 * 4
  let covered = 0
  for (const [index, slice] of result.slices.entries()) {
    const { width, height, pixels } = outputPixels(slice, 4)
    assert.equal(width, 20)
    assert.ok(height <= PNG_SLICE_HEIGHT)
    const start = index === 0 ? 0 : covered - PNG_SLICE_OVERLAP
    assert.deepEqual(
      pixels,
      expected.subarray(start * stride, (start + height) * stride),
      `slice ${index} rows match the source`
    )
    covered = start + height
  }
  assert.equal(covered, 2300)
})

test('all five PNG scanline filters are reversed correctly', () => {
  // Cycle through None, Sub, Up, Average and Paeth on successive rows.
  const png = makePng({ width: 6, height: 2300, colorType: 0, filterFor: (row) => row % 5 })
  const result = slicePng(png)
  assert.equal(result.sliced, true)
  const expected = fixturePixels(6, 2300, 0)
  let covered = 0
  for (const [index, slice] of result.slices.entries()) {
    const { height, pixels } = outputPixels(slice, 1)
    const start = index === 0 ? 0 : covered - PNG_SLICE_OVERLAP
    assert.deepEqual(pixels, expected.subarray(start * 6, (start + height) * 6))
    covered = start + height
  }
  assert.equal(covered, 2300)
})

test('RGB and grey+alpha color types are supported', () => {
  for (const colorType of [2, 4] as const) {
    const png = makePng({ width: 8, height: 2300, colorType })
    const result = slicePng(png)
    assert.equal(result.sliced, true, `color type ${colorType}`)
    const channels = colorType === 2 ? 3 : 2
    const { height, pixels } = outputPixels(result.slices[0]!, channels)
    assert.deepEqual(pixels, fixturePixels(8, height, colorType))
  }
})

test('unsupported, damaged and non-long inputs keep the original untouched', () => {
  assert.deepEqual(
    { sliced: slicePng(Buffer.from('not a png')).sliced, reason: slicePng(Buffer.from('not a png')).reason },
    { sliced: false, reason: 'not-png' }
  )
  // Valid PNGs in formats the slicer does not handle report `unsupported`
  // with their real dimensions, not a generic `not-png`.
  for (const png of [
    makePng({ width: 8, height: 2300, interlace: 1 }),
    makePng({ width: 8, height: 2300, bitDepth: 16 }),
    makePng({ width: 8, height: 2300, colorType: 3 })
  ]) {
    const result = slicePng(png)
    assert.equal(result.sliced, false)
    assert.equal(result.reason, 'unsupported')
    assert.equal(result.width, 8)
    assert.equal(result.height, 2300)
  }
  // A CRC mismatch is treated as corrupt.
  const corrupt = slicePng(makePng({ width: 8, height: 2300, corruptCrc: true }))
  assert.equal(corrupt.sliced, false)
  assert.equal(corrupt.reason, 'corrupt')
  // A short image is never touched.
  const short = slicePng(makePng({ width: 900, height: 1200 }))
  assert.equal(short.sliced, false)
  assert.equal(short.reason, 'not-long')
})

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuffer = Buffer.from(type, 'ascii')
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0)
  return Buffer.concat([length, typeBuffer, data, crc])
}

function pngWithIdat(width: number, height: number, idat: Buffer): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ])
}

test('a damaged deflate stream is corrupt, not too-large', () => {
  // Correct chunk CRCs but bytes that are not a valid deflate stream.
  const corrupt = slicePng(pngWithIdat(8, 2300, Buffer.from([0xff, 0xff, 0xff, 0xff])))
  assert.equal(corrupt.sliced, false)
  assert.equal(corrupt.reason, 'corrupt')
})

test('a truncated but valid deflate stream is corrupt, not too-large', () => {
  // A real deflate stream cut in half: zlib reports Z_BUF_ERROR (incomplete
  // input), which is damage rather than an oversized output.
  const full = deflateSync(Buffer.alloc((8 * 4 + 1) * 2300, 0))
  const truncated = full.subarray(0, Math.max(2, Math.floor(full.length / 2)))
  const result = slicePng(pngWithIdat(8, 2300, truncated))
  assert.equal(result.sliced, false)
  assert.equal(result.reason, 'corrupt')
})

test('a decompression bomb is reported as too-large, not corrupt', () => {
  // The IHDR fits every pre-inflate bound; only inflating past the output cap
  // reveals the bomb, so the zlib catch must map it to `too-large`.
  const bomb = slicePng(
    pngWithIdat(8, 2300, deflateSync(Buffer.alloc(PNG_MAX_RAW_BYTES + 1)))
  )
  assert.equal(bomb.sliced, false)
  assert.equal(bomb.reason, 'too-large')
})

test('the decompression bounds abort before allocating unbounded memory', () => {
  // 5000×5000 = 25M pixels, over the 16M pixel cap. The file itself stays tiny:
  // the guard must reject it from IHDR alone, before inflating anything.
  const bomb = makePngHeaderOnly(5000, 5000)
  const result = slicePng(bomb)
  assert.equal(result.sliced, false)
  assert.equal(result.reason, 'too-large')
})
