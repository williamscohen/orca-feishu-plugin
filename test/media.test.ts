import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  attachmentBlock,
  detectImageMagic,
  inboundTextFor,
  MediaStore,
  MEDIA_MAX_IMAGES,
  MISSING_SCOPE_NOTE,
  safeProfileSegment,
  type MediaDownloader
} from '../src/media'
import { makePng } from './png-fixture'

function downloader(files: Record<string, Buffer | Error>): MediaDownloader & { calls: number } {
  const impl = {
    calls: 0,
    async downloadResourceToFile(
      _messageId: string,
      fileKey: string,
      _type: 'image',
      destPath: string
    ) {
      impl.calls += 1
      const value = files[fileKey]
      if (value instanceof Error) throw value
      if (!value) throw new Error('no such resource')
      await writeFile(destPath, value)
      return { bytesWritten: value.length }
    }
  }
  return impl
}

async function withRoot<T>(run: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), 'orca-media-test-'))
  try {
    return await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

function imageResource(fileKey: string): { type: string; fileKey: string } {
  return { type: 'image', fileKey }
}

test('a valid short PNG is downloaded and listed by absolute path', async () => {
  await withRoot(async (root) => {
    const png = makePng({ width: 20, height: 100, colorType: 6 })
    const store = new MediaStore({
      profileId: 'default',
      rootDir: root,
      download: downloader({ img_1: png })
    })
    const result = await store.prepare('om_1', [imageResource('img_1')])
    assert.equal(result.paths.length, 1)
    assert.match(result.paths[0]!, /\.png$/)
    assert.match(result.text, /\[Feishu 附件图片\]/)
    assert.match(result.text, /\.png/)
    const bytes = await readFile(result.paths[0]!)
    assert.deepEqual(bytes, png)
    assert.equal(store.directory, join(root, 'default'))
  })
})

test('a long PNG is sliced and the original file is removed', async () => {
  await withRoot(async (root) => {
    const png = makePng({ width: 20, height: 2300, colorType: 6 })
    const store = new MediaStore({
      profileId: 'long',
      rootDir: root,
      download: downloader({ img_long: png })
    })
    const result = await store.prepare('om_2', [imageResource('img_long')])
    assert.ok(result.paths.length >= 2)
    assert.match(result.text, /长图切片 1\/\d+/)
    const names = await readdir(store.directory)
    assert.equal(names.includes('om_2-1.png'), false, 'the unsliced original is deleted')
    for (const path of result.paths) {
      // The contract is a pure absolute path: annotations stay in `text`.
      assert.equal(path.includes('（'), false)
      const bytes = await readFile(path)
      assert.equal(detectImageMagic(bytes), 'png')
    }
  })
})

test('a non-image or oversized download is deleted and degraded', async () => {
  await withRoot(async (root) => {
    const store = new MediaStore({
      profileId: 'bad',
      rootDir: root,
      maxImageBytes: 16,
      download: downloader({
        fake: Buffer.from('not an image'),
        huge: Buffer.alloc(32, 0x89)
      })
    })
    const result = await store.prepare('om_3', [imageResource('fake'), imageResource('huge')])
    assert.equal(result.paths.length, 0)
    assert.equal(result.notes.length, 2)
    assert.ok(result.notes.some((note) => note.includes('格式不受支持')))
    assert.ok(result.notes.some((note) => note.includes('已跳过')))
    assert.deepEqual(await readdir(store.directory), [])
  })
})

test('only the first four images are processed and duplicates are skipped', async () => {
  await withRoot(async (root) => {
    const png = makePng({ width: 4, height: 4 })
    const files: Record<string, Buffer> = {}
    for (let index = 0; index < 6; index += 1) files[`img_${index}`] = png
    const store = new MediaStore({
      profileId: 'many',
      rootDir: root,
      download: downloader(files)
    })
    const result = await store.prepare(
      'om_4',
      [
        ...Array.from({ length: 6 }, (_, index) => imageResource(`img_${index}`)),
        imageResource('img_0')
      ]
    )
    assert.equal(result.paths.length, MEDIA_MAX_IMAGES)
    assert.ok(result.notes.some((note) => note.includes('超过')))
  })
})

test('the too-many note reflects the configured cap, not the module default', async () => {
  await withRoot(async (root) => {
    const png = makePng({ width: 4, height: 4 })
    const files: Record<string, Buffer> = {}
    for (let index = 0; index < 4; index += 1) files[`img_${index}`] = png
    const store = new MediaStore({
      profileId: 'cap',
      rootDir: root,
      maxImages: 2,
      download: downloader(files)
    })
    const result = await store.prepare('om_cap', [
      imageResource('img_0'),
      imageResource('img_1'),
      imageResource('img_2')
    ])
    assert.equal(result.paths.length, 2)
    assert.ok(result.notes.some((note) => note.includes('超过 2 张')))
    assert.ok(result.notes.every((note) => !note.includes('超过 4 张')))
  })
})

test('a symlinked media root is refused before any download writes through it', async (t) => {
  const realRoot = await mkdtemp(join(tmpdir(), 'orca-media-real-'))
  const linkParent = await mkdtemp(join(tmpdir(), 'orca-media-link-'))
  const linkRoot = join(linkParent, 'link')
  try {
    try {
      await symlink(realRoot, linkRoot, 'dir')
    } catch {
      t.skip('symlink creation is not permitted on this platform')
      return
    }
    const store = new MediaStore({
      profileId: 'linked',
      rootDir: linkRoot,
      download: downloader({ img: makePng({ width: 2, height: 2 }) })
    })
    const result = await store.prepare('om_link', [imageResource('img')])
    assert.equal(result.paths.length, 0)
    assert.match(result.text, /图片下载失败/)
  } finally {
    await rm(realRoot, { recursive: true, force: true })
    await rm(linkParent, { recursive: true, force: true })
  }
})

test('a missing im:resource scope becomes a clear non-blocking hint', async () => {
  await withRoot(async (root) => {
    const denied = Object.assign(new Error('permission denied'), { code: 'permission_denied' })
    const store = new MediaStore({
      profileId: 'scope',
      rootDir: root,
      download: downloader({ img_x: denied })
    })
    const result = await store.prepare('om_5', [imageResource('img_x')])
    assert.equal(result.paths.length, 0)
    assert.equal(result.notes[0], MISSING_SCOPE_NOTE)
    assert.match(result.text, /im:resource/)
    assert.match(result.text, /继续转交/)
  })
})

test('the cache applies TTL and file-count bounds, oldest first', async () => {
  await withRoot(async (root) => {
    const store = new MediaStore({
      profileId: 'prune',
      rootDir: root,
      ttlMs: 10_000,
      maxFiles: 2,
      now: () => 100_000,
      download: downloader({})
    })
    await mkdir(store.directory, { recursive: true })
    for (let index = 0; index < 4; index += 1) {
      const path = join(store.directory, `old-${index}.bin`)
      await writeFile(path, Buffer.alloc(4))
      // Fresh enough to survive the 10 s TTL but ordered oldest first.
      await utimes(path, new Date(99_000 + index), new Date(99_000 + index))
    }
    // An expired file is removed regardless of the count.
    const expired = join(store.directory, 'expired.bin')
    await writeFile(expired, Buffer.alloc(4))
    await utimes(expired, new Date(1_000), new Date(1_000))
    await store.prune()
    const names = (await readdir(store.directory)).sort()
    assert.equal(names.includes('expired.bin'), false)
    assert.deepEqual(names, ['old-2.bin', 'old-3.bin'])
  })
})

test('cleanup removes the profile directory', async () => {
  await withRoot(async (root) => {
    const store = new MediaStore({
      profileId: 'gone',
      rootDir: root,
      download: downloader({ img: makePng({ width: 2, height: 2 }) })
    })
    await store.prepare('om_7', [imageResource('img')])
    await stat(store.directory)
    await store.cleanup()
    await assert.rejects(stat(store.directory))
  })
})

test('inboundTextFor strips resource markers or degrades to a placeholder', () => {
  const resources = [imageResource('img_a'), imageResource('img_b')]
  assert.equal(inboundTextFor('看这个 ![image](img_a)', resources, true), '看这个')
  assert.equal(
    inboundTextFor('![image](img_a)', resources, false),
    '[图片]'
  )
  // A remote Markdown image is not a resource and survives untouched.
  assert.equal(
    inboundTextFor('![x](https://example.test/a.png)', resources, true),
    '![x](https://example.test/a.png)'
  )
})

test('profile segments and magic detection are defensive', () => {
  assert.equal(safeProfileSegment('app_1'), 'app_1')
  assert.equal(safeProfileSegment('../etc'), '___etc')
  assert.equal(safeProfileSegment(''), 'default')
  // Dots become underscores, so a traversal segment is inert rather than a path.
  assert.equal(safeProfileSegment('..'), '__')
  assert.equal(detectImageMagic(makePng({ width: 1, height: 1 })), 'png')
  assert.equal(detectImageMagic(Buffer.from([0xff, 0xd8, 0xff, 0x00])), 'jpeg')
  assert.equal(detectImageMagic(Buffer.from('GIF89a')), 'gif')
  assert.equal(detectImageMagic(Buffer.from('RIFFxxxxWEBP')), 'webp')
  assert.equal(detectImageMagic(Buffer.from('plain text')), null)
})

test('the attachment block is empty without paths or notes', () => {
  assert.equal(attachmentBlock([], []), '')
  assert.equal(attachmentBlock(['/tmp/a.png'], []), '[Feishu 附件图片]\n- /tmp/a.png')
  assert.match(attachmentBlock([], ['降级']), /降级/)
  assert.equal(
    attachmentBlock(['/tmp/a.png'], [], new Map([['/tmp/a.png', '/tmp/a.png（切片）']])),
    '[Feishu 附件图片]\n- /tmp/a.png（切片）'
  )
})
