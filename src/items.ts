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
  buildLegacyAnsweredDecisionCard,
  MAX_DECISION_OPTIONS,
  type AnsweredDecisionCardInput,
  type DecisionCardRegistry,
  type TrackedDecisionCard
} from './decision-card'
import { isNeedsYou, type OrcaItem, type OrcaItemAsk, type OrcaItemDetail } from './item-format'
import { collapseInlineUnrenderable } from './text'
import { truncateUtf16 } from './chunk'
import { redactSecrets } from './progress'
import { groupRelay, isGroupSeat } from './item-routing'
import type { LogLevel } from './protocol'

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
 * Answered question rounds remembered in memory per app. It only has to cover
 * the few seconds between an answer and the bot closing the item; 200 rounds
 * is far more than a burst can produce, while staying trivially bounded.
 */
export const MAX_ANSWERED_ROUNDS = 200
/** A relayed round can be retried after this cool-down while it is still `needs_you`. */
export const RELAY_RETRY_COOLDOWN_MS = 60_000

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

/**
 * A cheap fingerprint of one list row. `null` means the row carries neither a
 * version nor a last event id, so the caller must not pre-dedupe it. This only
 * avoids a `showItem` call; the persistent `pushedItems` gate still decides
 * whether a card is sent.
 */
export function itemSnapshotKey(item: Pick<OrcaItem, 'version' | 'lastEventId'>): string | null {
  const version =
    typeof item.version === 'number' && Number.isFinite(item.version) ? item.version : 0
  const event = typeof item.lastEventId === 'string' ? item.lastEventId.trim() : ''
  if (version <= 0 && !event) return null
  return `${version}:${event}`
}

/**
 * True when `name` is one of the app's configured bots. Matching ignores case,
 * exactly like `configuredBots`/`owningConfiguredBot`: Orca items echo the
 * bot's canonical spelling (`Nova`) while the panel may store `nova`, and a
 * case-only difference must not reject a legitimate card click.
 */
export function matchesConfiguredBot(allowedBots: readonly string[], name: unknown): boolean {
  if (typeof name !== 'string') return false
  const target = name.trim().toLowerCase()
  if (!target) return false
  return allowedBots.some((bot) => bot.trim().toLowerCase() === target)
}

/** Everything a decision-card button payload is validated against. */
export interface CardAnswerConfig {
  profileId: string
  dmAllowlist: readonly string[]
  itemCardsEnabled: boolean
  allowedBots: readonly string[]
}

export type CardAnswerParse =
  | { kind: 'ignore' }
  | { kind: 'reject'; toast: 'error' | 'info'; message: string; log?: string }
  | { kind: 'accept'; itemNumber: number; askEventId: string; optionIndex: number }

/**
 * Validates a `cardAction` payload without touching the network. Returning
 * `ignore` lets unrelated cards (other apps, other kinds) pass silently, which
 * is what the channel expects for a card this app does not own.
 */
export function parseCardAnswerAction(
  value: unknown,
  operatorOpenId: unknown,
  config: CardAnswerConfig
): CardAnswerParse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { kind: 'ignore' }
  const payload = value as Record<string, unknown>
  if (payload.kind !== 'orca_item_answer') return { kind: 'ignore' }
  if (!isExplicitDmTarget(config.dmAllowlist, operatorOpenId)) {
    return {
      kind: 'reject',
      toast: 'error',
      message: '无权答复此卡片。',
      log: '已拒绝决策卡操作：操作者不在显式 DM 白名单。'
    }
  }
  if (!config.itemCardsEnabled) {
    return { kind: 'reject', toast: 'info', message: '该应用未开启事项卡片。' }
  }
  if (payload.profileId !== config.profileId) {
    return { kind: 'reject', toast: 'error', message: '应用不匹配，已拒绝。' }
  }
  if (!matchesConfiguredBot(config.allowedBots, payload.botName)) {
    return { kind: 'reject', toast: 'error', message: 'Bot 未在本应用配置中。' }
  }
  const itemNumber = Number(payload.itemNumber)
  const optionIndex = Number(payload.optionIndex)
  const askEventId = typeof payload.askEventId === 'string' ? payload.askEventId.trim() : ''
  if (
    !Number.isInteger(itemNumber) ||
    itemNumber <= 0 ||
    !Number.isInteger(optionIndex) ||
    optionIndex < 0 ||
    !askEventId
  ) {
    return { kind: 'reject', toast: 'error', message: '卡片参数无效。' }
  }
  return { kind: 'accept', itemNumber, askEventId, optionIndex }
}

/** A Card 2.0 form value is an object of named checkers; only checked `fb_opt_*` count. */
export function parseMultiSelectFormValue(formValue: unknown): number[] | null {
  if (formValue === null || formValue === undefined) return []
  if (typeof formValue !== 'object' || Array.isArray(formValue)) return null
  const record = formValue as Record<string, unknown>
  const selected = new Set<number>()
  for (const [key, raw] of Object.entries(record)) {
    const match = /^fb_opt_(\d+)$/.exec(key)
    if (!match) continue
    const index = Number(match[1])
    if (!Number.isInteger(index) || index < 0 || index > MAX_DECISION_OPTIONS - 1) continue
    let checked = false
    if (raw === true || raw === 1) checked = true
    else if (typeof raw === 'string' && /^(true|1|on|yes|checked)$/i.test(raw.trim())) checked = true
    else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      checked = (raw as Record<string, unknown>).checked === true
    }
    if (checked) selected.add(index)
  }
  return [...selected].sort((a, b) => a - b)
}

export type CardMultiSelectParse =
  | { kind: 'ignore' }
  | { kind: 'reject'; toast: 'error' | 'info'; message: string; log?: string }
  | {
      kind: 'accept'
      itemNumber: number
      askEventId: string
      optionIndices: number[]
      cardMessageId: string
    }

/**
 * Validates a multi-select Card 2.0 form submit. The card registry supplies the
 * item/ask identity by message id, so the callback never trusts client text or
 * an item number. Selected indexes are re-resolved against Orca on submit.
 */
export function parseMultiSelectAction(input: {
  actionName: unknown
  formValue: unknown
  messageId: unknown
  operatorOpenId: unknown
  config: CardAnswerConfig
  registry: DecisionCardRegistry
}): CardMultiSelectParse {
  if (input.actionName !== 'fb_ask_submit') return { kind: 'ignore' }
  if (!isExplicitDmTarget(input.config.dmAllowlist, input.operatorOpenId)) {
    return {
      kind: 'reject',
      toast: 'error',
      message: '无权答复此卡片。',
      log: '已拒绝决策卡多选操作：操作者不在显式 DM 白名单。'
    }
  }
  if (!input.config.itemCardsEnabled) {
    return { kind: 'reject', toast: 'info', message: '该应用未开启事项卡片。' }
  }
  const messageId = typeof input.messageId === 'string' ? input.messageId.trim() : ''
  const record = messageId ? input.registry.get(messageId) : null
  if (!record) {
    return {
      kind: 'reject',
      toast: 'info',
      message: '这张卡片已处理或已过期，请重新打开最新卡片。',
      log: '已拒绝决策卡多选操作：未找到卡片记录。'
    }
  }
  if ((record.profileId ?? input.registry.profileId) !== input.config.profileId) {
    return { kind: 'reject', toast: 'error', message: '应用不匹配，已拒绝。' }
  }
  if (!matchesConfiguredBot(input.config.allowedBots, record.botName)) {
    return { kind: 'reject', toast: 'error', message: 'Bot 未在本应用配置中。' }
  }
  const parsed = parseMultiSelectFormValue(input.formValue)
  if (parsed === null) {
    return { kind: 'reject', toast: 'error', message: '卡片参数无效。' }
  }
  if (parsed.length === 0) {
    return { kind: 'reject', toast: 'info', message: '请至少选择一个选项' }
  }
  return {
    kind: 'accept',
    itemNumber: record.itemNumber,
    askEventId: record.askEventId,
    optionIndices: parsed,
    cardMessageId: messageId
  }
}

/** Feishu in-app urgent request path/params/body for only `urgent_app`. */
export function urgentAppRequest(messageId: string, openId: string): {
  path: { message_id: string }
  params: { user_id_type: 'open_id' }
  data: { user_id_list: string[] }
} {
  return {
    path: { message_id: messageId },
    params: { user_id_type: 'open_id' },
    data: { user_id_list: [openId] }
  }
}

/** Classifies an urgent failure that means the optional urgent scope is unavailable. */
export function isUrgentScopeError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const record = error as Record<string, unknown>
  const code = Number(record.code ?? (record.response as Record<string, unknown> | undefined)?.code)
  if (code === 99991672 || code === 99991679 || code === 99991663) return true
  const message = [
    typeof record.message === 'string' ? record.message : '',
    typeof (record.response as Record<string, unknown> | undefined)?.message === 'string'
      ? String((record.response as Record<string, unknown>).message)
      : ''
  ].join(' ')
  if (/im:message\.urgent/i.test(message)) return true
  if (/\b(?:no permission|permission denied|missing scope|access denied|forbidden|unauthorized)\b/i.test(message)) return true
  if (/权限|未授权/.test(message)) return true
  const data = (record.response as Record<string, unknown> | undefined)?.data
  if (data && typeof data === 'object') {
    const codeText = String((data as Record<string, unknown>).code ?? '')
    if (codeText === '99991672' || codeText === '99991679') return true
  }
  return false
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
  /**
   * Serializes `remember` read-modify-write cycles. Two scans can overlap (a
   * manual poll next to the timer); without this, one failed save could roll
   * `items` back over a newer successful save's keys.
   */
  private writeChain: Promise<void> = Promise.resolve()
  /** Set synchronously when the owning profile is deleted. */
  private retired = false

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

  /** Permanently disables this tracker; its instance is being deleted. */
  retire(): void {
    this.retired = true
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
        // A delete can commit while the storage read is in flight. Remembering
        // it is pointless for a discarded instance and could race a same-id
        // rebuild's fresh tracker, so return an empty view and never persist.
        if (this.retired) this.items = []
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
  remember(keys: readonly string[]): Promise<void> {
    if (this.retired) return Promise.resolve()
    const next = this.writeChain.then(
      () => this.rememberNow(keys),
      () => this.rememberNow(keys)
    )
    // The stored tail always resolves, so one failed save cannot block later
    // cards; the caller still receives its own rejection through `next`.
    this.writeChain = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  private async rememberNow(keys: readonly string[]): Promise<void> {
    if (this.retired) return
    await this.load()
    // The load may have waited on storage while a delete committed. Do not
    // mutate or start a new write for the retired instance.
    if (this.retired) return
    const previous = [...this.items]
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
    if (this.retired) {
      this.items = previous
      return
    }
    try {
      await this.storage.set(this.key, [...this.items])
    } catch (error) {
      // A failed save must not leave the in-memory dedupe marked: the next
      // poll has to retry the card instead of silently losing the item.
      this.items = previous
      throw error
    }
  }
}

export interface ItemAnswerResult {
  ok: boolean
  message: string
  /** The answered card actually applied to the clicked message, when any. */
  answeredCard?: object
}

export interface ItemAnswerDeps {
  showItem(itemNumber: number): Promise<OrcaItemDetail | null>
  sendHandoff(options: { bot: string; chat: string; subject: string; body: string }): Promise<void>
  updateCard(messageId: string, card: object): Promise<void>
  registry: DecisionCardRegistry
  profileId: string
  /** The configured bot names of this app, in configured spelling. */
  allowedBots(): string[]
  /** Failure/degradation logs; `level` defaults to `'info'` when omitted. */
  log(message: string, level?: LogLevel): void
  /** Test seam for the relay cool-down clock; defaults to `Date.now`. */
  now?: () => number
}

type ReceiptCardInput = AnsweredDecisionCardInput & {
  itemNumber: number
  askEventId: string
  profileId: string
  chatId: string
  forwarded: boolean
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
  const rawOwner = item.owner?.name
  if (typeof rawOwner !== 'string') return null
  const owner = rawOwner.trim()
  if (!owner) return null
  return allowedBots.find((name) => name.toLowerCase() === owner.toLowerCase()) ?? null
}

/**
 * Answers one item's pending question. Every path re-reads the item with
 * `showItem`, so an answer can never target a closed item, another bot's item
 * or an option the item no longer offers.
 *
 * One long-lived instance per app shares a strict `(itemNumber, askEventId)`
 * idempotence gate across all three entry points (card button, quoted card and
 * `/answer`): the bot needs seconds to close the item, and during that window
 * `showItem` still reports `needs_you`, so a second channel must not send a
 * second handoff. `inFlight` rejects a concurrent attempt; `answered` rejects
 * one that arrives after a successful handoff.
 */
export class ItemAnswerService {
  /** Question rounds with a handoff request currently being sent. */
  private readonly inFlight = new Set<string>()
  /** Question rounds answered by this app (not merely relayed), oldest first. */
  private readonly answered = new Set<string>()
  /** Question rounds relayed to the owning bot; key -> last relay time (ms). */
  private readonly relayed = new Map<string, number>()

  constructor(private readonly deps: ItemAnswerDeps) {}

  /** Drops all idempotence state; called when the app is deleted or the worker stops. */
  dispose(): void {
    this.inFlight.clear()
    this.answered.clear()
    this.relayed.clear()
  }

  /**
   * True once this question round has an answer being sent or answered by this
   * app. A group relay is tracked separately: the owning bot may not have
   * acted yet, so it must not permanently suppress timeout reminders.
   */
  hasAnswerAttempt(itemNumber: number, askEventId: string): boolean {
    const key = itemPushKey(itemNumber, askEventId)
    return this.inFlight.has(key) || this.answered.has(key)
  }

  /** True once this round's answer was relayed to the owning bot. */
  hasRelayed(itemNumber: number, askEventId: string): boolean {
    return this.relayed.has(itemPushKey(itemNumber, askEventId))
  }

  /** When this round was last relayed, or null. */
  relayedAt(itemNumber: number, askEventId: string): number | null {
    return this.relayed.get(itemPushKey(itemNumber, askEventId)) ?? null
  }

  private now(): number {
    try {
      const value = this.deps.now ? this.deps.now() : Date.now()
      return Number.isFinite(value) ? value : Date.now()
    } catch {
      return Date.now()
    }
  }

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

  /**
   * A button click: the option is re-resolved by `showItem`, never trusted.
   * `deferClickedCardUpdate` is supplied by the 2.2 s callback budget so the
   * clicked card is returned raw for an immediate in-place update instead of
   * waiting on the serial `updateCard` call; other same-round cards still
   * update asynchronously.
   */
  async answerByOption(input: {
    itemNumber: number
    askEventId: string
    optionIndex: number
    cardMessageId: string
    deferClickedCardUpdate?: () => boolean
  }): Promise<ItemAnswerResult> {
    return this.answer(input.itemNumber, {
      kind: 'option',
      optionIndex: input.optionIndex,
      askEventId: input.askEventId,
      cardMessageId: input.cardMessageId,
      ...(input.deferClickedCardUpdate
        ? { deferClickedCardUpdate: input.deferClickedCardUpdate }
        : {})
    })
  }

  /**
   * A multi-select form submit: selected indexes are re-read from Orca and the
   * real option labels are joined with `、`; client labels are never trusted.
   */
  async answerByOptions(input: {
    itemNumber: number
    askEventId: string
    optionIndices: number[]
    cardMessageId: string
    deferClickedCardUpdate?: () => boolean
  }): Promise<ItemAnswerResult> {
    return this.answer(input.itemNumber, {
      kind: 'options',
      optionIndices: input.optionIndices,
      askEventId: input.askEventId,
      cardMessageId: input.cardMessageId,
      ...(input.deferClickedCardUpdate
        ? { deferClickedCardUpdate: input.deferClickedCardUpdate }
        : {})
    })
  }

  private async answer(
    itemNumber: number,
    input:
      | { kind: 'text'; text: string; askEventId?: string; cardMessageId?: string }
      | {
          kind: 'option'
          optionIndex: number
          askEventId: string
          cardMessageId: string
          deferClickedCardUpdate?: () => boolean
        }
      | {
          kind: 'options'
          optionIndices: number[]
          askEventId: string
          cardMessageId: string
          deferClickedCardUpdate?: () => boolean
        }
  ): Promise<ItemAnswerResult> {
    if (!Number.isInteger(itemNumber) || itemNumber <= 0) {
      return { ok: false, message: '请提供有效的事项编号。' }
    }
    let detail: OrcaItemDetail | null
    try {
      detail = await this.deps.showItem(itemNumber)
    } catch (error) {
      this.deps.log(
        `读取事项 #${itemNumber} 失败：${error instanceof Error ? error.message : String(error)}`,
        'error'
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
    // A group seat may change while the original question is still open.
    const tracked = input.cardMessageId && this.deps.registry.get(input.cardMessageId)
    if (tracked && (isGroupSeat(tracked.chatId) || isGroupSeat(item.chat?.id))) {
      if (tracked.itemNumber !== item.number || tracked.askEventId !== ask.askEventId ||
          tracked.chatId !== item.chat?.id || (tracked.botId && tracked.botId !== item.owner?.botId)) {
        return { ok: false, message: '事项归属或问题已变更，请在 Orca 中核对。' }
      }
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
    } else if (input.kind === 'options') {
      if (ask.multiSelect !== true) {
        return { ok: false, message: '该问题当前不支持多选，请刷新卡片后重试。' }
      }
      const indices = Array.isArray(input.optionIndices) ? input.optionIndices : []
      if (indices.length === 0) return { ok: false, message: '请至少选择一个选项' }
      const unique = [...new Set(indices)].sort((a, b) => a - b)
      if (
        unique.some(
          (index) => !Number.isInteger(index) || index < 0 || index >= ask.options.length
        )
      ) {
        return { ok: false, message: '选项无效，请刷新卡片后重试。' }
      }
      label = unique.map((index) => ask.options[index].label).join('、')
    } else {
      const value = clean(input.text, 1500)
      if (!value) return { ok: false, message: '答复内容不能为空。' }
      const ordinal = /^[1-9]\d*$/.test(value) ? Number(value) : 0
      label = ordinal > 0 && ordinal <= ask.options.length ? ask.options[ordinal - 1].label : value
    }

    // The idempotence gate is checked and taken in the same synchronous step,
    // after all `await`s above, so two entry points can never both pass it.
    const key = itemPushKey(item.number, ask.askEventId)
    if (this.answered.has(key)) {
      return { ok: false, message: `事项 #${item.number} 已答复，无需重复提交。` }
    }
    if (this.inFlight.has(key)) {
      return { ok: false, message: `事项 #${item.number} 正在答复中，请稍候。` }
    }
    const forwarded = isGroupSeat(item.chat?.id)
    if (forwarded) {
      const last = this.relayed.get(key)
      if (last !== undefined) {
        const elapsed = Math.max(0, this.now() - last)
        if (elapsed < RELAY_RETRY_COOLDOWN_MS) {
          const seconds = Math.max(1, Math.ceil((RELAY_RETRY_COOLDOWN_MS - elapsed) / 1000))
          return {
            ok: false,
            message: `事项 #${item.number} 的答复刚已转交，请 ${seconds} 秒后再试；若所属 Bot 仍未处理，可再次转交。`
          }
        }
      }
    }
    this.inFlight.add(key)
    try {
      return await this.deliver(
        item,
        ask,
        label,
        bot,
        forwarded,
        'cardMessageId' in input ? input.cardMessageId : undefined,
        input.kind === 'option' || input.kind === 'options'
          ? input.deferClickedCardUpdate
          : undefined
      )
    } finally {
      this.inFlight.delete(key)
    }
  }

  /** Remembers one answered round, evicting the oldest beyond the cap. */
  private rememberAnswered(key: string): void {
    this.answered.delete(key)
    this.answered.add(key)
    while (this.answered.size > MAX_ANSWERED_ROUNDS) {
      const oldest = this.answered.values().next()
      if (oldest.done) break
      this.answered.delete(oldest.value)
    }
  }

  /** Remembers one relayed round with its last relay time, bounded like answered. */
  private rememberRelayed(key: string, at: number): void {
    this.relayed.delete(key)
    this.relayed.set(key, at)
    while (this.relayed.size > MAX_ANSWERED_ROUNDS) {
      const oldest = this.relayed.keys().next()
      if (oldest.done) break
      this.relayed.delete(oldest.value)
    }
  }

  /**
   * Keeps a tracked blue receipt openable: its record survives so the
   * "在 Orca 中打开" button passes the same ownership checks as a pending card,
   * and `render` produces a fresh nonce without the pending form state.
   */
  private rememberRelayedReceipt(
    messageId: string,
    record: TrackedDecisionCard | null,
    input: ReceiptCardInput
  ): void {
    const base: TrackedDecisionCard = record ?? {
      itemNumber: input.itemNumber,
      ...(input.botId ? { botId: input.botId } : {}),
      botName: input.botName,
      chatId: input.chatId,
      askEventId: input.askEventId,
      title: input.title,
      createdAt: this.now()
    }
    const entry: TrackedDecisionCard = {
      itemNumber: base.itemNumber,
      ...(base.botId ? { botId: base.botId } : {}),
      botName: base.botName,
      chatId: base.chatId,
      askEventId: base.askEventId,
      title: base.title,
      createdAt: base.createdAt,
      receipt: 'relayed',
      render: () => buildAnsweredDecisionCard(input)
    }
    try {
      const pending = this.deps.registry.remember(messageId, entry)
      void pending.catch((error) => {
        this.deps.log(
          `保存决策卡记录失败：${error instanceof Error ? error.message : String(error)}`,
          'warn'
        )
      })
    } catch (error) {
      this.deps.log(
        `保存决策卡记录失败：${error instanceof Error ? error.message : String(error)}`,
        'warn'
      )
    }
  }

  private async updateTrackedCard(
    messageId: string,
    input: ReceiptCardInput,
    record: TrackedDecisionCard | null
  ): Promise<object | undefined> {
    const card2 = buildAnsweredDecisionCard(input)
    try {
      await this.deps.updateCard(messageId, card2)
      if (input.forwarded) this.rememberRelayedReceipt(messageId, record, input)
      else await this.forgetTrackedCard(messageId)
      return card2
    } catch (error) {
      // A card created before the v0.5.0 Card 2.0 upgrade may reject a
      // version change in place; retry once with the legacy Card 1.0 shape
      // so the older card still shows a receipt. Never block the answer itself.
      this.deps.log(
        `更新决策卡失败（Card 2.0），尝试旧版卡片：${error instanceof Error ? error.message : String(error)}`,
        'warn'
      )
      try {
        const legacy = buildLegacyAnsweredDecisionCard(input)
        await this.deps.updateCard(messageId, legacy)
        await this.forgetTrackedCard(messageId)
        return legacy
      } catch (retryError) {
        this.deps.log(
          `更新决策卡失败：${retryError instanceof Error ? retryError.message : String(retryError)}`,
          'error'
        )
        await this.forgetTrackedCard(messageId)
        return undefined
      }
    }
  }

  private async forgetTrackedCard(messageId: string): Promise<void> {
    try {
      await this.deps.registry.forget(messageId)
    } catch (forgetError) {
      this.deps.log(
        `保存决策卡记录失败：${forgetError instanceof Error ? forgetError.message : String(forgetError)}`,
        'warn'
      )
    }
  }

  private async deliver(
    item: OrcaItem,
    ask: OrcaItemAsk,
    label: string,
    bot: string,
    forwarded: boolean,
    cardMessageId: string | undefined,
    deferClickedCardUpdate?: () => boolean
  ): Promise<ItemAnswerResult> {
    const title = clean(item.title, 120)
    const body = [
      `事项 #${item.number}${title ? `「${title}」` : ''}`,
      ask.prompt ? `问题：${clean(ask.prompt, 200)}` : '',
      `答复：${clean(label, 500)}`,
      `askEventId：${clean(ask.askEventId, 80)}`,
      `这是 Owner 从飞书回复的 Needs you 事项答复，请记录到事项 #${item.number} 并继续推进。`
    ]
      .filter(Boolean)
      .join('\n')
    const handoff = forwarded
      ? groupRelay(item, ask.askEventId, clean(label, 500))
      : { bot, chat: item.chat?.id || 'new', subject: `Owner answered item #${item.number}`, body }
    if (!handoff) return { ok: false, message: '无法核实群组事项的归属，请在 Orca 中打开处理。' }
    try {
      await this.deps.sendHandoff(handoff)
    } catch (error) {
      this.deps.log(`发送答复失败：${error instanceof Error ? error.message : String(error)}`, 'error')
      return { ok: false, message: `发送答复失败，请在 Orca 中打开事项 #${item.number} 核对送达状态。` }
    }
    const key = itemPushKey(item.number, ask.askEventId)
    if (forwarded) this.rememberRelayed(key, this.now())
    else this.rememberAnswered(key)

    // Every card still showing this question gets a receipt, not just the one the
    // callback happened to name: two allowlisted owner DMs both got a card. A
    // callback message id that is no longer tracked (e.g. the worker restarted
    // since the card was sent) is still updated in place.
    const updates = new Map<string, TrackedDecisionCard | null>(
      this.deps.registry.findByItem(item.number, ask.askEventId)
    )
    if (cardMessageId && !updates.has(cardMessageId)) {
      updates.set(cardMessageId, this.deps.registry.get(cardMessageId))
    }
    const message = forwarded
      ? `事项 #${item.number} 的答复已转交给所属 Bot；原群组会话不可达时将由所属 Bot 的首页会话（Home Chat）接收。如仍未处理，可稍后重试。`
      : `已回复事项 #${item.number}：${clean(redactSecrets(label), 200)}`
    const receiptFor = (record: TrackedDecisionCard | null): ReceiptCardInput => ({
      forwarded,
      itemNumber: item.number,
      botName: bot,
      title: record?.title || title,
      answer: label,
      chatGone: item.chat?.gone === true,
      botId: record ? record.botId : item.owner?.botId,
      askEventId: ask.askEventId,
      profileId: this.deps.profileId,
      chatId: record?.chatId || item.chat?.id || ''
    })
    const clicked = cardMessageId === undefined ? null : updates.get(cardMessageId) ?? null
    // Only a tracked Card 2.0 card may use the deferred raw fast path. An
    // untracked click (e.g. a card sent before the worker restarted) has no
    // record confirming Card 2.0 and must go through updateTrackedCard's
    // Card 2.0 -> legacy Card 1.0 fallback instead.
    if (
      cardMessageId !== undefined &&
      clicked !== null &&
      deferClickedCardUpdate?.() === true
    ) {
      // Still inside the callback budget: skip the serial updateCard for the
      // clicked card and hand its raw receipt straight back to the callback
      // for an immediate in-place update. Other same-round cards and every
      // registry forget run in the background; failures are logged and
      // swallowed so they can never surface as an unhandled rejection.
      const clickedInput = receiptFor(clicked)
      const answeredCard = buildAnsweredDecisionCard(clickedInput)
      // A relayed receipt keeps its tracked record so its open button stays
      // valid; the in-memory swap happens now, the persist runs in the background.
      const clickedForgotten = forwarded
        ? Promise.resolve()
        : this.forgetTrackedCard(cardMessageId)
      if (forwarded) this.rememberRelayedReceipt(cardMessageId, clicked, clickedInput)
      const remaining = [...updates.entries()].filter(
        ([messageId]) => messageId !== cardMessageId
      )
      void (async () => {
        for (const [messageId, record] of remaining) {
          await this.updateTrackedCard(messageId, receiptFor(record), record)
        }
        await clickedForgotten
      })().catch((error) => {
        this.deps.log(
          `后台更新决策卡失败：${error instanceof Error ? error.message : String(error)}`,
          'warn'
        )
      })
      return { ok: true, message, answeredCard }
    }
    let answeredCard: object | undefined
    for (const [messageId, record] of updates) {
      const applied = await this.updateTrackedCard(messageId, receiptFor(record), record)
      if (messageId === cardMessageId) answeredCard = applied
    }
    return {
      ok: true,
      message,
      ...(answeredCard ? { answeredCard } : {})
    }
  }
}

/**
 * Sends one decision card to every target. A send that resolves counts as
 * delivered even when the SDK omits `messageId`, so the 20 s poll never resends
 * the same card; only a returned id can be tracked for later updates.
 */
export async function sendDecisionCard(
  targets: readonly string[],
  send: (target: string) => Promise<unknown>,
  remember: (messageId: string, target: string) => unknown,
  log: (message: string, level?: LogLevel) => void,
  shouldStop?: () => boolean
): Promise<boolean> {
  let delivered = false
  for (const target of targets) {
    // Checked immediately before every platform call, not only once when the
    // card was built: a delete can land between multi-target sends.
    if (shouldStop?.()) break
    try {
      const result = await send(target)
      if (shouldStop?.()) break
      delivered = true
      const messageId =
        result && typeof result === 'object' && 'messageId' in result
          ? (result as { messageId?: unknown }).messageId
          : undefined
      if (typeof messageId === 'string' && messageId) {
        try {
          await remember(messageId, target)
        } catch (error) {
          log(error instanceof Error ? error.message : String(error), 'error')
        }
      }
    } catch (error) {
      log(error instanceof Error ? error.message : String(error), 'error')
    }
  }
  return delivered
}
