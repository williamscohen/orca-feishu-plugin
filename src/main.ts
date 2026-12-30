// Orca plugin worker. One Feishu long connection per enabled app profile, one
// bridge per connection. All Orca Bot work goes through the local `orca` CLI
// (src/cli.ts); see src/bridge.ts for the per-Feishu-chat loop.
import { createHash } from 'node:crypto'
import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import {
  createLarkChannel,
  type CardActionResponse,
  type CardActionEvent,
  type LarkChannel,
  type NormalizedMessage
} from '@larksuite/channel'
// `Domain` is the numeric enum the channel SDK expects (Feishu = 0, Lark = 1);
// `@larksuite/channel` re-exports neither, so it comes from the node SDK.
import { Domain } from '@larksuiteoapi/node-sdk'
import {
  exportBackup,
  mergeBackupIntoProfiles,
  parseBackup,
  serializeBackup
} from './backup'
import {
  ChatAvatarCache,
  downloadAvatarImage,
  fetchChatAvatars,
  normalizeCachedAvatar,
  requestBotInfo,
  validateAvatarUrl,
  type CachedAvatar,
  type FetchAvatarDeps
} from './bot-avatar'
import {
  Bridge,
  describeError,
  type BridgeOptions,
  type ChannelPort,
  type IncomingMessage
} from './bridge'
import { createOrcaCli, sanitizeCliText, type BotInfo, type OrcaCli } from './cli'
import { itemLink, openItemLink, OPEN_ITEM_TIMEOUT_MS } from './item-routing'
import {
  prepareDecisionCard,
  DecisionCardRegistry,
  type TrackedDecisionCard
} from './decision-card'
import {
  ItemAnswerService,
  PushedItemsTracker,
  configuredBots,
  explicitDmTargets,
  isExplicitDmTarget,
  matchesConfiguredBot,
  isNeedsYou,
  itemPushKey,
  itemSnapshotKey,
  owningConfiguredBot,
  ITEM_POLL_INTERVAL_MS,
  parseCardAnswerAction,
  parseMultiSelectAction,
  urgentAppRequest,
  isUrgentScopeError,
  sendDecisionCard,
  type ItemAnswerResult,
  type OrcaItem
} from './items'

import {
  avatarKeyForProfile,
  decisionCardsKeyForProfile,
  DEFAULT_APP_NAME,
  DEFAULT_PROFILE_ID,
  deliveredRefsKeyForProfile,
  discoveredGroupsKeyForProfile,
  findDuplicateAppId,
  isGroupThreadStickyEnabled,
  isBlankAppProfile,
  isValidProfileId,
  mappingKeyForProfile,
  MAX_APPS,
  nextProfileId,
  normalizeAppProfile,
  openRunsKeyForProfile,
  pushedItemsKeyForProfile,
  normalizeAppProfiles,
  normalizeStringList,
  profileDisplayName,
  refusedHistoryKeyForProfile,
  secretKeyForProfile,
  shouldReconnectProfileChange,
  STORAGE_KEYS,
  normalizeNeedsYouHoldMaxMinutes,
  normalizeNeedsYouIdleMinutes,
  normalizeNeedsYouUrgentAfterMinutes,
  normalizeNeedsYouUrgentMode,
  type AppProfileConfig
} from './config'
import type { UsageCounters } from './commands'
import {
  PresenceHoldTable,
  PresenceProbe,
  defaultPresenceRunner,
  resolveHoldAction,
  resolvePresenceStatus,
  type PresenceRunner
} from './presence'
import { truncateUtf16 } from './chunk'
import { describeChatListError } from './chat-error'
import { Deduper } from './dedup'
import { Delivery } from './delivery'
import { MAX_DIRECT_SEND_LENGTH } from './protocol'
import { isValidDiscoveredChatId, DiscoveredGroupStore } from './discovered-groups'
import {
  SelfCheckManager,
  SELF_CHECK_CALLBACK_KIND,
  SELF_CHECK_UNAUTHORIZED_TOAST
} from './self-check'
import { parseRecallPayload } from './recall'
import { createRedactingLogger, redactLogLine } from './logger'
import {
  findMapping,
  KeyedStorage,
  MappingStore,
  type ChatMapping,
  type JsonStorage
} from './mapping'
import { cleanupDefaultMediaRoot, inboundTextFor, mediaLogAllowed, MediaStore } from './media'
import { OutboundImageCollector } from './outbound-image'
import { OutboundFileCollector } from './outbound-file'
import { PairingStore } from './pairing'
import { LogRing, ProfileObservability } from './panel-metrics'
import {
  buildAppUpgradeUrl,
  QrAuthManager,
  type QrAuthResult,
  type RegisterAppFn,
  type RenderQrFn
} from './qr'
import { redactSecrets } from './redact'
import {
  GroupNameResolver,
  normalizeRefusedHistory,
  RefusedRecorder
} from './refused'
import { ReferenceExpander, type RawReferenceItem } from './reference'
import { DeliveredRefStore, OpenRunStore } from './open-runs'
import { parseMappingKey, resolveRoute } from './route'
import {
  buildSessionBinding,
  sessionBotOf,
  sortSessions,
  type SessionChatStatus
} from './session'
import type { BotChatView } from './replies'
import type { GroupHistorySource } from './group-context'
import { SessionSwitchGate, type SessionSwitchLease } from './session-gate'
import { OwnMessageIds } from './own-message'
import { installSystemCaTrust } from './system-ca'
import { normalizeDirectSendText } from './text'
import { UpdateChecker, type UpdateCheckerOptions } from './update-checker'
import type {
  ActionResult,
  AppProfileView,
  AppUpgradeUrlResult,
  AvatarRefreshResult,
  BackupImportResult,
  BackupPreview,
  BotView,
  ChatListResult,
  ChatSummaryView,
  ConfigInput,
  DiscoveredGroupsResult,
  ConfigView,
  ConnectionState,
  LastRefused,
  LogLevel,
  LogsListResult,
  PairingResult,
  ProbeSelfCheckResult,
  ProfileStatusView,
  QrDomain,
  QrStartResult,
  QrUpdateEvent,
  RefusedKind,
  RefusedListResult,
  SessionBindingView,
  SessionCandidateResult,
  SessionCandidateView,
  SessionListResult,
  SessionMutationResult,
  StatusView,
  UpdateCheckResult
} from './protocol'

const CHAT_DESCRIPTION_MAX_LENGTH = 80
const SESSION_PREVIEW_MAX_LENGTH = 160
const PANEL_SEND_DEDUP_TTL_MS = 60_000
const PANEL_SEND_DEDUP_MAX_ENTRIES = 200
const PANEL_SEND_CONTENT_DEDUP_MAX_ENTRIES = 200
const PANEL_SEND_CLIENT_ID_MAX_LENGTH = 128

const STATUS_BAR_ID = 'feishu'
const STATUS_BAR_ICON = 'bot' as const

const STATUS_BAR: Record<ConnectionState, { text: string; tone: 'neutral' | 'accent' | 'success' | 'danger' }> = {
  disconnected: { text: 'Feishu 未连接', tone: 'neutral' },
  connecting: { text: 'Feishu 连接中', tone: 'accent' },
  connected: { text: 'Feishu 已连接', tone: 'success' },
  error: { text: 'Feishu 连接错误', tone: 'danger' }
}

const CONNECTION_LABEL: Record<ConnectionState, string> = {
  disconnected: '未连接',
  connecting: '连接中',
  connected: '已连接',
  error: '连接错误'
}

/**
 * Test seam for the QR flow. The real `registerApp` opens a browser login and
 * the real `connect` opens a Feishu long connection, neither of which a unit
 * test may do. Production never sets these.
 */
export interface QrRuntimeOverrides {
  register?: RegisterAppFn
  renderQr?: RenderQrFn
  connect?: (profileId?: string) => Promise<ActionResult>
}

let qrRuntimeOverrides: QrRuntimeOverrides = {}

/** Replaces the QR flow's side effects for tests. */
export function setQrRuntimeOverrides(overrides: QrRuntimeOverrides): void {
  qrRuntimeOverrides = { ...overrides }
}

/** Restores the production QR flow. */
export function resetQrRuntimeOverrides(): void {
  qrRuntimeOverrides = {}
}

/**
 * Test-only seams for the worker's long-lived runtime. The SDK channel and the
 * local CLI are the two outside edges a unit test cannot reach through
 * `mockHost`; replacing them lets `test/worker.test.ts` drive card actions and
 * one item scan without a network or a real `orca` binary.
 */
interface RuntimeOverrides {
  openItemLink?: typeof openItemLink
  channelFactory?: (options: Parameters<typeof createLarkChannel>[0]) => LarkChannel
  cli?: () => OrcaCli
  /** Test-only Bridge options (for deterministic reply timeouts/async polls). */
  bridgeOptions?: BridgeOptions
  /** Test-only avatar seam (bot-info read and guarded image download). */
  avatar?: FetchAvatarDeps
  /** Test-only update-checker seam (no network calls in worker tests). */
  updateChecker?: UpdateCheckerOptions
  /** Test-only clock override for deterministic TTL caches. */
  now?: () => number
  /** Test-only override of the card-action immediate response budget. */
  cardActionBudgetMs?: number
  /** Test-only presence seams; production uses OS probes with no shell. */
  presenceRunner?: PresenceRunner
  presencePlatform?: () => string
}

/** Feishu card callbacks time out after 3 s; answer immediately within this budget. */
export const CARD_ACTION_IMMEDIATE_BUDGET_MS = 2200

type CardActionOutcome =
  | { kind: 'result'; result: ItemAnswerResult }
  | { kind: 'error'; error: unknown }
  | { kind: 'timeout' }

let runtimeOverrides: RuntimeOverrides = {}

/** Counts from the last `installSystemCaTrust()` call; set once at activation. */
let systemCaStatus: { installed: boolean; system: number; total: number } | undefined

export function setRuntimeOverrides(overrides: RuntimeOverrides): void {
  runtimeOverrides = overrides
}

export function resetRuntimeOverrides(): void {
  runtimeOverrides = {}
}

/** Advances the 20-second item scan once, without waiting for the timer. */
export async function pollItemsOnceForTest(): Promise<void> {
  await runtime?.pollItemsNow()
}

/** Runs one async-watch poll for every connected app, without waiting for a timer. */
export async function pollAsyncOnceForTest(): Promise<void> {
  await runtime?.pollAsyncNow()
}

/** Feeds one cardAction event into the same handler the SDK calls. */
export async function dispatchCardActionForTest(
  profileId: string,
  event: CardActionEvent
): Promise<CardActionResponse | void> {
  return runtime?.dispatchCardAction(profileId, event)
}

/**
 * Worker-side blank check: keeps the panel-shared `isBlankAppProfile` export
 * byte-identical in Phase 1 while still treating the optional v1.0 fields as
 * configuration that must not be discarded by a cleanup delete/rebuild.
 */
function isBlankWorkerProfile(app: AppProfileConfig): boolean {
  return (
    isBlankAppProfile(app) &&
    (app.needsYouHoldWhenActive ?? false) === false &&
    normalizeNeedsYouIdleMinutes(app.needsYouIdleMinutes) === 5 &&
    normalizeNeedsYouHoldMaxMinutes(app.needsYouHoldMaxMinutes) === 10 &&
    normalizeNeedsYouUrgentMode(app.needsYouUrgentMode) === 'off' &&
    normalizeNeedsYouUrgentAfterMinutes(app.needsYouUrgentAfterMinutes) === 10 &&
    (app.groupReadOnlyAllowlist?.length ?? 0) === 0 &&
    (app.groupThreadSticky ?? false) === false
  )
}

type PanelSendDedupEntry =
  | { state: 'inflight'; promise: Promise<ActionResult> }
  | { state: 'done'; expiresAt: number; result: ActionResult }

interface PanelSendContentDedupEntry {
  expiresAt: number
  result: ActionResult
}

const DEFINITE_PANEL_SEND_FAILURES = new Set([
  'auth_failed',
  'format_error',
  'not_supported',
  'permission_denied',
  'rate_limited',
  'ssrf_blocked',
  'target_revoked',
  'upload_failed'
])

function panelSendErrorCode(error: unknown): string | number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' || typeof code === 'number' ? code : undefined
}

function panelSendHttpStatus(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined
  const record = error as Record<string, unknown>
  const response = record.response
  const cause = record.cause
  const causeRecord =
    cause && typeof cause === 'object' ? (cause as Record<string, unknown>) : undefined
  const causeResponse = causeRecord?.response
  const causeResponseRecord =
    causeResponse && typeof causeResponse === 'object'
      ? (causeResponse as Record<string, unknown>)
      : undefined
  const responseRecord =
    response && typeof response === 'object' ? (response as Record<string, unknown>) : undefined
  for (const value of [
    record.status,
    record.statusCode,
    responseRecord?.status,
    responseRecord?.statusCode,
    causeRecord?.status,
    causeRecord?.statusCode,
    causeResponseRecord?.status,
    causeResponseRecord?.statusCode
  ]) {
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return undefined
}

function isUncertainPanelSendFailure(error: unknown): boolean {
  const code = panelSendErrorCode(error)
  if (typeof code === 'string' && DEFINITE_PANEL_SEND_FAILURES.has(code)) return false
  const numericCode =
    typeof code === 'number'
      ? code
      : typeof code === 'string' && /^\d+$/.test(code)
        ? Number(code)
        : undefined
  if (numericCode !== undefined && Number.isFinite(numericCode)) {
    if (numericCode >= 1000) return false
    if (numericCode >= 400 && numericCode < 600) return numericCode === 408 || numericCode >= 500
  }
  const status = panelSendHttpStatus(error)
  if (status !== undefined) {
    if (status >= 400 && status < 500) return status === 408
    if (status >= 500) return true
  }
  return true
}

function panelSendContentKey(
  profileId: string,
  key: string,
  chatId: string,
  threadKey: string,
  normalizedText: string
): string {
  const hash = createHash('sha256').update(normalizedText, 'utf8').digest('hex')
  return JSON.stringify([profileId, key, chatId, threadKey, hash])
}

/** All per-profile connection state; nothing is shared between two apps. */
interface UrgentDecisionCard {
  messageId: string
  openId: string
  itemNumber: number
  askEventId: string
  sentAt: number
}

interface AppInstance {
  profile: AppProfileConfig
  hasSecret: boolean
  state: ConnectionState
  lastError: string | null
  channel: LarkChannel | null
  /**
   * Connection generation. Bumped synchronously whenever a channel is installed
   * or closed (including on reconnect, where the same instance gets a new
   * channel). Async work captures it together with the exact channel it uses,
   * so a reconnect cannot make an old expansion look current again.
   */
  connectionEpoch: number
  bridge: Bridge | null
  connectedAppId: string
  /** One connect/disconnect queue per profile: apps never block each other. */
  connectChain: Promise<ActionResult>
  /**
   * Set inside the delete commit before the map entry is removed. A connect
   * handler that captured this object may still be waiting on the network; it
   * must never install a channel/Bridge or process a message after this flips.
   * A replacement profile with the same id gets a new object, never this one.
   */
  retired: boolean
  /**
   * A late-channel close failure observed by an aborted connect, surfaced by
   * the delete teardown as a visible warning instead of being only logged.
   */
  cleanupFailure: string | null
  dedup: Deduper
  chatNames: Map<string, string | undefined>
  /** Per-app memory-only TTL cache of group picker avatars; cleared on disconnect/delete. */
  chatAvatars: ChatAvatarCache
  /** Per-app bounded idempotency cache for `mapping.send` (60 s / 200 entries). */
  panelSendDedup: Map<string, PanelSendDedupEntry>
  /** Per-app bounded partial/uncertain guard keyed by target + normalized body hash. */
  panelSendContentDedup: Map<string, PanelSendContentDedupEntry>
  mappings: MappingStore
  /** Per-session switch gate shared by panel mutations and Bridge admission. */
  sessionGate: SessionSwitchGate
  refusedRecorder: RefusedRecorder
  groupNames: GroupNameResolver
  /** Decision cards sent to owner DMs, keyed by Feishu message id. */
  decisionCards: DecisionCardRegistry
  /** Bounded, isolated inbound media cache for this profile. */
  media: MediaStore
  /** In-memory one-time DM pairing code; never persisted or logged. */
  pairing: PairingStore
  /** Serializes `/pair` verification and persistence per app. */
  pairChain: Promise<void>
  /**
   * Long-lived answer service: card buttons, quoted cards and `/answer` share
   * one `(itemNumber, askEventId)` idempotence gate per app.
   */
  itemAnswers: ItemAnswerService
  /** Persistent dedupe of pushed `(itemNumber, askEventId)` rounds. */
  pushedItems: PushedItemsTracker
  /** Persisted minimal recovery metadata for sent handoffs awaiting a reply. */
  openRuns: OpenRunStore
  /** Bounded delivered `(messageId, ref)` ring for restart idempotency. */
  deliveredRefs: DeliveredRefStore
  /** Pending runs recovered by the most recent connect/reconnect pass. */
  recoveredRuns?: number
  /**
   * Bounded set of card ids this app sent (progress/decision cards). Reference
   * expansion skips them so quoting our own card never grows the reference chain.
   */
  ownMessages: OwnMessageIds
  /**
   * Last-seen `version`/`lastEventId` per `needs-you` item number, used to skip
   * `showItem`/card work before the persistent `pushedItems` gate is reached.
   */
  itemSnapshots: Map<string, string>
  /** Memory-only per-profile metrics, recent tasks and redacted log ring. */
  observability: ProfileObservability
  /** Cached avatar data URI loaded from plugin storage or refreshed this run. */
  avatarDataUri?: string
  /** Sanitized platform display name of the bot, when known. */
  botDisplayName?: string
  /** Bumped on each avatar refresh so a superseded refresh cannot overwrite a newer one. */
  avatarSyncSeq: number
  /** Bumped on each binding-count read so a stale concurrent load cannot overwrite a newer count. */
  activeBindingsSeq: number
  /** Owned `needs-you` rows counted by the most recent completed item scan. */
  pendingItemsCount?: number
  /** Optional desktop-presence probe, bounded hold table and flush guard. */
  presenceProbe: PresenceProbe
  presenceHolds: PresenceHoldTable
  /** True while a held-card flush is in progress to block concurrent duplicates. */
  flushingPresenceHolds: boolean
  /** Sent decision cards eligible for one in-app urgent attempt. */
  urgentCards: Map<string, UrgentDecisionCard>
  /** Message ids already attempted; never retried, bounded. */
  urgentAttempted: Set<string>
  /** Missing urgent scope/endpoint cached for the current connection. */
  urgentUnavailable: boolean
  /** v1.0 B5: bounded metadata of refused @-mentioned groups. */
  discoveredGroups: DiscoveredGroupStore
}

function aggregateState(states: readonly ConnectionState[]): ConnectionState {
  if (states.length === 0) return 'disconnected'
  if (states.every((state) => state === 'connected')) return 'connected'
  if (states.some((state) => state === 'connecting')) return 'connecting'
  if (states.some((state) => state === 'error')) return 'error'
  return 'disconnected'
}

function aggregateTone(states: readonly ConnectionState[]): 'neutral' | 'accent' | 'success' | 'danger' {
  if (states.length > 0 && states.every((state) => state === 'connected')) return 'success'
  if (states.some((state) => state === 'connecting')) return 'accent'
  if (states.some((state) => state === 'error')) return 'danger'
  return 'neutral'
}

class FeishuBridgeRuntime {
  private readonly orca: OrcaWorkerApi
  private readonly storage: JsonStorage
  /**
   * Key-level FIFO for refused history and pushed-item dedupe. It lives on the
   * runtime, not an AppInstance, so a delete and a same-id rebuild share the
   * same chain even after the old instance is gone.
   */
  private readonly profileStorage: KeyedStorage
  private cliInstance: OrcaCli | null = null
  private readonly qrAuth: QrAuthManager
  /** Every secret seen this run, so logs and panel errors can redact all of them. */
  private readonly redactedSecrets = new Set<string>()
  /**
   * Parses explicit local-image Markdown from bot replies under one guard
   * chain (allowed roots, realpath, magic bytes, size). Stateless between
   * turns, so one instance serves every profile.
   */
  private readonly outboundImages = new OutboundImageCollector()
  /** Same guard chain and allowed roots as images, for local file links. */
  private readonly outboundFiles = new OutboundFileCollector()
  /** v1.0 B4: memory-only live round-trip probes (bounded, 10 min TTL). */
  private readonly selfCheck = new SelfCheckManager({
    // Resolve at call time so a test-injected clock set after activation wins.
    now: () => (runtimeOverrides.now ?? Date.now)()
  })

  private apps: AppProfileConfig[] = []
  private readonly instances = new Map<string, AppInstance>()
  /**
   * Diagnostics that belong to no single profile (plugin startup, status
   * command, QR authorization, config read). Kept apart from every profile's
   * ring so a multi-app worker never attributes one app's noise to the first
   * app in the list. Returned only when `logs.list` omits `profileId`.
   */
  private readonly globalLogs = new LogRing()
  /**
   * FIFO tail for every commit that changes the profile list or a profile's
   * stored secret. Per-profile connect/pair queues cannot order cross-profile
   * list writes, and the secret lives outside `apps`, so both need one
   * runtime-level boundary. Entries never hold the queue across network,
   * reconnect, QR polling or media cleanup; see `withProfileMutation`.
   */
  private profileMutationChain: Promise<void> = Promise.resolve()
  /**
   * Bumped after each committed profile-list change. A queued `config.save`
   * whose call began at an older generation is refused instead of applying a
   * stale panel snapshot over a newer write; `backup.import` uses the same
   * check so a queued restore cannot resurrect a profile deleted meanwhile.
   * Secret-only writes leave it alone: they never change a profile's fields.
   */
  private configGeneration = 0
  /**
   * Per-profile revision, bumped only when that profile's stored fields change
   * (or it is deleted). A full-form save captures its target's revision at call
   * entry, so a queued stale snapshot for B is refused while an unrelated
   * delete A no longer rejects a fresh save of B. Entries are never deleted:
   * a deleted id keeps its last (bumped) revision, so a same-id rebuild cannot
   * collide with a snapshot captured before the delete. `configGeneration`
   * remains the whole-list guard for backup import.
   */
  private profileRevisions = new Map<string, number>()
  private profileRevisionCounter = 0
  /**
   * The last committed `config.save` for each profile, keyed by panel id and
   * sequence. A queued request whose base revision is older than the current
   * one is accepted only when it is the immediately following write from the
   * same panel. Any other commit for that profile (delete/QR/pair/import)
   * clears the entry through `bumpProfileRevision`, so an old snapshot cannot
   * become "sequential" across a rebuild.
   */
  private lastProfileWrites = new Map<
    string,
    { clientId: string; seq: number; baseRevision: number }
  >()
  private disposed = false
  private loggedDrop = 0
  private itemPollTimer: ReturnType<typeof setInterval> | null = null
  private itemPolling = false
  private updateCheckerInstance: UpdateChecker | null = null
  private updateCheckerOptionsRef: UpdateCheckerOptions | undefined = undefined
  constructor(orca: OrcaWorkerApi) {
    this.orca = orca
    this.storage = {
      get: (key) => orca.storage.get(key),
      set: (key, value) => orca.storage.set(key, value as JsonValue),
      delete: (key) => orca.storage.delete(key)
    }
    this.profileStorage = new KeyedStorage(this.storage)
    this.qrAuth = new QrAuthManager({
      register: qrRuntimeOverrides.register,
      renderQr: qrRuntimeOverrides.renderQr,
      onUpdate: (event) => this.postQrUpdate(event),
      onStatusChange: ({ sessionId }) =>
        this.postQrUpdate({ sessionId, status: 'polling' }),
      onSuccess: (result) => this.completeQrAuth(result),
      log: (message) =>
        this.logEvent(message.includes('已取消') ? 'info' : 'warn', 'qr', message)
    })

    orca.panels.handle('config.get', async () => this.configView())
    orca.panels.handle('config.save', async (input) => this.saveConfig(input))
    orca.panels.handle('profile.create', async (input) => this.createProfile(input))
    orca.panels.handle('profile.delete', async ({ profileId, onlyIfBlank }) =>
      this.deleteProfile(profileId, onlyIfBlank === true)
    )
    orca.panels.handle('secret.set', async ({ value, profileId }) =>
      this.saveSecret(value, profileId)
    )
    orca.panels.handle('secret.clear', async (input) => this.clearSecret(input?.profileId))
    orca.panels.handle('bots.list', async () => this.listBots())
    orca.panels.handle('chats.list', async (input) => this.listChats(input?.profileId))
    orca.panels.handle('mappings.list', async (input) => this.listMappings(input?.profileId))
    orca.panels.handle('mapping.sessions', async (input) =>
      this.mappingCandidates(input?.profileId, input?.key)
    )
    orca.panels.handle('mapping.rebind', async (input) =>
      this.rebindMapping(input?.profileId, input?.key, input?.targetChatId)
    )
    orca.panels.handle('mapping.reset', async (input) =>
      this.resetMappingBinding(input?.profileId, input?.key)
    )
    orca.panels.handle('mapping.send', async (input) =>
      this.sendToMapping(input?.profileId, input?.key, input?.text, input?.clientRequestId)
    )
    orca.panels.handle('update.check', async (input) =>
      this.checkForUpdate(input?.force === true)
    )
    orca.panels.handle('status.get', async () => this.statusView())
    orca.panels.handle('bridge.connect', async (input) => this.connect(input?.profileId))
    orca.panels.handle('bridge.disconnect', async (input) =>
      this.disconnect(input?.profileId)
    )
    orca.panels.handle('qr.start', async (input) =>
      this.startQr(input?.domain, input?.profileId)
    )
    orca.panels.handle('qr.cancel', async ({ sessionId }) => {
      this.qrAuth.cancel(sessionId)
      return { ok: true }
    })
    orca.panels.handle('refused.list', async (input) => this.refusedList(input?.profileId))
    orca.panels.handle('refused.dismiss', async ({ profileId, kind, id }) =>
      this.dismissRefused(profileId, kind, id)
    )
    orca.panels.handle('refused.clear', async (input) => this.clearRefused(input?.profileId))
    orca.panels.handle('pairing.get', async (input) => this.pairingView(input?.profileId))
    orca.panels.handle('pairing.generate', async (input) =>
      this.generatePairing(input?.profileId)
    )
    orca.panels.handle('pairing.revoke', async (input) => this.revokePairing(input?.profileId))
    orca.panels.handle('backup.export', async () => this.exportBackupRpc())
    orca.panels.handle('backup.import', async (input) => this.importBackupRpc(input))
    orca.panels.handle('app.upgradeUrl', async (input) =>
      this.appUpgradeUrlRpc(input)
    )
    orca.panels.handle('probe.send', async (input) =>
      this.sendSelfCheckProbe(input?.profileId)
    )
    orca.panels.handle('groups.discovered.dismiss', async (input) =>
      this.dismissDiscoveredGroup(input?.profileId, input?.chatId)
    )
    orca.panels.handle('avatar.refresh', async (input) =>
      this.refreshAvatarRpc(input?.profileId)
    )
    orca.panels.handle('logs.list', async (input) => this.listLogs(input))
    orca.panels.handle('logs.clear', async (input) => this.clearLogs(input?.profileId))

    // The two palette commands behind `contributes.commands`. The status bar
    // item runs `feishu.reconnect`, so clicking it acts immediately. Orca
    // discards a command's return string in that path; the visible feedback is
    // the status-bar text and tooltip, which `setState` refreshes.
    orca.commands.register('feishu.reconnect', async () => {
      const result = await this.connect()
      await this.applyStatusBar()
      return result.ok ? 'Feishu：已发起重新连接。' : `Feishu：${result.error ?? '连接失败。'}`
    })
    orca.commands.register('feishu.status', async () => {
      // Refresh the visible tooltip as well as returning text for the command
      // palette / CLI. The log line carries no secret.
      await this.applyStatusBar()
      this.logEvent('info', 'status', `已刷新状态栏：${this.summaryLabel()}`)
      return this.commandStatus()
    })
  }

  /** Resolved lazily: a missing CLI should not stop the worker or the panel from opening. */
  private get cli(): OrcaCli {
    if (!this.cliInstance) {
      this.cliInstance = runtimeOverrides.cli ? runtimeOverrides.cli() : createOrcaCli()
    }
    return this.cliInstance
  }

  private getUpdateChecker(): UpdateChecker {
    if (
      !this.updateCheckerInstance ||
      this.updateCheckerOptionsRef !== runtimeOverrides.updateChecker
    ) {
      this.updateCheckerOptionsRef = runtimeOverrides.updateChecker
      this.updateCheckerInstance = new UpdateChecker(runtimeOverrides.updateChecker)
    }
    return this.updateCheckerInstance
  }

  private checkForUpdate(force: boolean): Promise<UpdateCheckResult> {
    return this.getUpdateChecker().check({ force })
  }

  /** Test seam: runs the 20-second item scan once. */
  async pollItemsNow(): Promise<void> {
    await this.pollItems()
  }

  /** Test seam: runs each connected Bridge's async-watch poll once. */
  async pollAsyncNow(): Promise<void> {
    for (const instance of this.instances.values()) {
      if (instance.bridge) await instance.bridge.asyncWatcher.pollOnce()
    }
  }

  /** Test seam: dispatches one card action through the production handler. */
  async dispatchCardAction(
    profileId: string,
    event: CardActionEvent
  ): Promise<CardActionResponse | void> {
    const instance = this.instances.get(profileId)
    if (!instance) return
    return this.onCardAction(instance, event)
  }

  async init(): Promise<void> {
    await this.loadState()
    this.startItemPolling()
    const eligible = this.apps.filter((app) => {
      const instance = this.instances.get(app.id)
      return app.enabled && app.appId.trim() !== '' && instance?.hasSecret === true
    })
    if (eligible.length > 0) {
      // v0.3.2 behavior: do not block activation while the slowest app
      // connects (up to 15 s). Each connect updates the panel and status bar
      // through setInstanceState as it settles, and failures are already
      // reflected in the connection state with no unhandled rejection.
      for (const app of eligible) {
        const instance = this.instances.get(app.id)
        if (instance) void this.connectInstance(instance).catch(() => {})
      }
    } else {
      for (const instance of this.instances.values()) {
        instance.state = 'disconnected'
      }
      this.postStatus()
      await this.applyStatusBar()
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.stopItemPolling()
    this.qrAuth.cancelAll()
    this.updateCheckerInstance?.clearCache()
    for (const instance of this.instances.values()) {
      try {
        await this.flushPresenceHolds(instance)
      } catch (error) {
        this.logEvent('warn', 'items', `停用前补发暂缓决策卡失败：${describeError(error)}`, instance.profile.id)
      }
      instance.bridge?.stop()
      instance.bridge = null
      instance.urgentCards.clear()
      instance.urgentAttempted.clear()
      instance.itemAnswers.dispose()
      instance.ownMessages.clear()
      instance.chatAvatars.clear()
      instance.panelSendDedup.clear()
      instance.panelSendContentDedup.clear()
      await this.closeChannel(instance)
      await instance.media.cleanup()
      instance.pairing.clear()
      instance.state = 'disconnected'
    }
    // Every profile cleaned its own subdirectory above; this removes only the
    // per-process root this module created, and only when it is empty.
    await cleanupDefaultMediaRoot()
  }

  private async loadState(): Promise<void> {
    try {
      const raw = await this.storage.get(STORAGE_KEYS.config)
      const { apps, migrated } = normalizeAppProfiles(raw)
      this.apps = apps
      // The v0.3.x single app becomes `default`, keeping its old secret and
      // mapping keys. Persist the new shape once; every value is preserved.
      // A failed write-back is separate from a failed read: the config was
      // read fine, so keep it in memory instead of falling back to defaults,
      // which a later save would then write over the old on-disk config.
      if (migrated) {
        try {
          await this.persistApps()
        } catch (error) {
          this.logEvent('error', 'config', `迁移配置写回失败：${describeError(error)}`)
        }
      }
    } catch (error) {
      this.apps = normalizeAppProfiles(null).apps
      this.logEvent('error', 'config', `读取配置失败：${describeError(error)}`)
    }
    for (const app of this.apps) {
      await this.materializeInstance(app)
    }
  }

  /**
   * Creates (or refreshes) one profile's runtime state. A new profile reads its
   * own scoped secret-key existence and refused history; `default` also reads
   * the legacy single `lastRefused` value so the upgrade is lossless.
   */
  private async materializeInstance(profile: AppProfileConfig): Promise<AppInstance> {
    const existing = this.instances.get(profile.id)
    if (existing && !existing.retired) {
      existing.profile = profile
      return existing
    }
    // A retired object is never handed back to a profile, even if a caller
    // somehow left it in the map. The replacement gets a fresh instance.
    if (existing) this.instances.delete(profile.id)

    let hasSecret = false
    try {
      const secret = await this.orca.secrets.get(secretKeyForProfile(profile.id))
      if (typeof secret === 'string' && secret.length > 0) {
        hasSecret = true
        this.redactedSecrets.add(secret)
      }
    } catch (error) {
      hasSecret = false
      this.logEvent('warn', 'secrets', `读取密钥状态失败：${describeError(error)}`, profile.id)
    }

    let rawHistory: unknown = null
    const historyKey = refusedHistoryKeyForProfile(profile.id)
    try {
      // A queued delete for this same key runs before this read, so a same-id
      // rebuild can never initialize itself from a value the delete is about
      // to remove.
      rawHistory = await this.profileStorage.get(historyKey)
      if (rawHistory == null && profile.id === DEFAULT_PROFILE_ID) {
        rawHistory = await this.profileStorage.get(STORAGE_KEYS.lastRefused)
      }
    } catch {
      rawHistory = null
    }

    let rawDiscovered: unknown = null
    const discoveredKey = discoveredGroupsKeyForProfile(profile.id)
    try {
      rawDiscovered = await this.profileStorage.get(discoveredKey)
    } catch {
      rawDiscovered = null
    }

    // Cached bot avatar (per-profile key; validated defensively on read). A
    // damaged or oversized record is treated as no cache, never thrown.
    let cachedAvatar: CachedAvatar | null = null
    try {
      const rawAvatar = await this.profileStorage.get(avatarKeyForProfile(profile.id))
      cachedAvatar = normalizeCachedAvatar(rawAvatar)
    } catch {
      cachedAvatar = null
    }

    const decisionCards = new DecisionCardRegistry(this.profileStorage, profile.id)
    // Restore bounded card metadata before the instance can serve callbacks or
    // quoted-card replies; unreadable storage degrades to an empty registry.
    await decisionCards.load()
    // The downloader resolves the live channel at call time, so a reconnect
    // never leaves this profile bound to a closed connection.
    const openRuns = new OpenRunStore(
      this.profileStorage,
      profile.id,
      runtimeOverrides.now ? { now: runtimeOverrides.now } : undefined
    )
    const deliveredRefs = new DeliveredRefStore(this.profileStorage, profile.id)
    let instance: AppInstance
    const media = new MediaStore({
      profileId: profile.id,
      download: {
        downloadResourceToFile: async (messageId, fileKey, type, destPath) => {
          // The media loop may call this callback again after an earlier await
          // resolved; a retired/deleted instance or a replaced channel must
          // never start a new download.
          if (!this.isCurrentInstance(instance)) throw new Error('应用已失效。')
          const channel = instance.channel
          if (!channel || !this.isCurrentChannel(instance, channel)) {
            throw new Error('应用未连接。')
          }
          const result = await channel.downloadResourceToFile(messageId, fileKey, type, destPath)
          // A reconnect/delete that commits while the download is in flight
          // makes this result belong to a channel the instance no longer uses;
          // degrade it as a failure instead of passing the bytes on.
          if (!this.isCurrentChannel(instance, channel)) {
            throw new Error('应用已断开或已删除。')
          }
          return result
        }
      },
      // Every prepare captures the connection generation that started it.
      // The callback can therefore distinguish a late log from an old
      // connection after a reconnect on the same instance, not just "the
      // instance still exists".
      connection: () => instance.connectionEpoch,
      log: (message, level = 'info', connection) => {
        // MediaStore already suppresses prepare-scoped logs once its activity
        // token is invalidated. This is the second gate: the instance must
        // still exist, a prepare-scoped log must belong to the current
        // connection generation, and the instance must still own a channel.
        if (
          !mediaLogAllowed(
            this.isCurrentInstance(instance),
            instance.channel !== null,
            connection,
            instance.connectionEpoch
          )
        ) {
          return
        }
        this.logEvent(level, 'media', message, profile.id)
      }
    })
    instance = {
      profile,
      hasSecret,
      state: 'disconnected',
      lastError: null,
      channel: null,
      connectionEpoch: 0,
      bridge: null,
      connectedAppId: '',
      connectChain: Promise.resolve({ ok: true }),
      retired: false,
      cleanupFailure: null,
      dedup: new Deduper(),
      chatNames: new Map<string, string | undefined>(),
      chatAvatars: new ChatAvatarCache(),
      panelSendDedup: new Map<string, PanelSendDedupEntry>(),
      panelSendContentDedup: new Map<string, PanelSendContentDedupEntry>(),
      mappings: new MappingStore(this.profileStorage, mappingKeyForProfile(profile.id)),
      sessionGate: new SessionSwitchGate(),
      refusedRecorder: new RefusedRecorder({
        initial: normalizeRefusedHistory(rawHistory),
        write: async (entries) => {
          // The recorder may have started this write before a delete commit.
          // Re-check the owning instance immediately before touching storage;
          // a retired instance must not write history a same-id rebuild could
          // later inherit.
          if (instance.retired || !this.isCurrentInstance(instance)) return
          await this.profileStorage.set(historyKey, entries as unknown as JsonValue)
        },
        notify: () => {
          this.postStatus()
          void this.applyStatusBar()
        }
      }),
      discoveredGroups: new DiscoveredGroupStore({
        initial: rawDiscovered,
        // Resolve at call time so a test-injected clock set after activation wins.
        now: () => (runtimeOverrides.now ?? Date.now)(),
        write: async (entries) => {
          if (instance.retired || !this.isCurrentInstance(instance)) return
          await this.profileStorage.set(discoveredKey, entries as unknown as JsonValue)
        },
        notify: () => {
          this.postStatus()
          void this.applyStatusBar()
        }
      }),
      groupNames: new GroupNameResolver({
        fetchName: (chatId) => this.fetchChatName(instance, chatId)
      }),
      decisionCards,
      media,
      pairing: new PairingStore(),
      pairChain: Promise.resolve(),
      // Built once per app; `allowedBots`/`updateCard` read the live profile
      // and channel, so reconnects and config saves need no new instance.
      itemAnswers: new ItemAnswerService({
        showItem: (itemNumber) => this.cli.showItem(itemNumber),
        sendHandoff: (options) => this.cli.sendHandoff(options),
        updateCard: async (messageId, card) => {
          const channel = instance.channel
          if (!channel) throw new Error('应用未连接。')
          await channel.updateCard(messageId, card)
        },
        registry: decisionCards,
        profileId: profile.id,
        allowedBots: () => configuredBots(instance.profile),
        now: () => this.nowMs(),
        log: (message, level = 'info') =>
          this.logEvent(level, 'items', message, instance.profile.id)
      }),
      pushedItems: new PushedItemsTracker(this.profileStorage, profile.id),
      openRuns,
      deliveredRefs,
      ownMessages: new OwnMessageIds(),
      itemSnapshots: new Map<string, string>(),
      observability: new ProfileObservability(),
      presenceProbe: new PresenceProbe({
        // Resolve test seams at call time: an instance is materialized at
        // activation, before worker tests can install their overrides.
        now: () => (runtimeOverrides.now ? runtimeOverrides.now() : Date.now()),
        platform: () =>
          runtimeOverrides.presencePlatform
            ? runtimeOverrides.presencePlatform()
            : process.platform,
        runner: (file, args, options) =>
          (runtimeOverrides.presenceRunner ?? defaultPresenceRunner)(file, args, options)
      }),
      presenceHolds: new PresenceHoldTable(),
      flushingPresenceHolds: false,
      urgentCards: new Map<string, UrgentDecisionCard>(),
      urgentAttempted: new Set<string>(),
      urgentUnavailable: false,
      ...(cachedAvatar ? { avatarDataUri: cachedAvatar.dataUri } : {}),
      ...(cachedAvatar?.botDisplayName ? { botDisplayName: cachedAvatar.botDisplayName } : {}),
      avatarSyncSeq: 0,
      activeBindingsSeq: 0
    }
    this.instances.set(profile.id, instance)
    // Seed the cached active-binding count without blocking materialization on
    // a failed storage read (the metric stays at its last known value).
    void this.syncActiveBindings(instance)
    return instance
  }

  private async persistApps(apps: AppProfileConfig[] = this.apps): Promise<void> {
    await this.storage.set(STORAGE_KEYS.config, { apps } as unknown as JsonValue)
  }

  /**
   * The one serialization boundary for profile lifecycle writes. Every entry
   * runs `run` after the previous entry settles; the stored tail swallows both
   * outcomes so one failed entry can never poison the next. Callers keep
   * disconnects, reconnects, media cleanup, QR polling and status-bar refreshes
   * outside `run`, so the queue is never held across a Feishu network call.
   */
  private withProfileMutation<T>(run: () => Promise<T>): Promise<T> {
    const next = this.profileMutationChain.then(run, run)
    this.profileMutationChain = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  private configView(): ConfigView {
    const apps: AppProfileView[] = this.apps.map((app) => ({
      ...app,
      hasSecret: this.instances.get(app.id)?.hasSecret ?? false,
      revision: this.profileRevision(app.id)
    }))
    return {
      apps,
      activeProfileId: apps[0]?.id ?? DEFAULT_PROFILE_ID
    }
  }

  private statusView(): StatusView {
    const profiles: ProfileStatusView[] = this.apps.map((app) => {
      const instance = this.instances.get(app.id)
      const refusedHistory = instance?.refusedRecorder.entries ?? []
      const refusedCount = refusedHistory.reduce(
        (sum, entry) => sum + (Number.isFinite(entry.count) && entry.count > 0 ? entry.count : 0),
        0
      )
      const observability = instance?.observability
      const snapshot = observability
        ? observability.metrics.snapshot({
            asyncWatches: instance?.bridge?.asyncWatcher.size ?? 0,
            refusedCount
          })
        : {
            metrics: { messagesToday: 0, activeCount: 0, activeBindings: 0, refusedCount },
            recentTasks: []
          }
      return {
        id: app.id,
        name: profileDisplayName(app),
        enabled: app.enabled,
        state: instance?.state ?? 'disconnected',
        error: instance?.lastError ?? null,
        appId: app.appId,
        hasSecret: instance?.hasSecret ?? false,
        botName: app.botName,
        refusedHistory,
        ...(instance?.avatarDataUri ? { avatarDataUri: instance.avatarDataUri } : {}),
        ...(instance?.botDisplayName ? { botDisplayName: instance.botDisplayName } : {}),
        metrics: snapshot.metrics,
        recentTasks: snapshot.recentTasks,
        ...(instance?.pendingItemsCount !== undefined
          ? { pendingItemsCount: instance.pendingItemsCount }
          : {}),
        ...(instance?.recoveredRuns !== undefined && instance.recoveredRuns > 0
          ? { recoveredRuns: instance.recoveredRuns }
          : {}),
        ...(this.selfCheck.current(app.id) ? { selfCheck: this.selfCheck.current(app.id) } : {}),
        ...(instance && instance.discoveredGroups.entries.length > 0
          ? { discoveredGroups: instance.discoveredGroups.entries }
          : {})
      }
    })
    const primary = profiles[0]
    const newest = primary?.refusedHistory[0]
    const recoveredRuns = profiles.reduce(
      (sum, profile) => sum + (profile.recoveredRuns ?? 0),
      0
    )
    return {
      state: aggregateState(profiles.map((profile) => profile.state)),
      error: profiles.find((profile) => profile.error)?.error ?? null,
      lastRefused: newest ? { kind: newest.kind, id: newest.id, at: newest.lastAt } : null,
      appId: primary?.appId ?? '',
      hasSecret: primary?.hasSecret ?? false,
      botName: primary?.botName ?? '',
      profiles,
      connectedCount: profiles.filter((profile) => profile.state === 'connected').length,
      totalCount: profiles.length,
      ...(recoveredRuns > 0 ? { recoveredRuns } : {}),
      ...(systemCaStatus ? { systemCa: { ...systemCaStatus } } : {})
    }
  }

  /** Cached active-binding count from the profile's MappingStore; never throws. */
  private async syncActiveBindings(instance: AppInstance): Promise<void> {
    const seq = (instance.activeBindingsSeq += 1)
    try {
      if (!this.isCurrentInstance(instance)) return
      const all = await instance.mappings.load()
      // A newer sync started while this load was in flight: its snapshot is
      // the authority, so a stale read must never overwrite the count.
      if (!this.isCurrentInstance(instance) || instance.activeBindingsSeq !== seq) return
      const nextCount = Object.keys(all).length
      const previous = instance.observability.metrics.activeBindingsCount
      instance.observability.metrics.setActiveBindings(nextCount)
      if (previous !== nextCount && this.isCurrentInstance(instance)) this.postStatus()
    } catch {
      // A failed read leaves the last cached count in place.
    }
  }

  private observabilityInstanceFor(profileId?: string): AppInstance | undefined {
    if (profileId) {
      const instance = this.instances.get(profileId)
      return instance && !instance.retired ? instance : undefined
    }
    const first = this.apps[0]
    if (!first) return undefined
    const instance = this.instances.get(first.id)
    return instance && !instance.retired ? instance : undefined
  }

  private listLogs(input?: { profileId?: string; level?: LogLevel }): LogsListResult {
    const level = input?.level
    const safeLevel: LogLevel | undefined =
      level === 'info' || level === 'warn' || level === 'error' ? level : undefined
    const profileId = input?.profileId
    // Without a profile id only the global ring is returned: profile rings are
    // strictly per-app, so one app's diagnostics never leak into another's.
    if (!profileId) return { ok: true, entries: this.globalLogs.list(safeLevel) }
    if (!this.apps.some((app) => app.id === profileId)) {
      return { ok: false, error: '目标应用不存在。', entries: [] }
    }
    const instance = this.observabilityInstanceFor(profileId)
    if (!instance) return { ok: false, error: '目标应用不存在。', entries: [] }
    return { ok: true, entries: instance.observability.logs.list(safeLevel) }
  }

  private clearLogs(profileId?: string): ActionResult {
    if (!profileId) {
      this.globalLogs.clear()
      return { ok: true }
    }
    if (!this.apps.some((app) => app.id === profileId)) {
      return { ok: false, error: '目标应用不存在。' }
    }
    const instance = this.observabilityInstanceFor(profileId)
    if (!instance) return { ok: false, error: '目标应用不存在。' }
    instance.observability.logs.clear()
    return { ok: true }
  }

  /**
   * Clears the cached bot avatar and display name after a profile is rebound
   * to another Feishu app (manual appId/domain save, QR re-authorization or
   * backup import). Incrementing the sync sequence invalidates any refresh
   * still in flight for the old app before the persisted copy is removed.
   */
  private async resetAvatarForProfileChange(instance: AppInstance): Promise<void> {
    instance.avatarSyncSeq += 1
    delete instance.avatarDataUri
    delete instance.botDisplayName
    instance.chatAvatars.clear()
    if (!this.isCurrentInstance(instance)) return
    try {
      await this.profileStorage.delete(avatarKeyForProfile(instance.profile.id))
    } catch (error) {
      this.logEvent(
        'warn',
        'avatar',
        `清除旧头像缓存失败：${describeError(error)}`,
        instance.profile.id
      )
    }
  }

  /** Publishes a changed `Needs you` count; a no-op when the value is unchanged. */
  private setPendingItemsCount(instance: AppInstance, count: number | undefined): void {
    if (!this.isCurrentInstance(instance)) return
    if (instance.pendingItemsCount === count) return
    instance.pendingItemsCount = count
    this.postStatus()
  }

  /** True only while the exact channel/epoch/refresh generation still owns the profile. */
  private avatarRefreshAllowed(
    instance: AppInstance,
    channel: LarkChannel,
    connectionEpoch: number,
    seq: number
  ): boolean {
    return (
      this.isCurrentInstance(instance) &&
      instance.channel === channel &&
      instance.connectionEpoch === connectionEpoch &&
      instance.avatarSyncSeq === seq
    )
  }

  /**
   * Reads bot info, downloads under the guarded chain and persists the bounded
   * data URI. Every await is followed by the identity gate before any memory
   * or storage write. Never throws and never returns or logs the raw URL.
   */
  private async syncAvatar(
    instance: AppInstance,
    channel: LarkChannel,
    connectionEpoch: number,
    seq: number
  ): Promise<
    | { ok: true; avatarDataUri: string; mime: CachedAvatar['mime']; botDisplayName?: string }
    | { ok: false; reason: 'stale' | 'invalid_url' | 'failed' }
  > {
    const deps = runtimeOverrides.avatar ?? {}
    try {
      const readInfo = await (deps.requestBotInfo ?? requestBotInfo)(
        channel as unknown as Parameters<typeof requestBotInfo>[0]
      )
      if (!this.avatarRefreshAllowed(instance, channel, connectionEpoch, seq)) {
        return { ok: false, reason: 'stale' }
      }
      if (!readInfo.ok || !readInfo.avatarUrl) return { ok: false, reason: 'failed' }
      if (!validateAvatarUrl(readInfo.avatarUrl)) return { ok: false, reason: 'invalid_url' }
      const downloaded = await (deps.download ?? downloadAvatarImage)(readInfo.avatarUrl, deps)
      if (!this.avatarRefreshAllowed(instance, channel, connectionEpoch, seq)) {
        return { ok: false, reason: 'stale' }
      }
      if (!downloaded.ok) return { ok: false, reason: 'failed' }
      const record: CachedAvatar = {
        dataUri: downloaded.avatarDataUri,
        mime: downloaded.mime,
        fetchedAt: Date.now(),
        ...(readInfo.botDisplayName ? { botDisplayName: readInfo.botDisplayName } : {})
      }
      await this.profileStorage.set(
        avatarKeyForProfile(instance.profile.id),
        record as unknown as JsonValue
      )
      if (!this.avatarRefreshAllowed(instance, channel, connectionEpoch, seq)) {
        return { ok: false, reason: 'stale' }
      }
      instance.avatarDataUri = record.dataUri
      if (record.botDisplayName) instance.botDisplayName = record.botDisplayName
      this.postStatus()
      return {
        ok: true,
        avatarDataUri: record.dataUri,
        mime: record.mime,
        ...(record.botDisplayName ? { botDisplayName: record.botDisplayName } : {})
      }
    } catch {
      if (!this.avatarRefreshAllowed(instance, channel, connectionEpoch, seq)) {
        return { ok: false, reason: 'stale' }
      }
      return { ok: false, reason: 'failed' }
    }
  }

  /** Fire-and-forget avatar refresh after connect/reconnect; never blocks a turn. */
  private triggerAvatarRefresh(instance: AppInstance): void {
    const channel = instance.channel
    if (!channel || !this.isCurrentInstance(instance)) return
    // Channels without a raw client (unit fakes) and no injected avatar seam
    // have nothing to read; stay silent rather than logging a failure per connect.
    if (
      typeof channel.rawClient?.request !== 'function' &&
      !runtimeOverrides.avatar?.requestBotInfo
    ) {
      return
    }
    const connectionEpoch = instance.connectionEpoch
    instance.avatarSyncSeq += 1
    const seq = instance.avatarSyncSeq
    void this.syncAvatar(instance, channel, connectionEpoch, seq)
      .then((outcome) => {
        if (!outcome.ok && outcome.reason !== 'stale') {
          this.logEvent('warn', 'avatar', '头像同步失败。', instance.profile.id)
        }
      })
      .catch(() => {
        // syncAvatar already swallows failures; this is belt and braces.
      })
  }

  /** Panel-triggered avatar refresh; returns the bounded data URI on success. */
  private async refreshAvatarRpc(profileId?: string): Promise<AvatarRefreshResult> {
    const instance = this.instanceFor(profileId)
    if (!instance || !this.isCurrentInstance(instance)) {
      return { ok: false, error: '目标应用不存在。' }
    }
    const channel = instance.channel
    if (!channel || !this.isCurrentChannel(instance, channel)) {
      return { ok: false, error: '应用未连接。' }
    }
    const connectionEpoch = instance.connectionEpoch
    instance.avatarSyncSeq += 1
    const seq = instance.avatarSyncSeq
    const outcome = await this.syncAvatar(instance, channel, connectionEpoch, seq)
    if (!outcome.ok) {
      if (outcome.reason === 'stale') return { ok: false, error: '应用已断开或已删除。' }
      this.logEvent('warn', 'avatar', '头像同步失败。', instance.profile.id)
      return {
        ok: false,
        error: outcome.reason === 'invalid_url' ? '头像地址不受信任。' : '头像获取失败。'
      }
    }
    return {
      ok: true,
      avatarDataUri: outcome.avatarDataUri,
      ...(outcome.botDisplayName ? { botDisplayName: outcome.botDisplayName } : {})
    }
  }

  /** The status-bar command's answer: state and configuration, never a secret. */
  private commandStatus(): string {
    if (this.apps.length <= 1) {
      const instance = this.apps[0] ? this.instances.get(this.apps[0].id) : undefined
      const app = this.apps[0]
      const bot = app?.botName.trim() || '未选择'
      const appId = app?.appId.trim() || '未配置'
      const error = instance?.lastError ? `；最近错误：${instance.lastError}` : ''
      return `Feishu Bridge：${CONNECTION_LABEL[instance?.state ?? 'disconnected']}；Bot：${bot}；App ID：${appId}；密钥：${
        instance?.hasSecret ? '已保存' : '未保存'
      }${error}`
    }
    const connected = this.statusView().connectedCount
    const names = this.apps
      .map((app) => {
        const state = this.instances.get(app.id)?.state ?? 'disconnected'
        return `${sanitizeCliText(profileDisplayName(app))} ${CONNECTION_LABEL[state]}`
      })
      .join('、')
    return `Feishu Bridge：${connected}/${this.apps.length} 已连接；${names}`
  }

  private summaryLabel(): string {
    const status = this.statusView()
    return `${status.connectedCount}/${status.totalCount} 已连接`
  }

  private findProfile(profileId: string | undefined): AppProfileConfig | undefined {
    if (!profileId) return this.apps[0]
    return this.apps.find((app) => app.id === profileId)
  }

  private instanceFor(profileId: string | undefined): AppInstance | undefined {
    const profile = this.findProfile(profileId)
    return profile ? this.instances.get(profile.id) : undefined
  }

  /**
   * The only identity checks that may protect async connect/message work: the
   * profile must still be in `apps`, the map must still point at this exact
   * object, and the delete commit must not have retired it. Checking only
   * `instance.bridge` would let a just-deleted object keep processing.
   */
  private isCurrentInstance(instance: AppInstance): boolean {
    return (
      !instance.retired &&
      this.instances.get(instance.profile.id) === instance &&
      this.apps.some((app) => app.id === instance.profile.id)
    )
  }

  /**
   * A poll may hold a channel across several CLI awaits. The instance can be
   * reconnected (a new channel) or deleted meanwhile; external sends must use
   * the exact channel that belongs to the still-current instance.
   */
  private isCurrentChannel(instance: AppInstance, channel: LarkChannel): boolean {
    return this.isCurrentInstance(instance) && instance.channel === channel
  }

  private profileRevision(profileId: string): number {
    const existing = this.profileRevisions.get(profileId)
    if (existing !== undefined) return existing
    // Assign a real first revision instead of returning a reused 0. A
    // tombstone for a deleted/rebuild id therefore never matches a request
    // that captured this id before it was first seen.
    this.profileRevisionCounter += 1
    this.profileRevisions.set(profileId, this.profileRevisionCounter)
    return this.profileRevisionCounter
  }

  private bumpProfileRevision(profileId: string): void {
    this.profileRevisionCounter += 1
    this.profileRevisions.set(profileId, this.profileRevisionCounter)
    // Only a directly related `config.save` may chain onto this profile again.
    this.lastProfileWrites.delete(profileId)
  }

  /** Starts the 20 s item scan; the timer never keeps the worker alive. */
  private startItemPolling(): void {
    if (this.itemPollTimer) return
    this.itemPollTimer = setInterval(() => {
      void this.pollItems()
    }, ITEM_POLL_INTERVAL_MS)
    ;(this.itemPollTimer as { unref?: () => void }).unref?.()
  }

  private stopItemPolling(): void {
    if (!this.itemPollTimer) return
    clearInterval(this.itemPollTimer)
    this.itemPollTimer = null
  }

  /** Polls every connected app, one at a time: no burst of CLI calls. */
  private async pollItems(): Promise<void> {
    if (this.disposed || this.itemPolling) return
    this.itemPolling = true
    try {
      for (const instance of this.instances.values()) {
        if (this.disposed) return
        await this.pollInstanceItems(instance)
      }
    } finally {
      this.itemPolling = false
    }
  }

  /**
   * Pushes new `Needs you` items to *explicitly allowlisted* owner DMs only.
   * A wildcard or a non-`ou_` entry never receives card text, so a misconfigured
   * DM allowlist cannot send item content to a stranger.
   */
  private nowMs(): number {
    try {
      return runtimeOverrides.now ? runtimeOverrides.now() : Date.now()
    } catch {
      return Date.now()
    }
  }

  private async pollInstanceItems(instance: AppInstance): Promise<void> {
    const config = instance.profile
    if (!config.itemCardsEnabled) {
      instance.presenceHolds.clear()
      this.setPendingItemsCount(instance, undefined)
      return
    }
    if (instance.state !== 'connected' || !instance.channel) {
      instance.presenceHolds.clear()
      this.setPendingItemsCount(instance, undefined)
      return
    }
    const targets = explicitDmTargets(config.dmAllowlist)
    if (targets.length === 0) {
      instance.presenceHolds.clear()
      this.setPendingItemsCount(instance, undefined)
      return
    }
    const bots = configuredBots(config)
    if (bots.length === 0) {
      instance.presenceHolds.clear()
      this.setPendingItemsCount(instance, undefined)
      return
    }
    const channel = instance.channel
    if (!this.isCurrentChannel(instance, channel)) return
    try {
      await instance.pushedItems.load()
    } catch {
      return
    }
    if (!this.isCurrentChannel(instance, channel)) return
    const holdEnabled = config.needsYouHoldWhenActive === true
    if (!holdEnabled) instance.presenceHolds.clear()
    // Owned `needs-you` rows seen in this scan; published only once every
    // configured bot has been listed so a partial scan never undercounts.
    let pendingCount = 0
    let scanIncomplete = false
    const seenHoldKeys = new Set<string>()
    const immediateUrgent: UrgentDecisionCard[] = []
    for (const bot of bots) {
      if (this.disposed || !this.isCurrentChannel(instance, channel)) return
      let items: OrcaItem[]
      try {
        items = await this.cli.listItems(bot, { status: 'needs-you', limit: 20 })
      } catch (error) {
        // One failed bot makes the whole scan partial: keep the last stable
        // count instead of publishing an undercount.
        scanIncomplete = true
        this.logEvent('warn', 'items', `读取 ${bot} 的待确认事项失败：${describeError(error)}`, instance.profile.id)
        continue
      }
      if (!this.isCurrentChannel(instance, channel)) return
      for (const listed of items) {
        if (!this.isCurrentChannel(instance, channel)) return
        if (!isNeedsYou(listed)) {
          this.releasePresenceHoldsForItem(instance, listed.number)
          continue
        }
        // Secondary owner gate, mirroring `/items`: a row echoed under another
        // bot's name is never treated as this app's item.
        if (!owningConfiguredBot(listed, bots)) continue
        pendingCount += 1
        const snapshot = itemSnapshotKey(listed)
        // Cheap pre-dedupe: the row is byte-identical to the previous scan, so
        // skip `showItem` and the whole card pipeline. The persistent
        // `pushedItems` gate below still guards a first-ever scan. Held items
        // intentionally do not remember a fingerprint so their next scan can
        // re-evaluate presence and expiration.
        if (snapshot !== null && instance.itemSnapshots.get(String(listed.number)) === snapshot) {
          continue
        }
        let detail
        try {
          detail = await this.cli.showItem(listed.number)
        } catch (error) {
          this.logEvent('warn', 'items', `读取事项 #${listed.number} 失败：${describeError(error)}`, instance.profile.id)
          continue
        }
        // The delete may have committed while showItem was in flight. Nothing
        // on the revoked instance may be sent, remembered or recorded.
        if (!this.isCurrentChannel(instance, channel)) return
        if (!detail?.ask || !isNeedsYou(detail.item)) {
          if (holdEnabled) this.releasePresenceHoldsForItem(instance, listed.number)
          if (detail) this.rememberItemSnapshot(instance, listed.number, snapshot)
          continue
        }
        const ask = detail.ask
        const key = itemPushKey(detail.item.number, ask.askEventId)
        if (instance.pushedItems.has(key)) {
          instance.presenceHolds.release(key)
          this.rememberItemSnapshot(instance, detail.item.number, snapshot)
          continue
        }
        if (!this.isCurrentChannel(instance, channel)) return
        if (holdEnabled) {
          // A changed askEventId silently cancels the old hold for this item.
          this.releasePresenceHoldsForItem(instance, detail.item.number, key)
          const holdDecision = await this.presenceHoldDecision(
            instance,
            channel,
            detail.item.number,
            ask.askEventId,
            key,
            this.nowMs()
          )
          if (holdDecision === null) return
          if (holdDecision === 'hold') {
            seenHoldKeys.add(key)
            continue
          }
          // A concurrent flush or another scan may have claimed this round
          // between the presence await and the send below.
          if (holdDecision === 'send') {
            if (instance.flushingPresenceHolds) continue
            if (instance.pushedItems.has(key)) continue
            if (instance.itemAnswers.hasAnswerAttempt(detail.item.number, ask.askEventId)) continue
          }
        }
        const sentAt = this.nowMs()
        const botName = detail.item.owner?.name || bot
        const render = prepareDecisionCard({
          profileId: config.id,
          itemNumber: detail.item.number,
          botName,
          title: detail.item.title,
          context: ask.context,
          prompt: ask.prompt,
          options: ask.options,
          recommended: ask.recommended,
          questionCount: ask.questionCount,
          multiSelect: ask.multiSelect,
          askEventId: ask.askEventId
        })
        const card = render()
        const record: Omit<TrackedDecisionCard, 'createdAt'> = {
          render,
          itemNumber: detail.item.number,
          botId: detail.item.owner?.botId,
          botName,
          chatId: detail.item.chat?.id || '',
          askEventId: ask.askEventId,
          options: ask.options,
          profileId: config.id,
          title: detail.item.title
        }
        const stillCurrent = (): boolean => this.isCurrentChannel(instance, channel)
        const delivered = await sendDecisionCard(
          targets,
          (target) => channel.send(target, { card }),
          (messageId, target) => {
            if (!stillCurrent()) return
            instance.ownMessages.add(messageId)
            const urgent: UrgentDecisionCard = {
              messageId,
              openId: target,
              itemNumber: detail.item.number,
              askEventId: ask.askEventId,
              sentAt
            }
            this.recordUrgentCard(instance, urgent)
            if (instance.profile.needsYouUrgentMode === 'always') immediateUrgent.push(urgent)
            return instance.decisionCards
              .remember(messageId, { ...record, createdAt: this.nowMs() })
              .catch((error) => {
                this.logEvent(
                  'warn',
                  'items',
                  `保存决策卡记录失败：${describeError(error)}`,
                  instance.profile.id
                )
              })
          },
          (message, level = 'error') =>
            this.logEvent(level, 'items', `发送决策卡失败：${describeError(message)}`, instance.profile.id),
          () => !stillCurrent()
        )
        // A delete during one target's send cancels every later target. Even
        // if an earlier call already resolved, the deleted instance must not
        // write a pushed-history row that a same-id rebuild would inherit.
        if (!stillCurrent()) return
        // Remember only after a card actually went out: a transient send
        // failure should retry on the next tick, not silently lose the item.
        if (delivered) {
          instance.presenceHolds.release(key)
          // Only a real delivery updates the in-memory fingerprint: a failed
          // send must retry on the next tick instead of being skipped forever.
          this.rememberItemSnapshot(instance, detail.item.number, snapshot)
          try {
            await instance.pushedItems.remember([key])
          } catch (error) {
            this.logEvent('warn', 'items', `保存事项推送记录失败：${describeError(error)}`, instance.profile.id)
          }
          if (!stillCurrent()) return
        }
      }
    }
    if (!scanIncomplete) this.setPendingItemsCount(instance, pendingCount)
    if (holdEnabled) await this.pruneUnseenPresenceHolds(instance, channel, seenHoldKeys)
    await this.processUrgentCards(instance, immediateUrgent)
  }

  /** One `Needs you` card's presence hold decision; `null` means the instance changed. */
  private async presenceHoldDecision(
    instance: AppInstance,
    channel: LarkChannel,
    _itemNumber: number,
    _askEventId: string,
    key: string,
    now: number
  ): Promise<'hold' | 'send' | null> {
    if (instance.profile.needsYouHoldWhenActive !== true) return 'send'
    const entry = instance.presenceHolds.get(key)
    const heldSince = entry?.heldSince ?? now
    const sample = await instance.presenceProbe.sample()
    if (!this.isCurrentChannel(instance, channel)) return null
    if (instance.profile.needsYouHoldWhenActive !== true) {
      instance.presenceHolds.release(key)
      return 'send'
    }
    const idleThresholdMs = normalizeNeedsYouIdleMinutes(instance.profile.needsYouIdleMinutes) * 60_000
    const holdMaxMs = normalizeNeedsYouHoldMaxMinutes(instance.profile.needsYouHoldMaxMinutes) * 60_000
    const status = resolvePresenceStatus(sample, idleThresholdMs)
    const action = resolveHoldAction({ now, heldSince, status, holdMaxMs })
    if (action === 'hold') {
      if (!entry) {
        instance.presenceHolds.hold({
          key,
          itemNumber: _itemNumber,
          askEventId: _askEventId,
          heldSince: now
        })
      }
      return 'hold'
    }
    instance.presenceHolds.release(key)
    return 'send'
  }

  /** Releases every hold for one item, except an optional current-round key. */
  private releasePresenceHoldsForItem(instance: AppInstance, itemNumber: number, keepKey?: string): void {
    for (const hold of instance.presenceHolds.drain()) {
      if (hold.itemNumber === itemNumber && hold.key !== keepKey) {
        instance.presenceHolds.release(hold.key)
      }
    }
  }

  /**
   * Holds not seen as pending in this scan are confirmed with `showItem`: a
   * closed/answered item or a changed askEventId silently cancels its hold.
   */
  private async pruneUnseenPresenceHolds(
    instance: AppInstance,
    channel: LarkChannel,
    seenHoldKeys: ReadonlySet<string>
  ): Promise<void> {
    const unseen = instance.presenceHolds.drain().filter((hold) => !seenHoldKeys.has(hold.key))
    const bots = configuredBots(instance.profile)
    for (const hold of unseen) {
      if (!this.isCurrentChannel(instance, channel)) return
      let detail
      try {
        detail = await this.cli.showItem(hold.itemNumber)
      } catch {
        continue
      }
      if (!this.isCurrentChannel(instance, channel)) return
      if (
        !detail ||
        !isNeedsYou(detail.item) ||
        !detail.ask ||
        detail.item.number !== hold.itemNumber ||
        detail.ask.askEventId !== hold.askEventId ||
        !owningConfiguredBot(detail.item, bots)
      ) {
        instance.presenceHolds.release(hold.key)
      }
    }
  }

  /**
   * Flushes every still-held card before a stop/disconnect/reconnect. Each
   * held item is re-read with `showItem`; only an unchanged `needs_you` round
   * is sent, so a closed item or changed askEventId is silently cancelled.
   */
  private async flushPresenceHolds(instance: AppInstance): Promise<void> {
    if (instance.flushingPresenceHolds) return
    instance.flushingPresenceHolds = true
    try {
      await this.flushPresenceHoldsInner(instance)
    } finally {
      instance.flushingPresenceHolds = false
    }
  }

  private async flushPresenceHoldsInner(instance: AppInstance): Promise<void> {
    const holds = instance.presenceHolds.drain()
    instance.presenceHolds.clear()
    if (holds.length === 0) return
    const config = instance.profile
    const channel = instance.channel
    if (!channel || !this.isCurrentChannel(instance, channel) || !config.itemCardsEnabled) return
    const targets = explicitDmTargets(config.dmAllowlist)
    if (targets.length === 0) return
    const bots = configuredBots(config)
    if (bots.length === 0) return
    try {
      await instance.pushedItems.load()
    } catch {
      return
    }
    for (const hold of holds) {
      if (!this.isCurrentChannel(instance, channel)) return
      let detail
      try {
        detail = await this.cli.showItem(hold.itemNumber)
      } catch (error) {
        this.logEvent(
          'warn',
          'items',
          `停用前补发暂缓决策卡失败：${describeError(error)}`,
          instance.profile.id
        )
        continue
      }
      if (!this.isCurrentChannel(instance, channel)) return
      if (
        !detail ||
        !isNeedsYou(detail.item) ||
        !detail.ask ||
        detail.item.number !== hold.itemNumber ||
        detail.ask.askEventId !== hold.askEventId
      ) {
        continue
      }
      const ask = detail.ask
      if (!owningConfiguredBot(detail.item, bots)) continue
      const key = itemPushKey(detail.item.number, ask.askEventId)
      if (instance.pushedItems.has(key)) continue
      if (instance.itemAnswers.hasAnswerAttempt(detail.item.number, ask.askEventId)) continue
      const snapshot = itemSnapshotKey(detail.item)
      const botName = detail.item.owner?.name || bots[0]
      const render = prepareDecisionCard({
        profileId: config.id,
        itemNumber: detail.item.number,
        botName,
        title: detail.item.title,
        context: ask.context,
        prompt: ask.prompt,
        options: ask.options,
        recommended: ask.recommended,
        questionCount: ask.questionCount,
        multiSelect: ask.multiSelect,
        askEventId: ask.askEventId
      })
      const card = render()
      const record: Omit<TrackedDecisionCard, 'createdAt'> = {
        render,
        itemNumber: detail.item.number,
        botId: detail.item.owner?.botId,
        botName,
        chatId: detail.item.chat?.id || '',
        askEventId: ask.askEventId,
        options: ask.options,
        profileId: config.id,
        title: detail.item.title
      }
      const stillCurrent = (): boolean => this.isCurrentChannel(instance, channel)
      const delivered = await sendDecisionCard(
        targets,
        (target) => channel.send(target, { card }),
        (messageId) => {
          if (!stillCurrent()) return
          instance.ownMessages.add(messageId)
          return instance.decisionCards
            .remember(messageId, { ...record, createdAt: this.nowMs() })
            .catch((error) => {
              this.logEvent(
                'warn',
                'items',
                `保存决策卡记录失败：${describeError(error)}`,
                instance.profile.id
              )
            })
        },
        (message, level = 'error') =>
          this.logEvent(level, 'items', `补发暂缓决策卡失败：${describeError(message)}`, instance.profile.id),
        () => !stillCurrent()
      )
      if (!stillCurrent()) return
      if (delivered) {
        this.rememberItemSnapshot(instance, detail.item.number, snapshot)
        try {
          await instance.pushedItems.remember([key])
        } catch (error) {
          this.logEvent('warn', 'items', `保存事项推送记录失败：${describeError(error)}`, instance.profile.id)
        }
        if (!stillCurrent()) return
        this.logEvent('info', 'items', '停用前已补发暂缓的 Needs you 决策卡。', instance.profile.id)
      }
    }
  }

  /** Bounded store of sent decision cards that may receive one urgent attempt. */
  private recordUrgentCard(instance: AppInstance, card: UrgentDecisionCard): void {
    if (!card.messageId) return
    if (!instance.urgentCards.has(card.messageId) && instance.urgentCards.size >= 100) {
      const oldest = instance.urgentCards.keys().next()
      if (!oldest.done) instance.urgentCards.delete(oldest.value)
    }
    instance.urgentCards.set(card.messageId, card)
  }

  private markUrgentAttempted(instance: AppInstance, messageId: string): void {
    if (instance.urgentAttempted.has(messageId)) return
    instance.urgentAttempted.add(messageId)
    while (instance.urgentAttempted.size > 200) {
      const oldest = instance.urgentAttempted.values().next()
      if (oldest.done) break
      instance.urgentAttempted.delete(oldest.value)
    }
  }

  /**
   * `always` attempts immediately after each card send; `on-timeout` checks
   * elapsed time and re-reads the item to confirm the same round is still
   * unanswered. `off` makes zero urgent API calls.
   */
  private async processUrgentCards(
    instance: AppInstance,
    immediate: readonly UrgentDecisionCard[]
  ): Promise<void> {
    const mode = instance.profile.needsYouUrgentMode ?? 'off'
    if (mode === 'off') return
    const tasks: Array<Promise<void>> = []
    if (mode === 'always') {
      for (const card of immediate) tasks.push(this.attemptUrgent(instance, card))
    } else {
      const now = this.nowMs()
      const afterMs = normalizeNeedsYouUrgentAfterMinutes(instance.profile.needsYouUrgentAfterMinutes) * 60_000
      for (const card of instance.urgentCards.values()) {
        if (instance.urgentAttempted.has(card.messageId)) {
          instance.urgentCards.delete(card.messageId)
          continue
        }
        if (now - card.sentAt < afterMs) continue
        if (instance.itemAnswers.hasAnswerAttempt(card.itemNumber, card.askEventId)) {
          instance.urgentCards.delete(card.messageId)
          continue
        }
        let detail
        try {
          detail = await this.cli.showItem(card.itemNumber)
        } catch {
          continue
        }
        if (!this.isCurrentInstance(instance) || instance.channel === null) break
        const stillPending =
          !!detail &&
          isNeedsYou(detail.item) &&
          detail.item.number === card.itemNumber &&
          !!detail.ask &&
          detail.ask.askEventId === card.askEventId &&
          !instance.itemAnswers.hasAnswerAttempt(card.itemNumber, card.askEventId)
        if (!stillPending) {
          instance.urgentCards.delete(card.messageId)
          continue
        }
        tasks.push(this.attemptUrgent(instance, card))
      }
    }
    if (tasks.length > 0) await Promise.allSettled(tasks)
  }

  /**
   * One in-app urgent attempt per sent card. Failures and missing permission
   * never block cards/answers and are never retried; a missing scope downgrades
   * with one warn per connection. Only `urgent_app` is ever called.
   */
  private async attemptUrgent(instance: AppInstance, card: UrgentDecisionCard): Promise<void> {
    if (instance.urgentAttempted.has(card.messageId)) return
    instance.urgentCards.delete(card.messageId)
    if (instance.itemAnswers.hasAnswerAttempt(card.itemNumber, card.askEventId)) return
    this.markUrgentAttempted(instance, card.messageId)
    if ((instance.profile.needsYouUrgentMode ?? 'off') === 'off') return
    if (instance.urgentUnavailable) return
    const channel = instance.channel
    if (!channel || !this.isCurrentInstance(instance)) return
    const raw = channel.rawClient as unknown
    let messageApi: Record<string, unknown> | null = null
    if (raw && typeof raw === 'object') {
      const im = (raw as Record<string, unknown>).im
      if (im && typeof im === 'object') {
        const v1 = (im as Record<string, unknown>).v1
        if (v1 && typeof v1 === 'object') {
          const message = (v1 as Record<string, unknown>).message
          if (message && typeof message === 'object') {
            messageApi = message as Record<string, unknown>
          }
        }
      }
    }
    const urgentApp = messageApi && typeof messageApi.urgentApp === 'function' ? messageApi.urgentApp : null
    if (!urgentApp) {
      this.markUrgentUnavailable(instance)
      return
    }
    try {
      const response = await urgentApp.call(messageApi, urgentAppRequest(card.messageId, card.openId))
      const responseRecord =
        response && typeof response === 'object' ? (response as Record<string, unknown>) : null
      const data = responseRecord?.data
      const code =
        responseRecord?.code ??
        (data && typeof data === 'object' ? (data as Record<string, unknown>).code : undefined)
      if (code !== undefined && code !== null && code !== 0 && code !== '0') {
        const message = typeof responseRecord?.msg === 'string' ? responseRecord.msg : ''
        const error = new Error(message || 'urgent_app failed') as Error & { code?: unknown }
        error.code = code
        throw error
      }
    } catch (error) {
      if (isUrgentScopeError(error)) {
        this.markUrgentUnavailable(instance)
      } else {
        this.logEvent('warn', 'items', '发送应用内加急失败，已忽略且不会重试。', instance.profile.id)
      }
    }
  }

  /** Logs the missing-permission downgrade once per connection. */
  private markUrgentUnavailable(instance: AppInstance): void {
    if (instance.urgentUnavailable) return
    instance.urgentUnavailable = true
    this.logEvent(
      'warn',
      'items',
      '缺少 im:message.urgent 权限或接口不可用，已降级为不发送应用内加急；决策卡发送与答复不受影响。',
      instance.profile.id
    )
  }

  /** Memory-only counters for `/usage`; never reads files, SQLite or CLI data. */
  private usageCounters(instance: AppInstance): UsageCounters {
    const asyncWatches = instance.bridge?.asyncWatcher.size ?? 0
    const refusedHistory = instance.refusedRecorder.entries
    const refusedCount = refusedHistory.reduce(
      (sum, entry) => sum + (Number.isFinite(entry.count) && entry.count > 0 ? entry.count : 0),
      0
    )
    const snapshot = instance.observability.metrics.snapshot({ asyncWatches, refusedCount })
    const activeCount = snapshot.metrics.activeCount
    return {
      messagesToday: snapshot.metrics.messagesToday,
      activeBindings: snapshot.metrics.activeBindings,
      foregroundInFlight: Math.max(0, activeCount - asyncWatches),
      asyncWatches,
      recoveredRuns: instance.recoveredRuns ?? 0,
      recentTasks: snapshot.recentTasks.map((task) => ({
        status: task.status,
        durationMs: task.durationMs
      }))
    }
  }

  /** Records one item's list fingerprint; bounded so a long run cannot grow. */
  private rememberItemSnapshot(
    instance: AppInstance,
    itemNumber: number,
    snapshot: string | null
  ): void {
    if (snapshot === null) return
    if (instance.itemSnapshots.size >= 500) instance.itemSnapshots.clear()
    instance.itemSnapshots.set(String(itemNumber), snapshot)
  }

  /**
   * WebSocket decision-card button. The operator must be an explicitly
   * allowlisted owner DM, the callback must name this app's profile and one of
   * its configured bots (case-insensitively), and the payload must be
   * well-formed. The option text is never taken from the callback:
   * `ItemAnswerService` re-reads it from `showItem` and enforces the
   * `(itemNumber, askEventId)` idempotence gate before anything is sent.
   *
   * Card metadata survives a restart in local storage when available, but an
   * untracked card in the owner's DM is still valid: it is not rejected for
   * that reason alone. A *tracked* card whose item/round no longer matches is
   * stale, so it is refused.
   */
  private cardActionBudgetMs(): number {
    const budgetOverride = runtimeOverrides.cardActionBudgetMs
    return typeof budgetOverride === 'number' && Number.isFinite(budgetOverride) && budgetOverride > 0
      ? budgetOverride
      : CARD_ACTION_IMMEDIATE_BUDGET_MS
  }

  /**
   * Launches the desktop opener within the remaining callback budget. A slow
   * or stuck child is a failed open, never a blocked card-event queue.
   */
  private async openItemWithinBudget(link: string, budgetMs: number): Promise<boolean> {
    if (budgetMs <= 0) return false
    const opener = runtimeOverrides.openItemLink ?? openItemLink
    const attempt = Promise.resolve()
      .then(() => opener(link, budgetMs))
      .then(
        () => true,
        () => false
      )
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), budgetMs)
      ;(timer as { unref?: () => void }).unref?.()
    })
    try {
      return await Promise.race([attempt, timeout])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  private async onCardAction(
    instance: AppInstance,
    event: CardActionEvent
  ): Promise<CardActionResponse | void> {
    // A delete commit retires the object synchronously. Card events already
    // queued by the SDK must not be answered with the old profile.
    if (!this.isCurrentInstance(instance)) return
    const startedAt = Date.now()
    const config = instance.profile
    const rawActionValue = event?.action?.value
    if (
      rawActionValue &&
      typeof rawActionValue === 'object' &&
      !Array.isArray(rawActionValue) &&
      (rawActionValue as Record<string, unknown>).kind === SELF_CHECK_CALLBACK_KIND
    ) {
      const value = rawActionValue as Record<string, unknown>
      const callbackProfileId =
        typeof value.profileId === 'string' ? value.profileId : ''
      const probeId = typeof value.probeId === 'string' ? value.probeId : ''
      const callbackOperator =
        typeof event?.operator?.openId === 'string' ? event.operator.openId : ''
      // Authorize the operator before comparing profile ids so an unauthorized
      // caller never learns whether the callback targets another profile.
      if (!isExplicitDmTarget(config.dmAllowlist, callbackOperator)) {
        return { toast: { type: 'error', content: SELF_CHECK_UNAUTHORIZED_TOAST } }
      }
      if (callbackProfileId !== config.id) {
        return { toast: { type: 'error', content: '自检与当前应用不匹配。' } }
      }
      const confirmed = this.selfCheck.confirm({
        profileId: config.id,
        probeId,
        operatorOpenId: callbackOperator,
        dmAllowlist: config.dmAllowlist
      })
      if (!confirmed.ok) {
        return { toast: { type: 'error', content: confirmed.toast.content } }
      }
      this.postStatus()
      return {
        toast: { type: 'success', content: '往返自检通过。' },
        card: { type: 'raw', data: confirmed.card }
      }
    }
    const operatorOpenId =
      typeof event?.operator?.openId === 'string' ? event.operator.openId : ''
    const rawAction =
      event && typeof event === 'object'
        ? (event as unknown as { raw?: { action?: { name?: unknown; form_value?: unknown } } })
            .raw?.action
        : undefined
    const directFormValue =
      event?.action && typeof event.action === 'object'
        ? (event.action as unknown as { form_value?: unknown }).form_value
        : undefined
    const actionName = event?.action?.name ?? rawAction?.name

    // Stop buttons carry only an opaque turn reference; authorization is
    // checked against the original trigger sender or explicit DM allowlist.
    const stopValue =
      event?.action?.value && typeof event.action.value === 'object' && !Array.isArray(event.action.value)
        ? (event.action.value as Record<string, unknown>)
        : null
    if (stopValue && stopValue.kind === 'orca_turn_stop') {
      return this.onStopCardAction(instance, event, stopValue)
    }

    const messageId = event?.messageId
    // Navigation is not an answer. Only a card sent by this instance can
    // request it, and its local record supplies the entire destination.
    if (stopValue?.kind === 'orca_item_open') {
      if (!config.itemCardsEnabled || !isExplicitDmTarget(config.dmAllowlist, operatorOpenId)) {
        return { toast: { type: 'error', content: '无权打开此事项。' } }
      }
      const card = messageId && instance.decisionCards.get(messageId)
      if (!card || stopValue.profileId !== config.id ||
          card.itemNumber !== stopValue.itemNumber || card.askEventId !== stopValue.askEventId ||
          !matchesConfiguredBot(configuredBots(config), card.botName)) {
        return { toast: { type: 'error', content: '卡片已失效或与应用不匹配。' } }
      }
      // The SDK drops repeated clicks on identical actions for 12 hours.
      // Rotate the open action's nonce on every non-answer outcome (success,
      // failure or timeout), but never replace a receipt if an answer raced it.
      const refresh = () => {
        const answered = instance.itemAnswers.hasAnswerAttempt(card.itemNumber, card.askEventId)
        // A pending record must never replace a relay receipt produced by a
        // concurrent answer; a receipt record renders a fresh receipt instead.
        const stalePending =
          instance.itemAnswers.hasRelayed(card.itemNumber, card.askEventId) &&
          card.receipt !== 'relayed'
        const current = this.isCurrentInstance(instance) &&
          instance.decisionCards.get(messageId) === card &&
          !answered &&
          !stalePending
        return current && card.render ? { card: { type: 'raw' as const, data: card.render() } } : {}
      }
      const link = itemLink(card.botId, card.itemNumber)
      if (link) {
        const remainingMs = Math.min(
          OPEN_ITEM_TIMEOUT_MS,
          Math.max(0, this.cardActionBudgetMs() - (Date.now() - startedAt))
        )
        const opened = await this.openItemWithinBudget(link, remainingMs)
        if (opened) {
          return {
            toast: { type: 'success', content: '正在桥接电脑上打开 Orca。' },
            ...refresh()
          }
        }
        this.logEvent('warn', 'items', `无法打开 Orca 事项 #${card.itemNumber}`, config.id)
      }
      return {
        toast: { type: 'error', content: `请在 Orca → Bots → Items 搜索 #${card.itemNumber}。` },
        ...refresh()
      }
    }
    let answerByMessageId: string | null = null
    let runAnswer: ((defer: () => boolean) => Promise<ItemAnswerResult>) | null = null

    if (actionName === 'fb_ask_submit') {
      const parsed = parseMultiSelectAction({
        actionName,
        formValue: event?.action?.formValue ?? directFormValue ?? rawAction?.form_value,
        messageId,
        operatorOpenId,
        config: {
          profileId: config.id,
          dmAllowlist: config.dmAllowlist,
          itemCardsEnabled: config.itemCardsEnabled,
          allowedBots: configuredBots(config)
        },
        registry: instance.decisionCards
      })
      if (parsed.kind === 'ignore') return
      if (parsed.kind === 'reject') {
        if (parsed.log) this.logEvent('warn', 'items', parsed.log, instance.profile.id)
        return { toast: { type: parsed.toast, content: parsed.message } }
      }
      answerByMessageId = parsed.cardMessageId
      const multi = parsed
      runAnswer = (defer) =>
        instance.itemAnswers.answerByOptions({
          itemNumber: multi.itemNumber,
          askEventId: multi.askEventId,
          optionIndices: multi.optionIndices,
          cardMessageId: multi.cardMessageId,
          deferClickedCardUpdate: defer
        })
    } else {
      const parsed = parseCardAnswerAction(event?.action?.value, operatorOpenId, {
        profileId: config.id,
        dmAllowlist: config.dmAllowlist,
        itemCardsEnabled: config.itemCardsEnabled,
        allowedBots: configuredBots(config)
      })
      if (parsed.kind === 'ignore') return
      if (parsed.kind === 'reject') {
        if (parsed.log) this.logEvent('warn', 'items', parsed.log, instance.profile.id)
        return { toast: { type: parsed.toast, content: parsed.message } }
      }
      if (!messageId) return { toast: { type: 'error', content: '卡片参数无效。' } }
      const record = instance.decisionCards.get(messageId)
      if (record && (record.itemNumber !== parsed.itemNumber || record.askEventId !== parsed.askEventId)) {
        return { toast: { type: 'info', content: '该事项已处理。' } }
      }
      answerByMessageId = messageId
      const single = parsed
      runAnswer = (defer) =>
        instance.itemAnswers.answerByOption({
          itemNumber: single.itemNumber,
          askEventId: single.askEventId,
          optionIndex: single.optionIndex,
          cardMessageId: messageId,
          // The clicked card is only handed back raw while the callback is
          // still inside the immediate budget. After the timeout, deliver must
          // update it (and other same-round cards) in the background as usual.
          deferClickedCardUpdate: defer
        })
    }
    if (!answerByMessageId || !runAnswer) return
    const channel = instance.channel
    const budgetMs = this.cardActionBudgetMs()
    // Attach handlers immediately: a timed-out request leaves the answer
    // running in the background, and an eventual rejection must be observed.
    let timedOut = false
    const answer: Promise<Exclude<CardActionOutcome, { kind: 'timeout' }>> = Promise.resolve()
      .then(() => runAnswer(() => !timedOut))
      .then(
        (result) => ({ kind: 'result' as const, result }),
        (error) => ({ kind: 'error' as const, error })
      )
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<CardActionOutcome>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true
        resolve({ kind: 'timeout' })
      }, budgetMs)
      ;(timer as { unref?: () => void }).unref?.()
    })
    let outcome: CardActionOutcome
    try {
      outcome = await Promise.race([answer, timeout])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
    if (outcome.kind === 'timeout') {
      // Feishu aborts callbacks after 3s. Acknowledge with a loading toast so
      // the click is not reported as failed; handoff and card updates continue
      // in the background, and a failure privately notifies the operator only
      // while this exact instance is still live.
      void answer.then((settled) =>
        this.finishLateCardAction(instance, channel, operatorOpenId, settled)
      )
      return { toast: { type: 'loading', content: '正在提交答复…' } }
    }
    if (outcome.kind === 'error') {
      this.logEvent('error', 'items', `决策卡答复异常：${describeError(outcome.error)}`, instance.profile.id)
      return { toast: { type: 'error', content: '答复失败，请稍后重试。' } }
    }
    const result = outcome.result
    if (!result.ok) {
      this.logEvent('warn', 'items', `决策卡答复失败：${result.message}`, instance.profile.id)
      return { toast: { type: 'error', content: result.message } }
    }
    // Returning the raw receipt updates the clicked card in place immediately;
    // the same answer's updates to other owner DMs are ordinary API updates.
    return {
      toast: { type: 'success', content: result.message },
      ...(result.answeredCard
        ? { card: { type: 'raw', data: result.answeredCard } }
        : {})
    }
  }

  /** Card callback for the `停止等待` button on progress/streaming cards. */
  private async onStopCardAction(
    instance: AppInstance,
    event: CardActionEvent,
    value: Record<string, unknown>
  ): Promise<CardActionResponse | void> {
    const config = instance.profile
    const operatorOpenId =
      typeof event?.operator?.openId === 'string' ? event.operator.openId : ''
    const profileId = typeof value.profileId === 'string' ? value.profileId.trim() : ''
    const targetMessageId = typeof value.messageId === 'string' ? value.messageId.trim() : ''
    if (profileId !== config.id) {
      this.logEvent('warn', 'bridge', '已拒绝停止卡片操作：应用不匹配。', instance.profile.id)
      return { toast: { type: 'error', content: '应用不匹配，已拒绝。' } }
    }
    const bridge = instance.bridge
    if (!bridge || !targetMessageId) {
      return { toast: { type: 'info', content: '任务已结束。' } }
    }
    const budgetMs = this.cardActionBudgetMs()
    type StopOutcome =
      | { kind: 'result'; result: Awaited<ReturnType<Bridge['stopTurnByMessage']>> }
      | { kind: 'error'; error: unknown }
      | { kind: 'timeout' }
    const action: Promise<Exclude<StopOutcome, { kind: 'timeout' }>> = bridge
      .stopTurnByMessage({ messageId: targetMessageId, profileId, operatorOpenId })
      .then(
        (result) => ({ kind: 'result' as const, result }),
        (error) => ({ kind: 'error' as const, error })
      )
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<StopOutcome>((resolve) => {
      timer = setTimeout(() => {
        resolve({ kind: 'timeout' })
      }, budgetMs)
      ;(timer as { unref?: () => void }).unref?.()
    })
    let outcome: StopOutcome
    try {
      outcome = await Promise.race([action, timeout])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
    if (outcome.kind === 'timeout') {
      void action.then((settled) => {
        if (!this.isCurrentInstance(instance)) return
        if (settled.kind === 'error') {
          this.logEvent('error', 'bridge', `停止任务异常：${describeError(settled.error)}`, instance.profile.id)
        } else if (!settled.result.ok && settled.result.reason === 'forbidden') {
          this.logEvent('warn', 'bridge', '已拒绝停止操作：操作者无权停止该任务。', instance.profile.id)
        }
      })
      return { toast: { type: 'loading', content: '正在停止任务…' } }
    }
    if (outcome.kind === 'error') {
      this.logEvent('error', 'bridge', `停止任务异常：${describeError(outcome.error)}`, instance.profile.id)
      return { toast: { type: 'error', content: '停止失败，请稍后重试。' } }
    }
    if (!outcome.result.ok) {
      if (outcome.result.reason === 'forbidden') {
        this.logEvent('warn', 'bridge', '已拒绝停止操作：操作者无权停止该任务。', instance.profile.id)
        return { toast: { type: 'error', content: '无权停止此任务' } }
      }
      return { toast: { type: 'info', content: '任务已结束。' } }
    }
    return { toast: { type: 'success', content: '已停止等待。' } }
  }

  /** Background completion of a card answer that exceeded the immediate budget. */
  private finishLateCardAction(
    instance: AppInstance,
    channel: LarkChannel | null,
    operatorOpenId: string,
    outcome: Exclude<CardActionOutcome, { kind: 'timeout' }>
  ): void {
    if (!this.isCurrentInstance(instance)) return
    if (outcome.kind === 'error') {
      this.logEvent(
        'error',
        'items',
        `决策卡后台答复异常：${describeError(outcome.error)}`,
        instance.profile.id
      )
      this.notifyLateCardActionFailure(
        instance,
        channel,
        operatorOpenId,
        '答复失败，请稍后重试。'
      )
      return
    }
    const result = outcome.result
    if (!result.ok) {
      this.logEvent(
        'warn',
        'items',
        `决策卡后台答复失败：${result.message}`,
        instance.profile.id
      )
      this.notifyLateCardActionFailure(instance, channel, operatorOpenId, result.message)
    }
  }

  /** Privately tells the clicking operator when a late background answer failed. */
  private notifyLateCardActionFailure(
    instance: AppInstance,
    channel: LarkChannel | null,
    operatorOpenId: string,
    message: string
  ): void {
    // Strict lifecycle gate: a deleted profile must never receive this DM.
    if (!this.isCurrentInstance(instance)) return
    if (!channel || !operatorOpenId) return
    if (instance.channel !== channel || instance.state !== 'connected') return
    if (!this.isCurrentChannel(instance, channel)) return
    const detail = sanitizeCliText(this.redactSecrets(message), 160) || '请稍后重试。'
    try {
      void channel
        .send(operatorOpenId, { text: `答复失败：${detail}` })
        .catch((error: unknown) => {
          if (!this.isCurrentInstance(instance)) return
          this.logEvent(
            'warn',
            'items',
            `发送决策卡失败提示失败：${describeError(error)}`,
            instance.profile.id
          )
        })
    } catch (error) {
      if (!this.isCurrentInstance(instance)) return
      this.logEvent(
        'warn',
        'items',
        `发送决策卡失败提示失败：${describeError(error)}`,
        instance.profile.id
      )
    }
  }

  private async saveConfig(input: ConfigInput): Promise<ActionResult> {
    const payload = input ?? ({} as ConfigInput)
    const creating = payload.createProfile === true
    // Resolve the caller's target synchronously. If that profile is deleted
    // while this save waits for the queue, the save must fail instead of
    // silently editing whatever profile happens to be first by then.
    const intendedId = payload.profileId || (creating ? undefined : this.apps[0]?.id)
    // Per-target revision, not the global list generation: deleting an
    // unrelated profile must not reject a queued save of this one. A delete or
    // newer write of this same profile bumps this value and refuses the stale
    // full-form snapshot instead.
    const entryRevision = intendedId ? this.profileRevision(intendedId) : 0
    // Clients that have a config view send the revision they actually saw. A
    // request without it keeps the legacy entry-revision behavior.
    const baseRevision =
      typeof payload.baseRevision === 'number' && Number.isFinite(payload.baseRevision)
        ? payload.baseRevision
        : undefined
    const clientId = typeof payload.clientId === 'string' ? payload.clientId : ''
    const clientSeq =
      typeof payload.clientSeq === 'number' &&
      Number.isInteger(payload.clientSeq) &&
      payload.clientSeq > 0
        ? payload.clientSeq
        : undefined
    const changedFields = new Set(
      Array.isArray(payload.changedFields)
        ? payload.changedFields.filter((field) => typeof field === 'string')
        : []
    )

    const committed = await this.withProfileMutation(async () => {
      let target: AppProfileConfig | undefined
      if (payload.profileId) {
        target = this.apps.find((app) => app.id === payload.profileId)
        if (!target) return { ok: false as const, error: '目标应用不存在。' }
      } else if (!creating) {
        target = intendedId ? this.apps.find((app) => app.id === intendedId) : undefined
        if (!target) return { ok: false as const, error: '目标应用不存在。' }
      }
      if (creating && this.apps.length >= MAX_APPS) {
        return { ok: false as const, error: `应用数量已达上限（最多 ${MAX_APPS} 个）。` }
      }
      const currentRevision = target ? this.profileRevision(target.id) : 0
      // A non-creating save carries a full form snapshot taken before it
      // entered the queue. Another panel's newer write must still be refused.
      // The one exception is the next queued write from the same panel: the
      // panel's SaveQueue guarantees it was built before the previous request
      // settled, so its older base is expected and only its own fields may be
      // applied. Delete/QR/import/pair clear lastProfileWrites, so this chain
      // never crosses a same-id rebuild.
      const lastWrite = target ? this.lastProfileWrites.get(target.id) : undefined
      const sequential =
        !creating &&
        target !== undefined &&
        baseRevision !== undefined &&
        baseRevision !== currentRevision &&
        clientId !== '' &&
        clientSeq !== undefined &&
        changedFields.size > 0 &&
        lastWrite?.clientId === clientId &&
        lastWrite.seq === clientSeq - 1 &&
        lastWrite.baseRevision === baseRevision
      const stale =
        !creating && target
          ? baseRevision !== undefined
            ? baseRevision !== currentRevision && !sequential
            : entryRevision !== currentRevision
          : false
      if (stale) {
        return { ok: false as const, error: '配置已被其他操作修改，请重新保存。' }
      }
      const id = target?.id ?? this.newProfileId()
      let next = normalizeAppProfile(
        {
          ...target,
          id,
          name: payload.name ?? target?.name ?? '',
          enabled: payload.enabled ?? target?.enabled ?? true,
          appId: payload.appId,
          domain: payload.domain ?? target?.domain,
          botName: payload.botName,
          dmAllowlist: normalizeStringList(payload.dmAllowlist),
          groupsEnabled: payload.groupsEnabled === true,
          groupAllowlist: normalizeStringList(payload.groupAllowlist),
          groupSenderAllowlist: normalizeStringList(payload.groupSenderAllowlist),
          groupReplyMode: payload.groupReplyMode ?? target?.groupReplyMode,
          groupThreadMode: payload.groupThreadMode ?? target?.groupThreadMode,
          groupReadOnlyAllowlist:
            payload.groupReadOnlyAllowlist ?? target?.groupReadOnlyAllowlist,
          groupThreadSticky: payload.groupThreadSticky ?? target?.groupThreadSticky,
          routableBots: normalizeStringList(payload.routableBots),
          onItReaction: payload.onItReaction ?? target?.onItReaction,
          showProgress: payload.showProgress ?? target?.showProgress,
          replyTimeoutMinutes: payload.replyTimeoutMinutes ?? target?.replyTimeoutMinutes,
          asyncPushEnabled: payload.asyncPushEnabled ?? target?.asyncPushEnabled,
          asyncWaitNoticeDm: payload.asyncWaitNoticeDm ?? target?.asyncWaitNoticeDm,
          asyncWaitNoticeGroup: payload.asyncWaitNoticeGroup ?? target?.asyncWaitNoticeGroup,
          asyncReplyTitleMode: payload.asyncReplyTitleMode ?? target?.asyncReplyTitleMode,
          asyncReplyTitleCustom: payload.asyncReplyTitleCustom ?? target?.asyncReplyTitleCustom,
          itemCardsEnabled: payload.itemCardsEnabled ?? target?.itemCardsEnabled,
          imageTransferEnabled: payload.imageTransferEnabled ?? target?.imageTransferEnabled,
          fileTransferEnabled: payload.fileTransferEnabled ?? target?.fileTransferEnabled,
          docReadingEnabled: payload.docReadingEnabled ?? target?.docReadingEnabled,
          replyCardMode: payload.replyCardMode ?? target?.replyCardMode,
          streamingReplyEnabled: payload.streamingReplyEnabled ?? target?.streamingReplyEnabled,
          replyCardMetaFooter: payload.replyCardMetaFooter ?? target?.replyCardMetaFooter,
          groupRecentContextMessages:
            payload.groupRecentContextMessages ?? target?.groupRecentContextMessages,
          groupRecentContextOverrides:
            payload.groupRecentContextOverrides ?? target?.groupRecentContextOverrides,
          groupContextMode: payload.groupContextMode ?? target?.groupContextMode,
          needsYouHoldWhenActive: payload.needsYouHoldWhenActive ?? target?.needsYouHoldWhenActive,
          needsYouIdleMinutes: payload.needsYouIdleMinutes ?? target?.needsYouIdleMinutes,
          needsYouHoldMaxMinutes: payload.needsYouHoldMaxMinutes ?? target?.needsYouHoldMaxMinutes,
          needsYouUrgentMode: payload.needsYouUrgentMode ?? target?.needsYouUrgentMode,
          needsYouUrgentAfterMinutes:
            payload.needsYouUrgentAfterMinutes ?? target?.needsYouUrgentAfterMinutes
        },
        id
      )
      if (sequential && target) {
        // Full-form payload, field-level merge: start from the just-committed
        // target and take only the fields this queued edit owns. An empty or
        // stale allowlist in the sibling fields can therefore never erase the
        // previous save.
        const merged = { ...target } as unknown as Record<string, unknown>
        const source = next as unknown as Record<string, unknown>
        for (const field of changedFields) {
          if (field === 'id') continue
          if (Object.prototype.hasOwnProperty.call(source, field)) {
            merged[field] = source[field]
          }
        }
        next = normalizeAppProfile(merged, id)
      }
      if (!target && !isValidProfileId(next.id)) {
        next.id = this.newProfileId()
      }

      const candidate = target
        ? this.apps.map((app) => (app.id === target!.id ? next : app))
        : [...this.apps, next]
      const duplicate = findDuplicateAppId(candidate)
      if (duplicate) {
        return { ok: false as const, error: `App ID 已被另一个应用使用：${duplicate}。` }
      }

      // Persist first: a failed write must leave the in-memory state untouched.
      let persistError: unknown
      try {
        await this.persistApps(candidate)
      } catch (error) {
        persistError = error
      }
      if (persistError !== undefined) {
        this.logEvent('error', 'config', `保存配置失败：${describeError(persistError)}`, id)
        return { ok: false as const, error: '保存配置失败，请查看插件日志。' }
      }
      this.apps = candidate
      this.configGeneration += 1
      this.bumpProfileRevision(id)
      if (baseRevision !== undefined && clientId !== '' && clientSeq !== undefined) {
        this.lastProfileWrites.set(id, { clientId, seq: clientSeq, baseRevision })
      }
      const instance = await this.materializeInstance(next)
      // Rebinding a profile to a different Feishu app (appId or domain) makes
      // the cached avatar and bot name belong to the previous app. Clear both
      // in memory and storage before any reconnect can publish status.
      if (target && (target.appId !== next.appId || target.domain !== next.domain)) {
        await this.resetAvatarForProfileChange(instance)
      }
      return { ok: true as const, next, target, instance }
    })

    if (!committed.ok) return { ok: false, error: committed.error }
    const { next, target, instance } = committed
    // v1.0 B5: a group added to the allowlist leaves the discovered list as
    // soon as the save commits. Best effort; never blocks the config result.
    try {
      await instance.discoveredGroups.cleanupAllowed(next.groupAllowlist)
    } catch {
      // Best effort cleanup.
    }
    // v1.0 B2: the channel's SDK-level mention filter must follow the sticky
    // switch as soon as the config commits.
    try {
      const liveChannel = instance.channel
      if (
        liveChannel &&
        this.isCurrentChannel(instance, liveChannel) &&
        typeof liveChannel.updatePolicy === 'function'
      ) {
        liveChannel.updatePolicy({ requireMention: !isGroupThreadStickyEnabled(next) })
      }
    } catch {
      // Some test/fake channels do not implement updatePolicy.
    }
    try {
      this.orca.panels.post('config.changed', this.configView())
    } catch {
      // No open panel.
    }
    this.postStatus()
    // A save changes the bot name and other tooltip fields; refresh the bar now
    // instead of waiting for the next connection-state transition.
    void this.applyStatusBar()

    // Connection work stays outside the lifecycle queue.
    if (!next.enabled) {
      await this.disconnectInstance(instance)
      return { ok: true }
    }
    if (
      target &&
      shouldReconnectProfileChange(target, next, {
        hasChannel: instance.channel !== null,
        hasSecret: instance.hasSecret,
        skipReconnect: payload?.skipReconnect
      })
    ) {
      // A Feishu app has one connection, so replacing the App ID or domain of a
      // live app means reconnecting; re-enabling a configured app connects it.
      // The panel's Connect button saves with skipReconnect and connects itself.
      void this.connectInstance(instance).catch(() => {})
    }
    return { ok: true }
  }

  private newProfileId(): string {
    let id = nextProfileId(this.apps.map((app) => app.id))
    while (this.apps.some((app) => app.id === id)) id = nextProfileId([...this.apps.map((a) => a.id), id])
    return id
  }

  private async createProfile(
    input: { name?: string; domain?: QrDomain } | undefined
  ): Promise<{ ok: boolean; error?: string; profile?: AppProfileView; config?: ConfigView }> {
    // If another profile was added while this call waited, the call was a
    // double click or a second panel; adding another would duplicate the user's
    // one action. A save/delete that keeps the count unchanged is unrelated.
    const entryAppCount = this.apps.length
    const created = await this.withProfileMutation(async () => {
      // Reuse a leftover blank profile instead of piling up more. The check
      // runs inside the commit boundary, so two panels or a double click
      // cannot both decide "nothing to reuse" and create two profiles.
      const reusable = this.apps.find(
        (app) =>
          isBlankWorkerProfile(app) && this.instances.get(app.id)?.hasSecret !== true
      )
      if (reusable) {
        const instance = await this.materializeInstance(reusable)
        return { ok: true as const, profile: reusable, instance }
      }
      if (this.apps.length > entryAppCount) {
        return { ok: false as const, error: '应用列表已被其他操作修改，请重新创建。' }
      }
      if (this.apps.length >= MAX_APPS) {
        return { ok: false as const, error: `应用数量已达上限（最多 ${MAX_APPS} 个）。` }
      }
      const id = this.newProfileId()
      const profile = normalizeAppProfile(
        {
          id,
          name: typeof input?.name === 'string' ? input.name : '',
          domain: input?.domain ?? 'feishu'
        },
        id
      )
      const candidate = [...this.apps, profile]
      let persistError: unknown
      try {
        await this.persistApps(candidate)
      } catch (error) {
        persistError = error
      }
      if (persistError !== undefined) {
        this.logEvent('error', 'config', `保存配置失败：${describeError(persistError)}`, id)
        return { ok: false as const, error: '保存配置失败，请查看插件日志。' }
      }
      this.apps = candidate
      this.configGeneration += 1
      this.bumpProfileRevision(id)
      const instance = await this.materializeInstance(profile)
      return { ok: true as const, profile, instance }
    })

    if (!created.ok) return { ok: false, error: created.error }
    this.postConfig()
    this.postStatus()
    void this.applyStatusBar()
    return {
      ok: true,
      profile: {
        ...created.profile,
        hasSecret: created.instance.hasSecret,
        revision: this.profileRevision(created.profile.id)
      },
      config: this.configView()
    }
  }

  private async deleteProfile(
    profileId: string,
    onlyIfBlank = false
  ): Promise<{ ok: boolean; error?: string; warning?: string; config?: ConfigView }> {
    // The blank/secret guard and the commit that erases the profile both run
    // inside this entry. A `secret.set` or `config.save` that arrives after the
    // guard therefore either committed first (and makes the guard refuse) or
    // waits until the profile is gone and fails its own target lookup. There is
    // no await between the check and the candidate built from the same state.
    const deleted = await this.withProfileMutation(async () => {
      const target = this.apps.find((app) => app.id === profileId)
      if (!target) return { ok: false as const, error: '目标应用不存在。' }
      if (onlyIfBlank) {
        const instance = this.instances.get(target.id)
        if (!isBlankWorkerProfile(target) || instance?.hasSecret === true) {
          return { ok: false as const, error: '该应用已配置，未删除。' }
        }
      }
      if (this.apps.length <= 1) {
        return {
          ok: false as const,
          error: '至少保留一个应用；请先添加新应用再删除这个。'
        }
      }
      const candidate = this.apps.filter((app) => app.id !== target.id)
      // Persist the removal first; if it fails nothing else has been touched.
      let persistError: unknown
      try {
        await this.persistApps(candidate)
      } catch (error) {
        persistError = error
      }
      if (persistError !== undefined) {
        this.logEvent('error', 'config', `保存配置失败：${describeError(persistError)}`, target.id)
        return { ok: false as const, error: '保存配置失败，请查看插件日志。' }
      }
      this.apps = candidate
      this.configGeneration += 1
      // A stale full-form save captured before this delete must not recreate or
      // overwrite the profile, even if a new profile later reuses the same id.
      this.bumpProfileRevision(target.id)
      const instance = this.instances.get(target.id)
      let runtimeCleanupFailed = false
      if (instance) {
        // Retire and synchronously stop the old Bridge before the map entry is
        // removed. A connect waiting on the network or an SDK handler already
        // queued by the old Bridge must not process anything after this point.
        instance.retired = true
        instance.mappings.retire()
        instance.refusedRecorder.retire()
        instance.pushedItems.retire()
        instance.openRuns.retire()
        instance.deliveredRefs.retire()
        instance.decisionCards.retire()
        instance.discoveredGroups.retire()
        this.selfCheck.clear(target.id)
        instance.chatAvatars.clear()
        instance.panelSendDedup.clear()
        instance.panelSendContentDedup.clear()
        try {
          instance.bridge?.stop()
        } catch (error) {
          this.logEvent('error', 'bridge', `停止已删除应用的旧连接失败：${describeError(error)}`, target.id)
          runtimeCleanupFailed = true
        }
        instance.bridge = null
      }
      // Remove the runtime map entry in the same commit: a later mutation for
      // this id fails at its target lookup instead of reviving a half-state.
      this.instances.delete(target.id)
      let cleanupFailed = false
      try {
        const secret = await this.orca.secrets.get(secretKeyForProfile(target.id))
        if (typeof secret === 'string' && secret) this.redactedSecrets.delete(secret)
        // `secretKeyForProfile` is the legacy `appSecret` key for the default
        // profile, so this also removes the v0.3.x secret. No second delete.
        await this.orca.secrets.delete(secretKeyForProfile(target.id))
      } catch (error) {
        this.logEvent('error', 'secrets', `清除应用密钥失败：${describeError(error)}`, target.id)
        cleanupFailed = true
      }
      try {
        if (this.storage.delete) {
          // All three keys share their runtime key chains with the stores that
          // write them. Each delete therefore runs after a write that was
          // already handed to storage, and the delete RPC does not return
          // until it landed. The same-id rebuild's first read is queued
          // behind that delete.
          await this.profileStorage.delete(mappingKeyForProfile(target.id))
          await this.profileStorage.delete(refusedHistoryKeyForProfile(target.id))
          // Local runtime state: the next (possibly new) profile with this id
          // must start with a clean item history.
          await this.profileStorage.delete(pushedItemsKeyForProfile(target.id))
          // Pending recovery metadata and the delivered-ref ring belong to the
          // deleted profile only; a same-id rebuild starts with neither.
          await this.profileStorage.delete(openRunsKeyForProfile(target.id))
          await this.profileStorage.delete(deliveredRefsKeyForProfile(target.id))
          await this.profileStorage.delete(decisionCardsKeyForProfile(target.id))
          // Cached bot avatar is per-profile plugin storage; delete it with
          // the profile so a same-id rebuild never inherits a stale image.
          await this.profileStorage.delete(avatarKeyForProfile(target.id))
          await this.profileStorage.delete(discoveredGroupsKeyForProfile(target.id))
          if (target.id === DEFAULT_PROFILE_ID) {
            await this.profileStorage.delete(STORAGE_KEYS.lastRefused)
          }
        }
      } catch (error) {
        this.logEvent('error', 'storage', `清理应用存储失败：${describeError(error)}`, target.id)
        cleanupFailed = true
      }
      return { ok: true as const, instance, cleanupFailed, runtimeCleanupFailed }
    })

    if (!deleted.ok) return { ok: false, error: deleted.error }

    // Connection and media teardown are never inside the lifecycle queue: they
    // can wait on the connect chain or the network and would block every other
    // profile's secret/config write. Only the captured old instance is touched
    // here; never look a profile id up again for teardown, because a new
    // profile with the same id may already own a fresh instance.
    let warning: string | undefined = deleted.cleanupFailed
      ? '应用已删除，但部分密钥或映射清理失败；详见插件日志。'
      : undefined
    if (deleted.runtimeCleanupFailed && !warning) {
      warning = '应用已删除，但部分连接或媒体清理失败；详见插件日志。'
    }
    if (deleted.instance) {
      try {
        const disconnected = await this.disconnectInstance(deleted.instance)
        if (!disconnected.ok) {
          this.logEvent(
            'error',
            'bridge',
            `断开已删除应用的旧连接失败：${disconnected.error ?? '未知错误'}`,
            deleted.instance.profile.id
          )
          warning ??= '应用已删除，但部分连接或媒体清理失败；详见插件日志。'
        }
        deleted.instance.itemAnswers.dispose()
        deleted.instance.decisionCards.clear()
        deleted.instance.pairing.clear()
        // The state is about to be discarded; keeping any own-card ids would
        // leak memory and could make a new profile skip a legitimate reference.
        deleted.instance.ownMessages.clear()
      } catch (error) {
        this.logEvent(
          'error',
          'bridge',
          `清理已删除应用的运行时状态失败：${describeError(error)}`,
          deleted.instance.profile.id
        )
        warning ??= '应用已删除，但部分连接或媒体清理失败；详见插件日志。'
      }
    }
    this.postConfig()
    this.postStatus()
    void this.applyStatusBar()
    return { ok: true, config: this.configView(), ...(warning ? { warning } : {}) }
  }

  private async saveSecret(value: string, profileId?: string): Promise<ActionResult> {
    const secret = typeof value === 'string' ? value.trim() : ''
    if (!secret) return { ok: false, error: 'App Secret 不能为空。' }
    // Resolve the intended profile at call entry; inside the queue the lookup
    // is re-run against the committed state, so a delete that linearized first
    // makes this write fail instead of leaving an orphan key or a half-profile.
    const intendedId = profileId || this.apps[0]?.id
    return this.withProfileMutation(async () => {
      const profile = intendedId
        ? this.apps.find((app) => app.id === intendedId)
        : undefined
      if (!profile) return { ok: false, error: '目标应用不存在。' }
      const instance = this.instances.get(profile.id)
      try {
        const protection = await this.orca.host.call('secrets.protection')
        if (protection.status !== 'os-keyring') {
          return {
            ok: false,
            error: '系统密钥库不可用，拒绝保存 App Secret（不会退回到明文存储）。'
          }
        }
        // Register before writing so a failure that echoes the value is redacted.
        this.redactedSecrets.add(secret)
        await this.orca.secrets.set(secretKeyForProfile(profile.id), secret)
        if (instance) instance.hasSecret = true
        this.postStatus()
        return { ok: true, hasSecret: true }
      } catch (error) {
        this.logEvent('error', 'secrets', `保存密钥失败：${describeError(error)}`, profile.id)
        const message =
          this.redactSecrets(sanitizeCliText(describeError(error))) || '保存密钥失败。'
        return { ok: false, error: message }
      }
    })
  }

  private async clearSecret(profileId?: string): Promise<ActionResult> {
    const intendedId = profileId || this.apps[0]?.id
    const cleared = await this.withProfileMutation(async () => {
      const profile = intendedId
        ? this.apps.find((app) => app.id === intendedId)
        : undefined
      if (!profile) return { ok: false as const, error: '目标应用不存在。' }
      try {
        const key = secretKeyForProfile(profile.id)
        const current = await this.orca.secrets.get(key)
        if (typeof current === 'string' && current) this.redactedSecrets.delete(current)
        await this.orca.secrets.delete(key)
        const instance = this.instances.get(profile.id)
        if (instance) instance.hasSecret = false
        return { ok: true as const, instance }
      } catch (error) {
        this.logEvent('error', 'secrets', `清除密钥失败：${describeError(error)}`, profile.id)
        return { ok: false as const, error: '清除密钥失败。' }
      }
    })
    if (!cleared.ok) return { ok: false, error: cleared.error }
    // Disconnecting can touch the network; it runs after the key state commit.
    if (cleared.instance) {
      try {
        await this.disconnectInstance(cleared.instance)
      } catch (error) {
        this.logEvent(
          'error',
          'bridge',
          `断开已清除密钥的应用失败：${describeError(error)}`,
          cleared.instance.profile.id
        )
      }
    }
    this.postStatus()
    return { ok: true, hasSecret: false }
  }

  private startQr(domain: QrDomain | undefined, profileId?: string): Promise<QrStartResult> {
    if (profileId && !this.apps.some((app) => app.id === profileId)) {
      return Promise.resolve({ ok: false, error: '目标应用不存在。' })
    }
    return this.qrAuth.start({
      domain: domain === 'lark' ? 'lark' : 'feishu',
      ...(profileId ? { profileId } : {})
    })
  }

  /**
   * Persists the scanned app's credentials and reconnects. The secret goes
   * straight into the OS keychain; no panel-visible value carries it. With no
   * target profile the scan creates a new `app_<id>` profile (or fills the
   * still-empty default profile on first run, as v0.3.2 did).
   */
  private async completeQrAuth(result: QrAuthResult): Promise<void> {
    // Same pre-check as the manual path: never fall back to plaintext. This
    // host call does no profile mutation, so it stays outside the queue.
    const protection = await this.orca.host.call('secrets.protection')
    if (protection.status !== 'os-keyring') {
      throw new Error('系统密钥库不可用，拒绝保存 App Secret（不会退回到明文存储）。')
    }

    const committed = await this.withProfileMutation(async () => {
      // Re-select the target inside the commit boundary: a cleanup delete may
      // have removed it while the QR scan was finishing, and writing a secret
      // for a profile that is already gone would resurrect an unusable entry.
      let target: AppProfileConfig | undefined = result.profileId
        ? this.apps.find((app) => app.id === result.profileId)
        : this.apps.find(
            (app) => !app.appId.trim() && this.instances.get(app.id)?.hasSecret !== true
          )
      if (result.profileId && !target) throw new Error('目标应用不存在。')

      const addedNew = target === undefined
      if (!target) {
        if (this.apps.length >= MAX_APPS) {
          throw new Error(`应用数量已达上限（最多 ${MAX_APPS} 个），无法创建新应用。`)
        }
        const id = this.newProfileId()
        target = normalizeAppProfile({ id, name: DEFAULT_APP_NAME }, id)
      }

      // Build the prospective profile and the whole candidate list without
      // touching this.apps yet: the duplicate check and every write must be able
      // to fail cleanly.
      //
      // The person who scanned is the owner: allow them in DM and in groups
      // without unblocking anyone else. The group sender list is strict, so
      // without this a freshly authorized app could not be used in any group.
      // normalizeStringList dedupes.
      const updated = normalizeAppProfile(
        {
          ...target,
          appId: result.appId,
          domain: result.domain,
          dmAllowlist: result.userOpenId
            ? normalizeStringList([...target.dmAllowlist, result.userOpenId])
            : target.dmAllowlist,
          groupSenderAllowlist: result.userOpenId
            ? normalizeStringList([...target.groupSenderAllowlist, result.userOpenId])
            : target.groupSenderAllowlist
        },
        target.id
      )
      const candidate = addedNew
        ? [...this.apps, updated]
        : this.apps.map((app) => (app.id === updated.id ? updated : app))

      // Reject a duplicate App ID before writing a secret or mutating memory.
      const duplicate = findDuplicateAppId(candidate)
      if (duplicate) {
        throw new Error(`App ID 已被另一个应用使用：${duplicate}。`)
      }

      const key = secretKeyForProfile(updated.id)
      // Remember what the write overwrites so a persistence failure can roll the
      // secret back instead of leaving a key for a profile that was not saved.
      // Three states matter: a string restores the old secret; null means no key
      // existed; undefined means the read itself failed, so a rollback must not
      // delete the key (it may still hold a real secret we could not read).
      let previousSecret: string | null | undefined
      try {
        const current = await this.orca.secrets.get(key)
        previousSecret = typeof current === 'string' ? current : null
      } catch {
        previousSecret = undefined
      }

      this.redactedSecrets.add(result.appSecret)
      try {
        await this.orca.secrets.set(key, result.appSecret)
      } catch (error) {
        throw new Error(
          this.redactSecrets(sanitizeCliText(describeError(error))) ||
            '保存 App Secret 失败，请重试。'
        )
      }

      // Persist the config first: if the write fails, this process has not
      // changed yet, so only the secret needs rolling back.
      try {
        await this.persistApps(candidate)
      } catch (error) {
        try {
          if (typeof previousSecret === 'string') {
            await this.orca.secrets.set(key, previousSecret)
          } else if (previousSecret === null) {
            await this.orca.secrets.delete(key)
          }
          // undefined: the earlier read failed; leave the key untouched.
        } catch {
          // Best effort: the save already failed; a later scan can rewrite it.
        }
        throw new Error(
          this.redactSecrets(sanitizeCliText(describeError(error))) ||
            '保存配置失败，请查看插件日志。'
        )
      }
      // The write landed: only now commit the new config and instance state.
      this.apps = candidate
      this.configGeneration += 1
      this.bumpProfileRevision(updated.id)
      const instance = await this.materializeInstance(updated)
      instance.hasSecret = true
      // Re-authorizing an existing profile may bind it to another app; never
      // let the panel show the previous app's avatar or bot name meanwhile.
      if (
        !addedNew &&
        target &&
        (target.appId !== updated.appId || target.domain !== updated.domain)
      ) {
        await this.resetAvatarForProfileChange(instance)
      }
      return updated.id
    })

    // Status posts and the reconnect follow the committed config outside the
    // queue; the QR polling/connection itself never holds the boundary.
    this.postConfig()
    this.postStatus()
    await this.applyStatusBar()
    await (qrRuntimeOverrides.connect ?? ((profileId?: string) => this.connect(profileId)))(
      committed
    )
  }

  private postQrUpdate(event: QrUpdateEvent): void {
    try {
      this.orca.panels.post('qr.update', event)
    } catch {
      // No open panel.
    }
  }

  private postConfig(): void {
    try {
      this.orca.panels.post('config.changed', this.configView())
    } catch {
      // No open panel.
    }
  }

  private async listBots(): Promise<{ bots: BotView[]; error?: string }> {
    try {
      const bots: BotInfo[] = await this.cli.listBots()
      return {
        bots: bots.map((bot) => ({
          id: bot.id,
          name: bot.name,
          agent: bot.agent,
          paused: bot.paused
        }))
      }
    } catch (error) {
      return { bots: [], error: sanitizeCliText(describeError(error)) }
    }
  }

  /**
   * Resolves one mapping request. The key must decode and exist, the profile
   * must be current, and the mapping's bot must still be configured for this
   * app. A mapping is never moved across apps or to another app's bot.
   */
  private async resolveMapping(
    profileId: string | undefined,
    key: unknown,
    requireConfiguredBot = true
  ): Promise<
    | {
        ok: true
        instance: AppInstance
        mapping: ChatMapping
        parsed: NonNullable<ReturnType<typeof parseMappingKey>>
        bot: string
      }
    | { ok: false; error: string }
  > {
    const instance = this.instanceFor(profileId)
    if (!instance) return { ok: false, error: '目标应用不存在。' }
    const parsed = typeof key === 'string' ? parseMappingKey(key) : null
    if (!parsed) return { ok: false, error: '会话映射无效。' }
    let all: Record<string, ChatMapping>
    try {
      all = await instance.mappings.load()
    } catch {
      return { ok: false, error: '读取会话映射失败，请稍后重试。' }
    }
    const mapping = findMapping(all, key as string)
    if (!mapping) return { ok: false, error: '该会话没有可修改的映射。' }
    const bot = sessionBotOf(mapping, parsed, instance.profile.botName)
    if (!requireConfiguredBot) {
      return { ok: true, instance, mapping, parsed, bot }
    }
    if (!bot) return { ok: false, error: '该映射没有目标 Bot，无法修改。' }
    const configured = configuredBots(instance.profile)
    if (!configured.some((name) => name.toLowerCase() === bot.toLowerCase())) {
      return { ok: false, error: '该映射的目标 Bot 已不在当前应用配置中，无法修改。' }
    }
    return { ok: true, instance, mapping, parsed, bot }
  }

  /**
   * True while a turn, queued message, background watch, in-flight async
   * delivery or another switch owns the mapping. The gate lives on the
   * instance so a reconnect (new Bridge) cannot forget an in-flight switch.
   */
  private mappingBusy(instance: AppInstance, key: string): boolean {
    return (
      instance.sessionGate.isSwitching(key) ||
      (instance.bridge?.isSessionBusy(key) ?? false)
    )
  }

  private busySwitchError(): SessionMutationResult {
    return {
      ok: false,
      error: '该会话正在处理消息或等待回复，暂不能切换绑定。请稍后重试。'
    }
  }

  /**
   * The final idleness check and registering "switching" must be one
   * synchronous segment with no await between them. Everything after the gate
   * is acquired is protected from new messages for this key and from a second
   * switch for the same key; callers must release the lease in `finally`.
   */
  private beginMappingSwitch(
    instance: AppInstance,
    key: string
  ): { lease: SessionSwitchLease } | { result: SessionMutationResult } {
    if (!this.isCurrentInstance(instance)) {
      return { result: { ok: false, error: '应用已删除，操作已取消。' } }
    }
    if (this.mappingBusy(instance, key)) return { result: this.busySwitchError() }
    const lease = instance.sessionGate.tryBegin(key)
    if (!lease) return { result: this.busySwitchError() }
    return { lease }
  }

  /** Reads one bot's Orca chats, or null with a sanitized error. */
  private async readMappingChats(
    instance: AppInstance,
    bot: string
  ): Promise<{ ok: true; chats: BotChatView[] } | { ok: false; error: string }> {
    try {
      const chats = await this.cli.listChats(bot)
      if (!this.isCurrentInstance(instance)) {
        return { ok: false, error: '应用已删除，操作已取消。' }
      }
      return { ok: true, chats: Array.isArray(chats) ? chats : [] }
    } catch (error) {
      // A CLI failure can echo an argument or a stored credential; the panel
      // error is sanitized and redacted exactly like the group-list reader.
      const detail = this.redactSecrets(describeError(error))
      return {
        ok: false,
        error: `无法读取 Bot「${sanitizeCliText(bot)}」的 Orca 会话列表：${detail || '请稍后重试。'}`
      }
    }
  }

  /**
   * Every Feishu conversation binding of one app, with a live idleness flag
   * and the mapped Orca chat's current state. Reading the CLI is bounded (one
   * call per distinct bot) and never part of the profile lifecycle FIFO.
   */
  private async listMappings(profileId?: string): Promise<SessionListResult> {
    const instance = this.instanceFor(profileId)
    if (!instance) return { ok: false, error: '目标应用不存在。', sessions: [] }
    let all: Record<string, ChatMapping>
    try {
      all = await instance.mappings.load()
    } catch {
      return { ok: false, error: '读取会话映射失败，请稍后重试。', sessions: [] }
    }
    const primaryBot = instance.profile.botName.trim()
    const allowed = configuredBots(instance.profile).map((name) => name.toLowerCase())
    const configured = (bot: string): boolean =>
      allowed.includes(bot.toLowerCase())
    const decoded = new Map<string, NonNullable<ReturnType<typeof parseMappingKey>>>()
    const bots = new Set<string>()
    for (const key of Object.keys(all)) {
      const parsed = parseMappingKey(key)
      if (!parsed) continue
      decoded.set(key, parsed)
      const bot = sessionBotOf(all[key], parsed, primaryBot)
      // Never read another app's bot or a bot the owner has since removed;
      // those rows stay listed with an `unknown` status and cannot be
      // rebound (resolveMapping applies the same gate).
      if (bot && configured(bot)) bots.add(bot)
    }
    const chatLists = new Map<string, BotChatView[] | null>()
    const errors: string[] = []
    for (const bot of bots) {
      const result = await this.readMappingChats(instance, bot)
      if (result.ok) chatLists.set(bot, result.chats)
      else {
        chatLists.set(bot, null)
        errors.push(result.error)
      }
    }
    if (!this.isCurrentInstance(instance)) {
      return { ok: false, error: '应用已删除，操作已取消。', sessions: [] }
    }
    const sessions: SessionBindingView[] = []
    for (const [key, mapping] of Object.entries(all)) {
      const parsed = decoded.get(key)
      if (!parsed) continue
      const bot = sessionBotOf(mapping, parsed, primaryBot)
      const chats = chatLists.get(bot) ?? null
      let status: SessionChatStatus = 'unknown'
      let title: string | null = null
      let found: BotChatView | null = null
      if (chats) {
        found = chats.find((chat) => chat.id === mapping.orcaChatId) ?? null
        if (!found) status = 'missing'
        else {
          status = found.closed === true ? 'closed' : 'open'
          title = sanitizeCliText(found.title ?? '', 80) || null
        }
      }
      sessions.push(
        this.enrichSessionBinding(
          instance,
          buildSessionBinding({
            key,
            mapping,
            parsed,
            primaryBot,
            busy: this.mappingBusy(instance, key),
            status,
            title
          }),
          found
        )
      )
    }
    const sorted = sortSessions(sessions) as SessionBindingView[]
    return errors.length > 0
      ? { ok: true, sessions: sorted, errors }
      : { ok: true, sessions: sorted }
  }

  private sanitizeBoundedText(raw: unknown, maxLength: number): string | undefined {
    if (typeof raw !== 'string') return undefined
    const cleaned = sanitizeCliText(raw, Number.MAX_SAFE_INTEGER)
    if (!cleaned) return undefined
    if (cleaned.length <= maxLength) return cleaned
    if (maxLength <= 1) return truncateUtf16(cleaned, maxLength)
    return `${truncateUtf16(cleaned, maxLength - 1).trimEnd()}…`
  }

  private sanitizeSessionPreview(raw: unknown): string | undefined {
    if (typeof raw !== 'string') return undefined
    const redactedFirst = this.redactSecrets(raw)
    const cleaned = sanitizeCliText(redactedFirst, Number.MAX_SAFE_INTEGER)
    if (!cleaned) return undefined
    const redacted = this.redactSecrets(cleaned)
    if (redacted.length <= SESSION_PREVIEW_MAX_LENGTH) return redacted
    return `${truncateUtf16(redacted, SESSION_PREVIEW_MAX_LENGTH - 1).trimEnd()}…`
  }

  private enrichSessionBinding(
    instance: AppInstance,
    base: SessionBindingView,
    chat?: BotChatView | null
  ): SessionBindingView {
    const view: SessionBindingView = { ...base }
    if ((view.scope === 'group' || view.scope === 'topic') && !view.chatName) {
      const cached = instance.chatNames.get(view.chatId)
      const backfilled = typeof cached === 'string' ? sanitizeCliText(cached, 120) : ''
      if (backfilled) view.chatName = backfilled
    }
    if (chat) {
      const lastAsked = this.sanitizeSessionPreview(chat.lastAsked)
      const lastSaid = this.sanitizeSessionPreview(chat.lastSaid)
      if (lastAsked) view.lastAsked = lastAsked
      if (lastSaid) view.lastSaid = lastSaid
    }
    return view
  }

  /** The open Orca sessions a binding of this app may be rebound to. */
  private async mappingCandidates(
    profileId: string | undefined,
    key: unknown
  ): Promise<SessionCandidateResult> {
    const resolved = await this.resolveMapping(profileId, key)
    if (!resolved.ok) return { ok: false, error: resolved.error, chats: [] }
    let occupied = new Set<string>()
    try {
      const all = await resolved.instance.mappings.load()
      occupied = new Set(
        Object.entries(all)
          .filter(([otherKey]) => otherKey !== (key as string))
          .map(([, other]) => other.orcaChatId)
      )
    } catch {
      // The backend still enforces uniqueness atomically on write; a failed
      // hint read only means candidates cannot be pre-marked as occupied.
      occupied = new Set()
    }
    const result = await this.readMappingChats(resolved.instance, resolved.bot)
    if (!result.ok) return { ok: false, error: result.error, chats: [] }
    const sessions: SessionCandidateView[] = result.chats
      .filter((chat) => chat.closed !== true && chat.id)
      .map((chat) => ({
        id: chat.id,
        title: sanitizeCliText(chat.title ?? '', 80) || chat.id,
        lastActivityAt:
          typeof chat.lastActivityAt === 'number' && Number.isFinite(chat.lastActivityAt)
            ? chat.lastActivityAt
            : null,
        ...(occupied.has(chat.id) ? { occupied: true } : {})
      }))
    sessions.sort(
      (left, right) =>
        (right.lastActivityAt ?? 0) - (left.lastActivityAt ?? 0) ||
        left.title.localeCompare(right.title)
    )
    return { ok: true, chats: sessions }
  }

  /**
   * Rebinds one idle mapping to an existing, open Orca chat of the same bot.
   * Idleness is re-checked before the write and after every await; a failed
   * storage write leaves the old binding in place because MappingStore only
   * replaces it after a successful write. The store's FIFO keeps concurrent
   * writes for other Feishu sessions intact.
   */
  private async rebindMapping(
    profileId: string | undefined,
    key: unknown,
    targetChatId: unknown
  ): Promise<SessionMutationResult> {
    const resolved = await this.resolveMapping(profileId, key)
    if (!resolved.ok) return { ok: false, error: resolved.error }
    const { instance, mapping, parsed } = resolved
    const mappingKey = key as string
    if (this.mappingBusy(instance, mappingKey)) return this.busySwitchError()
    const target = typeof targetChatId === 'string' ? targetChatId.trim() : ''
    if (!target) return { ok: false, error: '请选择一个目标 Orca 会话。' }
    const listed = await this.readMappingChats(instance, resolved.bot)
    if (!listed.ok) return { ok: false, error: listed.error }
    const found = listed.chats.find((chat) => chat.id === target)
    if (!found || found.closed === true) {
      return { ok: false, error: '目标会话不存在或已关闭，请选择其他会话。' }
    }
    // Atomically re-check idleness and claim the switch gate after the local
    // CLI await. Messages arriving from here on are refused for this key, and
    // a concurrent switch for the same key cannot pass the same gate.
    const begun = this.beginMappingSwitch(instance, mappingKey)
    if ('result' in begun) return begun.result
    const { lease } = begun
    let updatedMapping: ChatMapping | null = null
    try {
      const now = Date.now()
      const scope = mapping.scope
        ? { ...mapping.scope, botName: resolved.bot }
        : undefined
      const written = await instance.mappings.conditionalRebind({
        key: mappingKey,
        expected: mapping,
        expectedBot: resolved.bot,
        targetChatId: target,
        now,
        scope,
        botOf: (current) => sessionBotOf(current, parsed, instance.profile.botName),
        isBotConfigured: (bot) =>
          configuredBots(instance.profile).some(
            (name) => name.toLowerCase() === bot.toLowerCase()
          )
      })
      if (!written.ok) return { ok: false, error: written.error }
      // A delete may have retired the profile while the write was queued; the
      // write itself succeeded, but the panel must not claim a live binding.
      updatedMapping = written.mapping ?? null
      if (this.isCurrentInstance(instance) && updatedMapping) {
        await this.clearOpenRunsForKey(instance, mappingKey)
        // A rebind starts a fresh Orca session, so the next turn reads a full
        // bounded group-context window instead of continuing the old cursor.
        instance.bridge?.resetGroupContextCursor(resolved.parsed.chatId, resolved.bot)
        instance.bridge?.forgetStickyKey(mappingKey)
      }
    } catch (error) {
      this.logEvent('error', 'mapping', `改绑会话失败：${describeError(error)}`, instance.profile.id)
      return { ok: false, error: '保存会话绑定失败，旧绑定已保留。' }
    } finally {
      lease.release()
    }
    if (!this.isCurrentInstance(instance)) {
      return { ok: false, error: '应用已删除，操作已取消。' }
    }
    if (!updatedMapping) return { ok: false, error: '保存会话绑定失败，旧绑定已保留。' }
    void this.syncActiveBindings(instance)
    // Built after releasing the lease so the panel receives the real live
    // busy state (false unless another switch already started).
    return {
      ok: true,
      session: this.enrichSessionBinding(
        instance,
        buildSessionBinding({
          key: mappingKey,
          mapping: updatedMapping,
          parsed,
          primaryBot: instance.profile.botName,
          busy: this.mappingBusy(instance, mappingKey),
          status: 'open',
          title: sanitizeCliText(found.title ?? '', 80) || null
        }),
        found
      )
    }
  }

  /** Resets one idle mapping so the next message starts a new Orca chat. */
  private async resetMappingBinding(
    profileId: string | undefined,
    key: unknown
  ): Promise<SessionMutationResult> {
    // Reset is a safe local delete of this profile's key, so it does not
    // require the mapping's Bot to still be configured (a removed Bot or an
    // empty primary must remain resettable from the panel).
    const resolved = await this.resolveMapping(profileId, key, false)
    if (!resolved.ok) return { ok: false, error: resolved.error }
    const { instance, mapping, parsed, bot } = resolved
    const mappingKey = key as string
    // One synchronous segment: idleness check + claiming the switch gate,
    // immediately after resolveMapping returns.
    const begun = this.beginMappingSwitch(instance, mappingKey)
    if ('result' in begun) return begun.result
    const { lease } = begun
    try {
      const removed = await instance.mappings.removeIfUnchanged(mappingKey, mapping)
      if (!removed.ok) {
        return {
          ok: false,
          error:
            removed.reason === 'changed'
              ? '映射已变化，请刷新后重试。'
              : removed.error
        }
      }
      if (!this.isCurrentInstance(instance)) {
        return { ok: false, error: '应用已删除，操作已取消。' }
      }
      await this.clearOpenRunsForKey(instance, mappingKey)
      // A reset starts a new Orca session on the next message: drop the
      // group-context cursor and any sticky topic cache for this key.
      instance.bridge?.forgetStickyKey(mappingKey)
      if (bot) instance.bridge?.resetGroupContextCursor(parsed.chatId, bot)
      else instance.bridge?.resetGroupContextCursor(parsed.chatId)
      void this.syncActiveBindings(instance)
      return { ok: true }
    } catch (error) {
      this.logEvent('error', 'mapping', `重置会话绑定失败：${describeError(error)}`, instance.profile.id)
      return { ok: false, error: '保存会话绑定失败，旧绑定已保留。' }
    } finally {
      lease.release()
    }
  }

  /**
   * Removes pending recovery rows for a binding that was reset or rebound,
   * including while no channel is connected. Cleanup is best effort so a
   * failed storage write never reports a successful mapping mutation as failed.
   */
  private async clearOpenRunsForKey(instance: AppInstance, key: string): Promise<void> {
    try {
      await instance.openRuns.removeByKey(key)
    } catch (error) {
      this.logEvent(
        'warn',
        'mapping',
        `清理会话待恢复任务失败：${describeError(error)}`,
        instance.profile.id
      )
    }
  }

  private prunePanelSendDedup(instance: AppInstance, now: number): void {
    for (const [key, entry] of instance.panelSendDedup) {
      if (entry.state === 'done' && entry.expiresAt <= now) {
        instance.panelSendDedup.delete(key)
      }
    }
  }

  private evictPanelSendDedupForInsert(instance: AppInstance, now: number): void {
    this.prunePanelSendDedup(instance, now)
    while (instance.panelSendDedup.size >= PANEL_SEND_DEDUP_MAX_ENTRIES) {
      let evicted = false
      for (const [key, entry] of instance.panelSendDedup) {
        if (entry.state === 'done') {
          instance.panelSendDedup.delete(key)
          evicted = true
          break
        }
      }
      if (!evicted) {
        const oldest = instance.panelSendDedup.keys().next()
        if (oldest.done) break
        instance.panelSendDedup.delete(oldest.value)
      }
    }
  }

  private rememberPanelSendDedup(
    instance: AppInstance,
    requestId: string,
    now: number,
    result: ActionResult
  ): void {
    instance.panelSendDedup.delete(requestId)
    this.evictPanelSendDedupForInsert(instance, now)
    instance.panelSendDedup.set(requestId, {
      state: 'done',
      expiresAt: now + PANEL_SEND_DEDUP_TTL_MS,
      result
    })
  }

  private prunePanelSendContentDedup(instance: AppInstance, now: number): void {
    for (const [key, entry] of instance.panelSendContentDedup) {
      if (entry.expiresAt <= now) instance.panelSendContentDedup.delete(key)
    }
  }

  private evictPanelSendContentDedupForInsert(instance: AppInstance, now: number): void {
    this.prunePanelSendContentDedup(instance, now)
    while (instance.panelSendContentDedup.size >= PANEL_SEND_CONTENT_DEDUP_MAX_ENTRIES) {
      const oldest = instance.panelSendContentDedup.keys().next()
      if (oldest.done) break
      instance.panelSendContentDedup.delete(oldest.value)
    }
  }

  private rememberPanelSendContentDedup(
    instance: AppInstance,
    contentKey: string,
    now: number,
    result: ActionResult
  ): void {
    instance.panelSendContentDedup.delete(contentKey)
    this.evictPanelSendContentDedupForInsert(instance, now)
    instance.panelSendContentDedup.set(contentKey, {
      expiresAt: now + PANEL_SEND_DEDUP_TTL_MS,
      result
    })
  }

  private describePanelSendError(error: unknown, rejectionCode?: string): string {
    const rawCode = (error as { code?: unknown } | null | undefined)?.code
    const code =
      typeof rawCode === 'string' || typeof rawCode === 'number' ? rawCode : rejectionCode
    if (code === 'permission_denied' || code === 403 || code === 99991672) {
      return '发送消息失败：应用缺少发送消息权限，请检查开发者后台配置。'
    }
    if (code === 'rate_limited' || code === 429) {
      return '发送消息失败：请求过于频繁，请稍后重试。'
    }
    if (code === 'format_error') {
      return '发送消息失败：消息未发送（原因：format_error），请检查消息格式、目标会话或话题、应用权限与群成员状态后重试。'
    }
    if (code === 'target_revoked') {
      return '发送消息失败：消息未发送（原因：target_revoked），目标消息已撤回或不存在，请刷新后重试。'
    }
    if (code === 'not_connected' || code === 'send_timeout') {
      return '发送消息失败：网络或长连接暂时不可用，消息可能已发送，请先核对飞书会话；60 秒内不会重复发送相同内容。'
    }
    return '发送消息失败：发送结果不确定，消息可能已发送，请先核对飞书会话；60 秒内不会重复发送相同内容。'
  }

  /**
   * Uses the bound app's reply mode. Deduplicate the entire request, including
   * partial delivery, without retaining message bodies or SDK errors.
   */
  private async sendToMapping(
    profileId: string | undefined,
    key: unknown,
    text: unknown,
    clientRequestId: unknown
  ): Promise<ActionResult> {
    const instance = this.instanceFor(profileId)
    if (!instance || !this.isCurrentInstance(instance)) {
      return { ok: false, error: '目标应用不存在。' }
    }
    const channel = instance.channel
    if (!channel || instance.state !== 'connected' || !this.isCurrentChannel(instance, channel)) {
      return { ok: false, error: '应用尚未连接，请先连接后再发送消息。' }
    }
    if (typeof text !== 'string') {
      return { ok: false, error: '消息内容不能为空。' }
    }
    const cleaned = normalizeDirectSendText(text)
    if (!cleaned) {
      return { ok: false, error: '消息内容不能为空。' }
    }
    if (cleaned.length > MAX_DIRECT_SEND_LENGTH) {
      return { ok: false, error: `消息内容不能超过 ${MAX_DIRECT_SEND_LENGTH} 个字符。` }
    }
    const resolved = await this.resolveMapping(profileId, key, false)
    if (!resolved.ok) return { ok: false, error: resolved.error }
    if (
      resolved.instance !== instance ||
      !this.isCurrentChannel(instance, channel) ||
      instance.state !== 'connected'
    ) {
      return { ok: false, error: '应用已断开或已删除。' }
    }

    const nowFn = runtimeOverrides.now ?? Date.now
    const now = nowFn()
    const rawReqId = typeof clientRequestId === 'string' ? clientRequestId.trim() : ''
    const rawDedupeId = rawReqId ? rawReqId.slice(0, PANEL_SEND_CLIENT_ID_MAX_LENGTH) : ''
    // Namespace by the validated session key within this profile's instance:
    // different session keys in the same profile may legitimately use the same
    // panel-generated request id without colliding (dedup is per profile).
    const dedupeId = rawDedupeId ? `${key as string}\u0000${rawDedupeId}` : ''
    if (dedupeId) {
      this.prunePanelSendDedup(instance, now)
      const existing = instance.panelSendDedup.get(dedupeId)
      if (existing) {
        if (existing.state === 'inflight') return existing.promise
        if (existing.expiresAt > now) return existing.result
        instance.panelSendDedup.delete(dedupeId)
      }
    }

    const chatId = resolved.parsed.chatId
    const threadKey = (resolved.parsed.threadKey || resolved.mapping.scope?.threadKey || '').trim()
    const contentKey = panelSendContentKey(
      instance.profile.id,
      key as string,
      chatId,
      threadKey,
      cleaned
    )
    this.prunePanelSendContentDedup(instance, now)
    const protectedContent = instance.panelSendContentDedup.get(contentKey)
    if (protectedContent) {
      if (protectedContent.expiresAt > now) return protectedContent.result
      instance.panelSendContentDedup.delete(contentKey)
    }
    const scope = threadKey
      ? 'topic'
      : resolved.mapping.scope?.chatType === 'p2p'
        ? 'dm'
        : resolved.mapping.scope?.chatType === 'group'
          ? 'group'
          : 'unknown'

    let promiseRef: Promise<ActionResult> | null = null
    const sendPromise = Promise.resolve().then(async (): Promise<ActionResult> => {
      let sent = 0
      let failure: unknown
      let rejectionCode: string | undefined
      let result: ActionResult | undefined
      try {
        const disconnected = () =>
          !this.isCurrentChannel(instance, channel) || instance.state !== 'connected'
        if (disconnected()) return { ok: false, error: '应用已断开或已删除。' }

        // Keep delivery local to this request. Delivery's logger only emits
        // fixed fallback text plus reason codes, never SDK error bodies.
        const delivery = new Delivery(
          {
            send: async (target, input, options) => {
              try {
                const receipt = await channel.send(target, input, options)
                sent += 1
                return receipt
              } catch (error) {
                // A timeout may already have posted the card. Only an explicit
                // rejection of the format or thread permits a second attempt.
                const code = (error as { code?: unknown } | null)?.code
                if (
                  code === 'format_error' ||
                  code === 'target_revoked' ||
                  code === 'permission_denied'
                ) {
                  rejectionCode = code
                }
                failure = error ?? new Error('Send failed')
                throw error
              }
            }
          },
          {
            isStopped: () => disconnected(),
            retryThreadFormatError: true,
            log: (message, level) =>
              this.logEvent(level ?? 'warn', 'mapping', message, instance.profile.id)
          }
        )
        const delivered = await delivery.sendReply(chatId, cleaned, {
          mode: instance.profile.replyCardMode,
          replyTo: threadKey || undefined,
          replyInThread: Boolean(threadKey)
        })
        if (!delivered) throw failure ?? new Error('Delivery incomplete')
        result = { ok: true }
        this.logEvent(
          'info',
          'mapping',
          `面板直发消息成功（范围：${scope}，长度：${cleaned.length}）`,
          instance.profile.id
        )
        return result
      } catch (error) {
        this.logEvent(
          'error',
          'mapping',
          `面板直发消息失败（范围：${scope}，长度：${cleaned.length}）`,
          instance.profile.id
        )
        result = {
          ok: false,
          partial: sent > 0,
          ...(sent === 0 && isUncertainPanelSendFailure(error) ? { uncertain: true } : {}),
          error: sent > 0
            ? '仅部分消息已发送，请先检查目标会话，再补发缺失内容。'
            : this.describePanelSendError(error, rejectionCode)
        }
        return result
      } finally {
        const completionNow = nowFn()
        const current =
          this.isCurrentInstance(instance) &&
          instance.state === 'connected' &&
          this.isCurrentChannel(instance, channel)
        const inflight =
          dedupeId && promiseRef
            ? instance.panelSendDedup.get(dedupeId)
            : undefined
        const ownsInflight =
          inflight?.state === 'inflight' && inflight.promise === promiseRef
        if (ownsInflight) instance.panelSendDedup.delete(dedupeId)

        if (result?.ok) {
          instance.panelSendContentDedup.delete(contentKey)
          if (dedupeId && current) {
            this.rememberPanelSendDedup(instance, dedupeId, completionNow, result)
          }
        } else if (result && (result.partial === true || result.uncertain === true)) {
          if (current) {
            this.rememberPanelSendContentDedup(
              instance,
              contentKey,
              completionNow,
              result
            )
            if (dedupeId) {
              this.rememberPanelSendDedup(instance, dedupeId, completionNow, result)
            }
          }
        }
      }
    })
    promiseRef = sendPromise
    if (dedupeId) {
      this.evictPanelSendDedupForInsert(instance, now)
      instance.panelSendDedup.set(dedupeId, { state: 'inflight', promise: sendPromise })
    }
    return sendPromise
  }

  /**
   * The panel's "从已加入群中选择" source. Prefers paginated `rawClient.im.v1.chat.list`
   * (with `channel.listChats` fallback) to read `{ chat_id, name, avatar, description }`,
   * downloads avatars under the SSRF/DNS/magic-bytes guard into `avatarDataUri`
   * (never exposing raw external URLs), and sanitizes/truncates descriptions.
   */
  private async listChats(profileId?: string): Promise<ChatListResult> {
    const instance = this.instanceFor(profileId)
    if (!instance) return { ok: false, error: '目标应用不存在。', chats: [] }
    const channel = instance.channel
    if (!channel || instance.state !== 'connected') {
      return { ok: false, error: '应用尚未连接，请先连接后再选择群。', chats: [] }
    }
    try {
      const seen = new Set<string>()
      const out: ChatSummaryView[] = []
      const avatarUrls = new Map<string, string>()

      const rawList = channel.rawClient?.im?.v1?.chat?.list
      if (typeof rawList === 'function') {
        let pageToken: string | undefined
        for (let page = 0; page < 10; page += 1) {
          const response = await rawList.call(channel.rawClient.im.v1.chat, {
            params: {
              page_size: 100,
              ...(pageToken ? { page_token: pageToken } : {})
            }
          })
          if (!this.isCurrentChannel(instance, channel)) {
            return { ok: false, error: '应用已断开或已删除。', chats: [] }
          }
          const raw = response as
            | {
                code?: unknown
                msg?: unknown
                data?: {
                  code?: unknown
                  msg?: unknown
                  items?: Array<{
                    chat_id?: unknown
                    name?: unknown
                    avatar?: unknown
                    description?: unknown
                  }>
                  has_more?: unknown
                  page_token?: unknown
                }
              }
            | null
            | undefined
          const code = raw?.code ?? raw?.data?.code
          if (typeof code === 'number' && code !== 0) {
            const msg =
              typeof raw?.msg === 'string'
                ? raw.msg
                : typeof raw?.data?.msg === 'string'
                  ? raw.data.msg
                  : `飞书返回错误码 ${code}`
            const err = Object.assign(new Error(msg), {
              code:
                code === 99991672
                  ? 'permission_denied'
                  : code === 99991400
                    ? 'rate_limited'
                    : code
            })
            throw err
          }
          for (const item of raw?.data?.items ?? []) {
            const id = typeof item?.chat_id === 'string' ? item.chat_id.trim() : ''
            if (!id || seen.has(id)) continue
            seen.add(id)
            const name =
              typeof item.name === 'string' ? sanitizeCliText(item.name, 120) : ''
            if (name) this.rememberChatName(instance, id, name)
            const description = this.sanitizeBoundedText(
              item.description,
              CHAT_DESCRIPTION_MAX_LENGTH
            )
            const avatar = typeof item.avatar === 'string' ? item.avatar.trim() : ''
            if (avatar) avatarUrls.set(id, avatar)
            out.push({
              id,
              ...(name ? { name } : {}),
              ...(description ? { description } : {})
            })
          }
          const hasMore = raw?.data?.has_more === true
          const nextToken =
            typeof raw?.data?.page_token === 'string' ? raw.data.page_token.trim() : ''
          if (!hasMore || !nextToken || nextToken === pageToken) break
          pageToken = nextToken
        }
      } else {
        const chats = await channel.listChats({ pageSize: 100, maxPages: 10 })
        if (!this.isCurrentChannel(instance, channel)) {
          return { ok: false, error: '应用已断开或已删除。', chats: [] }
        }
        for (const chat of chats ?? []) {
          const id = typeof chat?.id === 'string' ? chat.id.trim() : ''
          if (!id || seen.has(id)) continue
          seen.add(id)
          const name =
            typeof chat.name === 'string' ? sanitizeCliText(chat.name, 120) : ''
          if (name) this.rememberChatName(instance, id, name)
          out.push(name ? { id, name } : { id })
        }
      }

      // Named groups first, then by name and id, so an unnamed group never
      // sorts ahead of a real name.
      out.sort((left, right) => {
        const leftName = left.name ?? ''
        const rightName = right.name ?? ''
        if (leftName && !rightName) return -1
        if (!leftName && rightName) return 1
        return leftName.localeCompare(rightName) || left.id.localeCompare(right.id)
      })

      if (avatarUrls.size > 0) {
        const avatarItems = out
          .map((chat) => ({ id: chat.id, avatarUrl: avatarUrls.get(chat.id) }))
          .filter((item): item is { id: string; avatarUrl: string } => Boolean(item.avatarUrl))
        const avatarDeps = runtimeOverrides.avatar ?? {}
        const fetched = await fetchChatAvatars(avatarItems, {
          ...avatarDeps,
          cache: instance.chatAvatars,
          now: avatarDeps.now ?? runtimeOverrides.now ?? Date.now,
          isCancelled: () => !this.isCurrentChannel(instance, channel)
        })
        if (!this.isCurrentChannel(instance, channel)) {
          return { ok: false, error: '应用已断开或已删除。', chats: [] }
        }
        for (const chat of out) {
          const dataUri = fetched.get(chat.id)
          if (dataUri) chat.avatarDataUri = dataUri
        }
      }

      return { ok: true, chats: out }
    } catch (error) {
      return {
        ok: false,
        error: describeChatListError(error, this.redactedSecrets),
        chats: []
      }
    }
  }

  /** Reconnects one named profile, or every enabled profile when none is named. */
  private async connect(profileId?: string): Promise<ActionResult> {
    if (profileId) {
      const instance = this.instanceFor(profileId)
      return instance ? this.connectInstance(instance) : { ok: false, error: '目标应用不存在。' }
    }
    // A single profile keeps v0.3.2 behavior exactly, including its errors.
    if (this.apps.length === 1) {
      const instance = this.instances.get(this.apps[0].id)
      return instance ? this.connectInstance(instance) : { ok: false, error: '连接失败。' }
    }
    // Only apps that can actually connect are targeted: an enabled app with an
    // App ID and a stored secret. A new, unconfigured app must not be marked as
    // an error by a batch reconnect.
    const targets = this.apps
      .filter(
        (app) =>
          app.enabled &&
          app.appId.trim() !== '' &&
          this.instances.get(app.id)?.hasSecret === true
      )
      .map((app) => this.instances.get(app.id))
      .filter((instance): instance is AppInstance => instance !== undefined)
    if (targets.length === 0) return { ok: false, error: '没有可连接的应用。' }
    const results = await Promise.all(targets.map((instance) => this.connectInstance(instance)))
    const failure = results.find((result) => !result.ok)
    return failure ?? { ok: true }
  }

  private connectInstance(instance: AppInstance): Promise<ActionResult> {
    const run = async (): Promise<ActionResult> => {
      if (!this.isCurrentInstance(instance)) {
        return { ok: false, error: '目标应用不存在。' }
      }
      // A disabled profile never keeps a long connection; match the panel text
      // instead of opening one and only failing later.
      if (!instance.profile.enabled) {
        return { ok: false, error: '该应用已停用，请先启用后再连接。' }
      }
      if (this.disposed) return { ok: false, error: '插件正在停止。' }
      this.setInstanceState(instance, 'connecting')
      instance.recoveredRuns = undefined
      try {
        await this.flushPresenceHolds(instance)
      } catch (error) {
        this.logEvent('warn', 'items', `连接切换前补发暂缓决策卡失败：${describeError(error)}`, instance.profile.id)
      }
      this.selfCheck.clear(instance.profile.id)
      instance.bridge?.stop()
      instance.bridge = null
      instance.chatNames.clear()
      instance.chatAvatars.clear()
      await this.closeChannel(instance)
      if (!this.isCurrentInstance(instance)) {
        return { ok: false, error: '应用已删除，连接已取消。' }
      }

      const profile = instance.profile
      const appId = profile.appId.trim()
      let secret = ''
      try {
        secret = (await this.orca.secrets.get(secretKeyForProfile(profile.id))) ?? ''
        if (secret) this.redactedSecrets.add(secret)
      } catch (error) {
        this.logEvent('error', 'secrets', `读取密钥失败：${describeError(error)}`, profile.id)
        return this.connectFailed(instance, '无法读取已保存的 App Secret。')
      }
      if (!this.isCurrentInstance(instance)) {
        return { ok: false, error: '应用已删除，连接已取消。' }
      }
      if (!appId) return this.connectFailed(instance, '请填写 App ID。')
      if (!secret) return this.connectFailed(instance, '请先保存 App Secret。')

      let cli: OrcaCli
      try {
        cli = this.cli
      } catch (error) {
        return this.connectFailed(instance, describeError(error))
      }

      let channel: LarkChannel | null = null
      try {
        const channelOptions: Parameters<typeof createLarkChannel>[0] = {
          appId,
          appSecret: secret,
          // `createLarkChannel` takes the Domain enum; `registerApp` takes a
          // host string. Do not mix the two shapes up.
          domain: profile.domain === 'lark' ? Domain.Lark : Domain.Feishu,
          transport: 'websocket',
          source: 'orca-feishu-bridge',
          resolveSenderNames: true,
          // The bridge applies its own allowlists. requireMention drops group
          // messages without a direct @bot before they reach us, including
          // @all-only ones. respondToMentionAll must stay true: turning it off
          // would also drop @all + @bot, so that combination reaches policy,
          // which refuses @all-only explicitly and allows a direct @bot.
          policy: {
            dmMode: 'open',
            // v1.0 B2: the SDK must let un-mentioned topic replies through when
            // sticky topics are on; policy then refuses every non-sticky use.
            requireMention: !isGroupThreadStickyEnabled(profile),
            respondToMentionAll: true
          },
          // The SDK defaults to a 600 ms debounce and merges a burst into one
          // NormalizedMessage that keeps only the last messageId. Every resource
          // would then be downloaded with the wrong id. Keep the SDK's dedup and
          // per-chat serialization, but disable only message/media batching so
          // each attachment keeps its own source id.
          safety: {
            batch: {
              text: { delayMs: 0 },
              media: { delayMs: 0 }
            }
          },
          // SDK retry treats unknown/5xx/network errors as retryable, which can
          // duplicate a message whose response was lost. Delivery owns the
          // bounded rate-limit-only retry instead.
          outbound: { textChunkLimit: 5000, retry: { maxAttempts: 1 } },
          // The SDK logs the raw AxiosError on a failed tenant_access_token
          // request, including the request body with app_secret. Redact it
          // structurally, and ask for LoggerLevel.fatal (0) as well; the SDK's
          // inner Client falls back to info for 0, so the logger still matters.
          logger: createRedactingLogger({ secrets: [secret, ...this.redactedSecrets] }),
          loggerLevel: 0 as never
        }
        channel = (runtimeOverrides.channelFactory ?? createLarkChannel)(channelOptions)
        this.attachChannelHandlers(instance, channel)
        await channel.connect()
        // The delete may have committed while `connect` waited. Never install
        // the late channel/Bridge or mark the retired object connected.
        if (!this.isCurrentInstance(instance)) {
          await this.closeLateChannel(instance, channel)
          return { ok: false, error: '应用已删除，连接已取消。' }
        }
        if (this.disposed) {
          // The plugin stopped while we were connecting.
          await this.closeLateChannel(instance, channel)
          return { ok: false, error: '插件正在停止。' }
        }
      } catch (error) {
        if (!this.isCurrentInstance(instance)) {
          if (channel) await this.closeLateChannel(instance, channel)
          return { ok: false, error: '应用已删除，连接已取消。' }
        }
        if (channel) await this.closeLateChannel(instance, channel)
        return this.connectFailed(instance, describeError(error))
      }

      // Last synchronous identity check before the commit point. There is no
      // await between this check and the channel/Bridge/connected assignment.
      if (!this.isCurrentInstance(instance)) {
        await this.closeLateChannel(instance, channel)
        return { ok: false, error: '应用已删除，连接已取消。' }
      }
      instance.channel = channel
      // New connection generation: work started for the previous channel (or
      // for an earlier attempt on this attempt's channel) is now stale.
      instance.connectionEpoch += 1
      instance.urgentUnavailable = false
      instance.urgentCards.clear()
      instance.urgentAttempted.clear()
      instance.connectedAppId = appId
      const port: ChannelPort = {
        send: (chatId, input, options) => channel!.send(chatId, input, options),
        updateCard: (messageId, card) => channel!.updateCard(messageId, card),
        recallMessage: (messageId) => channel!.recallMessage(messageId),
        addReaction: (messageId, emoji) => channel!.addReaction(messageId, emoji),
        // Remove by the exact reaction id returned from addReaction. The
        // `removeReactionByEmoji` helper lists reactions first, which needs a
        // read scope the QR flow deliberately does not request.
        removeReaction: async (messageId, reactionId) => {
          await channel!.removeReaction(messageId, reactionId)
        },
        // Read-only doc reading uses the two existing tenant-authorized
        // endpoints through this raw client; no extra scope is requested.
        rawClient: channel!.rawClient,
        ...(typeof channel!.createCard === 'function'
          ? { createCard: (cardJson: object) => channel!.createCard(cardJson) }
          : {}),
        ...(typeof channel!.updateCardById === 'function'
          ? {
              updateCardById: (cardId: string, cardJson: object, sequence: number) =>
                channel!.updateCardById(cardId, cardJson, sequence)
            }
          : {})
      }
      // Capture this connection generation for the tools created below. The
      // same instance is reused across reconnects, so checking only
      // `instance.channel !== null` would let an older channel's expansion run
      // against the new one.
      const connectionEpoch = instance.connectionEpoch
      instance.bridge = new Bridge({
        gateway: cli,
        channel: port,
        mappings: instance.mappings,
        switchGate: instance.sessionGate,
        options: runtimeOverrides.bridgeOptions,
        getConfig: () => instance.profile,
        log: (message, level = 'info') =>
          this.logEvent(level, 'bridge', message, instance.profile.id),
        observer: {
          admitted: () => {
            instance.observability.metrics.recordMessage()
            this.postStatus()
          },
          taskStarted: (input) => {
            try {
              const handle = instance.observability.metrics.startTask({
                id: input.messageId,
                scope: input.scope,
                botName: input.botName,
                commandKind: input.commandKind,
                foreground: input.foreground
              })
              return {
                finish: (outcome) => {
                  handle.finish(outcome)
                  this.postStatus()
                },
                setForeground: (foreground) => {
                  handle.setForeground?.(foreground)
                  this.postStatus()
                }
              }
            } catch {
              return undefined
            }
          },
          mappingChanged: () => {
            void this.syncActiveBindings(instance)
          },
          asyncWatchChanged: () => this.postStatus()
        },
        onRefused: (refused) => this.recordRefused(instance, refused),
        onDiscoveredGroup: (input) => this.recordDiscoveredGroup(instance, input),
        // Second gate next to `bridge.stop()`: a delete/retire that commits
        // while a turn is awaiting a mapping/handoff/poll stops every later
        // outbound side effect even if the stop call was missed.
        isActive: () => this.isCurrentInstance(instance),
        dedup: instance.dedup,
        references: new ReferenceExpander(
          { fetchRawMessage: (messageId) => channel!.fetchRawMessage(messageId) },
          undefined,
          {
            isOwnMessage: (messageId) => instance.ownMessages.has(messageId),
            // The expander issues independent platform reads; a disconnect,
            // reconnect or delete must stop it before the next one. This must
            // prove the exact instance AND connection generation, not merely
            // that some channel still exists.
            isActive: () =>
              this.isCurrentInstance(instance) &&
              instance.channel === channel &&
              instance.connectionEpoch === connectionEpoch
          }
        ),
        // Opt-in recent group history. `im.message.list` needs the manually
        // granted `im:message.group_msg` scope; a missing scope or any API
        // failure rejects and the bridge continues without context.
        groupHistory: {
          fetchRecent: async (chatId, limit) => {
            const live = instance.channel
            if (!live || !this.isCurrentChannel(instance, live)) {
              throw new Error('应用未连接。')
            }
            // One bounded page, never paginated: at most 50 items.
            const pageSize = Math.max(1, Math.min(50, Math.trunc(limit)))
            const response = await live.rawClient.im.v1.message.list({
              params: {
                container_id_type: 'chat',
                container_id: chatId,
                sort_type: 'ByCreateTimeDesc',
                page_size: pageSize,
                card_msg_content_type: 'user_card_content'
              }
            })
            // A disconnect/delete/reconnect while the request was in flight
            // must not let a late response join this or an old instance's body.
            if (!this.isCurrentChannel(instance, live)) {
              throw new Error('应用已断开或已删除。')
            }
            const raw = response as
              | { code?: unknown; msg?: unknown; data?: { code?: unknown; items?: unknown } }
              | null
              | undefined
            const code = raw?.code ?? raw?.data?.code
            if (typeof code === 'number' && code !== 0) {
              // Distinguish a business failure cheaply without logging raw
              // response text; the caller degrades to "no context".
              this.logEvent(
                'warn',
                'bridge',
                `群聊近期上下文读取失败：飞书返回错误码 ${code}`,
                instance.profile.id
              )
              throw new Error('群聊近期上下文读取失败。')
            }
            const items = raw?.data?.items
            if (!Array.isArray(items)) {
              // A 2xx response without a message list is a read failure, not an
              // empty history: degrade through loadGroupContext's failed path
              // and log only this generic reason (never the raw response).
              this.logEvent(
                'warn',
                'bridge',
                '群聊近期上下文读取失败：响应缺少消息列表。',
                instance.profile.id
              )
              throw new Error('群聊近期上下文读取失败。')
            }
            return items as RawReferenceItem[]
          }
        } satisfies GroupHistorySource,
        items: {
          listItems: (bot, options) => cli.listItems(bot, options),
          showItem: (itemNumber) => cli.showItem(itemNumber),
          cardFor: (messageId) => instance.decisionCards.get(messageId),
          answerFromCard: (messageId, text) => instance.itemAnswers.answerFromCard(messageId, text),
          answerByNumber: (itemNumber, text) => instance.itemAnswers.answerByNumber(itemNumber, text)
        },
        ownMessages: instance.ownMessages,
        media: instance.media,
        outboundImages: this.outboundImages,
        outboundFiles: this.outboundFiles,
        onPair: (message) => this.attemptPair(instance, message),
        openRuns: instance.openRuns,
        deliveredRefs: instance.deliveredRefs,
        profileId: instance.profile.id,
        usage: () => this.usageCounters(instance),
        ...(runtimeOverrides.now ? { now: runtimeOverrides.now } : {})
      })
      this.setInstanceState(instance, 'connected')
      await this.recoverOpenRuns(instance, channel)
      if (
        this.disposed ||
        !this.isCurrentInstance(instance) ||
        instance.channel !== channel ||
        instance.bridge === null
      ) {
        return { ok: false, error: '连接已取消。' }
      }
      // Seed the cached binding count for the freshly connected profile and
      // start the async avatar sync. QR authorization persists credentials and
      // then calls `connect()`, so the scan flow reuses this same trigger.
      void this.syncActiveBindings(instance)
      this.triggerAvatarRefresh(instance)
      return { ok: true }
    }

    const next = instance.connectChain.then(run, run)
    instance.connectChain = next.catch(() => ({ ok: false, error: '连接失败。' }))
    return next
  }

  /**
   * Re-registers unexpired pending runs after startup connect or an SDK
   * reconnect. Gated on plugin disposal, exact instance/channel identity and
   * the bridge still belonging to this instance so a late recovery can never
   * install a watch on a retired or replaced connection.
   */
  private async recoverOpenRuns(
    instance: AppInstance,
    expectedChannel?: LarkChannel,
    accumulate = false
  ): Promise<number> {
    if (this.disposed || instance.retired || !this.isCurrentInstance(instance)) return 0
    const bridge = instance.bridge
    if (!bridge) return 0
    if (
      expectedChannel &&
      (!this.isCurrentChannel(instance, expectedChannel) || instance.channel !== expectedChannel)
    ) {
      return 0
    }
    if (!instance.profile.enabled) return 0
    let recovered = 0
    try {
      recovered = await bridge.recoverOpenRuns()
    } catch {
      recovered = 0
    }
    if (
      this.disposed ||
      instance.retired ||
      !this.isCurrentInstance(instance) ||
      instance.bridge !== bridge
    ) {
      return 0
    }
    if (expectedChannel && instance.channel !== expectedChannel) return 0
    const nextRecovered = accumulate
      ? recovered > 0
        ? (instance.recoveredRuns ?? 0) + recovered
        : instance.recoveredRuns
      : recovered
    const changed = instance.recoveredRuns !== nextRecovered
    instance.recoveredRuns = nextRecovered
    if (recovered > 0) {
      this.logEvent('info', 'bridge', `已恢复 ${recovered} 个待回推任务。`, instance.profile.id)
    }
    if (changed) this.postStatus()
    return recovered
  }

  private async disconnect(profileId?: string): Promise<ActionResult> {
    if (profileId) {
      const instance = this.instanceFor(profileId)
      if (!instance) return { ok: false, error: '目标应用不存在。' }
      return this.disconnectInstance(instance)
    }
    const results = await Promise.all(
      [...this.instances.values()].map((instance) => this.disconnectInstance(instance))
    )
    return results.find((result) => !result.ok) ?? { ok: true }
  }

  private disconnectInstance(instance: AppInstance): Promise<ActionResult> {
    const run = async (): Promise<ActionResult> => {
      let failure: string | null = instance.cleanupFailure
      instance.cleanupFailure = null
      try {
        await this.flushPresenceHolds(instance)
      } catch (error) {
        this.logEvent('warn', 'items', `断开前补发暂缓决策卡失败：${describeError(error)}`, instance.profile.id)
      }
      try {
        instance.bridge?.stop()
      } catch (error) {
        this.logEvent('error', 'bridge', `停止 Bridge 失败：${describeError(error)}`, instance.profile.id)
        failure ??= '停止 Bridge 失败。'
      }
      instance.bridge = null
      instance.urgentCards.clear()
      instance.urgentAttempted.clear()
      instance.ownMessages.clear()
      instance.chatAvatars.clear()
      instance.panelSendDedup.clear()
      instance.panelSendContentDedup.clear()
      this.selfCheck.clear(instance.profile.id)
      // A Needs-you count belongs to the live connection; never leave a stale
      // number in the Trust Strip after disconnecting.
      instance.pendingItemsCount = undefined
      instance.recoveredRuns = undefined
      const closeError = await this.closeChannel(instance)
      if (closeError) failure ??= closeError
      // Downloaded images outlive one turn but never a connection: drop this
      // profile's cache so a reconnect starts from an empty directory. Never
      // delete the shared directory when a new instance with the same id has
      // already replaced this one.
      const replacement = this.instances.get(instance.profile.id)
      if (!replacement || replacement === instance) {
        await instance.media.cleanup()
      }
      this.setInstanceState(instance, 'disconnected')
      return failure ? { ok: false, error: failure } : { ok: true }
    }
    const next = instance.connectChain.then(run, run)
    instance.connectChain = next.catch(() => ({ ok: false, error: '断开失败。' }))
    return next
  }

  /**
   * Closes a channel that was created but never installed because its instance
   * was retired first. A failure is recorded on the instance so the delete
   * teardown can report an incomplete cleanup instead of a clean success.
   */
  private async closeLateChannel(instance: AppInstance, channel: LarkChannel): Promise<void> {
    try {
      await channel.disconnect()
    } catch (error) {
      const message =
        this.redactSecrets(sanitizeCliText(describeError(error))) || '断开连接失败。'
      this.logEvent('error', 'bridge', `断开迟到的连接失败：${message}`, instance.profile.id)
      instance.cleanupFailure ??= message
    }
  }

  /** Returns a sanitized error when the channel could not be closed. */
  private async closeChannel(instance: AppInstance): Promise<string | null> {
    const channel = instance.channel
    instance.channel = null
    // Synchronously close this generation before the first await: an expansion
    // or download parked on the old channel can never be considered current
    // while the close handshake is still running.
    instance.connectionEpoch += 1
    if (!channel) return null
    try {
      await channel.disconnect()
      return null
    } catch (error) {
      this.logEvent('error', 'bridge', `断开连接失败：${describeError(error)}`, instance.profile.id)
      return this.redactSecrets(sanitizeCliText(describeError(error))) || '断开连接失败。'
    }
  }

  private connectFailed(instance: AppInstance, error: string): ActionResult {
    if (!this.isCurrentInstance(instance)) {
      return { ok: false, error: '应用已删除，连接已取消。' }
    }
    const message = this.redactSecrets(sanitizeCliText(error)) || '连接失败。'
    this.setInstanceState(instance, 'error', message)
    return { ok: false, error: message }
  }

  private attachChannelHandlers(instance: AppInstance, channel: LarkChannel): void {
    channel.on('message', (message) => this.onMessage(instance, channel, message))
    channel.on('error', (error) => {
      if (this.disposed || !this.isCurrentInstance(instance)) return
      this.setInstanceState(
        instance,
        'error',
        sanitizeCliText(error.message) || 'Feishu 连接错误。'
      )
    })
    // Card buttons are the WebSocket half of the decision loop. The handler
    // returns a toast so Feishu gives the clicking owner immediate feedback.
    channel.on('cardAction', (event) => {
      if (!this.isCurrentInstance(instance)) return
      return this.onCardAction(instance, event)
    })
    channel.on('reconnecting', () => {
      if (this.disposed || !this.isCurrentInstance(instance)) return
      // The SDK owns reconnection; never open a second channel here.
      this.setInstanceState(instance, 'connecting')
    })
    channel.on('reconnected', () => {
      if (this.disposed || !this.isCurrentInstance(instance)) return
      instance.urgentUnavailable = false
      this.setInstanceState(instance, 'connected')
      // Reconnected channel gets a fresh avatar sync; the epoch gate discards
      // any refresh started on the previous connection.
      this.triggerAvatarRefresh(instance)
      void this.recoverOpenRuns(instance, channel, true).catch(() => {})
    })
    // Message recall arrives as a raw IM event, not a normalized message.
    // The handler is defensive and never lets a malformed/foreign event throw
    // into the SDK dispatcher; the bridge logs only sanitized metadata.
    if (typeof channel.onRawEvent === 'function') {
      channel.onRawEvent('im.message.recalled_v1', (payload: unknown) => {
        this.onRecallEvent(instance, channel, payload)
      })
    }
  }

  /**
   * Handles one `im.message.recalled_v1` raw payload for the exact current
   * instance and channel generation. A late event from a retired instance,
   * a replaced channel or before connect commits is ignored; every exception
   * is swallowed and logged without the payload or message body.
   */
  private onRecallEvent(
    instance: AppInstance,
    channel: LarkChannel,
    payload: unknown
  ): void {
    try {
      if (this.disposed || instance.retired) return
      if (!this.isCurrentInstance(instance)) return
      // Connection-generation gate: only the channel installed on this
      // instance may deliver events. An old channel closed by a reconnect or
      // a pre-commit channel fails this check.
      if (instance.channel !== channel) return
      const bridge = instance.bridge
      if (!bridge) return
      const recall = parseRecallPayload(payload)
      if (!recall) return
      void bridge.handleRecall(recall.messageId, recall.chatId).catch((error) => {
        this.logEvent(
          'warn',
          'bridge',
          `处理消息撤回失败：${describeError(error)}`,
          instance.profile.id
        )
      })
    } catch (error) {
      this.logEvent(
        'warn',
        'bridge',
        `处理消息撤回异常：${describeError(error)}`,
        instance.profile.id
      )
    }
  }

  private onMessage(
    instance: AppInstance,
    channel: LarkChannel,
    message: NormalizedMessage
  ): void {
    if (this.disposed || instance.retired || !instance.bridge) return
    if (!this.isCurrentInstance(instance)) return
    if (!message?.messageId || !message.chatId) return

    try {
      const identity = channel.getBotIdentity()
      if (identity?.openId && message.senderId === identity.openId) return
    } catch {
      // Identity is unavailable before connect; ignore.
    }

    void (async () => {
      let chatName: string | undefined = instance.chatNames.get(message.chatId)
      const config = instance.profile
      if (
        message.chatType === 'group' &&
        config.groupsEnabled &&
        config.groupAllowlist.includes(message.chatId)
      ) {
        chatName = await this.resolveChatName(instance, channel, message.chatId)
      }
      const resources = Array.isArray(message.resources)
        ? message.resources.map((resource) => ({
            type: resource.type,
            fileKey: resource.fileKey,
            ...(typeof resource.fileName === 'string' ? { fileName: resource.fileName } : {})
          }))
        : []
      const item: IncomingMessage = {
        messageId: message.messageId,
        chatId: message.chatId,
        chatType: message.chatType,
        senderId: message.senderId,
        senderName: message.senderName,
        chatName,
        // A merge_forward message's SDK content is an already-expanded
        // <forwarded_messages> block that can carry display names and ids.
        // Drop it: the bridge expands the record itself with anonymized
        // senders and its own limits. Image markers become a path block (or a
        // placeholder when image transfer is off) instead of raw file keys.
        content:
          message.rawContentType === 'merge_forward'
            ? ''
            : inboundTextFor(
                message.content,
                resources,
                config.imageTransferEnabled,
                config.fileTransferEnabled
              ),
        resources,
        senderType: message.senderType,
        rawContentType: message.rawContentType,
        mentionedBot: message.mentionedBot === true,
        mentionAll: message.mentionAll === true,
        senderIsBot: message.senderIsBot === true,
        parentId: message.replyToMessageId,
        // Topic isolation for `groupThreadMode`; unused when the setting is off.
        threadId: message.threadId,
        rootId: message.rootId,
        createTime: message.createTime
      }
      // Chat-name resolution awaited above. The delete may have committed in
      // that window; never hand the old profile to the Bridge afterwards.
      if (!this.isCurrentInstance(instance) || !instance.bridge) return
      const decision = await instance.bridge.handleMessage(item)
      // v1.0 B2/B5: unmentioned/sticky-miss and refused @-mentioned groups are
      // silent drops: no Feishu response AND no diagnostic log line.
      const silentReason =
        decision?.allowed === false &&
        (decision.reason === 'no_mention' ||
          decision.reason === 'mention_all_only' ||
          decision.reason === 'group_disabled' ||
          decision.reason === 'group_not_allowed')
      if (decision && !decision.allowed && decision.reason !== 'duplicate' && !silentReason) {
        this.logDrop(decision.reason, instance.profile.id)
      }
    })().catch((error) =>
      this.logEvent('error', 'bridge', `消息处理异常：${describeError(error)}`, instance.profile.id)
    )
  }

  private rememberChatName(
    instance: AppInstance,
    chatId: string,
    name: string | undefined
  ): void {
    if (!chatId) return
    instance.chatNames.delete(chatId)
    while (instance.chatNames.size >= 200) {
      const oldest = instance.chatNames.keys().next()
      if (oldest.done) break
      instance.chatNames.delete(oldest.value)
    }
    instance.chatNames.set(chatId, name)
  }

  private async resolveChatName(
    instance: AppInstance,
    channel: LarkChannel,
    chatId: string
  ): Promise<string | undefined> {
    if (instance.chatNames.has(chatId)) return instance.chatNames.get(chatId)
    let name: string | undefined
    try {
      const info = await channel.getChatInfo(chatId)
      name = typeof info?.name === 'string' ? info.name : undefined
    } catch {
      name = undefined
    }
    this.rememberChatName(instance, chatId, name)
    return name
  }

  private async fetchChatName(
    instance: AppInstance,
    chatId: string
  ): Promise<string | undefined> {
    const channel = instance.channel
    if (!channel) return undefined
    try {
      const info = await channel.getChatInfo(chatId)
      const name = typeof info?.name === 'string' ? info.name : undefined
      if (name && this.isCurrentInstance(instance)) {
        this.rememberChatName(instance, chatId, name)
      }
      return name
    } catch {
      return undefined
    }
  }

  /**
   * The panel helper is best-effort and unauthenticated: any Feishu user can
   * trigger a refusal. `RefusedRecorder` bounds storage writes and status
   * pushes to once per conversation per window; the group-name lookup has its
   * own 60 s window, cache, timeout and sanitisation.
   */
  private async recordRefused(instance: AppInstance, refused: LastRefused): Promise<void> {
    if (!this.isCurrentInstance(instance)) return
    let name: string | undefined
    if (refused.kind === 'group') {
      name = await instance.groupNames.resolve(refused.id)
      // The lookup is a network await. A delete that committed meanwhile has
      // retired this instance and its recorder; neither a history row nor a
      // panel/status notification may follow.
      if (!this.isCurrentInstance(instance)) return
    }
    await instance.refusedRecorder.record(refused, name)
  }

  /**
   * v1.0 B5: records a refused @-mentioned group silently, metadata only, using
   * the existing cached group directory name when available. Never logs.
   */
  private async recordDiscoveredGroup(
    instance: AppInstance,
    input: { chatId: string; chatName?: string }
  ): Promise<void> {
    if (!this.isCurrentInstance(instance)) return
    const cachedName = instance.chatNames.get(input.chatId)
    const chatName = input.chatName ?? cachedName
    await instance.discoveredGroups.record({
      chatId: input.chatId,
      ...(chatName ? { chatName } : {})
    })
  }

  /** v1.0 B5 panel dismiss: validates profile, chatId format and ownership. */
  private async dismissDiscoveredGroup(
    profileId: string | undefined,
    chatId: unknown
  ): Promise<DiscoveredGroupsResult> {
    const instance = this.instanceFor(profileId)
    if (!instance) return { ok: false, error: '目标应用不存在。', discoveredGroups: [] }
    if (!isValidDiscoveredChatId(chatId)) {
      return {
        ok: false,
        error: '群 ID 格式无效。',
        discoveredGroups: instance.discoveredGroups.entries
      }
    }
    const entries = await instance.discoveredGroups.dismiss(chatId)
    if (!this.isCurrentInstance(instance)) {
      return { ok: false, error: '目标应用不存在。', discoveredGroups: [] }
    }
    return { ok: true, discoveredGroups: entries }
  }

  /** v1.0 B3: one-click existing-app permission upgrade link. No secrets. */
  private appUpgradeUrlRpc(input: {
    profileId?: string
    preset?: unknown
  } | undefined): AppUpgradeUrlResult {
    const preset = input?.preset
    if (preset !== 'standard' && preset !== 'group-history' && preset !== 'urgent') {
      return { ok: false, error: '升级权限预设无效。' }
    }
    const pid =
      typeof input?.profileId === 'string' && input.profileId ? input.profileId : undefined
    const target = pid ? this.apps.find((app) => app.id === pid) : this.apps[0]
    if (!target) return { ok: false, error: '目标应用不存在。' }
    const instance = this.instances.get(target.id)
    if (!instance || !this.isCurrentInstance(instance)) {
      return { ok: false, error: '目标应用不存在。' }
    }
    if (instance.state !== 'connected' || !instance.channel) {
      return { ok: false, error: '应用未连接，无法生成权限升级链接。' }
    }
    return buildAppUpgradeUrl(target.domain, target.appId, preset)
  }

  /**
   * v1.0 B4: sends one live self-check card to the first explicit owner DM.
   * State stays in worker memory; no task is created and no secret is logged.
   */
  private async sendSelfCheckProbe(profileId?: string): Promise<ProbeSelfCheckResult> {
    const instance = this.instanceFor(profileId)
    if (!instance || !this.isCurrentInstance(instance)) {
      return { ok: false, error: '目标应用不存在。', status: 'failed' }
    }
    const config = instance.profile
    const channel = instance.channel
    const disconnectedText = '应用未连接，请先连接后再进行往返自检。'
    if (instance.state !== 'connected' || !channel) {
      const probe = this.selfCheck.begin(config.id)
      this.selfCheck.fail(probe.probeId, disconnectedText)
      this.postStatus()
      return { ok: false, error: disconnectedText, status: 'failed', sentAt: probe.sentAt }
    }
    const target = explicitDmTargets(config.dmAllowlist, 1)[0]
    if (!target) {
      const noTargetText = '私聊允许名单中没有可用的 ou_ 接收人，无法发送自检。'
      const probe = this.selfCheck.begin(config.id)
      this.selfCheck.fail(probe.probeId, noTargetText)
      this.postStatus()
      return { ok: false, error: noTargetText, status: 'failed', sentAt: probe.sentAt }
    }
    const probe = this.selfCheck.begin(config.id)
    try {
      await channel.send(target, { card: probe.card })
    } catch (error) {
      const message =
        this.redactSecrets(sanitizeCliText(describeError(error), 120)) || '自检消息发送失败。'
      if (this.isCurrentInstance(instance)) {
        this.selfCheck.fail(probe.probeId, message)
        this.postStatus()
      }
      return { ok: false, error: message, status: 'failed', sentAt: probe.sentAt }
    }
    if (!this.isCurrentInstance(instance) || instance.channel !== channel) {
      this.selfCheck.clear(config.id)
      return { ok: false, error: '应用已断开或已删除。', status: 'failed', sentAt: probe.sentAt }
    }
    this.postStatus()
    return { ok: true, status: 'pending', sentAt: probe.sentAt }
  }

  private refusedList(profileId?: string): RefusedListResult {
    const instance = this.instanceFor(profileId)
    if (!instance) return { ok: false, error: '目标应用不存在。', entries: [] }
    return { ok: true, entries: instance.refusedRecorder.entries }
  }

  private async dismissRefused(
    profileId: string | undefined,
    kind: RefusedKind,
    id: string
  ): Promise<RefusedListResult> {
    const instance = this.instanceFor(profileId)
    if (!instance) return { ok: false, error: '目标应用不存在。', entries: [] }
    const entries = await instance.refusedRecorder.dismiss(kind, id)
    if (!this.isCurrentInstance(instance)) {
      return { ok: false, error: '目标应用不存在。', entries: [] }
    }
    return { ok: true, entries }
  }

  private async clearRefused(profileId?: string): Promise<RefusedListResult> {
    const instance = this.instanceFor(profileId)
    if (!instance) return { ok: false, error: '目标应用不存在。', entries: [] }
    const entries = await instance.refusedRecorder.clear()
    if (!this.isCurrentInstance(instance)) {
      return { ok: false, error: '目标应用不存在。', entries: [] }
    }
    return { ok: true, entries }
  }

  private pairingView(profileId?: string): PairingResult {
    const instance = this.instanceFor(profileId)
    if (!instance) {
      return { ok: false, error: '目标应用不存在。', pairing: { active: false } }
    }
    return { ok: true, pairing: instance.pairing.status(Date.now()) }
  }

  private generatePairing(profileId?: string): PairingResult {
    const instance = this.instanceFor(profileId)
    if (!instance) {
      return { ok: false, error: '目标应用不存在。', pairing: { active: false } }
    }
    const pairing = instance.pairing.generate(Date.now())
    this.postPairing(instance)
    return { ok: true, pairing }
  }

  private revokePairing(profileId?: string): PairingResult {
    const instance = this.instanceFor(profileId)
    if (!instance) {
      return { ok: false, error: '目标应用不存在。', pairing: { active: false } }
    }
    instance.pairing.revoke()
    this.postPairing(instance)
    return { ok: true, pairing: instance.pairing.status(Date.now()) }
  }

  /**
   * Redeems one `/pair <code>` from a DM sender outside the allowlist. This is
   * the only place a code is verified. The per-app chain serializes attempts
   * so two concurrent messages cannot spend the same attempt twice. A success
   * persists the new allowlist *before* touching memory; a failed write leaves
   * the profile byte-identical. `/pair` only ever adds `dmAllowlist`: the
   * strict group sender list stays under explicit owner control.
   */
  private attemptPair(
    instance: AppInstance,
    message: IncomingMessage
  ): Promise<boolean | 'cancelled'> {
    const run = async (): Promise<boolean | 'cancelled'> => {
      if (!this.isCurrentInstance(instance)) return 'cancelled'
      const senderId = typeof message.senderId === 'string' ? message.senderId.trim() : ''
      if (!senderId.startsWith('ou_')) return false
      const route = resolveRoute(message.content ?? '', '', [])
      if (route.kind !== 'pair') return false
      const config = instance.profile
      if (config.dmAllowlist.includes(senderId)) return true
      // Verify before taking the lifecycle queue: the code is in-memory state
      // owned by this instance, and consuming it must not wait on another
      // profile's storage/secret write. The write below re-reads the profile.
      const result = instance.pairing.verify(route.code, Date.now())
      if (!result.ok) {
        // Attempts left changed (or the code was exhausted): let the panel
        // update live, without ever reporting the code or the input.
        this.postPairing(instance)
        return false
      }

      const outcome = await this.withProfileMutation(async () => {
        // The profile may have been deleted, or its allowlist changed by
        // another panel, while this message waited. Use the committed state.
        const current = this.apps.find((app) => app.id === config.id)
        if (!current) return { kind: 'missing' as const }
        if (current.dmAllowlist.includes(senderId)) return { kind: 'already' as const }
        const candidate = this.apps.map((app) =>
          app.id === current.id
            ? { ...app, dmAllowlist: [...app.dmAllowlist, senderId] }
            : app
        )
        let persistError: unknown
        try {
          await this.persistApps(candidate)
        } catch (error) {
          persistError = error
        }
        if (persistError !== undefined) {
          this.logEvent('error', 'pairing', `保存配对结果失败：${describeError(persistError)}`, current.id)
          return { kind: 'failed' as const }
        }
        this.apps = candidate
        this.configGeneration += 1
        this.bumpProfileRevision(current.id)
        const updated = candidate.find((app) => app.id === current.id)
        if (updated) instance.profile = updated
        return { kind: 'persisted' as const }
      })

      // The mutation may have committed just before a delete took the queue.
      // The deleted instance must not post pairing/config/status notifications
      // or dismiss refusal rows; the old Bridge is stopped and drops its
      // receipt as well.
      if (!this.isCurrentInstance(instance)) return 'cancelled'
      if (outcome.kind === 'missing') return 'cancelled'
      if (outcome.kind === 'failed') {
        if (!this.isCurrentInstance(instance)) return 'cancelled'
        this.postPairing(instance)
        return false
      }
      // Both the already-paired and the just-persisted receipts are sent by
      // the Bridge after this returns. Re-check before either receipt: a
      // delete that committed while the lifecycle queue was held must cancel
      // both the boolean result and every panel/status notification.
      if (outcome.kind === 'already') {
        return this.isCurrentInstance(instance) ? true : 'cancelled'
      }

      // The stranger is now authorized; a prior `dm` refusal row is noise.
      if (!this.isCurrentInstance(instance)) return 'cancelled'
      try {
        await instance.refusedRecorder.dismiss('dm', senderId)
      } catch {
        // Best effort; the allowlist change already succeeded.
      }
      // Dismissing is another storage await outside the lifecycle queue.
      if (!this.isCurrentInstance(instance)) return 'cancelled'
      this.postConfig()
      this.postStatus()
      this.postPairing(instance)
      return true
    }
    const next = instance.pairChain.then(run, run)
    instance.pairChain = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  private postPairing(instance: AppInstance): void {
    try {
      this.orca.panels.post('pairing.changed', {
        profileId: instance.profile.id,
        pairing: instance.pairing.status(Date.now())
      })
    } catch {
      // No open panel.
    }
  }

  private exportBackupRpc(): { ok: boolean; json?: string; filename?: string; error?: string } {
    try {
      const payload = exportBackup(this.apps)
      const date = new Date().toISOString().slice(0, 10)
      return {
        ok: true,
        json: serializeBackup(payload),
        filename: `feishu-bridge-backup-${date}.json`
      }
    } catch (error) {
      return { ok: false, error: sanitizeCliText(describeError(error)) || '导出配置失败。' }
    }
  }

  private async importBackupRpc(input: {
    json: string
    dryRun?: boolean
  }): Promise<BackupImportResult> {
    // Capture the generation before any await. If another profile-list change
    // commits while this import waits for the queue, the import is refused
    // instead of merging a backup into a state it never observed (which could
    // re-create a profile deleted meanwhile or overwrite a newer edit).
    const entryGeneration = this.configGeneration
    const parsed = parseBackup(input?.json)
    if (!parsed.ok) return { ok: false, error: parsed.error }

    if (input?.dryRun === true) {
      // Parsing and merging are synchronous, so this preview sees one state.
      const merged = mergeBackupIntoProfiles(this.apps, parsed.apps)
      if (!merged.ok) return { ok: false, error: merged.error }
      return {
        ok: true,
        dryRun: true,
        preview: {
          added: merged.added.length,
          updated: merged.updated.length,
          addedNames: merged.added,
          updatedNames: merged.updated
        }
      }
    }

    const committed = await this.withProfileMutation(async () => {
      if (entryGeneration !== this.configGeneration) {
        return { ok: false as const, error: '配置已被其他操作修改，请重新导入。' }
      }
      const merged = mergeBackupIntoProfiles(this.apps, parsed.apps)
      if (!merged.ok) return { ok: false as const, error: merged.error }
      const preview: BackupPreview = {
        added: merged.added.length,
        updated: merged.updated.length,
        addedNames: merged.added,
        updatedNames: merged.updated
      }
      const previousById = new Map(this.apps.map((app) => [app.id, app]))
      // Persist before touching instances: a failed write leaves the live worker
      // exactly as it was, with no connections opened or dropped for a config
      // that never landed.
      try {
        await this.persistApps(merged.apps)
      } catch (error) {
        return {
          ok: false as const,
          error: sanitizeCliText(describeError(error)) || '保存配置失败。'
        }
      }
      this.apps = merged.apps
      this.configGeneration += 1
      for (const app of this.apps) {
        const previous = previousById.get(app.id)
        if (!previous || JSON.stringify(previous) !== JSON.stringify(app)) {
          this.bumpProfileRevision(app.id)
        }
      }
      for (const app of this.apps) {
        const instance = await this.materializeInstance(app)
        const previous = previousById.get(app.id)
        // An import that changes appId or domain rebinds the profile to another
        // Feishu app: drop the previous app's avatar cache and bot name.
        if (previous && (previous.appId !== app.appId || previous.domain !== app.domain)) {
          await this.resetAvatarForProfileChange(instance)
        }
      }
      return { ok: true as const, apps: [...this.apps], previousById, preview }
    })

    if (!committed.ok) return { ok: false, error: committed.error }
    // Connections are reconciled after the queue is released.
    for (const app of committed.apps) {
      const instance = this.instances.get(app.id)
      if (!instance) continue
      // v1.0 B5: allowlisted groups imported in a backup leave the discovered
      // list as soon as the import commits. Best effort; never blocks import.
      try {
        await instance.discoveredGroups.cleanupAllowed(app.groupAllowlist)
      } catch {
        // Best effort cleanup.
      }
      // v1.0 B2: keep the live channel's SDK-level mention filter in sync with
      // the imported sticky switch, just like a committed config save.
      try {
        const liveChannel = instance.channel
        if (
          liveChannel &&
          this.isCurrentChannel(instance, liveChannel) &&
          typeof liveChannel.updatePolicy === 'function'
        ) {
          liveChannel.updatePolicy({ requireMention: !isGroupThreadStickyEnabled(app) })
        }
      } catch {
        // Some test/fake channels do not implement updatePolicy.
      }
      // New profiles have no secret yet and stay disconnected.
      if (!app.enabled) {
        await this.disconnectInstance(instance)
        continue
      }
      const previous = committed.previousById.get(app.id)
      if (
        previous &&
        shouldReconnectProfileChange(previous, app, {
          hasChannel: instance.channel !== null,
          hasSecret: instance.hasSecret
        })
      ) {
        void this.connectInstance(instance).catch(() => {})
      }
    }
    this.postConfig()
    this.postStatus()
    void this.applyStatusBar()
    return { ok: true, preview: committed.preview, config: this.configView() }
  }

  private logDrop(reason: string, profileId?: string): void {
    // Never log message text. Cap the volume of policy-drop lines.
    if (this.loggedDrop >= 50) return
    this.loggedDrop += 1
    this.logEvent('warn', 'bridge', `丢弃消息：${reason}`, profileId)
  }

  /** Removes every secret seen this run from text shown in UI/log surfaces. */
  private redactSecrets(text: string): string {
    return redactSecrets(text, this.redactedSecrets)
  }

  private setInstanceState(
    instance: AppInstance,
    state: ConnectionState,
    error: string | null = null
  ): void {
    if (!this.isCurrentInstance(instance)) return
    instance.state = state
    instance.lastError = error === null ? null : this.redactSecrets(error)
    this.postStatus()
    void this.applyStatusBar()
  }

  private postStatus(): void {
    try {
      this.orca.panels.post('status.changed', this.statusView())
    } catch {
      // No open panel.
    }
  }

  /**
   * A live, single-line summary for the status-bar tooltip. With one profile it
   * is identical to v0.3.2. With several it names each app, never a raw
   * allowlist id or a secret, and is capped at 180 characters.
   */
  private statusBarTooltip(): string {
    if (this.apps.length <= 1) {
      const app = this.apps[0]
      const instance = app ? this.instances.get(app.id) : undefined
      const bot = sanitizeCliText(app?.botName ?? '').trim() || '未选择 Bot'
      const error = instance?.lastError
        ? ` · 错误：${truncateUtf16(sanitizeCliText(instance.lastError), 100)}`
        : ''
      return truncateUtf16(
        `Feishu Bridge · ${CONNECTION_LABEL[instance?.state ?? 'disconnected']} · Bot：${bot}${error}`,
        180
      )
    }
    const status = this.statusView()
    const names = this.apps
      .map((app) => {
        const state = this.instances.get(app.id)?.state ?? 'disconnected'
        const name = truncateUtf16(sanitizeCliText(profileDisplayName(app)), 24)
        return `${name}：${CONNECTION_LABEL[state]}`
      })
      .join(' · ')
    return truncateUtf16(
      sanitizeCliText(
        `Feishu Bridge · ${status.connectedCount}/${status.totalCount} 已连接 · ${names}`
      ),
      180
    )
  }

  private async applyStatusBar(): Promise<void> {
    const states = this.apps.map(
      (app) => this.instances.get(app.id)?.state ?? 'disconnected'
    )
    const entry =
      this.apps.length <= 1
        ? STATUS_BAR[states[0] ?? 'disconnected']
        : {
            text: `Feishu ${this.statusView().connectedCount}/${this.apps.length} 已连接`,
            tone: aggregateTone(states)
          }
    try {
      await this.orca.host.call('statusBar.update', {
        id: STATUS_BAR_ID,
        text: entry.text,
        icon: STATUS_BAR_ICON,
        tone: entry.tone,
        tooltip: this.statusBarTooltip()
      })
    } catch {
      // The desktop app may not be presenting a status bar yet; not fatal.
    }
  }

  /**
   * Writes one redacted, single-line diagnostic both to the Orca worker log
   * and to the owning profile's bounded log ring. Never throws.
   */
  private logEvent(level: LogLevel, scope: string, message: string, profileId?: string): void {
    let safe = ''
    try {
      safe = sanitizeCliText(this.redactSecrets(message), 500)
    } catch {
      safe = sanitizeCliText(String(message ?? ''), 500)
    }
    try {
      const redacted = redactLogLine(safe, this.redactedSecrets)
      const instance = profileId ? this.instances.get(profileId) : undefined
      if (instance && !instance.retired) {
        instance.observability.logs.push(level, scope, redacted, instance.profile.id)
      } else {
        // No owning profile ring (global diagnostics, or a profile already
        // deleted): keep it out of every app's ring so apps never cross-talk.
        this.globalLogs.push(level, scope, redacted, profileId)
      }
    } catch {
      // Observability must never break the bridge.
    }
    try {
      this.orca.log(safe)
    } catch {
      // Logging must never break the bridge.
    }
  }
}

// Keep the previous public location working while the implementation lives in
// a pure module that the Orca plugin test loader can import.
export { describeChatListError }

let runtime: FeishuBridgeRuntime | null = null

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  // Corporate TLS interception: trust the same roots the OS/browser trusts
  // before any SDK request runs. Counts only; certificate data never reaches
  // the log.
  const ca = installSystemCaTrust()
  systemCaStatus = { installed: ca.installed, system: ca.system, total: ca.total }
  try {
    orca.log(
      ca.installed
        ? `已合并系统根证书（system ${ca.system} 个，共 ${ca.total} 个）`
        : '未能合并系统根证书，TLS 校验仍使用 Node 默认根证书。'
    )
  } catch {
    // Logging must not block activation.
  }
  runtime = new FeishuBridgeRuntime(orca)
  await runtime.init()
}

export async function deactivate(): Promise<void> {
  const current = runtime
  runtime = null
  await current?.dispose()
}
