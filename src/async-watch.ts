// Bounded background watches for long Orca turns.
//
// When the foreground wait for a reply times out, the turn usually keeps
// running in Orca. The bridge registers one watch per (Feishu chat, bot) and
// polls `orca agent read` until the answer lands, then pushes it back through
// the original reply target. Watches live in memory; the minimal recovery
// metadata is persisted separately by `src/open-runs.ts` so a worker restart
// can re-register an unexpired watch without ever storing message text. Every
// watch is cancelled by a new foreground turn, by `/new`, by its TTL, or by
// `Bridge.stop()`.
import {
  emptyTranscriptSnapshot,
  extractTurnFailureSummary,
  extractTurnOutcome,
  handoffRef,
  handoffReplyText,
  handoffReplyTextByRef,
  hashTranscriptAnchor,
  transcriptChanged,
  transcriptSnapshot,
  type TranscriptEntry,
  type TranscriptSnapshot
} from './replies'
import type { BridgeConfig } from './config'
import type { LogLevel } from './protocol'
import {
  evaluatePolicy,
  type PolicyMessage
} from './policy'

/** One app never watches more than this many conversations at once. */
export const MAX_ASYNC_WATCHES = 20
/** A watch is dropped after this long, even when no reply ever arrives. */
export const ASYNC_WATCH_TTL_MS = 30 * 60_000
/** How often the background watcher reads the Orca transcript. */
export const ASYNC_POLL_INTERVAL_MS = 10_000

/** The subset of `ReadReplyResult` a watcher reads. */
export interface AsyncTranscript {
  state: string | null
  entries: TranscriptEntry[]
}

export interface AsyncWatchItem extends PolicyMessage {
  /** The Feishu message that started the turn; used only for policy text. */
  messageId: string
}

export interface AsyncWatchRegistration {
  /** `mappingKey(feishuChatId, bot, primaryBot)`: dedupes by conversation+bot. */
  key: string
  bot: string
  orcaChatId: string
  item: AsyncWatchItem
  /** The exact handoff body (with its `[ref: …]`) sent to the bot. */
  body?: string
  /** The handoff ref for a recovered watch whose original body is not stored. */
  handoffRef?: string
  /** The transcript fingerprint taken before the handoff was sent. */
  baseline?: TranscriptSnapshot
  /** Recovery anchor count (persisted instead of the snapshot text). */
  baselineCount?: number
  /** SHA-256 of the pre-send snapshot; recovery compares a fresh hash to it. */
  baselineEntryHash?: string
  /**
   * When the original foreground turn sent its handoff. Used only for elapsed
   * time display in `replyCardMetaFooter`; watch TTL always uses `startedAt`.
   */
  turnStartedAt?: number
  /**
   * Overrides the watch start (used by restart recovery so TTL continues from
   * the persisted `startedAt`). Defaults to `deps.now()` at registration.
   */
  startedAt?: number
  /** Per-watch TTL override; defaults to the registry's `ttlMs`. */
  ttlMs?: number
  /**
   * Marks the turn's timed-out progress card as completed after the late reply
   * is delivered. Called only after the stopped/switch/policy re-checks.
   */
  completeProgress?: () => Promise<void>
}

export interface AsyncWatch extends AsyncWatchRegistration {
  startedAt: number
  /** Effective TTL for this watch. */
  ttlMs: number
  /** The newest transcript fingerprint, to detect two stable polls. */
  lastSignature: string | null
}

/** The four terminal outcomes recognized by foreground and background waits. */
export type AsyncTerminalOutcome = 'completed' | 'failed' | 'chat_closed' | 'expired'

/**
 * What an `onReply` call settled. `retry` keeps (or re-registers) the watch so
 * a transient failure — such as an unreadable delivered-ref ring — is retried
 * by the next poll instead of silently dropping the late reply.
 */
export type AsyncReplyOutcome = 'settled' | 'retry'

/** Failure outcomes that stop a wait early and trigger a sanitized notice. */
export type AsyncTerminalFailure = Extract<AsyncTerminalOutcome, 'failed' | 'chat_closed'>

/**
 * Resolves the turn's terminal outcome from the shared `extractTurnOutcome`
 * plus the caller's chat-closed / deadline observations. A real assistant
 * reply always wins over a closed chat; an explicit failure wins over a closed
 * chat; `expired` is checked last.
 */
export function resolveTerminalOutcome(input: {
  entries: readonly TranscriptEntry[] | null | undefined
  state: string | null | undefined
  anchor: string | null | undefined
  chatClosed?: boolean
  expired?: boolean
}): AsyncTerminalOutcome | 'pending' {
  const turn = extractTurnOutcome(input.entries, input.state, input.anchor)
  if (turn === 'completed') return 'completed'
  if (turn === 'failed') return 'failed'
  if (input.chatClosed === true) return 'chat_closed'
  if (input.expired === true) return 'expired'
  return 'pending'
}

export interface AsyncWatchDeps {
  readReply(chatId: string): Promise<AsyncTranscript>
  getConfig(): BridgeConfig
  now(): number
  /** Failure and degradation logs; `level` defaults to `'info'` when omitted. */
  log(message: string, level?: LogLevel): void
  /**
   * Called whenever the watch table changes (register/cancel/stop/delivery/TTL
   * expiry) so the host can refresh its observability state. Observer errors
   * are swallowed and never disrupt the watch path.
   */
  onChange?(): void
  /**
   * Delivers the reply. Return `'retry'` when a transient store read failed
   * and the watch must stay eligible for the next poll.
   */
  onReply(watch: AsyncWatch, text: string): Promise<AsyncReplyOutcome | void>
  /**
   * Optional chat-closed probe used by restart recovery and open watches. A
   * successful read that omits the chat (or marks it closed) is terminal.
   */
  isChatClosed?(orcaChatId: string, bot: string): Promise<boolean>
  /**
   * Called when a watch ends in `failed` or `chat_closed` with no assistant
   * reply. The bridge clears recovery metadata and sends the sanitized notice.
   */
  onTerminal?(watch: AsyncWatch, outcome: AsyncTerminalFailure, summary: string): Promise<void> | void
  /** Called when a watch expires by its TTL so recovery metadata can be cleared. */
  onExpired?(watch: AsyncWatch): void
  pollIntervalMs?: number
  ttlMs?: number
  maxWatches?: number
  /** Tests drive `pollOnce()` themselves; production starts the timer. */
  autoStart?: boolean
  timer?: {
    setInterval(handler: () => void, ms: number): ReturnType<typeof setInterval>
    clearInterval(handle: ReturnType<typeof setInterval>): void
  }
}

function settledState(state: string | null | undefined): boolean {
  return state !== 'working' && state !== 'running'
}

function watchAnchor(watch: Pick<AsyncWatch, 'handoffRef' | 'body'>): string {
  if (typeof watch.handoffRef === 'string' && watch.handoffRef.trim()) return watch.handoffRef
  return typeof watch.body === 'string' ? watch.body : ''
}

function watchReplyText(
  watch: Pick<AsyncWatch, 'handoffRef' | 'body'>,
  entries: readonly TranscriptEntry[]
): string | null {
  const ref =
    typeof watch.handoffRef === 'string' && watch.handoffRef.trim()
      ? watch.handoffRef
      : watch.body
        ? handoffRef(watch.body)
        : null
  if (ref) return handoffReplyTextByRef(entries, ref)
  return watch.body ? handoffReplyText(entries, watch.body) : null
}

function watchChanged(
  watch: Pick<AsyncWatch, 'baseline' | 'baselineEntryHash'>,
  entries: readonly TranscriptEntry[]
): boolean {
  if (typeof watch.baselineEntryHash === 'string' && watch.baselineEntryHash) {
    return hashTranscriptAnchor(transcriptSnapshot(entries)) !== watch.baselineEntryHash
  }
  return transcriptChanged(watch.baseline ?? emptyTranscriptSnapshot(), entries)
}

/**
 * The async watch table. `pollOnce` is public so tests (and callers that
 * already own a timer) can advance it deterministically; the internal timer
 * only exists once a watch is registered and is always cleared when empty.
 */
export class AsyncWatchRegistry {
  private readonly watches = new Map<string, AsyncWatch>()
  /**
   * Deliveries whose `onReply` promise is still running after their watch was
   * removed. Kept separately from `watches` so the one-delivery dedupe rule
   * holds while the Bridge can still report the session as busy until the
   * send promise settles (success or failure).
   */
  private readonly delivering = new Map<string, number>()
  /**
   * Watches whose `onReply` promise is still running. A watch is removed from
   * `watches` before that await, so cancellation or replacement during the
   * await must also be able to mark the in-flight instance as cancelled and
   * keep a `'retry'` result from putting it back into the registry.
   */
  private readonly activeDeliveries = new Set<AsyncWatch>()
  private readonly cancelledDeliveries = new WeakSet<AsyncWatch>()
  private readonly deps: AsyncWatchDeps
  private readonly pollIntervalMs: number
  private readonly ttlWindowMs: number
  private readonly maxWatches: number
  private readonly autoStart: boolean
  private readonly timer: NonNullable<AsyncWatchDeps['timer']>
  private handle: ReturnType<typeof setInterval> | null = null
  private stopped = false
  private polling = false

  constructor(deps: AsyncWatchDeps) {
    this.deps = deps
    this.pollIntervalMs =
      deps.pollIntervalMs && deps.pollIntervalMs > 0 ? deps.pollIntervalMs : ASYNC_POLL_INTERVAL_MS
    this.ttlWindowMs = deps.ttlMs && deps.ttlMs > 0 ? deps.ttlMs : ASYNC_WATCH_TTL_MS
    this.maxWatches =
      deps.maxWatches && deps.maxWatches > 0 ? deps.maxWatches : MAX_ASYNC_WATCHES
    this.autoStart = deps.autoStart !== false
    this.timer = deps.timer ?? { setInterval, clearInterval }
  }

  /** The default TTL applied to watches without a per-watch override. */
  get ttlMs(): number {
    return this.ttlWindowMs
  }

  get size(): number {
    return this.watches.size
  }

  has(key: string): boolean {
    return this.watches.has(key)
  }

  /** True while an already-triggered async reply is still being delivered. */
  isDelivering(key: string): boolean {
    return (this.delivering.get(key) ?? 0) > 0
  }

  /** Snapshot of active watches (newest registration order); used by `/stop`. */
  list(): AsyncWatch[] {
    return [...this.watches.values()]
  }

  /** The active watch started by one Feishu message id, when any. */
  findByMessageId(messageId: string): AsyncWatch | null {
    for (const watch of this.watches.values()) {
      if (watch.item.messageId === messageId) return watch
    }
    return null
  }

  /**
   * Registers (or replaces) one watch. Replacing the same conversation+bot
   * watch is the dedupe rule: a new turn or `/new` must never produce two
   * pushes for one conversation. Over the cap, the oldest watch is evicted.
   */
  register(registration: AsyncWatchRegistration): void {
    if (this.stopped) return
    for (const watch of this.activeDeliveries) {
      if (watch.key === registration.key) this.cancelledDeliveries.add(watch)
    }
    this.watches.delete(registration.key)
    while (this.watches.size >= this.maxWatches) {
      const oldest = this.watches.keys().next()
      if (oldest.done) break
      this.watches.delete(oldest.value)
    }
    const startedAt =
      typeof registration.startedAt === 'number' && Number.isFinite(registration.startedAt)
        ? registration.startedAt
        : this.deps.now()
    const ttlMs =
      typeof registration.ttlMs === 'number' &&
      Number.isFinite(registration.ttlMs) &&
      registration.ttlMs > 0
        ? registration.ttlMs
        : this.ttlWindowMs
    this.watches.set(registration.key, {
      ...registration,
      startedAt,
      ttlMs,
      lastSignature: null
    })
    this.ensureTimer()
    this.notifyChange()
  }

  /** Cancels one conversation's watch. A no-op when none exists. */
  cancel(key: string): void {
    for (const watch of this.activeDeliveries) {
      if (watch.key === key) this.cancelledDeliveries.add(watch)
    }
    if (!this.watches.delete(key)) return
    if (this.watches.size === 0) this.clearTimer()
    this.notifyChange()
  }

  /**
   * Cancels every watch started by one Feishu message id (normally at most
   * one). Used by message recall so a late background push can never deliver.
   */
  cancelMessage(messageId: string): boolean {
    let cancelled = false
    let cancelledActive = false
    for (const watch of this.activeDeliveries) {
      if (watch.item.messageId !== messageId) continue
      this.cancelledDeliveries.add(watch)
      cancelledActive = true
    }
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const [key, watch] of [...this.watches]) {
      if (watch.item.messageId !== messageId) continue
      this.watches.delete(key)
      cancelled = true
    }
    if (this.watches.size === 0) this.clearTimer()
    if (cancelled) this.notifyChange()
    return cancelled || cancelledActive
  }

  /** Drops every watch and destroys the timer. */
  stop(): void {
    this.stopped = true
    const hadWatches = this.watches.size > 0
    this.watches.clear()
    this.clearTimer()
    if (hadWatches) this.notifyChange()
  }

  /**
   * Polls every watched transcript once. A reply is pushed when the transcript
   * changed after our handoff, carries assistant text, and either the state
   * settled or two consecutive polls are byte-identical (a stuck `working`
   * state must not hide a complete answer forever).
   */
  async pollOnce(): Promise<void> {
    if (this.stopped || this.polling) return
    this.polling = true
    try {
      // Snapshot the watchers: one registered while a read is in flight must
      // wait for the next poll, not join this pass midway.
      // eslint-disable-next-line unicorn/no-useless-spread
      for (const watch of [...this.watches.values()]) {
        // Object identity, not just the key: a cancel or a replacement for the
        // same key must make this snapshot stale.
        if (this.stopped || this.watches.get(watch.key) !== watch) continue
        const now = this.deps.now()
        if (now - watch.startedAt >= watch.ttlMs) {
          this.watches.delete(watch.key)
          this.deps.log(
            `异步回推已停止：超过 ${Math.round(watch.ttlMs / 60_000)} 分钟未见回复。`,
            'warn'
          )
          try {
            this.deps.onExpired?.(watch)
          } catch {
            // Cleanup observers must never disrupt the watch path.
          }
          this.notifyChange()
          continue
        }
        let chatClosed = false
        if (this.deps.isChatClosed) {
          try {
            chatClosed = await this.deps.isChatClosed(watch.orcaChatId, watch.bot)
          } catch {
            // Unknown is not closed.
            chatClosed = false
          }
          if (this.stopped || this.watches.get(watch.key) !== watch) continue
        }
        let reply: AsyncTranscript | null = null
        try {
          reply = await this.deps.readReply(watch.orcaChatId)
        } catch {
          reply = null
        }
        // While `readReply` waited, this watch may have been cancelled,
        // replaced by a new watch for the same key, or the registry stopped.
        // Re-check identity before touching the table or delivering a reply.
        if (this.stopped || this.watches.get(watch.key) !== watch) continue

        if (reply && Array.isArray(reply.entries)) {
          const signature = JSON.stringify(transcriptSnapshot(reply.entries))
          const stable = watch.lastSignature === signature
          watch.lastSignature = signature
          if (watchChanged(watch, reply.entries)) {
            const anchor = watchAnchor(watch)
            const outcome = resolveTerminalOutcome({
              entries: reply.entries,
              state: reply.state,
              anchor,
              chatClosed
            })
            if (outcome === 'failed') {
              const summary =
                extractTurnFailureSummary(reply.entries, anchor) || reply.state || ''
              this.watches.delete(watch.key)
              this.notifyChange()
              try {
                await this.deps.onTerminal?.(watch, 'failed', summary)
              } catch (error) {
                this.deps.log(
                  `异步失败提示发送失败：${error instanceof Error ? error.message : String(error)}`,
                  'error'
                )
              }
              continue
            }
            if (outcome === 'completed') {
              const text = watchReplyText(watch, reply.entries)
              if (typeof text === 'string' && text.trim()) {
                if (!settledState(reply.state) && !stable) continue
                if (this.stopped || this.watches.get(watch.key) !== watch) continue
                this.watches.delete(watch.key)
                this.markDelivering(watch.key, 1)
                this.activeDeliveries.add(watch)
                this.notifyChange()
                let retry = false
                try {
                  retry = (await this.deps.onReply(watch, text)) === 'retry'
                } catch (error) {
                  this.deps.log(
                    `异步回推失败：${error instanceof Error ? error.message : String(error)}`,
                    'error'
                  )
                } finally {
                  this.activeDeliveries.delete(watch)
                  this.markDelivering(watch.key, -1)
                }
                // A transient store failure must not lose the late reply: put
                // the same watch back unless it was cancelled or replaced while
                // the delivery was in flight (or the registry was stopped).
                if (
                  retry &&
                  !this.stopped &&
                  !this.watches.has(watch.key) &&
                  !this.cancelledDeliveries.has(watch)
                ) {
                  while (this.watches.size >= this.maxWatches) {
                    const oldest = this.watches.keys().next()
                    if (oldest.done) break
                    this.watches.delete(oldest.value)
                  }
                  this.watches.set(watch.key, watch)
                  this.ensureTimer()
                  this.notifyChange()
                }
                continue
              }
            }
          }
        }

        if (chatClosed) {
          if (this.stopped || this.watches.get(watch.key) !== watch) continue
          this.watches.delete(watch.key)
          this.notifyChange()
          try {
            await this.deps.onTerminal?.(watch, 'chat_closed', '')
          } catch (error) {
            this.deps.log(
              `异步失败提示发送失败：${error instanceof Error ? error.message : String(error)}`,
              'error'
            )
          }
        }
      }
    } finally {
      this.polling = false
      if (this.watches.size === 0) this.clearTimer()
    }
  }

  /**
   * Re-checks the *current* access policy before an async push. The original
   * message was authorized when it arrived; if the owner has since removed the
   * sender or the group, or disabled groups, the push must be dropped rather
   * than leak a result outside the allowlist.
   */
  isStillAuthorized(watch: AsyncWatch): boolean {
    return asyncPushStillAllowed(watch.item, this.deps.getConfig(), this.deps.now())
  }

  private notifyChange(): void {
    try {
      this.deps.onChange?.()
    } catch {
      // An observer failure must never disrupt the watch path.
    }
  }

  private markDelivering(key: string, delta: number): void {
    const next = (this.delivering.get(key) ?? 0) + delta
    if (next <= 0) this.delivering.delete(key)
    else this.delivering.set(key, next)
  }

  private ensureTimer(): void {
    if (!this.autoStart || this.handle || this.watches.size === 0) return
    this.handle = this.timer.setInterval(() => {
      void this.pollOnce()
    }, this.pollIntervalMs)
    // An idle plugin must never keep the worker process alive.
    const handle = this.handle as { unref?: () => void }
    handle.unref?.()
  }

  private clearTimer(): void {
    if (!this.handle) return
    this.timer.clearInterval(this.handle)
    this.handle = null
  }
}

/**
 * The access policy for a delayed push. Staleness and the mention rule belong
 * to the incoming message; here only the allowlists and the group switch
 * matter. `evaluatePolicy` is still the single source of truth for every
 * allowlist check, so the two paths cannot drift.
 */
export function asyncPushStillAllowed(
  item: PolicyMessage,
  config: BridgeConfig,
  now: number
): boolean {
  const decision = evaluatePolicy(item, config, { now, staleMs: Number.POSITIVE_INFINITY })
  if (!decision.allowed) return false
  // A task admitted as full access must not silently downgrade to the
  // read-only tier while it runs: the late push would still use the original
  // full-access identity and local image/file capability. Originally read-only
  // tasks keep their allowed decision and their narrowed outbound path.
  if (item.accessLevel === 'read-only') return true
  return decision.accessLevel === 'full'
}
