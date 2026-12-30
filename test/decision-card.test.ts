import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_DECISION_OPTIONS,
  MAX_TRACKED_CARDS,
  DecisionCardRegistry,
  buildAnsweredDecisionCard,
  buildDecisionCard,
  buildLegacyAnsweredDecisionCard,
  prepareDecisionCard
} from '../src/decision-card'
import { decisionCardsKeyForProfile } from '../src/config'
import { memoryStorage } from './helpers'

interface Element {
  tag: string
  content?: string
  text?: { tag: string; content: string }
  behaviors?: Array<{ type: string; value: Record<string, unknown> }>
  elements?: Element[]
  [key: string]: unknown
}

function bodyElements(card: object): Element[] {
  return (card as { body: { elements: Element[] } }).body.elements
}

function cardHeader(card: object): { template: string; title: { content: string } } {
  return (card as { header: { template: string; title: { content: string } } }).header
}

function buttons(card: object): Element[] {
  return bodyElements(card).filter((element) =>
    element.tag === 'button' && element.behaviors?.[0]?.value.kind !== 'orca_item_open'
  )
}

function allText(card: object): string {
  return JSON.stringify(card)
}

function answerValues(card: object): unknown[] {
  return buttons(card).map((button) => button.behaviors?.[0]?.value)
}

function openValue(card: object): Record<string, unknown> {
  const value = bodyElements(card)
    .flatMap((element) => element.behaviors ?? [])
    .find((behavior) => behavior.value.kind === 'orca_item_open')
  assert.ok(value)
  return value.value
}

function input(overrides: Partial<Parameters<typeof buildDecisionCard>[0]> = {}) {
  return {
    profileId: 'default',
    itemNumber: 7,
    botName: 'TestBot',
    title: 'Deploy?',
    context: '',
    prompt: 'Ship it?',
    options: [{ label: 'Yes' }, { label: 'No' }],
    recommended: 0,
    askEventId: 'e9',
    ...overrides
  }
}

test('decision cards use Card 2.0 and never render untrusted text as lark_md', () => {
  const card = buildDecisionCard(
    input({
      title: 'Deploy with sk-abcdef123456?',
      context: 'token=super-secret-value and \u0001 control'
    })
  )
  assert.equal((card as { schema: string }).schema, '2.0')
  assert.equal((card as { config: { width_mode: string } }).config.width_mode, 'fill')
  const rendered = allText(card)
  assert.doesNotMatch(rendered, /sk-abcdef123456/)
  assert.doesNotMatch(rendered, /super-secret-value/)
  assert.doesNotMatch(rendered, /\u0001/)
  assert.match(rendered, /\[已隐藏\]/)
  // No lark_md and no v1 action/note container anywhere.
  assert.doesNotMatch(rendered, /lark_md/)
  assert.equal(bodyElements(card).some((element) => element.tag === 'action'), false)
  assert.equal(bodyElements(card).some((element) => element.tag === 'note'), false)
  assert.match(rendered, /"tag":"plain_text"/)
  assert.equal(cardHeader(card).template, 'orange')
  assert.match(cardHeader(card).title.content, /Needs you · #7/)
})

test('short context stays outside the fold; metadata, prompt and buttons share the first screen', () => {
  const card = buildDecisionCard(input({ context: '短上下文' }))
  const elements = bodyElements(card)
  assert.equal(elements[0]!.tag, 'div')
  assert.match(elements[0]!.text!.content, /编号：#7/)
  assert.match(elements[0]!.text!.content, /Bot：TestBot/)
  assert.match(elements[0]!.text!.content, /标题：Deploy\?/)
  assert.equal(elements[1]!.tag, 'div')
  assert.match(elements[1]!.text!.content, /上下文：短上下文/)
  assert.match((elements[2] as { text: { content: string } }).text.content, /问题：Ship it\?/)
  assert.equal(elements.filter((element) => element.tag === 'collapsible_panel').length, 0)
  assert.equal(buttons(card).length, 2)
})

test('long or multi-line context folds into a collapsed panel', () => {
  const long = buildDecisionCard(input({ context: '长'.repeat(161) }))
  const longPanel = bodyElements(long).find((element) => element.tag === 'collapsible_panel')
  assert.ok(longPanel)
  assert.equal(longPanel!.expanded, false)
  assert.match(
    (longPanel!.header as { title: { content: string } }).title.content,
    /查看上下文详情（约 161 字）/
  )
  assert.match((longPanel!.elements![0] as { text: { content: string } }).text.content, /上下文：/)

  const lines = buildDecisionCard(input({ context: '一\n二\n三\n四' }))
  assert.equal(
    bodyElements(lines).some((element) => element.tag === 'collapsible_panel'),
    true
  )
})

test('all pending cards offer a separate local open action with no URL or answer', () => {
  for (const patch of [{}, { options: [] }, { multiSelect: true }]) {
    const card = buildDecisionCard(input(patch))
    const opens = bodyElements(card).filter((el) => el.text?.content === '在 Orca 中打开')
    assert.equal(opens.length, 1)
    const nonce = opens[0]!.behaviors?.[0]?.value.nonce
    assert.ok(typeof nonce === 'string' && nonce.length > 0)
    assert.deepEqual(opens[0]!.behaviors, [{
      type: 'callback',
      value: { kind: 'orca_item_open', nonce, itemNumber: 7, askEventId: 'e9', profileId: 'default' }
    }])
    assert.doesNotMatch(JSON.stringify(opens), /orca:\/\/|optionIndex|Ship it/)
  }
})

test('options render as direct buttons with the recommended one primary', () => {
  const options = Array.from({ length: 9 }, (_, index) => ({ label: `Option ${index + 1}` }))
  const card = buildDecisionCard(input({ options, recommended: 2, askEventId: 'e42' }))
  const rendered = buttons(card)
  assert.equal(rendered.length, MAX_DECISION_OPTIONS)
  assert.equal(rendered[0]!.type, 'default')
  assert.equal(rendered[2]!.type, 'primary')
  assert.deepEqual(rendered[0]!.behaviors, [
    {
      type: 'callback',
      value: {
        kind: 'orca_item_answer',
        optionIndex: 0,
        itemNumber: 7,
        askEventId: 'e42',
        profileId: 'default',
        botName: 'TestBot'
      }
    }
  ])
  // The remaining options are mentioned, not silently dropped.
  assert.match(allText(card), /还有 3 个选项/)
})

test('button callback values keep the short keys first inside the 128-character dedupe prefix', () => {
  // `@larksuite/channel` de-duplicates card actions with
  // `JSON.stringify(value).slice(0, 128)`. With a max-length profile id and
  // bot name, every option must still have its own key.
  const profileId = 'p'.repeat(48)
  const botName = 'B'.repeat(60)
  const options = Array.from({ length: MAX_DECISION_OPTIONS }, (_, index) => ({
    label: `Option ${index + 1}`
  }))
  const card = buildDecisionCard(
    input({ profileId, botName, itemNumber: 123456, options, recommended: null, askEventId: 'evt-1234567890' })
  )
  const rendered = buttons(card)
  assert.equal(rendered.length, MAX_DECISION_OPTIONS)
  const keys: string[] = rendered.map((button) =>
    JSON.stringify(button.behaviors![0]!.value).slice(0, 128)
  )
  assert.equal(new Set(keys).size, keys.length, 'every option must survive the 128-char cut')
  keys.forEach((key, index) => {
    assert.match(key, new RegExp(`^\\{"kind":"orca_item_answer","optionIndex":${index},"itemNumber":123456,`))
  })
})

test('long item text is truncated per field', () => {
  const card = buildDecisionCard(
    input({
      title: 'T'.repeat(300),
      context: 'C'.repeat(900),
      prompt: 'P'.repeat(400),
      options: []
    })
  )
  const text = allText(card)
  assert.equal(text.includes('T'.repeat(121)), false)
  assert.equal(text.includes('C'.repeat(601)), false)
  assert.equal(text.includes('P'.repeat(201)), false)
})

test('the answered card is green, button-free and shows the answer', () => {
  const card = buildAnsweredDecisionCard({
    itemNumber: 12,
    botName: 'TestBot',
    title: 'A decision',
    answer: 'Ship it'
  })
  assert.equal((card as { schema: string }).schema, '2.0')
  assert.equal(cardHeader(card).template, 'green')
  assert.match(cardHeader(card).title.content, /✅ 已回复 · #12/)
  assert.match(allText(card), /答复：Ship it/)
  assert.equal(bodyElements(card).some((element) => element.tag === 'action'), false)
  assert.equal(buttons(card).length, 0)
  // Card 2.0 copy uses markdown, not a v1 `note` container.
  assert.equal(bodyElements(card).some((element) => element.tag === 'note'), false)
})

test('the legacy answered card keeps the v1 shape for pre-upgrade cards', () => {
  const card = buildLegacyAnsweredDecisionCard({
    itemNumber: 12,
    botName: 'TestBot',
    title: 'A decision',
    answer: 'Ship it'
  }) as { config: { wide_screen_mode: boolean }; header: { template: string }; elements: Element[] }
  assert.equal(card.config.wide_screen_mode, true)
  assert.equal(card.header.template, 'green')
  assert.match(allText(card), /答复：Ship it/)
  assert.equal(card.elements.some((element) => element.tag === 'note'), true)
  assert.equal(card.elements.some((element) => element.tag === 'action'), false)
})

test('the blue relay receipt keeps a local open action and states the real destination', () => {
  const input = {
    forwarded: true,
    itemNumber: 12,
    botName: 'TestBot',
    title: 'A decision',
    answer: 'Ship it',
    askEventId: 'e12',
    profileId: 'default'
  }
  const card = buildAnsweredDecisionCard(input)
  assert.equal(cardHeader(card).template, 'blue')
  assert.match(cardHeader(card).title.content, /已转交 · #12/)
  assert.match(allText(card), /原群组会话可达时由群组处理/)
  assert.match(allText(card), /若已关闭或不可达则由所属 Bot 的首页会话（Home Chat）接收/)
  assert.match(allText(card), /再次发送 \/answer 或引用本卡片重试/)
  assert.doesNotMatch(allText(card), /等待群组处理/)
  // The open action is the only button; the answer buttons stay gone.
  assert.equal(buttons(card).length, 0)
  const open = openValue(card)
  assert.deepEqual(Object.keys(open).sort(), ['askEventId', 'itemNumber', 'kind', 'nonce', 'profileId'])
  assert.equal(open.kind, 'orca_item_open')
  assert.equal(open.itemNumber, 12)
  assert.equal(open.askEventId, 'e12')
  assert.equal(open.profileId, 'default')
  assert.ok(typeof open.nonce === 'string' && open.nonce.length > 0)
  // Each rebuild rotates the nonce so the SDK does not drop a repeated open.
  assert.notEqual(openValue(buildAnsweredDecisionCard(input)).nonce, open.nonce)

  const gone = buildAnsweredDecisionCard({ ...input, chatGone: true })
  assert.match(allText(gone), /原群组会话已不可达，消息将由所属 Bot 的首页会话（Home Chat）接收/)
  assert.doesNotMatch(allText(gone), /等待群组处理/)
})

test('the legacy Card 1.0 blue relay receipt keeps the v1 shape and Home Chat note', () => {
  const card = buildLegacyAnsweredDecisionCard({
    forwarded: true,
    itemNumber: 12,
    botName: 'TestBot',
    title: 'A decision',
    answer: 'Ship it'
  }) as {
    config: { wide_screen_mode: boolean }
    header: { template: string; title: { content: string } }
    elements: Element[]
  }
  assert.equal(card.config.wide_screen_mode, true)
  assert.equal(card.header.template, 'blue')
  assert.match(card.header.title.content, /已转交 · #12/)
  const text = JSON.stringify(card)
  assert.match(text, /首页会话（Home Chat）/)
  assert.doesNotMatch(text, /等待群组处理/)
  assert.equal(card.elements.some((element) => element.tag === 'note'), true)
  assert.equal(card.elements.some((element) => element.tag === 'action'), false)
  assert.equal(text.includes('orca_item_open'), false)
})

test('cards with a form or folded context warn that open refresh resets drafts', () => {
  const simple = buildDecisionCard(input({ context: '短上下文' }))
  assert.equal(allText(simple).includes('重置未提交的多选勾选'), false)

  const multi = buildDecisionCard(input({ multiSelect: true }))
  assert.match(allText(multi), /点击「在 Orca 中打开」会刷新卡片，并重置未提交的多选勾选与上下文折叠状态/)

  const folded = buildDecisionCard(input({ context: '长'.repeat(161) }))
  assert.match(allText(folded), /点击「在 Orca 中打开」会刷新卡片，并重置未提交的多选勾选与上下文折叠状态/)
})

test('re-rendering resets checker and fold state while answer callbacks stay identical', () => {
  const renderMulti = prepareDecisionCard(
    input({ context: '长'.repeat(161), multiSelect: true })
  )
  const firstMulti = renderMulti()
  const secondMulti = renderMulti()
  for (const card of [firstMulti, secondMulti]) {
    const form = bodyElements(card).find((element) => element.tag === 'form')!
    const checkers = (form.elements ?? []).filter((element) => element.tag === 'checker')
    assert.ok(checkers.length > 0)
    assert.equal(checkers.every((checker) => checker.checked === false), true)
    const panel = bodyElements(card).find((element) => element.tag === 'collapsible_panel')!
    assert.equal(panel.expanded, false)
  }
  assert.notEqual(openValue(firstMulti).nonce, openValue(secondMulti).nonce)

  const renderSingle = prepareDecisionCard(input())
  const firstSingle = renderSingle()
  const secondSingle = renderSingle()
  assert.deepEqual(answerValues(firstSingle), answerValues(secondSingle))
  assert.notEqual(openValue(firstSingle).nonce, openValue(secondSingle).nonce)
})

test('the tracked-card registry is bounded and can forget one card', () => {
  const registry = new DecisionCardRegistry()
  for (let index = 0; index < MAX_TRACKED_CARDS + 5; index += 1) {
    registry.remember(`msg-${index}`, {
      itemNumber: index + 1,
      botName: 'TestBot',
      chatId: 'chat-1',
      askEventId: `e${index}`,
      options: [],
      title: 'T',
      createdAt: index
    })
  }
  assert.equal(registry.size, MAX_TRACKED_CARDS)
  assert.equal(registry.get('msg-0'), null)
  assert.ok(registry.get(`msg-${MAX_TRACKED_CARDS + 4}`))
  registry.forget(`msg-${MAX_TRACKED_CARDS + 4}`)
  assert.equal(registry.size, MAX_TRACKED_CARDS - 1)
  // The forgotten card is gone entirely.
  assert.deepEqual(registry.findByItem(MAX_TRACKED_CARDS + 4, `e${MAX_TRACKED_CARDS + 4}`), [])
  // Retained cards for other items are untouched: msg-5 is the oldest survivor
  // (item 6, ask e5) after the first five evictions.
  assert.equal(registry.findByItem(6, 'e5').length, 1)
})

test('a multi-question or multi-select ask is explained instead of silently truncated', () => {
  const multiQuestion = buildDecisionCard(input({ itemNumber: 5, askEventId: 'e5', questionCount: 3 }))
  assert.match(allText(multiQuestion), /包含 3 个问题/)
  assert.match(allText(multiQuestion), /只显示第 1 个问题/)

  const multiSelect = buildDecisionCard(
    input({ itemNumber: 6, askEventId: 'e6', options: [{ label: 'A' }, { label: 'B' }], multiSelect: true })
  )
  assert.match(allText(multiSelect), /支持多选/)
  assert.match(allText(multiSelect), /顿号/)
})


test('tracked cards persist only bounded metadata and reload after a restart', async () => {
  const storage = memoryStorage()
  const key = decisionCardsKeyForProfile('default')
  const registry = new DecisionCardRegistry(storage)
  await registry.load()
  assert.equal(registry.key, key)

  await registry.remember('om_card_1', {
    itemNumber: 7,
    botName: 'TestBot',
    chatId: 'oc_chat_1',
    askEventId: 'evt-1',
    title: 'Deploy?',
    createdAt: 123,
    options: [{ label: 'Secret option label must not persist' }]
  })
  assert.deepEqual(storage.data.get(key), {
    om_card_1: {
      itemNumber: 7,
      botName: 'TestBot',
      chatId: 'oc_chat_1',
      askEventId: 'evt-1',
      title: 'Deploy?',
      createdAt: 123
    }
  })
  assert.equal(JSON.stringify(storage.data.get(key)).includes('Secret option'), false)
  assert.equal(JSON.stringify(storage.data.get(key)).includes('options'), false)

  // A fresh registry (worker restart) reads the record synchronously after load.
  const restarted = new DecisionCardRegistry(storage)
  await restarted.load()
  assert.equal(restarted.size, 1)
  assert.deepEqual(restarted.get('om_card_1'), {
    itemNumber: 7,
    botName: 'TestBot',
    chatId: 'oc_chat_1',
    askEventId: 'evt-1',
    title: 'Deploy?',
    createdAt: 123
  })
  assert.deepEqual(
    restarted.findByItem(7, 'evt-1').map(([messageId]) => messageId),
    ['om_card_1']
  )

  await restarted.forget('om_card_1')
  assert.equal(restarted.size, 0)
  assert.deepEqual(storage.data.get(key), {})
  const afterForget = new DecisionCardRegistry(storage)
  await afterForget.load()
  assert.equal(afterForget.size, 0)

  // Profiles are isolated: another profile id uses its own storage key.
  const other = new DecisionCardRegistry(storage, 'app_other')
  await other.load()
  assert.equal(other.key, decisionCardsKeyForProfile('app_other'))
  await other.remember('om_other', {
    itemNumber: 9,
    botName: 'OtherBot',
    chatId: 'oc_other',
    askEventId: 'evt-9',
    title: 'Other',
    createdAt: 456
  })
  assert.equal(storage.data.has(decisionCardsKeyForProfile('default')), true)
  assert.equal(storage.data.has(decisionCardsKeyForProfile('app_other')), true)
  const defaultReload = new DecisionCardRegistry(storage)
  await defaultReload.load()
  assert.equal(defaultReload.get('om_other'), null)
})

test('botId is validated on write and survives a persistence round trip without render', async () => {
  const storage = memoryStorage()
  const key = decisionCardsKeyForProfile('default')
  const registry = new DecisionCardRegistry(storage)
  await registry.load()
  const render = () => ({ schema: '2.0', marker: 'in-memory-only-render' })
  await registry.remember('om_valid', {
    itemNumber: 7,
    botId: 'owner-1',
    botName: 'TestBot',
    chatId: 'oc_1',
    askEventId: 'evt-1',
    title: 'Deploy?',
    createdAt: 1,
    render
  })
  for (const [messageId, botId] of [
    ['om_bad_chars', 'bad --to other'],
    ['om_bad_path', 'bot/other'],
    ['om_bad_long', 'b'.repeat(129)],
    ['om_bad_empty', '']
  ] as const) {
    await registry.remember(messageId, {
      itemNumber: 8,
      botId,
      botName: 'TestBot',
      chatId: 'oc_1',
      askEventId: `evt-${messageId}`,
      title: 'Invalid?',
      createdAt: 2,
      render
    })
    assert.equal(registry.get(messageId)?.botId, undefined)
  }
  assert.equal(registry.get('om_valid')?.botId, 'owner-1')
  assert.equal(typeof registry.get('om_valid')?.render, 'function')
  const persisted = storage.data.get(key) as Record<string, Record<string, unknown>>
  assert.equal(persisted.om_valid!.botId, 'owner-1')
  assert.equal('botId' in persisted.om_bad_chars!, false)
  assert.equal('botId' in persisted.om_bad_path!, false)
  assert.equal('botId' in persisted.om_bad_long!, false)
  assert.equal('botId' in persisted.om_bad_empty!, false)
  assert.equal('render' in persisted.om_valid!, false)
  assert.equal(JSON.stringify(persisted).includes('in-memory-only-render'), false)

  const restarted = new DecisionCardRegistry(storage)
  await restarted.load()
  assert.equal(restarted.get('om_valid')?.botId, 'owner-1')
  assert.equal(restarted.get('om_bad_chars')?.botId, undefined)
  assert.equal(restarted.get('om_valid')?.render, undefined)
})

test('persisted decision cards are bounded, defended against malformed rows, and retire cleanly', async () => {
  const storage = memoryStorage({
    [decisionCardsKeyForProfile('default')]: {
      good: {
        itemNumber: 3,
        botName: 'TestBot',
        chatId: 'oc_1',
        askEventId: 'e3',
        title: 'Good',
        createdAt: 10
      },
      badNumber: {
        itemNumber: '3',
        botName: 'TestBot',
        chatId: 'oc_1',
        askEventId: 'e3',
        title: 'Bad',
        createdAt: 10
      },
      badEvent: {
        itemNumber: 4,
        botName: 'TestBot',
        chatId: 'oc_1',
        askEventId: '',
        title: 'Bad',
        createdAt: 10
      },
      badTime: {
        itemNumber: 5,
        botName: 'TestBot',
        chatId: 'oc_1',
        askEventId: 'e5',
        title: 'Bad',
        createdAt: Number.NaN
      },
      notObject: 'nope'
    }
  })
  const registry = new DecisionCardRegistry(storage)
  await registry.load()
  assert.equal(registry.size, 1)
  assert.ok(registry.get('good'))

  for (let index = 0; index < MAX_TRACKED_CARDS + 10; index += 1) {
    await registry.remember(`om_${index}`, {
      itemNumber: index + 1,
      botName: 'TestBot',
      chatId: 'oc_1',
      askEventId: `e${index}`,
      title: `T${index}`,
      createdAt: index
    })
  }
  const persisted = storage.data.get(decisionCardsKeyForProfile('default')) as Record<
    string,
    unknown
  >
  assert.equal(Object.keys(persisted).length, MAX_TRACKED_CARDS)
  assert.equal(Object.hasOwn(persisted, 'good'), false)
  assert.ok(Object.hasOwn(persisted, `om_${MAX_TRACKED_CARDS + 9}`))

  // A retired registry skips memory changes and never persists.
  const retiredStorage = memoryStorage()
  const retired = new DecisionCardRegistry(retiredStorage)
  await retired.load()
  retired.retire()
  await retired.remember('om_after', {
    itemNumber: 1,
    botName: 'B',
    chatId: 'c',
    askEventId: 'e',
    title: 'T',
    createdAt: 1
  })
  assert.equal(retired.size, 0)
  assert.equal(retiredStorage.data.has(decisionCardsKeyForProfile('default')), false)

  // A storage failure rejects to the caller and does not block later saves.
  const base = memoryStorage()
  let fail = true
  const flaky = {
    async get(key: string) {
      return base.get(key)
    },
    async set(key: string, value: unknown) {
      if (fail) throw new Error('disk full')
      await base.set(key, value)
    },
    async delete(key: string) {
      await base.delete?.(key)
    }
  }
  const flakyRegistry = new DecisionCardRegistry(flaky)
  await flakyRegistry.load()
  const record = {
    itemNumber: 1,
    botName: 'B',
    chatId: 'c',
    askEventId: 'e',
    title: 'T',
    createdAt: 1
  }
  await assert.rejects(flakyRegistry.remember('om_f', record), /disk full/)
  assert.ok(flakyRegistry.get('om_f'))
  fail = false
  await flakyRegistry.remember('om_ok', record)
  assert.ok(base.data.has(decisionCardsKeyForProfile('default')))
})


test('persisted decision-card titles are redacted and other fields are sanitized and bounded', async () => {
  const key = decisionCardsKeyForProfile('default')
  const storage = memoryStorage()
  const registry = new DecisionCardRegistry(storage)
  await registry.remember('om_secret_title', {
    itemNumber: 8,
    botName: 'Test\nBot\u0007',
    chatId: `oc_${'c'.repeat(200)}`,
    askEventId: `evt-\u0001${'e'.repeat(200)}`,
    title: 'Deploy sk-abcdefghijklmnop now\nsecond line',
    createdAt: 12
  })
  const persisted = storage.data.get(key) as Record<string, Record<string, unknown>>
  const saved = persisted.om_secret_title!
  assert.equal(String(saved.title).includes('sk-abcdefghijklmnop'), false)
  assert.match(String(saved.title), /\[已隐藏\]/)
  assert.equal(String(saved.title).includes('\n'), false)
  assert.equal(String(saved.botName).includes('\n'), false)
  assert.equal(String(saved.botName).includes('\u0007'), false)
  assert.equal(String(saved.askEventId).includes('\u0001'), false)
  assert.ok(String(saved.chatId).length <= 121)
  assert.ok(String(saved.askEventId).length <= 121)

  // A restarted registry sanitizes already-persisted malformed rows on read.
  const rawStorage = memoryStorage({
    [key]: {
      om_old_title: {
        itemNumber: 9,
        botName: 'Old\tBot\u0007',
        chatId: 'oc_old',
        askEventId: 'evt-old\u0002',
        title: 'Old sk-abcdefghijklmnop title\nline',
        createdAt: 13
      }
    }
  })
  const reloaded = new DecisionCardRegistry(rawStorage)
  await reloaded.load()
  const old = reloaded.get('om_old_title')
  assert.ok(old)
  assert.equal(old.title.includes('sk-abcdefghijklmnop'), false)
  assert.match(old.title, /\[已隐藏\]/)
  assert.equal(old.botName.includes('\u0007'), false)
  assert.equal(old.askEventId.includes('\u0002'), false)
})

test('reserved object keys are rejected by remember and normalizeDecisionCards', async () => {
  const key = decisionCardsKeyForProfile('default')
  const record = {
    itemNumber: 10,
    botName: 'TestBot',
    chatId: 'oc_1',
    askEventId: 'evt-10',
    title: 'Safe',
    createdAt: 14
  }
  const raw = JSON.parse(
    JSON.stringify({
      __proto__: record,
      constructor: record,
      ok_card: record
    })
  )
  // JSON.stringify drops an object-literal __proto__, so create it explicitly.
  Object.defineProperty(raw, '__proto__', {
    value: record,
    enumerable: true,
    configurable: true,
    writable: true
  })
  const storage = memoryStorage({ [key]: raw })
  const registry = new DecisionCardRegistry(storage)
  await registry.load()
  assert.equal(registry.size, 1)
  assert.ok(registry.get('ok_card'))
  assert.equal(registry.get('__proto__'), null)
  assert.equal(registry.get('constructor'), null)

  await registry.remember('__proto__', record)
  await registry.remember('constructor', record)
  await registry.remember('ok_card', record)
  assert.equal(registry.size, 1)
  const persisted = storage.data.get(key) as Record<string, unknown>
  assert.equal(Object.hasOwn(persisted, '__proto__'), false)
  assert.equal(Object.hasOwn(persisted, 'constructor'), false)
  assert.deepEqual(Object.keys(persisted), ['ok_card'])
})

test('forget before load removes a persisted card and writes the deletion', async () => {
  const key = decisionCardsKeyForProfile('default')
  const storage = memoryStorage({
    [key]: {
      om_stored: {
        itemNumber: 11,
        botName: 'TestBot',
        chatId: 'oc_1',
        askEventId: 'evt-11',
        title: 'Stored',
        createdAt: 15
      },
      om_keep: {
        itemNumber: 12,
        botName: 'TestBot',
        chatId: 'oc_2',
        askEventId: 'evt-12',
        title: 'Keep',
        createdAt: 16
      }
    }
  })
  const registry = new DecisionCardRegistry(storage)
  assert.equal(registry.size, 0)
  await registry.forget('om_stored')
  const persisted = storage.data.get(key) as Record<string, unknown>
  assert.equal(Object.hasOwn(persisted, 'om_stored'), false)
  assert.equal(Object.hasOwn(persisted, 'om_keep'), true)

  const restarted = new DecisionCardRegistry(storage)
  await restarted.load()
  assert.equal(restarted.get('om_stored'), null)
  assert.ok(restarted.get('om_keep'))
  assert.equal(restarted.size, 1)
})


test('multi-select decision cards render a Card 2.0 checker form with no callback value', () => {
  const card = buildDecisionCard(
    input({
      itemNumber: 8,
      askEventId: 'e8',
      title: 'Choose',
      prompt: 'Which?',
      options: [{ label: 'Alpha' }, { label: 'Beta' }, { label: 'Gamma' }],
      recommended: 1,
      multiSelect: true
    })
  )
  const elements = bodyElements(card)
  assert.equal(elements.some((element) => element.tag === 'action'), false)
  const form = elements.find((element) => element.tag === 'form')
  assert.ok(form, 'a multi-select ask uses a form')
  assert.equal(form!.name, 'fb_ask_form')
  const formElements = form!.elements ?? []
  assert.equal(formElements.length, 4)
  for (const [index, checker] of formElements.slice(0, 3).entries()) {
    assert.equal(checker.tag, 'checker')
    assert.equal(checker.name, `fb_opt_${index}`)
    assert.equal(checker.checked, false)
    assert.equal(checker.text?.tag, 'plain_text')
    assert.equal(checker.value, undefined)
    assert.equal(checker.behaviors, undefined)
  }
  assert.equal(formElements[0]!.text?.content, 'Alpha')
  assert.equal(formElements[1]!.text?.content, 'Beta（推荐）')
  assert.equal(formElements[2]!.text?.content, 'Gamma')

  const submit = formElements[3]!
  assert.equal(submit.tag, 'button')
  assert.equal(submit.name, 'fb_ask_submit')
  assert.equal(submit.text?.content, '提交所选')
  assert.equal(submit.type, 'primary')
  assert.equal(submit.form_action_type, 'submit')
  assert.equal(submit.behaviors, undefined)
  assert.equal(submit.value, undefined)

  // No per-option callback buttons remain outside the form.
  assert.equal(buttons(card).length, 0)
  // Existing user-facing multi-select explanation is preserved.
  assert.match(allText(card), /支持多选/)
  assert.match(allText(card), /顿号/)
})

test('multi-select form accepts any non-empty option count, caps at six and notes the overflow', () => {
  const single = buildDecisionCard(
    input({
      itemNumber: 10,
      askEventId: 'e10',
      options: [{ label: 'Only choice' }],
      multiSelect: true
    })
  )
  assert.ok(bodyElements(single).find((element) => element.tag === 'form'))

  const many = buildDecisionCard(
    input({
      itemNumber: 11,
      askEventId: 'e11',
      options: Array.from({ length: MAX_DECISION_OPTIONS + 2 }, (_, index) => ({
        label: `Choice ${index + 1}`
      })),
      multiSelect: true
    })
  )
  const form = bodyElements(many).find((element) => element.tag === 'form')!
  const formElements = form.elements ?? []
  assert.equal(formElements.length, MAX_DECISION_OPTIONS + 1)
  assert.equal(
    formElements
      .slice(0, MAX_DECISION_OPTIONS)
      .every((element, index) => element.tag === 'checker' && element.name === `fb_opt_${index}`),
    true
  )
  assert.equal(formElements[MAX_DECISION_OPTIONS]!.name, 'fb_ask_submit')
  assert.match(allText(many), /还有 2 个选项，未在卡片中显示/)
  assert.equal(buttons(many).length, 0)
})

test('multi-select form labels stay plain text and fall back for blank labels', () => {
  const card = buildDecisionCard(
    input({
      itemNumber: 9,
      askEventId: 'e9',
      options: [
        { label: '<at id="all"></at> [bad](url) sk-secret-123456' },
        { label: '   ' }
      ],
      recommended: null,
      multiSelect: true
    })
  )
  const form = bodyElements(card).find((element) => element.tag === 'form')!
  const checkers = (form.elements ?? []).slice(0, 2)
  assert.equal(checkers[0]!.text?.tag, 'plain_text')
  assert.doesNotMatch(String(checkers[0]!.text?.content), /sk-secret-123456/)
  assert.match(String(checkers[0]!.text?.content), /\[已隐藏\]/)
  assert.equal(checkers[1]!.text?.content, '选项 2')
})

test('single-select cards keep option callback buttons and no form', () => {
  const card = buildDecisionCard(
    input({ itemNumber: 10, askEventId: 'e10', options: [{ label: 'Yes' }, { label: 'No' }] })
  )
  assert.equal(bodyElements(card).some((element) => element.tag === 'form'), false)
  const optionButtons = buttons(card)
  assert.equal(optionButtons.length, 2)
  assert.equal(
    optionButtons.every((button) => button.behaviors?.[0]?.value.kind === 'orca_item_answer'),
    true
  )
})
