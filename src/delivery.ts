// One seam for every outbound Feishu message.
//
// Before this module each caller talked to `channel.send` directly, so the
// fallback rules, the stopped-state recheck, idempotence and "remember our own
// card ids" were repeated (and easy to forget) per call site. Everything now
// goes through `Delivery`:
//
//   * one stopped-state recheck immediately before the platform call;
//   * bounded dedupe keys so a retried tick cannot post the same card twice;
//   * own-card id recording, which reference expansion uses to skip our cards;
//   * the markdown→plain-text fallback in exactly one place.
//
// When host-authenticated reply routing (stablyai/orca#65543) lands, only this
// class needs a new transport; bridge and panel callers stay unchanged.
import { chunkText } from './chunk'
import type { LogLevel } from './protocol'
import type { OwnMessageIds } from './own-message'
import {
  normalizeReplyCardMode,
  planReplyCards,
  type ReplyCardMode
} from './reply-card'

/** The one step delivery needs; `LarkChannel` satisfies it structurally. */
export interface DeliveryChannel {
  send(
    chatId: string,
    input: DeliveryInput,
    options?: { replyTo?: string; replyInThread?: boolean }
  ): Promise<{ messageId?: string } | unknown>
}

/** `ChannelPort.send` accepts the same shapes; keep the two in sync. */

export type DeliveryInput =
  | { markdown: string }
  | { text: string }
  | { card: object }
  | { cardId: string }
  | { image: { source: Buffer } }
  | { file: { source: Buffer; fileName: string } }

export interface DeliverySendOptions {
  replyTo?: string
  replyInThread?: boolean
  /**
   * Stable key for one logical message. A second send with the same key is
   * skipped as already delivered; the key is recorded only after a real
   * success so a failed attempt still retries on the next tick.
   */
  dedupeKey?: string
  /**
   * Whether a card send is recorded as one of this app's own messages. Progress
   * and decision cards keep the default (`true`) so a quoted card is skipped by
   * reference expansion; a reply card passes `false` so a user can quote the
   * bot's answer and still get the quoted context.
   */
  recordOwnCard?: boolean
}

export interface ReplySendOptions extends DeliverySendOptions {
  /** Reading mode; `classic` keeps chunkText + markdown/text. */
  mode?: ReplyCardMode
  /** Chat-list summary for the Card 2.0 config. */
  summary?: string
  /** Shown outside the fold on the last card (owner-dm AppLink). */
  footer?: string
  /** Maximum characters per chunk on the markdown/text fallback path. */
  chunkLimit?: number
}

export interface DeliveryResult {
  delivered: boolean
  /** Platform message id, when the send returned one. */
  messageId?: string
  /** True when the dedupe key was already delivered by an earlier call. */
  deduped?: boolean
  /** True when the failure was a missing permission/scope, for a user hint. */
  permissionDenied?: boolean
}

export interface DeliveryOptions {
  /** Rechecked before every platform call; true means "do not send". */
  isStopped?: () => boolean
  /** Bounded set of card ids this app sent, fed to reference expansion. */
  ownMessages?: OwnMessageIds
  log?: (message: string, level?: LogLevel) => void
  /** Dedupe keys retained for the process lifetime. */
  maxDedupeKeys?: number
}

const DEFAULT_MAX_DEDUPE_KEYS = 500

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function errorCodeOf(error: unknown): string | number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const record = error as { code?: unknown; status?: unknown; statusCode?: unknown }
  for (const value of [record.code, record.status, record.statusCode]) {
    if (typeof value === 'string' || typeof value === 'number') return value
  }
  return undefined
}

const NO_THREAD_RETRY_CODES = new Set([
  'send_timeout',
  'rate_limited',
  'permission_denied',
  'not_connected',
  'auth_failed',
  'upload_failed',
  'ssrf_blocked',
  'format_error'
])

/**
 * A topic reply can be retried without `replyInThread` only when the platform
 * rejected the thread/reply itself. Timeouts, throttling, permissions, auth,
 * network and upload failures may already have delivered the message, so a
 * blind retry would duplicate it (or the upload) and amplify throttling.
 */
export function shouldRetryWithoutThread(error: unknown): boolean {
  const code = errorCodeOf(error)
  if (typeof code === 'number' && [401, 403, 408, 429].includes(code)) return false
  if (typeof code === 'string' && NO_THREAD_RETRY_CODES.has(code)) return false
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  if (/\b(401|403|408|429)\b/.test(message)) return false
  if (
    /send_timeout|rate.?limit|permission|forbidden|auth|not_connected|network|connect|timeout|upload|ssrf|format/i.test(
      message
    )
  ) {
    return false
  }
  const detail = `${typeof code === 'string' ? code : ''} ${message}`
  return /thread|topic|replyInThread|话题|回复/i.test(detail) &&
    /support|unsupported|not support|incompatible|invalid|reject|失败/i.test(detail)
}

function isPermissionFailure(error: unknown): boolean {
  const code = errorCodeOf(error)
  if (code === 403 || code === 'permission_denied' || code === 99991672) return true
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return /permission|forbidden|im:resource|\bscope\b/i.test(message)
}

function optionsFor(options: DeliverySendOptions | undefined): { replyTo?: string; replyInThread?: boolean } | undefined {
  if (!options) return undefined
  const replyTo = typeof options.replyTo === 'string' ? options.replyTo.trim() : ''
  const replyInThread = options.replyInThread === true
  if (!replyTo && !replyInThread) return undefined
  const out: { replyTo?: string; replyInThread?: boolean } = {}
  if (replyTo) out.replyTo = replyTo
  if (replyInThread) out.replyInThread = true
  return out
}

export class Delivery {
  private readonly channel: DeliveryChannel
  private readonly isStopped: () => boolean
  private readonly ownMessages: OwnMessageIds | undefined
  private readonly log: (message: string, level?: LogLevel) => void
  private readonly maxDedupeKeys: number
  /** Insertion-ordered so the oldest key is evicted first. */
  private readonly delivered = new Set<string>()

  constructor(channel: DeliveryChannel, options: DeliveryOptions = {}) {
    this.channel = channel
    this.isStopped = options.isStopped ?? (() => false)
    this.ownMessages = options.ownMessages
    this.log = options.log ?? (() => undefined)
    this.maxDedupeKeys =
      typeof options.maxDedupeKeys === 'number' && options.maxDedupeKeys > 0
        ? options.maxDedupeKeys
        : DEFAULT_MAX_DEDUPE_KEYS
  }

  /** True when this exact logical message already went out. */
  wasDelivered(dedupeKey: string | undefined): boolean {
    return typeof dedupeKey === 'string' && dedupeKey !== '' && this.delivered.has(dedupeKey)
  }

  /**
   * Sends one message. Never throws: a platform error is logged and reported
   * as `delivered: false` so callers can fall back or retry.
   */
  async send(
    chatId: string,
    input: DeliveryInput,
    options?: DeliverySendOptions
  ): Promise<DeliveryResult> {
    const target = typeof chatId === 'string' ? chatId.trim() : ''
    if (!target) return { delivered: false }
    if (this.isStopped()) return { delivered: false }
    const dedupeKey = options?.dedupeKey
    if (this.wasDelivered(dedupeKey)) return { delivered: true, deduped: true }
    try {
      const result = await this.sendWithThreadFallback(target, input, optionsFor(options))
      const messageId =
        result && typeof result === 'object' && typeof (result as { messageId?: unknown }).messageId === 'string'
          ? ((result as { messageId: string }).messageId)
          : undefined
      if (('card' in input || 'cardId' in input) && options?.recordOwnCard !== false) {
        this.ownMessages?.add(messageId)
      }
      this.remember(dedupeKey)
      return messageId ? { delivered: true, messageId } : { delivered: true }
    } catch (error) {
      this.log(`外发消息失败：${describeError(error)}`, 'error')
      return { delivered: false, permissionDenied: isPermissionFailure(error) }
    }
  }

  /**
   * Markdown first, plain text as a fallback (some tenants reject markdown).
   * Shares the dedupe key across both attempts, so a retried tick never posts
   * the text fallback after the markdown already succeeded.
   */
  async sendWithFallback(
    chatId: string,
    text: string,
    options?: DeliverySendOptions
  ): Promise<boolean> {
    const dedupeKey = options?.dedupeKey
    if (this.wasDelivered(dedupeKey)) return true
    if (this.isStopped()) return false
    const target = typeof chatId === 'string' ? chatId.trim() : ''
    if (!target) return false
    try {
      await this.sendWithThreadFallback(target, { markdown: text }, optionsFor(options))
      this.remember(dedupeKey)
      return true
    } catch (error) {
      this.log(`markdown 发送失败，改用纯文本：${describeError(error)}`, 'warn')
    }
    if (this.isStopped()) return false
    try {
      await this.sendWithThreadFallback(target, { text }, optionsFor(options))
      this.remember(dedupeKey)
      return true
    } catch (error) {
      this.log(`纯文本发送失败：${describeError(error)}`, 'error')
      return false
    }
  }

  /**
   * Sends one bot reply using the configured reading mode.
   *
   * Card 2.0 first. A tenant that rejects it degrades transparently to the
   * pre-0.5.0 markdown (`post`) → plain-text path. The fallback is attempted
   * only when no card has gone out yet, so a partial multi-card send never
   * duplicates the first card's content. `classic` (or an empty reply) takes
   * the existing chunked text path directly.
   */
  async sendReply(
    chatId: string,
    text: string,
    options?: ReplySendOptions
  ): Promise<boolean> {
    const mode = normalizeReplyCardMode(options?.mode)
    const plan = planReplyCards(text, {
      mode,
      summary: options?.summary,
      footer: options?.footer
    })
    if (plan.cards.length === 0) {
      return this.sendReplyFallback(chatId, text, options)
    }
    const dedupeKey = options?.dedupeKey
    if (this.wasDelivered(dedupeKey)) return true
    if (this.isStopped()) return false
    const target = typeof chatId === 'string' ? chatId.trim() : ''
    if (!target) return false
    let sent = 0
    for (const [index, card] of plan.cards.entries()) {
      const result = await this.send(
        target,
        { card },
        {
          replyTo: options?.replyTo,
          replyInThread: options?.replyInThread,
          // The first card owns the logical key; later cards get stable,
          // distinct keys so a retried tick never posts one twice.
          dedupeKey:
            index === 0 ? dedupeKey : dedupeKey ? `${dedupeKey}:card:${index + 1}` : undefined,
          // A reply card is context a user may quote back to the bot.
          recordOwnCard: false
        }
      )
      if (!result.delivered) {
        if (sent === 0) {
          this.log('回复卡片发送失败，降级为原消息格式。', 'warn')
          return this.sendReplyFallback(target, text, options)
        }
        this.log('回复卡片部分发送失败，已停止后续卡片。', 'error')
        return false
      }
      sent += 1
    }
    return true
  }

  /**
   * The pre-Card 2.0 reply path: chunk long text at the caller's limit, append
   * the owner-dm AppLink to the last chunk, and send every chunk through the
   * markdown → plain-text fallback. The first chunk owns the logical dedupe key
   * so a retried tick never posts the reply twice.
   */
  private async sendReplyFallback(
    chatId: string,
    text: string,
    options?: ReplySendOptions
  ): Promise<boolean> {
    const target = typeof chatId === 'string' ? chatId.trim() : ''
    if (!target) return false
    const footer = typeof options?.footer === 'string' ? options.footer.trim() : ''
    const limit =
      typeof options?.chunkLimit === 'number' &&
      Number.isFinite(options.chunkLimit) &&
      options.chunkLimit > 0
        ? Math.trunc(options.chunkLimit)
        : 4_000
    const chunks = text.trim() ? chunkText(text, limit) : []
    // A pure-image reply can leave nothing but the AppLink; send it once,
    // without entering the loop that would append the same footer again.
    if (chunks.length === 0) {
      if (!footer || this.isStopped()) return false
      return this.sendWithFallback(target, footer, {
        replyTo: options?.replyTo,
        replyInThread: options?.replyInThread,
        dedupeKey: options?.dedupeKey
      })
    }
    const dedupeKey = options?.dedupeKey
    for (const [index, chunk] of chunks.entries()) {
      if (this.isStopped()) return false
      const withFooter = footer && index === chunks.length - 1 ? `${chunk}\n\n${footer}` : chunk
      const delivered = await this.sendWithFallback(target, withFooter, {
        replyTo: options?.replyTo,
        replyInThread: options?.replyInThread,
        dedupeKey:
          index === 0 ? dedupeKey : dedupeKey ? `${dedupeKey}:chunk:${index + 1}` : undefined
      })
      if (!delivered) return false
    }
    return true
  }

  /**
   * One platform call with a topic fallback: a tenant or chat that cannot
   * accept `replyInThread` must not lose the whole reply, so a failed threaded
   * send is retried once without it (unless the bridge has stopped meanwhile).
   */
  private async sendWithThreadFallback(
    target: string,
    input: DeliveryInput,
    options: { replyTo?: string; replyInThread?: boolean } | undefined
  ): Promise<{ messageId?: string } | unknown> {
    try {
      return await this.channel.send(target, input, options)
    } catch (error) {
      if (
        options?.replyInThread !== true ||
        this.isStopped() ||
        !shouldRetryWithoutThread(error)
      ) {
        throw error
      }
      this.log(`话题回复失败，降级为普通回复：${describeError(error)}`, 'warn')
      return await this.channel.send(
        target,
        input,
        options.replyTo ? { replyTo: options.replyTo } : undefined
      )
    }
  }

  /** Forgets every dedupe key; used when a profile is removed. */
  clear(): void {
    this.delivered.clear()
  }

  private remember(dedupeKey: string | undefined): void {
    if (typeof dedupeKey !== 'string' || dedupeKey === '') return
    this.delivered.delete(dedupeKey)
    while (this.delivered.size >= this.maxDedupeKeys) {
      const oldest = this.delivered.values().next()
      if (oldest.done) break
      this.delivered.delete(oldest.value)
    }
    this.delivered.add(dedupeKey)
  }
}
