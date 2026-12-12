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
import type { OwnMessageIds } from './own-message'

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
  | { image: { source: Buffer } }

export interface DeliverySendOptions {
  replyTo?: string
  replyInThread?: boolean
  /**
   * Stable key for one logical message. A second send with the same key is
   * skipped as already delivered; the key is recorded only after a real
   * success so a failed attempt still retries on the next tick.
   */
  dedupeKey?: string
}

export interface DeliveryResult {
  delivered: boolean
  /** Platform message id, when the send returned one. */
  messageId?: string
  /** True when the dedupe key was already delivered by an earlier call. */
  deduped?: boolean
}

export interface DeliveryOptions {
  /** Rechecked before every platform call; true means "do not send". */
  isStopped?: () => boolean
  /** Bounded set of card ids this app sent, fed to reference expansion. */
  ownMessages?: OwnMessageIds
  log?: (message: string) => void
  /** Dedupe keys retained for the process lifetime. */
  maxDedupeKeys?: number
}

const DEFAULT_MAX_DEDUPE_KEYS = 500

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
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
  private readonly log: (message: string) => void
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
      if ('card' in input) this.ownMessages?.add(messageId)
      this.remember(dedupeKey)
      return messageId ? { delivered: true, messageId } : { delivered: true }
    } catch (error) {
      this.log(`外发消息失败：${describeError(error)}`)
      return { delivered: false }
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
      this.log(`markdown 发送失败，改用纯文本：${describeError(error)}`)
    }
    if (this.isStopped()) return false
    try {
      await this.sendWithThreadFallback(target, { text }, optionsFor(options))
      this.remember(dedupeKey)
      return true
    } catch (error) {
      this.log(`纯文本发送失败：${describeError(error)}`)
      return false
    }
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
      if (options?.replyInThread !== true || this.isStopped()) throw error
      this.log(`话题回复失败，降级为普通回复：${describeError(error)}`)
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
