import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_DECISION_OPTIONS,
  MAX_TRACKED_CARDS,
  DecisionCardRegistry,
  buildAnsweredDecisionCard,
  buildDecisionCard
} from '../src/decision-card'

function cardElements(card: object): Array<Record<string, any>> {
  return (card as { elements: Array<Record<string, any>> }).elements
}

function cardHeader(card: object): { template: string; title: { content: string } } {
  return (card as { header: { template: string; title: { content: string } } }).header
}

function allText(card: object): string {
  return JSON.stringify(card)
}

test('every decision-card text is plain_text and credentials are redacted', () => {
  const card = buildDecisionCard({
    profileId: 'default',
    itemNumber: 7,
    botName: 'TestBot',
    title: 'Deploy with sk-abcdef123456?',
    context: 'token=super-secret-value and \u0001 control',
    prompt: 'Ship it?',
    options: [{ label: 'Yes' }, { label: 'No' }],
    recommended: 0,
    askEventId: 'e9'
  })
  const rendered = allText(card)
  assert.doesNotMatch(rendered, /sk-abcdef123456/)
  assert.doesNotMatch(rendered, /super-secret-value/)
  assert.doesNotMatch(rendered, /\u0001/)
  assert.match(rendered, /\[已隐藏\]/)
  // No lark_md anywhere: untrusted item text must never style a card.
  assert.doesNotMatch(rendered, /lark_md/)
  assert.match(rendered, /"tag":"plain_text"/)
  assert.equal(cardHeader(card).template, 'orange')
  assert.match(cardHeader(card).title.content, /Needs you · #7/)
})

test('options render as at most six buttons with the recommended one primary', () => {
  const options = Array.from({ length: 9 }, (_, index) => ({ label: `Option ${index + 1}` }))
  const card = buildDecisionCard({
    profileId: 'default',
    itemNumber: 3,
    botName: 'TestBot',
    title: 'Title',
    context: '',
    prompt: 'Pick',
    options,
    recommended: 2,
    askEventId: 'e42'
  })
  const action = cardElements(card).find((element) => element.tag === 'action')
  assert.ok(action)
  assert.equal(action!.actions.length, MAX_DECISION_OPTIONS)
  assert.equal(action!.actions[0].type, 'default')
  assert.equal(action!.actions[2].type, 'primary')
  assert.deepEqual(action!.actions[0].value, {
    kind: 'orca_item_answer',
    optionIndex: 0,
    itemNumber: 3,
    askEventId: 'e42',
    profileId: 'default',
    botName: 'TestBot'
  })
  // The remaining options are mentioned, not silently dropped.
  assert.match(allText(card), /还有 3 个选项/)
})

test('button values stay unique inside the SDK 128-character dedupe prefix', () => {
  // `@larksuite/channel` de-duplicates card actions with
  // `JSON.stringify(value).slice(0, 128)`. With a max-length profile id and
  // bot name, every option must still have its own key.
  const profileId = 'p'.repeat(48)
  const botName = 'B'.repeat(60)
  const options = Array.from({ length: MAX_DECISION_OPTIONS }, (_, index) => ({
    label: `Option ${index + 1}`
  }))
  const card = buildDecisionCard({
    profileId,
    itemNumber: 123456,
    botName,
    title: 'Title',
    context: '',
    prompt: 'Pick',
    options,
    recommended: null,
    askEventId: 'evt-1234567890'
  })
  const buttons = cardElements(card).find((element) => element.tag === 'action')!.actions
  assert.equal(buttons.length, MAX_DECISION_OPTIONS)
  const keys: string[] = buttons.map((button: { value: unknown }) =>
    JSON.stringify(button.value).slice(0, 128)
  )
  assert.equal(new Set(keys).size, keys.length, 'every option must survive the 128-char cut')
  keys.forEach((key, index) => {
    assert.match(key, new RegExp(`"kind":"orca_item_answer","optionIndex":${index},`))
  })
})

test('long item text is truncated per field', () => {
  const card = buildDecisionCard({
    profileId: 'p',
    itemNumber: 1,
    botName: 'B',
    title: 'T'.repeat(300),
    context: 'C'.repeat(900),
    prompt: 'P'.repeat(400),
    options: [],
    recommended: null,
    askEventId: 'e1'
  })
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
  assert.equal(cardHeader(card).template, 'green')
  assert.match(cardHeader(card).title.content, /✅ 已回复 · #12/)
  assert.match(allText(card), /答复：Ship it/)
  assert.equal(cardElements(card).some((element) => element.tag === 'action'), false)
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
  const multiQuestion = buildDecisionCard({
    profileId: 'default',
    itemNumber: 5,
    botName: 'TestBot',
    title: 'T',
    context: '',
    prompt: 'Q1',
    options: [{ label: 'Yes' }, { label: 'No' }],
    recommended: null,
    askEventId: 'e5',
    questionCount: 3
  })
  assert.match(allText(multiQuestion), /包含 3 个问题/)
  assert.match(allText(multiQuestion), /只显示第 1 个问题/)

  const multiSelect = buildDecisionCard({
    profileId: 'default',
    itemNumber: 6,
    botName: 'TestBot',
    title: 'T',
    context: '',
    prompt: 'Pick',
    options: [{ label: 'A' }, { label: 'B' }],
    recommended: null,
    askEventId: 'e6',
    multiSelect: true
  })
  assert.match(allText(multiSelect), /支持多选/)
  assert.match(allText(multiSelect), /顿号/)
})
