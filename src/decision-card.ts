// Feishu Card 2.0 decision cards and the in-memory card -> item mapping.
//
// `Needs you` cards render as Card 2.0 with the metadata, prompt and buttons
// outside the fold and long context inside a collapsed panel. The answered
// state is also Card 2.0, with a legacy Card 1.0 receipt as a fallback for
// cards created before this upgrade.
//
// Every value rendered here is untrusted (item titles, context, questions and
// option labels come from Orca items that a bot wrote) and is rendered as
// `plain_text` after `sanitizeCliText(redactSecrets(...))`, so Markdown, links
// and credential-shaped strings cannot style or leak through the card.
import { randomUUID } from 'node:crypto'
import { sanitizeCliText } from './cli'
import { decisionCardsKeyForProfile, DEFAULT_PROFILE_ID } from './config'
import type { JsonStorage } from './mapping'
import { redactSecrets } from './progress'
import { isReservedObjectKey } from './route'
import type { OrcaItemAskOption } from './item-format'

/** Buttons rendered at most; further options need text or `/answer`. */
export const MAX_DECISION_OPTIONS = 6
/** Tracked cards kept in memory and in local storage at once. */
export const MAX_TRACKED_CARDS = 100

/**
 * The durable metadata kept for one sent card. Only references needed to open
 * or update the card are persisted: never option labels, prompts,
 * contexts, message bodies or attachment paths.
 */
export interface PersistedDecisionCard {
  itemNumber: number
  /** From the local item owner. Old cards did not have an open action. */
  botId?: string
  botName: string
  chatId: string
  askEventId: string
  title: string
  createdAt: number
}

export interface TrackedDecisionCard extends PersistedDecisionCard {
  /** Re-render a sent card in memory. Its contents must never enter storage. */
  render?: () => object
  /** In-memory only; never written to storage. */
  options?: OrcaItemAskOption[]
  /** In-memory only; never written to storage. */
  profileId?: string
  /** In-memory only: this record renders a blue relay receipt, not a pending card. */
  receipt?: 'relayed'
}

const MAX_PERSISTED_TITLE_LENGTH = 120
const MAX_PERSISTED_BOT_NAME_LENGTH = 80
const MAX_PERSISTED_ID_LENGTH = 120

/** Persisted titles stay single-line, redacted and bounded even for old rows. */
function sanitizePersistedTitle(value: string): string {
  return sanitizeCliText(redactSecrets(value), MAX_PERSISTED_TITLE_LENGTH)
}

/** IDs are untrusted storage input: strip controls/bidi noise and cap length. */
function sanitizePersistedId(value: string, maxLength: number): string {
  return sanitizeCliText(value, maxLength)
}

const BOT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

/** A bot id is stored only when it matches the same rule used on read. */
function validBotId(value: unknown): string | undefined {
  return typeof value === 'string' && BOT_ID_PATTERN.test(value) ? value : undefined
}

function readPersistedDecisionCard(value: unknown): PersistedDecisionCard | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (
    typeof record.itemNumber !== 'number' ||
    !Number.isInteger(record.itemNumber) ||
    record.itemNumber <= 0 ||
    typeof record.botName !== 'string' ||
    typeof record.chatId !== 'string' ||
    typeof record.askEventId !== 'string' ||
    record.askEventId === '' ||
    typeof record.title !== 'string' ||
    typeof record.createdAt !== 'number' ||
    !Number.isFinite(record.createdAt)
  ) {
    return null
  }
  const askEventId = sanitizePersistedId(record.askEventId, MAX_PERSISTED_ID_LENGTH)
  if (!askEventId) return null
  const botId = validBotId(record.botId)
  return {
    itemNumber: record.itemNumber,
    ...(botId ? { botId } : {}),
    botName: sanitizePersistedId(record.botName, MAX_PERSISTED_BOT_NAME_LENGTH),
    chatId: sanitizePersistedId(record.chatId, MAX_PERSISTED_ID_LENGTH),
    askEventId,
    title: sanitizePersistedTitle(record.title),
    createdAt: record.createdAt
  }
}

function persistedRecordOf(record: TrackedDecisionCard): PersistedDecisionCard {
  const botId = validBotId(record.botId)
  return {
    itemNumber: record.itemNumber,
    ...(botId ? { botId } : {}),
    botName: sanitizePersistedId(record.botName, MAX_PERSISTED_BOT_NAME_LENGTH),
    chatId: sanitizePersistedId(record.chatId, MAX_PERSISTED_ID_LENGTH),
    askEventId: sanitizePersistedId(record.askEventId, MAX_PERSISTED_ID_LENGTH),
    title: sanitizePersistedTitle(record.title),
    createdAt: record.createdAt
  }
}

function normalizeDecisionCards(raw: unknown): Map<string, PersistedDecisionCard> {
  const cards = new Map<string, PersistedDecisionCard>()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return cards
  for (const [messageId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!messageId || isReservedObjectKey(messageId)) continue
    const record = readPersistedDecisionCard(value)
    if (!record) continue
    cards.delete(messageId)
    while (cards.size >= MAX_TRACKED_CARDS) {
      const oldest = cards.keys().next()
      if (oldest.done) break
      cards.delete(oldest.value)
    }
    cards.set(messageId, record)
  }
  return cards
}

/**
 * Bounded insertion-ordered map of sent decision cards. When a `storage` is
 * supplied, metadata is read on `load()` and each change is persisted through
 * a serialized write chain so a worker restart can still update all cards
 * for the same round on a quoted reply.
 */
export class DecisionCardRegistry {
  private cards = new Map<string, TrackedDecisionCard>()
  private loaded = false
  private loading: Promise<void> | null = null
  private writeChain: Promise<void> = Promise.resolve()
  /** Set synchronously when the owning profile is deleted. */
  private retired = false

  constructor(
    private readonly storage?: JsonStorage,
    readonly profileId: string = DEFAULT_PROFILE_ID
  ) {}

  get key(): string {
    return decisionCardsKeyForProfile(this.profileId)
  }

  /** Permanently disables persistence for this registry; its instance is being deleted. */
  retire(): void {
    this.retired = true
  }

  /** Loads persisted card metadata once; storage failures degrade to an empty map. */
  async load(): Promise<void> {
    if (this.loaded) return
    if (!this.loading) {
      this.loading = (async () => {
        if (!this.storage) {
          this.loading = null
          this.loaded = true
          return
        }
        let persisted = new Map<string, PersistedDecisionCard>()
        try {
          persisted = normalizeDecisionCards(await this.storage.get(this.key))
        } catch {
          persisted = new Map()
        }
        // A delete can commit while the read is in flight. Remembering it is
        // pointless for a discarded instance and could race a same-id rebuild.
        if (this.retired) {
          this.cards.clear()
          this.loaded = true
          this.loading = null
          return
        }
        // Keep any cards remembered before load completed, overlaying them on
        // the persisted snapshot in their original insertion order.
        const pending = [...this.cards.entries()]
        this.cards = persisted
        for (const [messageId, record] of pending) this.rememberInMemory(messageId, record)
        this.loaded = true
        this.loading = null
      })()
    }
    await this.loading
  }

  private rememberInMemory(messageId: string, record: TrackedDecisionCard): void {
    if (!messageId) return
    if (this.cards.has(messageId)) this.cards.delete(messageId)
    while (this.cards.size >= MAX_TRACKED_CARDS) {
      const oldest = this.cards.keys().next()
      if (oldest.done) break
      this.cards.delete(oldest.value)
    }
    this.cards.set(messageId, record)
  }

  private enqueuePersist(deleteMessageId?: string): Promise<void> {
    if (!this.storage) return Promise.resolve()
    const run = async (): Promise<void> => {
      if (this.retired) return
      await this.load()
      if (this.retired) return
      // A forget before the first load could see an empty in-memory map while
      // storage still holds the card; delete it after loading, then write.
      if (deleteMessageId !== undefined) this.cards.delete(deleteMessageId)
      const snapshot = Object.fromEntries(
        [...this.cards.entries()].map(([messageId, record]) => [
          messageId,
          persistedRecordOf(record)
        ])
      )
      await this.storage!.set(this.key, snapshot)
    }
    const next = this.writeChain.then(run, run)
    // Keep the chain settled so one failed save never blocks later updates;
    // the caller still receives its own rejection through `next`.
    this.writeChain = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  remember(messageId: string, record: TrackedDecisionCard): Promise<void> {
    if (!messageId || this.retired || isReservedObjectKey(messageId)) return Promise.resolve()
    const botId = validBotId(record.botId)
    const entry: TrackedDecisionCard = {
      itemNumber: record.itemNumber,
      ...(botId ? { botId } : {}),
      botName: sanitizePersistedId(record.botName, MAX_PERSISTED_BOT_NAME_LENGTH),
      chatId: sanitizePersistedId(record.chatId, MAX_PERSISTED_ID_LENGTH),
      askEventId: sanitizePersistedId(record.askEventId, MAX_PERSISTED_ID_LENGTH),
      title: sanitizePersistedTitle(record.title),
      createdAt: record.createdAt,
      ...(record.render ? { render: record.render } : {}),
      ...(record.options ? { options: record.options } : {}),
      ...(typeof record.profileId === 'string' && record.profileId !== ''
        ? { profileId: record.profileId }
        : {}),
      ...(record.receipt === 'relayed' ? { receipt: 'relayed' as const } : {})
    }
    this.rememberInMemory(messageId, entry)
    return this.enqueuePersist()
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

  forget(messageId: string): Promise<void> {
    if (!messageId || isReservedObjectKey(messageId)) return Promise.resolve()
    if (this.retired) {
      this.cards.delete(messageId)
      return Promise.resolve()
    }
    if (this.storage && !this.loaded) return this.enqueuePersist(messageId)
    const existed = this.cards.delete(messageId)
    if (!existed) return Promise.resolve()
    return this.enqueuePersist()
  }

  get size(): number {
    return this.cards.size
  }

  /** Drops only the in-memory view; the storage key is removed by profile delete. */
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
/** Feishu does not return form drafts on a non-submit button callback. */
const OPEN_REFRESH_NOTE =
  '点击「在 Orca 中打开」会刷新卡片，并重置未提交的多选勾选与上下文折叠状态。'
/** Context longer than this many characters (or lines) folds into a panel. */
const CONTEXT_FOLD_CHARS = 160
const CONTEXT_FOLD_LINES = 3

/** A Card 2.0 `div` whose body is untrusted plain text (never Markdown). */
function plainDiv(content: string): object {
  return { tag: 'div', text: { tag: 'plain_text', content } }
}

/** A Card 2.0 markdown element used for fixed, trusted copy only. */
function notationMarkdown(content: string): object {
  return { tag: 'markdown', content, text_size: 'notation' }
}

/** A folded, collapsed panel for long untrusted context. */
function contextPanel(context: string, chars: number): object {
  return {
    tag: 'collapsible_panel',
    expanded: false,
    border: { color: 'grey', corner_radius: '5px' },
    vertical_spacing: '8px',
    padding: '8px 12px 8px 12px',
    header: {
      title: { tag: 'plain_text', content: `查看上下文详情（约 ${chars} 字）` },
      vertical_align: 'center',
      icon: {
        tag: 'standard_icon',
        token: 'down-small-ccm_outlined',
        size: '16px 16px'
      },
      icon_position: 'right',
      icon_expanded_angle: -180
    },
    elements: [plainDiv(`上下文：${context}`)]
  }
}

function multiSelectForm(input: DecisionCardInput, options: readonly OrcaItemAskOption[]): object {
  const elements: object[] = []
  for (const [index, option] of options.entries()) {
    const label = cardText(option.label, 60) || `选项 ${index + 1}`
    const text = input.recommended === index ? `${label}（推荐）` : label
    elements.push({
      tag: 'checker',
      name: `fb_opt_${index}`,
      checked: false,
      text: { tag: 'plain_text', content: text }
    })
  }
  elements.push({
    tag: 'button',
    name: 'fb_ask_submit',
    text: { tag: 'plain_text', content: '提交所选' },
    type: 'primary',
    form_action_type: 'submit'
  })
  return {
    tag: 'form',
    name: 'fb_ask_form',
    elements
  }
}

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
    // Card 2.0 callback shape. Order matters: `@larksuite/channel` keys
    // card-action dedupe on `JSON.stringify(value).slice(0, 128)`.
    // `optionIndex`, `itemNumber` and `askEventId` are short and come first,
    // so two buttons can never collapse onto one dedupe key even when
    // `profileId` (48) and `botName` (60) are maxed.
    behaviors: [
      {
        type: 'callback',
        value: {
          kind: 'orca_item_answer',
          optionIndex: index,
          itemNumber: input.itemNumber,
          askEventId,
          profileId: input.profileId,
          botName: input.botName
        }
      }
    ]
  }
}

/** The local open action; its nonce rotates every time the card is re-rendered. */
function openButton(itemNumber: number, askEventId: string, profileId: string): object {
  return {
    tag: 'button',
    type: 'default',
    text: { tag: 'plain_text', content: '在 Orca 中打开' },
    behaviors: [{
      type: 'callback',
      value: {
        kind: 'orca_item_open',
        nonce: randomUUID(),
        itemNumber,
        askEventId,
        profileId
      }
    }]
  }
}

/**
 * Builds the "Needs you" Card 2.0 message. Metadata, the prompt and every
 * option button stay outside the fold so a phone shows them on one screen; only
 * long context collapses into a panel. `askEventId` is filled by the caller.
 */
export function buildDecisionCard(input: DecisionCardInput & { askEventId: string }): object {
  return prepareDecisionCard(input)()
}

// Retain only the rendered elements. Each navigation refreshes the open
// action's dedupe key without changing the identity of any answer button.
export function prepareDecisionCard(input: DecisionCardInput & { askEventId: string }): () => object {
  const elements: object[] = [
    plainDiv(
      `编号：#${input.itemNumber}\nBot：${cardText(input.botName, 60) || '（未命名）'}\n标题：${
        cardText(input.title, 120) || '（无标题）'
      }`
    )
  ]
  const context = cardText(input.context, 600)
  let folded = false
  if (context) {
    // Count lines from the raw context: `cardText` collapses whitespace to one
    // line, so the sanitized copy cannot reveal a multi-line context.
    const lineCount = String(input.context ?? '').split(/\r\n?|\n/).length
    if (context.length > CONTEXT_FOLD_CHARS || lineCount > CONTEXT_FOLD_LINES) {
      elements.push(contextPanel(context, context.length))
      folded = true
    } else {
      elements.push(plainDiv(`上下文：${context}`))
    }
  }
  const prompt = cardText(input.prompt, 200)
  if (prompt) {
    elements.push(plainDiv(`问题：${prompt}`))
  }

  // Never truncate silently: a multi-question ask shows only its first
  // question, and a multi-select question cannot be answered by one button.
  const questionCount = input.questionCount ?? 1
  if (questionCount > 1) {
    elements.push(
      notationMarkdown(
        `该事项包含 ${questionCount} 个问题；卡片只显示第 1 个问题，其余请在 Orca 中查看或引用卡片回复文字。`
      )
    )
  }
  if (input.multiSelect === true) {
    elements.push(
      notationMarkdown(
        '该问题支持多选；请引用此卡片回复所选内容，或发送 /answer <编号> <内容>（多个选项用顿号分隔）。'
      )
    )
  }

  // Multi-select asks with up to six options use a non-folded Card 2.0 form:
  // one checker per option plus a submit button. The callback carries only
  // opaque option indexes; labels are re-read from Orca on submit.
  const options = input.options.slice(0, MAX_DECISION_OPTIONS)
  let hasForm = false
  if (input.multiSelect === true && options.length >= 1 && options.length <= MAX_DECISION_OPTIONS) {
    elements.push(multiSelectForm(input, options))
    hasForm = true
  } else {
    // A Card 2.0 button is a direct body element; the v1 `action` container is
    // gone. Duplicate option labels are kept as-is: each button still carries its
    // own index, so a repeated label is unambiguous.
    for (const [index, option] of options.entries()) {
      elements.push(answerButton(input, input.askEventId, option, index))
    }
  }
  if (input.options.length > options.length) {
    elements.push(
      notationMarkdown(`还有 ${input.options.length - options.length} 个选项，未在卡片中显示。`)
    )
  }

  const { itemNumber, askEventId, profileId } = input
  const footer = notationMarkdown(options.length > 0 ? FOOTER_WITH_OPTIONS : FOOTER_TEXT_ONLY)
  return () => makeCard2('orange', `🙋 Needs you · #${itemNumber}`, [
    ...elements,
    openButton(itemNumber, askEventId, profileId),
    ...(folded || hasForm ? [notationMarkdown(OPEN_REFRESH_NOTE)] : []),
    footer
  ])
}

export interface AnsweredDecisionCardInput {
  itemNumber: number
  botName: string
  title: string
  answer: string
  forwarded?: boolean
  /** The item's chat record is confirmed gone; `--item` lands in Home Chat. */
  chatGone?: boolean
  /** Local metadata used to render the receipt's open button (never persisted here). */
  botId?: string
  askEventId?: string
  profileId?: string
}

function makeCard2(template: 'orange' | 'green' | 'blue', title: string, elements: object[]): object {
  return {
    schema: '2.0',
    config: {
      width_mode: 'fill',
      update_multi: true,
      summary: { content: title }
    },
    header: {
      template,
      title: { tag: 'plain_text', content: title }
    },
    body: {
      direction: 'vertical',
      padding: '12px 12px 12px 12px',
      elements
    }
  }
}

function receipt(input: AnsweredDecisionCardInput) {
  if (!input.forwarded) {
    return {
      template: 'green' as const,
      title: `✅ 已回复 · #${input.itemNumber}`,
      note: '已通过飞书完成答复。'
    }
  }
  const destination = input.chatGone
    ? '原群组会话已不可达，消息将由所属 Bot 的首页会话（Home Chat）接收'
    : '原群组会话可达时由群组处理，若已关闭或不可达则由所属 Bot 的首页会话（Home Chat）接收'
  return {
    template: 'blue' as const,
    title: `已转交 · #${input.itemNumber}`,
    note: `已交给所属 Bot 转送；${destination}。如仍未处理，可稍后再次发送 /answer 或引用本卡片重试。`
  }
}

/** A group relay is only queued, not proof the originating chat processed it. */
export function buildAnsweredDecisionCard(input: AnsweredDecisionCardInput): object {
  const { template, title, note } = receipt(input)
  return makeCard2(template, title, [
    plainDiv(
      `Bot：${cardText(input.botName, 60) || '（未命名）'}\n事项：${
        cardText(input.title, 120) || '（无标题）'
      }\n答复：${cardText(input.answer, 300) || '（空）'}`
    ),
    ...(input.forwarded && input.askEventId && input.profileId
      ? [openButton(input.itemNumber, input.askEventId, input.profileId)]
      : []),
    notationMarkdown(note)
  ])
}

/**
 * The pre-0.5.0 Card 1.0 receipt. `ItemAnswerService` retries this once when
 * patching a card that was created before the Card 2.0 upgrade (the platform
 * rejects a version mismatch), so an older card still shows the receipt.
 */
export function buildLegacyAnsweredDecisionCard(input: AnsweredDecisionCardInput): object {
  const { template, title, note } = receipt(input)
  return {
    config: { wide_screen_mode: true },
    header: {
      template,
      title: { tag: 'plain_text', content: title }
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
        elements: [{ tag: 'plain_text', content: note }]
      }
    ]
  }
}
