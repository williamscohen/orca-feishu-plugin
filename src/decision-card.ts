// Feishu v1 decision cards and the in-memory card -> item mapping.
//
// Every value rendered here is untrusted (item titles, context, questions and
// option labels come from Orca items that a bot wrote) and is rendered as
// `plain_text` after `sanitizeCliText(redactSecrets(...))`, so Markdown, links
// and credential-shaped strings cannot style or leak through the card.
import { sanitizeCliText } from './cli'
import { redactSecrets } from './progress'
import type { OrcaItemAskOption } from './item-format'

/** Buttons rendered at most; further options need text or `/answer`. */
export const MAX_DECISION_OPTIONS = 6
/** Tracked cards kept in memory at once. */
export const MAX_TRACKED_CARDS = 100

export interface TrackedDecisionCard {
  itemNumber: number
  botName: string
  chatId: string
  askEventId: string
  options: OrcaItemAskOption[]
  title: string
  createdAt: number
}

/** Bounded insertion-ordered map of sent decision cards. */
export class DecisionCardRegistry {
  private readonly cards = new Map<string, TrackedDecisionCard>()

  remember(messageId: string, record: TrackedDecisionCard): void {
    if (!messageId) return
    if (this.cards.has(messageId)) this.cards.delete(messageId)
    while (this.cards.size >= MAX_TRACKED_CARDS) {
      const oldest = this.cards.keys().next()
      if (oldest.done) break
      this.cards.delete(oldest.value)
    }
    this.cards.set(messageId, record)
  }

  get(messageId: string): TrackedDecisionCard | null {
    return this.cards.get(messageId) ?? null
  }

  /** Every card still showing this question, oldest first. */
  findByItem(itemNumber: number, askEventId: string): Array<[string, TrackedDecisionCard]> {
    const out: Array<[string, TrackedDecisionCard]> = []
    for (const [messageId, record] of this.cards) {
      if (record.itemNumber === itemNumber && record.askEventId === askEventId) {
        out.push([messageId, record])
      }
    }
    return out
  }

  forget(messageId: string): void {
    this.cards.delete(messageId)
  }

  get size(): number {
    return this.cards.size
  }

  clear(): void {
    this.cards.clear()
  }
}

/** One card line: CLI noise, control characters and secrets removed, bounded. */
function cardText(value: string | null | undefined, maxLength: number): string {
  if (!value) return ''
  return sanitizeCliText(redactSecrets(value), maxLength)
}

export interface DecisionCardInput {
  profileId: string
  itemNumber: number
  botName: string
  title: string
  context: string
  prompt: string
  options: readonly OrcaItemAskOption[]
  recommended: number | null
  /** Number of questions in the ask; >1 means the card shows only the first. */
  questionCount?: number
  /** True when the question allows multiple selections (`multi: true`). */
  multiSelect?: boolean
}

const FOOTER_WITH_OPTIONS =
  '点击按钮答复，或引用此卡片回复文字，或私聊发送 /answer <编号> <内容>'
const FOOTER_TEXT_ONLY = '引用此卡片回复文字，或私聊发送 /answer <编号> <内容>'

function answerButton(
  input: DecisionCardInput,
  askEventId: string,
  option: OrcaItemAskOption,
  index: number
): object {
  return {
    tag: 'button',
    text: { tag: 'plain_text', content: cardText(option.label, 60) || `选项 ${index + 1}` },
    // Only an opaque reference travels in the callback. The real option text
    // is re-read with `showItem` before anything is sent to the bot, so a
    // forged callback value can never become an answer.
    type: input.recommended === index ? 'primary' : 'default',
    // Order matters: `@larksuite/channel` keys card-action dedupe on
    // `JSON.stringify(value).slice(0, 128)`. `optionIndex`, `itemNumber` and
    // `askEventId` are short and come first, so two buttons can never collapse
    // onto one dedupe key even when `profileId` (48) and `botName` (60) are maxed.
    value: {
      kind: 'orca_item_answer',
      optionIndex: index,
      itemNumber: input.itemNumber,
      askEventId,
      profileId: input.profileId,
      botName: input.botName
    }
  }
}

/** Builds the "Needs you" card. `askEventId` is filled by the caller below. */
export function buildDecisionCard(input: DecisionCardInput & { askEventId: string }): object {
  const elements: object[] = [
    {
      tag: 'div',
      text: {
        tag: 'plain_text',
        content: `编号：#${input.itemNumber}\nBot：${cardText(input.botName, 60) || '（未命名）'}\n标题：${
          cardText(input.title, 120) || '（无标题）'
        }`
      }
    }
  ]
  const context = cardText(input.context, 600)
  if (context) {
    elements.push({ tag: 'div', text: { tag: 'plain_text', content: `上下文：${context}` } })
  }
  const prompt = cardText(input.prompt, 200)
  if (prompt) {
    elements.push({ tag: 'div', text: { tag: 'plain_text', content: `问题：${prompt}` } })
  }

  // Never truncate silently: a multi-question ask shows only its first
  // question, and a multi-select question cannot be answered by one button.
  const questionCount = input.questionCount ?? 1
  if (questionCount > 1) {
    elements.push({
      tag: 'note',
      elements: [
        {
          tag: 'plain_text',
          content: `该事项包含 ${questionCount} 个问题；卡片只显示第 1 个问题，其余请在 Orca 中查看或引用卡片回复文字。`
        }
      ]
    })
  }
  if (input.multiSelect === true) {
    elements.push({
      tag: 'note',
      elements: [
        {
          tag: 'plain_text',
          content:
            '该问题支持多选；请引用此卡片回复所选内容，或发送 /answer <编号> <内容>（多个选项用顿号分隔）。'
        }
      ]
    })
  }

  const options = input.options.slice(0, MAX_DECISION_OPTIONS)
  if (options.length > 0) {
    elements.push({
      tag: 'action',
      actions: options.map((option, index) =>
        answerButton(input, input.askEventId, option, index)
      )
    })
    if (input.options.length > options.length) {
      elements.push({
        tag: 'note',
        elements: [
          {
            tag: 'plain_text',
            content: `还有 ${input.options.length - options.length} 个选项，未在卡片中显示。`
          }
        ]
      })
    }
  }

  elements.push({
    tag: 'note',
    elements: [
      {
        tag: 'plain_text',
        content: options.length > 0 ? FOOTER_WITH_OPTIONS : FOOTER_TEXT_ONLY
      }
    ]
  })

  return {
    config: { wide_screen_mode: true },
    header: {
      template: 'orange',
      title: { tag: 'plain_text', content: `🙋 Needs you · #${input.itemNumber}` }
    },
    elements
  }
}

export interface AnsweredDecisionCardInput {
  itemNumber: number
  botName: string
  title: string
  answer: string
}

/** The green terminal state: no buttons, the selected answer in plain text. */
export function buildAnsweredDecisionCard(input: AnsweredDecisionCardInput): object {
  return {
    config: { wide_screen_mode: true },
    header: {
      template: 'green',
      title: { tag: 'plain_text', content: `✅ 已回复 · #${input.itemNumber}` }
    },
    elements: [
      {
        tag: 'div',
        text: {
          tag: 'plain_text',
          content: `Bot：${cardText(input.botName, 60) || '（未命名）'}\n事项：${
            cardText(input.title, 120) || '（无标题）'
          }\n答复：${cardText(input.answer, 300) || '（空）'}`
        }
      },
      {
        tag: 'note',
        elements: [{ tag: 'plain_text', content: '已通过飞书完成答复。' }]
      }
    ]
  }
}
