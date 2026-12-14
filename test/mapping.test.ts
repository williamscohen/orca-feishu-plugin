import test from 'node:test'
import assert from 'node:assert/strict'
import { MappingStore, MAX_MAPPINGS, type JsonStorage } from '../src/mapping'
import { memoryStorage } from './helpers'

test('a mapping survives store round-trips', async () => {
  const storage = memoryStorage()
  const store = new MappingStore(storage)
  assert.equal(await store.get('oc_a'), null)
  await store.set('oc_a', 'chat-1', 100)
  assert.deepEqual(await store.get('oc_a'), { orcaChatId: 'chat-1', updatedAt: 100 })

  const second = new MappingStore(storage)
  assert.deepEqual(await second.get('oc_a'), { orcaChatId: 'chat-1', updatedAt: 100 })
})

test('remove deletes only the named chat', async () => {
  const store = new MappingStore(memoryStorage())
  await store.set('oc_a', 'chat-1', 1)
  await store.set('oc_b', 'chat-2', 2)
  await store.remove('oc_a')
  assert.equal(await store.get('oc_a'), null)
  assert.deepEqual(await store.get('oc_b'), { orcaChatId: 'chat-2', updatedAt: 2 })
})

test('damaged stored values are ignored instead of crashing', async () => {
  const storage = memoryStorage({
    mappings: {
      good: { orcaChatId: 'chat-1', updatedAt: 5 },
      bad: { orcaChatId: 42 },
      alsoBad: 'nope'
    }
  })
  const store = new MappingStore(storage)
  assert.deepEqual(await store.get('good'), { orcaChatId: 'chat-1', updatedAt: 5 })
  assert.equal(await store.get('bad'), null)
  assert.equal(await store.get('alsoBad'), null)
})

test('the store stays bounded', async () => {
  const storage = memoryStorage()
  const store = new MappingStore(storage)
  for (let index = 0; index <= MAX_MAPPINGS; index += 1) {
    await store.set(`oc_${index}`, `chat-${index}`, index)
  }
  const all = await store.load()
  assert.equal(Object.keys(all).length, MAX_MAPPINGS)
  assert.equal(await store.get('oc_0'), null)
  assert.ok(await store.get(`oc_${MAX_MAPPINGS}`))
})

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

test('concurrent sets for different chats keep both mappings', async () => {
  const base = memoryStorage()
  const firstWrite = deferred()
  const releaseFirst = deferred()
  let writes = 0
  const storage: JsonStorage = {
    get: (key) => base.get(key),
    async set(key, value) {
      writes += 1
      if (writes === 1) {
        firstWrite.resolve()
        await releaseFirst.promise
      }
      await base.set(key, value)
    }
  }
  const store = new MappingStore(storage)

  const first = store.set('oc_a', 'chat-a', 1)
  await firstWrite.promise
  // Different chats are not serialized by the Bridge, so this second set
  // starts while the first write is still parked.
  const second = store.set('oc_b', 'chat-b', 2)
  releaseFirst.resolve()
  await Promise.all([first, second])

  assert.deepEqual(await store.get('oc_a'), { orcaChatId: 'chat-a', updatedAt: 1 })
  assert.deepEqual(await store.get('oc_b'), { orcaChatId: 'chat-b', updatedAt: 2 })
})

test('sequential sets for the same chat keep the latest mapping', async () => {
  const store = new MappingStore(memoryStorage())
  await store.set('oc_a', 'chat-1', 1)
  await store.set('oc_a', 'chat-2', 2)
  assert.deepEqual(await store.get('oc_a'), { orcaChatId: 'chat-2', updatedAt: 2 })
})

test('a set queued behind a remove is not erased by the remove stale snapshot', async () => {
  const base = memoryStorage({ mappings: { oc_keep: { orcaChatId: 'chat-keep', updatedAt: 1 } } })
  const firstWrite = deferred()
  const releaseFirst = deferred()
  let writes = 0
  const storage: JsonStorage = {
    get: (key) => base.get(key),
    async set(key, value) {
      writes += 1
      if (writes === 1) {
        firstWrite.resolve()
        await releaseFirst.promise
      }
      await base.set(key, value)
    }
  }
  const store = new MappingStore(storage)

  const removing = store.remove('oc_keep')
  await firstWrite.promise
  const adding = store.set('oc_a', 'chat-a', 2)
  releaseFirst.resolve()
  await Promise.all([removing, adding])

  assert.deepEqual(await store.get('oc_a'), { orcaChatId: 'chat-a', updatedAt: 2 })
  assert.equal(await store.get('oc_keep'), null)
})

test('a failed mapping write does not poison the next write', async () => {
  const base = memoryStorage()
  let failNext = true
  const storage: JsonStorage = {
    get: (key) => base.get(key),
    async set(key, value) {
      if (failNext) {
        failNext = false
        throw new Error('disk full')
      }
      await base.set(key, value)
    }
  }
  const store = new MappingStore(storage)

  await assert.rejects(store.set('oc_a', 'chat-a', 1), /disk full/)
  await store.set('oc_a', 'chat-a', 2)
  assert.deepEqual(await store.get('oc_a'), { orcaChatId: 'chat-a', updatedAt: 2 })
})
