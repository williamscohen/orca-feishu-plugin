import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RECALL_LIMITS,
  RecallRegistry,
  parseRecallPayload
} from '../src/recall'

test('parseRecallPayload accepts flat and enveloped recall events', () => {
  assert.deepEqual(
    parseRecallPayload({
      event_id: 'evt_1',
      message_id: ' om_flat ',
      chat_id: 'oc_chat_1',
      recall_time: '1700000000000',
      recall_type: 'message_recalled'
    }),
    { messageId: 'om_flat', chatId: 'oc_chat_1', recallType: 'message_recalled' }
  )
  assert.deepEqual(
    parseRecallPayload({
      header: { event_id: 'evt_2', event_type: 'im.message.recalled_v1' },
      event: {
        message_id: 'om_env',
        chat_id: 'oc_chat_2',
        recall_type: 'message_recalled'
      }
    }),
    { messageId: 'om_env', chatId: 'oc_chat_2', recallType: 'message_recalled' }
  )
  // camelCase `recallType` is tolerated defensively.
  assert.deepEqual(parseRecallPayload({ event: { message_id: 'om_c', recallType: 'x' } }), {
    messageId: 'om_c',
    recallType: 'x'
  })
})

test('parseRecallPayload rejects missing, blank or non-object payloads', () => {
  assert.equal(parseRecallPayload(null), null)
  assert.equal(parseRecallPayload(undefined), null)
  assert.equal(parseRecallPayload('om_1'), null)
  assert.equal(parseRecallPayload(42), null)
  assert.equal(parseRecallPayload([]), null)
  assert.equal(parseRecallPayload({}), null)
  assert.equal(parseRecallPayload({ message_id: '' }), null)
  assert.equal(parseRecallPayload({ message_id: '   ' }), null)
  assert.equal(parseRecallPayload({ message_id: 123 }), null)
  assert.equal(parseRecallPayload({ event: { chat_id: 'oc_1' } }), null)
  assert.equal(parseRecallPayload({ event: null }), null)
})

test('RecallRegistry remembers ids, deduplicates and prunes expired entries', () => {
  let now = 1_000_000
  const registry = new RecallRegistry({ now: () => now, ttlMs: 1000, maxEntries: 10 })
  registry.mark('om_1', 'oc_1')
  assert.equal(registry.has('om_1'), true)
  assert.equal(registry.has('om_other'), false)
  assert.equal(registry.size, 1)
  // Duplicate mark refreshes the entry instead of growing the map.
  now += 900
  registry.mark('om_1', 'oc_1')
  assert.equal(registry.size, 1)
  now += 900
  assert.equal(registry.has('om_1'), true)
  now += 200
  assert.equal(registry.has('om_1'), false)
  assert.equal(registry.size, 0)
  // Blank ids are ignored.
  registry.mark('')
  registry.mark('   ')
  assert.equal(registry.size, 0)
})

test('RecallRegistry is bounded FIFO and drops the oldest ids first', () => {
  let now = 1_000_000
  const registry = new RecallRegistry({ now: () => now, ttlMs: 60_000, maxEntries: 3 })
  registry.mark('om_1')
  now += 1
  registry.mark('om_2')
  now += 1
  registry.mark('om_3')
  now += 1
  assert.equal(registry.size, 3)
  registry.mark('om_4')
  assert.equal(registry.size, 3)
  assert.equal(registry.has('om_1'), false)
  assert.equal(registry.has('om_2'), true)
  assert.equal(registry.has('om_3'), true)
  assert.equal(registry.has('om_4'), true)
  // Re-marking an existing id moves it to the newest position.
  registry.mark('om_2')
  registry.mark('om_5')
  assert.equal(registry.has('om_3'), false)
  assert.equal(registry.has('om_2'), true)
  assert.equal(registry.has('om_5'), true)
  assert.equal(registry.size, 3)
})

test('RecallRegistry defaults are bounded and clear resets everything', () => {
  let now = 0
  const registry = new RecallRegistry({ now: () => now })
  for (let index = 0; index < RECALL_LIMITS.maxEntries + 20; index += 1) {
    registry.mark(`om_${index}`)
  }
  assert.equal(registry.size, RECALL_LIMITS.maxEntries)
  assert.equal(registry.has('om_0'), false)
  assert.equal(registry.has(`om_${RECALL_LIMITS.maxEntries + 19}`), true)
  registry.clear()
  assert.equal(registry.size, 0)
  assert.equal(registry.has(`om_${RECALL_LIMITS.maxEntries + 19}`), false)
  // Default TTL is ten minutes.
  registry.mark('om_ttl')
  now += RECALL_LIMITS.ttlMs + 1
  assert.equal(registry.has('om_ttl'), false)
})
