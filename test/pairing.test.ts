import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAIRING_CODE_TTL_MS,
  PAIRING_MAX_ATTEMPTS,
  PairingStore
} from '../src/pairing'

const NOW = 1_700_000_000_000

test('a generated code is six digits and expires after ten minutes', () => {
  const store = new PairingStore()
  const view = store.generate(NOW)
  assert.equal(view.active, true)
  assert.match(view.code ?? '', /^\d{6}$/)
  assert.equal(view.expiresAt, NOW + PAIRING_CODE_TTL_MS)
  assert.equal(view.attemptsLeft, PAIRING_MAX_ATTEMPTS)
  assert.deepEqual(store.status(NOW + PAIRING_CODE_TTL_MS - 1), view)
  // Exactly at the deadline the code is already gone.
  assert.deepEqual(store.status(NOW + PAIRING_CODE_TTL_MS), { active: false })
})

test('a matching code succeeds once and is consumed immediately', () => {
  const store = new PairingStore()
  const { code } = store.generate(NOW)
  assert.deepEqual(store.verify(code, NOW + 1000), { ok: true })
  assert.deepEqual(store.status(NOW + 1001), { active: false })
  // A replay is indistinguishable from "never generated".
  assert.deepEqual(store.verify(code, NOW + 1002), { ok: false, reason: 'inactive' })
})

test('wrong and malformed inputs spend attempts, then void the code', () => {
  const store = new PairingStore()
  const { code } = store.generate(NOW)
  for (let left = PAIRING_MAX_ATTEMPTS - 1; left > 0; left -= 1) {
    assert.deepEqual(store.verify('', NOW), { ok: false, reason: 'mismatch', attemptsLeft: left })
  }
  assert.deepEqual(store.verify('12345', NOW), { ok: false, reason: 'exhausted' })
  assert.deepEqual(store.status(NOW), { active: false })
  // Even the correct code no longer works after exhaustion.
  assert.deepEqual(store.verify(code, NOW), { ok: false, reason: 'inactive' })
})

test('an expired code reports inactive and never consumes an attempt', () => {
  const store = new PairingStore()
  const { code } = store.generate(NOW)
  assert.deepEqual(store.verify(code, NOW + PAIRING_CODE_TTL_MS), {
    ok: false,
    reason: 'inactive'
  })
  assert.deepEqual(store.status(NOW), { active: false })
})

test('generating again replaces the old code, and revoke voids it', () => {
  const store = new PairingStore()
  const first = store.generate(NOW)
  const second = store.generate(NOW + 1)
  assert.notEqual(first.code, second.code)
  assert.deepEqual(store.verify(first.code!, NOW + 2), {
    ok: false,
    reason: 'mismatch',
    attemptsLeft: PAIRING_MAX_ATTEMPTS - 1
  })
  store.revoke()
  assert.deepEqual(store.status(NOW + 3), { active: false })
})

test('verify trims surrounding whitespace but is exact otherwise', () => {
  const store = new PairingStore()
  const { code } = store.generate(NOW)
  assert.deepEqual(store.verify(` ${code} `, NOW), { ok: true })
})

test('a store that never generated anything is inactive', () => {
  const store = new PairingStore()
  assert.deepEqual(store.status(NOW), { active: false })
  assert.deepEqual(store.verify('123456', NOW), { ok: false, reason: 'inactive' })
})
