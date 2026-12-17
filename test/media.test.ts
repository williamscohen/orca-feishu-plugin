import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  attachmentBlock,
  cleanupDefaultMediaRoot,
  detectImageMagic,
  FILE_BLOCK_HEADER,
  FILE_MISSING_SCOPE_NOTE,
  FILE_TYPE_NOTE,
  fileExtensionOf,
  inboundTextFor,
  isTextualContent,
  MediaStore,
  MEDIA_MAX_IMAGES,
  mediaLogAllowed,
  MEDIA_MAX_INBOUND_FILES,
  MISSING_SCOPE_NOTE,
  safeProfileSegment,
  sanitizedDisplayFileName,
  type MediaDownloader
} from '../src/media'
import { makePng } from './png-fixture'

function downloader(files: Record<string, Buffer | Error>): MediaDownloader & { calls: number } {
  const impl = {
    calls: 0,
    async downloadResourceToFile(
      _messageId: string,
      fileKey: string,
      _type: 'image' | 'file',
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

function deferred<T = void>(): {
  promise: Promise<T>
  resolve: (value: T | PromiseLike<T>) => void
} {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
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
    // Every slice shares the one per-call nonce and none keeps the old bare name.
    const nonces = new Set(
      names.map((name) => /^om_2-([0-9a-f]{8})-1-slice-\d+-of-\d+\.png$/.exec(name)?.[1])
    )
    assert.equal(nonces.has(undefined), false)
    assert.equal(nonces.size, 1)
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
  assert.match(attachmentBlock(['/tmp/a.txt'], [], new Map(), FILE_BLOCK_HEADER), /附件文件/)
})

function fileResource(fileKey: string, fileName?: string): {
  type: string
  fileKey: string
  fileName?: string
} {
  return fileName === undefined ? { type: 'file', fileKey } : { type: 'file', fileKey, fileName }
}

test('a valid inbound text file is stored under a generated name', async () => {
  await withRoot(async (root) => {
    const store = new MediaStore({
      profileId: 'files',
      rootDir: root,
      download: downloader({ f_1: Buffer.from('# title\nbody\n') })
    })
    const result = await store.prepareFiles('om_f1', [fileResource('f_1', 'report.md')])
    assert.equal(result.paths.length, 1)
    const path = result.paths[0]!
    assert.match(path, /om_f1-file-1-[0-9a-f]{8}\.md$/)
    assert.equal(path.includes('-file-'), true)
    assert.equal(path.includes('report'), false, 'the untrusted name never names the file')
    assert.match(result.text, /^\[Feishu 附件文件\]/)
    assert.match(result.text, /report\.md（\d+ 字节，不可信用户附件）：/)
    assert.match(result.text, /不可信用户附件/)
    assert.equal((await readFile(path)).toString(), '# title\nbody\n')
  })
})

test('unsupported extension, binary content, empty and oversized files are skipped', async () => {
  await withRoot(async (root) => {
    const store = new MediaStore({
      profileId: 'file-bad',
      rootDir: root,
      maxInboundFileBytes: 8,
      download: downloader({
        exe: Buffer.from('whatever'),
        binary: Buffer.from([0x4d, 0x5a, 0x00, 0x01]),
        empty: Buffer.alloc(0),
        big: Buffer.from('0123456789'),
        textzip: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x01])
      })
    })
    const result = await store.prepareFiles('om_f2', [
      fileResource('exe', 'run.exe'),
      fileResource('binary', 'payload.txt'),
      fileResource('empty', 'empty.txt'),
      fileResource('big', 'big.txt'),
      fileResource('textzip', 'archive.txt')
    ])
    assert.equal(result.paths.length, 0)
    assert.ok(result.notes.includes(FILE_TYPE_NOTE))
    assert.ok(result.notes.some((note) => note.includes('为空')))
    assert.ok(result.notes.some((note) => note.includes('超过')))
    assert.deepEqual(await readdir(store.directory), [])
  })
})

test('the inbound file cap reflects configuration and duplicates download once', async () => {
  await withRoot(async (root) => {
    const files: Record<string, Buffer> = {}
    for (let index = 0; index < 5; index += 1) files[`f_${index}`] = Buffer.from(`file ${index}`)
    const store = new MediaStore({
      profileId: 'file-cap',
      rootDir: root,
      maxInboundFiles: 2,
      download: downloader(files)
    })
    const result = await store.prepareFiles('om_f3', [
      fileResource('f_0', 'a.txt'),
      fileResource('f_0', 'a.txt'),
      fileResource('f_1', 'b.txt'),
      fileResource('f_2', 'c.txt')
    ])
    assert.equal(result.paths.length, 2)
    assert.ok(result.notes.some((note) => note.includes('超过 2 个')))
    assert.ok(result.notes.every((note) => !note.includes('超过 3 个')))
  })
})

test('a missing scope while downloading a file yields the file-specific hint', async () => {
  await withRoot(async (root) => {
    const denied = Object.assign(new Error('denied'), { code: 'permission_denied' })
    const store = new MediaStore({
      profileId: 'file-scope',
      rootDir: root,
      download: downloader({ f_x: denied })
    })
    const result = await store.prepareFiles('om_f4', [fileResource('f_x', 'notes.txt')])
    assert.equal(result.paths.length, 0)
    assert.deepEqual(result.notes, [FILE_MISSING_SCOPE_NOTE])
    assert.match(result.text, /im:resource/)
  })
})

test('prepareFiles with no file resources is a no-op', async () => {
  const store = new MediaStore({
    profileId: 'noop',
    rootDir: join(tmpdir(), 'orca-media-noop-never-created'),
    download: downloader({})
  })
  const result = await store.prepareFiles('om_f5', [imageResource('img')])
  assert.deepEqual(result, { text: '', paths: [], notes: [] })
  assert.equal(MEDIA_MAX_INBOUND_FILES, 3)
})

test('file names are sanitized and extensions are allowlisted', () => {
  assert.equal(fileExtensionOf('report.MD'), '.md')
  assert.equal(fileExtensionOf('../../etc/passwd'), null)
  assert.equal(fileExtensionOf('.env'), null)
  assert.equal(fileExtensionOf('run.exe'), null)
  assert.equal(fileExtensionOf(undefined), null)
  assert.equal(fileExtensionOf('noext'), null)
  assert.equal(sanitizedDisplayFileName('a‮b.txt', '.txt'), 'ab.txt')
  assert.equal(sanitizedDisplayFileName('', '.txt'), 'file.txt')
  assert.equal(sanitizedDisplayFileName('x'.repeat(200) + '.txt', '.txt').length, 80)
  assert.equal(isTextualContent(Buffer.from('plain\ntext\tok')), true)
  assert.equal(isTextualContent(Buffer.from([0x00, 0x41])), false)
  assert.equal(isTextualContent(Buffer.from('%PDF-1.7')), false)
  assert.equal(isTextualContent(Buffer.from([0xff, 0xd8, 0xff, 0x01])), false)
  assert.equal(isTextualContent(Buffer.alloc(100, 0x01)), false)
})

test('inboundTextFor strips or degrades message file markers only', () => {
  const resources = [fileResource('f_1', 'a.txt'), fileResource('f_2', 'b.txt')]
  assert.equal(
    inboundTextFor('请读 <file key="f_1" name="a.txt"/> 这份', resources, true, true),
    '请读  这份'
  )
  assert.equal(
    inboundTextFor('<file key="f_1" name="a.txt"/>', resources, true, false),
    '[文件]'
  )
  // A marker for another message is not ours and stays untouched.
  assert.equal(
    inboundTextFor('<file key="other"/>', resources, true, true),
    '<file key="other"/>'
  )
})

test('pruning never follows a symlink planted in the profile directory', async (t) => {
  const targetRoot = await mkdtemp(join(tmpdir(), 'orca-media-outside-'))
  try {
    const outside = join(targetRoot, 'target.txt')
    await writeFile(outside, 'keep me')
    await utimes(outside, new Date(1_000), new Date(1_000))
    await withRoot(async (root) => {
      const store = new MediaStore({
        profileId: 'link-prune',
        rootDir: root,
        ttlMs: 10_000,
        now: () => 100_000,
        download: downloader({})
      })
      await mkdir(store.directory, { recursive: true })
      try {
        await symlink(outside, join(store.directory, 'link.txt'), 'file')
      } catch {
        t.skip('symlink creation is not permitted on this platform')
        return
      }
      await store.prune()
      assert.equal((await readFile(outside)).toString(), 'keep me')
    })
  } finally {
    await rm(targetRoot, { recursive: true, force: true })
  }
})

test('invalidateActivity ends a parked image prepare without a late log or second download', async () => {
  await withRoot(async (root) => {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    let calls = 0
    const store = new MediaStore({
      profileId: 'activity-image',
      rootDir: root,
      log: (message) => logs.push(message),
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          calls += 1
          if (calls === 1) {
            entered.resolve()
            await release.promise
            throw new Error('late image failure')
          }
          const png = makePng({ width: 10, height: 10, colorType: 6 })
          await writeFile(destPath, png)
          return { bytesWritten: png.length }
        }
      }
    })
    const pending = store.prepare('om_activity', [
      imageResource('img_first'),
      imageResource('img_second')
    ])
    await entered.promise
    // The owner's stop/disconnect boundary: synchronous invalidation.
    store.invalidateActivity()
    release.resolve()
    const result = await pending

    assert.equal(calls, 1, 'no second image may start after invalidation')
    assert.deepEqual(result, { text: '', paths: [], notes: [] })
    assert.deepEqual(logs, [], 'no late failure log')
  })
})

test('invalidateActivity stops a parked file download before rename or log', async () => {
  await withRoot(async (root) => {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    const store = new MediaStore({
      profileId: 'activity-file',
      rootDir: root,
      log: (message) => logs.push(message),
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          entered.resolve()
          await release.promise
          await writeFile(destPath, 'plain text attachment')
          return { bytesWritten: 21 }
        }
      }
    })
    const pending = store.prepareFiles('om_activity_file', [fileResource('f_1', 'note.txt')])
    await entered.promise
    store.invalidateActivity()
    release.resolve()
    const result = await pending

    assert.deepEqual(result, { text: '', paths: [], notes: [] })
    assert.deepEqual(logs, [], 'no late failure log')
    const names = await readdir(store.directory)
    assert.equal(
      names.some((name) => name.endsWith('.txt')),
      false,
      'a stopped prepare must not rename the file into the cache'
    )
  })
})

test('a stop during a parked image rename removes the final file and returns EMPTY', async () => {
  await withRoot(async (root) => {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    const store = new MediaStore({
      profileId: 'rename-image',
      rootDir: root,
      log: (message) => logs.push(message),
      io: {
        async before(operation) {
          if (operation !== 'rename') return
          entered.resolve()
          await release.promise
        }
      },
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          const png = makePng({ width: 10, height: 10, colorType: 6 })
          await writeFile(destPath, png)
          return { bytesWritten: png.length }
        }
      }
    })
    const pending = store.prepare('om_rename', [imageResource('img')])
    await entered.promise
    store.invalidateActivity()
    release.resolve()
    const result = await pending

    assert.deepEqual(result, { text: '', paths: [], notes: [] })
    assert.deepEqual(logs, [])
    assert.deepEqual(await readdir(store.directory), [], 'the renamed final file must be removed')
  })
})

test('a stop during a parked file rename removes the final file and returns EMPTY', async () => {
  await withRoot(async (root) => {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    const store = new MediaStore({
      profileId: 'rename-file',
      rootDir: root,
      log: (message) => logs.push(message),
      io: {
        async before(operation) {
          if (operation !== 'rename') return
          entered.resolve()
          await release.promise
        }
      },
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          await writeFile(destPath, 'plain text attachment')
          return { bytesWritten: 21 }
        }
      }
    })
    const pending = store.prepareFiles('om_rename_file', [fileResource('f_1', 'note.txt')])
    await entered.promise
    store.invalidateActivity()
    release.resolve()
    const result = await pending

    assert.deepEqual(result, { text: '', paths: [], notes: [] })
    assert.deepEqual(logs, [])
    assert.deepEqual(await readdir(store.directory), [], 'the renamed final file must be removed')
  })
})

test('a stop during a parked slice write removes both the original and every slice', async () => {
  await withRoot(async (root) => {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    const store = new MediaStore({
      profileId: 'slice-window',
      rootDir: root,
      log: (message) => logs.push(message),
      io: {
        async before(operation) {
          if (operation !== 'writeFile') return
          entered.resolve()
          await release.promise
        }
      },
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          const png = makePng({ width: 20, height: 2300, colorType: 6 })
          await writeFile(destPath, png)
          return { bytesWritten: png.length }
        }
      }
    })
    const pending = store.prepare('om_slice_window', [imageResource('img')])
    await entered.promise
    store.invalidateActivity()
    release.resolve()
    const result = await pending

    assert.deepEqual(result, { text: '', paths: [], notes: [] })
    assert.deepEqual(logs, [])
    const names = await readdir(store.directory)
    assert.equal(
      names.some((name) => name.endsWith('.png')),
      false,
      'the original image and all slices must be removed'
    )
  })
})

test('a stop during a parked prune listing keeps seeds but discards this prepare image', async () => {
  await withRoot(async (root) => {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    const store = new MediaStore({
      profileId: 'prune-window',
      rootDir: root,
      ttlMs: 10_000,
      now: () => 100_000,
      maxFiles: 1,
      log: (message) => logs.push(message),
      io: {
        async before(operation) {
          if (operation !== 'readdir') return
          entered.resolve()
          await release.promise
        }
      },
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          const png = makePng({ width: 10, height: 10, colorType: 6 })
          await writeFile(destPath, png)
          return { bytesWritten: png.length }
        }
      }
    })
    // POSIX: the store refuses a pre-created profile directory that is not
    // private (mode & 0o077), so seed it with the same mode it creates.
    await mkdir(store.directory, { recursive: true, mode: 0o700 })
    const expired = join(store.directory, 'seed-expired.txt')
    await writeFile(expired, 'old')
    await utimes(expired, new Date(1_000), new Date(1_000))
    // A second, recent file makes the cache exceed `maxFiles`, so the prune
    // would also evict one file from the over-limit loop.
    const recent = join(store.directory, 'seed-recent.txt')
    await writeFile(recent, 'new')
    await utimes(recent, new Date(), new Date())

    const pending = store.prepare('om_prune', [imageResource('img')])
    await entered.promise
    store.invalidateActivity()
    release.resolve()
    const result = await pending

    assert.deepEqual(result, { text: '', paths: [], notes: [] })
    assert.deepEqual(logs, [])
    // Neither the expired seed nor an over-limit candidate may be deleted by a
    // prune that ignored the activity token after listCachedFiles() returned.
    assert.equal((await readFile(expired)).toString(), 'old')
    assert.equal((await readFile(recent)).toString(), 'new')
    // The image this prepare already renamed into the cache belongs to the
    // stale turn too: EMPTY must not leave it behind.
    assert.deepEqual(
      (await readdir(store.directory)).sort(),
      ['seed-expired.txt', 'seed-recent.txt'],
      'only the pre-existing seeds may remain'
    )
  })
})

test('a stop during the second image rename discards the first completed image', async () => {
  await withRoot(async (root) => {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    let renames = 0
    const store = new MediaStore({
      profileId: 'second-image',
      rootDir: root,
      log: (message) => logs.push(message),
      io: {
        async before(operation) {
          if (operation !== 'rename') return
          renames += 1
          if (renames !== 2) return
          entered.resolve()
          await release.promise
        }
      },
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          const png = makePng({ width: 10, height: 10, colorType: 6 })
          await writeFile(destPath, png)
          return { bytesWritten: png.length }
        }
      }
    })
    const pending = store.prepare('om_two', [imageResource('a'), imageResource('b')])
    await entered.promise
    store.invalidateActivity()
    release.resolve()
    const result = await pending

    assert.deepEqual(result, { text: '', paths: [], notes: [] })
    assert.deepEqual(logs, [])
    assert.deepEqual(await readdir(store.directory), [], 'neither the first nor the second image may remain')
  })
})

test('a stop during the second file rename discards the first completed file', async () => {
  await withRoot(async (root) => {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    let renames = 0
    const store = new MediaStore({
      profileId: 'second-file',
      rootDir: root,
      log: (message) => logs.push(message),
      io: {
        async before(operation) {
          if (operation !== 'rename') return
          renames += 1
          if (renames !== 2) return
          entered.resolve()
          await release.promise
        }
      },
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          await writeFile(destPath, 'plain text attachment')
          return { bytesWritten: 21 }
        }
      }
    })
    const pending = store.prepareFiles('om_two_files', [
      fileResource('a', 'a.txt'),
      fileResource('b', 'b.txt')
    ])
    await entered.promise
    store.invalidateActivity()
    release.resolve()
    const result = await pending

    assert.deepEqual(result, { text: '', paths: [], notes: [] })
    assert.deepEqual(logs, [])
    assert.deepEqual(await readdir(store.directory), [], 'neither completed file may remain')
  })
})

test('a stop during the prune after slicing discards every slice this prepare kept', async () => {
  await withRoot(async (root) => {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    const store = new MediaStore({
      profileId: 'slice-prune',
      rootDir: root,
      log: (message) => logs.push(message),
      io: {
        async before(operation) {
          if (operation !== 'readdir') return
          entered.resolve()
          await release.promise
        }
      },
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          const png = makePng({ width: 20, height: 2300, colorType: 6 })
          await writeFile(destPath, png)
          return { bytesWritten: png.length }
        }
      }
    })
    const pending = store.prepare('om_slice_prune', [imageResource('img')])
    await entered.promise
    store.invalidateActivity()
    release.resolve()
    const result = await pending

    assert.deepEqual(result, { text: '', paths: [], notes: [] })
    assert.deepEqual(logs, [])
    assert.deepEqual(await readdir(store.directory), [], 'the original and every slice must be removed')
  })
})

test('a stop during the file prune listing keeps seeds but discards this prepare file', async () => {
  await withRoot(async (root) => {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    const store = new MediaStore({
      profileId: 'files-prune',
      rootDir: root,
      ttlMs: 10_000,
      now: () => 100_000,
      maxFiles: 1,
      log: (message) => logs.push(message),
      io: {
        async before(operation) {
          if (operation !== 'readdir') return
          entered.resolve()
          await release.promise
        }
      },
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          await writeFile(destPath, 'plain text attachment')
          return { bytesWritten: 21 }
        }
      }
    })
    await mkdir(store.directory, { recursive: true, mode: 0o700 })
    const expired = join(store.directory, 'seed-expired.txt')
    await writeFile(expired, 'old')
    await utimes(expired, new Date(1_000), new Date(1_000))
    const recent = join(store.directory, 'seed-recent.txt')
    await writeFile(recent, 'new')
    await utimes(recent, new Date(), new Date())

    const pending = store.prepareFiles('om_files_prune', [fileResource('f', 'note.txt')])
    await entered.promise
    store.invalidateActivity()
    release.resolve()
    const result = await pending

    assert.deepEqual(result, { text: '', paths: [], notes: [] })
    assert.deepEqual(logs, [])
    assert.deepEqual(
      (await readdir(store.directory)).sort(),
      ['seed-expired.txt', 'seed-recent.txt'],
      'only the pre-existing seeds may remain'
    )
  })
})

test('a normal failure of one file keeps the earlier completed file', async () => {
  await withRoot(async (root) => {
    const logs: string[] = []
    const store = new MediaStore({
      profileId: 'partial-file',
      rootDir: root,
      log: (message) => logs.push(message),
      download: {
        async downloadResourceToFile(_messageId, fileKey, _type, destPath) {
          if (fileKey === 'bad') throw new Error('network failed')
          await writeFile(destPath, 'plain text attachment')
          return { bytesWritten: 21 }
        }
      }
    })
    const result = await store.prepareFiles('om_partial', [
      fileResource('ok', 'a.txt'),
      fileResource('bad', 'b.txt')
    ])

    assert.equal(result.paths.length, 1, 'the completed file must stay in the result')
    assert.match(result.text, /a\.txt/)
    assert.ok(await stat(result.paths[0]!))
    assert.equal(logs.length, 1)
    assert.deepEqual(logs[0]!.includes('下载文件失败'), true)
  })
})

test('cleanupDefaultMediaRoot leaves caller roots alone and removes its own empty root', async () => {
  await withRoot(async (root) => {
    const store = new MediaStore({ profileId: 'caller', rootDir: root, download: downloader({}) })
    await store.prepare('om_8', [imageResource('img')]).catch(() => undefined)
    await cleanupDefaultMediaRoot()
    // A caller-supplied root is never the module's default root.
    assert.ok(await stat(root))
  })
  const store = new MediaStore({
    profileId: 'own-root',
    download: downloader({ img: makePng({ width: 2, height: 2 }) })
  })
  await store.prepare('om_9', [imageResource('img')])
  const root = join(store.directory, '..')
  await store.cleanup()
  await cleanupDefaultMediaRoot()
  await assert.rejects(stat(root))
})

test('a media log needs the connection generation that started the prepare', () => {
  assert.equal(mediaLogAllowed(true, true, 2, 2), true)
  // The reconnect case: a channel is connected again, but this log belongs to
  // the generation before it.
  assert.equal(
    mediaLogAllowed(true, true, 2, 4),
    false,
    'a stale connection generation must be dropped even while a channel is connected'
  )
  assert.equal(mediaLogAllowed(true, false, 2, 2), false)
  assert.equal(mediaLogAllowed(false, true, 2, 2), false)
  // A port that never captured a generation keeps the old behavior.
  assert.equal(mediaLogAllowed(true, true, undefined, 4), true)
})

test('prepare and prepareFiles temp downloads use a fresh 8-hex nonce per call', async () => {
  await withRoot(async (root) => {
    const tempNames: string[] = []
    const store = new MediaStore({
      profileId: 'nonce-temp',
      rootDir: root,
      download: {
        async downloadResourceToFile(_messageId, fileKey, _type, destPath) {
          tempNames.push(destPath)
          const bytes =
            fileKey === 'img'
              ? makePng({ width: 2, height: 2, colorType: 6 })
              : Buffer.from('text attachment body')
          await writeFile(destPath, bytes)
          return { bytesWritten: bytes.length }
        }
      }
    })
    await store.prepare('om_t', [imageResource('img')])
    await store.prepare('om_t', [imageResource('img')])
    await store.prepareFiles('om_t', [fileResource('f_1', 'a.txt')])
    await store.prepareFiles('om_t', [fileResource('f_1', 'a.txt')])
    assert.equal(tempNames.length, 4)
    assert.match(tempNames[0]!, /om_t-[0-9a-f]{8}-1\.download$/)
    assert.match(tempNames[1]!, /om_t-[0-9a-f]{8}-1\.download$/)
    assert.notEqual(tempNames[0], tempNames[1])
    assert.match(tempNames[2]!, /om_t-file-[0-9a-f]{8}-1\.download$/)
    assert.match(tempNames[3]!, /om_t-file-[0-9a-f]{8}-1\.download$/)
    assert.notEqual(tempNames[2], tempNames[3])
  })
})

test('a parked prepare and a fresh prepare of the same message never collide on paths', async () => {
  await withRoot(async (root) => {
    let parked = false
    const entered = deferred()
    const release = deferred()
    const png = makePng({ width: 20, height: 2300, colorType: 6 })
    const store = new MediaStore({
      profileId: 'nonce-collision',
      rootDir: root,
      io: {
        async before(operation) {
          if (operation !== 'rename' || parked) return
          parked = true
          entered.resolve()
          await release.promise
        }
      },
      download: {
        async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
          await writeFile(destPath, png)
          return { bytesWritten: png.length }
        }
      }
    })
    const first = store.prepare('om_same', [imageResource('img')])
    await entered.promise
    // The second prepare runs to completion while the first is parked before
    // its rename. It owns a different nonce, so its final image and slices sit
    // at different paths from the first call's.
    const second = await store.prepare('om_same', [imageResource('img')])
    assert.ok(second.paths.length >= 2)
    store.invalidateActivity()
    release.resolve()
    const firstResult = await first
    assert.deepEqual(firstResult, { text: '', paths: [], notes: [] })
    // The invalidated first prepare cleaned up only its own nonce paths; every
    // slice returned by the completed second prepare is still intact.
    for (const path of second.paths) {
      assert.equal(detectImageMagic(await readFile(path)), 'png')
    }
    const names = await readdir(store.directory)
    assert.ok(names.length >= second.paths.length)
    for (const name of names) {
      assert.match(name, /^om_same-[0-9a-f]{8}-1-slice-\d+-of-\d+\.png$/)
    }
  })
})


test('media failure logs carry warn level and the connection generation', async () => {
  await withRoot(async (root) => {
    const logs: Array<{ message: string; level?: string; connection?: number }> = []
    const store = new MediaStore({
      profileId: 'levels',
      rootDir: root,
      connection: () => 7,
      log: (message, level, connection) => logs.push({ message, level, connection }),
      download: downloader({ img: new Error('image down') })
    })
    await store.prepare('om_levels', [imageResource('img')])
    const failed = logs.find((entry) => entry.message.includes('下载图片失败'))
    assert.ok(failed)
    assert.equal(failed!.level, 'warn')
    assert.equal(failed!.connection, 7)
  })
})
