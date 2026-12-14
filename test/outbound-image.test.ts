import test from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  defaultOutboundImageRoots,
  extractLocalImageRefs,
  isDeniedOutboundPath,
  OutboundImageCollector,
  validateOutboundImage
} from '../src/outbound-image'
import { makePng } from './png-fixture'

async function withRoot<T>(run: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), 'orca-outbound-test-'))
  try {
    return await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

async function writePng(path: string): Promise<void> {
  await writeFile(path, makePng({ width: 4, height: 4 }))
}

test('only explicit absolute local Markdown images are extracted', () => {
  const fileUrl = pathToFileURL(join(tmpdir(), 'two.png')).href
  const refs = extractLocalImageRefs(
    [
      '![ok](/tmp/one.png)',
      `![file](${fileUrl})`,
      '![remote](https://example.test/a.png)',
      '![relative](pictures/a.png)',
      'a bare /tmp/three.png path',
      '![dup](/tmp/one.png)'
    ].join('\n')
  )
  // Duplicates stay in the extraction: the collector strips every marker,
  // including a second one with different alt text.
  assert.equal(refs.length, 3)
  assert.equal(refs[0]!.alt, 'ok')
  assert.equal(refs[1]!.alt, 'file')
  assert.equal(refs[2]!.alt, 'dup')
})

test('spaced paths work in angle brackets, bare form and file URIs', () => {
  const spaced = join(tmpdir(), 'orca shots', 'long screenshot.png')
  const fileUrl = pathToFileURL(spaced).href
  const refs = extractLocalImageRefs(
    [
      `![angle](<${spaced}>)`,
      `![bare](${spaced})`,
      `![encoded](${fileUrl})`,
      `![literal](${fileUrl.replace(/%20/g, ' ')})`
    ].join('\n')
  )
  assert.equal(refs.length, 4)
  for (const ref of refs) assert.equal(ref.path, spaced)
})

test('UNC, device and virtual filesystem paths are denied outright', () => {
  for (const path of [
    '\\\\server\\share\\a.png',
    '//server/share/a.png',
    '\\\\.\\pipe\\x',
    '\\\\?\\C:\\x.png',
    '/dev/zero',
    '/proc/self/environ',
    '/sys/kernel/x'
  ]) {
    assert.equal(isDeniedOutboundPath(path), true, path)
  }
  assert.equal(isDeniedOutboundPath('C:\\Temp\\a.png'), false)
  assert.equal(isDeniedOutboundPath('/tmp/a.png'), false)
})

test('realpath must stay inside an allowed root', async () => {
  await withRoot(async (root) => {
    const inside = join(root, 'inside.png')
    const outsideRoot = join(root, '..')
    await writePng(inside)
    const good = await validateOutboundImage(inside, { allowedRoots: [root] })
    assert.equal(good.ok, true)
    const outside = await validateOutboundImage(inside, {
      allowedRoots: [join(outsideRoot, 'some-other-root')]
    })
    assert.deepEqual(outside, { ok: false, reason: 'outside-root' })
  })
})

test('extension, magic and size are checked after realpath', async () => {
  await withRoot(async (root) => {
    const textPng = join(root, 'fake.png')
    await writeFile(textPng, 'this is not an image')
    assert.deepEqual(await validateOutboundImage(textPng, { allowedRoots: [root] }), {
      ok: false,
      reason: 'magic'
    })

    const wrongExt = join(root, 'image.txt')
    await writePng(wrongExt)
    assert.deepEqual(await validateOutboundImage(wrongExt, { allowedRoots: [root] }), {
      ok: false,
      reason: 'extension'
    })

    const big = join(root, 'big.png')
    await writePng(big)
    assert.deepEqual(
      await validateOutboundImage(big, { allowedRoots: [root], maxBytes: 4 }),
      { ok: false, reason: 'too-large' }
    )

    assert.deepEqual(
      await validateOutboundImage(join(root, 'missing.png'), { allowedRoots: [root] }),
      { ok: false, reason: 'missing' }
    )
  })
})

test('a symlink inside the root cannot escape to an outside file', async (t) => {
  await withRoot(async (root) => {
    const outsideDir = await mkdtemp(join(tmpdir(), 'orca-outside-'))
    try {
      const target = join(outsideDir, 'secret.png')
      await writePng(target)
      const link = join(root, 'link.png')
      try {
        await symlink(target, link, 'file')
      } catch {
        t.skip('symlink creation is not permitted on this platform')
        return
      }
      const result = await validateOutboundImage(link, { allowedRoots: [root] })
      assert.deepEqual(result, { ok: false, reason: 'outside-root' })
    } finally {
      await rm(outsideDir, { recursive: true, force: true })
    }
  })
})

test('the same path with different alt text is uploaded once and fully stripped', async () => {
  await withRoot(async (root) => {
    const path = join(root, 'same.png')
    await writePng(path)
    const fileUrl = pathToFileURL(path).href
    const collector = new OutboundImageCollector({ allowedRoots: [root] })
    const result = await collector.collect(
      `before ![one](${path}) middle ![two](<${path}>) ![three](${fileUrl}) after`
    )
    assert.equal(result.images.length, 1)
    assert.equal(result.text.includes(path), false)
    assert.equal(result.text.includes('!['), false)
    assert.match(result.text, /before/)
    assert.match(result.text, /after/)
  })
})

test('the collector reads a real path containing spaces', async () => {
  await withRoot(async (root) => {
    const dir = join(root, 'folder with spaces')
    await mkdir(dir, { recursive: true })
    const path = join(dir, 'long screenshot.png')
    await writePng(path)
    const collector = new OutboundImageCollector({ allowedRoots: [root] })
    const result = await collector.collect(`before ![shot](<${path}>) after`)
    assert.equal(result.images.length, 1)
    assert.equal(result.text.includes(path), false)
  })
})

test('the allowed roots are resolved once per collect, not once per image', async () => {
  await withRoot(async (root) => {
    const first = join(root, 'first.png')
    const second = join(root, 'second.png')
    await writePng(first)
    await writePng(second)
    let calls = 0
    const collector = new OutboundImageCollector({
      rootsProvider: async () => {
        calls += 1
        return [root]
      }
    })
    const result = await collector.collect(
      `![a](${first})\n![b](${second})\n![missing](${join(root, 'missing.png')})`
    )
    assert.equal(result.images.length, 2)
    assert.equal(calls, 1)
  })
})

test('the collector uploads valid images and leaves remote Markdown alone', async () => {
  await withRoot(async (root) => {
    const path = join(root, 'shot.png')
    await writePng(path)
    const collector = new OutboundImageCollector({ allowedRoots: [root] })
    const result = await collector.collect(
      `看这个 ![截图](${path}) 和 ![远端](https://example.test/a.png)`
    )
    assert.equal(result.images.length, 1)
    assert.equal(result.images[0]!.kind, 'png')
    assert.equal(result.text.includes(path), false)
    assert.match(result.text, /远端/)
    assert.match(result.text, /https:\/\/example\.test/)
  })
})

test('invalid local images become readable notices and never block text', async () => {
  await withRoot(async (root) => {
    const missing = join(root, 'missing.png')
    const text = `开始 ![图](${missing}) 结束`
    const collector = new OutboundImageCollector({ allowedRoots: [root] })
    const result = await collector.collect(text)
    assert.equal(result.images.length, 0)
    assert.match(result.text, /开始/)
    assert.match(result.text, /结束/)
    assert.match(result.text, /未发送：文件不存在/)
    assert.equal(result.text.includes(missing), false)
  })
})

test('at most four images are uploaded; the rest become a notice', async () => {
  await withRoot(async (root) => {
    const paths: string[] = []
    for (let index = 0; index < 5; index += 1) {
      const path = join(root, `img-${index}.png`)
      await writePng(path)
      paths.push(path)
    }
    const collector = new OutboundImageCollector({ allowedRoots: [root] })
    const result = await collector.collect(paths.map((path, i) => `![${i}](${path})`).join('\n'))
    assert.equal(result.images.length, 4)
    assert.match(result.text, /超过 4 张/)
  })
})

async function makeSessions(userData: string): Promise<void> {
  await mkdir(join(userData, 'agy-sessions', 'abc', 'brain'), { recursive: true })
  await mkdir(join(userData, 'agy-sessions', 'abc', 'artifacts'), { recursive: true })
}

function assertSessionRoots(roots: readonly string[], userData: string): void {
  assert.equal(roots.includes(tmpdir()), true)
  assert.equal(roots.includes(join(userData, 'agy-sessions', 'abc', 'brain')), true)
  assert.equal(roots.includes(join(userData, 'agy-sessions', 'abc', 'artifacts')), true)
  // The user-data root itself (config, caches, credentials) is never allowed.
  assert.equal(roots.includes(userData), false)
}

test('default roots discover both env vars and platform Orca directories', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-user-data-'))
  try {
    const explicit = join(root, 'explicit')
    const dev = join(root, 'dev')
    const appData = join(root, 'appdata')
    const home = join(root, 'home')
    const xdg = join(root, 'xdg')
    await makeSessions(explicit)
    await makeSessions(dev)
    await makeSessions(join(appData, 'orca'))
    await makeSessions(join(home, 'Library', 'Application Support', 'orca'))
    await makeSessions(join(home, '.config', 'orca'))
    await makeSessions(join(xdg, 'orca'))
    assertSessionRoots(
      await defaultOutboundImageRoots({ ORCA_USER_DATA_PATH: explicit }),
      explicit
    )
    assertSessionRoots(
      await defaultOutboundImageRoots({ ORCA_DEV_USER_DATA_PATH: dev }),
      dev
    )
    assertSessionRoots(
      await defaultOutboundImageRoots(
        { APPDATA: appData },
        { platform: 'win32' }
      ),
      join(appData, 'orca')
    )
    assertSessionRoots(
      await defaultOutboundImageRoots(
        {},
        { platform: 'darwin', home }
      ),
      join(home, 'Library', 'Application Support', 'orca')
    )
    assertSessionRoots(
      await defaultOutboundImageRoots(
        {},
        { platform: 'linux', home }
      ),
      join(home, '.config', 'orca')
    )
    assertSessionRoots(
      await defaultOutboundImageRoots(
        { XDG_CONFIG_HOME: xdg },
        { platform: 'linux', home }
      ),
      join(xdg, 'orca')
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('default session roots reject a brain/artifacts leaf that links outside', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'orca-root-link-'))
  try {
    const userData = join(root, 'user-data')
    const sessions = join(userData, 'agy-sessions')
    await mkdir(join(sessions, 'good', 'brain'), { recursive: true })
    await mkdir(join(sessions, 'good', 'artifacts'), { recursive: true })
    await mkdir(join(sessions, 'linked'), { recursive: true })
    const outside = join(root, 'outside')
    await mkdir(outside, { recursive: true })
    try {
      await symlink(outside, join(sessions, 'linked', 'brain'), process.platform === 'win32' ? 'junction' : 'dir')
    } catch {
      t.skip('directory link creation is not permitted on this platform')
      return
    }

    const roots = await defaultOutboundImageRoots({ ORCA_USER_DATA_PATH: userData })
    assert.equal(roots.includes(join(sessions, 'good', 'brain')), true)
    assert.equal(roots.includes(join(sessions, 'good', 'artifacts')), true)
    assert.equal(roots.includes(join(sessions, 'linked', 'brain')), false)
    assert.equal(roots.includes(outside), false)
    assert.equal(roots.includes(userData), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('images in fenced, inline and indented code are not extracted', () => {
  const refs = extractLocalImageRefs(
    [
      '![real](/tmp/real.png)',
      '```md',
      '![fenced](/tmp/fenced.png)',
      '``` note',
      '![still-fenced](/tmp/still.png)',
      '```',
      'inline `![inline](/tmp/inline.png)` code',
      '',
      '    ![indented](/tmp/indented.png)',
      '![after](/tmp/after.png)'
    ].join('\n')
  )
  assert.deepEqual(refs.map((ref) => ref.path), ['/tmp/real.png', '/tmp/after.png'])
})

test('the collector strips only the real marker, leaving a code-block copy intact', async () => {
  await withRoot(async (root) => {
    const path = join(root, 'shot.png')
    await writePng(path)
    const marker = `![shot](${path})`
    const source = `${marker}\n\n\`\`\`md\n${marker}\n\`\`\`\n`
    const collector = new OutboundImageCollector({ allowedRoots: [root] })
    const result = await collector.collect(source)
    assert.equal(result.images.length, 1)
    // The identical marker inside the fence is sample text, not a reference.
    assert.equal(result.text.split(marker).length - 1, 1)
    assert.match(result.text, /```md/)
  })
})
