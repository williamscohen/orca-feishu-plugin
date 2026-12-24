import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_PRESENCE_HOLDS,
  PRESENCE_CACHE_TTL_MS,
  PRESENCE_COMMAND_TIMEOUT_MS,
  PRESENCE_WIN32_TIMEOUT_MS,
  PresenceHoldTable,
  PresenceProbe,
  WIN32_PRESENCE_SCRIPT,
  parseDarwinIdleOutput,
  parseDarwinLockedOutput,
  parseWin32PresenceOutput,
  presenceHoldKey,
  resolveHoldAction,
  resolvePresenceStatus
} from '../src/presence'

test('darwin ioreg parsers read idle nanoseconds and the lock flag', () => {
  assert.equal(parseDarwinIdleOutput('"HIDIdleTime" = 123456789'), 123456789)
  assert.equal(parseDarwinIdleOutput("'HIDIdleTime'= 42000000"), 42000000)
  assert.equal(parseDarwinIdleOutput('no idle here'), null)
  assert.equal(parseDarwinIdleOutput('"HIDIdleTime" = -1'), null)

  assert.equal(parseDarwinLockedOutput('"CGSSessionScreenIsLocked" = Yes'), true)
  assert.equal(parseDarwinLockedOutput('"CGSSessionScreenIsLocked" = true'), true)
  assert.equal(parseDarwinLockedOutput('CGSSessionScreenIsLocked=1'), true)
  assert.equal(parseDarwinLockedOutput('"CGSSessionScreenIsLocked" = No'), false)
  assert.equal(parseDarwinLockedOutput(''), false)
})

test('win32 probe output parses only the fixed key/value format', () => {
  assert.deepEqual(parseWin32PresenceOutput('idle_ms=1500 locked=false'), {
    idleMs: 1500,
    locked: false
  })
  assert.deepEqual(parseWin32PresenceOutput('idle_ms=0 locked=true'), {
    idleMs: 0,
    locked: true
  })
  assert.equal(parseWin32PresenceOutput('idle_ms=1500'), null)
  assert.equal(parseWin32PresenceOutput('locked=false'), null)
  assert.equal(parseWin32PresenceOutput('idle_ms=-5 locked=false'), null)
})

test('the fixed win32 probe is read-only, has no user input and only reads idle/lock state', () => {
  assert.match(WIN32_PRESENCE_SCRIPT, /GetLastInputInfo/)
  assert.match(WIN32_PRESENCE_SCRIPT, /OpenInputDesktop/)
  assert.match(WIN32_PRESENCE_SCRIPT, /GetUserObjectInformation/)
  assert.match(WIN32_PRESENCE_SCRIPT, /CloseDesktop/)
  assert.doesNotMatch(WIN32_PRESENCE_SCRIPT, /Set-|New-Item|Remove-|Invoke-|Start-Process|Out-File/i)
})

test('presence status and hold action apply the active-only hold rule', () => {
  assert.equal(resolvePresenceStatus({ kind: 'unknown', reason: 'x' }, 60_000), 'unknown')
  assert.equal(
    resolvePresenceStatus({ kind: 'ok', idleMs: 0, locked: true }, 60_000),
    'locked'
  )
  assert.equal(resolvePresenceStatus({ kind: 'ok', idleMs: 60_000, locked: false }, 60_000), 'away')
  assert.equal(resolvePresenceStatus({ kind: 'ok', idleMs: 59_999, locked: false }, 60_000), 'active')

  for (const status of ['away', 'locked', 'unknown'] as const) {
    assert.equal(
      resolveHoldAction({ now: 1000, heldSince: 1000, status, holdMaxMs: 600_000 }),
      'send'
    )
  }
  assert.equal(
    resolveHoldAction({ now: 1000, heldSince: 1000, status: 'active', holdMaxMs: 600_000 }),
    'hold'
  )
  assert.equal(
    resolveHoldAction({ now: 601_000, heldSince: 1000, status: 'active', holdMaxMs: 600_000 }),
    'send'
  )
})

test('darwin probe uses fixed ioreg commands with a short timeout and caches for 15s', async () => {
  const calls: Array<{ file: string; args: readonly string[]; timeoutMs: number }> = []
  let now = 10_000
  const probe = new PresenceProbe({
    platform: () => 'darwin',
    now: () => now,
    runner: async (file, args, options) => {
      calls.push({ file, args, timeoutMs: options.timeoutMs })
      if (args[1] === 'IOHIDSystem') return '"HIDIdleTime" = 123000000'
      return '"CGSSessionScreenIsLocked" = No'
    }
  })
  const first = await probe.sample()
  assert.deepEqual(first, { kind: 'ok', idleMs: 123, locked: false })
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0]!.args, ['-c', 'IOHIDSystem', '-d', '4'])
  assert.deepEqual(calls[1]!.args, ['-n', 'Root', '-d', '1'])
  assert.equal(calls[0]!.timeoutMs, PRESENCE_COMMAND_TIMEOUT_MS)

  now += PRESENCE_CACHE_TTL_MS - 1
  await probe.sample()
  assert.equal(calls.length, 2, 'within the cache window')

  now += 1
  await probe.sample()
  assert.equal(calls.length, 4, 'after the cache window expires')
  probe.clearCache()
  await probe.sample()
  assert.equal(calls.length, 6)
})

test('win32 probe runs the fixed script without a shell and passes the longer timeout', async () => {
  assert.equal(PRESENCE_WIN32_TIMEOUT_MS, 7_000)
  const calls: Array<{ file: string; args: readonly string[]; timeoutMs: number }> = []
  const probe = new PresenceProbe({
    platform: () => 'win32',
    runner: async (file, args, options) => {
      calls.push({ file, args, timeoutMs: options.timeoutMs })
      return 'idle_ms=10000 locked=false'
    }
  })
  assert.deepEqual(await probe.sample(), { kind: 'ok', idleMs: 10000, locked: false })
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.file, 'powershell.exe')
  assert.deepEqual(calls[0]!.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command'])
  assert.equal(calls[0]!.args[3], WIN32_PRESENCE_SCRIPT)
  assert.equal(calls[0]!.timeoutMs, PRESENCE_WIN32_TIMEOUT_MS)
})

test('unsupported platforms, runner errors and unparsed output degrade to unknown', async () => {
  let called = 0
  const linux = new PresenceProbe({
    platform: () => 'linux',
    runner: async () => {
      called += 1
      return ''
    }
  })
  assert.equal((await linux.sample()).kind, 'unknown')
  assert.equal(called, 0, 'unsupported platforms never spawn anything')

  const throwing = new PresenceProbe({
    platform: () => 'darwin',
    runner: async () => {
      throw new Error('timed out')
    }
  })
  const failed = await throwing.sample()
  assert.equal(failed.kind, 'unknown')

  const unparsed = new PresenceProbe({
    platform: () => 'win32',
    runner: async () => 'not the expected output'
  })
  assert.equal((await unparsed.sample()).kind, 'unknown')
})

test('the hold table is bounded, idempotent, prunable and non-destructive to drain', () => {
  const table = new PresenceHoldTable()
  const key = presenceHoldKey(42, 'evt-1')
  assert.equal(key, '42:evt-1')
  table.hold({ key, itemNumber: 42, askEventId: 'evt-1', heldSince: 100 })
  table.hold({ key, itemNumber: 42, askEventId: 'evt-1', heldSince: 999 })
  assert.equal(table.get(key)?.heldSince, 100, 'an existing hold keeps its original start')
  assert.equal(table.size, 1)

  for (let item = 1; item <= MAX_PRESENCE_HOLDS + 5; item += 1) {
    const entryKey = presenceHoldKey(item + 100, `e${item}`)
    table.hold({ key: entryKey, itemNumber: item + 100, askEventId: `e${item}`, heldSince: item })
  }
  assert.equal(table.size, MAX_PRESENCE_HOLDS)
  assert.equal(table.get(key), null, 'oldest entries are evicted beyond the cap')

  const values = table.drain()
  assert.equal(values.length, MAX_PRESENCE_HOLDS)
  assert.equal(table.size, MAX_PRESENCE_HOLDS, 'drain is a snapshot, not a delete')

  const keep = values[0]!.key
  table.prune(new Set([keep]))
  assert.equal(table.size, 1)
  assert.equal(table.get(keep)?.key, keep)
  table.release(keep)
  assert.equal(table.size, 0)
  table.hold({ key, itemNumber: 42, askEventId: 'evt-1', heldSince: 1 })
  table.clear()
  assert.equal(table.size, 0)
})


test('a hanging runner is bounded by the probe timeout and becomes unknown', async () => {
  const probe = new PresenceProbe({
    platform: () => 'win32',
    timeoutMs: 20,
    runner: () => new Promise<string>(() => {})
  })
  const sample = await probe.sample()
  assert.equal(sample.kind, 'unknown')
})
