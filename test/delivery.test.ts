import test from 'node:test'
import assert from 'node:assert/strict'
import { Delivery, type DeliveryChannel, type DeliveryInput } from '../src/delivery'
import { OwnMessageIds } from '../src/own-message'

interface Sent {
  chatId: string
  input: DeliveryInput
  options?: { replyTo?: string; replyInThread?: boolean }
}

function channel(options: { failMarkdown?: boolean; failText?: boolean } = {}) {
  const sent: Sent[] = []
  let seq = 0
  const port: DeliveryChannel = {
    async send(chatId, input, opts) {
      if (options.failMarkdown && 'markdown' in input) throw new Error('markdown rejected')
      if (options.failText && 'text' in input) throw new Error('text rejected')
      sent.push({ chatId, input, options: opts })
      seq += 1
      return { messageId: `m-${seq}` }
    }
  }
  return { port, sent }
}

test('a card send records its message id, a text send does not', async () => {
  const { port, sent } = channel()
  const own = new OwnMessageIds()
  const delivery = new Delivery(port, { ownMessages: own })
  await delivery.send('oc_1', { card: {} })
  await delivery.send('oc_1', { markdown: 'hi' })
  assert.equal(sent.length, 2)
  assert.equal(own.size, 1)
  assert.equal(own.has('m-1'), true)
  assert.equal(own.has('m-2'), false)
})

test('dedupe keys are recorded only after a real success', async () => {
  const { port, sent } = channel()
  let fail = true
  const failing: DeliveryChannel = {
    async send(chatId, input, opts) {
      if (fail) throw new Error('transient')
      return port.send(chatId, input, opts)
    }
  }
  const delivery = new Delivery(failing)
  const first = await delivery.send('oc_1', { text: 'hi' }, { dedupeKey: 'k1' })
  assert.equal(first.delivered, false)
  assert.equal(delivery.wasDelivered('k1'), false)
  fail = false
  assert.equal((await delivery.send('oc_1', { text: 'hi' }, { dedupeKey: 'k1' })).delivered, true)
  assert.equal(delivery.wasDelivered('k1'), true)
  // A retry of the same logical message is skipped, not posted twice.
  const again = await delivery.send('oc_1', { text: 'hi' }, { dedupeKey: 'k1' })
  assert.deepEqual(again, { delivered: true, deduped: true })
  assert.equal(sent.length, 1)
})

test('the stopped recheck blocks every send', async () => {
  const { port, sent } = channel()
  let stopped = true
  const delivery = new Delivery(port, { isStopped: () => stopped })
  await delivery.send('oc_1', { text: 'hi' })
  assert.equal(await delivery.sendWithFallback('oc_1', 'hi'), false)
  assert.equal(sent.length, 0)
  stopped = false
  await delivery.send('oc_1', { text: 'hi' })
  assert.equal(sent.length, 1)
})

test('markdown falls back to plain text and shares the dedupe key', async () => {
  const { port, sent } = channel({ failMarkdown: true })
  const delivery = new Delivery(port)
  assert.equal(await delivery.sendWithFallback('oc_1', 'hi', { dedupeKey: 'k1' }), true)
  assert.equal(sent.length, 1)
  assert.equal('text' in sent[0].input, true)
  // The key now covers the fallback: a retry posts nothing more.
  assert.equal(await delivery.sendWithFallback('oc_1', 'hi', { dedupeKey: 'k1' }), true)
  assert.equal(sent.length, 1)
})

test('replyTo and replyInThread are forwarded only when set', async () => {
  const { port, sent } = channel()
  const delivery = new Delivery(port)
  await delivery.send('oc_1', { text: 'a' })
  await delivery.send('oc_1', { text: 'b' }, { replyTo: 'om_1' })
  await delivery.send('oc_1', { text: 'c' }, { replyTo: 'om_1', replyInThread: true })
  assert.equal(sent[0].options, undefined)
  assert.deepEqual(sent[1].options, { replyTo: 'om_1' })
  assert.deepEqual(sent[2].options, { replyTo: 'om_1', replyInThread: true })
})

test('an empty chat id is never sent and a platform error never throws', async () => {
  const { port, sent } = channel()
  const delivery = new Delivery(port)
  const result = await delivery.send('   ', { text: 'hi' })
  assert.equal(result.delivered, false)
  assert.equal(sent.length, 0)
  const throwing: DeliveryChannel = {
    async send() {
      throw new Error('boom')
    }
  }
  const bad = new Delivery(throwing)
  const failed = await bad.send('oc_1', { text: 'hi' })
  assert.equal(failed.delivered, false)
})
