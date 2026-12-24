// The in-place "processing" card: builds the Feishu v1 card JSON and throttles
// `im.v1.message.patch` updates. Shows a thinking summary, tool names/states and
// one-line tool detail/output when the local Orca journal is readable; falls
// back to tool names and states alone (see `src/journal.ts`).
import { sanitizeCliText } from './cli'
import type { ProgressView } from './replies'
import type { LogLevel } from './protocol'

export type ProgressStatus = 'working' | 'done' | 'timeout' | 'failed' | 'stopped' | 'cancelled'

export interface ProgressCardInput {
  status: ProgressStatus
  botName: string
  startedAt: number
  now: number
  view: ProgressView
  maxSteps?: number
  /** Show thinking, tool arguments, output, pending and error. Default true. */
  detail?: boolean
  /** Extra plain-text context, shown on the detail card only. */
  context?: string
  /** When present on a working card, render the callback stop button. */
  stop?: { profileId: string; messageId: string }
}

interface StatusMeta {
  title: string
  template: string
  label: string
}

const STATUS: Record<ProgressStatus, StatusMeta> = {
  working: { title: 'Orca Bot 处理中…', template: 'blue', label: '处理中' },
  done: { title: '✅ 已完成', template: 'green', label: '完成' },
  timeout: { title: '⏱ 等待超时', template: 'orange', label: '超时' },
  failed: { title: '❌ 回复转发失败', template: 'red', label: '失败' },
  stopped: { title: '⏹ 已停止', template: 'grey', label: '已停止' },
  cancelled: { title: '💬 回复', template: 'grey', label: '已取消' }
}

const DEFAULTS = {
  maxSteps: 8,
  minIntervalMs: 1500,
  heartbeatMs: 10_000,
  maxFailures: 3
} as const

const FOOTER_DETAIL = '含思考摘要、工具命令与输出摘要（已脱敏）'
const FOOTER_BASIC = '仅显示状态与工具进度'

/**
 * Secret-looking values in tool arguments, thinking and output. Redaction is a
 * last-resort safety net: everything still goes only to a trusted DM, but a
 * token pasted into a command must never render on a card.
 */
const SECRET_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  // Provider API keys such as `sk-…` / `sk-proj-…`.
  [/\bsk-[A-Za-z0-9_-]{8,}/gi, '[已隐藏]'],
  // GitHub tokens (`ghp_…`, `gho_…`, `ghs_…`, `ghu_…`, `ghr_…`).
  [/\bgh[pousr]_[A-Za-z0-9]{8,}/gi, '[已隐藏]'],
  // AWS access key ids.
  [/\bAKIA[0-9A-Z]{12,}\b/gi, '[已隐藏]'],
  // HTTP authorization headers; token-shaped values only, so prose stays intact.
  [/\bBearer\s+[A-Za-z0-9\-._~+/]{8,}=*/gi, 'Bearer [已隐藏]'],
  // `app_secret=…`, `"access_token": "…"`, `?token=…` and friends.
  [
    /\b(app_secret|client_secret|secret_key|access_token|refresh_token|api_?key|token|password|passwd)\b(\s*["']?\s*[:=]\s*)(["']?)[^\s"',;&]+/gi,
    '$1$2$3[已隐藏]'
  ]
]

/** Replaces common credential patterns with `[已隐藏]`. */
export function redactSecrets(text: string): string {
  if (!text) return ''
  let out = text
  for (const [pattern, replacement] of SECRET_PATTERNS) out = out.replace(pattern, replacement)
  return out
}

/** Strips CLI noise, redacts credentials, then truncates for the card. */
function cardText(value: string | undefined, maxLength: number): string {
  if (!value) return ''
  return sanitizeCliText(redactSecrets(value), maxLength)
}

/** A single step's icon; an unknown or missing state gets a neutral bullet. */
export function stepIcon(state: string | undefined): string {
  switch (state) {
    case 'completed':
    case 'complete':
    case 'done':
    case 'success':
    case 'succeeded':
      return '✅'
    case 'failed':
    case 'error':
      return '❌'
    case 'running':
    case 'working':
    case 'in_progress':
    case 'pending':
      return '🔄'
    default:
      return '•'
  }
}

function elapsedSeconds(startedAt: number, now: number): number {
  if (!Number.isFinite(startedAt) || !Number.isFinite(now)) return 0
  return Math.max(0, Math.round((now - startedAt) / 1000))
}

function describeError(error: unknown): string {
  if (error instanceof Error) return sanitizeCliText(error.message)
  return sanitizeCliText(String(error))
}

/**
 * Builds a Feishu v1 card. Everything is `plain_text` on purpose: message text
 * can contain markdown, and a `lark_md` body would let it style the card.
 *
 * `detail: false` renders the group-safe basic card: status, tool names/states
 * and elapsed time only. Thinking, tool arguments, output, pending approvals and
 * errors are omitted, because any group member can read that card.
 */
export function buildProgressCard(input: ProgressCardInput): object {
  const detail = input.detail !== false
  const meta = STATUS[input.status] ?? STATUS.working
  const maxSteps = Number.isFinite(input.maxSteps)
    ? Math.max(0, Math.trunc(input.maxSteps as number))
    : DEFAULTS.maxSteps
  const elapsed = elapsedSeconds(input.startedAt, input.now)

  const elements: object[] = [
    {
      tag: 'div',
      text: {
        tag: 'plain_text',
        content: `Bot：${cardText(input.botName, 60) || '（未命名）'}\n状态：${meta.label}\n已用：${elapsed}s`
      }
    }
  ]

  const context = detail ? cardText(input.context, 300) : ''
  if (context) {
    elements.push({ tag: 'div', text: { tag: 'plain_text', content: context } })
  }

  const thinking = detail ? cardText(input.view.thinking, 200) : ''
  if (thinking) {
    elements.push({
      tag: 'div',
      text: { tag: 'plain_text', content: `💭 ${thinking}` }
    })
  }

  const steps = input.view.steps
  if (steps.length > 0) {
    const shown = maxSteps > 0 ? steps.slice(0, maxSteps) : []
    const lines: string[] = []
    for (const step of shown) {
      const name = cardText(step.name, 60) || '工具'
      if (!detail) {
        lines.push(`${stepIcon(step.state)} ${name}`)
        continue
      }
      const stepDetail = cardText(step.detail, 90)
      lines.push(`${stepIcon(step.state)} ${name}${stepDetail ? `：${stepDetail}` : ''}`)
      const output = cardText(step.output, 120)
      if (output) lines.push(`   ↳ ${output}`)
    }
    const hidden = steps.length - shown.length
    if (hidden > 0) lines.push(`…还有 ${hidden} 步`)
    elements.push({ tag: 'div', text: { tag: 'plain_text', content: lines.join('\n') } })
  } else if (input.status === 'working' && !input.view.pending && !input.view.error) {
    elements.push({ tag: 'div', text: { tag: 'plain_text', content: '等待 Bot 开始…' } })
  }

  if (detail && input.view.pending) {
    elements.push({
      tag: 'div',
      text: { tag: 'plain_text', content: `⏳ 等待确认：${cardText(input.view.pending, 200)}` }
    })
  }

  if (detail && input.view.error) {
    elements.push({
      tag: 'div',
      text: { tag: 'plain_text', content: `⚠️ ${cardText(input.view.error, 200)}` }
    })
  }

  if (input.status === 'working' && input.stop) {
    elements.push({
      tag: 'action',
      actions: [
        {
          tag: 'button',
          text: { tag: 'plain_text', content: '停止等待' },
          type: 'default',
          value: {
            kind: 'orca_turn_stop',
            profileId: input.stop.profileId,
            messageId: input.stop.messageId
          }
        }
      ]
    })
  }

  elements.push({
    tag: 'note',
    elements: [{ tag: 'plain_text', content: detail ? FOOTER_DETAIL : FOOTER_BASIC }]
  })

  return {
    config: { wide_screen_mode: true },
    header: { template: meta.template, title: { tag: 'plain_text', content: meta.title } },
    elements
  }
}

export interface ProgressCardChannel {
  updateCard?: (messageId: string, card: object) => Promise<void>
  recallMessage?: (messageId: string) => Promise<void>
}

export interface ProgressCardOptions {
  minIntervalMs?: number
  heartbeatMs?: number
  maxFailures?: number
  botName?: string
  startedAt?: number
  now?: () => number
  maxSteps?: number
  /** Render the full detail card; false renders the group-safe basic card. */
  detail?: boolean
  /** Extra context line for a detail card (group name, original message). */
  context?: string
  /**
   * Rechecked synchronously immediately before every `updateCard`. A queued
   * update, a forced `finish` or a late `complete` must not write after the
   * Bridge stopped or its owner was retired. Absent means always active.
   *
   * This is deliberately separate from the card's own `stopped`: `complete`
   * still bypasses a local `finish(timeout)`/`dispose`, but never an owner
   * stop/retire.
   */
  isActive?: () => boolean
  /** Optional stop button identity rendered on the working card only. */
  stop?: { profileId: string; messageId: string }
  /**
   * Checked only by `markStopped`, which may write after a local `finish` or
   * `dispose` caused by user cancellation, but never after the owner retired.
   */
  isOwnerActive?: () => boolean
}

/**
 * Owns one already-sent card. `update` is throttled and skips unchanged
 * summaries; `finish` is forced. After repeated failures it recalls the card
 * once and goes quiet, so the caller falls back to a plain-text notice.
 */
export class ProgressCard {
  private readonly channel: ProgressCardChannel
  private readonly messageId: string
  private readonly log: (message: string, level?: LogLevel) => void
  private readonly minIntervalMs: number
  private readonly heartbeatMs: number
  private readonly maxFailures: number
  private readonly botName: string
  private readonly startedAt: number
  private readonly now: () => number
  private readonly maxSteps: number
  private readonly detail: boolean
  private readonly context: string | undefined
  private readonly isActive: () => boolean
  private readonly stopIdentity: { profileId: string; messageId: string } | undefined
  private readonly isOwnerActive: () => boolean

  private lastSummary: string | null = null
  private lastAttemptAt = Number.NEGATIVE_INFINITY
  private failures = 0
  private stopped = false
  private recalled = false
  private chain: Promise<void> = Promise.resolve()

  constructor(
    channel: ProgressCardChannel,
    messageId: string,
    log: (message: string, level?: LogLevel) => void,
    options: ProgressCardOptions = {}
  ) {
    this.channel = channel
    this.messageId = messageId
    this.log = log
    this.now = options.now ?? Date.now
    this.minIntervalMs = options.minIntervalMs ?? DEFAULTS.minIntervalMs
    this.heartbeatMs =
      typeof options.heartbeatMs === 'number' && options.heartbeatMs > 0
        ? options.heartbeatMs
        : DEFAULTS.heartbeatMs
    this.maxFailures =
      typeof options.maxFailures === 'number' && options.maxFailures > 0
        ? options.maxFailures
        : DEFAULTS.maxFailures
    this.botName = options.botName ?? ''
    this.startedAt = typeof options.startedAt === 'number' ? options.startedAt : this.now()
    this.maxSteps = options.maxSteps ?? DEFAULTS.maxSteps
    this.detail = options.detail !== false
    this.context = options.context
    this.isActive = options.isActive ?? (() => true)
    this.stopIdentity = options.stop
    this.isOwnerActive = options.isOwnerActive ?? this.isActive
  }

  /** A throttled update; a no-op when disabled, throttled or unchanged. */
  update(view: ProgressView, status: ProgressStatus = 'working'): Promise<void> {
    if (this.stopped) return Promise.resolve()
    const summary = this.summary(status, view)
    if (summary === this.lastSummary) return Promise.resolve()
    const now = this.now()
    if (now - this.lastAttemptAt < this.minIntervalMs) return Promise.resolve()
    this.lastAttemptAt = now
    return this.enqueue(status, view, summary, false).then(() => undefined)
  }

  /** A forced terminal update; resolves to whether the card was written. */
  async finish(status: ProgressStatus, view: ProgressView): Promise<boolean> {
    if (this.stopped) return false
    const written = await this.enqueue(status, view, this.summary(status, view), false)
    this.stopped = true
    return written
  }

  /**
   * A late terminal update for a card that already finished as `timeout`.
   * Async results arrive after `finish`, so this bypasses the stopped gate but
   * still respects a recalled card and the single writer chain.
   */
  async complete(view: ProgressView): Promise<boolean> {
    if (this.recalled) return false
    const written = await this.enqueue('done', view, this.summary('done', view), true)
    this.stopped = true
    return written
  }

  /**
   * Explicit user stop: bypasses the local working gate so a recalled or
   * cancelled turn can turn its card into `stopped` and remove the button,
   * while still respecting the owner-active gate.
   */
  async markStopped(view: ProgressView): Promise<boolean> {
    if (this.stopped || this.recalled) return false
    const written = await this.enqueue('stopped', view, this.summary('stopped', view), false, true)
    this.stopped = true
    return written
  }

  /**
   * Gentle non-user cancellation (for example the sender recalled the source
   * message): mirrors the streaming card's `💬 回复` ending, keeps the content
   * and removes the stop button without ever claiming `⏹ 已停止`.
   */
  async markCancelled(view: ProgressView): Promise<boolean> {
    if (this.stopped || this.recalled) return false
    const written = await this.enqueue('cancelled', view, this.summary('cancelled', view), false, true)
    this.stopped = true
    return written
  }

  dispose(): void {
    this.stopped = true
  }

  private summary(status: ProgressStatus, view: ProgressView): string {
    const elapsed = Math.max(0, this.now() - this.startedAt)
    const bucket = Math.floor(elapsed / this.heartbeatMs)
    return JSON.stringify([
      status,
      view.steps.map((step) => [
        step.name,
        step.state ?? '',
        step.detail ?? '',
        step.output ?? ''
      ]),
      view.thinking ?? '',
      view.pending ?? '',
      view.error ?? '',
      bucket
    ])
  }

  private enqueue(
    status: ProgressStatus,
    view: ProgressView,
    summary: string,
    force: boolean,
    bypassLocalStop = false
  ): Promise<boolean> {
    const run = this.chain.then(
      () => this.apply(status, view, summary, force, bypassLocalStop),
      () => this.apply(status, view, summary, force, bypassLocalStop)
    )
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private async apply(
    status: ProgressStatus,
    view: ProgressView,
    summary: string,
    force: boolean,
    bypassLocalStop = false
  ): Promise<boolean> {
    if (this.stopped && !force && !bypassLocalStop) return false
    if (this.recalled) return false
    // The owner gate is independent of `force`: a queued update or a late
    // `complete` that was enqueued before a stop/retire still runs through the
    // card chain, so the decision must be made here, immediately before the
    // direct `updateCard` call — not when the operation was enqueued.
    if (!(bypassLocalStop ? this.isOwnerActive() : this.isActive())) return false
    const updateCard = this.channel.updateCard
    if (typeof updateCard !== 'function') {
      this.stopped = true
      return false
    }
    try {
      await updateCard.call(
        this.channel,
        this.messageId,
        buildProgressCard({
          status,
          botName: this.botName,
          startedAt: this.startedAt,
          now: this.now(),
          view,
          maxSteps: this.maxSteps,
          detail: this.detail,
          context: this.context,
          ...(this.stopIdentity && status === 'working' ? { stop: this.stopIdentity } : {})
        })
      )
      this.lastSummary = summary
      this.lastAttemptAt = this.now()
      this.failures = 0
      return true
    } catch (error) {
      this.failures += 1
      if (this.failures === 1) this.log(`进度卡片更新失败：${describeError(error)}`, 'warn')
      if (this.failures >= this.maxFailures) await this.recall()
      return false
    }
  }

  private async recall(): Promise<void> {
    this.stopped = true
    if (this.recalled) return
    this.recalled = true
    const recallMessage = this.channel.recallMessage
    if (typeof recallMessage !== 'function') return
    try {
      await recallMessage.call(this.channel, this.messageId)
    } catch (error) {
      this.log(`撤回进度卡片失败：${describeError(error)}`, 'warn')
    }
  }
}

export type ProgressCardLevel = 'basic' | 'detail'

export interface ProgressCardBinding {
  card: ProgressCard
  level: ProgressCardLevel
  /** The card in the Feishu conversation; its write result drives notices. */
  primary?: boolean
}

/**
 * One or two independent cards for a single Feishu message: the basic group card
 * and an optional private detail card. Each card keeps its own throttle, failure
 * count and recall, so a broken DM card never stops the group card (or replies).
 */
export class ProgressCards {
  private readonly bindings: ProgressCardBinding[]

  constructor(bindings: ProgressCardBinding[]) {
    this.bindings = bindings
  }

  /** True when any card shows full detail, so the journal is worth reading. */
  get needsDetail(): boolean {
    return this.bindings.some((binding) => binding.level === 'detail')
  }

  async update(
    basic: ProgressView,
    detail: ProgressView | null,
    status: ProgressStatus = 'working'
  ): Promise<void> {
    await Promise.all(
      this.bindings.map((binding) => binding.card.update(this.viewFor(binding, basic, detail), status))
    )
  }

  /**
   * Forced terminal update; resolves to whether the primary (conversation) card
   * was written. A detail-only set has no primary — the group card failed to
   * post — so it reports false and the caller still sends the text notice.
   */
  async finish(
    status: ProgressStatus,
    basic: ProgressView,
    detail: ProgressView | null
  ): Promise<boolean> {
    const results = await Promise.all(
      this.bindings.map(async (binding) => ({
        primary: binding.primary === true,
        written: await binding.card.finish(status, this.viewFor(binding, basic, detail))
      }))
    )
    const primary = results.find((result) => result.primary)
    return primary ? primary.written : false
  }

  /**
   * Updates every card to `done` after a late async result. Mirrors `finish`:
   * returns whether the primary (conversation) card was written.
   */
  async complete(basic: ProgressView, detail: ProgressView | null): Promise<boolean> {
    const results = await Promise.all(
      this.bindings.map(async (binding) => ({
        primary: binding.primary === true,
        written: await binding.card.complete(this.viewFor(binding, basic, detail))
      }))
    )
    const primary = results.find((result) => result.primary)
    return primary ? primary.written : false
  }

  /** Marks every card `⏹ 已停止` and removes its stop button; returns primary written. */
  async stop(basic: ProgressView, detail: ProgressView | null): Promise<boolean> {
    const results = await Promise.all(
      this.bindings.map(async (binding) => ({
        primary: binding.primary === true,
        written: await binding.card.markStopped(this.viewFor(binding, basic, detail))
      }))
    )
    const primary = results.find((result) => result.primary)
    return primary ? primary.written : false
  }

  /** Gentle non-user cancellation (`💬 回复`, never `⏹ 已停止`); returns primary written. */
  async cancel(basic: ProgressView, detail: ProgressView | null): Promise<boolean> {
    const results = await Promise.all(
      this.bindings.map(async (binding) => ({
        primary: binding.primary === true,
        written: await binding.card.markCancelled(this.viewFor(binding, basic, detail))
      }))
    )
    const primary = results.find((result) => result.primary)
    return primary ? primary.written : false
  }

  dispose(): void {
    for (const binding of this.bindings) binding.card.dispose()
  }

  private viewFor(
    binding: ProgressCardBinding,
    basic: ProgressView,
    detail: ProgressView | null
  ): ProgressView {
    return binding.level === 'detail' ? (detail ?? basic) : basic
  }
}
