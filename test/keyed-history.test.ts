import test from 'node:test'
import assert from 'node:assert/strict'
import { refusedHistoryKeyForProfile, pushedItemsKeyForProfile, DEFAULT_PROFILE_ID } from '../src/config'
import { PushedItemsTracker } from '../src/items'
import { KeyedStorage, type JsonStorage } from '../src/mapping'
import { normalizeRefusedHistory, RefusedRecorder } from '../src/refused'
import { memoryStorage } from './helpers'

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function gatedStorage(options: {
  initial?: Record<string, unknown>
  key: string
}): {
  keyed: KeyedStorage
  writeEntered: Promise<void>
  releaseWrite: () => void
  deletes: () => number
} {
  const base = memoryStorage(options.initial ?? {})
  const entered = deferred()
  const release = deferred()
  let deletes = 0
  const gated: JsonStorage = {
    get: (key) => base.get(key),
    async set(key, value) {
      if (key === options.key) {
        entered.resolve()
        await release.promise
      }
      await base.set(key, value)
    },
    async delete(key) {
      if (key === options.key) deletes += 1
      await base.delete?.(key)
    }
  }
  return {
    keyed: new KeyedStorage(gated),
    writeEntered: entered.promise,
    releaseWrite: release.resolve,
    deletes: () => deletes
  }
}

test('a same-key delete removes history after a pending dismiss write', async () => {
  const key = refusedHistoryKeyForProfile(DEFAULT_PROFILE_ID)
  const gate = gatedStorage({
    key,
    initial: {
      [key]: [{ kind: 'dm', id: 'ou_old', count: 1, firstAt: 1, lastAt: 1 }]
    }
  })
  const recorder = new RefusedRecorder({
    initial: normalizeRefusedHistory(await gate.keyed.get(key)),
    write: (entries) => gate.keyed.set(key, entries)
  })

  const dismissing = recorder.dismiss('dm', 'ou_old')
  await gate.writeEntered
  recorder.retire()
  const removing = gate.keyed.delete(key)
  await Promise.resolve()
  assert.equal(gate.deletes(), 0, 'delete must wait for the write already handed to storage')

  gate.releaseWrite()
  await Promise.all([dismissing, removing])

  assert.equal(await gate.keyed.get(key), null)
  const rebuilt = new RefusedRecorder({
    initial: normalizeRefusedHistory(await gate.keyed.get(key)),
    write: async () => {}
  })
  assert.deepEqual(rebuilt.entries, [], 'a same-id rebuild must not load the deleted history')
})

test('a same-key delete removes history after a pending record write', async () => {
  const key = refusedHistoryKeyForProfile('app_record')
  const gate = gatedStorage({ key })
  const recorder = new RefusedRecorder({
    write: (entries) => gate.keyed.set(key, entries)
  })

  const recording = recorder.record({ kind: 'group-sender', id: 'ou_group', at: 1 })
  await gate.writeEntered
  recorder.retire()
  const removing = gate.keyed.delete(key)
  gate.releaseWrite()
  assert.equal(await recording, false, 'the record was retired before its notify')
  await removing

  assert.equal(await gate.keyed.get(key), null)
  const rebuilt = new RefusedRecorder({
    initial: normalizeRefusedHistory(await gate.keyed.get(key)),
    write: async () => {}
  })
  assert.deepEqual(rebuilt.entries, [])
})

test('a same-key delete removes pushed history after a pending remember write', async () => {
  const key = pushedItemsKeyForProfile('app_items')
  const gate = gatedStorage({ key })
  const tracker = new PushedItemsTracker(gate.keyed, 'app_items')

  const remembering = tracker.remember(['2:e2'])
  await gate.writeEntered
  tracker.retire()
  const removing = gate.keyed.delete(key)
  gate.releaseWrite()
  await Promise.all([remembering, removing])

  assert.equal(await gate.keyed.get(key), null)
  const rebuilt = new PushedItemsTracker(gate.keyed, 'app_items')
  await rebuilt.load()
  assert.deepEqual(rebuilt.entries, [], 'a same-id rebuild must not load deleted pushed history')
})

test('a failed remember save cannot roll back a newer successful save', async () => {
  const key = pushedItemsKeyForProfile(DEFAULT_PROFILE_ID)
  const base = memoryStorage()
  const firstEntered = deferred()
  const releaseFirst = deferred()
  let writes = 0
  const tracker = new PushedItemsTracker(
    {
      get: (name) => base.get(name),
      async set(name, value) {
        writes += 1
        if (writes === 1) {
          firstEntered.resolve()
          await releaseFirst.promise
          throw new Error('disk full')
        }
        await base.set(name, value)
      }
    },
    DEFAULT_PROFILE_ID
  )

  const failing = tracker.remember(['1:e1'])
  await firstEntered.promise
  const succeeding = tracker.remember(['2:e2'])
  releaseFirst.resolve()

  await assert.rejects(failing, /disk full/)
  await succeeding
  assert.equal(tracker.has('2:e2'), true, 'the newer successful key must survive the rollback')
  assert.deepEqual(await base.get(key), ['2:e2'])
})
