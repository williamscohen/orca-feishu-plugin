// The in-place "processing" card: builds the Feishu v1 card JSON and throttles
// `im.v1.message.patch` updates. Shows a thinking summary, tool names/states and
// one-line tool detail/output when the local Orca journal is readable; falls
// back to tool names and states alone (see `src/journal.ts`).
import { sanitizeCliText } from './cli'
import type { ProgressView } from './replies'

export type ProgressStatus = 'working' | 'done' | 'timeout' | 'failed'

export interface ProgressCardInput {
  status: ProgressStatus
  botName: string
  startedAt: number
  now: number
  view: ProgressView
  maxSteps?: number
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
  failed: { title: '❌ 回复转发失败', template: 'red', label: '失败' }
}

const DEFAULTS = {
  maxSteps: 8,
  minIntervalMs: 1500,
  heartbeatMs: 10_000,
  maxFailures: 3
} as const

const FOOTER = '含思考摘要、工具命令与输出摘要'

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
 */
export function buildProgressCard(input: ProgressCardInput): object {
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
        content: `Bot：${input.botName || '（未命名）'}\n状态：${meta.label}\n已用：${elapsed}s`
      }
    }
  ]

  const thinking = sanitizeCliText(input.view.thinking ?? '', 200)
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
      const detail = sanitizeCliText(step.detail ?? '', 90)
      lines.push(`${stepIcon(step.state)} ${step.name}${detail ? `：${detail}` : ''}`)
      const output = sanitizeCliText(step.output ?? '', 120)
      if (output) lines.push(`   ↳ ${output}`)
    }
    const hidden = steps.length - shown.length
    if (hidden > 0) lines.push(`…还有 ${hidden} 步`)
    elements.push({ tag: 'div', text: { tag: 'plain_text', content: lines.join('\n') } })
  } else if (input.status === 'working' && !input.view.pending && !input.view.error) {
    elements.push({ tag: 'div', text: { tag: 'plain_text', content: '等待 Bot 开始…' } })
  }

  if (input.view.pending) {
    elements.push({
      tag: 'div',
      text: { tag: 'plain_text', content: `⏳ 等待确认：${input.view.pending}` }
    })
  }

  if (input.view.error) {
    elements.push({ tag: 'div', text: { tag: 'plain_text', content: `⚠️ ${input.view.error}` } })
  }

  elements.push({ tag: 'note', elements: [{ tag: 'plain_text', content: FOOTER }] })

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
}

/**
 * Owns one already-sent card. `update` is throttled and skips unchanged
 * summaries; `finish` is forced. After repeated failures it recalls the card
 * once and goes quiet, so the caller falls back to a plain-text notice.
 */
export class ProgressCard {
  private readonly channel: ProgressCardChannel
  private readonly messageId: string
  private readonly log: (message: string) => void
  private readonly minIntervalMs: number
  private readonly heartbeatMs: number
  private readonly maxFailures: number
  private readonly botName: string
  private readonly startedAt: number
  private readonly now: () => number
  private readonly maxSteps: number

  private lastSummary: string | null = null
  private lastAttemptAt = Number.NEGATIVE_INFINITY
  private failures = 0
  private stopped = false
  private recalled = false
  private chain: Promise<void> = Promise.resolve()

  constructor(
    channel: ProgressCardChannel,
    messageId: string,
    log: (message: string) => void,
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
  }

  /** A throttled update; a no-op when disabled, throttled or unchanged. */
  update(view: ProgressView, status: ProgressStatus = 'working'): Promise<void> {
    if (this.stopped) return Promise.resolve()
    const summary = this.summary(status, view)
    if (summary === this.lastSummary) return Promise.resolve()
    const now = this.now()
    if (now - this.lastAttemptAt < this.minIntervalMs) return Promise.resolve()
    this.lastAttemptAt = now
    return this.enqueue(status, view, summary).then(() => undefined)
  }

  /** A forced terminal update; resolves to whether the card was written. */
  async finish(status: ProgressStatus, view: ProgressView): Promise<boolean> {
    if (this.stopped) return false
    const written = await this.enqueue(status, view, this.summary(status, view))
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

  private enqueue(status: ProgressStatus, view: ProgressView, summary: string): Promise<boolean> {
    const run = this.chain.then(
      () => this.apply(status, view, summary),
      () => this.apply(status, view, summary)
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
    summary: string
  ): Promise<boolean> {
    if (this.stopped) return false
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
          maxSteps: this.maxSteps
        })
      )
      this.lastSummary = summary
      this.lastAttemptAt = this.now()
      this.failures = 0
      return true
    } catch (error) {
      this.failures += 1
      if (this.failures === 1) this.log(`进度卡片更新失败：${describeError(error)}`)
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
      this.log(`撤回进度卡片失败：${describeError(error)}`)
    }
  }
}
