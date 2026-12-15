import test from 'node:test'
import assert from 'node:assert/strict'
import { KeyedStorage, MappingStore, MAX_MAPPINGS, type ChatMapping, type JsonStorage } from '../src/mapping'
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

function rebindInput(
  key: string,
  expected: ChatMapping,
  targetChatId: string,
  overrides: Partial<Parameters<MappingStore['conditionalRebind']>[0]> = {}
): Parameters<MappingStore['conditionalRebind']>[0] {
  return {
    key,
    expected,
    expectedBot: 'TestBot',
    targetChatId,
    now: 50,
    botOf: () => 'TestBot',
    isBotConfigured: () => true,
    ...overrides
  }
}

test('prototype-reserved keys are rejected for reads and writes without touching the table', async () => {
  const stored = JSON.parse(
    '{"__proto__":{"orcaChatId":"polluted","updatedAt":1},"constructor":{"orcaChatId":"c","updatedAt":1},"toString":{"orcaChatId":"t","updatedAt":1},"hasOwnProperty":{"orcaChatId":"h","updatedAt":1},"oc_ok":{"orcaChatId":"chat-ok","updatedAt":2}}'
  )
  const storage = memoryStorage({ mappings: stored })
  const store = new MappingStore(storage)
  const all = await store.load()
  assert.deepEqual(Object.keys(all), ['oc_ok'])
  assert.deepEqual(await store.get('oc_ok'), { orcaChatId: 'chat-ok', updatedAt: 2 })
  for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'prototype', 'valueOf']) {
    assert.equal(await store.get(key), null)
    await assert.rejects(() => store.set(key, 'chat-evil', 3), /无效的会话映射键/)
    await assert.rejects(() => store.remove(key), /无效的会话映射键/)
    const result = await store.conditionalRebind(
      rebindInput(key, { orcaChatId: 'chat-ok', updatedAt: 2 }, 'chat-target')
    )
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.reason, 'reserved')
    const removal = await store.removeIfUnchanged(key, { orcaChatId: 'chat-ok', updatedAt: 2 })
    assert.equal(removal.ok, false)
    if (!removal.ok) assert.equal(removal.reason, 'reserved')
  }
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
  assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'orcaChatId'), false)
  // Storage table still contains only the legacy malformed entries plus oc_ok.
  const raw = (await storage.get('mappings')) as Record<string, unknown>
  assert.equal(Object.hasOwn(raw, 'oc_ok'), true)
  assert.equal(Object.hasOwn(raw, '__proto__'), true)
})

test('conditionalRebind rewrites only while snapshot, bot and target uniqueness all hold', async () => {
  const storage = memoryStorage({
    mappings: {
      oc_a: { orcaChatId: 'chat-old', updatedAt: 1, scope: { chatType: 'p2p', botName: 'TestBot' } },
      oc_b: { orcaChatId: 'chat-other', updatedAt: 2, scope: { chatType: 'group' } }
    }
  })
  const store = new MappingStore(storage)
  const snapshot = (await store.get('oc_a'))!
  // Conflict: oc_b already owns chat-other.
  const conflict = await store.conditionalRebind(rebindInput('oc_a', snapshot, 'chat-other'))
  assert.equal(conflict.ok, false)
  if (!conflict.ok) assert.equal(conflict.reason, 'conflict')
  assert.equal((await store.get('oc_a'))?.orcaChatId, 'chat-old')

  // Bot ownership no longer configured or no longer matches.
  const botMismatch = await store.conditionalRebind(
    rebindInput('oc_a', snapshot, 'chat-new', { expectedBot: 'OtherBot' })
  )
  assert.equal(botMismatch.ok, false)
  if (!botMismatch.ok) assert.equal(botMismatch.reason, 'bot')
  const botRemoved = await store.conditionalRebind(
    rebindInput('oc_a', snapshot, 'chat-new', { isBotConfigured: () => false })
  )
  assert.equal(botRemoved.ok, false)
  if (!botRemoved.ok) assert.equal(botRemoved.reason, 'bot')

  // Stale snapshot after another mutation is rejected.
  await store.set('oc_a', 'chat-newer', 10, { chatType: 'p2p', botName: 'TestBot' })
  const stale = await store.conditionalRebind(rebindInput('oc_a', snapshot, 'chat-new'))
  assert.equal(stale.ok, false)
  if (!stale.ok) {
    assert.equal(stale.reason, 'changed')
    assert.equal(stale.error, '映射已变化，请刷新后重试。')
  }
  assert.equal((await store.get('oc_a'))?.orcaChatId, 'chat-newer')

  // Fresh snapshot succeeds and preserves scope with the updated bot name.
  const fresh = (await store.get('oc_a'))!
  const ok = await store.conditionalRebind(
    rebindInput('oc_a', fresh, 'chat-new', {
      now: 12,
      expectedBot: 'RenamedBot',
      botOf: () => 'RenamedBot',
      scope: { ...fresh.scope!, botName: 'RenamedBot' }
    })
  )
  assert.equal(ok.ok, true)
  assert.deepEqual(await store.get('oc_a'), {
    orcaChatId: 'chat-new',
    updatedAt: 12,
    scope: { chatType: 'p2p', botName: 'RenamedBot' }
  })
})

test('set refuses a target already owned by another key without overwriting either row', async () => {
  const storage = memoryStorage({
    mappings: {
      oc_b: { orcaChatId: 'chat-old', updatedAt: 1, scope: { chatType: 'p2p', botName: 'TestBot' } }
    }
  })
  const store = new MappingStore(storage)
  const conflict = await store.set('oc_a', 'chat-old', 10, { chatType: 'p2p', botName: 'TestBot' })
  assert.equal(conflict.ok, false)
  if (!conflict.ok) {
    assert.equal(conflict.reason, 'conflict')
    assert.match(conflict.error, /已绑定到其它飞书会话/)
  }
  assert.equal(await store.get('oc_a'), null)
  assert.equal((await store.get('oc_b'))?.orcaChatId, 'chat-old')

  // Updating the same key to its own current target is still allowed.
  const sameKey = await store.set('oc_b', 'chat-old', 11, { chatType: 'p2p', botName: 'TestBot' })
  assert.equal(sameKey.ok, true)
  assert.equal((await store.get('oc_b'))?.updatedAt, 11)

  store.retire()
  const retired = await store.set('oc_new', 'chat-new', 12)
  assert.equal(retired.ok, false)
  if (!retired.ok) assert.equal(retired.reason, 'retired')
  assert.equal(await store.get('oc_new'), null)
})

test('a parked set and a contending conditionalRebind keep target uniqueness and a clear result', async () => {
  const base = memoryStorage({
    mappings: {
      oc_b: { orcaChatId: 'chat-old', updatedAt: 1, scope: { chatType: 'p2p', botName: 'TestBot' } }
    }
  })
  const writeEntered = deferred()
  const releaseWrite = deferred()
  let writes = 0
  const storage: JsonStorage = {
    get: (key) => base.get(key),
    async set(key, value) {
      writes += 1
      if (writes === 1) {
        writeEntered.resolve()
        await releaseWrite.promise
      }
      await base.set(key, value)
    }
  }
  const store = new MappingStore(storage)
  const snapshot = (await store.get('oc_b'))!

  // set() has already passed its uniqueness check and is parked at storage.
  const setting = store.set('oc_a', 'chat-new', 10, { chatType: 'p2p', botName: 'TestBot' })
  await writeEntered.promise
  // The conditionalRebind queues inside the same mutation FIFO while set is
  // still in flight; it must observe set's write and reject the same target.
  const rebinding = store.conditionalRebind(rebindInput('oc_b', snapshot, 'chat-new'))
  releaseWrite.resolve()
  const [setResult, rebindResult] = await Promise.all([setting, rebinding])
  assert.equal(setResult.ok, true)
  assert.equal(rebindResult.ok, false)
  if (!rebindResult.ok) assert.equal(rebindResult.reason, 'conflict')
  const all = await store.load()
  assert.equal(all.oc_a?.orcaChatId, 'chat-new')
  assert.equal(all.oc_b?.orcaChatId, 'chat-old')
  assert.equal(
    Object.values(all).filter((mapping) => mapping.orcaChatId === 'chat-new').length,
    1,
    'only one mapping may own the contended target'
  )
})

test('a parked conditionalRebind makes a queued set contend for the same target fail cleanly', async () => {
  const base = memoryStorage({
    mappings: {
      oc_b: { orcaChatId: 'chat-old', updatedAt: 1, scope: { chatType: 'p2p', botName: 'TestBot' } }
    }
  })
  const writeEntered = deferred()
  const releaseWrite = deferred()
  let writes = 0
  const storage: JsonStorage = {
    get: (key) => base.get(key),
    async set(key, value) {
      writes += 1
      if (writes === 1) {
        writeEntered.resolve()
        await releaseWrite.promise
      }
      await base.set(key, value)
    }
  }
  const store = new MappingStore(storage)
  const snapshot = (await store.get('oc_b'))!
  const rebinding = store.conditionalRebind(rebindInput('oc_b', snapshot, 'chat-new'))
  await writeEntered.promise
  const setting = store.set('oc_a', 'chat-new', 10, { chatType: 'p2p', botName: 'TestBot' })
  releaseWrite.resolve()
  const [rebindResult, setResult] = await Promise.all([rebinding, setting])
  assert.equal(rebindResult.ok, true)
  assert.equal(setResult.ok, false)
  if (!setResult.ok) assert.equal(setResult.reason, 'conflict')
  const all = await store.load()
  assert.equal(all.oc_b?.orcaChatId, 'chat-new')
  assert.equal(all.oc_a, undefined)
  assert.equal(Object.values(all).filter((mapping) => mapping.orcaChatId === 'chat-new').length, 1)
})

test('removeIfUnchanged deletes only the exact snapshot and releases the target', async () => {
  const store = new MappingStore(memoryStorage())
  await store.set('oc_a', 'chat-1', 1, { chatType: 'p2p' })
  await store.set('oc_b', 'chat-2', 2, { chatType: 'p2p' })
  const snapshot = (await store.get('oc_a'))!
  await store.set('oc_a', 'chat-1', 9, { chatType: 'p2p' })
  const stale = await store.removeIfUnchanged('oc_a', snapshot)
  assert.equal(stale.ok, false)
  if (!stale.ok) assert.equal(stale.reason, 'changed')
  assert.equal((await store.get('oc_a'))?.updatedAt, 9)

  const fresh = (await store.get('oc_a'))!
  const removed = await store.removeIfUnchanged('oc_a', fresh)
  assert.equal(removed.ok, true)
  assert.equal(await store.get('oc_a'), null)
  // After removal the target is free again for another mapping.
  const rebound = await store.conditionalRebind(
    rebindInput('oc_b', (await store.get('oc_b'))!, 'chat-1')
  )
  assert.equal(rebound.ok, true)
  assert.equal((await store.get('oc_b'))?.orcaChatId, 'chat-1')
})

test('conditionalRebind refuses a retired store without writing', async () => {
  const storage = memoryStorage({
    mappings: { oc_a: { orcaChatId: 'chat-1', updatedAt: 1 } }
  })
  const store = new MappingStore(storage)
  const snapshot = (await store.get('oc_a'))!
  store.retire()
  const result = await store.conditionalRebind(rebindInput('oc_a', snapshot, 'chat-2'))
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.reason, 'retired')
  assert.deepEqual((await storage.get('mappings') as Record<string, unknown>).oc_a, {
    orcaChatId: 'chat-1',
    updatedAt: 1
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
