import test from 'node:test'
import assert from 'node:assert/strict'
import { KeyedStorage, MappingStore, MAX_MAPPINGS, type JsonStorage } from '../src/mapping'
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

test('a keyed delete runs after a write already handed to storage', async () => {
  const base = memoryStorage({ refusedHistory: [{ id: 'old' }] })
  const writeEntered = deferred()
  const releaseWrite = deferred()
  let deletes = 0
  const gated: JsonStorage = {
    get: (key) => base.get(key),
    async set(key, value) {
      writeEntered.resolve()
      await releaseWrite.promise
      await base.set(key, value)
    },
    async delete(key) {
      deletes += 1
      await base.delete?.(key)
    }
  }
  const keyed = new KeyedStorage(gated)

  const writing = keyed.set('refusedHistory', [{ id: 'late' }])
  await writeEntered.promise
  const removing = keyed.delete('refusedHistory')
  await Promise.resolve()
  assert.equal(deletes, 0, 'the delete must wait behind the pending write')

  releaseWrite.resolve()
  await Promise.all([writing, removing])

  assert.equal(await keyed.get('refusedHistory'), null)
  assert.equal(deletes, 1)
})

test('a same-id read waits behind the queued delete and sees no old value', async () => {
  const base = memoryStorage({ pushedItems: ['1:e1'] })
  const deleteEntered = deferred()
  const releaseDelete = deferred()
  const gated: JsonStorage = {
    get: (key) => base.get(key),
    set: (key, value) => base.set(key, value),
    async delete(key) {
      deleteEntered.resolve()
      await releaseDelete.promise
      await base.delete?.(key)
    }
  }
  const keyed = new KeyedStorage(gated)

  const removing = keyed.delete('pushedItems')
  await deleteEntered.promise
  let readSettled = false
  const reading = keyed.get('pushedItems').then((value) => {
    readSettled = true
    return value
  })
  await Promise.resolve()
  assert.equal(readSettled, false, 'the rebuild read must wait for cleanup')

  releaseDelete.resolve()
  await removing
  assert.equal(await reading, null)
})

test('a mapping set already handed to storage is cleared by the queued delete', async () => {
  const base = memoryStorage()
  const writeEntered = deferred()
  const releaseWrite = deferred()
  const gated: JsonStorage = {
    get: (key) => base.get(key),
    async set(key, value) {
      writeEntered.resolve()
      await releaseWrite.promise
      await base.set(key, value)
    },
    delete: (key) => base.delete!(key)
  }
  const keyed = new KeyedStorage(gated)
  const store = new MappingStore(keyed)

  const writing = store.set('oc_a', 'chat-a', 1)
  await writeEntered.promise

  // Delete commit: retire synchronously, then queue the key delete. The set is
  // already inside storage, so only the shared key queue can order the delete
  // after it.
  store.retire()
  const deleting = keyed.delete('mappings')
  releaseWrite.resolve()
  await Promise.all([writing, deleting])

  assert.equal(await keyed.get('mappings'), null)
  const rebuilt = new MappingStore(keyed)
  assert.deepEqual(await rebuilt.load(), {})
})

test('a mapping remove already handed to storage is cleared by the queued delete', async () => {
  const base = memoryStorage({
    mappings: { oc_a: { orcaChatId: 'chat-a', updatedAt: 1 } }
  })
  const writeEntered = deferred()
  const releaseWrite = deferred()
  const gated: JsonStorage = {
    get: (key) => base.get(key),
    async set(key, value) {
      writeEntered.resolve()
      await releaseWrite.promise
      await base.set(key, value)
    },
    delete: (key) => base.delete!(key)
  }
  const keyed = new KeyedStorage(gated)
  const store = new MappingStore(keyed)

  const removing = store.remove('oc_a')
  await writeEntered.promise
  store.retire()
  const deleting = keyed.delete('mappings')
  releaseWrite.resolve()
  await Promise.all([removing, deleting])

  assert.equal(await keyed.get('mappings'), null)
  const rebuilt = new MappingStore(keyed)
  assert.deepEqual(await rebuilt.load(), {})
})

test('a set whose load was parked when delete committed writes nothing back', async () => {
  const base = memoryStorage({
    mappings: { oc_a: { orcaChatId: 'chat-a', updatedAt: 1 } }
  })
  const readEntered = deferred()
  const releaseRead = deferred()
  let writes = 0
  const gated: JsonStorage = {
    async get(key) {
      readEntered.resolve()
      await releaseRead.promise
      return base.get(key)
    },
    async set(key, value) {
      writes += 1
      await base.set(key, value)
    },
    delete: (key) => base.delete!(key)
  }
  const keyed = new KeyedStorage(gated)
  const store = new MappingStore(keyed)

  const writing = store.set('oc_b', 'chat-b', 2)
  await readEntered.promise
  // The set has passed its first retired check but has not enqueued its write
  // yet; without the generation gate it would enqueue behind this delete.
  store.retire()
  const deleting = keyed.delete('mappings')
  releaseRead.resolve()
  await Promise.all([writing, deleting])

  assert.equal(writes, 0)
  assert.equal(await keyed.get('mappings'), null)
  assert.deepEqual(await new MappingStore(keyed).load(), {})
})

test('a failed keyed operation does not block the next one', async () => {
  const base = memoryStorage()
  let failNext = true
  const keyed = new KeyedStorage({
    get: (key) => base.get(key),
    async set(key, value) {
      if (failNext) {
        failNext = false
        throw new Error('disk full')
      }
      await base.set(key, value)
    },
    delete: (key) => base.delete!(key)
  })

  await assert.rejects(keyed.set('refusedHistory', ['bad']), /disk full/)
  await keyed.set('refusedHistory', ['good'])
  assert.deepEqual(await keyed.get('refusedHistory'), ['good'])
})

test('scope metadata round-trips and is sanitized on write', async () => {
  const storage = memoryStorage()
  const store = new MappingStore(storage)
  await store.set('oc_group', 'chat-1', 10, {
    chatType: 'group',
    chatName: '  security\u0000-group  ',
    botName: 'TestBot',
    threadKey: 'thread:root'
  })
  assert.deepEqual(await store.get('oc_group'), {
    orcaChatId: 'chat-1',
    updatedAt: 10,
    scope: {
      chatType: 'group',
      chatName: 'security-group',
      botName: 'TestBot',
      threadKey: 'thread:root'
    }
  })

  // A valid scope survives a fresh store reading the persisted table.
  const second = new MappingStore(storage)
  assert.deepEqual((await second.get('oc_group'))?.scope, {
    chatType: 'group',
    chatName: 'security-group',
    botName: 'TestBot',
    threadKey: 'thread:root'
  })

  // A damaged scope is dropped, but the mapping itself stays usable.
  const damaged = memoryStorage({
    mappings: {
      oc_a: { orcaChatId: 'chat-a', updatedAt: 1, scope: { chatType: 'space' } },
      oc_b: { orcaChatId: 'chat-b', updatedAt: 2, scope: ['group'] }
    }
  })
  const third = new MappingStore(damaged)
  assert.deepEqual(await third.get('oc_a'), { orcaChatId: 'chat-a', updatedAt: 1 })
  assert.deepEqual(await third.get('oc_b'), { orcaChatId: 'chat-b', updatedAt: 2 })
})

test('a failed write leaves the old binding and its scope untouched', async () => {
  const base = memoryStorage({
    mappings: {
      oc_a: {
        orcaChatId: 'chat-old',
        updatedAt: 1,
        scope: { chatType: 'group', chatName: 'security-group' }
      }
    }
  })
  const store = new MappingStore({
    get: (key) => base.get(key),
    async set() {
      throw new Error('disk full')
    }
  })
  await assert.rejects(
    store.set('oc_a', 'chat-target', 2, { chatType: 'group', chatName: 'security-group' }),
    /disk full/
  )
  assert.deepEqual(await store.get('oc_a'), {
    orcaChatId: 'chat-old',
    updatedAt: 1,
    scope: { chatType: 'group', chatName: 'security-group' }
  })
  assert.deepEqual((await base.get('mappings') as Record<string, unknown>).oc_a, {
    orcaChatId: 'chat-old',
    updatedAt: 1,
    scope: { chatType: 'group', chatName: 'security-group' }
  })
})

test('a concurrent rebind and another chat write keep both mappings', async () => {
  const base = memoryStorage({
    mappings: {
      oc_a: { orcaChatId: 'chat-old', updatedAt: 1, scope: { chatType: 'p2p' } },
      oc_b: { orcaChatId: 'chat-b', updatedAt: 2, scope: { chatType: 'group' } }
    }
  })
  const firstWrite = deferred()
  const releaseFirst = deferred()
  let writes = 0
  const store = new MappingStore({
    get: (key) => base.get(key),
    async set(key, value) {
      writes += 1
      if (writes === 1) {
        firstWrite.resolve()
        await releaseFirst.promise
      }
      await base.set(key, value)
    }
  })

  const rebinding = store.set('oc_a', 'chat-target', 3, { chatType: 'p2p' })
  await firstWrite.promise
  // The other Feishu chat is bound by an independent turn while the rebind's
  // write is parked; neither read-modify-write may erase the other.
  const binding = store.set('oc_c', 'chat-c', 4, { chatType: 'group', chatName: 'new-group' })
  releaseFirst.resolve()
  await Promise.all([rebinding, binding])

  assert.deepEqual(await store.get('oc_a'), {
    orcaChatId: 'chat-target',
    updatedAt: 3,
    scope: { chatType: 'p2p' }
  })
  assert.deepEqual(await store.get('oc_b'), {
    orcaChatId: 'chat-b',
    updatedAt: 2,
    scope: { chatType: 'group' }
  })
  assert.deepEqual(await store.get('oc_c'), {
    orcaChatId: 'chat-c',
    updatedAt: 4,
    scope: { chatType: 'group', chatName: 'new-group' }
  })
})

test('resetting one session binding keeps every other scope intact', async () => {
  const store = new MappingStore(memoryStorage())
  await store.set('oc_dm', 'chat-dm', 1, { chatType: 'p2p' })
  await store.set('oc_group', 'chat-group', 2, { chatType: 'group' })
  await store.set('oc_group\u0000thread:root', 'chat-topic', 3, {
    chatType: 'group',
    threadKey: 'root'
  })
  await store.remove('oc_group')
  assert.equal(await store.get('oc_group'), null)
  assert.equal((await store.get('oc_dm'))?.orcaChatId, 'chat-dm')
  assert.equal((await store.get('oc_group\u0000thread:root'))?.orcaChatId, 'chat-topic')
})
