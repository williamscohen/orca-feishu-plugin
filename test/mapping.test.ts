import test from 'node:test'
import assert from 'node:assert/strict'
import { MappingStore, MAX_MAPPINGS } from '../src/mapping'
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
