// The panel <-> worker contract, declared once and imported by both sides.
// Everything here is plain JSON data; the worker never sends the app secret back.
import type { ReplyCardMode } from './reply-card'
import type { AsyncReplyTitleMode, GroupContextMode } from './config'

/** Bound the composer and worker to one standard fallback chunk. */
export const MAX_DIRECT_SEND_LENGTH = 4_000

export interface BotView {
  id: string
  name: string
  agent: string
  paused: boolean
}

/** One group chat the bot has joined, for the panel's group picker. */
export interface ChatSummaryView {
  /** The Feishu `chat_id` (`oc_…`) the group allowlist stores. */
  id: string
  /** A sanitized display name when the platform returned one. */
  name?: string
  /** A sanitized, truncated group description (at most 80 chars), when available. */
  description?: string
  /** The group's avatar as a bounded `data:image/...;base64,...` URI, when fetched. */
  avatarDataUri?: string
}

export interface ChatListResult extends ActionResult {
  chats: ChatSummaryView[]
}

/** One Feishu conversation's Orca binding, as shown in the panel. */
export interface SessionBindingView {
  /** Opaque mapping key; only the worker writes storage with it. */
  key: string
  scope: 'dm' | 'group' | 'topic' | 'unknown'
  chatId: string
  botName: string
  threadKey?: string
  chatName?: string
  orcaChatId: string
  orcaChatTitle?: string
  /** Sanitized, redacted preview of the latest user prompt (at most 160 chars). */
  lastAsked?: string
  /** Sanitized, redacted preview of the latest assistant reply (at most 160 chars). */
  lastSaid?: string
  /** Whether the mapped Orca chat is still open, as of the refresh. */
  status: 'open' | 'closed' | 'missing' | 'unknown'
  updatedAt: number
  /** A turn, queued message or background reply watch currently owns it. */
  busy: boolean
}

export interface SessionListResult extends ActionResult {
  sessions: SessionBindingView[]
  /** Bots whose Orca chat list could not be read during this refresh. */
  errors?: string[]
}

/** One existing Orca chat a mapping may be rebound to. */
export interface SessionCandidateView {
  id: string
  title: string
  lastActivityAt: number | null
  /** True when another Feishu conversation in this app already owns it. */
  occupied?: boolean
}

export interface SessionCandidateResult extends ActionResult {
  chats: SessionCandidateView[]
}

export interface SessionMutationResult extends ActionResult {
  /** The updated entry, present only after a successful write. */
  session?: SessionBindingView
}

export type RefusedKind = 'dm' | 'group' | 'group-sender'

export interface LastRefused {
  /**
   * `dm` names a Feishu open_id; `group` names a Feishu chat_id;
   * `group-sender` names the open_id of a sender refused by the strict group
   * sender allowlist, so the panel can offer to add that person there.
   */
  kind: RefusedKind
  id: string
  at: number
}

/** One bounded history row for the access-control tab. Never carries message text. */
export interface RefusedEntry {
  kind: RefusedKind
  id: string
  /** How many refusals from this source were merged into the row. */
  count: number
  firstAt: number
  lastAt: number
  /** A group's display name, resolved best-effort; never required. */
  name?: string
}

/** Feishu (China) or Lark (international). Feishu is the default. */
export type QrDomain = 'feishu' | 'lark'

/** v1.0 B3 preset bundles for existing-app permission upgrade links. */
export type AppUpgradePreset = 'standard' | 'group-history' | 'urgent'

/** v1.0 B3 result of `app.upgradeUrl`. */
export interface AppUpgradeUrlResult extends ActionResult {
  url?: string
  preset?: AppUpgradePreset
  domain?: QrDomain
}

/** One app's non-secret configuration plus its display metadata. */
export interface AppProfileView {
  id: string
  name: string
  enabled: boolean
  appId: string
  domain: QrDomain
  botName: string
  dmAllowlist: string[]
  groupsEnabled: boolean
  groupAllowlist: string[]
  groupSenderAllowlist: string[]
  groupReplyMode: 'in-place' | 'owner-dm'
  groupThreadMode: boolean
  /** v1.0 B1: `oc_<chat_id>=ou_<open_id>` read-only group members. Optional in Phase 1. */
  groupReadOnlyAllowlist?: string[]
  /** v1.0 B2: topic threads of full-trust senders may skip @-mention. Optional in Phase 1. */
  groupThreadSticky?: boolean
  routableBots: string[]
  onItReaction: boolean
  showProgress: boolean
  replyTimeoutMinutes: number
  asyncPushEnabled: boolean
  /** Custom timeout wait notice when async push lands in a DM (or group owner-dm). */
  asyncWaitNoticeDm: string
  /** Custom timeout wait notice when async push lands in a group (in-place). */
  asyncWaitNoticeGroup: string
  /** Async reply header mode: default, custom or hidden. */
  asyncReplyTitleMode: AsyncReplyTitleMode
  /** Custom async reply header text (`{bot}` expands to the bot name). */
  asyncReplyTitleCustom: string
  itemCardsEnabled: boolean
  imageTransferEnabled: boolean
  fileTransferEnabled: boolean
  /** Try reading linked Feishu cloud documents into the handoff. */
  docReadingEnabled: boolean
  replyCardMode: ReplyCardMode
  /** Stream incremental replies via CardKit 2.0 when supported. */
  streamingReplyEnabled: boolean
  /** Append `Bot 名 · 用时 Xs` footer to final Card 2.0 replies. */
  replyCardMetaFooter: boolean
  groupRecentContextMessages: number
  /** Canonical `"<chat_id>=<count>"` entries; see `groupRecentContextLimit`. */
  groupRecentContextOverrides: string[]
  /**
   * `incremental` sends only new messages; `window` re-sends the recent window.
   */
  groupContextMode: GroupContextMode
  needsYouHoldWhenActive?: boolean
  needsYouIdleMinutes?: number
  needsYouHoldMaxMinutes?: number
  needsYouUrgentMode?: 'off' | 'on-timeout' | 'always'
  needsYouUrgentAfterMinutes?: number
  hasSecret: boolean
  /**
   * Monotonic per-profile revision. It is assigned once per id and survives a
   * delete, so a same-id rebuild can never look like the old profile.
   */
  revision: number
}

/** Every profile, in display order. The panel keeps its own selection. */
export interface ConfigView {
  apps: AppProfileView[]
  /** The first profile id; the panel may select another one locally. */
  activeProfileId: string
}

export interface ConfigInput {
  /** Target profile. Absent means the first profile (the migrated one). */
  profileId?: string
  /** Create a profile instead of updating one (the "add app" manual form). */
  createProfile?: boolean
  name?: string
  enabled?: boolean
  appId: string
  /** Absent keeps the stored domain. Both setup views may set it. */
  domain?: QrDomain
  botName: string
  dmAllowlist: string[]
  groupsEnabled: boolean
  groupAllowlist: string[]
  groupSenderAllowlist: string[]
  groupReplyMode?: 'in-place' | 'owner-dm'
  groupThreadMode?: boolean
  groupReadOnlyAllowlist?: string[]
  groupThreadSticky?: boolean
  routableBots?: string[]
  onItReaction?: boolean
  showProgress: boolean
  replyTimeoutMinutes: number
  asyncPushEnabled?: boolean
  asyncWaitNoticeDm?: string
  asyncWaitNoticeGroup?: string
  asyncReplyTitleMode?: AsyncReplyTitleMode
  asyncReplyTitleCustom?: string
  itemCardsEnabled?: boolean
  imageTransferEnabled?: boolean
  fileTransferEnabled?: boolean
  docReadingEnabled?: boolean
  replyCardMode?: ReplyCardMode
  streamingReplyEnabled?: boolean
  replyCardMetaFooter?: boolean
  /** Absent keeps the stored value, matching the other optional switches. */
  groupRecentContextMessages?: number
  groupRecentContextOverrides?: string[]
  groupContextMode?: GroupContextMode
  needsYouHoldWhenActive?: boolean
  needsYouIdleMinutes?: number
  needsYouHoldMaxMinutes?: number
  needsYouUrgentMode?: 'off' | 'on-timeout' | 'always'
  needsYouUrgentAfterMinutes?: number
  /**
   * Request-only: the panel saves the form and then connects itself, so the
   * save must not also reconnect on an App ID change. Never persisted.
   */
  skipReconnect?: boolean
  /**
   * The profile revision the panel had seen when this form snapshot was built.
   * A request without it keeps the legacy strict entry-revision check.
   */
  baseRevision?: number
  /**
   * Stable panel instance id, together with `clientSeq`. Only consecutive
   * writes from the same panel queue may treat an older base as sequential
   * rather than a stale snapshot from another panel.
   */
  clientId?: string
  /** Monotonic per-panel, per-profile save sequence. Not persisted. */
  clientSeq?: number
  /**
   * The config fields this queued write intends to change. A sequential write
   * seen after an earlier commit applies only these fields to the current
   * committed profile, so a full-form snapshot cannot revert its sibling's
   * field. Ignored for a fresh snapshot.
   */
  changedFields?: string[]
}

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'

/** One profile's rolling observability counters (worker memory, never persisted). */
export interface ProfileMetricsView {
  /** Messages admitted and processed today (local calendar date; resets at local midnight). */
  messagesToday: number
  /** Foreground turns in flight plus async reply watches. */
  activeCount: number
  /** Session bindings currently active for this profile. */
  activeBindings: number
  /** Cumulative unauthorized sources blocked (sum of refused-history counts). */
  refusedCount: number
}

export type TaskScope = 'dm' | 'group' | 'topic'
export type TaskStatus = 'running' | 'done' | 'error' | 'timeout' | 'cancelled'
export type TaskCommandKind =
  | 'message'
  | '/help'
  | '/bots'
  | '/items'
  | '/answer'
  | '/pair'
  | '/new'
  | '/status'
  | '/stop'
  | '/usage'

/** One recent-task summary. Metadata only: never message text, reply or credentials. */
export interface RecentTaskView {
  /** Task correlation id (internal metadata only; not a message body, reply or credential). */
  id: string
  at: number
  scope: TaskScope
  botName: string
  status: TaskStatus
  durationMs: number
  commandKind: TaskCommandKind
}

export type LogLevel = 'info' | 'warn' | 'error'

export interface LogEntryView {
  id: string
  at: number
  level: LogLevel
  scope: string
  message: string
  profileId?: string
}

export interface LogsListResult extends ActionResult {
  /**
   * Newest first. When the request omitted `profileId`, only the global log
   * ring is read; it never falls back to the first profile's ring.
   */
  entries: LogEntryView[]
}

export interface AvatarRefreshResult extends ActionResult {
  avatarDataUri?: string
  botDisplayName?: string
}

/** On-demand update check result from GitHub Releases (worker-only, zero telemetry). */
export interface UpdateCheckResult extends ActionResult {
  /** Installed plugin version from the manifest (`X.Y.Z`). */
  currentVersion: string
  /** Latest stable release version (`X.Y.Z`), present on success. */
  latestVersion?: string
  /** True only when `latestVersion` is strictly newer than `currentVersion`. */
  hasUpdate: boolean
  /** Verified GitHub release tag URL (`https://github.com/williamscohen/orca-feishu-plugin/releases/tag/vX.Y.Z`). */
  releaseUrl?: string
  /** Validated ISO-8601 UTC publication timestamp, when present. */
  publishedAt?: string
  /** Epoch milliseconds when this check completed. */
  checkedAt: number
  /** True when served from the 5-minute worker memory cache. */
  cached?: boolean
}

/** One profile's live connection state and refused history. */
export interface ProfileStatusView {
  id: string
  name: string
  enabled: boolean
  state: ConnectionState
  /** Last sanitized connection error, or null. */
  error: string | null
  appId: string
  hasSecret: boolean
  botName: string
  refusedHistory: RefusedEntry[]
  /** The profile's bot avatar as a bounded `data:image/...;base64,...` URI, when known. */
  avatarDataUri?: string
  /** The bot's platform display name, sanitized, when known. */
  botDisplayName?: string
  /** Rolling memory-only observability counters. */
  metrics?: ProfileMetricsView
  /** Up to the last 10 task summaries, newest first. Metadata only. */
  recentTasks?: RecentTaskView[]
  /** The profile's `needs-you` items counted by its most recent item scan; absent before one runs. */
  pendingItemsCount?: number
  /**
   * Pending background runs re-registered from persisted metadata on the most
   * recent connect/reconnect recovery; absent when none were recovered.
   */
  recoveredRuns?: number
  /** v1.0 B4: latest live round-trip self-check state. Optional in Phase 1. */
  selfCheck?: SelfCheckView
  /** v1.0 B5: recent refused @-mentioned groups, bounded and storage only. */
  discoveredGroups?: DiscoveredGroupView[]
}

export type SelfCheckStatus = 'pending' | 'passed' | 'failed'

/** v1.0 B4 live self-check state for one profile. Memory only, never persisted. */
export interface SelfCheckView {
  status: SelfCheckStatus
  /** Epoch ms when the probe card was sent. */
  sentAt: number
  /** Epoch ms when the probe card was confirmed by the operator. */
  confirmedAt?: number
  /** Round-trip latency from send to confirmation. */
  latencyMs?: number
  /** Sanitized failure reason, if any. */
  error?: string
}

/** v1.0 B4 result of `probe.send`. */
export interface ProbeSelfCheckResult extends ActionResult {
  status?: SelfCheckStatus
  sentAt?: number
  error?: string
}

/** v1.0 B5 one discovered group. Never stores message bodies. */
export interface DiscoveredGroupView {
  chatId: string
  chatName?: string
  lastSeenAt: number
  count: number
}

export interface DiscoveredGroupsResult extends ActionResult {
  discoveredGroups: DiscoveredGroupView[]
}

export interface StatusView {
  /** Aggregate state: all connected, any connecting, any error, else disconnected. */
  state: ConnectionState
  /** First sanitized error among the profiles, or null. */
  error: string | null
  /** Newest refused source of the first profile, kept for older panel code. */
  lastRefused: LastRefused | null
  appId: string
  hasSecret: boolean
  botName: string
  profiles: ProfileStatusView[]
  connectedCount: number
  totalCount: number
  /** System root CA merge result from activation; counts only, never certificates. */
  systemCa?: { installed: boolean; system: number; total: number }
  /**
   * Total pending background runs re-registered across profiles on the most
   * recent recovery; absent when zero.
   */
  recoveredRuns?: number
}

/**
 * The one-time DM pairing code, as shown only in the panel. The code lives in
 * worker memory and is never persisted, logged or included in a backup.
 */
export interface PairingView {
  active: boolean
  /** The current 6-digit code; present only while active. */
  code?: string
  /** Epoch milliseconds when the code expires. */
  expiresAt?: number
  /** Wrong-code attempts left before the code becomes void. */
  attemptsLeft?: number
}

export interface PairingResult extends ActionResult {
  pairing: PairingView
}

export interface ActionResult {
  ok: boolean
  /** A sanitized message when `ok` is false. */
  error?: string
  /** Some messages were delivered before the request failed; never blind-retry. */
  partial?: boolean
  /** No message is known to have been delivered, but the outcome may be unknown. */
  uncertain?: boolean
  hasSecret?: boolean
}

export interface ProfileMutationResult extends ActionResult {
  profile?: AppProfileView
  config?: ConfigView
  /**
   * The committed profile/list state is correct, but a post-commit
   * cleanup step (connection/media teardown) failed. The panel must not
   * claim a complete cleanup when this is present.
   */
  warning?: string
}

export interface RefusedListResult extends ActionResult {
  entries: RefusedEntry[]
}

/**
 * The one-time app authorization flow. `authUrl` opens Feishu's confirm page;
 * `qrDataUri` is a PNG rendering of that URL (absent when rendering failed).
 *
 * The QR data URI is not a secret, but it still encodes the short-lived
 * authorization URL: do not log it. The app secret is deliberately absent; it
 * travels only from the QR module to the worker's `secrets.set` call. No
 * panel-visible type may carry it.
 */
export interface QrStartResult {
  ok: boolean
  sessionId?: string
  authUrl?: string
  /** `data:image/png;base64,...`, shown directly by the HTML panel. */
  qrDataUri?: string
  /** Seconds the authorization link stays valid. */
  expireIn?: number
  /** Profile the scan targets, when the panel named one. */
  profileId?: string
  error?: string
}

export type QrSessionStatus = 'polling' | 'success' | 'error' | 'cancelled'

/** Panel-visible progress of one authorization session. Never contains the secret. */
export interface QrUpdateEvent {
  sessionId: string
  status: QrSessionStatus
  appId?: string
  userOpenId?: string
  domain?: QrDomain
  /** The profile updated, or the one created after the scan. */
  profileId?: string
  error?: string
}

/** A redacted, config-only backup. Secrets are never part of this shape. */
export interface BackupExportResult extends ActionResult {
  json?: string
  filename?: string
}

export interface BackupPreview {
  added: number
  updated: number
  addedNames: string[]
  updatedNames: string[]
}

export interface BackupImportResult extends ActionResult {
  dryRun?: boolean
  preview?: BackupPreview
  config?: ConfigView
}

declare module 'orca' {
  interface PluginRequests {
    'config.get': { output: ConfigView }
    'config.save': { input: ConfigInput; output: ActionResult }
    'profile.create': {
      input: { name?: string; domain?: QrDomain } | undefined
      output: ProfileMutationResult
    }
    'profile.delete': {
      input: {
        profileId: string
        /**
         * Refuse unless the worker's current in-memory state still says the
         * profile is blank and has no stored secret. Used by panel cleanup
         * paths; an owner's explicit delete leaves it unset.
         */
        onlyIfBlank?: boolean
      }
      output: ProfileMutationResult
    }
    'secret.set': { input: { value: string; profileId?: string }; output: ActionResult }
    'secret.clear': { input: { profileId?: string } | undefined; output: ActionResult }
    'bots.list': { output: { bots: BotView[]; error?: string } }
    'chats.list': { input: { profileId?: string } | undefined; output: ChatListResult }
    'mappings.list': {
      input: { profileId?: string } | undefined
      output: SessionListResult
    }
    'mapping.sessions': {
      input: { profileId?: string; key: string }
      output: SessionCandidateResult
    }
    'mapping.rebind': {
      input: { profileId?: string; key: string; targetChatId: string }
      output: SessionMutationResult
    }
    'mapping.reset': {
      input: { profileId?: string; key: string }
      output: SessionMutationResult
    }
    'mapping.send': {
      input: { profileId?: string; key: string; text: string; clientRequestId?: string }
      output: ActionResult
    }
    'update.check': {
      input: { force?: boolean } | undefined
      output: UpdateCheckResult
    }
    'status.get': { output: StatusView }
    'bridge.connect': { input: { profileId?: string } | undefined; output: ActionResult }
    'bridge.disconnect': { input: { profileId?: string } | undefined; output: ActionResult }
    'qr.start': { input: { domain: QrDomain; profileId?: string }; output: QrStartResult }
    'qr.cancel': { input: { sessionId: string }; output: { ok: boolean } }
    'pairing.get': { input: { profileId?: string } | undefined; output: PairingResult }
    'pairing.generate': {
      input: { profileId?: string } | undefined
      output: PairingResult
    }
    'pairing.revoke': { input: { profileId?: string } | undefined; output: PairingResult }
    'refused.list': { input: { profileId?: string } | undefined; output: RefusedListResult }
    'refused.dismiss': {
      input: { profileId?: string; kind: RefusedKind; id: string }
      output: RefusedListResult
    }
    'refused.clear': { input: { profileId?: string } | undefined; output: RefusedListResult }
    'backup.export': { output: BackupExportResult }
    'backup.import': {
      input: { json: string; dryRun?: boolean }
      output: BackupImportResult
    }
    'app.upgradeUrl': {
      input: { profileId?: string; preset: AppUpgradePreset }
      output: AppUpgradeUrlResult
    }
    'probe.send': {
      input: { profileId?: string } | undefined
      output: ProbeSelfCheckResult
    }
    'groups.discovered.dismiss': {
      input: { profileId?: string; chatId: string }
      output: DiscoveredGroupsResult
    }
    'avatar.refresh': {
      input: { profileId?: string } | undefined
      output: AvatarRefreshResult
    }
    'logs.list': {
      /**
       * Omitting `profileId` reads only the global log ring; it never falls
       * back to the first profile's ring. `level` filters exact level.
       */
      input: { profileId?: string; level?: LogLevel } | undefined
      output: LogsListResult
    }
    'logs.clear': {
      /**
       * Omitting `profileId` clears only the global log ring; it never clears
       * (or falls back to) any profile's ring.
       */
      input: { profileId?: string } | undefined
      output: ActionResult
    }
  }
  interface PluginPanelEvents {
    'status.changed': StatusView
    'config.changed': ConfigView
    'qr.update': QrUpdateEvent
    'pairing.changed': { profileId: string; pairing: PairingView }
  }
}
