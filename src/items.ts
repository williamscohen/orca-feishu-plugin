// Orca `Needs you` items: the explicit-owner privacy gate, the bounded per-app
// dedupe history and the answer service used by both the card-button callback
// and the text fallbacks.
//
// This module has no timers and no dependency on `src/cli.ts`: `src/main.ts`
// owns the 20 s polling loop, and the parsers live in `src/item-format.ts`.
import { DEFAULT_PROFILE_ID, pushedItemsKeyForProfile } from './config'
import type { JsonStorage } from './mapping'
import {
  buildAnsweredDecisionCard,
  type DecisionCardRegistry,
  type TrackedDecisionCard
} from './decision-card'
import { isNeedsYou, type OrcaItem, type OrcaItemAsk, type OrcaItemDetail } from './item-format'
import { collapseInlineUnrenderable } from './text'
import { truncateUtf16 } from './chunk'

export type {
  OrcaItem,
  OrcaItemAsk,
  OrcaItemAskOption,
  OrcaItemChat,
  OrcaItemDetail,
  OrcaItemOwner
} from './item-format'
export {
  extractPendingAsk,
  isNeedsYou,
  normalizeItemStatus,
  parseItemDetailResult,
  parseItemListResult
} from './item-format'

/** How many pushed `"<itemNumber>:<askEventId>"` entries one app keeps. */
export const PUSHED_ITEMS_MAX = 100
/** Only this many explicitly allowlisted owner DMs receive decision cards. */
export const MAX_ITEM_DM_TARGETS = 3
/** How often the worker looks for new `Needs you` items. */
export const ITEM_POLL_INTERVAL_MS = 20_000

/**
 * The owner DMs a decision card may go to. Only *explicit* `ou_` entries count:
 * a wildcard (`'*'`) or a non-`ou_` id never receives a card, so a misconfigured
 * allowlist can never push item text to a stranger. De-duplicated, max three.
 */
export function explicitDmTargets(
  dmAllowlist: readonly string[],
  max = MAX_ITEM_DM_TARGETS
): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of dmAllowlist) {
    const id = raw.trim()
    if (!id.startsWith('ou_') || seen.has(id)) continue
    seen.add(id)
    out.push(id)
    if (out.length >= max) break
  }
  return out
}

/** True when `openId` is one of the explicitly allowlisted `ou_` targets. */
export function isExplicitDmTarget(dmAllowlist: readonly string[], openId: unknown): boolean {
  if (typeof openId !== 'string') return false
  const id = openId.trim()
  if (!id.startsWith('ou_')) return false
  return dmAllowlist.some((entry) => entry.trim() === id)
}

/** The configured bots of one app: the primary first, then routable names. */
export function configuredBots(profile: {
  botName: string
  routableBots: readonly string[]
}): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of [profile.botName, ...profile.routableBots]) {
    const name = raw.trim()
    if (!name || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    out.push(name)
  }
  return out
}

/** The dedupe key of one question round. */
export function itemPushKey(itemNumber: number, askEventId: string): string {
  return `${itemNumber}:${askEventId}`
}

/** Keeps only well-formed, unique keys and the newest `PUSHED_ITEMS_MAX`. */
export function normalizePushedItems(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const value of raw) {
    if (typeof value !== 'string') continue
    const key = value.trim()
    if (!/^\d+:.+$/.test(key) || seen.has(key)) continue
    seen.add(key)
    out.push(key)
  }
  return out.slice(-PUSHED_ITEMS_MAX)
}

/**
 * The bounded, persisted answer history for one app. It starts loaded lazily so
 * a worker that never sees an item never reads the key.
 */
export class PushedItemsTracker {
  private items: string[] = []
  private loaded = false
  private loading: Promise<void> | null = null

  constructor(
    private readonly storage: JsonStorage,
    readonly profileId: string = DEFAULT_PROFILE_ID
  ) {}

  get key(): string {
    return pushedItemsKeyForProfile(this.profileId)
  }

  get entries(): readonly string[] {
    return this.items
  }

  async load(): Promise<void> {
    if (this.loaded) return
    if (!this.loading) {
      this.loading = (async () => {
        try {
          this.items = normalizePushedItems(await this.storage.get(this.key))
        } catch {
          this.items = []
        }
        this.loaded = true
        this.loading = null
      })()
    }
    await this.loading
  }

  has(key: string): boolean {
    return this.items.includes(key)
  }

  /** Appends new keys and persists the bounded list. No-op when nothing is new. */
  async remember(keys: readonly string[]): Promise<void> {
    await this.load()
    let changed = false
    for (const raw of keys) {
      const key = raw.trim()
      if (!/^\d+:.+$/.test(key) || this.items.includes(key)) continue
      this.items.push(key)
      changed = true
    }
    if (!changed) return
    if (this.items.length > PUSHED_ITEMS_MAX) {
      this.items = this.items.slice(-PUSHED_ITEMS_MAX)
    }
    await this.storage.set(this.key, [...this.items])
  }
}

export interface ItemAnswerResult {
  ok: boolean
  message: string
}

export interface ItemAnswerDeps {
  showItem(itemNumber: number): Promise<OrcaItemDetail | null>
  sendHandoff(options: { bot: string; chat: string; subject: string; body: string }): Promise<void>
  updateCard(messageId: string, card: object): Promise<void>
  registry: DecisionCardRegistry
  profileId: string
  /** The configured bot names of this app, in configured spelling. */
  allowedBots(): string[]
  log(message: string): void
}

function clean(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return ''
  return truncateUtf16(
    collapseInlineUnrenderable(value).replace(/\s+/g, ' ').trim(),
    maxLength
  ).trim()
}

/** The configured spelling of the bot that owns the item, or null. */
export function owningConfiguredBot(
  item: Pick<OrcaItem, 'owner'>,
  allowedBots: readonly string[]
): string | null {
  const owner = item.owner?.name?.trim()
  if (!owner) return null
  return allowedBots.find((name) => name.toLowerCase() === owner.toLowerCase()) ?? null
}

/**
 * Answers one item's pending question. Every path re-reads the item with
 * `showItem`, so an answer can never target a closed item, another bot's item
 * or an option the item no longer offers.
 */
export class ItemAnswerService {
  constructor(private readonly deps: ItemAnswerDeps) {}

  /** `/answer <n> <text>` and the quoted-card fallback. `1..N` maps to options. */
  async answerByNumber(itemNumber: number, rawText: string): Promise<ItemAnswerResult> {
    return this.answer(itemNumber, { kind: 'text', text: rawText })
  }

  /** A quoted DM reply to a tracked decision card. */
  async answerFromCard(cardMessageId: string, rawText: string): Promise<ItemAnswerResult> {
    const record = this.deps.registry.get(cardMessageId)
    if (!record) return { ok: false, message: '这张卡片已处理，未再次发送答复。' }
    return this.answer(record.itemNumber, {
      kind: 'text',
      text: rawText,
      askEventId: record.askEventId,
      cardMessageId
    })
  }

  /** A button click: the option is re-resolved by `showItem`, never trusted. */
  async answerByOption(input: {
    itemNumber: number
    askEventId: string
    optionIndex: number
    cardMessageId: string
  }): Promise<ItemAnswerResult> {
    return this.answer(input.itemNumber, {
      kind: 'option',
      optionIndex: input.optionIndex,
      askEventId: input.askEventId,
      cardMessageId: input.cardMessageId
    })
  }

  private async answer(
    itemNumber: number,
    input:
      | { kind: 'text'; text: string; askEventId?: string; cardMessageId?: string }
      | { kind: 'option'; optionIndex: number; askEventId: string; cardMessageId: string }
  ): Promise<ItemAnswerResult> {
    if (!Number.isInteger(itemNumber) || itemNumber <= 0) {
      return { ok: false, message: '请提供有效的事项编号。' }
    }
    let detail: OrcaItemDetail | null
    try {
      detail = await this.deps.showItem(itemNumber)
    } catch (error) {
      this.deps.log(
        `读取事项 #${itemNumber} 失败：${error instanceof Error ? error.message : String(error)}`
      )
      return { ok: false, message: '读取事项失败，请稍后重试。' }
    }
    if (!detail) return { ok: false, message: `未找到事项 #${itemNumber}。` }
    const { item, ask } = detail
    if (!isNeedsYou(item)) {
      return { ok: false, message: `事项 #${itemNumber} 当前不是待确认状态，无法答复。` }
    }
    if (!ask) return { ok: false, message: `事项 #${itemNumber} 没有待答复的问题。` }
    const expected = 'askEventId' in input ? input.askEventId : undefined
    if (expected && ask.askEventId !== expected) {
      return { ok: false, message: '这个问题已更新，请重新打开最新卡片。' }
    }
    const bot = owningConfiguredBot(item, this.deps.allowedBots())
    if (!bot) {
      // Never answer an item owned by a bot this app is not configured for.
      return { ok: false, message: '该事项不属于本应用配置的 Bot，已拒绝答复。' }
    }

    let label: string
    if (input.kind === 'option') {
      if (!Number.isInteger(input.optionIndex) || !ask.options[input.optionIndex]) {
        return { ok: false, message: '选项无效，请刷新卡片后重试。' }
      }
      label = ask.options[input.optionIndex].label
    } else {
      const value = clean(input.text, 1500)
      if (!value) return { ok: false, message: '答复内容不能为空。' }
      const ordinal = /^[1-9]\d*$/.test(value) ? Number(value) : 0
      label = ordinal > 0 && ordinal <= ask.options.length ? ask.options[ordinal - 1].label : value
    }

    return this.deliver(item, ask, label, bot, 'cardMessageId' in input ? input.cardMessageId : undefined)
  }

  private async deliver(
    item: OrcaItem,
    ask: OrcaItemAsk,
    label: string,
    bot: string,
    cardMessageId: string | undefined
  ): Promise<ItemAnswerResult> {
    const title = clean(item.title, 120)
    const body = [
      `事项 #${item.number}${title ? `「${title}」` : ''}`,
      ask.prompt ? `问题：${clean(ask.prompt, 200)}` : '',
      `答复：${clean(label, 500)}`
    ]
      .filter(Boolean)
      .join('\n')
    try {
      await this.deps.sendHandoff({
        bot,
        chat: item.chat?.id || 'new',
        subject: `Owner answered item #${item.number}`,
        body
      })
    } catch (error) {
      this.deps.log(`发送答复失败：${error instanceof Error ? error.message : String(error)}`)
      return { ok: false, message: '发送答复失败，请稍后重试。' }
    }

    const records: Array<[string, TrackedDecisionCard]> = cardMessageId
      ? (() => {
          const record = this.deps.registry.get(cardMessageId)
          return record ? [[cardMessageId, record] as [string, TrackedDecisionCard]] : []
        })()
      : this.deps.registry.findByItem(item.number, ask.askEventId)
    for (const [messageId, record] of records) {
      try {
        await this.deps.updateCard(
          messageId,
          buildAnsweredDecisionCard({
            itemNumber: item.number,
            botName: bot,
            title: record.title || title,
            answer: label
          })
        )
      } catch (error) {
        this.deps.log(`更新决策卡失败：${error instanceof Error ? error.message : String(error)}`)
      } finally {
        this.deps.registry.forget(messageId)
      }
    }
    return { ok: true, message: `已回复事项 #${item.number}：${clean(label, 200)}` }
  }
}
