import test from 'node:test'
import assert from 'node:assert/strict'
import {
  hardSplit,
  isReplyCardMode,
  normalizeReplyCardMode,
  planReplyCards,
  REPLY_CARD_MODES,
  REPLY_CARD_MAX_ELEMENT_CHARS,
  splitMarkdownBlocks,
  usesReplyCard
} from '../src/reply-card'

interface Element {
  tag: string
  content?: string
  elements?: Element[]
  [key: string]: unknown
}

function elementsOf(card: object): Element[] {
  return (card as { body: { elements: Element[] } }).body.elements
}

function markdownOf(card: object): string[] {
  return elementsOf(card)
    .filter((element) => element.tag === 'markdown')
    .map((element) => element.content ?? '')
}

function panelsOf(card: object): Element[] {
  return elementsOf(card).filter((element) => element.tag === 'collapsible_panel')
}

function panelText(panel: Element): string {
  return (panel.elements ?? []).map((element) => element.content ?? '').join('\n')
}

function cardText(card: object): string {
  const direct = markdownOf(card).join('\n')
  const folded = panelsOf(card).map((panel) => panelText(panel)).join('\n')
  return `${direct}\n${folded}`
}

test('only the four documented modes are valid; damage falls back to smart', () => {
  assert.deepEqual([...REPLY_CARD_MODES], ['smart', 'compact', 'expanded', 'classic'])
  for (const mode of REPLY_CARD_MODES) {
    assert.equal(isReplyCardMode(mode), true)
    assert.equal(normalizeReplyCardMode(mode), mode)
  }
  for (const value of [undefined, null, '', 'SMART', 42, {}, []]) {
    assert.equal(isReplyCardMode(value), false)
    assert.equal(normalizeReplyCardMode(value), 'smart')
  }
})

test('blank input and classic mode plan no cards', () => {
  assert.deepEqual(planReplyCards('', { mode: 'smart' }).cards, [])
  assert.deepEqual(planReplyCards('   \n  ', { mode: 'compact' }).cards, [])
  const classic = planReplyCards('a\r\nb', { mode: 'classic' })
  assert.deepEqual(classic.cards, [])
  assert.equal(classic.text, 'a\nb')
  assert.equal(usesReplyCard('classic', 'text'), false)
  assert.equal(usesReplyCard('smart', '   '), false)
  assert.equal(usesReplyCard('smart', 'text'), true)
})

test('a short smart reply is one Card 2.0 message without a fold', () => {
  const plan = planReplyCards('## 结论\n\n**完成**，已部署。')
  assert.equal(plan.cards.length, 1)
  const card = plan.cards[0] as {
    schema: string
    config: { width_mode: string; update_multi: boolean; summary: { content: string } }
    body: { direction: string; elements: Element[] }
  }
  assert.equal(card.schema, '2.0')
  assert.equal(card.config.width_mode, 'fill')
  assert.equal(card.config.update_multi, true)
  assert.equal(card.config.summary.content, '结论')
  assert.equal(card.body.direction, 'vertical')
  assert.deepEqual(
    card.body.elements.map((element) => element.tag),
    ['markdown']
  )
  assert.match(cardText(card), /结论/)
  assert.match(cardText(card), /已部署/)
})

test('a long smart reply folds the remainder into a collapsed panel', () => {
  const early = `开头：${'甲'.repeat(80)}`
  const late = `结尾：${'乙'.repeat(1200)}`
  const plan = planReplyCards(`${early}\n\n${late}`)
  assert.equal(plan.cards.length, 1)
  const card = plan.cards[0]!
  const panels = panelsOf(card)
  assert.equal(panels.length, 1)
  assert.equal(panels[0]!.expanded, false)
  const header = panels[0]!.header as { title: { content: string } }
  assert.match(header.title.content, /展开剩余内容/)
  // The conclusion stays on the first screen; the tail is inside the panel.
  assert.match(markdownOf(card).join('\n'), /开头/)
  assert.doesNotMatch(markdownOf(card).join('\n'), /结尾/)
  assert.match(panelText(panels[0]!), /结尾/)
})

test('compact mode folds earlier than smart mode', () => {
  const early = `开头：${'甲'.repeat(80)}`
  const middle = `中段：${'乙'.repeat(600)}`
  const text = `${early}\n\n${middle}`
  const smart = planReplyCards(text, { mode: 'smart' })
  const compact = planReplyCards(text, { mode: 'compact' })
  assert.equal(panelsOf(smart.cards[0]!).length, 0)
  assert.equal(panelsOf(compact.cards[0]!).length, 1)
})

test('expanded mode shows the body without folding, across as many cards as needed', () => {
  const paragraph = (index: number): string => `段落 ${index}：${'字'.repeat(900)}`
  const text = Array.from({ length: 6 }, (_, index) => paragraph(index)).join('\n\n')
  const plan = planReplyCards(text, { mode: 'expanded' })
  assert.ok(plan.cards.length >= 1)
  for (const card of plan.cards) {
    assert.equal(panelsOf(card).length, 0)
  }
  // No content is lost across the cards.
  const all = plan.cards.map((card) => cardText(card)).join('\n')
  for (let index = 0; index < 6; index += 1) assert.match(all, new RegExp(`段落 ${index}`))
})

test('multi-card replies are numbered and the footer sits on the last card', () => {
  const table = ['| 名称 | 值 |', '| --- | --- |', '| a | 1 |'].join('\n')
  const text = Array.from({ length: 4 }, () => table).join('\n\n')
  const plan = planReplyCards(text, { mode: 'expanded', maxTables: 1, footer: '回到原群：https://example.test' })
  assert.ok(plan.cards.length > 1)
  plan.cards.forEach((card, index) => {
    assert.equal(markdownOf(card)[0], `(${index + 1}/${plan.cards.length})`)
  })
  const last = plan.cards.at(-1)!
  assert.match(cardText(last), /回到原群：https:\/\/example\.test/)
  assert.doesNotMatch(cardText(plan.cards[0]!), /回到原群/)
})

test('a heading on the fold boundary is not stranded above the panel', () => {
  const text = `${'A'.repeat(500)}\n\n# 标题\n\n${'B'.repeat(200)}`
  const plan = planReplyCards(text, { mode: 'compact' })
  const card = plan.cards[0]!
  assert.doesNotMatch(markdownOf(card).join('\n'), /# 标题/)
  assert.match(panelText(panelsOf(card)[0]!), /# 标题/)
})

test('an unterminated fence is closed and never cut across a fold', () => {
  const fence = ['```ts', 'const value = 1', '```'].join('\n')
  const blocks = splitMarkdownBlocks(fence)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0]!.kind, 'fence')
  assert.equal(blocks[0]!.text, fence)

  const unclosed = ['```ts', 'const value = 1'].join('\n')
  const closed = splitMarkdownBlocks(unclosed)
  assert.equal(closed[0]!.text, `${unclosed}\n\`\`\``)

  const plan = planReplyCards(`${'A'.repeat(700)}\n\n${fence}`, { mode: 'compact' })
  const card = plan.cards[0]!
  const folded = panelText(panelsOf(card)[0]!)
  // The fence itself is atomic; both its opening and closing markers travel
  // together inside the folded panel.
  assert.match(folded, /```ts/)
  assert.match(folded, /```\s*$/)
})

test('a table repeats its header when an oversized table must be split', () => {
  const rows = Array.from({ length: 60 }, (_, index) => `| row-${index} | ${'x'.repeat(20)} |`)
  const table = ['| name | value |', '| --- | --- |', ...rows].join('\n')
  const plan = planReplyCards(table, {
    mode: 'expanded',
    maxElementChars: 300,
    maxBytes: 1_000_000
  })
  const all = plan.cards.map((card) => markdownOf(card).join('\n')).join('\n')
  const occurrences = all.split('| name | value |').length - 1
  assert.ok(occurrences >= 2, 'each split table piece repeats the header')
  assert.match(all, /row-0/)
  assert.match(all, /row-59/)
})

test('every markdown element stays inside the element character budget', () => {
  const text = Array.from({ length: 3 }, (_, index) => `${index}:${'z'.repeat(900)}`).join('\n\n')
  const plan = planReplyCards(text, { mode: 'expanded', maxElementChars: 500 })
  for (const card of plan.cards) {
    for (const content of markdownOf(card)) {
      assert.ok(content.length <= 500, `element is ${content.length} chars`)
    }
  }
})

function cardBytes(card: object): number {
  return new TextEncoder().encode(JSON.stringify(card)).length
}

function tableCount(card: object): number {
  return cardText(card).split('| --- |').length - 1
}

function assertCardBudgets(cards: object[], maxBytes: number, maxTables: number): void {
  for (const card of cards) {
    assert.ok(cardBytes(card) <= maxBytes, `card is ${cardBytes(card)} bytes`)
    assert.ok(tableCount(card) <= maxTables, `card has ${tableCount(card)} tables`)
  }
}

test('a folded panel never pushes a merged card past the table or byte budget', () => {
  const table = (name: string): string =>
    ['| 名称 | 值 |', '| --- | --- |', `| ${name} | 1 |`].join('\n')
  const text = [
    table('first'),
    'A'.repeat(1_100),
    table('second'),
    table('third'),
    table('fourth'),
    table('fifth')
  ].join('\n\n')
  const plan = planReplyCards(text, { mode: 'smart' })
  // The first screen table cannot share a card with four folded tables.
  assert.ok(plan.cards.length >= 2)
  assertCardBudgets(plan.cards, 24_000, 4)
  assert.equal(panelsOf(plan.cards[0]!).length, 0)
  assert.match(panelText(panelsOf(plan.cards[1]!)[0]!), /second/)
})

test('a near-limit Chinese reply plus footer keeps every card within 24 KB', () => {
  const text = '中'.repeat(26_000)
  const footer = '回到原群：https://applink.feishu.cn/client/chat/open?openId=ou_owner'
  const plan = planReplyCards(text, { mode: 'smart', footer })
  assert.ok(plan.cards.length >= 2)
  assertCardBudgets(plan.cards, 24_000, 4)
  // The first folded panel is numbered when the fold spans several cards.
  const firstPanel = panelsOf(plan.cards[0]!)
  if (firstPanel.length > 0) {
    assert.match(
      (firstPanel[0]!.header as { title: { content: string } }).title.content,
      /1\/\d+，约 \d+ 字/
    )
  }
  assert.match(cardText(plan.cards.at(-1)!), /回到原群：/)
  assert.doesNotMatch(cardText(plan.cards[0]!), /回到原群：/)
})

test('a short reply that ends with a heading is shown without an empty fold', () => {
  const plan = planReplyCards('已完成。\n\n### 备注')
  assert.equal(plan.cards.length, 1)
  assert.equal(panelsOf(plan.cards[0]!).length, 0)
  assert.match(markdownOf(plan.cards[0]!).join('\n'), /### 备注/)
})

test('a leading heading keeps the first content block on the first screen', () => {
  const rows = Array.from({ length: 120 }, (_, index) => `| row-${index} | ${'x'.repeat(40)} |`)
  const table = ['| name | value |', '| --- | --- |', ...rows].join('\n')
  const plan = planReplyCards(`## 结论\n\n${table}`, { mode: 'smart' })
  const card = plan.cards[0]!
  const expanded = markdownOf(card).join('\n')
  assert.match(expanded, /## 结论/)
  assert.match(expanded, /\| name \| value \|/)
  assert.ok(panelsOf(card).length > 0)
})

test('a fence with one pathological line is hard-split and stays valid', () => {
  const line = 'x'.repeat(10_000)
  const plan = planReplyCards(['```json', line, '```'].join('\n'), {
    mode: 'expanded',
    maxElementChars: 500
  })
  assert.ok(plan.cards.length >= 1)
  assert.ok(markdownOf(plan.cards[0]!).length > 1)
  for (const card of plan.cards) {
    for (const content of markdownOf(card)) {
      assert.ok(content.length <= 500, `fence chunk is ${content.length} chars`)
      assert.match(content, /^```json\n/)
      assert.match(content, /\n```$/)
    }
  }
})

test('the single-segment byte fallback converges under a tiny byte budget', () => {
  const plan = planReplyCards('中'.repeat(3_000), {
    mode: 'expanded',
    maxElementChars: 10_000,
    maxBytes: 800
  })
  assert.ok(plan.cards.length > 1)
  assertCardBudgets(plan.cards, 800, 4)
  const all = plan.cards.map((card) => cardText(card)).join('')
  assert.equal(all.includes('中'), true)
})

function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true
      index += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true
    }
  }
  return false
}

test('the byte splitter never cuts a surrogate pair under a tiny budget', () => {
  const plan = planReplyCards('😀'.repeat(400), {
    mode: 'expanded',
    maxElementChars: 10_000,
    maxBytes: 400
  })
  assert.ok(plan.cards.length > 1)
  for (const card of plan.cards) {
    assert.ok(cardBytes(card) <= 400)
    for (const content of markdownOf(card)) {
      assert.equal(hasLoneSurrogate(content), false, 'no piece may start or end with half an emoji')
    }
  }
  assert.match(plan.cards.map((card) => cardText(card)).join(''), /😀/)
})

test('hardSplit never loops or halves an emoji at a tiny limit', () => {
  assert.deepEqual(hardSplit('abcdef', 2), ['ab', 'cd', 'ef'])
  assert.deepEqual(hardSplit('abc', 5), ['abc'])
  assert.deepEqual(hardSplit('', 1), [])
  // A limit of one with a leading emoji must keep the pair whole instead of
  // producing an empty cut and spinning forever.
  assert.deepEqual(hardSplit('😀😀', 1), ['😀', '😀'])
  assert.deepEqual(hardSplit('a😀b', 1), ['a', '😀', 'b'])
  // A lone high surrogate still makes progress.
  const lone = hardSplit('\ud83dabc', 1)
  assert.equal(lone.join(''), '\ud83dabc')
  assert.ok(lone.every((piece) => piece.length > 0))
})

test('damaged input never throws and defaults are defensive', () => {
  assert.doesNotThrow(() => planReplyCards(null as unknown as string))
  assert.doesNotThrow(() => planReplyCards('text', { maxBytes: -1, maxTables: 0, maxElementChars: 0 }))
  assert.equal(REPLY_CARD_MAX_ELEMENT_CHARS, 3_800)
  const card = planReplyCards('\n\n- **第一条** 内容').cards[0]!
  assert.equal((card as { config: { summary: { content: string } } }).config.summary.content, '第一条 内容')
})
