// CardKit 2.0 streaming reply engine.
//
// While an Orca bot turn is still running (`state === 'working'`), incremental
// assistant text anchored to the current handoff is streamed into a Feishu
// CardKit 2.0 card (`streaming_mode: true`) via `cardkit.v1.cardElement.content`
// with strictly increasing `sequence` numbers and >= 350 ms throttling.
//
// When the turn finishes, streaming mode is turned off (`cardkit.v1.card.settings`)
// and the same card entity is upgraded in place (`cardkit.v1.card.update` /
// `channel.updateCardById`) to the final block-safe Card 2.0 built by
// `planReplyCards` (preserving smart/compact/expanded folding and footers).
// Any overflow cards beyond the first are sent sequentially via `Delivery.send`.
//
// Failure & permission isolation:
// - If `cardkit` fails with a permission/scope/unsupported error (403, 99991672,
//   `permission_denied`, missing scope, etc.), `onUnsupported()` caches the
//   degradation on the current connection instance so subsequent turns skip
//   CardKit without repeated errors.
// - If no Feishu message was sent yet, `finalize()` returns `handled: false` so
//   the caller falls back transparently to standard Card 2.0 (`sendReplyText`).
//   Once a streaming card message has been posted, the caller never sends a
//   second duplicate reply.
// - Cancellation (stop/disconnect/recall) is rechecked before and after every
//   await, halts updates immediately, and best-effort closes `streaming_mode`.
import { stripAnsi } from './chunk'
import type { Delivery } from './delivery'
import { extractLocalFileRefs } from './outbound-file'
import { extractLocalImageRefs, tidyText } from './outbound-image'
import type { LogLevel } from './protocol'
import { planReplyCards, type ReplyCardMode } from './reply-card'

/** Element id targeted by `cardkit.v1.cardElement.content` during streaming. */
export const STREAMING_ELEMENT_ID = 'reply_body'
/** Minimum interval between consecutive `cardElement.content` pushes. */
export const STREAMING_THROTTLE_MS = 350
/** Conservative UTF-8 byte budget for a single streaming element payload. */
export const STREAMING_MAX_BYTES = 24_000

const STREAMING_TRUNCATE_SUFFIX = '\n\n…'
const UTF8_ENCODER = new TextEncoder()

/** Minimal CardKit 2.0 entity operations required by `StreamingReplyController`. */
export interface StreamingCardKitClient {
  createCard(cardJson: object): Promise<string>
  updateElementContent(
    cardId: string,
    elementId: string,
    content: string,
    sequence: number
  ): Promise<void>
  closeStreaming(cardId: string, sequence: number, summary?: string): Promise<void>
  updateCard(cardId: string, cardJson: object, sequence: number): Promise<void>
}

export interface StreamingChannelSource {
  createCard?(cardJson: object): Promise<{ cardId: string }>
  updateCardById?(cardId: string, cardJson: object, sequence: number): Promise<void>
  rawClient?: unknown
}

export interface StreamingReplyTarget {
  chatId: string
  replyTo?: string
  replyInThread?: boolean
}

export interface StreamingReplyOptions {
  client: StreamingCardKitClient
  delivery: Pick<Delivery, 'send'>
  target: StreamingReplyTarget
  dedupeKey?: string
  stripLocalImages?: boolean
  stripLocalFiles?: boolean
  throttleMs?: number
  maxBytes?: number
  now?: () => number
  isCancelled?: () => boolean
  onUnsupported?: () => void
  log?: (message: string, level?: LogLevel) => void
  /** When present, the in-progress card shows the callback stop button. */
  stop?: { profileId: string; messageId: string }
  /** Owner-active gate for the stopped-card write during cancel/stop. */
  isOwnerActive?: () => boolean
}

export interface StreamingFinalizeOptions {
  mode: ReplyCardMode
  footer?: string
  summary?: string
}

export interface StreamingFinalizeResult {
  /** True when the streaming controller owned the reply (never double-send). */
  handled: boolean
  /** True when the final reply was delivered cleanly. */
  delivered: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function makeUuid(prefix: string, cardId: string, sequence: number): string {
  // Feishu CardKit caps `uuid` at 50 characters; preserve prefix + sequence.
  const safeId = cardId.slice(0, 36)
  return `${prefix}_${safeId}_${sequence}`
}

function checkRawResponse(response: unknown, action: string): Record<string, unknown> {
  if (!isRecord(response)) return {}
  const code = response.code
  if (code !== undefined && code !== null && code !== 0 && code !== '0') {
    const msg = typeof response.msg === 'string' && response.msg.trim() ? response.msg.trim() : `${action} failed`
    const error = new Error(msg) as Error & { code?: unknown }
    error.code = code
    throw error
  }
  return response
}

/**
 * Resolves a `StreamingCardKitClient` from `ChannelPort` (`createCard`,
 * `updateCardById`, and `rawClient.cardkit.v1.*`). Returns `null` when the
 * channel does not expose the required CardKit methods.
 */
export function resolveCardKitClient(channel: StreamingChannelSource): StreamingCardKitClient | null {
  const raw = isRecord(channel.rawClient) ? channel.rawClient : null
  const cardkit = raw && isRecord(raw.cardkit) ? raw.cardkit : null
  const v1 = cardkit && isRecord(cardkit.v1) ? cardkit.v1 : null
  const cardApi = v1 && isRecord(v1.card) ? v1.card : null
  const elementApi = v1 && isRecord(v1.cardElement) ? v1.cardElement : null

  const rawCreate = cardApi && typeof cardApi.create === 'function' ? cardApi.create.bind(cardApi) : null
  const rawSettings = cardApi && typeof cardApi.settings === 'function' ? cardApi.settings.bind(cardApi) : null
  const rawUpdate = cardApi && typeof cardApi.update === 'function' ? cardApi.update.bind(cardApi) : null
  const rawContent =
    elementApi && typeof elementApi.content === 'function'
      ? elementApi.content.bind(elementApi)
      : null

  const channelCreate =
    typeof channel.createCard === 'function' ? channel.createCard.bind(channel) : null
  const channelUpdateById =
    typeof channel.updateCardById === 'function' ? channel.updateCardById.bind(channel) : null

  if ((!channelCreate && !rawCreate) || !rawContent || !rawSettings || (!channelUpdateById && !rawUpdate)) {
    return null
  }

  return {
    async createCard(cardJson: object): Promise<string> {
      // Prefer `rawClient.cardkit.v1.card.create` so HTTP 2xx business error
      // codes (e.g. 99991672 missing scope) are inspected by `checkRawResponse`
      // instead of being masked by `LarkChannel.createCard`.
      if (rawCreate) {
        const response = checkRawResponse(
          await rawCreate({
            data: {
              type: 'card_json',
              data: JSON.stringify(cardJson)
            }
          }),
          'cardkit.card.create'
        )
        const data = isRecord(response.data) ? response.data : null
        const cardId = typeof data?.card_id === 'string' ? data.card_id.trim() : ''
        if (!cardId) throw new Error('cardkit.card.create returned no card_id')
        return cardId
      }
      const result = await channelCreate!(cardJson)
      const cardId = typeof result?.cardId === 'string' ? result.cardId.trim() : ''
      if (!cardId) throw new Error('cardkit.card.create returned no card_id')
      return cardId
    },

    async updateElementContent(
      cardId: string,
      elementId: string,
      content: string,
      sequence: number
    ): Promise<void> {
      const response = await rawContent({
        path: { card_id: cardId, element_id: elementId },
        data: {
          content,
          sequence,
          uuid: makeUuid('c', cardId, sequence)
        }
      })
      checkRawResponse(response, 'cardkit.cardElement.content')
    },

    async closeStreaming(cardId: string, sequence: number, summary?: string): Promise<void> {
      const config: Record<string, unknown> = { streaming_mode: false }
      if (summary !== undefined) config.summary = { content: summary }
      const response = await rawSettings({
        path: { card_id: cardId },
        data: {
          settings: JSON.stringify({ config }),
          sequence,
          uuid: makeUuid('s', cardId, sequence)
        }
      })
      checkRawResponse(response, 'cardkit.card.settings')
    },

    async updateCard(cardId: string, cardJson: object, sequence: number): Promise<void> {
      // Prefer `rawClient.cardkit.v1.card.update` so HTTP 2xx business error
      // codes (e.g. 230099) are caught via `checkRawResponse` and `uuid` stays
      // bounded to <= 50 characters.
      if (rawUpdate) {
        const response = await rawUpdate({
          path: { card_id: cardId },
          data: {
            card: {
              type: 'card_json',
              data: JSON.stringify(cardJson)
            },
            sequence,
            uuid: makeUuid('u', cardId, sequence)
          }
        })
        checkRawResponse(response, 'cardkit.card.update')
        return
      }
      await channelUpdateById!(cardId, cardJson, sequence)
    }
  }
}

const UNSUPPORTED_NUMERIC_CODES = new Set([403, 404, 501, 99991672, 99991679])
const UNSUPPORTED_STRING_CODES = new Set([
  '403',
  '404',
  '501',
  '99991672',
  '99991679',
  'permission_denied',
  'not_supported',
  'unsupported'
])
const UNSUPPORTED_MESSAGE_PATTERN =
  /permission|forbidden|99991672|99991679|cardkit:card:write|\bscope\b|not.?supported|unsupported|no.?permission|access.?denied|权限/i

function inspectUnsupported(value: unknown, depth: number): boolean {
  if (depth > 3 || value == null) return false
  if (typeof value === 'string') return UNSUPPORTED_MESSAGE_PATTERN.test(value)
  if (!isRecord(value)) return false

  for (const key of ['code', 'status', 'statusCode']) {
    const candidate = value[key]
    if (typeof candidate === 'number' && UNSUPPORTED_NUMERIC_CODES.has(candidate)) return true
    if (typeof candidate === 'string' && UNSUPPORTED_STRING_CODES.has(candidate.toLowerCase())) {
      return true
    }
  }
  for (const key of ['message', 'msg', 'description']) {
    const candidate = value[key]
    if (typeof candidate === 'string' && UNSUPPORTED_MESSAGE_PATTERN.test(candidate)) return true
  }
  if (value.cause !== undefined && inspectUnsupported(value.cause, depth + 1)) return true
  if (value.data !== undefined && inspectUnsupported(value.data, depth + 1)) return true
  if (value.response !== undefined && inspectUnsupported(value.response, depth + 1)) return true
  return false
}

/**
 * True when a CardKit error indicates missing `cardkit:card:write` permission
 * or an unsupported endpoint, so the current connection should cache fallback.
 */
export function isCardKitUnsupportedError(error: unknown): boolean {
  return inspectUnsupported(error, 0)
}

/** UTF-8 byte length of `text`. */
export function utf8ByteLength(text: string): number {
  return UTF8_ENCODER.encode(text).length
}

/**
 * Cuts `text` to at most `maxBytes` UTF-8 bytes without ever splitting a
 * multi-byte character or a UTF-16 surrogate pair.
 */
export function truncateUtf8(text: string, maxBytes: number): string {
  if (maxBytes <= 0 || !text) return ''
  if (utf8ByteLength(text) <= maxBytes) return text
  const suffixBytes = utf8ByteLength(STREAMING_TRUNCATE_SUFFIX)
  const useSuffix = maxBytes > suffixBytes + 4
  const budget = useSuffix ? maxBytes - suffixBytes : maxBytes

  let low = 0
  let high = text.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (utf8ByteLength(text.slice(0, mid)) <= budget) {
      low = mid
    } else {
      high = mid - 1
    }
  }
  let cut = low
  if (cut > 0) {
    const code = text.charCodeAt(cut - 1)
    if (code >= 0xd800 && code <= 0xdbff) cut -= 1
  }
  const head = text.slice(0, cut).trimEnd()
  if (!head) return ''
  return useSuffix ? `${head}${STREAMING_TRUNCATE_SUFFIX}` : head
}

/** True when `text` ends inside an unclosed fenced code block. */
function endsInUnclosedFence(text: string): boolean {
  let open: { marker: string; length: number } | null = null
  for (const line of text.split('\n')) {
    if (!open) {
      const match = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
      if (match) open = { marker: match[1]![0]!, length: match[1]!.length }
    } else {
      const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line)
      if (close && close[1]![0] === open.marker && close[1]!.length >= open.length) {
        open = null
      }
    }
  }
  return open !== null
}

function stripOffsets(
  text: string,
  ranges: ReadonlyArray<{ start: number; end: number }>
): string {
  if (ranges.length === 0) return text
  const sorted = [...ranges].sort((left, right) => right.start - left.start)
  let out = text
  for (const range of sorted) {
    out = out.slice(0, range.start) + out.slice(range.end)
  }
  return out
}

/**
 * Prepares partial assistant text for CardKit streaming: strips ANSI escapes,
 * hides complete and unclosed local image/file markers so local paths never
 * flash mid-stream (and pure-attachment replies stay empty), and trims safely
 * to the UTF-8 byte budget.
 */
export function sanitizeStreamingText(
  raw: string,
  options: { stripLocalImages?: boolean; stripLocalFiles?: boolean; maxBytes?: number } = {}
): string {
  const maxBytes =
    typeof options.maxBytes === 'number' && Number.isFinite(options.maxBytes) && options.maxBytes > 0
      ? Math.trunc(options.maxBytes)
      : STREAMING_MAX_BYTES
  let text = stripAnsi(typeof raw === 'string' ? raw : '').replace(/\r\n?/g, '\n')
  if (!text.trim()) return ''

  if (options.stripLocalImages !== false) {
    const refs = extractLocalImageRefs(text)
    if (refs.length > 0) text = stripOffsets(text, refs)
  }
  if (options.stripLocalFiles !== false) {
    const refs = extractLocalFileRefs(text)
    if (refs.length > 0) text = stripOffsets(text, refs)
  }

  if (!endsInUnclosedFence(text)) {
    // Strip unclosed trailing image syntax (`![...` or `![...](...`) and
    // unclosed trailing local file link syntax (`[label](/...`, `[label](file:...`,
    // `[label](C:\...`, or `[label](` right before the path arrives).
    if (options.stripLocalImages !== false) {
      text = text.replace(/!\[[^\n]*$/, '')
    }
    if (options.stripLocalFiles !== false) {
      text = text.replace(
        /(?<!!)\[[^\]\n]*\]\(\s*<?(?:(?:\/|[a-zA-Z]:[\\/]|file:|\\\\)[^)\n]*)?$/i,
        ''
      )
    }
  }

  const cleaned = tidyText(text)
  if (!cleaned) return ''
  return truncateUtf8(cleaned, maxBytes)
}

function streamingSummary(text: string): string {
  for (const line of text.split('\n')) {
    const cleaned = line
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s*(?:[-*+]|\d{1,9}[.)])\s+/, '')
      .replace(/[`*_~>|]/g, '')
      .trim()
    if (cleaned) return cleaned.length > 60 ? `${cleaned.slice(0, 60)}…` : cleaned
  }
  return '正在回复…'
}

/** Builds the initial CardKit 2.0 streaming card JSON. */
export function buildStreamingCard(
  content: string,
  summary?: string,
  stop?: { profileId: string; messageId: string }
): object {
  const preview = summary?.trim() || streamingSummary(content)
  const elements: object[] = [
    {
      tag: 'markdown',
      element_id: STREAMING_ELEMENT_ID,
      content
    }
  ]
  if (stop) {
    elements.push({
      tag: 'button',
      text: { tag: 'plain_text', content: '停止等待' },
      type: 'default',
      behaviors: [
        {
          type: 'callback',
          value: {
            kind: 'orca_turn_stop',
            profileId: stop.profileId,
            messageId: stop.messageId
          }
        }
      ]
    })
  }
  return {
    schema: '2.0',
    config: {
      streaming_mode: true,
      width_mode: 'fill',
      update_multi: true,
      summary: { content: preview },
      streaming_config: {
        print_frequency_ms: { default: 70 },
        print_step: { default: 1 },
        print_strategy: 'fast'
      }
    },
    body: {
      direction: 'vertical',
      padding: '12px 12px 12px 12px',
      elements
    }
  }
}

/** The terminal Card 2.0 card shown after a user stop; no stop button remains. */
export function buildStoppedStreamingCard(content: string): object {
  const body = content.trim() || '（已停止）'
  return {
    schema: '2.0',
    config: {
      width_mode: 'fill',
      update_multi: true,
      summary: { content: '⏹ 已停止' }
    },
    header: {
      template: 'grey',
      title: { tag: 'plain_text', content: '⏹ 已停止' }
    },
    body: {
      direction: 'vertical',
      padding: '12px 12px 12px 12px',
      elements: [
        {
          tag: 'markdown',
          element_id: STREAMING_ELEMENT_ID,
          content: body
        }
      ]
    }
  }
}

/**
 * Gentle terminal card for a non-user stop (timeout to async, failure, recall,
 * delivered-ref fallback): it keeps the streamed content, drops the now-stale
 * stop button, and never claims the task was stopped by the owner.
 */
export function buildCancelledStreamingCard(content: string): object {
  const body = content.trim() || '（回复已更新）'
  return {
    schema: '2.0',
    config: {
      width_mode: 'fill',
      update_multi: true,
      summary: { content: '💬 回复' }
    },
    header: {
      template: 'grey',
      title: { tag: 'plain_text', content: '💬 回复' }
    },
    body: {
      direction: 'vertical',
      padding: '12px 12px 12px 12px',
      elements: [
        {
          tag: 'markdown',
          element_id: STREAMING_ELEMENT_ID,
          content: body
        }
      ]
    }
  }
}

/**
 * Card shown when a streaming turn completes with no final text: it keeps
 * any streamed content but drops the in-progress stop button.
 */
export function buildCompletedEmptyStreamingCard(content: string): object {
  const body = content.trim() || '（无文字回复）'
  return {
    schema: '2.0',
    config: {
      width_mode: 'fill',
      update_multi: true,
      summary: { content: '✅ 已完成' }
    },
    header: {
      template: 'blue',
      title: { tag: 'plain_text', content: '✅ 已完成' }
    },
    body: {
      direction: 'vertical',
      padding: '12px 12px 12px 12px',
      elements: [
        {
          tag: 'markdown',
          element_id: STREAMING_ELEMENT_ID,
          content: body
        }
      ]
    }
  }
}

/**
 * Drives one turn's CardKit 2.0 streaming lifecycle: lazy create+send on the
 * first non-empty delta, throttled `cardElement.content` updates with strictly
 * monotonic `sequence`, best-effort `streaming_mode: false` on cancel/timeout,
 * and in-place upgrade to the final `planReplyCards` Card 2.0 on completion.
 */
export class StreamingReplyController {
  private readonly client: StreamingCardKitClient
  private readonly delivery: Pick<Delivery, 'send'>
  private readonly target: StreamingReplyTarget
  private readonly dedupeKey: string | undefined
  private readonly stripLocalImages: boolean
  private readonly stripLocalFiles: boolean
  private readonly throttleMs: number
  private readonly maxBytes: number
  private readonly now: () => number
  private readonly isCancelled: () => boolean
  private readonly onUnsupported: (() => void) | undefined
  private readonly log: (message: string, level?: LogLevel) => void
  private readonly stopIdentity: { profileId: string; messageId: string } | undefined
  private readonly isOwnerActive: () => boolean
  private finalized = false
  private stoppedWritten = false
  private cancelledWritten = false
  private userStopped = false

  private cardId: string | null = null
  private messageId: string | null = null
  private sent = false
  private streamingClosed = false
  private cancelled = false
  private pushDisabled = false
  private sequence = 0
  private lastSentContent = ''
  private lastPushAt = Number.NEGATIVE_INFINITY
  private chain: Promise<void> = Promise.resolve()

  constructor(options: StreamingReplyOptions) {
    this.client = options.client
    this.delivery = options.delivery
    this.target = options.target
    this.dedupeKey = options.dedupeKey
    this.stripLocalImages = options.stripLocalImages !== false
    this.stripLocalFiles = options.stripLocalFiles !== false
    this.throttleMs =
      typeof options.throttleMs === 'number' &&
      Number.isFinite(options.throttleMs) &&
      options.throttleMs >= 0
        ? options.throttleMs
        : STREAMING_THROTTLE_MS
    this.maxBytes =
      typeof options.maxBytes === 'number' && Number.isFinite(options.maxBytes) && options.maxBytes > 0
        ? Math.trunc(options.maxBytes)
        : STREAMING_MAX_BYTES
    this.now = options.now ?? Date.now
    this.onUnsupported = options.onUnsupported
    this.log = options.log ?? (() => undefined)
    this.stopIdentity = options.stop
    this.isCancelled = options.isCancelled ?? (() => false)
    this.isOwnerActive = options.isOwnerActive ?? (() => true)
  }

  /** True once a Feishu message referencing this streaming card has been sent. */
  hasSentMessage(): boolean {
    return this.sent
  }

  getCardId(): string | null {
    return this.cardId
  }

  getMessageId(): string | null {
    return this.messageId
  }

  private stopped(): boolean {
    return this.cancelled || this.isCancelled()
  }

  private nextSequence(): number {
    this.sequence += 1
    return this.sequence
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.chain.then(work, work)
    this.chain = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  /**
   * Feeds the latest partial assistant text. Creates+sends the streaming card
   * lazily on the first non-empty sanitized delta, then throttles subsequent
   * `cardElement.content` updates to >= `throttleMs`.
   */
  push(rawText: string): Promise<void> {
    if (this.pushDisabled || this.streamingClosed || this.stopped()) {
      return Promise.resolve()
    }
    const content = sanitizeStreamingText(rawText, {
      stripLocalImages: this.stripLocalImages,
      stripLocalFiles: this.stripLocalFiles,
      maxBytes: this.maxBytes
    })
    if (!content) return Promise.resolve()
    if (content === this.lastSentContent) return Promise.resolve()
    if (this.cardId !== null && this.now() - this.lastPushAt < this.throttleMs) {
      return Promise.resolve()
    }
    return this.enqueue(async () => {
      if (this.pushDisabled || this.streamingClosed || this.stopped()) {
        if (this.stopped()) await this.bestEffortCloseStreaming()
        return
      }
      if (content === this.lastSentContent) return
      if (this.cardId !== null && this.now() - this.lastPushAt < this.throttleMs) return

      if (this.cardId === null) {
        let createdId: string
        try {
          createdId = await this.client.createCard(buildStreamingCard(content, undefined, this.stopIdentity))
        } catch (error) {
          this.handleCardKitError(error, '创建流式回复卡片失败')
          return
        }
        this.cardId = createdId
        if (this.stopped()) {
          await this.bestEffortCloseStreaming()
          return
        }
        const result = await this.delivery.send(
          this.target.chatId,
          { cardId: createdId },
          {
            replyTo: this.target.replyTo,
            replyInThread: this.target.replyInThread,
            dedupeKey: this.dedupeKey,
            recordOwnCard: false
          }
        )
        if (!result.delivered) {
          this.pushDisabled = true
          await this.bestEffortCloseStreaming()
          return
        }
        this.sent = true
        this.messageId = result.messageId ?? null
        this.lastSentContent = content
        this.lastPushAt = this.now()
        if (this.stopped()) {
          await this.bestEffortCloseStreaming()
        }
        return
      }

      if (!this.sent) return
      try {
        await this.client.updateElementContent(
          this.cardId,
          STREAMING_ELEMENT_ID,
          content,
          this.nextSequence()
        )
        this.lastSentContent = content
        this.lastPushAt = this.now()
      } catch (error) {
        this.handleCardKitError(error, '更新流式回复卡片失败')
        return
      }
      if (this.stopped()) {
        await this.bestEffortCloseStreaming()
      }
    })
  }

  /**
   * Stops further streaming updates immediately and best-effort turns off
   * `streaming_mode` on any card entity already created. Non-user stops keep
   * any streamed content, remove a stale stop button, and never write `已停止`.
   */
  cancel(): Promise<void> {
    this.cancelled = true
    return this.enqueue(async () => {
      await this.bestEffortCloseStreaming()
      await this.writeCancelledCard()
    })
  }

  /**
   * Explicit user stop: same as cancel, and marks an already-sent card as
   * `⏹ 已停止` with the stop button removed. Safe to call more than once.
   */
  stop(): Promise<void> {
    this.cancelled = true
    this.userStopped = true
    return this.enqueue(async () => {
      await this.bestEffortCloseStreaming()
      await this.writeStoppedCard()
    })
  }

  /**
   * An empty final reply still has to remove the stop button from a card that
   * was already sent. Only cards with a stop identity show that button.
   */
  private async writeCompletedEmptyCard(): Promise<void> {
    if (!this.stopIdentity || !this.sent || !this.cardId) return
    if (this.finalized || this.stoppedWritten) return
    if (!this.isOwnerActive()) return
    this.stoppedWritten = true
    try {
      await this.client.updateCard(
        this.cardId,
        buildCompletedEmptyStreamingCard(this.lastSentContent),
        this.nextSequence()
      )
    } catch (error) {
      this.log('收尾空回复流式卡片失败。', 'warn')
      if (isCardKitUnsupportedError(error)) this.onUnsupported?.()
    }
  }

  private async writeStoppedCard(): Promise<void> {
    if (!this.stopIdentity || !this.sent || !this.cardId) return
    if (this.finalized || this.stoppedWritten) return
    if (!this.isOwnerActive()) return
    this.stoppedWritten = true
    try {
      await this.client.updateCard(
        this.cardId,
        buildStoppedStreamingCard(this.lastSentContent),
        this.nextSequence()
      )
    } catch (error) {
      this.log('标记流式回复为已停止失败。', 'warn')
      if (isCardKitUnsupportedError(error)) this.onUnsupported?.()
    }
  }

  private async writeCancelledCard(): Promise<void> {
    if (!this.stopIdentity || !this.sent || !this.cardId) return
    if (this.userStopped || this.stoppedWritten || this.cancelledWritten || this.finalized) return
    if (!this.isOwnerActive()) return
    this.cancelledWritten = true
    try {
      await this.client.updateCard(
        this.cardId,
        buildCancelledStreamingCard(this.lastSentContent),
        this.nextSequence()
      )
    } catch (error) {
      this.log('更新流式回复收尾卡片失败。', 'warn')
      if (isCardKitUnsupportedError(error)) this.onUnsupported?.()
    }
  }

  /**
   * Closes streaming mode and upgrades the streaming card in place to the final
   * block-safe Card 2.0 generated by `planReplyCards`. Overflow cards (card 2+)
   * are sent sequentially via `Delivery.send`.
   *
   * Returns `{ handled: false, delivered: false }` when no streaming message
   * was ever sent, so the caller can fall back cleanly to `sendReplyText`
   * without duplicating messages.
   */
  finalize(finalText: string, options: StreamingFinalizeOptions): Promise<StreamingFinalizeResult> {
    return this.enqueue(async () => {
      if (!this.sent || !this.cardId) {
        if (this.cardId && !this.streamingClosed) {
          await this.bestEffortCloseStreaming()
        }
        return { handled: false, delivered: false }
      }
      if (this.stopped()) {
        await this.bestEffortCloseStreaming()
        if (this.userStopped) await this.writeStoppedCard()
        else await this.writeCancelledCard()
        return { handled: true, delivered: false }
      }

      const trimmed = finalText.trim()
      if (!trimmed) {
        await this.bestEffortCloseStreaming()
        await this.writeCompletedEmptyCard()
        this.finalized = true
        return { handled: true, delivered: true }
      }

      const summary = options.summary?.trim() || streamingSummary(finalText)
      let plan = planReplyCards(finalText, {
        mode: options.mode,
        footer: options.footer,
        summary
      })
      if (plan.cards.length === 0) {
        // Mode switched to `classic` mid-turn after the streaming card was
        // already posted: fall back to `smart` Card 2.0 so the already-sent
        // card is upgraded in place with the final answer instead of losing it.
        plan = planReplyCards(finalText, {
          mode: 'smart',
          footer: options.footer,
          summary
        })
      }
      if (plan.cards.length === 0) {
        await this.bestEffortCloseStreaming(summary)
        return { handled: true, delivered: true }
      }

      if (!this.streamingClosed) {
        try {
          await this.client.closeStreaming(this.cardId, this.nextSequence(), summary)
          this.streamingClosed = true
        } catch (error) {
          if (isCardKitUnsupportedError(error)) this.onUnsupported?.()
          this.log('关闭流式回复状态失败，尝试继续更新最终卡片。', 'warn')
        }
      }
      if (this.stopped()) return { handled: true, delivered: false }

      try {
        await this.client.updateCard(this.cardId, plan.cards[0]!, this.nextSequence())
        this.finalized = true
      } catch (error) {
        if (isCardKitUnsupportedError(error)) this.onUnsupported?.()
        this.log('更新流式回复最终卡片失败。', 'error')
        return { handled: true, delivered: false }
      }
      if (this.stopped()) return { handled: true, delivered: false }

      for (let index = 1; index < plan.cards.length; index += 1) {
        if (this.stopped()) return { handled: true, delivered: false }
        const result = await this.delivery.send(
          this.target.chatId,
          { card: plan.cards[index]! },
          {
            replyTo: this.target.replyTo,
            replyInThread: this.target.replyInThread,
            dedupeKey: this.dedupeKey ? `${this.dedupeKey}:card:${index + 1}` : undefined,
            recordOwnCard: false
          }
        )
        if (!result.delivered) {
          this.log('回复卡片部分发送失败，已停止后续卡片。', 'error')
          return { handled: true, delivered: false }
        }
      }
      return { handled: true, delivered: true }
    })
  }

  private handleCardKitError(error: unknown, label: string): void {
    this.pushDisabled = true
    if (isCardKitUnsupportedError(error)) {
      this.onUnsupported?.()
      return
    }
    this.log(`${label}，本轮将降级处理。`, 'warn')
  }

  private async bestEffortCloseStreaming(summary?: string): Promise<void> {
    if (!this.cardId || this.streamingClosed) return
    this.streamingClosed = true
    try {
      await this.client.closeStreaming(this.cardId, this.nextSequence(), summary)
    } catch {
      // Best-effort shutdown: Feishu also auto-closes streaming after 10 min.
    }
  }
}
