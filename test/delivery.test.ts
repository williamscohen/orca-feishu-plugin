import test from 'node:test'
import assert from 'node:assert/strict'
import { LarkChannelError } from '@larksuite/channel'
import {
  Delivery,
  isContentFormatError,
  isRateLimitFailure,
  shouldRetryWithoutThread,
  type DeliveryChannel,
  type DeliveryInput
} from '../src/delivery'
import { OwnMessageIds } from '../src/own-message'

interface Sent {
  chatId: string
  input: DeliveryInput
  options?: { replyTo?: string; replyInThread?: boolean }
}

/** Real @larksuite/channel error shape: HTTP 400/Feishu code wrapped with an Axios-like cause. */
function feishuFormatError(code: number, msg: string): LarkChannelError {
  return new LarkChannelError('format_error', msg, {
    cause: { response: { status: 400, data: { code, msg } } }
  })
}

function channel(options: { failMarkdown?: boolean; failText?: boolean } = {}) {
  const sent: Sent[] = []
  let seq = 0
  const port: DeliveryChannel = {
    async send(chatId, input, opts) {
      if (options.failMarkdown && 'markdown' in input) {
        throw new LarkChannelError('format_error', 'markdown rejected')
      }
      if (options.failText && 'text' in input) {
        throw new LarkChannelError('format_error', 'text rejected')
      }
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

test('a rejected topic reply is retried once without replyInThread', async () => {
  const sent: Sent[] = []
  let threadedAttempts = 0
  const port: DeliveryChannel = {
    async send(chatId, input, opts) {
      if (opts?.replyInThread) {
        threadedAttempts += 1
        throw new Error('thread not supported')
      }
      sent.push({ chatId, input, options: opts })
      return { messageId: 'm-1' }
    }
  }
  const logs: string[] = []
  const delivery = new Delivery(port, { log: (message) => logs.push(message) })
  const result = await delivery.send(
    'oc_1',
    { text: 'hi' },
    { replyTo: 'om_1', replyInThread: true, dedupeKey: 'k1' }
  )
  assert.equal(result.delivered, true)
  assert.equal(threadedAttempts, 1)
  assert.deepEqual(sent[0]!.options, { replyTo: 'om_1' })
  assert.match(logs.join('\n'), /降级/)
  assert.equal(delivery.wasDelivered('k1'), true)
})

test('the topic fallback respects isStopped and still surfaces the error', async () => {
  let stopped = false
  let calls = 0
  const port: DeliveryChannel = {
    async send(_chatId, _input, opts) {
      calls += 1
      if (opts?.replyInThread) {
        // The bridge stops while the rejected threaded attempt is in flight.
        stopped = true
        throw new Error('thread not supported')
      }
      return { messageId: 'm-1' }
    }
  }
  const delivery = new Delivery(port, { isStopped: () => stopped })
  const failed = await delivery.send('oc_1', { text: 'hi' }, { replyInThread: true })
  assert.equal(failed.delivered, false)
  // The first (threaded) call fails; a stopped bridge must not retry.
  assert.equal(calls, 1)
})

test('transient, permission and network errors never trigger a thread fallback', async () => {
  for (const code of [
    'send_timeout',
    'permission_denied',
    'not_connected',
    'auth_failed',
    'upload_failed',
    'ssrf_blocked',
    'format_error'
  ]) {
    let calls = 0
    const port: DeliveryChannel = {
      async send() {
        calls += 1
        throw Object.assign(new Error(code), { code })
      }
    }
    const delivery = new Delivery(port)
    const result = await delivery.send('oc_1', { text: 'hi' }, { replyInThread: true })
    assert.equal(result.delivered, false, code)
    assert.equal(calls, 1, `${code} must be attempted exactly once`)
  }
})

test('HTTP auth status codes are not retried', async () => {
  for (const status of [401, 403]) {
    let calls = 0
    const port: DeliveryChannel = {
      async send() {
        calls += 1
        throw Object.assign(new Error('platform rejected'), { status })
      }
    }
    const delivery = new Delivery(port)
    await delivery.send('oc_1', { text: 'hi' }, { replyInThread: true })
    assert.equal(calls, 1, `HTTP ${status}`)
  }
})

test('rate_limited retries the same payload and options with a bounded attempt count', async () => {
  const attempts: Sent[] = []
  let calls = 0
  const port: DeliveryChannel = {
    async send(chatId, input, options) {
      calls += 1
      attempts.push({ chatId, input, options })
      if (calls < 3) throw new LarkChannelError('rate_limited', 'too many requests')
      return { messageId: 'm-rate-limited' }
    }
  }
  const delivery = new Delivery(port, { rateLimitRetry: { maxAttempts: 3, baseDelayMs: 0 } })
  const input: DeliveryInput = { card: { schema: '2.0', body: { elements: [] } } }
  const result = await delivery.send(
    'oc_rate',
    input,
    { replyTo: 'om_root', replyInThread: true, dedupeKey: 'rate-limit-ok' }
  )
  assert.equal(result.delivered, true)
  assert.equal(attempts.length, 3)
  for (const attempt of attempts) {
    assert.equal(attempt.chatId, 'oc_rate')
    assert.deepEqual(attempt.input, input)
    assert.deepEqual(attempt.options, { replyTo: 'om_root', replyInThread: true })
  }
  assert.equal(delivery.wasDelivered('rate-limit-ok'), true)
})

test('rate_limited stops at the configured bound without a thread fallback', async () => {
  const attempts: Sent[] = []
  const port: DeliveryChannel = {
    async send(chatId, input, options) {
      attempts.push({ chatId, input, options })
      throw new LarkChannelError('rate_limited', 'still throttled')
    }
  }
  const delivery = new Delivery(port, { rateLimitRetry: { maxAttempts: 2, baseDelayMs: 0 } })
  const result = await delivery.send(
    'oc_rate',
    { text: 'hello' },
    { replyTo: 'om_root', replyInThread: true }
  )
  assert.equal(result.delivered, false)
  assert.equal(result.reason, 'rate_limited')
  assert.equal(result.contentFormatError, undefined)
  assert.equal(attempts.length, 2)
  assert.deepEqual(attempts[0]!.options, { replyTo: 'om_root', replyInThread: true })
  assert.deepEqual(attempts[1]!.options, { replyTo: 'om_root', replyInThread: true })
})

test('unknown, timeout, network and 5xx failures are not automatically retried', async () => {
  const errors: unknown[] = [
    new LarkChannelError('unknown', 'response was lost'),
    new LarkChannelError('send_timeout', 'socket timeout'),
    Object.assign(new Error('socket reset'), { code: 'ECONNRESET' }),
    Object.assign(new Error('bad gateway'), { status: 502 }),
    Object.assign(new Error('server error'), { response: { status: 500 } })
  ]
  for (const error of errors) {
    let calls = 0
    const port: DeliveryChannel = {
      async send() {
        calls += 1
        throw error
      }
    }
    const delivery = new Delivery(port, { rateLimitRetry: { maxAttempts: 3, baseDelayMs: 0 } })
    const result = await delivery.send('oc_1', { text: 'hello' }, { replyInThread: true })
    assert.equal(result.delivered, false)
    assert.equal(calls, 1)
    assert.equal(result.contentFormatError, undefined)
  }
})

test('rate-limit classification accepts SDK codes and HTTP 429 only', () => {
  assert.equal(isRateLimitFailure(new LarkChannelError('rate_limited', 'throttled')), true)
  assert.equal(isRateLimitFailure({ status: 429 }), true)
  assert.equal(isRateLimitFailure({ cause: { response: { status: 429 } } }), true)
  assert.equal(isRateLimitFailure(new LarkChannelError('unknown', 'network')), false)
  assert.equal(isRateLimitFailure({ status: 500 }), false)
})

test('format_error only downgrades confirmed content or card format failures', async () => {
  const trueCases: unknown[] = [
    feishuFormatError(230001, 'invalid card content'),
    feishuFormatError(230001, 'invalid parameter'),
    feishuFormatError(230002, 'content format invalid'),
    new LarkChannelError('format_error', 'card 2.0 unsupported')
  ]
  for (const error of trueCases) {
    assert.equal(isContentFormatError(error), true, String(error))
    const attempts: string[] = []
    const port: DeliveryChannel = {
      async send(_chatId, input) {
        attempts.push('card' in input ? 'card' : 'markdown' in input ? 'markdown' : 'other')
        if ('card' in input) throw error
        return { messageId: 'm-fallback' }
      }
    }
    const delivery = new Delivery(port)
    assert.equal(await delivery.sendReply('oc_1', '**hello**', { mode: 'smart' }), true)
    assert.deepEqual(attempts, ['card', 'markdown'])
  }

  const falseCases: unknown[] = [
    feishuFormatError(230019, 'topic does not exist'),
    feishuFormatError(99991672, 'permission denied'),
    feishuFormatError(230002, 'Bot is not in the group'),
    {
      code: 'format_error',
      message: 'group member not allowed',
      cause: { response: { status: 400, data: { code: 230006, msg: 'group member not allowed' } } }
    }
  ]
  for (const error of falseCases) {
    assert.equal(isContentFormatError(error), false, String(error))
    let attempts = 0
    const port: DeliveryChannel = {
      async send() {
        attempts += 1
        throw error
      }
    }
    const delivery = new Delivery(port)
    assert.equal(await delivery.sendReply('oc_1', '**hello**', { mode: 'smart' }), false)
    assert.equal(attempts, 1)
    const result = await delivery.send('oc_1', { card: {} })
    assert.equal(result.delivered, false)
    assert.equal(result.reason, 'format_error')
    assert.equal(result.contentFormatError, undefined)
    assert.equal(attempts, 2)
  }
})

test('classic markdown downgrades to text only for a confirmed content format error', async () => {
  const truePort: DeliveryChannel = {
    async send(_chatId, input) {
      if ('markdown' in input) throw feishuFormatError(230001, 'invalid content format')
      return { messageId: 'm-text' }
    }
  }
  let trueCalls = 0
  const countedTrue: DeliveryChannel = {
    async send(chatId, input, options) {
      trueCalls += 1
      return truePort.send(chatId, input, options)
    }
  }
  assert.equal(await new Delivery(countedTrue).sendWithFallback('oc_1', 'hello'), true)
  assert.equal(trueCalls, 2)

  for (const error of [
    feishuFormatError(230019, 'topic does not exist'),
    feishuFormatError(99991672, 'permission denied'),
    feishuFormatError(230002, 'Bot is not in the group')
  ]) {
    let calls = 0
    const port: DeliveryChannel = {
      async send() {
        calls += 1
        throw error
      }
    }
    assert.equal(await new Delivery(port).sendWithFallback('oc_1', 'hello'), false)
    assert.equal(calls, 1)
  }
})

test('only thread/reply incompatibility errors are retried', () => {
  assert.equal(shouldRetryWithoutThread(new Error('thread not supported')), true)
  assert.equal(shouldRetryWithoutThread(new Error('replyInThread rejected')), true)
  assert.equal(shouldRetryWithoutThread(new Error('send_timeout')), false)
  assert.equal(shouldRetryWithoutThread(new Error('rate limited')), false)
  assert.equal(shouldRetryWithoutThread(new Error('permission denied')), false)
  assert.equal(shouldRetryWithoutThread(new Error('upload failed')), false)
  assert.equal(shouldRetryWithoutThread(new Error('mystery failure')), false)
})

test('markdown-with-thread failures still fall back to text', async () => {
  const sent: Sent[] = []
  const port: DeliveryChannel = {
    async send(chatId, input, opts) {
      if ('markdown' in input) {
        throw new LarkChannelError('format_error', 'markdown rejected')
      }
      sent.push({ chatId, input, options: opts })
      return { messageId: 'm-1' }
    }
  }
  const delivery = new Delivery(port)
  assert.equal(
    await delivery.sendWithFallback('oc_1', 'hi', { replyInThread: true, dedupeKey: 'k2' }),
    true
  )
  assert.equal('text' in sent[0]!.input, true)
  assert.equal(sent[0]!.options?.replyInThread, true)
})

test('recordOwnCard false keeps a reply card out of reference expansion', async () => {
  const { port } = channel()
  const own = new OwnMessageIds()
  const delivery = new Delivery(port, { ownMessages: own })
  await delivery.send('oc_1', { card: {} }, { recordOwnCard: false })
  assert.equal(own.size, 0)
  await delivery.send('oc_1', { card: {} })
  assert.equal(own.size, 1)
})

test('sendReply renders a Card 2.0 message and does not record it as its own card', async () => {
  const { port, sent } = channel()
  const own = new OwnMessageIds()
  const delivery = new Delivery(port, { ownMessages: own })
  assert.equal(
    await delivery.sendReply('oc_1', '## 结论\n\n已处理完成。', {
      mode: 'smart',
      summary: '结论',
      footer: '回到原群：https://example.test'
    }),
    true
  )
  assert.equal(sent.length, 1)
  assert.equal('card' in sent[0]!.input, true)
  const card = ('card' in sent[0]!.input ? sent[0]!.input.card : {}) as {
    schema: string
    config: { summary: { content: string } }
    body: { elements: Array<{ tag: string; content?: string }> }
  }
  assert.equal(card.schema, '2.0')
  assert.equal(card.config.summary.content, '结论')
  assert.equal(card.body.elements.at(-1)!.content, '回到原群：https://example.test')
  assert.equal(own.size, 0)
})

test('sendReply classic mode uses the chunked markdown path', async () => {
  const { port, sent } = channel()
  const delivery = new Delivery(port)
  assert.equal(await delivery.sendReply('oc_1', 'plain **reply**', { mode: 'classic' }), true)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0]!.input, { markdown: 'plain **reply**' })
})

test('a rejected Card 2.0 falls back to markdown without duplicating content', async () => {
  const sent: Sent[] = []
  const port: DeliveryChannel = {
    async send(chatId, input, opts) {
      if ('card' in input) {
        throw new LarkChannelError('format_error', 'card 2.0 unsupported')
      }
      sent.push({ chatId, input, options: opts })
      return { messageId: 'm-1' }
    }
  }
  const logs: string[] = []
  const delivery = new Delivery(port, { log: (message) => logs.push(message) })
  assert.equal(
    await delivery.sendReply('oc_1', '长回复'.repeat(10), { mode: 'smart', dedupeKey: 'reply' }),
    true
  )
  assert.equal(sent.length, 1)
  assert.equal('markdown' in sent[0]!.input, true)
  assert.match(logs.join('\n'), /降级/)
  // The logical reply is now delivered; a retried tick posts nothing more.
  assert.equal(
    await delivery.sendReply('oc_1', '长回复'.repeat(10), { mode: 'smart', dedupeKey: 'reply' }),
    true
  )
  assert.equal(sent.length, 1)
})

test('a Card 2.0 fallback keeps the owner-dm footer and chunks long text', async () => {
  const sent: Sent[] = []
  const port: DeliveryChannel = {
    async send(chatId, input, opts) {
      if ('card' in input) {
        throw new LarkChannelError('format_error', 'card 2.0 unsupported')
      }
      sent.push({ chatId, input, options: opts })
      return { messageId: `m-${sent.length}` }
    }
  }
  const delivery = new Delivery(port)
  const footer = '回到原群：https://applink.feishu.cn/client/chat/open'
  assert.equal(
    await delivery.sendReply('oc_1', '长'.repeat(900), {
      mode: 'smart',
      footer,
      chunkLimit: 400,
      dedupeKey: 'reply'
    }),
    true
  )
  assert.ok(sent.length >= 3)
  const texts = sent.map((record) => ('markdown' in record.input ? record.input.markdown : ''))
  assert.equal(texts.at(-1)!.includes(footer), true)
  assert.equal(texts.slice(0, -1).some((text) => text.includes(footer)), false)
  // A retry posts nothing more: the first chunk owns the logical key.
  const before = sent.length
  assert.equal(
    await delivery.sendReply('oc_1', '长'.repeat(900), {
      mode: 'smart',
      footer,
      chunkLimit: 400,
      dedupeKey: 'reply'
    }),
    true
  )
  assert.equal(sent.length, before)
})

test('classic mode also chunks and appends the footer to the last part', async () => {
  const sent: Sent[] = []
  const port: DeliveryChannel = {
    async send(chatId, input, opts) {
      sent.push({ chatId, input, options: opts })
      return { messageId: `m-${sent.length}` }
    }
  }
  const delivery = new Delivery(port)
  const footer = '回到原群：https://applink.feishu.cn/client/chat/open'
  assert.equal(
    await delivery.sendReply('oc_1', 'x'.repeat(900), {
      mode: 'classic',
      footer,
      chunkLimit: 400
    }),
    true
  )
  assert.ok(sent.length >= 3)
  const texts = sent.map((record) => ('markdown' in record.input ? record.input.markdown : ''))
  assert.equal(texts.at(-1)!.includes(footer), true)
  assert.equal(texts.slice(0, -1).some((text) => text.includes(footer)), false)
})

test('an empty reply body with only a footer sends that footer exactly once', async () => {
  const { port, sent } = channel()
  const delivery = new Delivery(port)
  const footer = '回到原群：https://applink.feishu.cn/client/chat/open'
  assert.equal(
    await delivery.sendReply('oc_1', '   ', { mode: 'smart', footer, dedupeKey: 'empty' }),
    true
  )
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0]!.input, { markdown: footer })
  assert.equal((sent[0]!.input as { markdown: string }).markdown.includes(`\n\n${footer}`), false)
})

test('a partial multi-card failure stops without a duplicate markdown fallback', async () => {
  const sent: Sent[] = []
  let cards = 0
  const port: DeliveryChannel = {
    async send(chatId, input, opts) {
      if ('card' in input) {
        cards += 1
        if (cards > 1) throw new Error('second card rejected')
      }
      sent.push({ chatId, input, options: opts })
      return { messageId: `m-${sent.length}` }
    }
  }
  const logs: string[] = []
  const delivery = new Delivery(port, { log: (message) => logs.push(message) })
  assert.equal(await delivery.sendReply('oc_1', 'x'.repeat(30_000), { mode: 'smart' }), false)
  assert.equal(sent.length, 1)
  assert.equal(sent.some((record) => 'markdown' in record.input), false)
  assert.match(logs.join('\n'), /部分发送失败/)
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

test('a format_error naming reply in thread retries once with only replyTo when opted in', async () => {
  const cases: Array<[string, unknown]> = [
    [
      '230071 English',
      feishuFormatError(230071, 'The message does not support reply in thread.')
    ],
    ['230071 Chinese', feishuFormatError(230071, '该消息不支持话题回复')],
    [
      '230072 English',
      feishuFormatError(230072, 'The chat does not support reply in thread.')
    ],
    ['230072 Chinese', feishuFormatError(230072, '该消息不支持回复线程')],
    [
      'axios cause.response.data.msg',
      {
        code: 'format_error',
        message: 'Request failed with status code 400',
        cause: {
          response: {
            status: 400,
            data: { code: 230072, msg: '不支持回复到话题' }
          }
        }
      }
    ]
  ]
  for (const [label, error] of cases) {
    const sent: Sent[] = []
    let threadedAttempts = 0
    const port: DeliveryChannel = {
      async send(chatId, input, opts) {
        if (opts?.replyInThread) {
          threadedAttempts += 1
          throw error
        }
        sent.push({ chatId, input, options: opts })
        return { messageId: 'm-1' }
      }
    }
    const logs: string[] = []
    const delivery = new Delivery(port, {
      log: (message) => logs.push(message),
      retryThreadFormatError: true
    })
    const result = await delivery.send(
      'oc_1',
      { text: 'SECRET_DRAFT_BODY' },
      { replyTo: 'om_root', replyInThread: true, dedupeKey: `k-format-${label}` }
    )
    assert.equal(result.delivered, true, label)
    assert.equal(threadedAttempts, 1, label)
    assert.deepEqual(sent[0]!.options, { replyTo: 'om_root' }, label)
    const joined = logs.join('\n')
    assert.match(joined, /降级为普通回复（原因：format_error）/, label)
    assert.equal(joined.includes('SECRET_DRAFT_BODY'), false, label)
    assert.equal(joined.includes('reply in thread'), false, label)
    assert.equal(joined.includes('does not support'), false, label)
    assert.equal(joined.includes('不支持'), false, label)
  }
})

test('format_error thread retry is opt-in and 230019 missing topic is not retried', async () => {
  let retried = 0
  const threadedPort: DeliveryChannel = {
    async send(_chatId, _input, opts) {
      if (opts?.replyInThread) {
        throw feishuFormatError(230071, 'The message does not support reply in thread.')
      }
      retried += 1
      return { messageId: 'm-1' }
    }
  }
  const optedIn = new Delivery(threadedPort, { retryThreadFormatError: true })
  assert.equal(
    (await optedIn.send('oc_1', { text: 'hi' }, { replyTo: 'om_1', replyInThread: true }))
      .delivered,
    true
  )
  assert.equal(retried, 1)
  for (const error of [
    feishuFormatError(230071, 'The message does not support reply in thread.'),
    feishuFormatError(230072, '该消息不支持话题回复')
  ]) {
    let calls = 0
    const port: DeliveryChannel = {
      async send() {
        calls += 1
        throw error
      }
    }
    const delivery = new Delivery(port, { retryThreadFormatError: false })
    const result = await delivery.send(
      'oc_1',
      { text: 'hi' },
      { replyTo: 'om_1', replyInThread: true }
    )
    assert.equal(result.delivered, false)
    assert.equal(calls, 1)
  }
  let unrelatedCalls = 0
  const unrelatedPort: DeliveryChannel = {
    async send() {
      unrelatedCalls += 1
      throw feishuFormatError(230001, 'card 2.0 unsupported')
    }
  }
  const unrelated = new Delivery(unrelatedPort, { retryThreadFormatError: true })
  assert.equal(
    (await unrelated.send('oc_1', { text: 'hi' }, { replyTo: 'om_1', replyInThread: true }))
      .delivered,
    false
  )
  assert.equal(unrelatedCalls, 1)
  // 230019 ("话题不存在" / "topic does not exist") is not a thread-support
  // rejection, so it must not trigger the without-thread retry.
  for (const msg of ['话题不存在', 'topic does not exist']) {
    let calls = 0
    const port: DeliveryChannel = {
      async send(_chatId, _input, opts) {
        calls += 1
        if (opts?.replyInThread) throw feishuFormatError(230019, msg)
        return { messageId: 'm-1' }
      }
    }
    const delivery = new Delivery(port, { retryThreadFormatError: true })
    const result = await delivery.send(
      'oc_1',
      { text: 'hi' },
      { replyTo: 'om_1', replyInThread: true }
    )
    assert.equal(result.delivered, false, msg)
    assert.equal(calls, 1, msg)
  }
})

test('fallback logs contain fixed text and reason codes, never SDK error bodies', async () => {
  const sent: Sent[] = []
  const port: DeliveryChannel = {
    async send(chatId, input, opts) {
      if ('card' in input) {
        throw Object.assign(new Error('card rejected: SECRET_DRAFT_BODY'), { code: 'format_error' })
      }
      if ('markdown' in input) {
        throw Object.assign(new Error('markdown rejected: SECRET_DRAFT_BODY'), {
          code: 'format_error'
        })
      }
      sent.push({ chatId, input, options: opts })
      return { messageId: 'm-1' }
    }
  }
  const logs: string[] = []
  const delivery = new Delivery(port, { log: (message) => logs.push(message) })
  assert.equal(await delivery.sendReply('oc_1', 'SECRET_DRAFT_BODY', { mode: 'smart' }), true)
  assert.equal(sent.length, 1)
  const joined = logs.join('\n')
  assert.match(joined, /回复卡片发送失败，降级为原消息格式（原因：format_error）/)
  assert.match(joined, /markdown 发送失败，改用纯文本（原因：format_error）/)
  assert.equal(joined.includes('SECRET_DRAFT_BODY'), false)
})
