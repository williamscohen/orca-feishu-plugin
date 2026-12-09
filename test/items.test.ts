import test from 'node:test'
import assert from 'node:assert/strict'
import { OrcaCli } from '../src/cli'
import { DEFAULT_CONFIG, pushedItemsKeyForProfile } from '../src/config'
import { DecisionCardRegistry } from '../src/decision-card'
import {
  ItemAnswerService,
  PUSHED_ITEMS_MAX,
  PushedItemsTracker,
  configuredBots,
  explicitDmTargets,
  extractPendingAsk,
  isExplicitDmTarget,
  itemPushKey,
  normalizePushedItems,
  parseItemDetailResult,
  parseItemListResult,
  type OrcaItem,
  type OrcaItemDetail
} from '../src/items'
import { createStateFile, fakeEnv, fakeOrcaScript, memoryStorage } from './helpers'

const BOT = 'TestBot'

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

function service(
  detailFor: (n: number) => Promise<OrcaItemDetail | null>,
  options: { allowedBots?: string[]; registry?: DecisionCardRegistry } = {}
) {
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const updates: Array<{ messageId: string; card: object }> = []
  const registry = options.registry ?? new DecisionCardRegistry()
  const logs: string[] = []
  const svc = new ItemAnswerService({
    showItem: detailFor,
    sendHandoff: async (value) => {
      handoffs.push(value)
    },
    updateCard: async (messageId, card) => {
      updates.push({ messageId, card })
    },
    registry,
    profileId: 'default',
    allowedBots: () => options.allowedBots ?? [BOT],
    log: (message) => logs.push(message)
  })
  return { svc, handoffs, updates, registry, logs }
}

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

test('a numeric answer maps to the option label, other text is sent verbatim', async () => {
  const ctx = service(async () => detail())
  const mapped = await ctx.svc.answerByNumber(42, '1')
  assert.equal(mapped.ok, true)
  assert.equal(ctx.handoffs.length, 1)
  assert.equal(ctx.handoffs[0].bot, BOT)
  assert.equal(ctx.handoffs[0].chat, 'chat-1')
  assert.equal(ctx.handoffs[0].subject, 'Owner answered item #42')
  assert.match(ctx.handoffs[0].body, /答复：Ship now/)

  const verbatim = await ctx.svc.answerByNumber(42, '换个时间')
  assert.equal(verbatim.ok, true)
  assert.match(ctx.handoffs[1].body, /答复：换个时间/)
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
