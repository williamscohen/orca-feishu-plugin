import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_DECISION_OPTIONS,
  MAX_TRACKED_CARDS,
  DecisionCardRegistry,
  buildAnsweredDecisionCard,
  buildDecisionCard,
  buildLegacyAnsweredDecisionCard
} from '../src/decision-card'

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
  return bodyElements(card).filter((element) => element.tag === 'button')
}

function allText(card: object): string {
  return JSON.stringify(card)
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
