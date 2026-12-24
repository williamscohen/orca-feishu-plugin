import test from 'node:test'
import assert from 'node:assert/strict'
import { Delivery, type DeliveryInput } from '../src/delivery'
import { OwnMessageIds } from '../src/own-message'
import {
  buildStreamingCard,
  buildStoppedStreamingCard,
  buildCancelledStreamingCard,
  buildCompletedEmptyStreamingCard,
  isCardKitUnsupportedError,
  resolveCardKitClient,
  sanitizeStreamingText,
  STREAMING_ELEMENT_ID,
  StreamingReplyController,
  truncateUtf8,
  utf8ByteLength,
  type StreamingCardKitClient
} from '../src/streaming-card'

interface RecordedCardKitCall {
  op: 'create' | 'content' | 'settings' | 'update'
  cardId?: string
  elementId?: string
  content?: string
  summary?: string
  cardJson?: object
  sequence?: number
}

function fakeCardKit(options: {
  failCreate?: Error
  failContent?: Error
  failSettings?: Error
  failUpdate?: Error
  onCreate?: () => void | Promise<void>
} = {}) {
  const calls: RecordedCardKitCall[] = []
  let nextId = 0
  const client: StreamingCardKitClient = {
    async createCard(cardJson) {
      calls.push({ op: 'create', cardJson })
      await options.onCreate?.()
      if (options.failCreate) throw options.failCreate
      nextId += 1
      return `card_entity_${nextId}`
    },
    async updateElementContent(cardId, elementId, content, sequence) {
      calls.push({ op: 'content', cardId, elementId, content, sequence })
      if (options.failContent) throw options.failContent
    },
    async closeStreaming(cardId, sequence, summary) {
      calls.push({ op: 'settings', cardId, sequence, summary })
      if (options.failSettings) throw options.failSettings
    },
    async updateCard(cardId, cardJson, sequence) {
      calls.push({ op: 'update', cardId, cardJson, sequence })
      if (options.failUpdate) throw options.failUpdate
    }
  }
  return { client, calls }
}

function fakeDelivery(options: { failSend?: Error; failCardIndex?: number } = {}) {
  const sent: Array<{
    chatId: string
    input: DeliveryInput
    options?: { replyTo?: string; replyInThread?: boolean }
  }> = []
  const ownMessages = new OwnMessageIds()
  let seq = 0
  const delivery = new Delivery(
    {
      async send(chatId, input, opts) {
        seq += 1
        if (options.failSend) throw options.failSend
        if (options.failCardIndex !== undefined && seq === options.failCardIndex) {
          throw new Error('card send failed')
        }
        sent.push({ chatId, input, options: opts })
        return { messageId: `om_stream_${seq}` }
      }
    },
    { ownMessages }
  )
  return { delivery, sent, ownMessages }
}

test('incremental streaming creates card, throttles >= 350ms, increments sequence, and upgrades in place', async () => {
  let clock = 1_000
  const kit = fakeCardKit()
  const del = fakeDelivery()
  const controller = new StreamingReplyController({
    client: kit.client,
    delivery: del.delivery,
    target: { chatId: 'oc_group', replyTo: 'om_trigger', replyInThread: true },
    dedupeKey: 'stream:om_trigger',
    now: () => clock
  })

  // First delta creates streaming card and sends `{ cardId }` with recordOwnCard: false.
  await controller.push('第一段内容')
  assert.equal(controller.hasSentMessage(), true)
  assert.equal(controller.getCardId(), 'card_entity_1')
  assert.equal(controller.getMessageId(), 'om_stream_1')
  assert.equal(del.ownMessages.has('om_stream_1'), false, 'reply card must stay quotable')
  assert.equal(del.sent.length, 1)
  assert.deepEqual(del.sent[0], {
    chatId: 'oc_group',
    input: { cardId: 'card_entity_1' },
    options: { replyTo: 'om_trigger', replyInThread: true }
  })

  const created = kit.calls[0]?.cardJson as {
    schema: string
    config: {
      streaming_mode: boolean
      width_mode: string
      update_multi: boolean
      summary: { content: string }
    }
    body: { elements: Array<{ tag: string; element_id: string; content: string }> }
  }
  assert.equal(created.schema, '2.0')
  assert.equal(created.config.streaming_mode, true)
  assert.equal(created.config.width_mode, 'fill')
  assert.equal(created.config.update_multi, true)
  assert.equal('wide_screen_mode' in created.config, false)
  assert.equal(created.config.summary.content, '第一段内容')
  assert.deepEqual(created.body.elements, [
    { tag: 'markdown', element_id: STREAMING_ELEMENT_ID, content: '第一段内容' }
  ])

  // Rapid delta within 350ms is throttled.
  clock += 200
  await controller.push('第一段内容\n第二段')
  assert.equal(kit.calls.filter((call) => call.op === 'content').length, 0)

  // At >= 350ms the update fires with sequence 1.
  clock += 150
  await controller.push('第一段内容\n第二段完整')
  // Identical content does not re-send even after throttle elapses.
  clock += 500
  await controller.push('第一段内容\n第二段完整')
  // New content fires with sequence 2.
  await controller.push('第一段内容\n第二段完整\n第三段')

  const result = await controller.finalize('最终完整回复内容', {
    mode: 'smart',
    footer: 'Helper · 用时 3s\n回到原群：https://applink.feishu.cn/client/chat/open?openChatId=oc_g'
  })
  assert.deepEqual(result, { handled: true, delivered: true })

  // Verify strict sequence order across content -> settings -> update.
  const sequences = kit.calls
    .filter((call) => call.sequence !== undefined)
    .map((call) => ({ op: call.op, seq: call.sequence }))
  assert.deepEqual(sequences, [
    { op: 'content', seq: 1 },
    { op: 'content', seq: 2 },
    { op: 'settings', seq: 3 },
    { op: 'update', seq: 4 }
  ])
  const finalCard = kit.calls.at(-1)?.cardJson as {
    schema: string
    body: { elements: Array<{ content?: string; text_size?: string }> }
  }
  assert.equal(finalCard.schema, '2.0')
  assert.match(JSON.stringify(finalCard), /最终完整回复内容/)
  assert.match(JSON.stringify(finalCard), /Helper · 用时 3s/)
  assert.match(JSON.stringify(finalCard), /回到原群：/)
  // No duplicate send via delivery for single-card upgrade.
  assert.equal(del.sent.length, 1)
})

test('multi-card finalize updates card 1 in place and sends cards 2..N sequentially via Delivery', async () => {
  const kit = fakeCardKit()
  const del = fakeDelivery()
  const controller = new StreamingReplyController({
    client: kit.client,
    delivery: del.delivery,
    target: { chatId: 'oc_dm', replyTo: 'om_1' },
    dedupeKey: 'stream:om_1'
  })

  await controller.push('开始生成长报告…')
  // Build a reply exceeding 24 KB UTF-8 so planReplyCards produces multiple cards.
  const block = `${'这是一段很长的中文正文，用来触发多卡拆分测试。'.repeat(20)}\n\n`
  const longReply = block.repeat(35)
  const result = await controller.finalize(longReply, {
    mode: 'expanded',
    footer: 'TestBot · 用时 12s'
  })
  assert.deepEqual(result, { handled: true, delivered: true })

  const updateCalls = kit.calls.filter((call) => call.op === 'update')
  assert.equal(updateCalls.length, 1, 'card 1 must be updated in place')
  // Delivery sent 1 `{ cardId }` plus at least 1 overflow `{ card }`.
  assert.ok(del.sent.length >= 2, `expected overflow cards, got ${del.sent.length} sends`)
  assert.ok('cardId' in del.sent[0]!.input)
  for (let index = 1; index < del.sent.length; index += 1) {
    assert.ok('card' in del.sent[index]!.input)
    assert.equal(del.sent[index]!.options?.replyTo, 'om_1')
    assert.equal(del.ownMessages.has(`om_stream_${index + 1}`), false)
  }
  // Footer appears on the last overflow card.
  assert.match(JSON.stringify(del.sent.at(-1)!.input), /TestBot · 用时 12s/)
})

test('permission failure before send triggers onUnsupported and lets caller fall back without double send', async () => {
  const permError = Object.assign(new Error('missing scope cardkit:card:write'), { code: 99991672 })
  const kit = fakeCardKit({ failCreate: permError })
  const del = fakeDelivery()
  let unsupportedCount = 0
  const controller = new StreamingReplyController({
    client: kit.client,
    delivery: del.delivery,
    target: { chatId: 'oc_dm', replyTo: 'om_1' },
    onUnsupported: () => {
      unsupportedCount += 1
    }
  })

  await controller.push('增量文本 1')
  await controller.push('增量文本 2')
  assert.equal(controller.hasSentMessage(), false)
  assert.equal(unsupportedCount, 1)
  // Second push did not hit CardKit again.
  assert.equal(kit.calls.length, 1)
  assert.equal(del.sent.length, 0)

  const finalized = await controller.finalize('最终回复', { mode: 'smart' })
  assert.deepEqual(finalized, { handled: false, delivered: false })
})

test('cancel stops updates and best-effort closes streaming_mode; cancel after create skips delivery.send', async () => {
  let cancelled = false
  const kit1 = fakeCardKit({
    onCreate: () => {
      cancelled = true
    }
  })
  const del1 = fakeDelivery()
  const c1 = new StreamingReplyController({
    client: kit1.client,
    delivery: del1.delivery,
    target: { chatId: 'oc_dm' },
    isCancelled: () => cancelled
  })
  await c1.push('先写一点')
  assert.equal(del1.sent.length, 0, 'must not post message if cancelled right after createCard')
  assert.equal(c1.hasSentMessage(), false)
  assert.deepEqual(
    kit1.calls.map((c) => c.op),
    ['create', 'settings']
  )

  // Cancel after card is already live closes streaming_mode once and ignores subsequent pushes.
  let clock = 0
  const kit2 = fakeCardKit()
  const del2 = fakeDelivery()
  const c2 = new StreamingReplyController({
    client: kit2.client,
    delivery: del2.delivery,
    target: { chatId: 'oc_dm' },
    now: () => clock
  })
  await c2.push('初始正文')
  assert.equal(c2.hasSentMessage(), true)
  await c2.cancel()
  await c2.cancel()
  clock += 1000
  await c2.push('撤回后不应再推')
  assert.deepEqual(
    kit2.calls.map((c) => ({ op: c.op, seq: c.sequence })),
    [
      { op: 'create', seq: undefined },
      { op: 'settings', seq: 1 }
    ]
  )
})

test('sanitizeStreamingText strips ANSI, complete/unclosed local markers, preserves code/https, and trims UTF-8 safely', () => {
  assert.equal(
    sanitizeStreamingText('\u001B[32m你好\u001B[0m 世界'),
    '你好 世界'
  )
  // Pure local image / file (complete or unclosed) collapses to empty -> no empty streaming card.
  assert.equal(sanitizeStreamingText('![图](/tmp/screenshot.png)'), '')
  assert.equal(sanitizeStreamingText('![图](/tmp/screen'), '')
  assert.equal(sanitizeStreamingText('![正在输出'), '')
  assert.equal(sanitizeStreamingText('[报告](/tmp/report.pdf)'), '')
  assert.equal(sanitizeStreamingText('[报告](file:///tmp/report'), '')
  assert.equal(sanitizeStreamingText('[报告](C:\\temp\\report'), '')
  assert.equal(sanitizeStreamingText('[报告](<C:\\Users\\alice\\secret.pdf'), '')
  assert.equal(sanitizeStreamingText('[报告](<file:///tmp/a'), '')
  assert.equal(sanitizeStreamingText('[报告](FILE:///C:/Users/alice/a.pdf'), '')
  assert.equal(sanitizeStreamingText('[报告]( /tmp/secret.pdf'), '')
  assert.equal(sanitizeStreamingText('正文\n[报告](<C:\\Users\\alice\\secret.pdf'), '正文')
  assert.equal(sanitizeStreamingText('正文\n[报告](FILE:///C:/Users/alice/a.pdf'), '正文')

  // Partial marker appended after real prose leaves the prose intact.
  assert.equal(sanitizeStreamingText('结果如下：\n![图1](/tmp/a'), '结果如下：')
  assert.equal(sanitizeStreamingText('文档在此：[飞书](https://open.feishu.cn)'), '文档在此：[飞书](https://open.feishu.cn)')

  // Markers inside fenced code blocks stay untouched.
  const fenced = '```md\n![demo](/tmp/a.png)\n```'
  assert.equal(sanitizeStreamingText(fenced), fenced)

  // UTF-8 safe trimming never exceeds byte budget or splits surrogate pairs.
  const emoji = '🚀测试'.repeat(20)
  const trimmed = truncateUtf8(emoji, 30)
  assert.ok(utf8ByteLength(trimmed) <= 30)
  // Verify no lone surrogates remain.
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(trimmed), false)
})

test('isCardKitUnsupportedError detects 403, 99991672, permission_denied and scope messages', () => {
  assert.equal(isCardKitUnsupportedError({ code: 403 }), true)
  assert.equal(isCardKitUnsupportedError({ code: 99991672 }), true)
  assert.equal(isCardKitUnsupportedError({ code: 'permission_denied' }), true)
  assert.equal(isCardKitUnsupportedError({ response: { status: 403 } }), true)
  assert.equal(isCardKitUnsupportedError({ response: { data: { code: 99991672 } } }), true)
  assert.equal(isCardKitUnsupportedError(new Error('missing scope cardkit:card:write')), true)
  assert.equal(isCardKitUnsupportedError(new Error('network ECONNRESET')), false)
  assert.equal(isCardKitUnsupportedError({ code: 429, message: 'rate limited' }), false)
})

test('resolveCardKitClient resolves from rawClient and rejects non-zero response codes', async () => {
  assert.equal(resolveCardKitClient({}), null)

  const rawCalls: string[] = []
  const client = resolveCardKitClient({
    rawClient: {
      cardkit: {
        v1: {
          card: {
            async create() {
              rawCalls.push('create')
              return { code: 0, data: { card_id: 'c_raw_1' } }
            },
            async settings() {
              rawCalls.push('settings')
              return { code: 0 }
            },
            async update() {
              rawCalls.push('update')
              return { code: 99991672, msg: 'no permission' }
            }
          },
          cardElement: {
            async content() {
              rawCalls.push('content')
              return { code: 0 }
            }
          }
        }
      }
    }
  })
  assert.ok(client)
  const cardId = await client.createCard(buildStreamingCard('hello'))
  assert.equal(cardId, 'c_raw_1')
  await client.updateElementContent(cardId, STREAMING_ELEMENT_ID, 'hello world', 1)
  await client.closeStreaming(cardId, 2, 'hello world')
  await assert.rejects(
    () => client.updateCard(cardId, { schema: '2.0' }, 3),
    (error: unknown) => isCardKitUnsupportedError(error)
  )
  assert.deepEqual(rawCalls, ['create', 'content', 'settings', 'update'])
})

test('resolveCardKitClient prefers rawClient over channel.createCard/updateCardById so 2xx business errors are never swallowed', async () => {
  let channelCreateCalls = 0
  let channelUpdateCalls = 0
  let createResp: Record<string, unknown> = { code: 99991672, msg: 'no permission' }
  let updateResp: Record<string, unknown> = { code: 230099, msg: 'rejected' }
  const seenUuids: string[] = []

  const larkChannelStub = {
    async createCard() {
      channelCreateCalls += 1
      return { cardId: 'should_not_be_used' }
    },
    async updateCardById() {
      channelUpdateCalls += 1
      // Simulates LarkChannel.updateCardById swallowing 2xx business errors.
    },
    rawClient: {
      cardkit: {
        v1: {
          card: {
            async create() {
              return createResp
            },
            async settings(req: { data: { uuid: string } }) {
              seenUuids.push(req.data.uuid)
              return { code: 0 }
            },
            async update(req: { data: { uuid: string } }) {
              seenUuids.push(req.data.uuid)
              return updateResp
            }
          },
          cardElement: {
            async content(req: { data: { uuid: string } }) {
              seenUuids.push(req.data.uuid)
              return { code: 0 }
            }
          }
        }
      }
    }
  }

  const client = resolveCardKitClient(larkChannelStub)
  assert.ok(client)

  // Case 1: card.create returns HTTP 2xx with code 99991672 -> triggers onUnsupported.
  let unsupported = 0
  const del1 = fakeDelivery()
  const c1 = new StreamingReplyController({
    client,
    delivery: del1.delivery,
    target: { chatId: 'oc_dm' },
    onUnsupported: () => {
      unsupported += 1
    }
  })
  await c1.push('hello')
  assert.equal(unsupported, 1)
  assert.equal(c1.hasSentMessage(), false)
  assert.equal(channelCreateCalls, 0)

  // Case 2: card.create succeeds, card.update returns HTTP 2xx with code 230099 -> finalize returns delivered: false.
  createResp = { code: 0, data: { card_id: 'card_very_long_identifier_0123456789_abcdef_extra' } }
  updateResp = { code: 230099, msg: 'rejected' }
  const del2 = fakeDelivery()
  const c2 = new StreamingReplyController({
    client,
    delivery: del2.delivery,
    target: { chatId: 'oc_dm' }
  })
  await c2.push('delta 1')
  assert.equal(c2.hasSentMessage(), true)
  const finalized = await c2.finalize('final body', { mode: 'smart' })
  assert.deepEqual(finalized, { handled: true, delivered: false })
  assert.equal(channelUpdateCalls, 0)
  for (const uuid of seenUuids) {
    assert.ok(uuid.length <= 50, `uuid must stay <= 50 chars, got ${uuid.length}`)
  }
})

test('delivery.send permission failure does not pollute cardkitUnsupported and mid-turn classic switch still updates final card', async () => {
  // IM send permission failure must NOT invoke onUnsupported.
  const kit1 = fakeCardKit()
  const delPermFail = fakeDelivery({
    failSend: Object.assign(new Error('missing im:message:send_as_bot'), { code: 99991672 })
  })
  let unsupported = 0
  const c1 = new StreamingReplyController({
    client: kit1.client,
    delivery: delPermFail.delivery,
    target: { chatId: 'oc_dm' },
    onUnsupported: () => {
      unsupported += 1
    }
  })
  await c1.push('hello')
  assert.equal(c1.hasSentMessage(), false)
  assert.equal(unsupported, 0, 'IM send permission error must not mark CardKit unsupported')

  // Mid-turn switch to classic mode still upgrades the already-sent streaming card with smart Card 2.0.
  const kit2 = fakeCardKit()
  const del2 = fakeDelivery()
  const c2 = new StreamingReplyController({
    client: kit2.client,
    delivery: del2.delivery,
    target: { chatId: 'oc_dm' }
  })
  await c2.push('partial')
  const res = await c2.finalize('最终完整正文', { mode: 'classic', footer: 'Bot · 用时 2s' })
  assert.deepEqual(res, { handled: true, delivered: true })
  const updateCall = kit2.calls.find((c) => c.op === 'update')
  assert.ok(updateCall, 'already-sent streaming card must still be upgraded in place')
  assert.match(JSON.stringify(updateCall.cardJson), /最终完整正文/)
  assert.match(JSON.stringify(updateCall.cardJson), /Bot · 用时 2s/)
})


test('streaming cards add a compact stop button only when a stop identity exists', () => {
  const plain = buildStreamingCard('hello')
  assert.doesNotMatch(JSON.stringify(plain), /停止等待/)
  const withStop = buildStreamingCard('hello', undefined, {
    profileId: 'default',
    messageId: 'om_trigger'
  })
  const body = (withStop as { body: { elements: Array<Record<string, unknown>> } }).body
  const button = body.elements.find((element) => element.tag === 'button')
  assert.ok(button)
  assert.equal(JSON.stringify(button).includes('停止等待'), true)
  assert.equal(JSON.stringify(button).includes('"kind":"orca_turn_stop"'), true)
  assert.equal(JSON.stringify(button).includes('"profileId":"default"'), true)
  assert.equal(JSON.stringify(button).includes('"messageId":"om_trigger"'), true)

  const stopped = buildStoppedStreamingCard('partial text')
  assert.equal((stopped as { header: { template: string } }).header.template, 'grey')
  assert.match(JSON.stringify(stopped), /⏹ 已停止/)
  assert.match(JSON.stringify(stopped), /partial text/)
  assert.doesNotMatch(JSON.stringify(stopped), /停止等待/)
  assert.match(JSON.stringify(buildStoppedStreamingCard('   ')), /（已停止）/)

  const cancelled = JSON.stringify(buildCancelledStreamingCard('partial text'))
  assert.match(cancelled, /partial text/)
  assert.doesNotMatch(cancelled, /已停止/)
  assert.doesNotMatch(cancelled, /停止等待/)
})

test('stop writes a grey stopped streaming card without the button and blocks later pushes', async () => {
  const kit = fakeCardKit()
  const del = fakeDelivery()
  const controller = new StreamingReplyController({
    client: kit.client,
    delivery: del.delivery,
    target: { chatId: 'oc_group', replyTo: 'om_trigger' },
    dedupeKey: 'stream:stop',
    stop: { profileId: 'default', messageId: 'om_trigger' },
    throttleMs: 0
  })
  await controller.push('第一段')
  const created = kit.calls[0]?.cardJson as { body: { elements: Array<{ tag: string }> } }
  assert.equal(created.body.elements.some((element) => element.tag === 'button'), true)

  await controller.stop()
  const stoppedCall = kit.calls.find((call) => call.op === 'update')
  assert.ok(stoppedCall, 'stopping an already-sent card rewrites it')
  const stoppedCard = JSON.stringify(stoppedCall!.cardJson)
  assert.match(stoppedCard, /⏹ 已停止/)
  assert.match(stoppedCard, /第一段/)
  assert.doesNotMatch(stoppedCard, /停止等待/)
  assert.equal(kit.calls.some((call) => call.op === 'settings'), true)

  const before = kit.calls.length
  await controller.push('第二段不应发送')
  assert.equal(kit.calls.length, before)
  await controller.stop()
  assert.equal(kit.calls.length, before, 'stop is idempotent')
})

test('cancel (timeout to async) removes the stop button without saying 已停止; stop writes ⏹ 已停止', async () => {
  for (const withStop of [true, false]) {
    const kit = fakeCardKit()
    const del = fakeDelivery()
    const controller = new StreamingReplyController({
      client: kit.client,
      delivery: del.delivery,
      target: { chatId: 'oc_dm', replyTo: 'om_trigger' },
      ...(withStop ? { stop: { profileId: 'default', messageId: 'om_trigger' } } : {})
    })
    await controller.push('partial')
    await controller.cancel()
    const updates = kit.calls.filter((call) => call.op === 'update')
    assert.equal(updates.length, withStop ? 1 : 0)
    if (withStop) {
      const rendered = JSON.stringify(updates[0]!.cardJson)
      assert.match(rendered, /partial/, 'the streamed body is kept')
      assert.doesNotMatch(rendered, /已停止/, 'a non-user stop must never claim stopped')
      assert.doesNotMatch(rendered, /停止等待/)
    }
  }

  const stopKit = fakeCardKit()
  const stopDel = fakeDelivery()
  const stopping = new StreamingReplyController({
    client: stopKit.client,
    delivery: stopDel.delivery,
    target: { chatId: 'oc_dm', replyTo: 'om_trigger' },
    stop: { profileId: 'default', messageId: 'om_trigger' }
  })
  await stopping.push('partial')
  await stopping.stop()
  const stopUpdates = stopKit.calls.filter((call) => call.op === 'update')
  assert.equal(stopUpdates.length, 1)
  const stoppedRendered = JSON.stringify(stopUpdates[0]!.cardJson)
  assert.match(stoppedRendered, /⏹ 已停止/)
  assert.match(stoppedRendered, /partial/)
  assert.doesNotMatch(stoppedRendered, /停止等待/)
  assert.equal(
    (stopUpdates[0]!.cardJson as { header: { template: string } }).header.template,
    'grey'
  )
})

test('a stopped streaming card respects the owner-active gate and never finalizes', async () => {
  const kit = fakeCardKit()
  const del = fakeDelivery()
  let active = false
  const controller = new StreamingReplyController({
    client: kit.client,
    delivery: del.delivery,
    target: { chatId: 'oc_dm', replyTo: 'om_trigger' },
    stop: { profileId: 'default', messageId: 'om_trigger' },
    isOwnerActive: () => active
  })
  await controller.push('partial')
  await controller.stop()
  assert.equal(kit.calls.some((call) => call.op === 'update'), false)
  active = true
  const result = await controller.finalize('final answer', { mode: 'classic' })
  assert.deepEqual(result, { handled: true, delivered: false })
  assert.equal(
    kit.calls.some((call) => call.op === 'update' && JSON.stringify(call.cardJson).includes('final answer')),
    false
  )
})


test('an empty streaming completion removes the stop button without showing a stopped state', async () => {
  const kit = fakeCardKit()
  const del = fakeDelivery()
  const controller = new StreamingReplyController({
    client: kit.client,
    delivery: del.delivery,
    target: { chatId: 'oc_dm', replyTo: 'om_trigger' },
    stop: { profileId: 'default', messageId: 'om_trigger' }
  })
  await controller.push('部分内容')
  const result = await controller.finalize('   ', { mode: 'classic' })
  assert.deepEqual(result, { handled: true, delivered: true })
  const update = kit.calls.find((call) => call.op === 'update')
  assert.ok(update)
  const rendered = JSON.stringify(update!.cardJson)
  assert.match(rendered, /✅ 已完成/)
  assert.match(rendered, /部分内容/)
  assert.doesNotMatch(rendered, /停止等待/)
  assert.doesNotMatch(rendered, /已停止/)

  const preview = buildCompletedEmptyStreamingCard('   ')
  assert.match(JSON.stringify(preview), /（无文字回复）/)
  assert.doesNotMatch(JSON.stringify(preview), /停止等待/)
})
