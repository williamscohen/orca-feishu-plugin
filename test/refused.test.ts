import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeRefusedValue,
  REFUSED_ID_MAX_LENGTH,
  REFUSED_WINDOW_MS,
  RefusedRecorder
} from '../src/refused'
import type { LastRefused } from '../src/protocol'

function clock(start = 1_000_000): { now: () => number; advance: (ms: number) => void } {
  let value = start
  return {
    now: () => value,
    advance: (ms: number) => {
      value += ms
    }
  }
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
  const writes: LastRefused[] = []
  const notices: LastRefused[] = []
  const recorder = new RefusedRecorder({
    write: async (value) => {
      writes.push(value)
    },
    notify: (value) => notices.push(value),
    now: time.now
  })

  for (let index = 0; index < 100; index += 1) {
    const accepted = await recorder.record({ kind: 'dm', id: 'ou_spam', at: time.now() })
    assert.equal(accepted, index === 0, `refusal ${index} only the first is accepted`)
    time.advance(100)
  }

  assert.equal(writes.length, 1)
  assert.equal(notices.length, 1)
  assert.deepEqual(recorder.current, { kind: 'dm', id: 'ou_spam', at: 1_000_000 })

  // Once the window has passed, the same conversation is recorded again.
  time.advance(REFUSED_WINDOW_MS)
  assert.equal(await recorder.record({ kind: 'dm', id: 'ou_spam', at: time.now() }), true)
  assert.equal(writes.length, 2)
  assert.equal(notices.length, 2)
})

test('each conversation keeps its own throttle window', async () => {
  const time = clock()
  const writes: LastRefused[] = []
  const recorder = new RefusedRecorder({
    write: async (value) => {
      writes.push(value)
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
})

test('a backwards clock does not keep a conversation suppressed', async () => {
  const time = clock()
  const writes: LastRefused[] = []
  const recorder = new RefusedRecorder({
    write: async (value) => {
      writes.push(value)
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
