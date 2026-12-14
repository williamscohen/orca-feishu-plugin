import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GROUP_NAME_TIMEOUT_MS,
  GROUP_NAME_WINDOW_MS,
  GroupNameResolver,
  MAX_REFUSED_HISTORY,
  MAX_TRACKED_CONVERSATIONS,
  normalizeRefusedHistory,
  normalizeRefusedValue,
  REFUSED_ID_MAX_LENGTH,
  REFUSED_NAME_MAX_LENGTH,
  REFUSED_WINDOW_MS,
  RefusedRecorder,
  sanitizeGroupName
} from '../src/refused'
import type { LastRefused, RefusedEntry } from '../src/protocol'

function clock(start = 1_000_000): { now: () => number; advance: (ms: number) => void } {
  let value = start
  return {
    now: () => value,
    advance: (ms: number) => {
      value += ms
    }
  }
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const code = (value: number): string => String.fromCharCode(value)
const RLO = code(0x202e)
const NEL = code(0x0085)
const CONTROL_BIDI = new RegExp(
  `[${code(0x80)}-${code(0x9f)}${code(0x202a)}-${code(0x202e)}` +
    `${code(0x2066)}-${code(0x2069)}]`
)

test('100 refusals from one conversation in a window cause one write and one push', async () => {
  const time = clock()
  const writes: RefusedEntry[][] = []
  const notices: RefusedEntry[][] = []
  const recorder = new RefusedRecorder({
    write: async (entries) => {
      writes.push(entries)
    },
    notify: (entries) => notices.push(entries),
    now: time.now
  })

  for (let index = 0; index < 100; index += 1) {
    const accepted = await recorder.record({ kind: 'dm', id: 'ou_spam', at: time.now() })
    assert.equal(accepted, index === 0, `refusal ${index} only the first is accepted`)
    time.advance(100)
  }

  assert.equal(writes.length, 1)
  assert.equal(notices.length, 1)
  assert.equal(writes[0][0].count, 1)
  assert.deepEqual(recorder.current, { kind: 'dm', id: 'ou_spam', at: 1_000_000 })

  // Once the window has passed, the same conversation is recorded again and
  // merges into its row instead of adding a duplicate.
  time.advance(REFUSED_WINDOW_MS)
  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_spam', at: time.now() }), true)
  assert.equal(writes.length, 2)
  assert.equal(notices.length, 2)
  assert.equal(recorder.entries.length, 1)
  assert.equal(recorder.entries[0].count, 2)
  assert.equal(recorder.entries[0].firstAt, 1_000_000)
  assert.equal(recorder.entries[0].lastAt, time.now())
})

test('each conversation keeps its own throttle window', async () => {
  const time = clock()
  const writes: RefusedEntry[][] = []
  const recorder = new RefusedRecorder({
    write: async (entries) => {
      writes.push(entries)
    },
    now: time.now
  })

  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_a', at: time.now() }), true)
  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_a', at: time.now() }), false)
  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_b', at: time.now() }), true)
  assert.equal(await recorder.record({ kind: 'group', id: 'oc_a', at: time.now() }), true)
  // The strict group sender list has its own actionable refusal kind.
  assert.equal(
    await recorder.record({ kind: 'group-sender', id: 'ou_group_a', at: time.now() }),
    true
  )
  assert.equal(writes.length, 4)
  assert.equal(recorder.entries.length, 4)
})

test('a backwards clock does not keep a conversation suppressed', async () => {
  const time = clock()
  const writes: RefusedEntry[][] = []
  const recorder = new RefusedRecorder({
    write: async (entries) => {
      writes.push(entries)
    },
    now: time.now
  })

  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_a', at: time.now() }), true)
  time.advance(REFUSED_WINDOW_MS)
  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_a', at: time.now() }), true)

  // The wall clock rolls back 120 s: `now < previous` is an expired window, so
  // the refusal is recorded now instead of waiting out `previous + windowMs`.
  time.advance(-120_000)
  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_a', at: time.now() }), true)
  // ...and the new write resets the window normally.
  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_a', at: time.now() }), false)
  assert.equal(writes.length, 3)
  assert.equal(recorder.entries[0].count, 3)
})

test('history is capped at 20 rows, newest first, merging (kind,id)', async () => {
  const time = clock()
  let latest: RefusedEntry[] = []
  const recorder = new RefusedRecorder({
    write: async (entries) => {
      latest = entries
    },
    now: time.now
  })
  for (let index = 0; index < 30; index += 1) {
    await recorder.record({ kind: 'dm', id: `ou_${index}`, at: time.now() })
    time.advance(1000)
  }
  assert.equal(latest.length, MAX_REFUSED_HISTORY)
  assert.equal(latest[0].id, 'ou_29')
  assert.equal(latest.at(-1)?.id, 'ou_10')
  assert.equal(latest.some((entry) => entry.id === 'ou_0'), false)
})

test('the tracked-conversation table stays bounded', async () => {
  const time = clock()
  const recorder = new RefusedRecorder({
    write: async () => {},
    now: time.now,
    windowMs: 0
  })
  for (let index = 0; index < MAX_TRACKED_CONVERSATIONS + 50; index += 1) {
    await recorder.record({ kind: 'dm', id: `ou_${index}`, at: time.now() })
  }
  // No public size, but recording must still work and stay capped: a fresh
  // value is accepted, and the history itself never exceeds 20.
  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_fresh', at: time.now() }), true)
  assert.ok(recorder.entries.length <= MAX_REFUSED_HISTORY)
})

test('the stored id is bounded and stripped of control/bidi characters', () => {
  const value = normalizeRefusedValue(
    { kind: 'dm', id: `ou_${RLO}${'x'.repeat(500)}${NEL}`, at: 5 },
    10
  )
  assert.ok(value)
  assert.equal(value.at, 10)
  assert.ok(value.id.length <= REFUSED_ID_MAX_LENGTH)
  assert.doesNotMatch(value.id, CONTROL_BIDI)
})

test('a refusal without a usable id is ignored', async () => {
  let writes = 0
  const recorder = new RefusedRecorder({
    write: async () => {
      writes += 1
    }
  })
  assert.equal(await recorder.record({ kind: 'dm', id: '   ', at: 0 }), false)
  assert.equal(writes, 0)
  assert.equal(recorder.current, null)
})

test('a storage failure does not throw or skip the status push', async () => {
  let notices = 0
  const recorder = new RefusedRecorder({
    write: async () => {
      throw new Error('storage down')
    },
    notify: () => {
      notices += 1
    }
  })
  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_a', at: 0 }), true)
  assert.equal(notices, 1)
})

test('dismiss removes one row and clear empties the history', async () => {
  let latest: RefusedEntry[] = []
  const recorder = new RefusedRecorder({
    write: async (entries) => {
      latest = entries
    },
    now: clock().now
  })
  await recorder.record({ kind: 'dm', id: 'ou_a', at: 1 })
  await recorder.record({ kind: 'group', id: 'oc_a', at: 2 })
  const afterDismiss = await recorder.dismiss('dm', 'ou_a')
  assert.deepEqual(afterDismiss.map((entry) => entry.id), ['oc_a'])
  assert.deepEqual(latest.map((entry) => entry.id), ['oc_a'])
  assert.deepEqual(await recorder.clear(), [])
  assert.deepEqual(latest, [])
})

test('retire suppresses dismiss and clear writes and notifications', async () => {
  let writes = 0
  let notices = 0
  const recorder = new RefusedRecorder({
    initial: [{ kind: 'dm', id: 'ou_a', count: 1, firstAt: 1, lastAt: 1 }],
    write: async () => {
      writes += 1
    },
    notify: () => {
      notices += 1
    }
  })
  recorder.retire()

  const dismissed = await recorder.dismiss('dm', 'ou_a')
  const cleared = await recorder.clear()
  assert.deepEqual(dismissed.map((entry) => entry.id), ['ou_a'])
  assert.deepEqual(cleared.map((entry) => entry.id), ['ou_a'])
  assert.equal(writes, 0)
  assert.equal(notices, 0)
})

test('a dismiss whose persist is in flight does not notify after retire', async () => {
  const entered = deferred()
  const release = deferred()
  let writes = 0
  let notices = 0
  const recorder = new RefusedRecorder({
    initial: [{ kind: 'dm', id: 'ou_a', count: 1, firstAt: 1, lastAt: 1 }],
    write: async () => {
      writes += 1
      entered.resolve()
      await release.promise
    },
    notify: () => {
      notices += 1
    }
  })

  const dismissing = recorder.dismiss('dm', 'ou_a')
  await entered.promise
  const writesAtRetire = writes
  recorder.retire()
  release.resolve()
  await dismissing

  assert.equal(writes, writesAtRetire)
  assert.equal(notices, 0)
})

test('a record whose write is in flight does not notify after retire', async () => {
  const entered = deferred()
  const release = deferred()
  let writes = 0
  let notices = 0
  const recorder = new RefusedRecorder({
    write: async () => {
      writes += 1
      entered.resolve()
      await release.promise
    },
    notify: () => {
      notices += 1
    }
  })

  const recording = recorder.record({ kind: 'group-sender', id: 'ou_group', at: 1 }, 'Group')
  await entered.promise
  const writesAtRetire = writes
  recorder.retire()
  release.resolve()

  assert.equal(await recording, false)
  assert.equal(writes, writesAtRetire)
  assert.equal(notices, 0)
})

test('a legacy single lastRefused migrates into one history row', () => {
  const legacy: LastRefused = { kind: 'group', id: 'oc_old', at: 1234 }
  const history = normalizeRefusedHistory(legacy)
  assert.deepEqual(history, [
    { kind: 'group', id: 'oc_old', count: 1, firstAt: 1234, lastAt: 1234 }
  ])
  const recorder = new RefusedRecorder({ initial: legacy, write: async () => {} })
  assert.deepEqual(recorder.current, { kind: 'group', id: 'oc_old', at: 1234 })
})

test('stored history rows merge duplicates and keep the widest time range', () => {
  const history = normalizeRefusedHistory([
    { kind: 'dm', id: 'ou_a', count: 2, firstAt: 10, lastAt: 20, name: '  Alice  ' },
    { kind: 'dm', id: 'ou_a', count: 3, firstAt: 5, lastAt: 30 },
    { kind: 'bad', id: 'x', count: 1, firstAt: 1, lastAt: 1 },
    { kind: 'group', id: 'oc_a', at: 40 }
  ])
  assert.equal(history.length, 2)
  assert.deepEqual(
    history.map((entry) => entry.id),
    ['oc_a', 'ou_a']
  )
  const merged = history.find((entry) => entry.id === 'ou_a')!
  assert.equal(merged.count, 5)
  assert.equal(merged.firstAt, 5)
  assert.equal(merged.lastAt, 30)
  assert.equal(merged.name, 'Alice')
})

test('group names are sanitized and capped at 80 characters', () => {
  const name = `${RLO}${'群'.repeat(200)}${NEL}`
  const clean = sanitizeGroupName(name)
  assert.ok(clean)
  assert.ok(clean.length <= REFUSED_NAME_MAX_LENGTH)
  assert.doesNotMatch(clean, CONTROL_BIDI)
  assert.equal(sanitizeGroupName('   '), undefined)
  assert.equal(sanitizeGroupName(42), undefined)
})

test('the group-name resolver caches successes and throttles one chat per window', async () => {
  const time = clock()
  let lookups = 0
  const resolver = new GroupNameResolver({
    fetchName: async (chatId) => {
      lookups += 1
      return `  Name ${chatId} ${RLO} `
    },
    now: time.now
  })
  assert.equal(await resolver.resolve('oc_a'), 'Name oc_a')
  assert.equal(await resolver.resolve('oc_a'), 'Name oc_a')
  assert.equal(lookups, 1)
  time.advance(GROUP_NAME_WINDOW_MS)
  assert.equal(await resolver.resolve('oc_a'), 'Name oc_a')
  assert.equal(lookups, 2)
  // A different chat has its own window.
  assert.equal(await resolver.resolve('oc_b'), 'Name oc_b')
  assert.equal(lookups, 3)
})

test('the group-name resolver degrades quietly on failure and timeout', async () => {
  const time = clock()
  const failing = new GroupNameResolver({
    fetchName: async () => {
      throw new Error('no permission')
    },
    now: time.now
  })
  assert.equal(await failing.resolve('oc_a'), undefined)

  const slow = new GroupNameResolver({
    fetchName: () => new Promise<string>(() => {}),
    now: time.now,
    timeoutMs: 10
  })
  const started = Date.now()
  assert.equal(await slow.resolve('oc_slow'), undefined)
  assert.ok(Date.now() - started < GROUP_NAME_TIMEOUT_MS)
})
