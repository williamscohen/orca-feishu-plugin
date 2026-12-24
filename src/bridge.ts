// The per-Feishu-chat bridge loop:
//   policy + dedup -> one in-flight handoff per Feishu chat -> discover the new
//   Orca chat when needed -> snapshot the transcript -> send the handoff ->
//   poll `bot chats` + `agent read` -> forward the new assistant reply back.
// At most one handoff per Feishu chat is in flight; replies time out after the
// configured wait (2 minutes by default).
import { randomUUID } from 'node:crypto'
import { chunkText, stripAnsi, stripAnsiSequences, truncateUtf16 } from './chunk'
import { collapseInlineUnrenderable, sanitizeHandoffText } from './text'
import { extractLocalImageRefs, tidyText } from './outbound-image'
import { extractLocalFileRefs } from './outbound-file'
import { Deduper } from './dedup'
import { discoverNewChat } from './discovery'
import { MappingStore, type ChatMapping, type MappingScope } from './mapping'
import { SessionSwitchGate, type SessionSwitchLease } from './session-gate'
import {
  GroupContextCursorStore,
  loadGroupContext,
  type GroupContextResult,
  type GroupHistorySource
} from './group-context'
import {
  evaluatePolicy,
  fileResourcesOf,
  hasTopicThread,
  imageResourcesOf,
  isAllowlistRefusal,
  READ_ONLY_GROUP_MEMBER_DECLARATION,
  type AccessLevel,
  type Decision,
  type MessageResource,
  type PolicyMessage
} from './policy'
import {
  HANDOFF_STATIC_PREFIX,
  appendHandoffRef,
  emptyTranscriptSnapshot,
  extractTurnFailureSummary,
  handoffRef,
  handoffReplyText,
  handoffReplyTextByRef,
  hashTranscriptAnchor,
  progressView,
  transcriptChanged,
  transcriptSnapshot,
  type BotChatView,
  type ProgressView,
  type TranscriptEntry,
  type TranscriptSnapshot
} from './replies'
import {
  groupRecentContextLimit,
  normalizeAsyncReplyTitleCustom,
  normalizeAsyncReplyTitleMode,
  normalizeAsyncWaitNotice,
  normalizeReplyTimeoutMinutes,
  type BridgeConfig
} from './config'
import type { LastRefused, LogLevel } from './protocol'
import { sanitizeCliText, type BotInfo, type ReadReplyResult } from './cli'
import {
  mappingKey,
  parseMappingKey,
  resolveReadOnlyRoute,
  resolveRoute,
  threadSessionKey
} from './route'
import { Delivery } from './delivery'
import {
  normalizeReplyCardMode,
  REPLY_CARD_MODE_LABELS,
  usesReplyCard,
  type ReplyCardMode
} from './reply-card'
import type { OwnMessageIds } from './own-message'
import {
  AsyncWatchRegistry,
  asyncPushStillAllowed,
  resolveTerminalOutcome,
  type AsyncReplyOutcome,
  type AsyncTerminalFailure,
  type AsyncWatch,
  type AsyncWatchItem
} from './async-watch'
import {
  DeliveredRefStore,
  OpenRunStore,
  isExpiredOpenRun,
  openRunPolicyMessage,
  type OpenRunRecord
} from './open-runs'
import {
  configuredBots,
  isExplicitDmTarget,
  normalizeItemStatus,
  owningConfiguredBot,
  type ItemAnswerResult,
  type OrcaItem,
  type OrcaItemDetail
} from './items'
import type { TrackedDecisionCard } from './decision-card'
import {
  formatStopReport,
  formatUsageReport,
  isReadOnlyAccess,
  type UsageCounters
} from './commands'
import {
  commandKindOfRoute,
  taskScopeOf,
  type BridgeObserver,
  type TaskHandle,
  type TaskOutcome
} from './panel-metrics'
import {
  READ_ONLY_SUMMARY_INSTRUCTION,
  type RawReferenceItem,
  type ReferenceContext,
  type ReferenceRequest
} from './reference'
import {
  ProgressCard,
  ProgressCards,
  buildProgressCard,
  redactSecrets,
  type ProgressCardBinding
} from './progress'
import { JournalProgressReader, type JournalProgress } from './journal'
import {
  DocReader,
  createRawClientDocReaderClient,
  extractDocLinks,
  type DocReaderPort
} from './doc-reader'
import { RecallRegistry } from './recall'
import {
  resolveCardKitClient,
  StreamingReplyController,
  type StreamingCardKitClient
} from './streaming-card'

// Re-exported because callers/tests treat it as part of the handoff contract.
export { HANDOFF_STATIC_PREFIX }

export interface BridgeGateway {
  listChats(bot: string): Promise<BotChatView[]>
  readReply(chatId: string): Promise<ReadReplyResult>
  sendHandoff(options: { bot: string; chat: string; subject: string; body: string }): Promise<void>
  /** Optional: `/bots` enriches the configured names with agent/paused state. */
  listBots?(): Promise<BotInfo[]>
  /**
   * Maps a subject to the title the CLI will actually create. The Windows
   * `.cmd` path sanitizes it, so discovery must look for the same value;
   * gateways that never rewrite the subject can omit this.
   */
  chatSubject?(subject: string): string
}

export interface ChannelPort {
  send(
    chatId: string,
    input:
      | { markdown: string }
      | { text: string }
      | { card: object }
      | { cardId: string }
      | { image: { source: Buffer } }
      | { file: { source: Buffer; fileName: string } },
    options?: {
      replyTo?: string
      /** Native Feishu topic reply; only used by `groupThreadMode`. */
      replyInThread?: boolean
    }
  ): Promise<{ messageId?: string } | unknown>
  /** In-place card update; must exist before the bridge posts a progress card. */
  updateCard?(messageId: string, card: object): Promise<void>
  /** CardKit 2.0 entity creation (`cardkit.v1.card.create`); optional. */
  createCard?(cardJson: object): Promise<{ cardId: string }>
  /** CardKit 2.0 full card replacement (`cardkit.v1.card.update`); optional. */
  updateCardById?(cardId: string, cardJson: object, sequence: number): Promise<void>
  recallMessage?(messageId: string): Promise<void>
  /** Adds an emoji reaction; returns the reaction id the platform assigned. */
  addReaction?(messageId: string, emojiType: string): Promise<string>
  /** Removes exactly the bot reaction we added, by its reaction id. */
  removeReaction?(messageId: string, reactionId: string): Promise<void>
  /**
   * Optional Lark SDK raw client. When present and no explicit `docReader` is
   * injected, the bridge builds the read-only doc reader over it (two
   * endpoints only: wiki node lookup and docx raw content).
   */
  rawClient?: unknown
}

export interface IncomingMessage extends PolicyMessage {
  messageId: string
  senderName?: string
  chatName?: string
}

/** The reference expander seam; `ReferenceExpander` implements it. */
export interface ReferencePort {
  expand(request: ReferenceRequest): Promise<ReferenceContext>
  /**
   * Synchronously invalidates any in-flight expansion. `Bridge.stop()` calls it
   * at the same instant it sets `stopped`, so an expansion parked on the
   * network never issues its next read even before the channel/epoch changes.
   * Optional so older fakes/tests stay valid.
   */
  invalidate?(): void
}

/** The inbound media seam; `MediaStore` implements it. */
export interface MediaPort {
  prepare(
    messageId: string,
    resources: readonly MessageResource[] | undefined
  ): Promise<{ text: string; paths?: readonly string[] }>
  /** Absent in older fakes/tests: inbound files are then simply not handled. */
  prepareFiles?(
    messageId: string,
    resources: readonly MessageResource[] | undefined
  ): Promise<{ text: string; paths?: readonly string[] }>
  /**
   * Best-effort removal of exact paths a successful prepare returned. The
   * bridge calls it when a turn ends before any handoff references them.
   * Optional so older fakes stay valid; never a cache-wide cleanup.
   */
  discard?(paths: readonly string[]): Promise<void>
  /**
   * Invalidates every in-flight `prepare()`/`prepareFiles()` call. `stop()`
   * calls it synchronously so a parked download that settles after a
   * stop/disconnect/reconnect/delete cannot log, rename, slice or continue.
   * Absent in older fakes/tests, which never hold a download open.
   */
  invalidateActivity?(): void
}

/**
 * Paths a turn's successful media prepares produced, plus whether any handoff
 * body already references them. If the turn ends before the first handoff,
 * these cache files belong to no delivered message and are discarded.
 */
interface TurnMediaState {
  paths: string[]
  handoffStarted: boolean
}

/** The outbound image seam; `OutboundImageCollector` implements it. */
export interface OutboundImagePort {
  collect(text: string): Promise<{
    text: string
    images: Array<{ source: Buffer }>
  }>
}

/** The outbound file seam; `OutboundFileCollector` implements it. */
export interface OutboundFilePort {
  collect(text: string): Promise<{
    text: string
    files: Array<{ source: Buffer; fileName: string }>
  }>
}

/** A reaction fallback the tenant may accept; the first working one wins. */
export const REACTION_FALLBACKS = ['OnIt', 'EYES', 'THUMBSUP'] as const

/** The exact bot reaction added for one turn, so removal never needs a read. */
export interface ReactionHandle {
  emoji: string
  reactionId: string
}

/** Where a turn's replies, cards and notices go, and an optional AppLink back. */
export interface ReplyTarget {
  /** Empty when a private reply cannot be addressed (no `ou_` open_id). */
  chatId: string
  replyTo?: string
  /** True in a group topic when the profile enabled `groupThreadMode`. */
  replyInThread?: boolean
  /** Appended to text replies; one-click jump back to the original group. */
  appendLink: string
  /** The group-triggered turn answers only in the sender's DM. */
  privateMode: boolean
}

export interface BridgeOptions {
  pollIntervalMs?: number
  /** Async background watch tuning; production uses the module defaults. */
  asyncPollIntervalMs?: number
  asyncTtlMs?: number
  asyncMaxWatches?: number
  /** Tests call `bridge.asyncWatches.pollOnce()`; production starts a timer. */
  asyncAutoStart?: boolean
  /** Test/development override for the wait; production uses the saved config. */
  replyTimeoutMs?: number
  newChatTimeoutMs?: number
  newChatPollMs?: number
  chunkLimit?: number
  staleMs?: number
  /** Pending messages one Feishu chat may hold; 0 disables the cap. */
  queueLimit?: number
  /** Minimum gap between two "queue full / too fast" notices in one chat. */
  queueNoticeIntervalMs?: number
  /** Burst size of the per-sender token bucket; 0 disables rate limiting. */
  senderRateLimit?: number
  /** Window over which the per-sender bucket refills. */
  senderRateWindowMs?: number
}

/** B2: bounded in-memory topic bindings per connection. */
const MAX_STICKY_TOPICS = 300

const DEFAULTS = {
  pollIntervalMs: 2000,
  newChatTimeoutMs: 10_000,
  newChatPollMs: 400,
  chunkLimit: 4000,
  staleMs: 5 * 60 * 1000,
  queueLimit: 20,
  queueNoticeIntervalMs: 30_000,
  senderRateLimit: 10,
  senderRateWindowMs: 60_000
}

export const NOTIFY = {
  noBot: '尚未选择 Orca Bot。请在 Orca 的 Feishu 面板中选择一个 Bot。',
  createFailed: '未能在 Orca 中创建 Bot 会话。请检查所选 Bot 是否可用，然后重试。',
  chatListFailed: '暂时无法读取 Orca Bot 会话，请稍后重试。',
  timedOut: '⏱ 等待机器人回复超时。请稍后在 Orca 中查看结果。',
  asyncQueued:
    '⏱ 等待超时。任务仍在后台运行，完成后会自动异步回推到此会话，无需留在 Orca 等待。',
  privacyDmOnly: '该指令仅支持私聊，请在与机器人的私聊中使用。',
  itemsUnavailable: '事项查询暂不可用，请稍后重试。',
  answerUsage: '请使用 /answer <编号> <内容> 回答待确认事项。',
  forwardFailed: '机器人回复转发失败，请稍后在 Orca 中查看。',
  asyncFailed: '任务执行失败，请在 Orca 中查看详情。',
  asyncChatClosed: '对应的 Orca 会话已关闭，无法回推结果，请在 Orca 中查看。',
  queueFull: '当前消息较多，请稍后再试。',
  senderRateLimited: '发送过于频繁，请稍后再试。',
  bindingSwitching: '该会话的绑定正在切换，请稍后重试。',
  newChatStarted: '已重置当前会话映射。下一条消息会新建一个 Orca 聊天。',
  emptyRoutedRequest: '请在 /Bot 名称后写明需求，例如 /BotName 帮我总结这段内容。',
  privateUnavailable: '无法私聊原消息发送者（缺少 ou_ open_id），本次群聊触发不回复。',
  pairAlreadyAllowed: '你的账号已在私聊允许名单中，无需重复配对。',
  pairSuccess: '配对成功！你的账号已加入私聊允许名单，现在可以直接发消息给 Bot。',
  /**
   * The single failure text for every `/pair` outcome (no code, expired,
   * wrong, exhausted). It deliberately reveals nothing about whether a code
   * exists and never echoes the input.
   */
  pairFailed: '配对码无效或已过期，请在 Orca 面板重新生成后重试。',
  mergeForwardSummary: READ_ONLY_SUMMARY_INSTRUCTION,
  readOnlyForbidden: '该指令在只读群成员模式下不可用，仅支持普通问答与 /help。'
} as const

/**
 * The timeout notice for one message: the custom notice for the location the
 * async push will actually land in (a group for in-place group replies, a DM
 * for private chats and group `owner-dm` mode), else the default text.
 */
export function resolveAsyncWaitNotice(
  item: Pick<IncomingMessage, 'chatType'>,
  config: Pick<BridgeConfig, 'groupReplyMode' | 'asyncWaitNoticeDm' | 'asyncWaitNoticeGroup'>
): string {
  const custom =
    item.chatType === 'group' && config.groupReplyMode !== 'owner-dm'
      ? normalizeAsyncWaitNotice(config.asyncWaitNoticeGroup)
      : normalizeAsyncWaitNotice(config.asyncWaitNoticeDm)
  return custom || NOTIFY.asyncQueued
}

/**
 * The header prepended to a late async reply. `hidden` returns an empty string
 * so callers skip the header entirely; `custom` expands `{bot}` with a callback
 * so replacement patterns in the bot name stay literal, and falls back to the
 * default header whenever the custom text is blank.
 */
export function resolveAsyncReplyHeader(
  config: Pick<BridgeConfig, 'asyncReplyTitleMode' | 'asyncReplyTitleCustom'>,
  botName: string
): string {
  const safeBot = sanitizeLabel(botName, 'Bot', 60)
  const defaultTitle = `📬 异步回推（${safeBot}，任务已完成）`
  const mode = normalizeAsyncReplyTitleMode(config.asyncReplyTitleMode)
  if (mode === 'hidden') return ''
  if (mode === 'custom') {
    const custom = normalizeAsyncReplyTitleCustom(config.asyncReplyTitleCustom)
    if (custom) {
      const expanded = custom.replace(/\{bot\}/g, () => safeBot).trim()
      if (expanded) return expanded
    }
  }
  return defaultTitle
}

/** Optional metadata rendered in the outer Card 2.0 footer (`Bot 名 · 用时 Xs`). */
export interface ReplyMetaFooterInput {
  enabled?: boolean
  botName?: string
  elapsedMs?: number
}

/**
 * Builds the outer Card 2.0 footer. Combines the opt-in `Bot 名 · 用时 Xs`
 * metadata line with `owner-dm`'s `回到原群：...` link so both coexist cleanly.
 */
export function formatReplyCardFooter(options: {
  appendLink?: string
  meta?: ReplyMetaFooterInput
}): string | undefined {
  const parts: string[] = []
  if (options.meta?.enabled === true) {
    const safeBot = sanitizeLabel(options.meta.botName, 'Bot', 60)
    const elapsed =
      typeof options.meta.elapsedMs === 'number' && Number.isFinite(options.meta.elapsedMs)
        ? Math.max(0, Math.round(options.meta.elapsedMs / 1000))
        : 0
    parts.push(`${safeBot} · 用时 ${elapsed}s`)
  }
  const link = typeof options.appendLink === 'string' ? options.appendLink.trim() : ''
  if (link) parts.push(`回到原群：${link}`)
  return parts.length > 0 ? parts.join('\n') : undefined
}

/** One-click jump back to the group a private reply came from. */
export function groupAppLink(chatId: string, domain: 'feishu' | 'lark'): string {
  const host = domain === 'lark' ? 'applink.larksuite.com' : 'applink.feishu.cn'
  return `https://${host}/client/chat/open?openChatId=${encodeURIComponent(chatId)}`
}

/**
 * A short, single-line title built only from names, never from message text.
 *
 * Orca writes a chat name by dropping lone surrogates and collapsing the
 * UNRENDERABLE_RUN classes (whitespace, Cc, Zl, Zp, non-joiner Cf) into one
 * space. Apply the same rules here before the budget cut, otherwise the
 * subject keeps a character (U+200B, U+0001, U+0085…) that the title replaces
 * with a space, and discovery's `includes(subject)` would never match.
 */
export function sanitizeLabel(
  raw: string | undefined | null,
  fallback: string,
  maxLength = 60
): string {
  const cleaned = collapseInlineUnrenderable(stripAnsiSequences(raw ?? '')).trim()
  return truncateUtf16(cleaned, maxLength).trimEnd() || fallback
}

/**
 * Orca caps a chat title at 80 UTF-16 units and prefixes a plugin sender's
 * title with its address: `plugin:feishu-bridge: ` is 22 units, leaving 58 for
 * the subject. `Feishu: ` is 8, so the label gets 48: subject ≤ 56, with two
 * units of margin. Going over means Orca clips the title and `discoverNewChat`
 * can no longer match the new chat.
 */
export const SUBJECT_LABEL_MAX = 48

export function buildSubject(message: IncomingMessage): string {
  return `Feishu: ${sanitizeLabel(
    message.senderName || message.chatName,
    'message',
    SUBJECT_LABEL_MAX
  )}`
}

/**
 * A group message may only receive the private detail card when its sender's
 * `open_id` is in the DM allowlist. `senderId` falls back to `user_id` or
 * `union_id` when the event omits `open_id`; those cannot receive a bot DM we
 * can address, so the check fails closed. Group allowlists authorize the whole
 * chat, never an individual member.
 */
export function isTrustedDetailSender(message: IncomingMessage, config: BridgeConfig): boolean {
  // Read-only group members never receive the private detail card.
  if (message.accessLevel === 'read-only') return false
  const senderId = typeof message.senderId === 'string' ? message.senderId.trim() : ''
  if (!senderId.startsWith('ou_')) return false
  return config.dmAllowlist.includes(senderId)
}

export function buildBody(
  message: IncomingMessage,
  requestText: string | undefined = message.content,
  reference: ReferenceContext | null = null,
  attachment: string = '',
  groupContext: string = '',
  docContext: string = ''
): string {
  const sender = sanitizeLabel(message.senderName, '用户')
  // Keep Markdown structure (`\n`, `\t`) but drop C1/bidi/format controls and
  // NUL so an untrusted message cannot disguise the handoff body in Orca.
  const text = sanitizeHandoffText(requestText ?? '').trim()
  const headline =
    message.chatType === 'p2p'
      ? `[Feishu DM] ${sender}: ${text}`
      : `[Feishu group] ${sanitizeLabel(message.chatName, '群聊')} / ${sender}: ${text}`
  // A record-only turn must only be summarized, never executed. The marker is
  // part of the body so it is visible to the bot before the reference block.
  const readOnly =
    message.rawContentType === 'merge_forward' && text === '' ? `\n\n${NOTIFY.mergeForwardSummary}` : ''
  // A read-only group member's handoff carries a fixed declaration right after
  // the static prefix so the agent only produces pure-text read-only answers.
  const readOnlyMember =
    message.accessLevel === 'read-only' ? `${READ_ONLY_GROUP_MEMBER_DECLARATION}\n\n` : ''
  // The attachment block sits after the dynamic `[Feishu …]` line and before
  // the untrusted REFERENCE_CONTEXT, so the static prefix stays at byte 0.
  const attachments = attachment.trim()
    ? `\n\n${sanitizeHandoffText(attachment).trim()}`
    : ''
  // Optional recent group history is a separate untrusted block. It is placed
  // after attachments and before quoted/forwarded references so each block
  // keeps its own boundary and the static handoff prefix stays at byte 0.
  const context = groupContext.trim()
    ? `\n\n${sanitizeHandoffText(groupContext).trim()}`
    : ''
  // Linked cloud-document text is another untrusted reference block (its own
  // notice and FEISHU_DOC boundary). Empty unless doc reading succeeded.
  const docs = docContext.trim() ? `\n\n${sanitizeHandoffText(docContext).trim()}` : ''
  const references = reference && reference.text ? `\n\n${reference.text}` : ''
  return `${HANDOFF_STATIC_PREFIX}${readOnlyMember}${headline}${readOnly}${attachments}${context}${docs}${references}`
}

/**
 * A per-message marker attached to the handoff body. The same Feishu text sent
 * twice yields the same body prefix; only this ref tells the two turns apart,
 * so a late reply (or a repeated-text handoff) cannot be attributed across
 * turns. The Feishu message id is unique; a nonce covers a missing one.
 */
export function handoffRefFor(message: IncomingMessage): string {
  const id =
    typeof message.messageId === 'string'
      ? message.messageId.replace(/[\r\n[\]]+/g, '').trim().slice(0, 120)
      : ''
  return id || randomUUID()
}

/** The DM detail card's header context: which group and message it belongs to. */
export function detailContext(message: IncomingMessage): string {
  const group = sanitizeLabel(message.chatName, '群聊')
  const summary = sanitizeLabel(message.content, '（无文本）')
  return `群：${group}\n原消息：${summary}`
}

/**
 * One admitted message plus the session key it will write. The key is resolved
 * at admission so the panel can see a queued turn as busy before it starts.
 * `null` means the message cannot touch a mapping (a built-in command).
 */
interface QueuedTurn {
  message: IncomingMessage
  key: string | null
  /** Set for B2 sticky-topic messages: the topic's bound Bot and mapping key. */
  stickyBot?: string
  stickyKey?: string
}

interface QueueState {
  items: QueuedTurn[]
  running: boolean
}

/**
 * Mutable cancellation state for one in-flight message turn. Kept only while
 * `process()` runs; a recall flips `cancelled` and takes ownership of the
 * reaction/progress handles so nothing else is sent for this message.
 */
interface TurnControl {
  messageId: string
  cancelled: boolean
  /** Set only by an explicit recall so a stop can still retain recovery metadata. */
  recalled?: boolean
  /** Set by an explicit `/stop` or stop button so recovery is not resurrected. */
  stoppedByUser?: boolean
  senderId?: string
  chatId?: string
  key?: string | null
  reaction: ReactionHandle | null
  progress: ProgressCards | null
  streaming: StreamingReplyController | null
  lastBasic: ProgressView
  lastDetail: ProgressView | null
}

export type StopTurnResult =
  | { ok: true }
  | { ok: false; reason: 'forbidden' | 'not_found' }

export interface BridgeDeps {
  gateway: BridgeGateway
  channel: ChannelPort
  mappings: MappingStore
  getConfig: () => BridgeConfig
  /** Diagnostic logs; `level` defaults to `'info'` when omitted. */
  log: (message: string, level?: LogLevel) => void
  onRefused?: (refused: LastRefused) => void | Promise<void>
  /**
   * v1.0 B5: called silently for a refused group message that directly
   * @-mentioned the bot and failed with group_disabled / group_not_allowed.
   * Metadata only; never message text or logs.
   */
  onDiscoveredGroup?: (input: { chatId: string; chatName?: string }) => void | Promise<void>
  dedup?: Deduper
  /**
   * Whether the owner (app instance/profile) that created this Bridge is still
   * current. The delete commit retires the instance and stops the Bridge
   * synchronously; this second, independent gate also covers a late turn that
   * captured the object after retirement. Absent means always current.
   */
  isActive?: () => boolean
  options?: BridgeOptions
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /** Rich progress from the local Orca chat log; tests inject this. */
  journal?: JournalProgressReader
  /** Quoted/forwarded reference expansion; absent disables it. */
  references?: ReferencePort
  /** Orca item queries/answers; absent disables `/items`, `/answer` and cards. */
  items?: ItemsPort
  /** Shared bounded set of this app's own card ids (reference-loop guard). */
  ownMessages?: OwnMessageIds
  /** Inbound image download; absent disables attachments. */
  media?: MediaPort
  /** Outbound local-image extraction; absent disables uploads. */
  outboundImages?: OutboundImagePort
  /** Outbound local-file extraction; absent disables uploads. */
  outboundFiles?: OutboundFilePort
  /**
   * Optional recent group history. Absent, or a config with a zero limit,
   * means no history read at all. Note that the tenant must grant
   * `im:message.group_msg`; any failure degrades to no context.
   */
  groupHistory?: GroupHistorySource
  /**
   * Redeems a `/pair <code>` attempt. The worker owns verification and the
   * persisted allowlist update; the bridge only reports success/failure. The
   * raw code is never logged by either side.
   */
  onPair?: (message: IncomingMessage) => Promise<boolean | 'cancelled'>
  /**
   * Per-session switch gate shared with the panel's mapping mutations. When
   * omitted, the Bridge owns a private instance for its own admission rules.
   */
  switchGate?: SessionSwitchGate
  /**
   * Cloud-document reader seam. Absent, a default reader is built over
   * `channel.rawClient` when one is provided; otherwise doc links are ignored.
   */
  docReader?: DocReaderPort
  /**
   * Optional memory-only observability port (counters, recent-task metadata).
   * Every callback is optional and invoked inside try/catch; a broken observer
   * can never affect admission or a turn.
   */
  observer?: BridgeObserver
  /**
   * Optional persisted recovery metadata for sent handoffs. Absent keeps the
   * Bridge purely in-memory (existing tests/fakes); production always passes
   * the per-profile store.
   */
  openRuns?: OpenRunStore
  /** Optional bounded delivered-ref ring used for restart idempotency. */
  deliveredRefs?: DeliveredRefStore
  /** Owning profile id embedded in the stop callback and validated on stop. */
  profileId?: string
  /** Memory-only `/usage` counters; never reads external files or Orca data. */
  usage?: () => UsageCounters
}

/** One foreground wait's classified terminal/pending result. */
type WaitForReplyResult =
  | { kind: 'reply'; text: string; basic: ProgressView; detail: ProgressView | null }
  | {
      kind: 'failed'
      outcome: AsyncTerminalFailure
      summary: string
      basic: ProgressView
      detail: ProgressView | null
    }
  | { kind: 'expired'; basic: ProgressView; detail: ProgressView | null }
  | null

/**
 * Delivered-state check for one handoff ref: a missing store or ref means it
 * was never delivered; a store read failure is `unknown` so every caller can
 * fail closed instead of risking a duplicate send.
 */
type DeliveredCheck = 'delivered' | 'not_delivered' | 'unknown'

/** How one foreground forward ended. */
type ForwardOutcome = 'sent' | 'delivered' | 'unknown' | 'failed'

/** One in-flight task's completion handle as tracked by the Bridge. */
interface ObservedTask {
  isFinished(): boolean
  markForeground(): void
  finish(outcome: TaskOutcome): void
}

/** The bridge-side seam for Orca `Needs you` items (implemented in main.ts). */
export interface ItemsPort {
  listItems(bot: string, options?: { status?: string; limit?: number }): Promise<OrcaItem[]>
  showItem(itemNumber: number): Promise<OrcaItemDetail | null>
  /** The tracked decision card a quoted DM message refers to, if any. */
  cardFor(messageId: string): TrackedDecisionCard | null
  answerFromCard(cardMessageId: string, text: string): Promise<ItemAnswerResult>
  answerByNumber(itemNumber: number, text: string): Promise<ItemAnswerResult>
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

export class Bridge {
  private readonly gateway: BridgeGateway
  private readonly channel: ChannelPort
  private readonly mappings: MappingStore
  private readonly getConfig: () => BridgeConfig
  private readonly log: (message: string, level?: LogLevel) => void
  private readonly onRefused?: (refused: LastRefused) => void | Promise<void>
  private readonly onDiscoveredGroup?: (input: {
    chatId: string
    chatName?: string
  }) => void | Promise<void>
  /** B2: bounded per-connection topic bindings (≤300), keyed chat + topic. */
  private readonly stickyTopics = new Map<string, { bot: string; key: string; at: number }>()
  private readonly dedup: Deduper
  private readonly pollIntervalMs: number
  /** An explicit test/dev wait; when absent, the saved config decides. */
  private readonly replyTimeoutOverrideMs: number | undefined
  private readonly newChatTimeoutMs: number
  private readonly newChatPollMs: number
  private readonly chunkLimit: number
  private readonly staleMs: number
  private readonly queueLimit: number
  private readonly queueNoticeIntervalMs: number
  private readonly senderRateLimit: number
  private readonly senderRateWindowMs: number
  private readonly now: () => number
  private readonly sleep: (ms: number) => Promise<void>
  private readonly references: ReferencePort | null
  private readonly items: ItemsPort | null
  private readonly media: MediaPort | null
  private readonly outboundImages: OutboundImagePort | null
  private readonly outboundFiles: OutboundFilePort | null
  private readonly groupHistory: GroupHistorySource | null
  /** Per-connection incremental `(chat, bot)` cursors; never persisted. */
  private readonly groupContextCursors = new GroupContextCursorStore()
  private readonly switchGate: SessionSwitchGate
  private readonly ownMessages: OwnMessageIds | null
  private readonly onPair?: (message: IncomingMessage) => Promise<boolean | 'cancelled'>
  private readonly observer: BridgeObserver
  /** Running observed tasks; `stop()` finishes every one as cancelled. */
  private readonly runningTasks = new Set<ObservedTask>()
  /** Instance-validity gate supplied by the owner; see `BridgeDeps.isActive`. */
  private readonly ownerActive: () => boolean
  /** Every outbound send goes through this one seam. */
  private readonly delivery: Delivery
  private readonly asyncWatches: AsyncWatchRegistry
  private readonly openRuns: OpenRunStore | null
  private readonly profileId: string | undefined
  private readonly usage: (() => UsageCounters) | null
  /** Bounded messageId -> original trigger sender for stop-button auth. */
  private readonly stopOwners = new Map<string, string>()
  private readonly deliveredRefs: DeliveredRefStore | null
  private recoveryInFlight: Promise<number> | null = null
  private readonly docReader: DocReaderPort | null
  /** Bounded in-memory recalled message ids (idempotency + out-of-order). */
  private readonly recalls: RecallRegistry
  /** CardKit 2.0 streaming client resolved from channel/rawClient; null if unavailable. */
  private readonly cardKitClient: StreamingCardKitClient | null
  /** Cached per connection instance once CardKit returns a permission/unsupported error. */
  private cardkitUnsupported = false
  /** In-flight turn controls keyed by Feishu message id. */
  private readonly controls = new Map<string, TurnControl>()
  private journal: JournalProgressReader | null
  private journalResolved: boolean

  private readonly queues = new Map<string, QueueState>()
  /**
   * Session keys with an admitted-but-not-finished message, and keys whose
   * foreground turn is running. The panel's binding switch consults both plus
   * the async watch table before it may change a mapping.
   */
  private readonly pendingKeys = new Map<string, number>()
  private readonly activeKeys = new Set<string>()
  /** Per-sender token buckets; keyed by sender id. */
  private readonly senderBuckets = new Map<string, { tokens: number; updatedAt: number }>()
  /** Last drop notice per Feishu chat, so a flood cannot also flood notices. */
  private readonly lastDropNoticeAt = new Map<string, number>()
  private readonly idleWaiters: Array<() => void> = []
  private stopped = false
  /** Logged once when topic isolation skips the whole-group recent context. */
  private threadContextSkipLogged = false

  constructor(deps: BridgeDeps) {
    this.gateway = deps.gateway
    this.channel = deps.channel
    this.mappings = deps.mappings
    this.getConfig = deps.getConfig
    this.log = deps.log
    this.onRefused = deps.onRefused
    this.onDiscoveredGroup = deps.onDiscoveredGroup
    this.dedup = deps.dedup ?? new Deduper()
    this.pollIntervalMs = deps.options?.pollIntervalMs ?? DEFAULTS.pollIntervalMs
    this.replyTimeoutOverrideMs = deps.options?.replyTimeoutMs
    this.newChatTimeoutMs = deps.options?.newChatTimeoutMs ?? DEFAULTS.newChatTimeoutMs
    this.newChatPollMs = deps.options?.newChatPollMs ?? DEFAULTS.newChatPollMs
    this.chunkLimit = deps.options?.chunkLimit ?? DEFAULTS.chunkLimit
    this.staleMs = deps.options?.staleMs ?? DEFAULTS.staleMs
    this.queueLimit = deps.options?.queueLimit ?? DEFAULTS.queueLimit
    this.queueNoticeIntervalMs =
      deps.options?.queueNoticeIntervalMs ?? DEFAULTS.queueNoticeIntervalMs
    this.senderRateLimit = deps.options?.senderRateLimit ?? DEFAULTS.senderRateLimit
    this.senderRateWindowMs =
      deps.options?.senderRateWindowMs ?? DEFAULTS.senderRateWindowMs
    this.now = deps.now ?? Date.now
    this.sleep = deps.sleep ?? defaultSleep
    this.references = deps.references ?? null
    this.items = deps.items ?? null
    this.media = deps.media ?? null
    this.outboundImages = deps.outboundImages ?? null
    this.outboundFiles = deps.outboundFiles ?? null
    this.groupHistory = deps.groupHistory ?? null
    this.switchGate = deps.switchGate ?? new SessionSwitchGate()
    this.ownMessages = deps.ownMessages ?? null
    this.onPair = deps.onPair
    this.observer = deps.observer ?? {}
    this.ownerActive = deps.isActive ?? (() => true)
    this.recalls = new RecallRegistry({ now: this.now })
    this.cardKitClient = resolveCardKitClient(deps.channel)
    this.docReader =
      deps.docReader ??
      (deps.channel.rawClient !== undefined
        ? new DocReader(createRawClientDocReaderClient(deps.channel.rawClient), {
            now: this.now,
            log: (message, level) => this.logActive(message, level)
          })
        : null)
    this.delivery = new Delivery(deps.channel, {
      isStopped: () => !this.active(),
      ownMessages: deps.ownMessages,
      log: (message, level) => this.logActive(message, level)
    })
    this.journal = deps.journal ?? null
    this.openRuns = deps.openRuns ?? null
    this.profileId =
      typeof deps.profileId === 'string' && deps.profileId.trim() !== ''
        ? deps.profileId.trim()
        : undefined
    this.usage = deps.usage ?? null
    this.deliveredRefs = deps.deliveredRefs ?? null
    this.asyncWatches = new AsyncWatchRegistry({
      readReply: (chatId) => this.gateway.readReply(chatId),
      getConfig: this.getConfig,
      now: this.now,
      log: (message, level) => this.logActive(message, level),
      onChange: () => {
        try {
          this.observer.asyncWatchChanged?.()
        } catch {
          // Observability must never affect async watch bookkeeping.
        }
      },
      onReply: (watch, text) => this.deliverAsyncReply(watch, text),
      isChatClosed: async (orcaChatId, bot) => {
        const chats = await this.listChats(bot)
        return !chats.some((chat) => chat.id === orcaChatId && !chat.closed)
      },
      onTerminal: (watch, outcome, summary) =>
        this.deliverAsyncTerminal(watch, outcome, summary),
      onExpired: (watch) => {
        void this.forgetOpenRunKey(watch.key)
      },
      pollIntervalMs: deps.options?.asyncPollIntervalMs,
      ttlMs: deps.options?.asyncTtlMs,
      maxWatches: deps.options?.asyncMaxWatches,
      autoStart: deps.options?.asyncAutoStart
    })
    this.journalResolved = deps.journal !== undefined
  }

  /**
   * The one synchronous gate before every outbound side effect. `stop()` is set
   * synchronously by shutdown, reconnect and the delete commit; `ownerActive`
   * additionally covers an owner that was retired without going through this
   * object. Both are read at call time, never snapshotted, so a turn that
   * waited on a mapping read, a handoff or a reply poll cannot send after the
   * stop commits. Already-handed-to-the-network calls are not recalled.
   */
  private active(): boolean {
    return !this.stopped && this.ownerActive()
  }

  /** Caches CardKit unavailability on this connection instance (logged once). */
  private markCardKitUnsupported(): void {
    if (this.cardkitUnsupported) return
    this.cardkitUnsupported = true
    this.logActive(
      'CardKit 2.0 流式回复不可用（缺少 cardkit:card:write 权限或接口不支持），当前连接已自动降级为标准 Card 2.0 回复。',
      'warn'
    )
  }

  /** Writes a diagnostic only while this Bridge instance is still active. */
  private logActive(message: string, level: LogLevel = 'info'): void {
    if (this.active()) this.log(message, level)
  }

  /** Reports one mapping mutation to the optional observer (never throws). */
  private notifyMappingChanged(): void {
    try {
      this.observer.mappingChanged?.()
    } catch {
      // Observability must never affect binding writes.
    }
  }

  /** Starts one observed task; a missing or throwing observer is a no-op. */
  private beginObservedTask(
    item: IncomingMessage,
    route: ReturnType<typeof resolveRoute>,
    config: BridgeConfig,
    botName: string
  ): ObservedTask {
    let handle: TaskHandle | null = null
    try {
      handle =
        this.observer.taskStarted?.({
          messageId: item.messageId,
          scope: taskScopeOf(item, config),
          botName,
          commandKind: commandKindOfRoute(route),
          // Only a real foreground turn counts as active; commands do not.
          foreground: false
        }) ?? null
    } catch {
      handle = null
    }
    let finished = false
    let foregroundSent = false
    const task: ObservedTask = {
      isFinished: () => finished,
      markForeground: () => {
        if (foregroundSent || finished) return
        foregroundSent = true
        try {
          handle?.setForeground?.(true)
        } catch {
          // Observability must never affect a turn.
        }
      },
      finish: (outcome: TaskOutcome) => {
        if (finished) return
        finished = true
        this.runningTasks.delete(task)
        try {
          handle?.finish(outcome)
        } catch {
          // Observability must never affect a turn.
        }
      }
    }
    this.runningTasks.add(task)
    return task
  }

  /**
   * Applies policy and dedup, then admits the message to its Feishu chat's
   * queue. Returns the decision so callers and tests can see why a message was
   * dropped, including when the queue is full or the sender is over its rate.
   */
  async handleMessage(message: IncomingMessage): Promise<Decision> {
    if (!this.active()) return { allowed: false, reason: 'stale' }
    // A recall may arrive before the message itself (events are not ordered).
    // Never admit a message already known to be recalled.
    if (typeof message.messageId === 'string' && this.recalls.has(message.messageId)) {
      return { allowed: false, reason: 'recalled' }
    }
    const config = this.getConfig()
    const now = this.now()
    const decision = evaluatePolicy(message, config, {
      now,
      staleMs: this.staleMs
    })
    if (!decision.allowed) {
      // `/pair` from a DM sender who failed only the DM allowlist is a pairing
      // attempt, not a refusal to record. Dedup and the sender bucket apply
      // first so a replay or a flood cannot burn attempts or spam replies.
      if (
        decision.reason === 'dm_not_allowed' &&
        message.chatType === 'p2p' &&
        resolveRoute(message.content ?? '', '', []).kind === 'pair'
      ) {
        if (!this.dedup.first(message.messageId, now)) {
          return { allowed: false, reason: 'duplicate' }
        }
        if (!this.takeSenderToken(message.senderId || message.chatId, now)) {
          return { allowed: false, reason: 'rate_limited' }
        }
        await this.handlePairAttempt(message)
        return { allowed: false, reason: 'dm_not_allowed' }
      }
      if (isAllowlistRefusal(decision.reason)) {
        // A sender blocked by the strict group sender list is the one worth
        // adding there; a blocked group names its chat id instead.
        const groupSenderRefused = decision.reason === 'group_sender_not_allowed'
        const refused: LastRefused = {
          kind:
            message.chatType === 'p2p'
              ? 'dm'
              : groupSenderRefused
                ? 'group-sender'
                : 'group',
          id:
            message.chatType === 'p2p' || groupSenderRefused
              ? message.senderId
              : message.chatId,
          at: now
        }
        try {
          await this.onRefused?.(refused)
        } catch {
          // Recording the helper must never block message handling.
        }
      }
      // v1.0 B5: a directly @-mentioned group refused only because it is
      // disabled/unlisted is recorded silently as metadata. Still no Feishu
      // response and no log entry.
      if (
        message.chatType === 'group' &&
        message.mentionedBot === true &&
        (decision.reason === 'group_disabled' || decision.reason === 'group_not_allowed')
      ) {
        try {
          await this.onDiscoveredGroup?.({
            chatId: message.chatId,
            ...(message.chatName ? { chatName: message.chatName } : {})
          })
        } catch {
          // Discovery metadata is best effort and never blocks handling.
        }
      }
      return decision
    }
    let sticky: { bot: string; key: string } | null = null
    // v1.0 B2: an un-mentioned topic message needs a real topic binding before
    // it may continue; unbound topics drop silently with no notice or refusal.
    if (
      message.chatType === 'group' &&
      message.mentionedBot !== true &&
      message.mentionAll !== true &&
      decision.accessLevel !== 'read-only' &&
      this.stickyEligible(message, config) &&
      hasTopicThread(message)
    ) {
      sticky = await this.findStickyTopic(message, config)
      if (!sticky) return { allowed: false, reason: 'no_mention' }
    }
    if (!this.dedup.first(message.messageId, now)) {
      return { allowed: false, reason: 'duplicate' }
    }
    const admitted: IncomingMessage =
      decision.accessLevel === 'read-only'
        ? { ...message, accessLevel: 'read-only' }
        : { ...message, accessLevel: 'full' }
    // `/stop` must preempt the per-chat queue: a running long turn would
    // otherwise execute the queued stop only after the work it must cancel.
    if (routeIsStop(admitted)) {
      if (!this.takeSenderToken(admitted.senderId || admitted.chatId, now)) {
        await this.noticeDrop(admitted, NOTIFY.senderRateLimited)
        return { allowed: false, reason: 'rate_limited' }
      }
      try {
        this.observer.admitted?.()
      } catch {
        // Observability must never affect admission.
      }
      await this.handleStopCommand(admitted)
      return decision
    }
    const admission = this.enqueue(admitted, sticky)
    if (admission === 'queued') {
      // Only policy-admitted messages that actually entered a queue count
      // toward today's message total.
      try {
        this.observer.admitted?.()
      } catch {
        // Observability must never affect admission.
      }
      return decision
    }
    if (admission === 'switching') {
      // A panel switch owns this key. Reject before any turn/mapping read so
      // this message can never run against the old binding while the write is
      // still in flight.
      await this.notify(message, NOTIFY.bindingSwitching, true)
      return { allowed: false, reason: 'switching' }
    }
    if (admission === 'queue_full') {
      await this.noticeDrop(message, NOTIFY.queueFull)
      return { allowed: false, reason: 'queue_full' }
    }
    await this.noticeDrop(message, NOTIFY.senderRateLimited)
    return { allowed: false, reason: 'rate_limited' }
  }

  /**
   * Handles one `im.message.recalled_v1` event for a message id. Safe to call
   * repeatedly and for unknown/already-finished messages:
   * - a queued (not yet started) message is removed from its chat queue and
   *   never handed to the agent;
   * - an in-flight turn is flagged cancelled, its background watch removed,
   *   its processing reaction removed and its progress card frozen;
   * - the message id is remembered (bounded TTL) so a recall that arrives
   *   before the message drops it on arrival.
   * Mappings, session bindings, dedup and switch gates are never touched.
   * Feishu messages already sent by the bot cannot be recalled here.
   */
  async handleRecall(messageId: string, chatId?: string): Promise<void> {
    if (!this.active()) return
    const id = typeof messageId === 'string' ? messageId.trim() : ''
    if (!id) return
    this.recalls.mark(id, typeof chatId === 'string' ? chatId.trim() || undefined : undefined)
    // A recalled message can never be recovered or pushed later. Remove its
    // persisted recovery row now; the store write is serialized independently.
    void this.forgetOpenRunMessage(id)

    let removedQueued = false
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const [queueChatId, queue] of [...this.queues]) {
      const index = queue.items.findIndex((queued) => queued.message.messageId === id)
      if (index < 0) continue
      const [removed] = queue.items.splice(index, 1)
      if (removed) {
        this.releasePending(removed.key)
        removedQueued = true
      }
      if (!queue.running && queue.items.length === 0) this.queues.delete(queueChatId)
    }

    let cancelledTurn = false
    const control = this.controls.get(id)
    let reaction: ReactionHandle | null = null
    let streaming: StreamingReplyController | null = null
    let stopProgress: Promise<boolean> | null = null
    if (control) {
      cancelledTurn = !control.cancelled
      control.cancelled = true
      control.recalled = true
      const progress = control.progress
      control.progress = null
      if (progress) {
        if (this.stopIdentityFor(id)) {
          stopProgress = progress.cancel(control.lastBasic, control.lastDetail)
        } else {
          progress.dispose()
        }
      }
      streaming = control.streaming
      control.streaming = null
      reaction = control.reaction
      control.reaction = null
    }

    // Cancel the background watch and mark streaming cancelled synchronously
    // before any awaited cleanup: a slow API call must never delay watch
    // cancellation or release of the session-busy marker.
    const cancelStreaming = streaming ? streaming.cancel() : null
    const cancelledWatch = this.asyncWatches.cancelMessage(id)
    try {
      if (stopProgress) await stopProgress
      if (cancelStreaming) await cancelStreaming
      // Re-check after the synchronous cancellation: a stop/retire committed
      // before this point must not issue a reaction request.
      if (reaction && this.active()) {
        await this.endReaction({ messageId: id }, reaction)
      }
    } finally {
      // Stop/retire during the reaction await must not write a log line or
      // wake idle waiters on a retired Bridge.
      if (this.active()) {
        if (removedQueued || cancelledTurn || cancelledWatch) {
          // One generic line only: never raw external ids (a non-allowlisted
          // group/chat id could leak into the log ring), message text or
          // sender.
          this.log('收到消息撤回事件，已取消对应处理。')
        }
        // Recalls for messages this bridge never queued, tracked or watched
        // are silent: any group member recalling ordinary messages must not
        // flood the bounded diagnostic log ring.
        this.settleIdle()
      }
    }
  }

  /** True once the turn's message was recalled, or its control is cancelled. */
  private turnCancelled(item: { messageId: string }, control?: TurnControl | null): boolean {
    if (!this.active()) return true
    if (control?.cancelled) return true
    return this.recalls.has(item.messageId)
  }

  /**
   * Explicit recall is terminal for recovery metadata, while a bridge stop is
   * not: stop clears `recalls` and must keep a handoff recoverable after
   * restart. `control.recalled` preserves the recall marker across that clear.
   */
  private explicitlyRecalled(item: { messageId: string }, control?: TurnControl | null): boolean {
    return (
      control?.recalled === true ||
      control?.stoppedByUser === true ||
      this.recalls.has(item.messageId)
    )
  }

  /** Best-effort reaction removal by the exact reaction id (no reads). */
  private async endReaction(
    item: { messageId: string },
    reaction: ReactionHandle | null
  ): Promise<void> {
    if (!reaction) return
    const remove = this.channel.removeReaction
    if (typeof remove !== 'function') return
    try {
      await remove.call(this.channel, item.messageId, reaction.reactionId)
    } catch {
      this.logActive('移除处理中表情失败，忽略。', 'warn')
    }
  }

  /**
   * Redeems one `/pair` attempt through the worker port and replies with the
   * success or the one generic failure text. Neither the code nor the message
   * text ever enters a log line.
   */
  private async handlePairAttempt(message: IncomingMessage): Promise<void> {
    let paired = false
    let cancelled = false
    try {
      if (this.onPair) {
        const outcome = await this.onPair(message)
        if (outcome === 'cancelled') cancelled = true
        else paired = outcome === true
      }
    } catch (error) {
      this.logActive(`配对处理失败：${describeError(error)}`, 'error')
    }
    // A delete commit retires the instance and stops this exact Bridge
    // synchronously. `cancelled` also covers an old Bridge object that is no
    // longer the one registered for the profile. Neither receipt may leave.
    if (!this.active() || cancelled) return
    await this.notify(message, paired ? NOTIFY.pairSuccess : NOTIFY.pairFailed, true)
  }

  /** The background watches; exposed so tests can poll deterministically. */
  get asyncWatcher(): AsyncWatchRegistry {
    return this.asyncWatches
  }

  stop(): void {
    this.stopped = true
    // Every still-running observed task becomes `cancelled` at the same
    // synchronous boundary as the stop; later finish calls are ignored.
    for (const task of this.runningTasks) task.finish('cancelled')
    this.runningTasks.clear()
    // Invalidate in-flight media work at the same synchronous boundary as the
    // bridge stop. A download/prepare parked on the network when a disconnect,
    // reconnect or delete commits must not resume with a late failure log, a
    // rename/slice, a cache prune or another download.
    try {
      this.media?.invalidateActivity?.()
    } catch {
      // A fake/older media port without the hook is fine; stop must not throw.
    }
    // Same boundary for reference expansion: the next platform read must not
    // start even if the owner's channel/epoch gate has not flipped yet.
    try {
      this.references?.invalidate?.()
    } catch {
      // Older fakes have no invalidation hook.
    }
    this.asyncWatches.stop()
    for (const control of this.controls.values()) {
      control.cancelled = true
      control.progress?.dispose()
      control.progress = null
      const streaming = control.streaming
      control.streaming = null
      if (streaming) void streaming.cancel()
    }
    this.controls.clear()
    this.recalls.clear()
    for (const queue of this.queues.values()) queue.items.length = 0
    this.queues.clear()
    this.pendingKeys.clear()
    this.activeKeys.clear()
    this.stopOwners.clear()
    this.senderBuckets.clear()
    this.lastDropNoticeAt.clear()
    this.stickyTopics.clear()
    // A stopped bridge is about to be replaced (reconnect or shutdown); its
    // dedupe history must not make the next connection skip a fresh message.
    this.delivery.clear()
    if (this.journalResolved && this.journal) {
      try {
        this.journal.close()
      } catch {
        // Closing the read-only journal is best-effort.
      }
    }
    this.settleIdle()
  }

  /**
   * True while one mapping may not be switched. A queued message, a running
   * foreground turn and a background reply watch all count: rebinding under
   * any of them would let the old turn write its discovered chat id back over
   * the new binding, or deliver a late answer to the wrong conversation.
   */
  isSessionBusy(key: string): boolean {
    if (!key) return true
    return (
      this.switchGate.isSwitching(key) ||
      (this.pendingKeys.get(key) ?? 0) > 0 ||
      this.activeKeys.has(key) ||
      this.asyncWatches.has(key) ||
      this.asyncWatches.isDelivering(key)
    )
  }

  /** Resolves when every queue has drained. */
  whenIdle(): Promise<void> {
    if ([...this.queues.values()].every((queue) => !queue.running && queue.items.length === 0)) {
      return Promise.resolve()
    }
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  /**
   * Bounds a chat's backlog and each sender's burst rate before queueing:
   * the cap protects memory and agent spend, the bucket stops one member from
   * filling the queue instantly. A rejected message never reaches the queue.
   */
  private enqueue(
    message: IncomingMessage,
    sticky: { bot: string; key: string } | null = null
  ): 'queued' | 'queue_full' | 'rate_limited' | 'switching' {
    const key = this.admissionKey(message, sticky)
    // Check the switch gate before any queue/bucket bookkeeping: a message
    // arriving after a panel switch claimed this key must be refused, not
    // queued to run against a stale mapping.
    if (key && this.switchGate.isSwitching(key)) return 'switching'
    const queue = this.queues.get(message.chatId)
    if (queue && this.queueLimit > 0 && queue.items.length >= this.queueLimit) {
      return 'queue_full'
    }
    // Check the bucket last so a full queue does not also spend a token.
    if (!this.takeSenderToken(message.senderId || message.chatId, this.now())) {
      return 'rate_limited'
    }
    let target = queue
    if (!target) {
      target = { items: [], running: false }
      this.queues.set(message.chatId, target)
    }
    if (key) this.pendingKeys.set(key, (this.pendingKeys.get(key) ?? 0) + 1)
    target.items.push({
      message,
      key,
      ...(sticky ? { stickyBot: sticky.bot, stickyKey: sticky.key } : {})
    })
    if (!target.running) void this.drain(message.chatId)
    return 'queued'
  }

  /**
   * The mapping key a queued message will eventually write, resolved with the
   * same route/bot rules `runTurn` uses. Commands that never touch a mapping
   * return null. This is only a busy marker; the actual turn recomputes the
   * key from the config it reads when it starts.
   */
  private admissionKey(
    message: IncomingMessage,
    sticky: { bot: string; key: string } | null = null
  ): string | null {
    const config = this.getConfig()
    const primary = config.botName.trim()
    if (message.accessLevel === 'read-only') {
      const readOnlyRoute = resolveReadOnlyRoute(
        message.content ?? '',
        primary,
        config.routableBots
      )
      if (readOnlyRoute.kind !== 'message' || !primary) return null
      return this.sessionKey(message, primary, primary, config)
    }
    const route = resolveRoute(message.content ?? '', primary, config.routableBots)
    // A sticky topic binding only supplies the key for a plain message, or for
    // a built-in command that did not explicitly name a bot. An explicit
    // `/<Bot>` (including `/new <Bot>` and `/status <Bot>`) must use that
    // bot's own key so a busy/gated bound topic cannot block or misroute it.
    const stickyApplies =
      sticky !== null &&
      (route.kind === 'message' ||
        ((route.kind === 'new' || route.kind === 'status') && !route.bot))
    if (stickyApplies) return sticky.key
    let bot = ''
    if (route.kind === 'route') bot = route.bot
    else if (route.kind === 'new') bot = route.bot ?? primary
    else if (route.kind === 'message') bot = primary
    else return null
    if (!bot) return null
    return this.sessionKey(message, bot, primary, config)
  }

  /** Drops one queued-message busy marker, cleaning up empty counters. */
  private releasePending(key: string | null): void {
    if (!key) return
    const count = this.pendingKeys.get(key) ?? 0
    if (count <= 1) this.pendingKeys.delete(key)
    else this.pendingKeys.set(key, count - 1)
  }

  /** Claims one busy marker for a key a queued turn was re-keyed onto. */
  private retainPending(key: string): void {
    if (!key) return
    this.pendingKeys.set(key, (this.pendingKeys.get(key) ?? 0) + 1)
  }

  /**
   * A token bucket per sender: `senderRateLimit` messages may burst, then the
   * bucket refills evenly over `senderRateWindowMs`. A non-positive limit
   * disables the check.
   */
  private takeSenderToken(senderId: string, now: number): boolean {
    const capacity = this.senderRateLimit
    if (capacity <= 0) return true
    const windowMs = this.senderRateWindowMs > 0 ? this.senderRateWindowMs : 1
    let bucket = this.senderBuckets.get(senderId)
    if (!bucket) {
      bucket = { tokens: capacity, updatedAt: now }
      if (this.senderBuckets.size >= 1000) this.evictSenderBuckets(capacity)
      this.senderBuckets.set(senderId, bucket)
    } else {
      const elapsed = Math.max(0, now - bucket.updatedAt)
      bucket.tokens = Math.min(capacity, bucket.tokens + (elapsed * capacity) / windowMs)
      bucket.updatedAt = now
    }
    if (bucket.tokens < 1) return false
    bucket.tokens -= 1
    return true
  }

  /** Keeps the bucket map bounded without resetting recently active senders. */
  private evictSenderBuckets(capacity: number): void {
    for (const [key, bucket] of this.senderBuckets) {
      if (bucket.tokens >= capacity) this.senderBuckets.delete(key)
    }
    if (this.senderBuckets.size < 1000) return
    let oldestKey: string | null = null
    let oldestAt = Number.POSITIVE_INFINITY
    for (const [key, bucket] of this.senderBuckets) {
      if (bucket.updatedAt < oldestAt) {
        oldestAt = bucket.updatedAt
        oldestKey = key
      }
    }
    if (oldestKey) this.senderBuckets.delete(oldestKey)
  }

  /** At most one drop notice per chat every `queueNoticeIntervalMs`. */
  private async noticeDrop(message: IncomingMessage, text: string): Promise<void> {
    const now = this.now()
    const last = this.lastDropNoticeAt.get(message.chatId)
    if (
      this.queueNoticeIntervalMs > 0 &&
      last !== undefined &&
      now - last < this.queueNoticeIntervalMs
    ) {
      return
    }
    this.lastDropNoticeAt.set(message.chatId, now)
    await this.notify(message, text, true)
  }

  private async drain(chatId: string): Promise<void> {
    const queue = this.queues.get(chatId)
    if (!queue || queue.running) return
    queue.running = true
    try {
      while (this.active() && queue.items.length > 0) {
        const queued = queue.items.shift()
        if (!queued) break
        if (this.recalls.has(queued.message.messageId)) {
          this.releasePending(queued.key)
          continue
        }
        const control: TurnControl = {
          messageId: queued.message.messageId,
          cancelled: false,
          senderId: queued.message.senderId,
          chatId: queued.message.chatId,
          key: queued.key,
          reaction: null,
          progress: null,
          streaming: null,
          lastBasic: { steps: [] },
          lastDetail: null
        }
        this.controls.set(control.messageId, control)
        try {
          await this.process(queued, control)
        } catch (error) {
          this.logActive(`处理消息失败：${describeError(error)}`, 'error')
        } finally {
          if (this.controls.get(control.messageId) === control) {
            this.controls.delete(control.messageId)
          }
          this.releasePending(queued.key)
        }
      }
    } finally {
      queue.running = false
      if (queue.items.length === 0) this.queues.delete(chatId)
      this.settleIdle()
    }
  }

  private async process(queued: QueuedTurn, control: TurnControl): Promise<void> {
    const item = queued.message
    if (this.turnCancelled(item, control)) return
    const config = this.getConfig()
    const primaryBot = config.botName.trim()
    const readOnly = item.accessLevel === 'read-only'
    // v1.0 B1: a read-only turn is re-checked against the current config so a
    // sender removed from the lists, a new owner-dm mode or a missing group
    // refuses the queued turn silently before any outbound side effect.
    if (readOnly) {
      const recheck = evaluatePolicy(item, config, {
        now: this.now(),
        staleMs: Number.POSITIVE_INFINITY
      })
      if (!recheck.allowed) return
    }
    // v1.0 B2: sticky topic messages re-check the current switches/list and the
    // topic binding before running; a narrowed or unbound topic drops silently.
    const stickyRequested =
      typeof queued.stickyBot === 'string' && queued.stickyBot.trim() !== '' && !readOnly
    let sticky: { bot: string; key: string } | null = null
    if (stickyRequested) {
      if (!this.stickyEligible(item, config) || !hasTopicThread(item)) return
      sticky = await this.findStickyTopic(item, config)
      if (!sticky || !this.botIsEnabledForSticky(config, sticky.bot)) return
      if (this.turnCancelled(item, control)) return
    }
    const route = readOnly
      ? resolveReadOnlyRoute(item.content ?? '', primaryBot, config.routableBots)
      : resolveRoute(item.content ?? '', primaryBot, config.routableBots)

    // Resolve the ACTUAL session key with the config this turn will use, and
    // claim its busy/gate state in this same synchronous segment - before any
    // await (including `/new` reset, reaction, state or notice paths). A
    // queued message whose route/config changed while waiting is re-keyed here.
    const stickyApplies =
      sticky !== null &&
      (route.kind === 'message' ||
        ((route.kind === 'new' || route.kind === 'status') && !route.bot))
    let targetBot = ''
    if (route.kind === 'route') targetBot = route.bot
    else if (route.kind === 'new') targetBot = route.bot ?? (sticky ? sticky.bot : primaryBot)
    else if (route.kind === 'status') targetBot = route.bot ?? (sticky ? sticky.bot : primaryBot)
    else if (route.kind === 'message') targetBot = sticky ? sticky.bot : primaryBot
    const actualKey = stickyApplies
      ? (sticky as { bot: string; key: string }).key
      : targetBot !== ''
        ? this.sessionKey(item, targetBot, primaryBot, config)
        : null
    control.senderId = item.senderId
    control.chatId = item.chatId
    control.key = actualKey
    this.rememberStopOwner(item.messageId, item.senderId)

    if (actualKey && this.switchGate.isSwitching(actualKey)) {
      await this.notify(item, NOTIFY.bindingSwitching, true)
      return
    }
    if (queued.key !== actualKey) {
      // Move the admission busy marker to the key this turn actually owns so
      // the old key is not left falsely busy and the new key is covered.
      if (queued.key) this.releasePending(queued.key)
      if (actualKey) this.retainPending(actualKey)
      queued.key = actualKey
    }
    let activeKey: string | null = null
    let resetLease: SessionSwitchLease | null = null
    if (actualKey) {
      activeKey = actualKey
      this.activeKeys.add(actualKey)
      if (route.kind === 'new') {
        // `/new` mutates the mapping key; claim the exclusive switch gate so a
        // panel reset/rebind and this reset cannot interleave.
        resetLease = this.switchGate.tryBegin(actualKey)
        if (!resetLease) {
          this.activeKeys.delete(actualKey)
          await this.notify(item, NOTIFY.bindingSwitching, true)
          return
        }
      }
    }

    const task = this.beginObservedTask(item, route, config, targetBot || primaryBot)
    try {
      // Read-only members may only use `/help` and ordinary text; every other
      // slash token (current or future) is refused with one fixed notice.
      if (route.kind === 'forbidden') {
        await this.notify(item, NOTIFY.readOnlyForbidden, false)
        return
      }
      // `/pair` is always internal: a group trigger only learns it is DM-only,
      // and an already-authorized DM is told so without probing or consuming a
      // live code. Neither path touches a bot turn.
      if (route.kind === 'pair') {
        if (item.chatType === 'group') {
          await this.notify(item, NOTIFY.privacyDmOnly, false)
        } else {
          await this.notify(item, NOTIFY.pairAlreadyAllowed, false)
        }
        return
      }

      // Commands are answered directly and never reach a bot turn.
      if (route.kind === 'status') {
        await this.reportStatus(item, targetBot, config, actualKey)
        return
      }
      if (route.kind === 'help') {
        await this.reportHelp(item, config)
        return
      }
      if (route.kind === 'bots') {
        await this.reportBots(item, config)
        return
      }
      if (route.kind === 'items') {
        await this.reportItems(item, config, route.bot, route.requested)
        return
      }
      if (route.kind === 'answer') {
        await this.handleAnswer(item, route.text)
        return
      }
      if (route.kind === 'stop') {
        await this.handleStopCommand(item)
        return
      }
      if (route.kind === 'usage') {
        await this.reportUsage(item)
        return
      }

      // A private reply that quotes a tracked decision card is an answer. Only
      // ordinary text qualifies: a slash command keeps its own meaning.
      if (
        route.kind === 'message' &&
        item.chatType === 'p2p' &&
        item.parentId &&
        this.items &&
        !textStartsWithSlash(route.text)
      ) {
        const card = this.items.cardFor(item.parentId)
        if (card) {
          const result = await this.items.answerFromCard(item.parentId, route.text)
          await this.notify(item, result.message, true)
          return
        }
      }

      let bot = primaryBot
      let requestText = route.kind === 'message' ? route.text : ''
      if (sticky && route.kind === 'message') {
        bot = sticky.bot
        requestText = route.text
      }
      if (route.kind === 'new') {
        // `/new` targets the primary by default, or the routable bot it names.
        // In a sticky topic with no explicit bot it keeps the bound bot/key.
        // The reset is scoped to that bot's own frozen mapping key.
        bot = targetBot
        if (!bot) {
          await this.notify(item, NOTIFY.noBot, false)
          return
        }
        // A recall (or stop) committed before the reset runs must skip the
        // MappingStore mutation entirely, leaving any existing binding intact.
        if (this.turnCancelled(item, control)) return
        await this.resetMappingByKey(item, actualKey as string, bot)
        // Release the reset gate before a following turn re-checks it; the
        // active key marker keeps the binding busy for the rest of process().
        resetLease?.release()
        resetLease = null
        if (this.turnCancelled(item, control)) return
        if (!route.text) {
          await this.notify(item, NOTIFY.newChatStarted, false)
          return
        }
        requestText = route.text
      } else if (route.kind === 'route') {
        bot = route.bot
        requestText = route.text
      }

      if (!bot) {
        await this.notify(item, NOTIFY.noBot, false)
        return
      }

      // A forwarded chat record has no text of its own by design; it becomes a
      // read-only summary request. A pure image message likewise has no text,
      // but its downloaded paths become the attachment block. Any other empty
      // request is refused plainly.
      const mergeForward = item.rawContentType === 'merge_forward'
      const imageResources = imageResourcesOf(item)
      const fileResources = fileResourcesOf(item)
      // An image-only or file-only message is admitted even when its transfer
      // switch is off: `runTurn` then emits a readable placeholder instead of
      // refusing the turn outright.
      if (
        !requestText.trim() &&
        !mergeForward &&
        imageResources.length === 0 &&
        fileResources.length === 0
      ) {
        await this.notify(
          item,
          route.kind === 'route' ? NOTIFY.emptyRoutedRequest : NOTIFY.noBot,
          false
        )
        return
      }
      // With transfer off an attachment-only message has no text; keep a
      // readable placeholder instead of an empty turn.
      const turnText =
        !requestText.trim() && imageResources.length > 0 && !config.imageTransferEnabled
          ? '[图片]'
          : requestText

      // The reaction marks only a real turn, not commands or refusals. It is
      // best-effort: a tenant that rejects the emoji never blocks the turn.
      const reaction = await this.beginReaction(item, config, () => control.cancelled)
      if (this.turnCancelled(item, control)) {
        if (reaction) await this.endReaction(item, reaction)
        return
      }
      control.reaction = reaction
      try {
        // A real foreground turn is what `activeCount` counts.
        task.markForeground()
        await this.runTurn(
          item,
          bot,
          primaryBot,
          turnText,
          config,
          actualKey as string,
          control,
          task
        )
      } finally {
        const remaining = control.reaction
        control.reaction = null
        await this.endReaction(item, remaining)
      }
    } catch (error) {
      task.finish('error')
      throw error
    } finally {
      if (!task.isFinished()) {
        task.finish(this.turnCancelled(item, control) ? 'cancelled' : 'done')
      }
      resetLease?.release()
      if (activeKey) this.activeKeys.delete(activeKey)
    }
  }

  /** One handoff turn: mapping, reference expansion, handoff, wait, forward. */
  private async runTurn(
    item: IncomingMessage,
    bot: string,
    primaryBot: string,
    requestText: string,
    config: BridgeConfig,
    key: string,
    control: TurnControl,
    task: ObservedTask
  ): Promise<void> {
    // `process()` registered this key as active before any await; the turn
    // uses that exact frozen key and never recomputes it from a newer config.
    await this.runTurnForSession(item, bot, primaryBot, requestText, config, key, control, task)
  }

  private async runTurnForSession(
    item: IncomingMessage,
    bot: string,
    primaryBot: string,
    requestText: string,
    config: BridgeConfig,
    key: string,
    control: TurnControl,
    task: ObservedTask
  ): Promise<void> {
    // A successful media prepare writes files into the cache and its text is
    // referenced by the handoff body. If the turn ends before that first
    // handoff (stop/retire on any earlier await), the files belong to no
    // delivered message: remove exactly the paths this turn prepared. Once a
    // handoff has started, keep them because the platform may already hold a
    // body that references them.
    const mediaState: TurnMediaState = { paths: [], handoffStarted: false }
    try {
      await this.runTurnFlow(
        item,
        bot,
        primaryBot,
        requestText,
        config,
        key,
        mediaState,
        control,
        task
      )
    } finally {
      if (!mediaState.handoffStarted && mediaState.paths.length > 0) {
        try {
          await this.media?.discard?.(mediaState.paths)
        } catch {
          // Best effort: a stopped turn must not throw while discarding.
        }
      }
    }
  }

  private async runTurnFlow(
    item: IncomingMessage,
    bot: string,
    primaryBot: string,
    requestText: string,
    config: BridgeConfig,
    key: string,
    mediaState: TurnMediaState,
    control: TurnControl,
    task: ObservedTask
  ): Promise<void> {
    // A recalled turn stops before reading anything or sending anything.
    if (this.turnCancelled(item, control)) return
    const readOnly = item.accessLevel === 'read-only'
    // The key must not be mid-switch. The active marker normally makes this
    // impossible, but a turn must never read or write a binding another
    // switch owns.
    if (this.switchGate.isSwitching(key)) {
      await this.notify(item, NOTIFY.bindingSwitching, true)
      task.finish('cancelled')
      return
    }
    // A new foreground turn supersedes a background watch for this exact
    // conversation; otherwise the late answer would be pushed twice.
    this.asyncWatches.cancel(key)
    void this.forgetOpenRunKey(key)
    const mapping = await this.mappings.get(key)
    // The mapping read may have waited behind a delete commit (or the owner was
    // retired meanwhile). Re-check before any notice or network side effect.
    if (this.turnCancelled(item, control)) return
    if (this.switchGate.isSwitching(key)) {
      await this.notify(item, NOTIFY.bindingSwitching, true)
      task.finish('cancelled')
      return
    }
    // A handoff may only proceed after a successful read of the pre-send chat
    // list. Without it there is no trustworthy `beforeIds` baseline, so a
    // later title match could bind an older same-title chat. A read failure
    // also proves nothing about the mapped chat: do not delete its mapping.
    let chats: BotChatView[]
    try {
      chats = await this.listChats(bot)
    } catch (error) {
      if (this.turnCancelled(item, control)) return
      this.logActive(`读取 Bot 会话失败：${describeError(error)}`, 'error')
      // A burst of queued messages all fail here; one notice per chat/window is
      // enough. The next message still retries the read.
      await this.noticeDrop(item, NOTIFY.chatListFailed)
      task.finish('error')
      return
    }
    // `listChats` is a local CLI read, but a stop/delete that committed while
    // it waited must still end the turn before any handoff or card.
    if (this.turnCancelled(item, control)) return

    let orcaChatId = mapping?.orcaChatId ?? null
    if (orcaChatId && !chats.some((chat) => chat.id === orcaChatId && !chat.closed)) {
      // Only a successful list that omits the mapped chat confirms it is gone
      // or closed; read that as a dead end and start over.
      const closed = chats.some((chat) => chat.id === orcaChatId && chat.closed === true)
      try {
        await this.mappings.remove(key)
        this.groupContextCursors.clear(item.chatId, bot)
        this.notifyMappingChanged()
        if (this.turnCancelled(item, control)) return
        this.logActive(
          `原绑定会话${closed ? '已关闭' : '已不存在'}，已自动重置并新建 Orca 会话。`,
          'info'
        )
      } catch (error) {
        if (this.turnCancelled(item, control)) return
        this.logActive(`删除失效会话映射失败：${describeError(error)}`, 'error')
      }
      if (this.turnCancelled(item, control)) return
      orcaChatId = null
    }

    // The `.cmd` path sanitizes the subject before it becomes the chat title.
    // sendHandoff sanitizes it again, which is safe because sanitizeCmdSubject
    // is idempotent; discovery must search for this same value.
    const rawSubject = buildSubject(item)
    const subject = this.gateway.chatSubject ? this.gateway.chatSubject(rawSubject) : rawSubject

    // Quoted replies and forwarded records are expanded only as untrusted
    // reference data, with anonymized senders and hard budgets.
    let reference: ReferenceContext | null = null
    if (!readOnly && this.references) {
      if (this.turnCancelled(item, control)) return
      try {
        reference = await this.references.expand({
          messageId: item.messageId,
          parentId: item.parentId,
          mergeForward: item.rawContentType === 'merge_forward',
          senderId: item.senderId
        })
      } catch (error) {
        // A stop/delete/recall while expansion was in flight must not produce a
        // new failure log, let alone proceed to media or a handoff.
        if (this.turnCancelled(item, control)) return
        this.logActive(`引用内容展开失败，已降级：${describeError(error)}`, 'warn')
      }
      // Check synchronously as soon as the expansion await settles.
      if (this.turnCancelled(item, control)) return
      if (reference?.timedOut) this.logActive('引用内容展开超时，已降级。', 'warn')
      if (reference?.failed) this.logActive('引用内容读取失败，已降级。', 'warn')
    }
    // Images are downloaded only after policy admitted the message. A missing
    // `im:resource` scope or any other failure becomes a note in the body and
    // never blocks the rest of the turn.
    const attachmentParts: string[] = []
    // A forwarded chat record is expanded as reference data, never as an
    // attachment: downloading its child images/files would bypass the
    // anonymized reference boundary and could pull a stranger's content.
    if (
      !readOnly &&
      config.imageTransferEnabled &&
      this.media &&
      item.rawContentType !== 'merge_forward' &&
      imageResourcesOf(item).length > 0
    ) {
      if (this.turnCancelled(item, control)) return
      try {
        const prepared = await this.media.prepare(item.messageId, item.resources)
        // Record the returned paths before the stale check: a prepare that
        // settled while stop/recall committed may already have written files.
        if (prepared.paths?.length) mediaState.paths.push(...prepared.paths)
        if (this.turnCancelled(item, control)) return
        if (prepared.text) attachmentParts.push(prepared.text)
      } catch (error) {
        if (this.turnCancelled(item, control)) return
        this.logActive(`图片附件处理失败，已降级：${describeError(error)}`, 'warn')
      }
    }
    // Re-check before the file download starts, after the image await.
    if (this.turnCancelled(item, control)) return
    if (
      !readOnly &&
      config.fileTransferEnabled &&
      this.media?.prepareFiles &&
      item.rawContentType !== 'merge_forward' &&
      fileResourcesOf(item).length > 0
    ) {
      if (this.turnCancelled(item, control)) return
      try {
        const prepared = await this.media.prepareFiles(item.messageId, item.resources)
        if (prepared.paths?.length) mediaState.paths.push(...prepared.paths)
        if (this.turnCancelled(item, control)) return
        if (prepared.text) attachmentParts.push(prepared.text)
      } catch (error) {
        if (this.turnCancelled(item, control)) return
        this.logActive(`文件附件处理失败，已降级：${describeError(error)}`, 'warn')
      }
    }
    const attachment = attachmentParts.join('\n\n')
    // A stop/delete/recall committed while references or media were in flight
    // must end the turn before any group history request or handoff begins.
    if (this.turnCancelled(item, control)) return
    // Optional, opt-in recent group history. Never attempted for a DM, never
    // when the global/group limit is zero, and never allowed to block the
    // turn: `loadGroupContext` converts every failure into empty text.
    // Known limitation: topic-isolated bindings must not receive whole-group
    // history, because a chat-level request would cross topic boundaries. The
    // Feishu API contract has no verified thread-level query, so skip it.
    let groupContext = ''
    // The fetched page is held only in this turn's closure until the handoff
    // succeeds and the turn is still live. A failed handoff or a recall must
    // not advance the incremental cursor, or the batch would be lost next turn.
    let fetchedGroupItems: readonly RawReferenceItem[] | null = null
    const commitGroupContextItems = (): void => {
      if (!fetchedGroupItems) return
      this.groupContextCursors.remember(item.chatId, bot, fetchedGroupItems)
      fetchedGroupItems = null
    }
    if (
      !readOnly &&
      item.chatType === 'group' &&
      this.groupHistory &&
      config.groupThreadMode
    ) {
      if (!this.threadContextSkipLogged) {
        this.threadContextSkipLogged = true
        this.logActive('群话题模式已跳过整群近期上下文，以避免跨话题泄漏（已知限制）。', 'warn')
      }
    } else if (!readOnly && item.chatType === 'group' && this.groupHistory) {
      const limit = groupRecentContextLimit(config, item.chatId)
      if (limit > 0) {
        // `incremental` (default) fetches one bounded page and injects only
        // messages newer than this `(chat, bot)` session's cursor; `window`
        // keeps re-sending the recent page every turn. Both issue exactly one
        // bounded `im.message.list` per turn, and a failed/timed-out fetch
        // never advances the cursor.
        const incremental = config.groupContextMode !== 'window'
        const result: GroupContextResult = await loadGroupContext(this.groupHistory, {
          chatId: item.chatId,
          messageId: item.messageId,
          senderId: item.senderId,
          limit,
          isOwnMessage: (messageId) => this.ownMessages?.has(messageId) ?? false,
          ...(incremental
            ? {
                since: this.groupContextCursors.get(item.chatId, bot),
                onFetched: (items) => {
                  fetchedGroupItems = items
                }
              }
            : {})
        })
        // A stop/delete/recall may have committed while the history read waited.
        if (this.turnCancelled(item, control)) return
        if (result.failed) {
          this.logActive('群聊近期上下文读取失败，已降级为无上下文。', 'warn')
        } else {
          groupContext = result.text
        }
      }
    }
    // Linked Feishu/Lark cloud documents are read only when the feature is on
    // and the message actually names a link. Off (or no link) issues zero API
    // calls. The reader enforces per-call/total timeouts, per-doc/total char
    // caps and its own untrusted boundary; any error degrades to a notice in
    // the reference area and never blocks the handoff.
    let docContext = ''
    // Direct links come first, then links quoted or forward-merged into the
    // reference block. `groupContext` is deliberately never scanned: other
    // members' unrelated group messages must not trigger document reads.
    const messageText = [item.content ?? '', reference?.text ?? '']
      .filter(Boolean)
      .join('\n')
    if (
      !readOnly &&
      config.docReadingEnabled === true &&
      this.docReader &&
      extractDocLinks(messageText, 1).length > 0
    ) {
      if (this.turnCancelled(item, control)) return
      try {
        const docs = await this.docReader.read({
          text: messageText,
          isActive: () => !this.turnCancelled(item, control)
        })
        if (this.turnCancelled(item, control)) return
        docContext = docs.text
        if (docs.timedOut) this.logActive('云文档直读超时，已降级。', 'warn')
        if (docs.failed) this.logActive('云文档直读失败，已降级。', 'warn')
      } catch {
        if (this.turnCancelled(item, control)) return
        // Never log an arbitrary reader error body: it could echo document
        // text, tokens or URLs. A generic degradation notice is enough.
        this.logActive('云文档直读异常，已降级。', 'warn')
      }
      if (this.turnCancelled(item, control)) return
    }
    // An attachment-only message whose download failed has neither text nor an
    // attachment block; keep a readable placeholder instead of an empty turn.
    const imagePlaceholder = imageResourcesOf(item).length > 0
    const filePlaceholder = fileResourcesOf(item).length > 0
    const turnRequestText =
      !requestText.trim() && !attachment
        ? imagePlaceholder && filePlaceholder
          ? '[图片][文件]'
          : imagePlaceholder
            ? '[图片]'
            : filePlaceholder
              ? '[文件]'
              : requestText
        : requestText
    // Anchor replies to this exact message: a repeated Feishu text produces the
    // same body, and only the ref distinguishes this turn from an earlier one.
    const ref = handoffRefFor(item)
    const body = appendHandoffRef(
      buildBody(item, turnRequestText, reference, attachment, groupContext, docContext),
      ref
    )
    // Snapshot the transcript before sending: a reply is only forwarded when
    // the transcript changes after this point, so an older reply still in the
    // window can never be mistaken for the current turn's answer.
    let baseline: TranscriptSnapshot = emptyTranscriptSnapshot()
    let sentAt: number
    let runTtlMs = this.asyncWatches.ttlMs
    let runStartedAt: number | undefined

    if (!orcaChatId) {
      // The successful read above is the pre-send baseline; never guess one.
      const beforeIds = new Set(chats.map((chat) => chat.id))
      // Everything before this point may have awaited a local read or an
      // attachment download; a committed stop or a recall retires the handoff.
      if (this.turnCancelled(item, control)) return
      sentAt = this.now()
      // From here on the body may be visible to the platform: its attachment
      // paths must survive even if the turn later stops.
      mediaState.handoffStarted = true
      await this.gateway.sendHandoff({ bot, chat: 'new', subject, body })
      // The handoff is now in flight; do not start discovery, write the
      // mapping, or send a failure notice for a turn that was stopped.
      if (this.turnCancelled(item, control)) return
      // `sendHandoff` succeeded and the turn was not recalled: only now is
      // this page safe to commit as observed group history.
      commitGroupContextItems()
      const discovered = await discoverNewChat({
        listChats: () => this.listChats(bot),
        beforeIds,
        subject,
        timeoutMs: this.newChatTimeoutMs,
        intervalMs: this.newChatPollMs,
        now: this.now,
        sleep: this.sleep
      })
      if (this.turnCancelled(item, control)) return
      if (!discovered) {
        this.logActive('新建 Bot 会话后没有找到新的会话 id', 'error')
        await this.notify(item, NOTIFY.createFailed, false)
        task.finish('error')
        return
      }
      orcaChatId = discovered.id
      // Record the non-secret scope so the panel can tell DM, group and topic
      // bindings apart later. The write stays inside the MappingStore FIFO, so
      // it cannot erase another Feishu chat's concurrent mapping; target
      // uniqueness is checked in that same FIFO and a conflict writes nothing.
      const scope: MappingScope = { chatType: item.chatType, botName: bot }
      const chatName = sanitizeLabel(item.chatName, '', 60)
      if (chatName) scope.chatName = chatName
      const thread =
        item.chatType === 'group' && config.groupThreadMode
          ? threadSessionKey(item.rootId, item.messageId, item.threadId)
          : ''
      if (thread) scope.threadKey = thread
      const written = await this.mappings.set(key, orcaChatId, this.now(), scope)
      if (written.ok) {
        this.notifyMappingChanged()
        if (!this.explicitlyRecalled(item, control)) {
          const persisted = await this.persistOpenRun(
            item,
            bot,
            key,
            orcaChatId,
            ref,
            baseline,
            sentAt
          )
          runTtlMs = persisted.ttlMs
          runStartedAt = persisted.startedAt
          // A recall that landed while the serialized store write was in
          // flight must not be resurrected by that write.
          if (this.explicitlyRecalled(item, control)) await this.forgetOpenRunRef(ref)
        }
      }
      if (this.turnCancelled(item, control)) return
      if (!written.ok) {
        if (written.reason === 'conflict') {
          this.logActive('新建 Bot 会话已被其他飞书会话绑定，已放弃写入映射。', 'error')
          await this.notify(item, NOTIFY.createFailed, false)
        }
        task.finish('error')
        return
      }
    } else {
      baseline = await this.readSnapshot(orcaChatId)
      if (this.turnCancelled(item, control)) return
      sentAt = this.now()
      // The mapped-chat handoff is the same commit point: keep the paths the
      // body references from here on.
      mediaState.handoffStarted = true
      await this.gateway.sendHandoff({ bot, chat: orcaChatId, subject, body })
      // Persist immediately (even if a stop committed while the handoff was in
      // flight) so a crash/restart can still recover this turn. An explicit
      // recall is different: it must never be resurrected by a late persist.
      if (!this.explicitlyRecalled(item, control)) {
        const persisted = await this.persistOpenRun(
          item,
          bot,
          key,
          orcaChatId,
          ref,
          baseline,
          sentAt
        )
        runTtlMs = persisted.ttlMs
        runStartedAt = persisted.startedAt
        if (this.explicitlyRecalled(item, control)) await this.forgetOpenRunRef(ref)
      }
    }

    // The handoff may have been the call that was already in flight; the card
    // and every later side effect stay behind the same synchronous gate.
    if (this.turnCancelled(item, control)) return
    // A mapped-chat handoff that completed without a recall commits the
    // fetched batch here (the new-chat path already committed after its send).
    commitGroupContextItems()
    // v1.0 B2: the bot has now participated in this topic; keep a bounded
    // per-connection binding so later no-@ replies can continue the topic.
    this.rememberStickyTopic(item, bot, key, config)
    const progress = await this.startProgressCard(item, bot, sentAt, config, () =>
      this.turnCancelled(item, control)
    )
    control.progress = progress
    if (this.turnCancelled(item, control)) {
      control.progress = null
      progress?.dispose()
      return
    }
    let lastBasic: ProgressView = { steps: [] }
    let lastDetail: ProgressView | null = null
    const streamingTarget = this.replyTarget(item, config)
    const stopIdentity = this.stopIdentityFor(item.messageId)
    const streamingMode = normalizeReplyCardMode(config.replyCardMode)
    const streaming =
      !readOnly &&
      config.streamingReplyEnabled === true &&
      streamingMode !== 'classic' &&
      !this.cardkitUnsupported &&
      this.cardKitClient !== null &&
      streamingTarget.chatId !== ''
        ? new StreamingReplyController({
            client: this.cardKitClient,
            delivery: this.delivery,
            target: streamingTarget,
            dedupeKey: `stream:${item.messageId}`,
            stripLocalImages: readOnly ? true : config.imageTransferEnabled,
            stripLocalFiles: readOnly ? true : config.fileTransferEnabled,
            now: this.now,
            isCancelled: () => this.turnCancelled(item, control),
            onUnsupported: () => this.markCardKitUnsupported(),
            log: (message, level) => this.logActive(message, level),
            ...(stopIdentity ? { stop: stopIdentity } : {}),
            isOwnerActive: () => this.active()
          })
        : null
    control.streaming = streaming
    let waitResult: WaitForReplyResult = null
    try {
      waitResult = await this.waitForReply(
        bot,
        orcaChatId,
        baseline,
        sentAt,
        body,
        progress
          ? (basic, detail) => {
              // The poll may have been in flight when the stop/recall committed;
              // a progress card update is still an outbound side effect.
              if (this.turnCancelled(item, control)) return
              lastBasic = basic
              lastDetail = detail
              control.lastBasic = basic
              control.lastDetail = detail
              void progress.update(basic, detail, 'working')
            }
          : undefined,
        progress ? progress.needsDetail : false,
        () => this.turnCancelled(item, control),
        streaming
          ? async (partialText) => {
              if (this.turnCancelled(item, control)) return
              await streaming.push(partialText)
            }
          : undefined
      )

      // `waitForReply` exits as soon as `stopped`/recall is set, but it can also
      // return a reply found in the same poll. Neither a card finish nor a
      // timeout queued notice may go out after the stop/delete/recall commit.
      if (this.turnCancelled(item, control)) {
        control.progress = null
        progress?.dispose()
        if (control.streaming === streaming) control.streaming = null
        if (streaming) await streaming.cancel()
        return
      }

      if (waitResult && waitResult.kind === 'reply') {
        const meta: ReplyMetaFooterInput | undefined = config.replyCardMetaFooter
          ? {
              enabled: true,
              botName: bot,
              elapsedMs: Math.max(0, this.now() - sentAt)
            }
          : undefined
        const forwarded = await this.forward(
          item,
          waitResult.text,
          config,
          () => this.turnCancelled(item, control),
          streaming,
          meta
        )
        if (control.streaming === streaming) control.streaming = null
        // A real send is terminal: record the delivered ref before clearing the
        // open run so a crash between the writes still dedupes. An already
        // delivered ref only clears its stale row; never re-record it.
        if (forwarded === 'sent') {
          await this.rememberDelivered(ref, item.messageId)
          await this.forgetOpenRunRef(ref)
        } else if (forwarded === 'delivered') {
          await this.forgetOpenRunRef(ref)
        }
        // The forward itself may have been stopped/recalled midway; never mark
        // the card done/failed or send a fallback notice for a retired turn.
        if (this.turnCancelled(item, control)) {
          control.progress = null
          progress?.dispose()
          return
        }
        if (forwarded === 'unknown') {
          // The delivered-ref store could not be read: fail closed (no send, no
          // rememberDelivered, no forgetOpenRunRef) and never mark the turn
          // done. With async push enabled, keep the reply retryable through a
          // background watch; otherwise the persisted open run waits for the
          // next reconnect recovery and this turn ends as failed, not timeout.
          const canRetryAsync =
            config.asyncPushEnabled && asyncPushStillAllowed(item, config, this.now())
          const finalBasic = waitResult.basic
          const finalDetail = waitResult.detail
          if (progress) {
            await progress.finish(canRetryAsync ? 'timeout' : 'failed', finalBasic, finalDetail)
            control.progress = null
          }
          if (this.turnCancelled(item, control)) return
          if (canRetryAsync) {
            this.asyncWatches.register({
              key,
              bot,
              orcaChatId,
              item,
              body,
              handoffRef: ref,
              baseline,
              turnStartedAt: sentAt,
              startedAt: runStartedAt,
              ttlMs: runTtlMs,
              completeProgress: progress
                ? async () => {
                    await progress.complete(finalBasic, finalDetail)
                  }
                : undefined
            })
            task.finish('timeout')
            return
          }
          task.finish('error')
          return
        }
        if (forwarded === 'failed') await this.forgetOpenRunRef(ref)
        const delivered = forwarded === 'sent' || forwarded === 'delivered'
        if (progress) {
          const finished = await progress.finish(
            delivered ? 'done' : 'failed',
            waitResult.basic,
            waitResult.detail
          )
          control.progress = null
          // The card already says it failed; a second Feishu message would be noise.
          if (!delivered && !finished) await this.notify(item, NOTIFY.forwardFailed, false)
        } else if (!delivered) {
          await this.notify(item, NOTIFY.forwardFailed, false)
        }
        task.finish(delivered ? 'done' : 'error')
        return
      }

      if (waitResult && waitResult.kind === 'failed') {
        // A settled failure or closed chat ends the wait early; nothing will
        // arrive later, so the recovery row is removed now.
        await this.forgetOpenRunRef(ref)
        if (control.streaming === streaming) control.streaming = null
        if (streaming) await streaming.cancel()
        if (this.turnCancelled(item, control)) {
          control.progress = null
          progress?.dispose()
          return
        }
        if (progress) {
          try {
            await progress.finish('failed', waitResult.basic, waitResult.detail)
          } finally {
            control.progress = null
          }
        }
        if (
          !this.turnCancelled(item, control) &&
          (await this.checkDeliveredRef(ref)) === 'not_delivered'
        ) {
          await this.notify(
            item,
            this.terminalFailureNotice(item, waitResult.outcome, waitResult.summary),
            false
          )
        }
        task.finish('error')
        return
      }

      if (!waitResult) {
        // Cancelled between polls without a terminal result: keep recovery
        // metadata for a restart and release local resources.
        control.progress = null
        progress?.dispose()
        if (control.streaming === streaming) control.streaming = null
        if (streaming) await streaming.cancel()
        return
      }

      // Timed out: stop any live streaming card before posting the timeout notice.
      if (control.streaming === streaming) control.streaming = null
      if (streaming) await streaming.cancel()
    } finally {
      if (control.streaming === streaming) {
        control.streaming = null
        if (streaming) void streaming.cancel()
      }
    }

    const timeoutNotice = config.asyncPushEnabled
      ? resolveAsyncWaitNotice(item, config)
      : NOTIFY.timedOut
    if (progress) {
      const finished = await progress.finish('timeout', lastBasic, lastDetail)
      control.progress = null
      if (!finished && !this.turnCancelled(item, control)) {
        await this.notify(item, timeoutNotice, true)
      }
    } else if (!this.turnCancelled(item, control)) {
      await this.notify(item, timeoutNotice, true)
    }

    if (!this.turnCancelled(item, control)) {
      if (config.asyncPushEnabled) {
        // Keep watching in the background. Registration replaces any older
        // watch for this same (Feishu chat, bot) pair, so a later turn cannot
        // cause two pushes, and `Bridge.stop()`/a recall drops every timer.
        this.asyncWatches.register({
          key,
          bot,
          orcaChatId,
          item,
          body,
          handoffRef: ref,
          baseline,
          turnStartedAt: sentAt,
          startedAt: runStartedAt,
          ttlMs: runTtlMs,
          // A timed-out card is updated to "done" when the late reply lands,
          // but only after `deliverAsyncReply` re-checks stopped/switch/policy.
          completeProgress: progress
            ? async () => {
                await progress.complete(lastBasic, lastDetail)
              }
            : undefined
        })
      } else {
        // No background push will ever happen: the timeout is terminal.
        await this.forgetOpenRunRef(ref)
      }
    }
    task.finish('timeout')
  }

  /**
   * The session key for one message. `groupThreadMode` adds the Feishu topic
   * dimension only for group messages; DMs and the default mode keep exactly
   * the legacy per-chat key. Read-only group members always get their own
   * isolated `\u0000ro` namespace, even in the same chat/topic as a full sender.
   */
  private sessionKey(
    item: Pick<
      IncomingMessage,
      'chatId' | 'chatType' | 'messageId' | 'threadId' | 'rootId'
    > & { accessLevel?: AccessLevel },
    bot: string,
    primaryBot: string,
    config: BridgeConfig
  ): string {
    const thread =
      item.chatType === 'group' && config.groupThreadMode
        ? threadSessionKey(item.rootId, item.messageId, item.threadId)
        : ''
    return mappingKey(item.chatId, bot, primaryBot, thread, item.accessLevel === 'read-only')
  }

  /** B2 config/trust/topic eligibility (policy already allowed the message). */
  private stickyEligible(message: IncomingMessage, config: BridgeConfig): boolean {
    if (config.groupsEnabled !== true) return false
    if (!config.groupAllowlist.includes(message.chatId)) return false
    if (config.groupThreadMode !== true) return false
    if (config.groupThreadSticky !== true) return false
    if (!config.groupSenderAllowlist.includes(message.senderId)) return false
    if (message.accessLevel === 'read-only') return false
    return hasTopicThread(message)
  }

  private stickyTopicKey(message: IncomingMessage, config: BridgeConfig): string {
    if (message.chatType !== 'group' || config.groupThreadMode !== true) return ''
    const thread = threadSessionKey(message.rootId, message.messageId, message.threadId)
    return thread ? `${message.chatId}\u0000thread:${thread}` : ''
  }

  private botIsConfigured(config: BridgeConfig, bot: string): boolean {
    const safe = typeof bot === 'string' ? bot.trim() : ''
    if (!safe) return false
    return configuredBots(config).some((name) => name.toLowerCase() === safe.toLowerCase())
  }

  private botIsEnabledForSticky(config: BridgeConfig, bot: string): boolean {
    return this.botIsConfigured(config, bot) && config.botName.trim() !== ''
  }

  /** Records that one bot participated in a topic (bounded ≤300 per connection). */
  private rememberStickyTopic(
    message: IncomingMessage,
    bot: string,
    key: string,
    config: BridgeConfig
  ): void {
    if (message.accessLevel === 'read-only') return
    if (!this.stickyEligible(message, config)) return
    const topicKey = this.stickyTopicKey(message, config)
    const safeBot = typeof bot === 'string' ? bot.trim() : ''
    if (!topicKey || !safeBot || !key || !this.botIsConfigured(config, safeBot)) return
    this.stickyTopics.delete(topicKey)
    while (this.stickyTopics.size >= MAX_STICKY_TOPICS) {
      let oldestKey: string | null = null
      let oldestAt = Number.POSITIVE_INFINITY
      for (const [candidate, entry] of this.stickyTopics) {
        if (entry.at < oldestAt) {
          oldestAt = entry.at
          oldestKey = candidate
        }
      }
      if (!oldestKey) break
      this.stickyTopics.delete(oldestKey)
    }
    this.stickyTopics.set(topicKey, { bot: safeBot, key, at: this.now() })
  }

  /**
   * Drops topic bindings that pointed at one exact session key (e.g. `/new` or
   * a panel reset/rebind) so the next un-mentioned topic message re-resolves.
   */
  forgetStickyKey(key: string): void {
    if (!key) return
    for (const [topicKey, entry] of this.stickyTopics) {
      if (entry.key === key) this.stickyTopics.delete(topicKey)
    }
  }

  /**
   * Finds the topic's bound Bot and mapping key from the bounded per-connection
   * topic table or an existing non-read-only topic mapping. Returns null when
   * no binding exists or if the bound Bot is no longer configured.
   */
  private async findStickyTopic(
    message: IncomingMessage,
    config: BridgeConfig
  ): Promise<{ bot: string; key: string } | null> {
    const topicKey = this.stickyTopicKey(message, config)
    if (!topicKey) return null
    const cached = this.stickyTopics.get(topicKey)
    if (cached && this.botIsConfigured(config, cached.bot)) {
      return { bot: cached.bot, key: cached.key }
    }
    if (cached) this.stickyTopics.delete(topicKey)
    const primary = config.botName.trim()
    const thread = threadSessionKey(message.rootId, message.messageId, message.threadId)
    const threadId = typeof message.threadId === 'string' ? message.threadId.trim() : ''
    const rootId = typeof message.rootId === 'string' ? message.rootId.trim() : ''
    let all: Record<string, ChatMapping>
    try {
      all = await this.mappings.load()
    } catch {
      return null
    }
    let best: { bot: string; key: string; updatedAt: number } | null = null
    for (const [key, mapping] of Object.entries(all)) {
      if (!mapping || typeof mapping.orcaChatId !== 'string' || !mapping.orcaChatId) continue
      const parsed = parseMappingKey(key)
      if (!parsed || parsed.readOnly === true) continue
      if (parsed.chatId !== message.chatId) continue
      if (!parsed.threadKey) continue
      if (
        parsed.threadKey !== thread &&
        parsed.threadKey !== threadId &&
        parsed.threadKey !== rootId
      ) {
        continue
      }
      const bot = parsed.botName || primary
      if (!bot || !this.botIsConfigured(config, bot)) continue
      const updatedAt =
        typeof mapping.updatedAt === 'number' && Number.isFinite(mapping.updatedAt)
          ? mapping.updatedAt
          : 0
      if (!best || updatedAt > best.updatedAt) best = { bot, key, updatedAt }
    }
    if (!best) return null
    const sticky = { bot: best.bot, key: best.key }
    this.stickyTopics.delete(topicKey)
    while (this.stickyTopics.size >= MAX_STICKY_TOPICS) {
      const oldest = this.stickyTopics.keys().next()
      if (oldest.done) break
      this.stickyTopics.delete(oldest.value)
    }
    this.stickyTopics.set(topicKey, { bot: sticky.bot, key: sticky.key, at: this.now() })
    return sticky
  }

  /** Cancels the background watch for one conversation (and topic) and bot. */
  private cancelAsyncWatch(
    item: IncomingMessage,
    bot: string,
    primaryBot: string,
    config: BridgeConfig
  ): void {
    this.asyncWatches.cancel(this.sessionKey(item, bot, primaryBot, config))
  }

  /**
   * Persists the minimal recovery metadata for a handoff that just became
   * visible to Orca. Never stores body text, sender/chat names, previews or
   * attachment paths; only ids, the ref marker and a transcript hash anchor.
   */
  private async persistOpenRun(
    item: IncomingMessage,
    bot: string,
    key: string,
    orcaChatId: string,
    ref: string,
    baseline: TranscriptSnapshot,
    sentAt: number
  ): Promise<{ startedAt: number; ttlMs: number }> {
    const startedAt = this.now()
    const ttlMs = this.asyncWatches.ttlMs
    if (!this.openRuns) return { startedAt, ttlMs }
    const record: OpenRunRecord = {
      key,
      bot,
      orcaChatId,
      messageId: item.messageId,
      handoffRef: ref,
      chatId: item.chatId,
      chatType: item.chatType,
      senderId: item.senderId,
      mentioned: item.mentionedBot === true,
      ...(item.threadId ? { threadId: item.threadId } : {}),
      ...(item.rootId ? { rootId: item.rootId } : {}),
      baselineCount: baseline.count,
      baselineEntryHash: hashTranscriptAnchor(baseline),
      startedAt,
      turnStartedAt: sentAt,
      ttlMs
    }
    try {
      await this.openRuns.put(record)
    } catch (error) {
      this.logActive(`保存待恢复任务失败：${describeError(error)}`, 'warn')
    }
    return { startedAt, ttlMs }
  }

  private async forgetOpenRunRef(ref: string): Promise<void> {
    if (!this.openRuns || !ref) return
    try {
      await this.openRuns.removeByRef(ref)
    } catch {
      // Recovery metadata cleanup is best effort; a later TTL prunes it.
    }
  }

  private async forgetOpenRunKey(key: string): Promise<void> {
    if (!this.openRuns || !key) return
    try {
      await this.openRuns.removeByKey(key)
    } catch {
      // Recovery metadata cleanup is best effort.
    }
  }

  private async forgetOpenRunMessage(messageId: string): Promise<void> {
    if (!this.openRuns || !messageId) return
    try {
      await this.openRuns.removeByMessageId(messageId)
    } catch {
      // Recovery metadata cleanup is best effort.
    }
  }

  private async forgetOpenRunForWatch(watch: AsyncWatch): Promise<void> {
    const ref = watch.handoffRef ?? (watch.body ? handoffRef(watch.body) : null)
    if (ref) await this.forgetOpenRunRef(ref)
    else await this.forgetOpenRunKey(watch.key)
  }

  private async checkDeliveredRef(ref: string): Promise<DeliveredCheck> {
    if (!ref || !this.deliveredRefs) return 'not_delivered'
    try {
      // A loaded store returns immediately; an unloaded store reads once here.
      await this.deliveredRefs.load()
    } catch (error) {
      // Unknown deliver ring: fail closed rather than risk a duplicate send.
      this.logActive(`读取已推送任务失败：${describeError(error)}`, 'warn')
      return 'unknown'
    }
    return this.deliveredRefs.has(ref) ? 'delivered' : 'not_delivered'
  }

  private async rememberDelivered(ref: string, messageId: string): Promise<void> {
    if (!this.deliveredRefs || !ref) return
    try {
      await this.deliveredRefs.remember({ ref, messageId })
    } catch (error) {
      this.logActive(`记录已推送任务失败：${describeError(error)}`, 'warn')
    }
  }

  /**
   * Sanitized failure notice: a group always gets the generic line only. A
   * private chat may append a credential-redacted, CLI-sanitized summary.
   */
  private terminalFailureNotice(
    item: Pick<IncomingMessage, 'chatType' | 'accessLevel'>,
    outcome: AsyncTerminalFailure,
    summary: string
  ): string {
    const notice = outcome === 'chat_closed' ? NOTIFY.asyncChatClosed : NOTIFY.asyncFailed
    // Read-only members and groups never receive failure details.
    if (item.chatType !== 'p2p' || item.accessLevel === 'read-only') return notice
    const detail = sanitizeCliText(redactSecrets(summary ?? ''), 200).trim()
    return detail ? `${notice}\n${detail}` : notice
  }

  /**
   * Re-registers persisted unexpired open runs after a connect or reconnect.
   * Four gates, in order: TTL, async push switch, current access policy, and
   * delivered/recalled idempotency. A run failing any gate is dropped from
   * persistence instead of being watched.
   */
  async recoverOpenRuns(): Promise<number> {
    if (!this.openRuns || !this.active()) return 0
    if (this.recoveryInFlight) return this.recoveryInFlight
    const recovery = this.doRecoverOpenRuns().finally(() => {
      if (this.recoveryInFlight === recovery) this.recoveryInFlight = null
    })
    this.recoveryInFlight = recovery
    return recovery
  }

  private async doRecoverOpenRuns(): Promise<number> {
    if (!this.openRuns || !this.active()) return 0
    let openRunsLoaded = true
    try {
      await this.openRuns.load()
    } catch {
      // Keep going: the delivered-ref ring still decides send-path idempotency.
      openRunsLoaded = false
    }
    try {
      await this.deliveredRefs?.load()
    } catch {
      // Unknown delivered ring: fail closed rather than risk a duplicate push.
      return 0
    }
    if (!openRunsLoaded) return 0
    if (!this.active()) return 0
    const now = this.now()
    const foregroundBusy = (key: string): boolean =>
      this.activeKeys.has(key) ||
      (this.pendingKeys.get(key) ?? 0) > 0 ||
      this.switchGate.isSwitching(key)
    let recovered = 0
    for (const run of this.openRuns.entries()) {
      if (!this.active()) break
      // A foreground turn (or queued switch) owns this session: retain the
      // persisted row for a later reconnect, but never register a competing
      // background watch that could push the same reply twice.
      if (foregroundBusy(run.key)) continue
      // Gate 1: TTL.
      if (isExpiredOpenRun(run, now)) {
        await this.forgetOpenRunRef(run.handoffRef)
        continue
      }
      let mapping: ChatMapping | null
      try {
        mapping = await this.mappings.get(run.key)
      } catch {
        // Keep the row when the mapping store cannot be read right now.
        continue
      }
      if (!mapping || mapping.orcaChatId !== run.orcaChatId) {
        // The session was reset/rebound while this row was persisted.
        await this.forgetOpenRunRef(run.handoffRef)
        continue
      }
      if (!this.active()) break
      if (foregroundBusy(run.key)) continue
      const config = this.getConfig()
      // Gate 2: async push switch.
      if (!config.asyncPushEnabled) {
        await this.forgetOpenRunRef(run.handoffRef)
        continue
      }
      // Gate 3: current allowlist/policy (constant placeholder text only).
      const policyMessage = openRunPolicyMessage(run)
      if (!asyncPushStillAllowed(policyMessage, config, now)) {
        await this.forgetOpenRunRef(run.handoffRef)
        continue
      }
      // Gate 4: already delivered or recalled.
      if (
        (this.deliveredRefs?.has(run.handoffRef) ?? false) ||
        this.recalls.has(run.messageId)
      ) {
        await this.forgetOpenRunRef(run.handoffRef)
        continue
      }
      if (!this.active()) break
      if (foregroundBusy(run.key)) continue
      if (this.asyncWatches.has(run.key)) continue
      const item: AsyncWatchItem = {
        ...policyMessage,
        messageId: run.messageId
      }
      this.asyncWatches.register({
        key: run.key,
        bot: run.bot,
        orcaChatId: run.orcaChatId,
        item,
        handoffRef: run.handoffRef,
        baselineCount: run.baselineCount,
        baselineEntryHash: run.baselineEntryHash,
        turnStartedAt: run.turnStartedAt,
        startedAt: run.startedAt,
        ttlMs: run.ttlMs
      })
      recovered += 1
    }
    return recovered
  }

  /**
   * Sends a sanitized terminal notice for a watch that failed or whose Orca
   * chat closed, then clears its recovery metadata. Group chats never receive
   * any error detail, path, command or stack trace.
   */
  private async deliverAsyncTerminal(
    watch: AsyncWatch,
    outcome: AsyncTerminalFailure,
    summary: string
  ): Promise<void> {
    const ref =
      watch.handoffRef ??
      (watch.body ? handoffRef(watch.body) : null) ??
      watch.item.messageId
    const delivered = await this.checkDeliveredRef(ref)
    if (delivered === 'delivered') {
      await this.forgetOpenRunForWatch(watch)
      return
    }
    // Unknown deliver ring: fail closed. Keep the open run for recovery and
    // send no failure notice that could duplicate an already delivered reply.
    if (delivered === 'unknown') return
    await this.forgetOpenRunForWatch(watch)
    const config = this.getConfig()
    if (!this.active() || !config.asyncPushEnabled) return
    if (this.recalls.has(watch.item.messageId)) return
    if (!asyncPushStillAllowed(watch.item, config, this.now())) {
      this.logActive('异步失败提示已取消：访问策略已变更。', 'warn')
      return
    }
    const target = this.replyTarget(watch.item, config)
    if (!target.chatId) {
      this.logActive(NOTIFY.privateUnavailable, 'warn')
      return
    }
    const text = this.terminalFailureNotice(watch.item, outcome, summary)
    const body = target.appendLink ? `${text}\n\n回到原群：${target.appendLink}` : text
    const result = await this.delivery.send(
      target.chatId,
      { text: body },
      { replyTo: target.replyTo, replyInThread: target.replyInThread }
    )
    if (!result.delivered && this.active()) {
      this.logActive('异步失败提示发送失败。', 'error')
    }
  }

  /** Pushes a late reply after re-checking the *current* access policy. */
  private async deliverAsyncReply(
    watch: AsyncWatch,
    reply: string
  ): Promise<AsyncReplyOutcome | void> {
    const config = this.getConfig()
    // A recall of the originating message cancels its late push too: nothing
    // from a recalled message may reach the conversation. Checked repeatedly
    // across the awaits below because a recall can arrive between sends.
    const blocked = (): boolean =>
      !this.active() || this.recalls.has(watch.item.messageId)
    const settleDone = (): Promise<void> => this.forgetOpenRunForWatch(watch)
    const ref =
      watch.handoffRef ??
      (watch.body ? handoffRef(watch.body) : null) ??
      watch.item.messageId
    const settleDelivered = async (): Promise<void> => {
      await this.rememberDelivered(ref, watch.item.messageId)
      await settleDone()
    }
    // Stop/retire keeps the persisted open run for restart recovery; a recall
    // or a permanent policy refusal ends it.
    const bail = async (): Promise<boolean> => {
      if (!this.active()) return true
      if (this.recalls.has(watch.item.messageId)) {
        await settleDone()
        return true
      }
      return false
    }
    // Re-check the live switch: a user who turns "auto async push" off (or a
    // bridge that is shutting down) must not receive a task result that was
    // still in flight when the setting changed.
    if (await bail()) return
    const firstCheck = await this.checkDeliveredRef(ref)
    if (firstCheck === 'delivered') {
      await settleDone()
      return
    }
    if (firstCheck === 'unknown') return 'retry'
    if (!config.asyncPushEnabled) {
      await settleDone()
      return
    }
    if (!asyncPushStillAllowed(watch.item, config, this.now())) {
      // The sender/group was removed while the task ran: never widen access.
      this.logActive('异步回推已取消：访问策略已变更。', 'warn')
      await settleDone()
      return
    }
    const target = this.replyTarget(watch.item, config)
    if (!target.chatId) {
      this.logActive(NOTIFY.privateUnavailable, 'warn')
      await settleDone()
      return
    }
    const readOnly = watch.item.accessLevel === 'read-only'
    const baseReply = stripAnsi(reply)
    // A read-only group member never receives local image/file uploads: local
    // markers are stripped without touching the filesystem.
    const prepared =
      !readOnly && config.imageTransferEnabled
        ? await this.prepareOutboundImages(baseReply)
        : {
            text: readOnly ? stripLocalResourceMarkers(baseReply) : baseReply,
            images: [] as Buffer[]
          }
    if (await bail()) return
    const withFiles =
      !readOnly && config.fileTransferEnabled
        ? await this.prepareOutboundFiles(prepared.text)
        : { text: prepared.text, files: [] as Array<{ source: Buffer; fileName: string }> }
    if (await bail()) return
    const finalCheck = await this.checkDeliveredRef(ref)
    if (finalCheck === 'delivered') {
      await settleDone()
      return
    }
    if (finalCheck === 'unknown') return 'retry'
    const hasText = withFiles.text.trim() !== ''
    if (!hasText && prepared.images.length === 0 && withFiles.files.length === 0) {
      await settleDone()
      return
    }
    const mode = normalizeReplyCardMode(config.replyCardMode)
    const header = resolveAsyncReplyHeader(config, watch.bot)
    const meta: ReplyMetaFooterInput | undefined = config.replyCardMetaFooter
      ? {
          enabled: true,
          botName: watch.bot,
          elapsedMs: Math.max(0, this.now() - (watch.turnStartedAt ?? watch.startedAt))
        }
      : undefined
    if (hasText) {
      // Drop only leading blank lines (including CR, NBSP and full-width spaces)
      // so a hidden header starts at the reply's own first line; the first line's
      // indentation and all inner formatting stay.
      const cleanBody = withFiles.text.replace(/^(?:[ \t\u00A0\u3000]*(?:\r\n|\r|\n))+/, '')
      const text = header !== '' ? `${header}\n\n${cleanBody}` : cleanBody
      if (!(await this.sendReplyText(target, text, mode, blocked, meta))) {
        if (!blocked()) this.logActive('异步回推发送失败。', 'error')
        if (this.active()) await settleDone()
        return
      }
      // Text is already visible: record the delivered ref before images/files
      // so a stop during those later sends cannot make a restart resend text.
      await settleDelivered()
      if (await bail()) return
      // Message-level key: `watch.key` is conversation-level, so reusing it
      // would silently drop every later async image/file in the same chat.
      await this.sendImages(target, prepared.images, `async:${watch.item.messageId}`, blocked)
      if (await bail()) return
      await this.sendFiles(target, withFiles.files, `async:${watch.item.messageId}`, blocked)
    } else if (header !== '') {
      // An attachment-only late reply still carries the push header, so the
      // owner sees which task finished before the pictures/files.
      if (!(await this.sendReplyText(target, header, mode, blocked, meta))) {
        if (!blocked()) this.logActive('异步回推发送失败。', 'error')
        if (this.active()) await settleDone()
        return
      }
      await settleDelivered()
      if (await bail()) return
      await this.sendImages(target, prepared.images, `async:${watch.item.messageId}`, blocked)
      if (await bail()) return
      await this.sendFiles(target, withFiles.files, `async:${watch.item.messageId}`, blocked)
    } else {
      // Hidden header with no text: never send an empty text reply, only the
      // attachments, then the owner-dm AppLink the text would have carried.
      const imagesOk = await this.sendImages(
        target,
        prepared.images,
        `async:${watch.item.messageId}`,
        blocked
      )
      if (await bail()) return
      const filesOk = await this.sendFiles(
        target,
        withFiles.files,
        `async:${watch.item.messageId}`,
        blocked
      )
      if (await bail()) return
      let linkOk = true
      if (target.appendLink) {
        linkOk = await this.sendWithFallback(
          target.chatId,
          `回到原群：${target.appendLink}`,
          target.replyTo,
          target.replyInThread
        )
      }
      if (await bail()) return
      if (!imagesOk || !filesOk || !linkOk) {
        if (!blocked()) {
          this.logActive(
            !linkOk && imagesOk && filesOk
              ? '异步回推回群链接发送失败。'
              : '异步回推发送失败。',
            'error'
          )
        }
        if (this.active()) await settleDone()
        return
      }
    }
    // The sends above may have been the last work before a stop/delete/recall.
    // Record the delivered ref as soon as the full send succeeded so a restart
    // cannot push the same answer twice, regardless of a concurrent stop.
    await settleDelivered()
    if (blocked()) return
    // The result arrived after the foreground wait timed out: turn the stale
    // "timeout" progress card into a completed one. Only reached after the
    // stopped/asyncPushEnabled/policy/recall re-checks above and a successful
    // send. `ProgressCard.complete` also re-checks the same gate immediately
    // before its `updateCard`, so a stop inside this window cannot force a write.
    if (watch.completeProgress) {
      try {
        await watch.completeProgress()
      } catch (error) {
        this.logActive(`更新超时进度卡片失败：${describeError(error)}`, 'warn')
      }
    }
  }

  /**
   * Forgets one (Feishu chat, bot[, topic]) session mapping by the exact key
   * frozen when the `/new` turn started; never recomputed after an await.
   */
  private async resetMappingByKey(
    item: IncomingMessage,
    key: string,
    bot: string
  ): Promise<void> {
    this.asyncWatches.cancel(key)
    void this.forgetOpenRunKey(key)
    this.forgetStickyKey(key)
    if (!this.active()) return
    // A new Orca session starts from a fresh group-context window.
    this.groupContextCursors.clear(item.chatId, bot)
    try {
      await this.mappings.remove(key)
      this.notifyMappingChanged()
    } catch (error) {
      this.logActive(`重置会话映射失败：${describeError(error)}`, 'error')
    }
  }

  /**
   * Clears incremental group-context cursors when the panel resets or rebinds
   * a session. With no bot every cursor for that chat is cleared; the next
   * turn then reads a full bounded window again.
   */
  resetGroupContextCursor(chatId: string, bot?: string): void {
    if (typeof chatId !== 'string' || !chatId) return
    if (typeof bot === 'string' && bot !== '') {
      this.groupContextCursors.clear(chatId, bot)
      return
    }
    this.groupContextCursors.clear(chatId)
  }

  private rememberStopOwner(messageId: string, senderId: unknown): void {
    if (!messageId || typeof senderId !== 'string' || !senderId.trim()) return
    if (!this.stopOwners.has(messageId)) {
      if (this.stopOwners.size >= 200) {
        const oldest = this.stopOwners.keys().next()
        if (!oldest.done) this.stopOwners.delete(oldest.value)
      }
    }
    this.stopOwners.delete(messageId)
    this.stopOwners.set(messageId, senderId.trim())
  }

  private stopIdentityFor(messageId: string): { profileId: string; messageId: string } | undefined {
    if (!this.profileId || !messageId) return undefined
    return { profileId: this.profileId, messageId }
  }

  /**
   * User stop from a card button. Only the original trigger sender or an
   * explicit DM allowlist member may stop; a mismatch is refused before any
   * card, watch or recovery cleanup. The callback `profileId` is re-checked.
   */
  async stopTurnByMessage(input: {
    messageId: string
    profileId: string
    operatorOpenId: string
  }): Promise<StopTurnResult> {
    if (!this.active()) return { ok: false, reason: 'not_found' }
    const id = typeof input.messageId === 'string' ? input.messageId.trim() : ''
    if (!id) return { ok: false, reason: 'not_found' }
    if (this.profileId !== undefined && input.profileId !== this.profileId) {
      return { ok: false, reason: 'forbidden' }
    }
    const control = this.controls.get(id) ?? null
    const watch = this.asyncWatches.findByMessageId(id)
    const sender = control?.senderId ?? watch?.item.senderId ?? this.stopOwners.get(id)
    const operator = typeof input.operatorOpenId === 'string' ? input.operatorOpenId.trim() : ''
    const senderId = typeof sender === 'string' ? sender.trim() : ''
    const allowed =
      operator !== '' &&
      ((senderId !== '' && operator === senderId) ||
        isExplicitDmTarget(this.getConfig().dmAllowlist, operator))
    if (!allowed) return { ok: false, reason: 'forbidden' }
    if (!control && !watch) return { ok: false, reason: 'not_found' }
    if (control) await this.terminateControl(control)
    if (watch) {
      this.asyncWatches.cancelMessage(id)
      void this.forgetOpenRunMessage(id)
    }
    return { ok: true }
  }

  /**
   * Synchronous cancellation boundary for an explicit stop: flips `cancelled`
   * first, removes watches/recovery immediately, and only then awaits card
   * rewrites that remove the button and mark `已停止`.
   */
  private terminateControl(control: TurnControl): Promise<void> {
    control.cancelled = true
    control.stoppedByUser = true
    const progress = control.progress
    control.progress = null
    const streaming = control.streaming
    control.streaming = null
    const reaction = control.reaction
    control.reaction = null
    const tasks: Promise<unknown>[] = []
    if (progress) tasks.push(progress.stop(control.lastBasic, control.lastDetail))
    if (streaming) tasks.push(streaming.stop())
    if (reaction && this.active()) {
      tasks.push(this.endReaction({ messageId: control.messageId }, reaction))
    }
    this.asyncWatches.cancelMessage(control.messageId)
    void this.forgetOpenRunMessage(control.messageId)
    return Promise.all(tasks).then(() => undefined)
  }

  /** Zero-token `/stop`: cancels this session's running/queued/async tasks. */
  private async handleStopCommand(item: IncomingMessage): Promise<void> {
    if (!this.active()) return
    if (isReadOnlyAccess(item)) {
      await this.notify(item, '只读访客无权停止任务。', false)
      return
    }
    const config = this.getConfig()
    const stopped = await this.cancelSessionTasks(item, config)
    if (!this.active()) return
    await this.notify(item, formatStopReport(stopped), false)
    if (stopped > 0) this.logActive(`已通过 /stop 停止 ${stopped} 个任务。`)
  }

  /** Cancels matching queued messages, running controls and async watches. */
  private async cancelSessionTasks(item: IncomingMessage, config: BridgeConfig): Promise<number> {
    const primary = config.botName.trim()
    if (!primary) return 0
    const threadMode = item.chatType === 'group' && config.groupThreadMode === true
    const explicitThread = threadMode ? threadSessionKey(item.rootId, '', item.threadId) : ''
    const requester = typeof item.senderId === 'string' ? item.senderId.trim() : ''
    const requesterIsOwner =
      requester !== '' && isExplicitDmTarget(config.dmAllowlist, requester)
    // Same authorization as the stop button: only the original trigger sender
    // or an explicit DM allowlist owner may cancel a task, so one group member
    // cannot stop another member's task or a read-only member's turn.
    const mayCancel = (senderId: unknown): boolean => {
      if (requester === '') return false
      if (requesterIsOwner) return true
      return typeof senderId === 'string' && senderId.trim() === requester
    }
    // Match the whole Feishu chat (primary and every routable bot), narrowed to
    // the current topic when `/stop` itself carries one. A malformed key falls
    // back to the recorded chat id; a topic-mode stop without an explicit
    // thread broadcasts to all topics in that group.
    const matches = (key: string | null | undefined, chatId?: string): boolean => {
      const parsed = typeof key === 'string' ? parseMappingKey(key) : null
      if (!parsed) return chatId === item.chatId
      if (parsed.chatId !== item.chatId) return false
      return !threadMode || explicitThread === '' || parsed.threadKey === explicitThread
    }
    const stoppedIds = new Set<string>()
    const tasks: Promise<void>[] = []
    for (const control of this.controls.values()) {
      if (!mayCancel(control.senderId)) continue
      if (!matches(control.key, control.chatId)) continue
      stoppedIds.add(control.messageId)
      tasks.push(this.terminateControl(control))
    }
    // eslint-disable-next-line unicorn/no-useless-spread
    for (const [queueChatId, queue] of [...this.queues]) {
      const kept: QueuedTurn[] = []
      for (const queued of queue.items) {
        if (mayCancel(queued.message.senderId) && matches(queued.key, queued.message.chatId)) {
          stoppedIds.add(queued.message.messageId)
          this.releasePending(queued.key)
        } else {
          kept.push(queued)
        }
      }
      queue.items = kept
      if (!queue.running && queue.items.length === 0) this.queues.delete(queueChatId)
    }
    for (const watch of this.asyncWatches.list()) {
      if (!mayCancel(watch.item.senderId)) continue
      if (!matches(watch.key, watch.item.chatId)) continue
      stoppedIds.add(watch.item.messageId)
      this.asyncWatches.cancel(watch.key)
      void this.forgetOpenRunForWatch(watch)
    }
    if (stoppedIds.size > 0) this.settleIdle()
    await Promise.all(tasks)
    return stoppedIds.size
  }

  /** Zero-token `/usage`: strictly in-memory counters, no file or DB reads. */
  private async reportUsage(item: IncomingMessage): Promise<void> {
    if (!this.active()) return
    if (isReadOnlyAccess(item)) {
      await this.notify(item, '只读访客无权查看用量。', false)
      return
    }
    let counters: UsageCounters
    try {
      counters = this.usage?.() ?? {
        messagesToday: 0,
        activeBindings: 0,
        foregroundInFlight: 0,
        asyncWatches: 0,
        recoveredRuns: 0,
        recentTasks: []
      }
    } catch {
      counters = {
        messagesToday: 0,
        activeBindings: 0,
        foregroundInFlight: 0,
        asyncWatches: 0,
        recoveredRuns: 0,
        recentTasks: []
      }
    }
    await this.notify(item, formatUsageReport(counters), false)
  }

  /** Zero-token `/help`: the command cheatsheet plus this app's bots. */
  private async reportHelp(item: IncomingMessage, config: BridgeConfig): Promise<void> {
    if (item.accessLevel === 'read-only') {
      await this.notify(
        item,
        [
          'Feishu Bridge 只读群成员模式',
          '/help  查看本页说明',
          '仅支持普通文字问答与 /help；管理指令不可用，回复只含纯文字。'
        ].join('\n'),
        false
      )
      return
    }
    const bots = configuredBots(config)
    const lines = [
      'Feishu Bridge 指令',
      '/help  查看本页指令',
      '/bots  本应用的 Bot 与状态',
      '/items [Bot]  未关闭事项（仅私聊）',
      '/answer <编号> <内容>  回答待确认事项（仅私聊）',
      '/stop  停止当前会话正在运行或排队的任务',
      '/usage  查看本插件内存用量统计',
      '/new [Bot] [内容]  新建 Orca 会话映射',
      '/status [Bot]  查看连接与绑定状态',
      `本应用 Bot：${bots.length > 0 ? bots.join('、') : '未配置'}`
    ]
    await this.notify(item, lines.join('\n'), false)
  }

  /** `/bots`: only configured bots; never another app's or an unlisted bot. */
  private async reportBots(item: IncomingMessage, config: BridgeConfig): Promise<void> {
    const bots = configuredBots(config)
    if (bots.length === 0) {
      await this.notify(item, '本应用尚未配置 Bot。', false)
      return
    }
    let infos: BotInfo[] = []
    try {
      infos = (await this.gateway.listBots?.()) ?? []
    } catch {
      infos = []
    }
    const lines = bots.map((name) => {
      const info = infos.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase())
      if (!info) return `${name}`
      const agent = sanitizeCliText(info.agent, 40) || 'Bot'
      return `${name}（${agent}${info.paused ? '，已暂停' : ''}）`
    })
    await this.notify(item, ['本应用的 Bot：', ...lines].join('\n'), false)
  }

  /**
   * `/items [Bot]`: open items of configured bots, grouped by status. Private
   * chats only: item titles/context are owner-facing and must never land in a
   * group. Every value is sanitized again before it is shown.
   */
  private async reportItems(
    item: IncomingMessage,
    config: BridgeConfig,
    requestedBot: string | null,
    requestedToken: string | null
  ): Promise<void> {
    if (item.chatType !== 'p2p') {
      await this.notify(item, NOTIFY.privacyDmOnly, false)
      return
    }
    if (!this.items) {
      await this.notify(item, NOTIFY.itemsUnavailable, false)
      return
    }
    if (requestedToken && !requestedBot) {
      await this.notify(item, `未配置 Bot：${sanitizeCliText(requestedToken, 40)}。`, false)
      return
    }
    const bots = requestedBot ? [requestedBot] : configuredBots(config)
    if (bots.length === 0) {
      await this.notify(item, NOTIFY.noBot, false)
      return
    }
    const status = 'needs-you,in-progress,waiting,planned'
    const allowed = configuredBots(config)
    const collected: Array<{ bot: string; item: OrcaItem }> = []
    for (const bot of bots) {
      try {
        const items = await this.items.listItems(bot, { status, limit: 15 })
        for (const entry of items) {
          if (collected.length >= 15) break
          // Secondary owner gate: the list call is scoped to `bot`, but the
          // returned rows are re-checked case-insensitively so an item echoed
          // by the CLI under the wrong owner can never leak to this app.
          const owner = owningConfiguredBot(entry, allowed)
          if (!owner) continue
          if (requestedBot && owner.toLowerCase() !== requestedBot.toLowerCase()) continue
          collected.push({ bot: owner, item: entry })
        }
      } catch (error) {
        this.logActive(`读取事项失败：${describeError(error)}`, 'error')
      }
    }
    if (collected.length === 0) {
      await this.notify(item, '暂无未关闭事项。', false)
      return
    }
    const groups = new Map<string, string[]>()
    for (const { bot, item: entry } of collected) {
      const statusKey = normalizeItemStatus(entry.status)
      const list = groups.get(statusKey) ?? []
      // Same order as `decision-card.ts`: redact credentials, then strip CLI noise.
      const title = sanitizeCliText(redactSecrets(entry.title), 60) || '（无标题）'
      const who = bots.length > 1 ? ` · ${sanitizeCliText(bot, 40)}` : ''
      list.push(`#${entry.number} ${title}${who}`)
      groups.set(statusKey, list)
    }
    const order = ['needs_you', 'in_progress', 'waiting', 'planned']
    const labels: Record<string, string> = {
      needs_you: '待确认',
      in_progress: '进行中',
      waiting: '等待中',
      planned: '计划中'
    }
    const lines: string[] = []
    for (const key of order) {
      const list = groups.get(key)
      if (!list || list.length === 0) continue
      lines.push(`${labels[key] ?? key}：`, ...list.map((line) => `  ${line}`))
    }
    for (const [key, list] of groups) {
      if (order.includes(key)) continue
      lines.push(`${sanitizeCliText(key, 20)}：`, ...list.map((line) => `  ${line}`))
    }
    if (groups.has('needs_you')) {
      lines.push('', '回复待确认项：/answer <编号> <内容>')
    }
    await this.notify(item, lines.join('\n'), false)
  }

  /** `/answer <编号> <内容>`: DM only, re-validated by the item service. */
  private async handleAnswer(item: IncomingMessage, text: string): Promise<void> {
    if (item.chatType !== 'p2p') {
      await this.notify(item, NOTIFY.privacyDmOnly, false)
      return
    }
    if (!this.items) {
      await this.notify(item, NOTIFY.itemsUnavailable, false)
      return
    }
    const match = /^(\d+)\s+([\s\S]+)$/.exec(text.trim())
    if (!match) {
      await this.notify(item, NOTIFY.answerUsage, false)
      return
    }
    const result = await this.items.answerByNumber(Number(match[1]), match[2].trim())
    await this.notify(item, result.message, true)
  }

  /**
   * `/status`: the bound bot, the connection and the mapping state. Never
   * includes the App Secret or an allowlist id.
   */
  private async reportStatus(
    item: IncomingMessage,
    bot: string,
    config: BridgeConfig,
    key: string | null
  ): Promise<void> {
    if (!bot) {
      await this.notify(item, NOTIFY.noBot, false)
      return
    }
    let mapped = false
    if (key) {
      try {
        mapped = (await this.mappings.get(key)) !== null
      } catch {
        mapped = false
      }
    }
    if (this.recalls.has(item.messageId)) return
    const target = this.replyTarget(item, config)
    if (!target.chatId) {
      this.logActive(NOTIFY.privateUnavailable, 'warn')
      return
    }
    const routable = config.routableBots.length
      ? config.routableBots.map((name) => `/${name}`).join('、')
      : '未启用'
    const text = [
      'Feishu Bridge 状态',
      `Bot：${bot}`,
      '连接：已连接',
      `会话：${mapped ? '已绑定，继续现有 Orca 聊天' : '未绑定，下一条消息会新建聊天'}`,
      `群聊回复：${config.groupReplyMode === 'owner-dm' ? '私聊发送者' : '群内回复'}`,
      `回复阅读模式：${REPLY_CARD_MODE_LABELS[normalizeReplyCardMode(config.replyCardMode)]}`,
      `可路由 Bot：${routable}`
    ].join('\n')
    await this.sendToTarget(target, { text })
  }

  /**
   * Adds the "processing" reaction. The tenant may not accept OnIt, so the
   * documented fallbacks are tried in order; each failure is silent and the
   * turn continues either way.
   *
   * The SDK returns the reaction id. Keeping it lets `endReaction` call the
   * delete API directly, which is covered by `im:message.reactions:write_only`
   * and cannot remove a same-emoji reaction added by another app.
   */
  private async beginReaction(
    item: IncomingMessage,
    config: BridgeConfig,
    isCancelled?: () => boolean
  ): Promise<ReactionHandle | null> {
    // Adding the reaction is an outbound platform call; after a stop it must
    // not start (removing an already-added reaction stays best-effort cleanup).
    if (!this.active() || isCancelled?.()) return null
    // Read-only group members get no processing reaction (pure-text only).
    if (item.accessLevel === 'read-only') return null
    if (!config.onItReaction) return null
    // `owner-dm` promises the group sees no reaction; respect it.
    if (item.chatType === 'group' && config.groupReplyMode === 'owner-dm') return null
    const add = this.channel.addReaction
    if (typeof add !== 'function') return null
    for (const emoji of REACTION_FALLBACKS) {
      // The first add may reject (or wait) while a stop/delete commits. The
      // fallback is a new platform call, so it must pass the same gate again.
      if (!this.active() || isCancelled?.()) return null
      try {
        const added = await add.call(this.channel, item.messageId, emoji)
        const reactionId = typeof added === 'string' ? added.trim() : ''
        if (reactionId) return { emoji, reactionId }
        this.logActive('添加处理中表情未返回 reaction id，跳过移除。', 'warn')
        return null
      } catch {
        // Try the next fallback; the message is still processed.
      }
    }
    this.logActive('添加处理中表情失败，继续处理消息。', 'warn')
    return null
  }

  /**
   * Posts the "processing" card(s) once. Returns null when progress is disabled,
   * the channel cannot update cards, or every send failed — callers then fall
   * back to the existing text notices.
   *
   * A DM gets a single detail card in the already-private chat. A group always
   * gets the basic card; a trusted sender (`open_id` in the DM allowlist) also
   * gets a detail card by DM. The two cards update, finish and recall
   * independently, and a failed DM send silently degrades to the basic card.
   */
  private async startProgressCard(
    item: IncomingMessage,
    bot: string,
    startedAt: number,
    config: BridgeConfig,
    isCancelled?: () => boolean
  ): Promise<ProgressCards | null> {
    // A stop/recall during the preceding handoff/discovery must not post a card.
    if (!this.active() || isCancelled?.()) return null
    // Read-only group members never receive progress/decision-style cards.
    if (item.accessLevel === 'read-only') return null
    if (!config.showProgress) return null
    // Without updateCard the card could never leave "processing"; don't post it.
    if (typeof this.channel.updateCard !== 'function') return null

    const bindings: ProgressCardBinding[] = []
    const stop = this.stopIdentityFor(item.messageId)
    const target = this.replyTarget(item, config)
    if (target.privateMode) {
      // owner-dm: the group sees neither a card nor a reply; the detail card
      // goes privately to the triggering sender. No card is addressed by id.
      if (!target.chatId) {
        this.logActive(NOTIFY.privateUnavailable, 'warn')
        return null
      }
      const detail = await this.sendProgressCard(target.chatId, bot, startedAt, {
        detail: true,
        context: detailContext(item),
        label: '私聊细节卡',
        dedupeKey: `progress:${item.messageId}:private`,
        isCancelled,
        ...(stop ? { stop } : {})
      })
      if (detail) bindings.push({ card: detail, level: 'detail', primary: true })
      return bindings.length > 0 ? new ProgressCards(bindings) : null
    }

    if (item.chatType === 'p2p') {
      const card = await this.sendProgressCard(item.chatId, bot, startedAt, {
        detail: true,
        replyTo: item.messageId,
        dedupeKey: `progress:${item.messageId}:dm`,
        isCancelled,
        ...(stop ? { stop } : {})
      })
      if (card) bindings.push({ card, level: 'detail', primary: true })
      return bindings.length > 0 ? new ProgressCards(bindings) : null
    }

    // Group chat: the whole chat sees this card, so it is basic only.
    const base = await this.sendProgressCard(item.chatId, bot, startedAt, {
      detail: false,
      replyTo: item.messageId,
      replyInThread: config.groupThreadMode === true,
      dedupeKey: `progress:${item.messageId}:group`,
      isCancelled,
      ...(stop ? { stop } : {})
    })
    if (base) bindings.push({ card: base, level: 'basic', primary: true })

    if (isTrustedDetailSender(item, config) && !isCancelled?.()) {
      // Private detail card addressed by open_id; `channel.send` maps `ou_…` to
      // Feishu's open_id receive type with the existing send scope.
      const detail = await this.sendProgressCard(item.senderId, bot, startedAt, {
        detail: true,
        context: detailContext(item),
        label: '私聊细节卡',
        dedupeKey: `progress:${item.messageId}:detail`,
        isCancelled,
        ...(stop ? { stop } : {})
      })
      if (detail) bindings.push({ card: detail, level: 'detail' })
    }

    return bindings.length > 0 ? new ProgressCards(bindings) : null
  }

  /** Posts one card and returns its updater; logs and returns null on failure. */
  private async sendProgressCard(
    chatId: string,
    bot: string,
    startedAt: number,
    options: {
      detail: boolean
      context?: string
      replyTo?: string
      replyInThread?: boolean
      label?: string
      dedupeKey?: string
      isCancelled?: () => boolean
      stop?: { profileId: string; messageId: string }
    }
  ): Promise<ProgressCard | null> {
    // Each card of a group turn is posted in sequence; the stop/recall may land
    // between them. Check immediately before handing the card to the network.
    if (!this.active() || options.isCancelled?.()) return null
    try {
      const result = await this.delivery.send(
        chatId,
        {
          card: buildProgressCard({
            status: 'working',
            botName: bot,
            startedAt,
            now: this.now(),
            view: { steps: [] },
            detail: options.detail,
            context: options.context,
            ...(options.stop ? { stop: options.stop } : {})
          })
        },
        {
          replyTo: options.replyTo,
          replyInThread: options.replyInThread,
          dedupeKey: options.dedupeKey
        }
      )
      if (!result.delivered) {
        // `Delivery` already logged the platform error; keep the per-card
        // label so a DM-specific failure remains recognizable in the log.
        const label = options.label ?? '进度卡片'
        this.logActive(`${label}发送失败。`, 'error')
        if (label === '私聊细节卡') {
          this.logActive('私聊细节卡不可用，仅保留群基础卡。', 'warn')
        }
        return null
      }
      const messageId = result.messageId
      if (typeof messageId !== 'string' || !messageId) {
        this.logActive('进度卡片已发送但没有返回 messageId，跳过进度同步。', 'warn')
        return null
      }
      return new ProgressCard(this.channel, messageId, (message, level) => this.logActive(message, level), {
        botName: bot,
        startedAt,
        now: this.now,
        detail: options.detail,
        context: options.context,
        // Queued updates and the late async `complete` reach `updateCard`
        // through this card, so it owns the same synchronous bridge gate.
        isActive: () => this.active() && !options.isCancelled?.(),
        ...(options.stop ? { stop: options.stop } : {}),
        isOwnerActive: () => this.active()
      })
    } catch (error) {
      const label = options.label ?? '进度卡片'
      this.logActive(`${label}发送失败：${describeError(error)}`, 'error')
      if (label === '私聊细节卡') {
        // The sender may never have opened a DM with the bot, or the app's DM
        // range excludes them. Keep the group card and the reply path working.
        this.logActive('私聊细节卡不可用，仅保留群基础卡。', 'warn')
      }
      return null
    }
  }

  /**
   * The wait for one turn. An explicit option wins (tests, development);
   * otherwise the saved config decides. It is snapshotted once per turn, so a
   * config change while waiting affects the next message, not this one.
   */
  private resolveReplyTimeoutMs(): number {
    if (this.replyTimeoutOverrideMs !== undefined) return this.replyTimeoutOverrideMs
    return normalizeReplyTimeoutMinutes(this.getConfig().replyTimeoutMinutes) * 60_000
  }

  private async waitForReply(
    bot: string,
    orcaChatId: string,
    baseline: TranscriptSnapshot,
    _sentAt: number,
    body: string,
    onProgress?: (
      basic: ProgressView,
      detail: ProgressView | null,
      state: string | null
    ) => void,
    wantDetail = false,
    isCancelled?: () => boolean,
    onPartialReply?: (text: string) => void | Promise<void>
  ): Promise<WaitForReplyResult> {
    const stopped = (): boolean => !this.active() || isCancelled?.() === true
    const deadline = this.now() + this.resolveReplyTimeoutMs()
    const ref = handoffRef(body) ?? ''
    const anchor = ref || body
    let warned = false
    let lastBasic: ProgressView = { steps: [] }
    let lastDetail: ProgressView | null = null
    while (!stopped() && this.now() < deadline) {
      // `listChats` only confirms the chat is still open; a failure here must
      // not stop us from reading the transcript.
      let chatClosed = false
      try {
        const chats = await this.gateway.listChats(bot)
        // A stop/delete/recall may have committed while the chat list was in
        // flight. The read below is a local transcript read with no outbound
        // effect, but it still belongs to a turn that no longer exists.
        if (stopped()) return null
        chatClosed = !chats.some((candidate) => candidate.id === orcaChatId && !candidate.closed)
      } catch {
        // Unknown is not closed: the agent transcript is the stronger signal.
        if (stopped()) return null
      }

      let reply: ReadReplyResult | null = null
      try {
        // Read every poll so the card tracks tools as they run.
        reply = await this.gateway.readReply(orcaChatId)
      } catch (error) {
        if (!stopped() && !warned) {
          this.logActive(`轮询 Bot 回复失败：${describeError(error)}`, 'error')
          warned = true
        }
      }
      // Re-check after the transcript read before any progress card, log or
      // return path can use the late answer.
      if (stopped()) return null

      if (reply) {
        // The basic view never reads the journal: it is safe for a group card.
        // Only a detail card pays for `journal.read()`.
        const basic = progressView(reply.entries, 8, false)
        const detail =
          wantDetail && onProgress ? this.progressFor(orcaChatId, reply.entries) : null
        lastBasic = basic
        lastDetail = detail
        if (onProgress) onProgress(basic, detail, reply.state)
        // Stream incremental assistant text anchored strictly to this turn's
        // handoff (`handoffReplyText`) while the bot is still working, so a
        // previous turn's reply can never leak into a streaming card.
        if (
          !chatClosed &&
          reply.state === 'working' &&
          onPartialReply &&
          transcriptChanged(baseline, reply.entries)
        ) {
          const partial = ref
            ? handoffReplyTextByRef(reply.entries, ref)
            : handoffReplyText(reply.entries, body)
          if (typeof partial === 'string' && partial.trim() && !stopped()) {
            await onPartialReply(partial)
            if (stopped()) return null
          }
        }
        // Shared terminal classification: completed > failed > chat_closed >
        // pending. A completed reply still requires a changed transcript and a
        // settled state so a live partial never finalizes the foreground turn.
        const outcome = resolveTerminalOutcome({
          entries: reply.entries,
          state: reply.state,
          anchor,
          chatClosed
        })
        if (
          outcome === 'failed' &&
          transcriptChanged(baseline, reply.entries)
        ) {
          const summary =
            extractTurnFailureSummary(reply.entries, anchor) ||
            (reply.state === 'error' || reply.state === 'failed' ? reply.state : '')
          return { kind: 'failed', outcome: 'failed', summary, basic, detail }
        }
        if (
          outcome === 'completed' &&
          reply.state !== 'working' &&
          reply.state !== 'running' &&
          transcriptChanged(baseline, reply.entries)
        ) {
          const text = ref
            ? handoffReplyTextByRef(reply.entries, ref)
            : handoffReplyText(reply.entries, body)
          if (typeof text === 'string' && text.trim()) {
            return { kind: 'reply', text, basic, detail }
          }
        }
        if (chatClosed) {
          return { kind: 'failed', outcome: 'chat_closed', summary: '', basic, detail }
        }
      } else if (chatClosed) {
        return { kind: 'failed', outcome: 'chat_closed', summary: '', basic: lastBasic, detail: lastDetail }
      }
      await this.sleep(this.pollIntervalMs)
      if (stopped()) return null
    }
    return { kind: 'expired', basic: lastBasic, detail: lastDetail }
  }

  /**
   * Reads the chat list and treats a malformed response as a failed read, so a
   * gateway bug can never produce an empty or partial discovery baseline.
   */
  private async listChats(bot: string): Promise<BotChatView[]> {
    const chats = await this.gateway.listChats(bot)
    if (!Array.isArray(chats)) throw new Error('Bot 会话列表格式异常')
    return chats
  }

  /** The transcript fingerprint to diff against; empty when it cannot be read. */
  private async readSnapshot(orcaChatId: string): Promise<TranscriptSnapshot> {
    try {
      const reply = await this.gateway.readReply(orcaChatId)
      return transcriptSnapshot(reply.entries)
    } catch (error) {
      this.logActive(`发送前读取聊天记录失败，使用空基线：${describeError(error)}`, 'warn')
      return emptyTranscriptSnapshot()
    }
  }

  /**
   * The full detail view: the transcript's current turn, pending/error text and
   * the local journal's thinking/tool arguments merged in. Only called when a
   * detail card exists, so a group's basic card never reads the journal.
   */
  private progressFor(orcaChatId: string, entries: readonly TranscriptEntry[]): ProgressView {
    const base = progressView(entries, 8, true)
    const journal = this.getJournal()
    if (!journal) return base
    let rich: JournalProgress | null = null
    try {
      rich = journal.read(orcaChatId)
    } catch {
      rich = null
    }
    if (!rich || (rich.steps.length === 0 && !rich.thinking)) return base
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
          log: (message, level) => this.logActive(message, level),
          userDataPath: process.env.ORCA_USER_DATA_PATH
        })
      } catch {
        this.journal = null
      }
    }
    return this.journal
  }

  /** Forwards the reply in chunks to the turn's reply target. */
  private async forward(
    item: IncomingMessage,
    reply: string,
    config: BridgeConfig,
    isCancelled?: () => boolean,
    streaming: StreamingReplyController | null = null,
    meta?: ReplyMetaFooterInput
  ): Promise<ForwardOutcome> {
    const blocked = (): boolean => !this.active() || isCancelled?.() === true
    const ref = handoffRefFor(item)
    // A reply found in the last poll can be returned after a stop/recall.
    if (blocked()) {
      if (streaming) await streaming.cancel()
      return 'failed'
    }
    const firstCheck = await this.checkDeliveredRef(ref)
    if (firstCheck === 'delivered') {
      if (streaming) await streaming.cancel()
      return 'delivered'
    }
    if (firstCheck === 'unknown') {
      if (streaming) await streaming.cancel()
      return 'unknown'
    }
    const target = this.replyTarget(item, config)
    if (!target.chatId) {
      if (streaming) await streaming.cancel()
      this.logActive(NOTIFY.privateUnavailable, 'warn')
      return 'failed'
    }
    // Outbound images are parsed only from the current assistant answer (the
    // caller passes that text, never untrusted reference material), and only
    // when the profile allows image transfer.
    const readOnly = item.accessLevel === 'read-only'
    const baseReply = stripAnsi(reply)
    const prepared =
      !readOnly && config.imageTransferEnabled
        ? await this.prepareOutboundImages(baseReply)
        : {
            text: readOnly ? stripLocalResourceMarkers(baseReply) : baseReply,
            images: [] as Buffer[]
          }
    if (blocked()) {
      if (streaming) await streaming.cancel()
      return 'failed'
    }
    const withFiles =
      !readOnly && config.fileTransferEnabled
        ? await this.prepareOutboundFiles(prepared.text)
        : { text: prepared.text, files: [] as Array<{ source: Buffer; fileName: string }> }
    if (blocked()) {
      if (streaming) await streaming.cancel()
      return 'failed'
    }
    const laterCheck = await this.checkDeliveredRef(ref)
    if (laterCheck === 'delivered') {
      if (streaming) await streaming.cancel()
      return 'delivered'
    }
    if (laterCheck === 'unknown') {
      if (streaming) await streaming.cancel()
      return 'unknown'
    }
    const hasText = withFiles.text.trim() !== ''
    if (!hasText && prepared.images.length === 0 && withFiles.files.length === 0) {
      if (streaming) await streaming.cancel()
      return 'failed'
    }
    const mode = normalizeReplyCardMode(config.replyCardMode)
    const cardFooter = formatReplyCardFooter({ appendLink: target.appendLink, meta })
    let textOk = true
    if (hasText) {
      if (streaming && streaming.hasSentMessage()) {
        const finalized = await streaming.finalize(withFiles.text, {
          mode,
          footer: cardFooter
        })
        textOk = finalized.handled
          ? finalized.delivered
          : await this.sendReplyText(target, withFiles.text, mode, blocked, meta)
      } else {
        if (streaming) await streaming.cancel()
        textOk = await this.sendReplyText(target, withFiles.text, mode, blocked, meta)
      }
    } else if (streaming) {
      if (streaming.hasSentMessage()) {
        await streaming.finalize('', { mode, footer: cardFooter })
      } else {
        await streaming.cancel()
      }
    }
    if (blocked()) return 'failed'
    const imagesOk = await this.sendImages(
      target,
      prepared.images,
      `forward:${item.messageId}`,
      blocked
    )
    if (blocked()) return 'failed'
    const filesOk = await this.sendFiles(
      target,
      withFiles.files,
      `forward:${item.messageId}`,
      blocked
    )
    if (blocked()) return 'failed'
    // A pure-attachment reply has no text to carry the owner-dm AppLink, so
    // send it as its own short message after the uploads.
    if (
      !hasText &&
      (prepared.images.length > 0 || withFiles.files.length > 0) &&
      target.appendLink &&
      !blocked()
    ) {
      await this.sendWithFallback(
        target.chatId,
        `回到原群：${target.appendLink}`,
        target.replyTo,
        target.replyInThread
      )
    }
    // Text is the primary payload: an upload failure is already logged (and
    // reported to the user by sendImages/sendFiles) and must not turn a
    // delivered reply into "转发失败". A pure-attachment reply has nothing
    // else to fall back on, so its upload result is the result.
    const sent = hasText ? textOk : imagesOk && filesOk
    return sent ? 'sent' : 'failed'
  }

  /**
   * Sends one reply body as Card 2.0 (or chunked Markdown/text in `classic`
   * mode). The owner-dm AppLink and opt-in metadata line sit in the outer
   * footer outside the fold, so they never disappear inside a collapsible panel.
   */
  private async sendReplyText(
    target: ReplyTarget,
    text: string,
    mode: ReplyCardMode,
    isCancelled?: () => boolean,
    meta?: ReplyMetaFooterInput
  ): Promise<boolean> {
    if (isCancelled?.()) return false
    if (!target.chatId) {
      this.logActive(NOTIFY.privateUnavailable, 'warn')
      return false
    }
    const footer = formatReplyCardFooter({ appendLink: target.appendLink, meta })
    if (usesReplyCard(mode, text)) {
      return this.delivery.sendReply(target.chatId, text, {
        replyTo: target.replyTo,
        replyInThread: target.replyInThread,
        mode,
        footer,
        chunkLimit: this.chunkLimit
      })
    }
    const chunks = chunkText(text, this.chunkLimit)
    for (let index = 0; index < chunks.length; index += 1) {
      if (isCancelled?.()) return false
      const suffix =
        target.appendLink && index === chunks.length - 1
          ? `\n\n回到原群：${target.appendLink}`
          : ''
      if (
        !(await this.sendWithFallback(
          target.chatId,
          chunks[index]! + suffix,
          target.replyTo,
          target.replyInThread
        ))
      ) {
        return false
      }
    }
    return true
  }

  /** Extracts and reads local image Markdown; any failure keeps the text. */
  private async prepareOutboundImages(
    text: string
  ): Promise<{ text: string; images: Buffer[] }> {
    if (!this.outboundImages) return { text, images: [] }
    try {
      const collected = await this.outboundImages.collect(text)
      return {
        text: collected.text,
        images: collected.images.map((image) => image.source)
      }
    } catch (error) {
      this.logActive(`解析回复中的本地图片失败，已降级为纯文字：${describeError(error)}`, 'warn')
      return { text, images: [] }
    }
  }

  /** Extracts and reads local file links; any failure keeps the text. */
  private async prepareOutboundFiles(
    text: string
  ): Promise<{ text: string; files: Array<{ source: Buffer; fileName: string }> }> {
    if (!this.outboundFiles) return { text, files: [] }
    try {
      const collected = await this.outboundFiles.collect(text)
      return { text: collected.text, files: collected.files }
    } catch (error) {
      this.logActive(`解析回复中的本地文件失败，已降级为纯文字：${describeError(error)}`, 'warn')
      return { text, files: [] }
    }
  }

  /** Uploads up to four already-validated images; each failure is isolated. */
  private async sendImages(
    target: ReplyTarget,
    images: readonly Buffer[],
    dedupeBase: string,
    isCancelled?: () => boolean
  ): Promise<boolean> {
    let allSent = true
    let permissionDenied = false
    for (let index = 0; index < images.length; index += 1) {
      if (isCancelled?.()) break
      const result = await this.delivery.send(
        target.chatId,
        { image: { source: images[index]! } },
        {
          replyTo: target.replyTo,
          replyInThread: target.replyInThread,
          dedupeKey: `${dedupeBase}:image:${index + 1}`
        }
      )
      if (!result.delivered) {
        allSent = false
        permissionDenied ||= result.permissionDenied === true
        this.logActive('图片上传失败，已保留文字回复。', 'warn')
      }
    }
    if (!allSent && this.active() && !isCancelled?.()) {
      // The image marker was already removed from the text, so without this
      // the Feishu user would see neither the picture nor any explanation.
      const hint = permissionDenied
        ? '图片发送失败：应用缺少 im:resource 权限，请在飞书开发者后台开通后重新发布应用。'
        : '图片发送失败，已保留文字回复。请稍后重试。'
      await this.delivery.send(target.chatId, { text: hint }, {
        replyTo: target.replyTo,
        replyInThread: target.replyInThread,
        dedupeKey: `${dedupeBase}:image-failed`
      })
    }
    return allSent
  }

  /** Uploads up to three already-validated files; each failure is isolated. */
  private async sendFiles(
    target: ReplyTarget,
    files: ReadonlyArray<{ source: Buffer; fileName: string }>,
    dedupeBase: string,
    isCancelled?: () => boolean
  ): Promise<boolean> {
    let allSent = true
    let permissionDenied = false
    for (let index = 0; index < files.length; index += 1) {
      if (isCancelled?.()) break
      const result = await this.delivery.send(
        target.chatId,
        { file: { source: files[index]!.source, fileName: files[index]!.fileName } },
        {
          replyTo: target.replyTo,
          replyInThread: target.replyInThread,
          dedupeKey: `${dedupeBase}:file:${index + 1}`
        }
      )
      if (!result.delivered) {
        allSent = false
        permissionDenied ||= result.permissionDenied === true
        this.logActive('文件上传失败，已保留文字回复。', 'warn')
      }
    }
    if (!allSent && this.active() && !isCancelled?.()) {
      // The link marker was already removed from the text, so without this the
      // Feishu user would see neither the file nor any explanation.
      const hint = permissionDenied
        ? '文件发送失败：应用缺少 im:resource 权限，请在飞书开发者后台开通后重新发布应用。'
        : '文件发送失败，已保留文字回复。请稍后重试。'
      await this.delivery.send(target.chatId, { text: hint }, {
        replyTo: target.replyTo,
        replyInThread: target.replyInThread,
        dedupeKey: `${dedupeBase}:file-failed`
      })
    }
    return allSent
  }

  private async sendWithFallback(
    chatId: string,
    text: string,
    replyTo?: string,
    replyInThread?: boolean
  ): Promise<boolean> {
    return this.delivery.sendWithFallback(chatId, text, { replyTo, replyInThread })
  }

  /** Sends one already-built message to an explicit target (status replies). */
  private async sendToTarget(
    target: ReplyTarget,
    input: { markdown: string } | { text: string }
  ): Promise<boolean> {
    if (!target.chatId) {
      this.logActive(NOTIFY.privateUnavailable, 'warn')
      return false
    }
    const withLink =
      target.appendLink && 'text' in input
        ? { text: `${input.text}\n\n回到原群：${target.appendLink}` }
        : input
    const result = await this.delivery.send(target.chatId, withLink, {
      replyTo: target.replyTo,
      replyInThread: target.replyInThread
    })
    return result.delivered
  }

  private async notify(item: IncomingMessage, text: string, replyTo: boolean): Promise<void> {
    // The single entry point for every plain-text notice; a notice started from
    // an already-resolved await must not outlive the stop/delete/recall commit.
    if (!this.active()) return
    if (typeof item.messageId === 'string' && this.recalls.has(item.messageId)) return
    const target = this.replyTarget(item, this.getConfig())
    if (!target.chatId) {
      this.logActive(NOTIFY.privateUnavailable, 'warn')
      return
    }
    const body = target.appendLink ? `${text}\n\n回到原群：${target.appendLink}` : text
    // In a topic the command receipt must stay in the thread even when the
    // caller asked not to quote the triggering message; a bare `message.create`
    // would drop it into the group's main timeline.
    const quote =
      target.replyInThread === true ? target.replyTo : replyTo ? target.replyTo : undefined
    await this.delivery.send(target.chatId, { text: body }, {
      replyTo: quote,
      replyInThread: target.replyInThread
    })
  }

  /**
   * `owner-dm` group mode sends every part of the turn privately to the
   * triggering sender, with an AppLink back to the group. The private chat is
   * addressed by the sender's `ou_` open_id; when the event did not include
   * one, nothing is sent to the group (fail closed for privacy).
   */
  private replyTarget(item: IncomingMessage, config: BridgeConfig): ReplyTarget {
    // Read-only members always get an in-place pure-text reply; never a DM or
    // an AppLink, even if the config changes to owner-dm mid-turn.
    if (item.accessLevel === 'read-only') {
      return {
        chatId: item.chatId,
        replyTo: item.messageId,
        replyInThread: item.chatType === 'group' && config.groupThreadMode === true,
        appendLink: '',
        privateMode: false
      }
    }
    if (item.chatType === 'group' && config.groupReplyMode === 'owner-dm') {
      const sender = typeof item.senderId === 'string' ? item.senderId.trim() : ''
      if (!sender.startsWith('ou_')) {
        return { chatId: '', appendLink: '', privateMode: true }
      }
      return {
        chatId: sender,
        appendLink: groupAppLink(item.chatId, config.domain),
        privateMode: true
      }
    }
    return {
      chatId: item.chatId,
      replyTo: item.messageId,
      // Topic groups get a native in-place thread reply; every other mode is
      // byte-identical to the pre-`groupThreadMode` behavior.
      replyInThread: item.chatType === 'group' && config.groupThreadMode === true,
      appendLink: '',
      privateMode: false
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

function textStartsWithSlash(value: string): boolean {
  return value.trimStart().startsWith('/')
}

/**
 * v1.0 B1: strips every local image/file Markdown marker (and a trailing
 * unclosed marker) from an outbound answer without reading any local file.
 * Used for read-only group members, whose replies must stay pure text.
 */
export function stripLocalResourceMarkers(text: string): string {
  let out = stripAnsi(typeof text === 'string' ? text : '')
  const refs = [...extractLocalImageRefs(out), ...extractLocalFileRefs(out)]
  if (refs.length > 0) {
    const sorted = [...refs].sort((left, right) => right.start - left.start)
    for (const ref of sorted) out = out.slice(0, ref.start) + out.slice(ref.end)
  }
  out = out.replace(/!\[[^\n]*$/, '')
  out = out.replace(
    /(?<!!)\[[^\]\n]*\]\(\s*<?(?:(?:\/|[a-zA-Z]:[\\/]|file:|\\\\)[^)\n]*)?$/i,
    ''
  )
  return tidyText(out)
}

export function describeError(error: unknown): string {
  if (error instanceof Error) return sanitizeCliText(error.message)
  return sanitizeCliText(String(error))
}

/** True for the bare built-in `/stop` route only. */
function routeIsStop(message: { content?: string }): boolean {
  return resolveRoute(message.content ?? '', '', []).kind === 'stop'
}
