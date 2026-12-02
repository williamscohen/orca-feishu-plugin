// The per-Feishu-chat bridge loop:
//   policy + dedup -> one in-flight handoff per Feishu chat -> discover the new
//   Orca chat when needed -> snapshot the transcript -> send the handoff ->
//   poll `bot chats` + `agent read` -> forward the new assistant reply back.
// At most one handoff per Feishu chat is in flight; replies time out after ~2 min.
import { chunkText, stripAnsi } from './chunk'
import { Deduper } from './dedup'
import { discoverNewChat } from './discovery'
import { MappingStore } from './mapping'
import {
  evaluatePolicy,
  isAllowlistRefusal,
  type Decision,
  type PolicyMessage
} from './policy'
import {
  emptyTranscriptSnapshot,
  handoffEntryIndex,
  handoffReplyText,
  progressView,
  transcriptChanged,
  transcriptSnapshot,
  type BotChatView,
  type ProgressView,
  type TranscriptEntry,
  type TranscriptSnapshot
} from './replies'
import type { BridgeConfig } from './config'
import type { LastRefused } from './protocol'
import { sanitizeCliText, type ReadReplyResult } from './cli'
import { ProgressCard, buildProgressCard } from './progress'
import { JournalProgressReader, type JournalProgress } from './journal'

export interface BridgeGateway {
  listChats(bot: string): Promise<BotChatView[]>
  readReply(chatId: string): Promise<ReadReplyResult>
  sendHandoff(options: { bot: string; chat: string; subject: string; body: string }): Promise<void>
}

export interface ChannelPort {
  send(
    chatId: string,
    input: { markdown: string } | { text: string } | { card: object },
    options?: { replyTo?: string }
  ): Promise<{ messageId?: string } | unknown>
  /** In-place card update; must exist before the bridge posts a progress card. */
  updateCard?(messageId: string, card: object): Promise<void>
  recallMessage?(messageId: string): Promise<void>
}

export interface IncomingMessage extends PolicyMessage {
  messageId: string
  senderName?: string
  chatName?: string
}

export interface BridgeOptions {
  pollIntervalMs?: number
  replyTimeoutMs?: number
  newChatTimeoutMs?: number
  newChatPollMs?: number
  chunkLimit?: number
  staleMs?: number
}

const DEFAULTS = {
  pollIntervalMs: 2000,
  replyTimeoutMs: 120_000,
  newChatTimeoutMs: 10_000,
  newChatPollMs: 400,
  chunkLimit: 4000,
  staleMs: 5 * 60 * 1000
}

export const NOTIFY = {
  noBot: '尚未选择 Orca Bot。请在 Orca 的 Feishu 面板中选择一个 Bot。',
  createFailed: '未能在 Orca 中创建 Bot 会话。请检查所选 Bot 是否可用，然后重试。',
  timedOut: '⏱ 等待机器人回复超时（约 2 分钟）。请稍后在 Orca 中查看结果。',
  forwardFailed: '机器人回复转发失败，请稍后在 Orca 中查看。'
} as const

/** A short, single-line title built only from names, never from message text. */
export function sanitizeLabel(raw: string | undefined | null, fallback: string): string {
  const cleaned = stripAnsi(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  return cleaned || fallback
}

export function buildSubject(message: IncomingMessage): string {
  return `Feishu: ${sanitizeLabel(message.senderName || message.chatName, 'message')}`
}

export function buildBody(message: IncomingMessage): string {
  const sender = sanitizeLabel(message.senderName, '用户')
  const text = (message.content ?? '').trim()
  if (message.chatType === 'p2p') return `[Feishu DM] ${sender}: ${text}`
  const group = sanitizeLabel(message.chatName, '群聊')
  return `[Feishu group] ${group} / ${sender}: ${text}`
}

interface QueueState {
  items: IncomingMessage[]
  running: boolean
}

export interface BridgeDeps {
  gateway: BridgeGateway
  channel: ChannelPort
  mappings: MappingStore
  getConfig: () => BridgeConfig
  log: (message: string) => void
  onRefused?: (refused: LastRefused) => void | Promise<void>
  dedup?: Deduper
  options?: BridgeOptions
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /** Rich progress from the local Orca chat log; tests inject this. */
  journal?: JournalProgressReader
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

export class Bridge {
  private readonly gateway: BridgeGateway
  private readonly channel: ChannelPort
  private readonly mappings: MappingStore
  private readonly getConfig: () => BridgeConfig
  private readonly log: (message: string) => void
  private readonly onRefused?: (refused: LastRefused) => void | Promise<void>
  private readonly dedup: Deduper
  private readonly pollIntervalMs: number
  private readonly replyTimeoutMs: number
  private readonly newChatTimeoutMs: number
  private readonly newChatPollMs: number
  private readonly chunkLimit: number
  private readonly staleMs: number
  private readonly now: () => number
  private readonly sleep: (ms: number) => Promise<void>
  private journal: JournalProgressReader | null
  private journalResolved: boolean

  private readonly queues = new Map<string, QueueState>()
  private readonly idleWaiters: Array<() => void> = []
  private stopped = false

  constructor(deps: BridgeDeps) {
    this.gateway = deps.gateway
    this.channel = deps.channel
    this.mappings = deps.mappings
    this.getConfig = deps.getConfig
    this.log = deps.log
    this.onRefused = deps.onRefused
    this.dedup = deps.dedup ?? new Deduper()
    this.pollIntervalMs = deps.options?.pollIntervalMs ?? DEFAULTS.pollIntervalMs
    this.replyTimeoutMs = deps.options?.replyTimeoutMs ?? DEFAULTS.replyTimeoutMs
    this.newChatTimeoutMs = deps.options?.newChatTimeoutMs ?? DEFAULTS.newChatTimeoutMs
    this.newChatPollMs = deps.options?.newChatPollMs ?? DEFAULTS.newChatPollMs
    this.chunkLimit = deps.options?.chunkLimit ?? DEFAULTS.chunkLimit
    this.staleMs = deps.options?.staleMs ?? DEFAULTS.staleMs
    this.now = deps.now ?? Date.now
    this.sleep = deps.sleep ?? defaultSleep
    this.journal = deps.journal ?? null
    this.journalResolved = deps.journal !== undefined
  }

  /**
   * Applies policy and dedup, then queues the message for its Feishu chat.
   * Returns the policy decision so callers and tests can see why a message was dropped.
   */
  async handleMessage(message: IncomingMessage): Promise<Decision> {
    if (this.stopped) return { allowed: false, reason: 'stale' }
    const decision = evaluatePolicy(message, this.getConfig(), {
      now: this.now(),
      staleMs: this.staleMs
    })
    if (!decision.allowed) {
      if (isAllowlistRefusal(decision.reason)) {
        const refused: LastRefused = {
          kind: message.chatType === 'p2p' ? 'dm' : 'group',
          id: message.chatType === 'p2p' ? message.senderId : message.chatId,
          at: this.now()
        }
        try {
          await this.onRefused?.(refused)
        } catch {
          // Recording the helper must never block message handling.
        }
      }
      return decision
    }
    if (!this.dedup.first(message.messageId, this.now())) {
      return { allowed: false, reason: 'duplicate' }
    }
    this.enqueue(message)
    return decision
  }

  stop(): void {
    this.stopped = true
    for (const queue of this.queues.values()) queue.items.length = 0
    this.queues.clear()
    if (this.journalResolved && this.journal) {
      try {
        this.journal.close()
      } catch {
        // Closing the read-only journal is best-effort.
      }
    }
    this.settleIdle()
  }

  /** Resolves when every queue has drained. */
  whenIdle(): Promise<void> {
    if ([...this.queues.values()].every((queue) => !queue.running && queue.items.length === 0)) {
      return Promise.resolve()
    }
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  private enqueue(message: IncomingMessage): void {
    let queue = this.queues.get(message.chatId)
    if (!queue) {
      queue = { items: [], running: false }
      this.queues.set(message.chatId, queue)
    }
    queue.items.push(message)
    if (!queue.running) void this.drain(message.chatId)
  }

  private async drain(chatId: string): Promise<void> {
    const queue = this.queues.get(chatId)
    if (!queue || queue.running) return
    queue.running = true
    try {
      while (!this.stopped && queue.items.length > 0) {
        const item = queue.items.shift()
        if (!item) break
        try {
          await this.process(item)
        } catch (error) {
          this.log(`处理消息失败：${describeError(error)}`)
        }
      }
    } finally {
      queue.running = false
      if (queue.items.length === 0) this.queues.delete(chatId)
      this.settleIdle()
    }
  }

  private async process(item: IncomingMessage): Promise<void> {
    const bot = this.getConfig().botName.trim()
    if (!bot) {
      await this.notify(item, NOTIFY.noBot, false)
      return
    }

    const mapping = await this.mappings.get(item.chatId)
    let chats: BotChatView[] = []
    try {
      chats = await this.gateway.listChats(bot)
    } catch (error) {
      this.log(`读取 Bot 会话失败：${describeError(error)}`)
    }

    let orcaChatId = mapping?.orcaChatId ?? null
    let existing = orcaChatId ? chats.find((chat) => chat.id === orcaChatId && !chat.closed) : undefined
    if (!existing && orcaChatId) {
      // The mapped chat is gone or closed: start over rather than dead-end.
      await this.mappings.remove(item.chatId)
      orcaChatId = null
    }

    const subject = buildSubject(item)
    const body = buildBody(item)
    // Snapshot the transcript before sending: a reply is only forwarded when
    // the transcript changes after this point, so an older reply still in the
    // window can never be mistaken for the current turn's answer.
    let baseline: TranscriptSnapshot = emptyTranscriptSnapshot()
    let sentAt: number

    if (!orcaChatId) {
      let beforeIds = new Set(chats.map((chat) => chat.id))
      try {
        beforeIds = new Set((await this.gateway.listChats(bot)).map((chat) => chat.id))
      } catch {
        // Use the earlier snapshot.
      }
      sentAt = this.now()
      await this.gateway.sendHandoff({ bot, chat: 'new', subject, body })
      const discovered = await discoverNewChat({
        listChats: () => this.gateway.listChats(bot),
        beforeIds,
        subject,
        timeoutMs: this.newChatTimeoutMs,
        intervalMs: this.newChatPollMs,
        now: this.now,
        sleep: this.sleep
      })
      if (!discovered) {
        this.log('新建 Bot 会话后没有找到新的会话 id')
        await this.notify(item, NOTIFY.createFailed, false)
        return
      }
      orcaChatId = discovered.id
      await this.mappings.set(item.chatId, orcaChatId, this.now())
    } else {
      baseline = await this.readSnapshot(orcaChatId)
      sentAt = this.now()
      await this.gateway.sendHandoff({ bot, chat: orcaChatId, subject, body })
    }

    const card = await this.startProgressCard(item, bot, sentAt)
    let lastView: ProgressView = { steps: [] }
    const reply = await this.waitForReply(
      bot,
      orcaChatId,
      baseline,
      sentAt,
      body,
      card
        ? (view) => {
            lastView = view
            void card.update(view, 'working')
          }
        : undefined
    )

    if (reply) {
      const forwarded = await this.forward(item, reply.text)
      if (card) {
        const finished = await card.finish(forwarded ? 'done' : 'failed', reply.view)
        // The card already says it failed; a second Feishu message would be noise.
        if (!forwarded && !finished) await this.notify(item, NOTIFY.forwardFailed, false)
      } else if (!forwarded) {
        await this.notify(item, NOTIFY.forwardFailed, false)
      }
      return
    }

    if (card) {
      const finished = await card.finish('timeout', lastView)
      if (!finished) await this.notify(item, NOTIFY.timedOut, true)
    } else {
      await this.notify(item, NOTIFY.timedOut, true)
    }
  }

  /**
   * Posts the "processing" card once. Returns null when progress is disabled,
   * the channel cannot update cards, or the send failed — callers then fall
   * back to the existing text notices.
   */
  private async startProgressCard(
    item: IncomingMessage,
    bot: string,
    startedAt: number
  ): Promise<ProgressCard | null> {
    if (!this.getConfig().showProgress) return null
    // Without updateCard the card could never leave "processing"; don't post it.
    if (typeof this.channel.updateCard !== 'function') return null
    try {
      const result = await this.channel.send(
        item.chatId,
        {
          card: buildProgressCard({
            status: 'working',
            botName: bot,
            startedAt,
            now: this.now(),
            view: { steps: [] }
          })
        },
        { replyTo: item.messageId }
      )
      const messageId =
        result && typeof result === 'object' && 'messageId' in result
          ? (result as { messageId?: unknown }).messageId
          : undefined
      if (typeof messageId !== 'string' || !messageId) {
        this.log('进度卡片已发送但没有返回 messageId，跳过进度同步。')
        return null
      }
      return new ProgressCard(this.channel, messageId, (message) => this.log(message), {
        botName: bot,
        startedAt,
        now: this.now
      })
    } catch (error) {
      this.log(`进度卡片发送失败：${describeError(error)}`)
      return null
    }
  }

  private async waitForReply(
    bot: string,
    orcaChatId: string,
    baseline: TranscriptSnapshot,
    sentAt: number,
    body: string,
    onProgress?: (view: ProgressView, state: string | null) => void
  ): Promise<{ text: string; view: ProgressView } | null> {
    const deadline = this.now() + this.replyTimeoutMs
    let warned = false
    while (!this.stopped && this.now() < deadline) {
      // `listChats` only confirms the chat is still open; a failure here must
      // not stop us from reading the transcript.
      let chatClosed = false
      try {
        const chats = await this.gateway.listChats(bot)
        chatClosed = !chats.some((candidate) => candidate.id === orcaChatId && !candidate.closed)
      } catch {
        // Unknown is not closed: the agent transcript is the stronger signal.
      }

      let reply: ReadReplyResult | null = null
      try {
        // Read every poll so the card tracks tools as they run.
        reply = await this.gateway.readReply(orcaChatId)
      } catch (error) {
        if (!warned) {
          this.log(`轮询 Bot 回复失败：${describeError(error)}`)
          warned = true
        }
      }

      if (reply) {
        const view = onProgress
          ? this.progressFor(orcaChatId, reply.entries)
          : progressView(reply.entries, 8)
        onProgress?.(view, reply.state)
        // A transcript that changed after the send, in a settled state, with
        // the current turn's assistant text. The same text twice in a row still
        // counts because the entry count/signature moved. Replies are anchored
        // to the handoff body we sent: a previous turn that finishes late is
        // never attributed to this Feishu message.
        if (
          !chatClosed &&
          reply.state !== 'working' &&
          transcriptChanged(baseline, reply.entries)
        ) {
          const turn = handoffReplyText(reply.entries, body)
          const matched = handoffEntryIndex(reply.entries, body) >= 0
          const text = turn ?? (matched && reply.state === 'done' ? reply.text : null)
          if (typeof text === 'string' && text.trim()) return { text, view }
        }
      }
      await this.sleep(this.pollIntervalMs)
    }
    return null
  }

  /** The transcript fingerprint to diff against; empty when it cannot be read. */
  private async readSnapshot(orcaChatId: string): Promise<TranscriptSnapshot> {
    try {
      const reply = await this.gateway.readReply(orcaChatId)
      return transcriptSnapshot(reply.entries)
    } catch (error) {
      this.log(`发送前读取聊天记录失败，使用空基线：${describeError(error)}`)
      return emptyTranscriptSnapshot()
    }
  }

  /**
   * Merges the local journal's thinking/tool detail into the transcript view.
   * Only called while a progress card exists, so the log is read only then.
   */
  private progressFor(orcaChatId: string, entries: readonly TranscriptEntry[]): ProgressView {
    const base = progressView(entries, 8)
    const journal = this.getJournal()
    if (!journal) return base
    let rich: JournalProgress | null = null
    try {
      rich = journal.read(orcaChatId)
    } catch {
      rich = null
    }
    if (!rich || rich.steps.length === 0) return base
    const view: ProgressView = { steps: rich.steps }
    if (base.pending) view.pending = base.pending
    if (base.error) view.error = base.error
    if (rich.thinking) view.thinking = rich.thinking
    return view
  }

  /** Lazily creates the journal reader so plugins without a log incur nothing. */
  private getJournal(): JournalProgressReader | null {
    if (!this.journalResolved) {
      this.journalResolved = true
      try {
        this.journal = new JournalProgressReader({
          log: (message) => this.log(message),
          userDataPath: process.env.ORCA_USER_DATA_PATH
        })
      } catch {
        this.journal = null
      }
    }
    return this.journal
  }

  /** Forwards the reply in chunks; the caller posts the failure notice. */
  private async forward(item: IncomingMessage, reply: string): Promise<boolean> {
    const chunks = chunkText(stripAnsi(reply), this.chunkLimit)
    if (chunks.length === 0) return false
    for (const chunk of chunks) {
      if (!(await this.sendWithFallback(item.chatId, chunk, item.messageId))) return false
    }
    return true
  }

  private async sendWithFallback(
    chatId: string,
    text: string,
    replyTo: string
  ): Promise<boolean> {
    try {
      await this.channel.send(chatId, { markdown: text }, { replyTo })
      return true
    } catch (error) {
      this.log(`markdown 发送失败，改用纯文本：${describeError(error)}`)
    }
    try {
      await this.channel.send(chatId, { text }, { replyTo })
      return true
    } catch (error) {
      this.log(`纯文本发送失败：${describeError(error)}`)
      return false
    }
  }

  private async notify(item: IncomingMessage, text: string, replyTo: boolean): Promise<void> {
    try {
      await this.channel.send(
        item.chatId,
        { text },
        replyTo ? { replyTo: item.messageId } : undefined
      )
    } catch (error) {
      this.log(`提示发送失败：${describeError(error)}`)
    }
  }

  private settleIdle(): void {
    if (![...this.queues.values()].every((queue) => !queue.running && queue.items.length === 0)) {
      return
    }
    const waiters = this.idleWaiters.splice(0)
    for (const resolve of waiters) resolve()
  }
}

export function describeError(error: unknown): string {
  if (error instanceof Error) return sanitizeCliText(error.message)
  return sanitizeCliText(String(error))
}
