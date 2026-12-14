import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  extractLocalFileRefs,
  maskCodeSpans,
  OUTBOUND_MAX_FILE_BYTES,
  OutboundFileCollector,
  safeOutboundFileName,
  validateOutboundFile
} from '../src/outbound-file'

async function withRoot<T>(run: (root: string) => Promise<T>): Promise<T> {
  const root = await mkdtemp(join(tmpdir(), 'orca-outbound-file-test-'))
  try {
    return await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('only explicit absolute local Markdown links are extracted', () => {
  const fileUrl = pathToFileURL(join(tmpdir(), 'report.md')).href
  const refs = extractLocalFileRefs(
    [
      '[ok](/tmp/report.txt)',
      `[file](${fileUrl})`,
      '[remote](https://example.test/a.txt)',
      '[relative](reports/a.txt)',
      'a bare /tmp/bare.txt path',
      '![image](/tmp/a.png)',
      '[dup](/tmp/report.txt)'
    ].join('\n')
  )
  assert.equal(refs.length, 3)
  assert.equal(refs[0]!.label, 'ok')
  assert.equal(refs[1]!.label, 'file')
  assert.equal(refs[2]!.label, 'dup')
})

test('fenced code blocks and inline code never upload files', () => {
  const text = [
    '[real](/tmp/real.txt)',
    '```md',
    '[fenced](/tmp/fenced.txt)',
    '```',
    '~~~',
    '[tilde](/tmp/tilde.txt)',
    '~~~',
    'inline `[inline](/tmp/inline.txt)` code',
    'double ``[double](/tmp/double.txt)`` code'
  ].join('\n')
  const refs = extractLocalFileRefs(text)
  assert.deepEqual(refs.map((ref) => ref.path), ['/tmp/real.txt'])
  const masked = maskCodeSpans(text)
  assert.equal(masked.includes('/tmp/fenced.txt'), false)
  assert.equal(masked.includes('/tmp/inline.txt'), false)
  assert.equal(masked.length, text.length, 'the mask preserves offsets')
})

test('an unterminated fence masks the rest of the reply', () => {
  const text = '[before](/tmp/before.txt)\n```\n[after](/tmp/after.txt)'
  assert.deepEqual(extractLocalFileRefs(text).map((ref) => ref.path), ['/tmp/before.txt'])
})

test('path style checks: UNC/device paths, roots, sensitive segments and extensions', async () => {
  assert.deepEqual(
    await validateOutboundFile('\\\\server\\share\\a.txt', { allowedRoots: ['/tmp'] }),
    { ok: false, reason: 'denied-path' }
  )
  assert.deepEqual(
    await validateOutboundFile('relative/a.txt', { allowedRoots: ['/tmp'] }),
    { ok: false, reason: 'not-absolute' }
  )
  await withRoot(async (root) => {
    await writeFile(join(root, 'report.txt'), 'hello')
    const good = await validateOutboundFile(join(root, 'report.txt'), { allowedRoots: [root] })
    assert.equal(good.ok, true)
    if (good.ok) {
      assert.equal(good.fileName, 'report.txt')
      assert.equal(good.buffer.toString(), 'hello')
    }
    const outside = await validateOutboundFile(join(root, 'report.txt'), {
      allowedRoots: [join(root, 'other')]
    })
    assert.deepEqual(outside, { ok: false, reason: 'outside-root' })

    const exe = join(root, 'run.exe')
    await writeFile(exe, 'MZ fake')
    assert.deepEqual(await validateOutboundFile(exe, { allowedRoots: [root] }), {
      ok: false,
      reason: 'extension'
    })

    const key = join(root, 'server.pem')
    await writeFile(key, 'secret')
    assert.deepEqual(await validateOutboundFile(key, { allowedRoots: [root] }), {
      ok: false,
      reason: 'sensitive'
    })

    const sshDir = join(root, '.ssh')
    await (await import('node:fs/promises')).mkdir(sshDir)
    const sshFile = join(sshDir, 'config.txt')
    await writeFile(sshFile, 'host')
    assert.deepEqual(await validateOutboundFile(sshFile, { allowedRoots: [root] }), {
      ok: false,
      reason: 'sensitive'
    })
  })
})

test('empty, oversized and non-file targets are refused', async () => {
  await withRoot(async (root) => {
    const empty = join(root, 'empty.txt')
    await writeFile(empty, '')
    assert.deepEqual(await validateOutboundFile(empty, { allowedRoots: [root] }), {
      ok: false,
      reason: 'empty'
    })
    const big = join(root, 'big.txt')
    await writeFile(big, 'abcdef')
    assert.deepEqual(
      await validateOutboundFile(big, { allowedRoots: [root], maxBytes: 3 }),
      { ok: false, reason: 'too-large' }
    )
    assert.deepEqual(await validateOutboundFile(join(root, 'missing.txt'), { allowedRoots: [root] }), {
      ok: false,
      reason: 'missing'
    })
    assert.deepEqual(await validateOutboundFile(root, { allowedRoots: [root] }), {
      ok: false,
      reason: 'extension'
    })
  })
})

test('the collector strips accepted links and never leaks a local path', async () => {
  await withRoot(async (root) => {
    const file = join(root, 'report.md')
    await writeFile(file, '# report')
    const collector = new OutboundFileCollector({ allowedRoots: [root] })
    const result = await collector.collect(`见 [报告](${file}) 和 [重复](${file})。`)
    assert.equal(result.files.length, 1)
    assert.equal(result.files[0]!.fileName, 'report.md')
    assert.equal(result.files[0]!.source.toString(), '# report')
    assert.equal(result.text.includes(root), false)
    assert.equal(result.text.includes('['), false)
  })
})

test('a rejected link becomes a notice without the local path', async () => {
  await withRoot(async (root) => {
    const secret = join(root, '.env')
    await writeFile(secret, 'TOKEN=x')
    const collector = new OutboundFileCollector({ allowedRoots: [root] })
    const result = await collector.collect(`配置见 [env](${secret})。`)
    assert.equal(result.files.length, 0)
    assert.match(result.text, /\[文件：env\]（未发送：/)
    assert.equal(result.text.includes(root), false)
    assert.equal(result.text.includes('.env'), false)
    // A label that looks like a path is not echoed either.
    const leaky = await collector.collect(`[${root}/x](${secret})`)
    assert.equal(leaky.text.includes(root), false)
  })
})

test('at most three unique files per reply; duplicates are uploaded once', async () => {
  await withRoot(async (root) => {
    for (const name of ['a.txt', 'b.txt', 'c.txt', 'd.txt']) {
      await writeFile(join(root, name), name)
    }
    const text = [
      `[a](${join(root, 'a.txt')})`,
      `[a2](${join(root, 'a.txt')})`,
      `[b](${join(root, 'b.txt')})`,
      `[c](${join(root, 'c.txt')})`,
      `[d](${join(root, 'd.txt')})`
    ].join('\n')
    const collector = new OutboundFileCollector({ allowedRoots: [root] })
    const result = await collector.collect(text)
    assert.equal(result.files.length, 3)
    assert.deepEqual(
      result.files.map((file) => file.fileName),
      ['a.txt', 'b.txt', 'c.txt']
    )
    assert.match(result.text, /文件数量超过 3 个/)
    assert.equal(result.text.includes(root), false)
  })
})

test('the rendered file name is basename-only and bounded', () => {
  assert.equal(safeOutboundFileName('/tmp/a/../b/report.txt'), 'report.txt')
  assert.equal(safeOutboundFileName('C:\\tmp\\report.txt'), 'report.txt')
  const long = safeOutboundFileName(`/tmp/${'x'.repeat(400)}.txt`)
  assert.equal(long.length, 120)
  assert.equal(OUTBOUND_MAX_FILE_BYTES, 20_971_520)
})

test('an identical link inside a code block is left untouched', async () => {
  await withRoot(async (root) => {
    const file = join(root, 'report.md')
    await writeFile(file, '# report')
    const link = `[报告](${file})`
    const source = [`见 ${link}。`, '```md', link, '```', `行内 ${'`'}${link}${'`'}`].join('\n')
    const collector = new OutboundFileCollector({ allowedRoots: [root] })
    const result = await collector.collect(source)
    assert.equal(result.files.length, 1)
    // The real occurrence is removed; the fenced and inline-code copies stay.
    assert.equal(result.text.includes(`见 ${link}`), false)
    assert.match(result.text, /```md\n\[报告\]\(.*report\.md\)\n```/)
    assert.match(result.text, /行内 `\[报告\]\(.*report\.md\)`/)
  })
})

test('a fence-looking line with trailing text does not close the block', () => {
  const text = [
    '[real](/tmp/real.txt)',
    '```md',
    '[inside](/tmp/inside.txt)',
    '``` note',
    '[still-inside](/tmp/still.txt)',
    '```',
    '[after](/tmp/after.txt)'
  ].join('\n')
  assert.deepEqual(extractLocalFileRefs(text).map((ref) => ref.path), [
    '/tmp/real.txt',
    '/tmp/after.txt'
  ])
  assert.equal(maskCodeSpans(text).includes('/tmp/still.txt'), false)

  const tilde = [
    '[real](/tmp/real.txt)',
    '~~~md',
    '[inside](/tmp/inside.txt)',
    '~~~ note',
    '[still-inside](/tmp/still.txt)',
    '~~~',
    '[after](/tmp/after.txt)'
  ].join('\n')
  assert.deepEqual(extractLocalFileRefs(tilde).map((ref) => ref.path), [
    '/tmp/real.txt',
    '/tmp/after.txt'
  ])
})

test('four-space indented code blocks hide file links too', () => {
  const text = [
    '[real](/tmp/real.txt)',
    '',
    '    [indented](/tmp/indented.txt)',
    '    [more](/tmp/more.txt)',
    '',
    '[after](/tmp/after.txt)',
    '',
    'A paragraph',
    '    [continuation](/tmp/continuation.txt)'
  ].join('\n')
  // An indented line after a non-blank paragraph is paragraph continuation,
  // not an indented code block.
  assert.deepEqual(extractLocalFileRefs(text).map((ref) => ref.path), [
    '/tmp/real.txt',
    '/tmp/after.txt',
    '/tmp/continuation.txt'
  ])
})

test('indented code directly after a fence or heading is masked, including CRLF', () => {
  for (const eol of ['\n', '\r\n']) {
    const text = [
      '[real](/tmp/real.txt)',
      '```md',
      '[inside](/tmp/inside.txt)',
      '```',
      '    [after-fence](/tmp/after-fence.txt)',
      '',
      '# Heading',
      '    [after-heading](/tmp/after-heading.txt)',
      '',
      '[after](/tmp/after.txt)'
    ].join(eol)
    assert.deepEqual(
      extractLocalFileRefs(text).map((ref) => ref.path),
      ['/tmp/real.txt', '/tmp/after.txt'],
      JSON.stringify(eol)
    )
    const masked = maskCodeSpans(text)
    assert.equal(masked.includes('/tmp/after-fence.txt'), false)
    assert.equal(masked.includes('/tmp/after-heading.txt'), false)
    // Masks preserve every newline and the total length exactly.
    assert.equal(masked.length, text.length)
    assert.equal(masked.split('\n').length, text.split('\n').length)
  }
})

test('well-known credential file names are refused case-insensitively', async () => {
  await withRoot(async (root) => {
    for (const name of [
      'credentials.json',
      'service-account.json',
      'token.txt',
      'CREDENTIALS.JSON',
      'Service-Account.JSON',
      'Token.TXT'
    ]) {
      const path = join(root, name)
      await writeFile(path, '{"secret":true}')
      assert.deepEqual(await validateOutboundFile(path, { allowedRoots: [root] }), {
        ok: false,
        reason: 'sensitive'
      })
    }
    // Only exact credential names: ordinary documents with similar words pass.
    for (const name of ['token-notes.txt', 'service-account-guide.md', 'credentials.md']) {
      const path = join(root, name)
      await writeFile(path, 'ordinary document')
      const result = await validateOutboundFile(path, { allowedRoots: [root] })
      assert.equal(result.ok, true, name)
    }
  })
})
