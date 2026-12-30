import test from 'node:test'
import assert from 'node:assert/strict'
import { OrcaCli } from '../src/cli'
import { DEFAULT_CONFIG, pushedItemsKeyForProfile } from '../src/config'
import { DecisionCardRegistry } from '../src/decision-card'
import {
  ItemAnswerService,
  MAX_ANSWERED_ROUNDS,
  PUSHED_ITEMS_MAX,
  PushedItemsTracker,
  configuredBots,
  explicitDmTargets,
  extractPendingAsk,
  isExplicitDmTarget,
  itemPushKey,
  itemSnapshotKey,
  matchesConfiguredBot,
  normalizePushedItems,
  owningConfiguredBot,
  parseCardAnswerAction,
  parseItemDetailResult,
  parseItemListResult,
  parseMultiSelectAction,
  parseMultiSelectFormValue,
  isUrgentScopeError,
  sendDecisionCard,
  urgentAppRequest,
  type OrcaItem,
  type OrcaItemDetail,
  type OrcaItemAsk
} from '../src/items'
import { createStateFile, fakeEnv, fakeOrcaScript, memoryStorage } from './helpers'

const BOT = 'TestBot'

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function item(overrides: Partial<OrcaItem> = {}): OrcaItem {
  return {
    uid: 'uid-1',
    number: 42,
    owner: { botId: 'bot-1', name: BOT },
    title: 'Ship the release?',
    status: 'needs_you',
    chat: { id: 'chat-1', title: 'Home' },
    question: null,
    version: 3,
    lastEventId: 'e9',
    updatedAt: 1,
    ...overrides
  }
}

function askEvent(id: string, prompt = 'Ship it?'): Record<string, unknown> {
  return {
    id,
    kind: 'commented',
    data: {
      text: 'context',
      ask: {
        context: 'A release decision',
        questions: [
          {
            prompt,
            options: [{ label: 'Ship now', detail: 'today' }, { label: 'Wait' }],
            recommended: 0
          }
        ]
      }
    }
  }
}

function answerEvent(id: string, answers: string): Record<string, unknown> {
  return { id, kind: 'commented', data: { text: 'answered', requestId: 'r1', answers } }
}

function detail(overrides: Partial<OrcaItem> = {}, events: unknown[] = [askEvent('e9')]): OrcaItemDetail {
  return { item: item(overrides), ask: extractPendingAsk(events) }
}

test('the list parser keeps the documented real fields', () => {
  const items = parseItemListResult({
    botId: 'bot-1',
    botName: BOT,
    items: [
      {
        uid: 'u',
        number: 5,
        owner: { botId: 'b', name: BOT },
        title: 'T',
        status: 'needs_you',
        chat: { id: 'chat-1', kind: 'chat', title: 'Home' },
        question: 'Q?',
        version: 2,
        lastEventId: 'e2',
        updatedAt: 12
      },
      { number: 0, title: 'invalid' }
    ]
  })
  assert.equal(items.length, 1)
  assert.equal(items[0].number, 5)
  assert.equal(items[0].owner?.name, BOT)
  assert.equal(items[0].chat?.id, 'chat-1')
  assert.equal(items[0].question, 'Q?')
})

test('show parsing uses the newest unanswered ask and skips answered rounds', () => {
  const pending = parseItemDetailResult({
    item: item(),
    events: [askEvent('e1'), answerEvent('e2', 'e1'), askEvent('e3', 'Another?')]
  })
  assert.ok(pending?.ask)
  assert.equal(pending!.ask!.askEventId, 'e3')
  assert.equal(pending!.ask!.prompt, 'Another?')
  assert.deepEqual(pending!.ask!.options.map((option) => option.label), ['Ship now', 'Wait'])
  assert.equal(pending!.ask!.recommended, 0)

  // Every ask answered: nothing left to push.
  assert.equal(
    extractPendingAsk([askEvent('e1'), answerEvent('e2', 'e1')]),
    null
  )
})

test('the item parsers keep the confirmed chat.gone flag', () => {
  const goneItem = { ...item(), chat: { id: 'bot-group-member-seat', gone: true } }
  const items = parseItemListResult({ botId: 'bot-1', botName: BOT, items: [goneItem] })
  assert.equal(items[0]!.chat?.gone, true)
  const detailView = parseItemDetailResult({ item: goneItem, events: [askEvent('e9')] })
  assert.equal(detailView?.item.chat?.gone, true)
  const reachable = parseItemDetailResult({ item: item(), events: [askEvent('e9')] })
  assert.equal(reachable?.item.chat?.gone, undefined)
})

test('only explicit ou_ owner DMs are card targets', () => {
  assert.deepEqual(
    explicitDmTargets(['*', 'ou_a', 'ou_a', 'ou_b', 'oc_group', 'ou_c', 'ou_d']),
    ['ou_a', 'ou_b', 'ou_c']
  )
  assert.deepEqual(explicitDmTargets(['*']), [])
  assert.equal(isExplicitDmTarget(['ou_a'], 'ou_a'), true)
  assert.equal(isExplicitDmTarget(['*'], 'ou_a'), false)
  assert.equal(isExplicitDmTarget(['ou_a'], 'oc_a'), false)
  assert.deepEqual(configuredBots({ botName: 'A', routableBots: ['b', 'A', ' C '] }), ['A', 'b', 'C'])
})

test('pushed-item history is normalized, persisted, bounded and deletable', async () => {
  assert.deepEqual(normalizePushedItems(['1:e1', '1:e1', 'bad', 42, '2:e2']), ['1:e1', '2:e2'])
  const storage = memoryStorage({ [pushedItemsKeyForProfile('default')]: ['1:e1'] })
  const tracker = new PushedItemsTracker(storage, 'default')
  await tracker.load()
  assert.equal(tracker.has('1:e1'), true)
  await tracker.remember(['2:e2', '2:e2'])
  assert.deepEqual(tracker.entries, ['1:e1', '2:e2'])

  // A fresh tracker sees the persisted history (restart-safe dedupe).
  const reloaded = new PushedItemsTracker(storage, 'default')
  await reloaded.load()
  assert.equal(reloaded.has('2:e2'), true)

  const many = Array.from({ length: PUSHED_ITEMS_MAX + 10 }, (_, index) => `${index + 1}:e${index}`)
  await tracker.remember(many)
  assert.equal(tracker.entries.length, PUSHED_ITEMS_MAX)
  assert.equal(tracker.entries[0], many[many.length - PUSHED_ITEMS_MAX])
  assert.equal(tracker.entries.at(-1), many.at(-1))

  // Deleting the profile's key removes the history; a new tracker starts empty.
  await storage.delete!(pushedItemsKeyForProfile('default'))
  assert.equal(await storage.get(pushedItemsKeyForProfile('default')), null)

  assert.equal(pushedItemsKeyForProfile('app_x'), 'pushedItems.app_x')
  assert.equal(itemPushKey(3, 'e8'), '3:e8')
})

test('a remember waiting on its load writes nothing after retire', async () => {
  const entered = deferred()
  const release = deferred()
  let writes = 0
  const tracker = new PushedItemsTracker(
    {
      async get() {
        entered.resolve()
        await release.promise
        return null
      },
      async set() {
        writes += 1
      }
    },
    'default'
  )

  const remembering = tracker.remember(['2:e2'])
  await entered.promise
  tracker.retire()
  release.resolve()
  await remembering

  assert.equal(writes, 0)
  assert.equal(tracker.has('2:e2'), false)
})

test('retire suppresses remember without touching storage', async () => {
  let writes = 0
  const tracker = new PushedItemsTracker(
    {
      async get() {
        return null
      },
      async set() {
        writes += 1
      }
    },
    'default'
  )
  tracker.retire()
  await tracker.remember(['2:e2'])
  assert.equal(writes, 0)
  assert.equal(tracker.has('2:e2'), false)
})

test('a failed pushed-history save does not mark dedupe and can be retried', async () => {
  const base = memoryStorage()
  let failNext = true
  const tracker = new PushedItemsTracker(
    {
      get: (key) => base.get(key),
      async set(key, value) {
        if (failNext) {
          failNext = false
          throw new Error('disk full')
        }
        await base.set(key, value)
      }
    },
    'default'
  )

  await assert.rejects(tracker.remember(['2:e2']), /disk full/)
  assert.equal(tracker.has('2:e2'), false)
  assert.deepEqual(tracker.entries, [])

  await tracker.remember(['2:e2'])
  assert.equal(tracker.has('2:e2'), true)
  assert.deepEqual(await base.get(pushedItemsKeyForProfile('default')), ['2:e2'])
})

function service(
  detailFor: (n: number) => Promise<OrcaItemDetail | null>,
  options: {
    allowedBots?: string[]
    registry?: DecisionCardRegistry
    sendHandoff?: (value: { bot: string; chat: string; subject: string; body: string }) => Promise<void>
    /** Fails this many Card 2.0 updates before allowing the legacy retry. */
    failUpdateCardTimes?: number
    /** Fails every update, including the legacy retry. */
    failAllUpdateCards?: boolean
    /** Test clock for the relay cool-down. */
    now?: () => number
  } = {}
) {
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const updates: Array<{ messageId: string; card: object }> = []
  const registry = options.registry ?? new DecisionCardRegistry()
  const logs: string[] = []
  const logEntries: Array<{ message: string; level?: string }> = []
  let updateAttempts = 0
  const svc = new ItemAnswerService({
    showItem: detailFor,
    sendHandoff:
      options.sendHandoff ??
      (async (value) => {
        handoffs.push(value)
      }),
    updateCard: async (messageId, card) => {
      updateAttempts += 1
      if (
        options.failAllUpdateCards ||
        (options.failUpdateCardTimes !== undefined && updateAttempts <= options.failUpdateCardTimes)
      ) {
        throw new Error('card version mismatch')
      }
      updates.push({ messageId, card })
    },
    registry,
    profileId: 'default',
    allowedBots: () => options.allowedBots ?? [BOT],
    ...(options.now ? { now: options.now } : {}),
    log: (message, level) => {
      logs.push(message)
      logEntries.push({ message, level })
    }
  })
  return { svc, handoffs, updates, registry, logs, logEntries }
}

test('owningConfiguredBot rejects malformed owner names without throwing', () => {
  assert.equal(owningConfiguredBot(item({ owner: { botId: 'b', name: BOT } }), [BOT]), BOT)
  assert.equal(owningConfiguredBot(item({ owner: { botId: 'b', name: '   ' } }), [BOT]), null)
  assert.equal(
    owningConfiguredBot(item({ owner: { botId: 'b', name: 42 as unknown as string } }), [BOT]),
    null
  )
  assert.equal(owningConfiguredBot({ owner: null as never }, [BOT]), null)
})

test('an item owned by another bot is never answered', async () => {
  const { svc, handoffs } = service(async () =>
    detail({ owner: { botId: 'other', name: 'OtherBot' } })
  )
  const result = await svc.answerByNumber(42, 'yes')
  assert.equal(result.ok, false)
  assert.match(result.message, /不属于本应用配置的 Bot/)
  assert.equal(handoffs.length, 0)
})

test('a closed item or an empty answer is refused', async () => {
  const closed = service(async () => detail({ status: 'done' }))
  assert.equal((await closed.svc.answerByNumber(42, 'yes')).ok, false)
  assert.equal(closed.handoffs.length, 0)

  const open = service(async () => detail())
  assert.equal((await open.svc.answerByNumber(42, '   ')).ok, false)
  assert.equal(open.handoffs.length, 0)
})

test('a group answer goes to the same bot for a scoped relay, never straight to its group seat', async () => {
  const chat = { id: 'bot-group-member-seat' }
  const ctx = service(async () => detail({ chat, title: 'Private group title' }))
  const result = await ctx.svc.answerByOption({
    itemNumber: 42, optionIndex: 0, askEventId: 'e9', cardMessageId: 'om_42'
  })
  assert.equal(result.ok, true)
  assert.match(result.message, /已转交/)
  const [handoff] = ctx.handoffs
  assert.equal(handoff!.chat, 'new')
  assert.equal(handoff!.bot, 'bot-1')
  assert.match(handoff!.body, /--to bot:bot-1 --item 42 --type handoff/)
  assert.match(handoff!.body, /bot-group-member-seat/)
  assert.match(handoff!.body, /e9/)
  assert.match(handoff!.body, /Ship now/)
  assert.doesNotMatch(handoff!.body, /Private group title|Ship it\?/)
  assert.match(JSON.stringify(ctx.updates[0]!.card), /已转交/)
  assert.doesNotMatch(JSON.stringify(ctx.updates[0]!.card), /已回复|完成答复/)
  assert.equal((await ctx.svc.answerByNumber(42, '2')).ok, false)
  assert.equal(ctx.handoffs.length, 1)
})

test('a quoted group card only relays to its original owner and seat', async () => {
  const registry = new DecisionCardRegistry()
  const chat = { id: 'bot-group-member-original' }
  await registry.remember('om_group', {
    itemNumber: 42, botId: 'bot-1', botName: BOT, chatId: chat.id,
    askEventId: 'e9', title: 'T', createdAt: 1
  })
  for (const changed of [
    { chat: { id: 'bot-group-member-different' } },
    { chat, owner: { name: BOT, botId: 'bot-2' } },
    { chat: null }
  ]) {
    const ctx = service(async () => detail(changed), { registry })
    assert.equal((await ctx.svc.answerFromCard('om_group', 'reply')).ok, false)
    assert.equal(ctx.handoffs.length, 0)
    assert.equal(ctx.updates.length, 0)
  }
  const ctx = service(async () => detail({ chat }), { registry })
  assert.equal((await ctx.svc.answerFromCard('om_group', 'reply')).ok, true)
  assert.equal(ctx.handoffs.length, 1)
  assert.match(ctx.handoffs[0]!.body, /"answer":"reply"/)
  assert.match(JSON.stringify(ctx.updates[0]!.card), /已转交/)
})

test('group relays reject unsafe identifiers, and failed sends allow a retry', async () => {
  const chat = { id: 'bot-group-member-seat' }
  const invalid = service(async () => detail({ chat, owner: { name: BOT, botId: 'bad --to other' } }))
  assert.equal((await invalid.svc.answerByNumber(42, 'yes')).ok, false)
  assert.equal(invalid.handoffs.length, 0)
  let attempts = 0
  const ctx = service(async () => detail({ chat }), {
    sendHandoff: async () => { if (++attempts === 1) throw new Error('offline') }
  })
  assert.equal((await ctx.svc.answerByNumber(42, 'yes')).ok, false)
  assert.equal(ctx.updates.length, 0)
  assert.equal((await ctx.svc.answerByNumber(42, 'yes')).ok, true)
  assert.equal(attempts, 2)
})

test('group relay instructions are shell-independent and keep the answer JSON out of the command', async () => {
  const chat = { id: 'bot-group-member-seat' }
  const answer = 'Yes "quoted" $(echo hi) & %PATH%'
  const ctx = service(async () => detail({ chat }))
  assert.equal((await ctx.svc.answerByNumber(42, answer)).ok, true)
  const body = ctx.handoffs[0]!.body
  assert.doesNotMatch(body, /<[^>\n]*>/)
  assert.doesNotMatch(body, /--body-file\s+<\S+>/)
  assert.match(body, /文件工具/)
  assert.match(body, /绝对路径/)
  assert.match(body, /只使用字母、数字、点、下划线、连字符、斜杠、反斜杠、冒号和空格/)
  assert.match(body, /不要包含引号、美元符号、反引号、百分号和感叹号/)
  assert.match(body, /--body-file "BODY_FILE"/)
  assert.doesNotMatch(body, /--body-file BODY_FILE/)
  assert.match(body, /引号是命令的一部分/)
  assert.match(body, /路径含空格/)
  const lines = body.split('\n')
  const command = lines.find((line) => line.includes('orca orchestration send'))
  assert.ok(command)
  assert.match(command, /--body-file "BODY_FILE" --json/)
  assert.equal(command.includes('"answer"'), false)
  assert.equal(command.includes(answer), false)
  // A temp path with spaces stays inside the quoted placeholder as one argument.
  const spacedPath = 'C:\\Temp\\orca answer\\body file.txt'
  const resolved = command.replace('"BODY_FILE"', `"${spacedPath}"`)
  assert.match(resolved, /--body-file "C:\\Temp\\orca answer\\body file\.txt" --json/)
  assert.equal(lines.at(-1), JSON.stringify({ itemNumber: 42, askEventId: 'e9', answer }))
})

test('a group relay is tracked as relayed, cools down, then allows a retry while still needs_you', async () => {
  const chat = { id: 'bot-group-member-seat' }
  let now = 1_000_000
  let events: unknown[] = [askEvent('e9')]
  const ctx = service(async () => detail({ chat }, events), { now: () => now })

  const first = await ctx.svc.answerByOption({
    itemNumber: 42,
    optionIndex: 0,
    askEventId: 'e9',
    cardMessageId: 'om_42'
  })
  assert.equal(first.ok, true)
  assert.equal(ctx.handoffs.length, 1)
  assert.equal(ctx.svc.hasRelayed(42, 'e9'), true)
  assert.equal(ctx.svc.relayedAt(42, 'e9'), 1_000_000)
  assert.equal(
    ctx.svc.hasAnswerAttempt(42, 'e9'),
    false,
    'a relay is not an answer and must not suppress reminders'
  )

  // Within the cool-down a repeated /answer is refused with a clear hint.
  now += 15_000
  const cooling = await ctx.svc.answerByNumber(42, '2')
  assert.equal(cooling.ok, false)
  assert.match(cooling.message, /刚已转交/)
  assert.match(cooling.message, /45 秒后再试/)
  assert.match(cooling.message, /可再次转交/)
  assert.equal(ctx.handoffs.length, 1)

  // After the cool-down the same needs_you round may be relayed again.
  now += 45_000
  const retried = await ctx.svc.answerByNumber(42, '2')
  assert.equal(retried.ok, true)
  assert.equal(ctx.handoffs.length, 2)
  assert.equal(ctx.svc.relayedAt(42, 'e9'), 1_060_000)
  assert.match(ctx.handoffs[1]!.body, /"answer":"Wait"/)

  // A new question round is never blocked by the previous round's cool-down.
  now += 5_000
  events = [askEvent('e10', 'Another?')]
  const nextRound = await ctx.svc.answerByNumber(42, '1')
  assert.equal(nextRound.ok, true)
  assert.equal(ctx.handoffs.length, 3)
  assert.match(ctx.handoffs[2]!.body, /"askEventId":"e10"/)
})

test('a failed group relay send does not start the cool-down', async () => {
  const chat = { id: 'bot-group-member-seat' }
  let attempts = 0
  const ctx = service(async () => detail({ chat }), {
    sendHandoff: async () => {
      if (++attempts === 1) throw new Error('offline')
    }
  })
  assert.equal((await ctx.svc.answerByNumber(42, 'yes')).ok, false)
  assert.equal(ctx.svc.hasRelayed(42, 'e9'), false)
  assert.equal((await ctx.svc.answerByNumber(42, 'yes')).ok, true)
  assert.equal(attempts, 2)
})

test('a group relay receipt keeps its tracked record and open button, and updates on retry', async () => {
  const registry = new DecisionCardRegistry()
  const chat = { id: 'bot-group-member-seat' }
  await registry.remember('om_group', {
    itemNumber: 42,
    botId: 'bot-1',
    botName: BOT,
    chatId: chat.id,
    askEventId: 'e9',
    title: 'T',
    createdAt: 1
  })
  let now = 2_000_000
  const ctx = service(async () => detail({ chat }), { registry, now: () => now })
  const result = await ctx.svc.answerByOption({
    itemNumber: 42,
    optionIndex: 0,
    askEventId: 'e9',
    cardMessageId: 'om_group'
  })
  assert.equal(result.ok, true)
  const receiptText = JSON.stringify(result.answeredCard)
  assert.match(receiptText, /已转交/)
  assert.match(receiptText, /orca_item_open/)
  assert.match(receiptText, /首页会话（Home Chat）/)
  assert.doesNotMatch(receiptText, /等待群组处理/)

  // The receipt record survives with the original ownership metadata and a
  // renderer that rotates only the open nonce.
  const kept = registry.get('om_group')
  assert.ok(kept)
  assert.equal(kept!.receipt, 'relayed')
  assert.equal(kept!.botId, 'bot-1')
  assert.equal(kept!.chatId, chat.id)
  assert.equal(kept!.askEventId, 'e9')
  const openNonce = (card: object): string => {
    const match = JSON.stringify(card).match(/"kind":"orca_item_open","nonce":"([^"]+)"/)
    assert.ok(match)
    return match![1]!
  }
  const firstRender = kept!.render!()
  const secondRender = kept!.render!()
  assert.notEqual(openNonce(firstRender), openNonce(secondRender))
  assert.match(JSON.stringify(firstRender), /已转交/)
  assert.doesNotMatch(JSON.stringify(firstRender), /fb_opt_|fb_ask_submit/)

  // Quoting the receipt after the cool-down relays again and updates it.
  now += 61_000
  const retried = await ctx.svc.answerFromCard('om_group', '2')
  assert.equal(retried.ok, true)
  assert.equal(ctx.handoffs.length, 2)
  assert.match(JSON.stringify(ctx.updates.at(-1)!.card), /已转交/)
  assert.equal(registry.get('om_group')?.receipt, 'relayed')
})

test('a confirmed-gone group chat relays with Home Chat wording everywhere', async () => {
  const chat = { id: 'bot-group-member-seat', gone: true }
  const ctx = service(async () => detail({ chat }))
  const result = await ctx.svc.answerByOption({
    itemNumber: 42,
    optionIndex: 0,
    askEventId: 'e9',
    cardMessageId: 'om_42'
  })
  assert.equal(result.ok, true)
  assert.match(result.message, /首页会话（Home Chat）/)
  assert.doesNotMatch(result.message, /等待群组处理/)
  assert.match(ctx.handoffs[0]!.body, /已不可达/)
  assert.match(ctx.handoffs[0]!.body, /"chatGone":true/)
  const receipt = JSON.stringify(ctx.updates[0]!.card)
  assert.match(receipt, /原群组会话已不可达/)
  assert.match(receipt, /首页会话（Home Chat）/)
  assert.doesNotMatch(receipt, /等待群组处理/)
})

test('a pre-upgrade group card falls back to a blue Card 1.0 receipt', async () => {
  const registry = new DecisionCardRegistry()
  const chat = { id: 'bot-group-member-seat' }
  await registry.remember('om_old_group', {
    itemNumber: 42,
    botId: 'bot-1',
    botName: BOT,
    chatId: chat.id,
    askEventId: 'e9',
    title: 'T',
    createdAt: 1
  })
  const ctx = service(async () => detail({ chat }), { registry, failUpdateCardTimes: 1 })
  const result = await ctx.svc.answerByOption({
    itemNumber: 42,
    optionIndex: 0,
    askEventId: 'e9',
    cardMessageId: 'om_old_group'
  })
  assert.equal(result.ok, true)
  assert.equal(ctx.updates.length, 1)
  const legacy = ctx.updates[0]!.card as {
    config?: { wide_screen_mode?: boolean }
    header: { template: string; title: { content: string } }
  }
  assert.equal(legacy.config?.wide_screen_mode, true)
  assert.equal(legacy.header.template, 'blue')
  assert.match(legacy.header.title.content, /已转交/)
  assert.match(JSON.stringify(legacy), /首页会话（Home Chat）/)
  // The Card 1.0 receipt has no open action, so no tracked record is kept.
  assert.equal(registry.get('om_old_group'), null)
})

test('an old tracked group card without botId skips the Bot change check', async () => {
  const chat = { id: 'bot-group-member-original' }
  const oldRegistry = new DecisionCardRegistry()
  await oldRegistry.remember('om_old_group', {
    itemNumber: 42,
    botName: BOT,
    chatId: chat.id,
    askEventId: 'e9',
    title: 'T',
    createdAt: 1
  })
  const ctx = service(
    async () => detail({ chat, owner: { name: BOT, botId: 'bot-2' } }),
    { registry: oldRegistry }
  )
  const allowed = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 0,
    cardMessageId: 'om_old_group'
  })
  assert.equal(allowed.ok, true)
  assert.equal(ctx.handoffs.length, 1)

  // A card that recorded botId still rejects the same ownership change.
  const newRegistry = new DecisionCardRegistry()
  await newRegistry.remember('om_new_group', {
    itemNumber: 42,
    botId: 'bot-1',
    botName: BOT,
    chatId: chat.id,
    askEventId: 'e9',
    title: 'T',
    createdAt: 1
  })
  const changed = service(
    async () => detail({ chat, owner: { name: BOT, botId: 'bot-2' } }),
    { registry: newRegistry }
  )
  const refused = await changed.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 0,
    cardMessageId: 'om_new_group'
  })
  assert.equal(refused.ok, false)
  assert.match(refused.message, /事项归属或问题已变更/)
  assert.equal(changed.handoffs.length, 0)
})

test('a numeric answer maps to the option label, other text is sent verbatim', async () => {
  const ctx = service(async () => detail())
  const mapped = await ctx.svc.answerByNumber(42, '1')
  assert.equal(mapped.ok, true)
  assert.equal(ctx.handoffs.length, 1)
  assert.equal(ctx.handoffs[0].bot, BOT)
  assert.equal(ctx.handoffs[0].chat, 'chat-1')
  assert.equal(ctx.handoffs[0].subject, 'Owner answered item #42')
  assert.match(ctx.handoffs[0].body, /答复：Ship now/)

  // A fresh app instance: one round is answered once per service, so the
  // verbatim case needs its own gate.
  const other = service(async () => detail())
  const verbatim = await other.svc.answerByNumber(42, '换个时间')
  assert.equal(verbatim.ok, true)
  assert.match(other.handoffs[0].body, /答复：换个时间/)
})

test('a card button re-resolves the option, rejects out-of-range and updates in place', async () => {
  const registry = new DecisionCardRegistry()
  registry.remember('om_card', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-1',
    askEventId: 'e9',
    options: [],
    title: 'Ship the release?',
    createdAt: 1
  })
  const ctx = service(async () => detail(), { registry })

  const bad = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 9,
    cardMessageId: 'om_card'
  })
  assert.equal(bad.ok, false)
  assert.equal(ctx.handoffs.length, 0)

  const stale = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'old-ask',
    optionIndex: 0,
    cardMessageId: 'om_card'
  })
  assert.equal(stale.ok, false)
  assert.match(stale.message, /已更新/)

  const ok = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 1,
    cardMessageId: 'om_card'
  })
  assert.equal(ok.ok, true)
  assert.match(ctx.handoffs[0].body, /答复：Wait/)
  assert.equal(ctx.updates.length, 1)
  assert.equal(ctx.updates[0].messageId, 'om_card')
  assert.equal((ctx.updates[0].card as { header: { template: string } }).header.template, 'green')
  // Answering forgets the card, so a double click cannot answer twice.
  assert.equal(registry.get('om_card'), null)
})

test('a pre-upgrade card that rejects Card 2.0 still turns green with the legacy shape', async () => {
  const registry = new DecisionCardRegistry()
  registry.remember('om_old', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-1',
    askEventId: 'e9',
    options: [],
    title: 'Old card',
    createdAt: 1
  })
  const ctx = service(async () => detail(), { registry, failUpdateCardTimes: 1 })
  const result = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 0,
    cardMessageId: 'om_old'
  })
  assert.equal(result.ok, true)
  assert.equal(ctx.updates.length, 1)
  const retried = ctx.updates[0]!.card as {
    config: { wide_screen_mode?: boolean }
    header: { template: string }
    elements: Array<{ tag: string }>
  }
  assert.equal(retried.config.wide_screen_mode, true)
  assert.equal(retried.header.template, 'green')
  assert.equal(retried.elements.some((element) => element.tag === 'note'), true)
  assert.match(ctx.logs.join('\n'), /Card 2\.0/)
  assert.equal(ctx.logEntries[0]!.level, 'warn')
  // The answer itself succeeded, so the card is still forgotten.
  assert.equal(registry.get('om_old'), null)
})

test('a card update that fails both shapes never blocks the answer', async () => {
  const registry = new DecisionCardRegistry()
  registry.remember('om_bad', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-1',
    askEventId: 'e9',
    options: [],
    title: 'Bad card',
    createdAt: 1
  })
  const ctx = service(async () => detail(), { registry, failAllUpdateCards: true })
  const result = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 0,
    cardMessageId: 'om_bad'
  })
  assert.equal(result.ok, true)
  assert.equal(ctx.handoffs.length, 1)
  assert.equal(ctx.updates.length, 0)
  assert.match(ctx.logs.join('\n'), /更新决策卡失败/)
  assert.deepEqual(
    ctx.logEntries.map((entry) => entry.level),
    ['warn', 'error']
  )
  assert.equal(registry.get('om_bad'), null)
})

test('a quoted card reply answers the tracked question', async () => {
  const registry = new DecisionCardRegistry()
  registry.remember('om_card', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-1',
    askEventId: 'e9',
    options: [],
    title: 'T',
    createdAt: 1
  })
  const ctx = service(async () => detail(), { registry })
  const result = await ctx.svc.answerFromCard('om_card', '2')
  assert.equal(result.ok, true)
  assert.match(ctx.handoffs[0].body, /答复：Wait/)
  assert.equal(ctx.updates.length, 1)

  const again = await ctx.svc.answerFromCard('om_card', '2')
  assert.equal(again.ok, false)
})

test('listItems and showItem drive the real CLI shape through the fake binary', async () => {
  const state = createStateFile({
    bots: [{ id: 'bot-1', name: BOT, agent: 'claude', paused: false }],
    items: [
      { number: 42, owner: { name: BOT }, title: 'T', status: 'needs-you', chat: { id: 'chat-1' }, uid: 'u', version: 1, lastEventId: 'e1', updatedAt: 1 }
    ],
    itemDetails: {
      42: { item: item(), events: [askEvent('e9')] }
    }
  })
  try {
    const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(state.path) })
    const items = await cli.listItems(BOT, { status: 'needs-you', limit: 5 })
    assert.equal(items.length, 1)
    assert.equal(items[0].number, 42)
    assert.equal(items[0].status, 'needs-you')
    const detailView = await cli.showItem(42)
    assert.equal(detailView?.ask?.askEventId, 'e9')
    assert.equal(detailView?.ask?.recommended, 0)
    await assert.rejects(() => cli.showItem(0))
  } finally {
    state.cleanup()
  }
})

test('configuredBots never leaks names the app did not configure', () => {
  const bots = configuredBots({ ...DEFAULT_CONFIG, botName: 'Primary', routableBots: ['Other'] })
  assert.deepEqual(bots, ['Primary', 'Other'])
})

test('card clicks accept a configured bot in any case', () => {
  assert.equal(matchesConfiguredBot(['nova'], 'Nova'), true)
  assert.equal(matchesConfiguredBot(['Nova'], 'nova'), true)
  assert.equal(matchesConfiguredBot([' nova '], 'NOVA'), true)
  assert.equal(matchesConfiguredBot(['Nova'], 'Other'), false)
  assert.equal(matchesConfiguredBot(['Nova'], ''), false)
  assert.equal(matchesConfiguredBot([], 'Nova'), false)

  const config = {
    profileId: 'default',
    dmAllowlist: ['ou_owner'],
    itemCardsEnabled: true,
    allowedBots: ['nova']
  }
  const value = {
    kind: 'orca_item_answer',
    optionIndex: 1,
    itemNumber: 42,
    askEventId: 'e9',
    profileId: 'default',
    botName: 'Nova'
  }
  assert.deepEqual(parseCardAnswerAction(value, 'ou_owner', config), {
    kind: 'accept',
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 1
  })
  // Every other gate is still enforced.
  assert.equal(parseCardAnswerAction({ ...value, botName: 'Other' }, 'ou_owner', config).kind, 'reject')
  assert.equal(parseCardAnswerAction(value, 'ou_stranger', config).kind, 'reject')
  assert.equal(parseCardAnswerAction(value, 'ou_owner', { ...config, itemCardsEnabled: false }).kind, 'reject')
  assert.equal(parseCardAnswerAction({ ...value, profileId: 'other' }, 'ou_owner', config).kind, 'reject')
  assert.equal(parseCardAnswerAction({ ...value, optionIndex: 'x' }, 'ou_owner', config).kind, 'reject')
  assert.equal(parseCardAnswerAction({ kind: 'other_card' }, 'ou_owner', config).kind, 'ignore')
})

test('button, /answer and a second DM card share one handoff per question round', async () => {
  const registry = new DecisionCardRegistry()
  registry.remember('om_a', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-1',
    askEventId: 'e9',
    options: [],
    title: 'From DM A',
    createdAt: 1
  })
  registry.remember('om_b', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-2',
    askEventId: 'e9',
    options: [],
    title: 'From DM B',
    createdAt: 2
  })
  const ctx = service(async () => detail(), { registry })

  const first = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 0,
    cardMessageId: 'om_a'
  })
  assert.equal(first.ok, true)
  assert.ok(first.answeredCard)
  assert.equal(
    (first.answeredCard as { header: { template: string } }).header.template,
    'green'
  )
  assert.equal(ctx.handoffs.length, 1)
  // Both owner DMs' cards turn green, not only the one that was clicked.
  assert.deepEqual(
    ctx.updates.map((update) => update.messageId).sort(),
    ['om_a', 'om_b']
  )
  for (const update of ctx.updates) {
    assert.equal((update.card as { header: { template: string } }).header.template, 'green')
  }
  assert.equal(registry.size, 0)

  // The bot needs seconds to close the item; /answer in that window must not
  // send a second handoff.
  const second = await ctx.svc.answerByNumber(42, '2')
  assert.equal(second.ok, false)
  assert.match(second.message, /已答复/)
  assert.equal(ctx.handoffs.length, 1)
  assert.equal(ctx.updates.length, 2)
})

test('the deferred clicked-card path returns the raw green card without updating the clicked message', async () => {
  const registry = new DecisionCardRegistry()
  registry.remember('om_a', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-1',
    askEventId: 'e9',
    options: [],
    title: 'From DM A',
    createdAt: 1
  })
  registry.remember('om_b', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-2',
    askEventId: 'e9',
    options: [],
    title: 'From DM B',
    createdAt: 2
  })
  const ctx = service(async () => detail(), { registry })

  let stillInBudget = true
  let deferChecks = 0
  const result = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 1,
    cardMessageId: 'om_a',
    deferClickedCardUpdate: () => {
      deferChecks += 1
      return stillInBudget
    }
  })
  assert.equal(result.ok, true)
  assert.equal(deferChecks, 1)
  assert.ok(result.answeredCard)
  assert.equal(
    (result.answeredCard as { header: { template: string } }).header.template,
    'green'
  )
  assert.equal(ctx.handoffs.length, 1)
  // Let the background update/forget work settle.
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(
    ctx.updates.some((update) => update.messageId === 'om_a'),
    false,
    'clicked card must not be updated through updateCard on the deferred path'
  )
  assert.deepEqual(
    ctx.updates.map((update) => update.messageId),
    ['om_b'],
    'other same-round cards still turn green asynchronously'
  )
  assert.equal(registry.size, 0)

  // Once the 2.2s budget has elapsed the callback reports false and the
  // clicked card is updated in the background like every other card.
  const lateRegistry = new DecisionCardRegistry()
  lateRegistry.remember('om_c', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-3',
    askEventId: 'e9',
    options: [],
    title: 'From DM C',
    createdAt: 3
  })
  const lateCtx = service(async () => detail(), { registry: lateRegistry })
  stillInBudget = false
  const late = await lateCtx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 0,
    cardMessageId: 'om_c',
    deferClickedCardUpdate: () => stillInBudget
  })
  assert.equal(late.ok, true)
  assert.ok(late.answeredCard)
  assert.ok(lateCtx.updates.some((update) => update.messageId === 'om_c'))
  assert.equal(lateRegistry.size, 0)
})

test('an untracked legacy card skips the deferred fast path and uses the Card 1.0 fallback', async () => {
  // A card clicked after the worker restarted has no registry record proving
  // it is Card 2.0, so it must not take the raw fast path and skip updateCard.
  const ctx = service(async () => detail(), { failUpdateCardTimes: 1 })
  let deferChecks = 0
  const result = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 0,
    cardMessageId: 'om_untracked_old',
    deferClickedCardUpdate: () => {
      deferChecks += 1
      return true
    }
  })
  assert.equal(result.ok, true)
  assert.equal(deferChecks, 0, 'untracked clicked card must not enter the deferred fast path')
  assert.equal(ctx.updates.length, 1)
  assert.equal(ctx.updates[0]!.messageId, 'om_untracked_old')
  const legacy = ctx.updates[0]!.card as {
    config?: { wide_screen_mode?: boolean }
    header: { template: string }
    elements: Array<{ tag: string }>
  }
  assert.equal(legacy.config?.wide_screen_mode, true)
  assert.equal(legacy.header.template, 'green')
  assert.equal(legacy.elements.some((element) => element.tag === 'note'), true)
  assert.match(ctx.logs.join('\n'), /Card 2\.0/)
  assert.equal(ctx.logEntries.find((entry) => entry.level === 'warn') !== undefined, true)
})

test('answeredCard reports the legacy shape when the Card 2.0 update falls back', async () => {
  const ctx = service(async () => detail(), { failUpdateCardTimes: 1 })
  const result = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 1,
    cardMessageId: 'om_legacy'
  })
  assert.equal(result.ok, true)
  assert.ok(result.answeredCard)
  const legacy = result.answeredCard as {
    config?: { wide_screen_mode?: boolean }
    header: { template: string }
    elements: unknown[]
  }
  assert.equal(legacy.config?.wide_screen_mode, true)
  assert.equal(legacy.header.template, 'green')
  assert.equal(ctx.updates.length, 1)
  assert.equal(ctx.updates[0]!.messageId, 'om_legacy')

  // If both updates fail no answered card is claimed, while the answer succeeds.
  const failed = service(async () => detail(), { failAllUpdateCards: true })
  const noCard = await failed.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 0,
    cardMessageId: 'om_failed'
  })
  assert.equal(noCard.ok, true)
  assert.equal(noCard.answeredCard, undefined)
})

test('a concurrent answer from another channel never sends a second handoff', async () => {
  const registry = new DecisionCardRegistry()
  registry.remember('om_a', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-1',
    askEventId: 'e9',
    options: [],
    title: 'T',
    createdAt: 1
  })
  registry.remember('om_b', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-2',
    askEventId: 'e9',
    options: [],
    title: 'T',
    createdAt: 2
  })
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const ctx = service(async () => detail(), {
    registry,
    sendHandoff: async (value) => {
      handoffs.push(value)
      await gate
    }
  })

  const click = ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 0,
    cardMessageId: 'om_a'
  })
  const text = ctx.svc.answerByNumber(42, '2')
  const busy = await text
  assert.equal(busy.ok, false)
  assert.match(busy.message, /正在答复/)
  release()
  const clicked = await click
  assert.equal(clicked.ok, true)
  assert.equal(handoffs.length, 1)
  assert.equal(ctx.updates.length, 2)
})

test('a card still answers after a restart with no in-memory card record', async () => {
  const ctx = service(async () => detail())
  const result = await ctx.svc.answerByOption({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndex: 0,
    // The worker restarted: this message id is unknown to the registry.
    cardMessageId: 'om_after_restart'
  })
  assert.equal(result.ok, true)
  assert.equal(ctx.handoffs.length, 1)
  assert.equal(ctx.updates.length, 1)
  assert.equal(ctx.updates[0].messageId, 'om_after_restart')
  assert.equal((ctx.updates[0].card as { header: { template: string } }).header.template, 'green')
  // The handoff says which round was answered and what the bot should do.
  assert.match(ctx.handoffs[0].body, /askEventId：e9/)
  assert.match(ctx.handoffs[0].body, /请记录到事项 #42 并继续推进/)
})

test('the answer confirmation redacts credential-shaped text', async () => {
  const ctx = service(async () => detail())
  const result = await ctx.svc.answerByNumber(42, 'rotate sk-abcdef123456 now')
  assert.equal(result.ok, true)
  assert.equal(result.message.includes('sk-abcdef123456'), false)
  assert.match(result.message, /\[已隐藏\]/)
})

test('the answered-round memory is bounded to the newest rounds', async () => {
  const ctx = service(async (itemNumber) => detail({ number: itemNumber }))
  for (let round = 1; round <= MAX_ANSWERED_ROUNDS + 1; round += 1) {
    const result = await ctx.svc.answerByNumber(round, '1')
    assert.equal(result.ok, true)
  }
  // The oldest round has been evicted, so it is answerable again.
  const reanswered = await ctx.svc.answerByNumber(1, '1')
  assert.equal(reanswered.ok, true)
  // A recent round is still remembered as answered.
  const recent = await ctx.svc.answerByNumber(MAX_ANSWERED_ROUNDS + 1, '1')
  assert.equal(recent.ok, false)
  assert.match(recent.message, /已答复/)
})

test('a delivered card is remembered even when the SDK omits messageId', async () => {
  const remembered: string[] = []
  const logs: string[] = []

  const delivered = await sendDecisionCard(
    ['ou_a', 'ou_b'],
    async () => ({}),
    (messageId) => remembered.push(messageId),
    (message) => logs.push(message)
  )
  assert.equal(delivered, true)
  assert.equal(remembered.length, 0)
  assert.equal(logs.length, 0)

  const partial = await sendDecisionCard(
    ['ou_a', 'ou_b'],
    async (target) => {
      if (target === 'ou_b') throw new Error('send failed')
      return { messageId: 'om_1' }
    },
    (messageId) => remembered.push(messageId),
    (message) => logs.push(message)
  )
  assert.equal(partial, true)
  assert.deepEqual(remembered, ['om_1'])
  assert.equal(logs.length, 1)
  assert.match(logs[0], /send failed/)

  const failed = await sendDecisionCard(
    ['ou_a'],
    async () => {
      throw new Error('down')
    },
    (messageId) => remembered.push(messageId),
    (message) => logs.push(message)
  )
  assert.equal(failed, false)
  assert.deepEqual(remembered, ['om_1'])
})

test('a multi-question ask reports its count and a multi-select flag', () => {
  const ask = extractPendingAsk([
    {
      id: 'e-multi',
      data: {
        ask: {
          context: 'ctx',
          questions: [
            { prompt: 'Pick many', multi: true, options: [{ label: 'A' }, { label: 'B' }] },
            { prompt: 'Second', options: [{ label: 'C' }] }
          ]
        }
      }
    }
  ])
  assert.equal(ask?.questionCount, 2)
  assert.equal(ask?.multiSelect, true)
  // A single ordinary question carries neither extra flag.
  const single = extractPendingAsk([askEvent('e1')])
  assert.equal(single?.questionCount, undefined)
  assert.equal(single?.multiSelect, undefined)
})

test('itemSnapshotKey is null without a version or event and stable otherwise', () => {
  assert.equal(itemSnapshotKey({ version: 0, lastEventId: '' }), null)
  assert.equal(itemSnapshotKey({ version: 0, lastEventId: '  ' }), null)
  assert.equal(itemSnapshotKey({ version: 3, lastEventId: 'e9' }), '3:e9')
  assert.equal(itemSnapshotKey({ version: 0, lastEventId: 'e9' }), '0:e9')
  assert.equal(itemSnapshotKey({ version: 3, lastEventId: '' }), '3:')
})


test('item answer failures are logged at error level', async () => {
  const readFailed = service(async () => {
    throw new Error('cli read failed')
  })
  const readResult = await readFailed.svc.answerByNumber(42, 'yes')
  assert.equal(readResult.ok, false)
  assert.equal(readFailed.logEntries.length, 1)
  assert.match(readFailed.logEntries[0]!.message, /读取事项 #42 失败/)
  assert.equal(readFailed.logEntries[0]!.level, 'error')

  const sendFailed = service(async () => detail(), {
    sendHandoff: async () => {
      throw new Error('handoff down')
    }
  })
  const sendResult = await sendFailed.svc.answerByNumber(42, 'yes')
  assert.equal(sendResult.ok, false)
  assert.equal(sendFailed.logEntries.length, 1)
  assert.match(sendFailed.logEntries[0]!.message, /发送答复失败/)
  assert.equal(sendFailed.logEntries[0]!.level, 'error')
})

test('sendDecisionCard logs send failures at error level', async () => {
  const logEntries: Array<{ message: string; level?: string }> = []
  const delivered = await sendDecisionCard(
    ['ou_a'],
    async () => {
      throw new Error('card send down')
    },
    () => {},
    (message, level) => logEntries.push({ message, level })
  )
  assert.equal(delivered, false)
  assert.equal(logEntries.length, 1)
  assert.match(logEntries[0]!.message, /card send down/)
  assert.equal(logEntries[0]!.level, 'error')
})


test('sendDecisionCard awaits remember and logs a persistence failure without losing the card', async () => {
  const logs: Array<{ message: string; level?: string }> = []
  let seen = ''
  const delivered = await sendDecisionCard(
    ['ou_a'],
    async () => ({ messageId: 'om_async' }),
    async (messageId) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      seen = messageId
      throw new Error('storage down')
    },
    (message, level) => logs.push({ message, level })
  )
  assert.equal(delivered, true)
  assert.equal(seen, 'om_async')
  assert.equal(logs.length, 1)
  assert.match(logs[0]!.message, /storage down/)
  assert.equal(logs[0]!.level, 'error')
})


function multiDetail(overrides: Partial<OrcaItem> = {}): OrcaItemDetail {
  const ask: OrcaItemAsk = {
    askEventId: 'e9',
    context: 'Pick any',
    prompt: 'Which ones?',
    options: [{ label: 'Alpha' }, { label: 'Beta' }, { label: 'Gamma' }],
    recommended: 1,
    multiSelect: true
  }
  return { item: item(overrides), ask }
}

function multiConfig(overrides: Partial<{
  profileId: string
  dmAllowlist: string[]
  itemCardsEnabled: boolean
  allowedBots: string[]
}> = {}) {
  return {
    profileId: 'default',
    dmAllowlist: ['ou_owner'],
    itemCardsEnabled: true,
    allowedBots: [BOT],
    ...overrides
  }
}

test('multi-select form values read only checked fb_opt_0..5 entries in order', () => {
  assert.deepEqual(parseMultiSelectFormValue(undefined), [])
  assert.deepEqual(parseMultiSelectFormValue(null), [])
  assert.deepEqual(parseMultiSelectFormValue([]), null)
  assert.deepEqual(parseMultiSelectFormValue('fb_opt_0'), null)
  assert.deepEqual(
    parseMultiSelectFormValue({
      fb_opt_2: true,
      fb_opt_0: 'on',
      fb_opt_1: { checked: false },
      fb_opt_3: { checked: true },
      fb_opt_4: 1,
      fb_opt_5: false,
      fb_opt_6: true,
      other: true
    }),
    [0, 2, 3, 4]
  )
  assert.deepEqual(
    parseMultiSelectFormValue({ fb_opt_0: 'checked', fb_opt_1: 'yes', fb_opt_2: 'false' }),
    [0, 1]
  )
})

test('multi-select card submit validates whitelist, config, registry, profile and bot', () => {
  const registry = new DecisionCardRegistry()
  registry.remember('om_form', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-1',
    askEventId: 'e9',
    options: [],
    title: 'T',
    createdAt: 1,
    profileId: 'default'
  })
  const base = {
    actionName: 'fb_ask_submit',
    formValue: { fb_opt_0: true, fb_opt_2: true },
    messageId: 'om_form',
    operatorOpenId: 'ou_owner',
    config: multiConfig(),
    registry
  }
  assert.equal(parseMultiSelectAction({ ...base, actionName: 'other_btn' }).kind, 'ignore')

  const outsider = parseMultiSelectAction({ ...base, operatorOpenId: 'ou_stranger' })
  assert.equal(outsider.kind, 'reject')
  if (outsider.kind === 'reject') {
    assert.equal(outsider.toast, 'error')
    assert.equal(outsider.message, '无权答复此卡片。')
    assert.ok(outsider.log)
  }

  const disabled = parseMultiSelectAction({
    ...base,
    config: multiConfig({ itemCardsEnabled: false })
  })
  assert.equal(disabled.kind, 'reject')
  if (disabled.kind === 'reject') assert.equal(disabled.toast, 'info')

  const missing = parseMultiSelectAction({ ...base, messageId: 'om_unknown' })
  assert.equal(missing.kind, 'reject')
  if (missing.kind === 'reject') {
    assert.equal(missing.toast, 'info')
    assert.match(missing.message, /已处理或已过期/)
    assert.ok(missing.log)
  }

  const wrongProfile = parseMultiSelectAction({
    ...base,
    config: multiConfig({ profileId: 'other' })
  })
  assert.equal(wrongProfile.kind, 'reject')
  if (wrongProfile.kind === 'reject') assert.equal(wrongProfile.message, '应用不匹配，已拒绝。')

  const wrongBot = parseMultiSelectAction({
    ...base,
    config: multiConfig({ allowedBots: ['OtherBot'] })
  })
  assert.equal(wrongBot.kind, 'reject')
  if (wrongBot.kind === 'reject') assert.equal(wrongBot.message, 'Bot 未在本应用配置中。')

  const invalid = parseMultiSelectAction({ ...base, formValue: [] })
  assert.equal(invalid.kind, 'reject')
  if (invalid.kind === 'reject') assert.equal(invalid.message, '卡片参数无效。')

  const empty = parseMultiSelectAction({ ...base, formValue: {} })
  assert.equal(empty.kind, 'reject')
  if (empty.kind === 'reject') {
    assert.equal(empty.toast, 'info')
    assert.equal(empty.message, '请至少选择一个选项')
  }

  const accepted = parseMultiSelectAction(base)
  assert.deepEqual(accepted, {
    kind: 'accept',
    itemNumber: 42,
    askEventId: 'e9',
    optionIndices: [0, 2],
    cardMessageId: 'om_form'
  })
})

test('multi-select answers re-read labels from Orca, join with a顿号 and keep idempotence', async () => {
  const registry = new DecisionCardRegistry()
  registry.remember('om_form', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-1',
    askEventId: 'e9',
    options: [],
    title: 'Ship it?',
    createdAt: 1,
    profileId: 'default'
  })
  const ctx = service(async () => multiDetail(), { registry })
  const result = await ctx.svc.answerByOptions({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndices: [2, 0, 2],
    cardMessageId: 'om_form',
    deferClickedCardUpdate: () => true
  })
  assert.equal(result.ok, true)
  assert.equal(ctx.handoffs.length, 1)
  assert.match(ctx.handoffs[0]!.body, /答复：Alpha、Gamma/)
  assert.equal((result.answeredCard as { header: { template: string } }).header.template, 'green')
  assert.match(result.message, /Alpha、Gamma/)

  const again = await ctx.svc.answerByOptions({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndices: [0],
    cardMessageId: 'om_form'
  })
  assert.equal(again.ok, false)
  assert.match(again.message, /已答复/)
  assert.equal(ctx.handoffs.length, 1)
})

test('multi-select answers reject empty, invalid, single-select and unsupported rounds', async () => {
  const ctx = service(async () => multiDetail())
  const empty = await ctx.svc.answerByOptions({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndices: [],
    cardMessageId: 'om_form'
  })
  assert.equal(empty.ok, false)
  assert.equal(empty.message, '请至少选择一个选项')

  const invalid = await ctx.svc.answerByOptions({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndices: [0, 9],
    cardMessageId: 'om_form'
  })
  assert.equal(invalid.ok, false)
  assert.match(invalid.message, /选项无效/)
  assert.equal(ctx.handoffs.length, 0)

  const single = service(async () => detail())
  const refused = await single.svc.answerByOptions({
    itemNumber: 42,
    askEventId: 'e9',
    optionIndices: [0],
    cardMessageId: 'om_form'
  })
  assert.equal(refused.ok, false)
  assert.match(refused.message, /不支持多选/)
  assert.equal(single.handoffs.length, 0)
})

test('urgent_app request is open_id in-app only and scope errors are classified', () => {
  assert.deepEqual(urgentAppRequest('om_card_1', 'ou_owner'), {
    path: { message_id: 'om_card_1' },
    params: { user_id_type: 'open_id' },
    data: { user_id_list: ['ou_owner'] }
  })

  assert.equal(isUrgentScopeError({ code: 99991672 }), true)
  assert.equal(isUrgentScopeError({ code: 99991679, message: 'no permission' }), true)
  assert.equal(isUrgentScopeError({ message: 'missing scope im:message.urgent' }), true)
  assert.equal(isUrgentScopeError({ response: { data: { code: '99991672' } } }), true)
  assert.equal(isUrgentScopeError({ message: '权限不足' }), true)
  assert.equal(isUrgentScopeError({ code: 99991663 }), true)
  assert.equal(isUrgentScopeError(new Error('network reset')), false)
  assert.equal(isUrgentScopeError(null), false)
  assert.equal(isUrgentScopeError({ code: 40003, message: 'invalid user' }), false)
})

test('multi-select action without a persisted profileId still checks the registry profile', () => {
  const registry = new DecisionCardRegistry()
  registry.remember('om_legacy_form', {
    itemNumber: 42,
    botName: BOT,
    chatId: 'chat-1',
    askEventId: 'e9',
    options: [],
    title: 'Legacy',
    createdAt: 1
  })
  const base = {
    actionName: 'fb_ask_submit',
    formValue: { fb_opt_0: true },
    messageId: 'om_legacy_form',
    operatorOpenId: 'ou_owner',
    config: multiConfig(),
    registry
  }
  const accepted = parseMultiSelectAction(base)
  assert.equal(accepted.kind, 'accept')
  // The registry owns `default`, so a callback for another profile must fail
  // even when the persisted record omitted its own profileId.
  const wrong = parseMultiSelectAction({
    ...base,
    config: multiConfig({ profileId: 'other' })
  })
  assert.equal(wrong.kind, 'reject')
  if (wrong.kind === 'reject') assert.equal(wrong.message, '应用不匹配，已拒绝。')
})
