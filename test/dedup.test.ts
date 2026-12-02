import test from 'node:test'
import assert from 'node:assert/strict'
import { Deduper } from '../src/dedup'

test('the first sighting wins and repeats are dropped', () => {
  const dedup = new Deduper(1000, 10)
  assert.equal(dedup.first('m1', 0), true)
  assert.equal(dedup.first('m1', 10), false)
  assert.equal(dedup.first('m2', 10), true)
})

test('an entry expires after its TTL', () => {
  const dedup = new Deduper(1000, 10)
  assert.equal(dedup.first('m1', 0), true)
  assert.equal(dedup.has('m1', 999), true)
  assert.equal(dedup.has('m1', 1001), false)
  assert.equal(dedup.first('m1', 1001), true)
})

test('the oldest entries are evicted past the cap', () => {
  const dedup = new Deduper(10_000, 2)
  dedup.first('a', 0)
  dedup.first('b', 1)
  dedup.first('c', 2)
  assert.equal(dedup.size, 2)
  assert.equal(dedup.has('a', 3), false)
  assert.equal(dedup.has('b', 3), true)
  assert.equal(dedup.has('c', 3), true)
})
