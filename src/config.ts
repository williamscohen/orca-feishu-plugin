// Non-secret configuration lives in the plugin's storage. The app secret never
// passes through here: it lives only in the plugin's encrypted secrets store.
import type { LastRefused, QrDomain } from './protocol'
import { REFUSED_ID_MAX_LENGTH } from './refused'
import { collapseInlineUnrenderable, sanitizeHandoffText } from './text'
import { truncateUtf16 } from './chunk'
import { normalizeReplyCardMode, type ReplyCardMode } from './reply-card'
import { isReservedBotName } from './route'

export type { ReplyCardMode } from './reply-card'

export type GroupReplyMode = 'in-place' | 'owner-dm'

export type AsyncReplyTitleMode = 'default' | 'custom' | 'hidden'

export const ASYNC_REPLY_TITLE_MODES: readonly AsyncReplyTitleMode[] = [
  'default',
  'custom',
  'hidden'
]

export function isAsyncReplyTitleMode(value: unknown): value is AsyncReplyTitleMode {
  return (
    typeof value === 'string' && (ASYNC_REPLY_TITLE_MODES as readonly string[]).includes(value)
  )
}

/** Missing or damaged values fall back to the default reply title mode. */
export function normalizeAsyncReplyTitleMode(value: unknown): AsyncReplyTitleMode {
  return isAsyncReplyTitleMode(value) ? value : 'default'
}

/** UTF-16 code units allowed for one custom async wait notice. */
export const MAX_ASYNC_WAIT_NOTICE_LENGTH = 300
/** UTF-16 code units allowed for a custom async reply title. */
export const MAX_ASYNC_REPLY_TITLE_LENGTH = 120

/**
 * Cleans the custom timeout notice shown when async push is on: newlines are
 * unified, controls/bidi/lone surrogates are stripped while `\n` and `\t`
 * survive, and the result is trimmed and bounded.
 */
export function normalizeAsyncWaitNotice(value: unknown): string {
  if (typeof value !== 'string') return ''
  const text = truncateUtf16(
    sanitizeHandoffText(value.replace(/\r\n?/g, '\n')).trim(),
    MAX_ASYNC_WAIT_NOTICE_LENGTH
  )
  return text.trimEnd()
}

/**
 * Cleans the custom async reply title: one line, no controls, trimmed and
 * bounded. An empty result falls back to the default title in the bridge.
 */
export function normalizeAsyncReplyTitleCustom(value: unknown): string {
  if (typeof value !== 'string') return ''
  const text = truncateUtf16(
    collapseInlineUnrenderable(value).replace(/\s+/g, ' ').trim(),
    MAX_ASYNC_REPLY_TITLE_LENGTH
  )
  return text.trimEnd()
}

export interface BridgeConfig {
  appId: string
  /**
   * Which open platform the app lives on. Feishu (China) is the default; Lark
   * (international) routes to `accounts.larksuite.com` and `Domain.Lark`.
   */
  domain: QrDomain
  botName: string
  dmAllowlist: string[]
  groupsEnabled: boolean
  groupAllowlist: string[]
  /**
   * Strict second-level allowlist of sender open_ids for group chats. Unlike
   * earlier versions an empty list allows nobody in a group: every group
   * message needs its sender's open_id here. QR onboarding adds the owner who
   * scanned, so a freshly authorized app works for that person out of the box.
   */
  groupSenderAllowlist: string[]
  /**
   * Where a group-triggered turn answers. `in-place` replies in the group; the
   * `owner-dm` mode sends nothing to the group (no reaction, no reply) and
   * delivers progress, result, failure and timeout privately to the triggering
   * sender, with an AppLink back to the original group.
   */
  groupReplyMode: GroupReplyMode
  /**
   * Keep one Orca conversation per group topic thread. When on, a group
   * message's mapping key adds the thread id (or the root message id) so two
   * threads in the same group never share context, and replies stay in their
   * thread. When off, group mapping is exactly the pre-0.5.0 per-chat behavior.
   */
  groupThreadMode: boolean
  /**
   * Other local Orca bots a Feishu message may route to with `/<BotName>`.
   * Empty disables routing; the primary `botName` always works without a
   * prefix. Names are matched case-insensitively and exactly.
   */
  routableBots: string[]
  /**
   * Add the OnIt reaction to the triggering message while it is processed
   * (falling back to EYES / THUMBSUP when the tenant rejects it). On by default;
   * failures are logged and never block the turn.
   */
  onItReaction: boolean
  /**
   * Post and update a progress card while the bot works. Off by default: the
   * card can expose thinking, tool arguments and output, so owners opt in.
   */
  showProgress: boolean
  /**
   * How long one Feishu message waits for the bot's reply, in minutes. The
   * bridge does not cancel the Orca turn; it only stops waiting and moves on.
   */
  replyTimeoutMinutes: number
  /**
   * When the foreground wait times out, keep watching the Orca chat in the
   * background (bounded, in memory) and push the eventual reply back to the
   * same Feishu conversation. On by default: long tasks need no setup.
   */
  asyncPushEnabled: boolean
  /**
   * Custom timeout notice when async push is on and the push goes to a DM
   * (private chats, and group `owner-dm` mode). Blank uses the default.
   */
  asyncWaitNoticeDm: string
  /**
   * Custom timeout notice when async push is on and the push lands in a group
   * (`in-place` group replies). Blank uses the default.
   */
  asyncWaitNoticeGroup: string
  /**
   * Final async reply header: `default`, `custom` (uses
   * `asyncReplyTitleCustom`) or `hidden` (no header at all).
   */
  asyncReplyTitleMode: AsyncReplyTitleMode
  /**
   * Custom async reply header text; `{bot}` expands to the bot name. Blank
   * falls back to the default header, never to hidden.
   */
  asyncReplyTitleCustom: string
  /**
   * Push Orca `Needs you` items to explicitly allowlisted owner DMs as
   * decision cards, so an owner can answer without opening Orca. On by default.
   */
  itemCardsEnabled: boolean
  /**
   * Download inbound Feishu images into a bounded temp cache and forward bot
   * replies that explicitly mark a local image. Independent from auto-save:
   * off means no inbound download (images degrade to a placeholder) and no
   * outbound local-image parsing/upload. On by default.
   */
  imageTransferEnabled: boolean
  /**
   * Download inbound Feishu files (text/code/log only, up to 3 files of 2 MB)
   * into the same bounded temp cache and let the bot upload explicit local
   * file links back. Independent from auto-save and from image transfer: off
   * means no inbound file download (placeholder) and no outbound file parsing.
   * On by default; changing it never reconnects.
   */
  fileTransferEnabled: boolean
  /**
   * When a message links a Feishu/Lark cloud document (`/docx/`, `/wiki/`,
   * `/docs/`), try to read its plain-text body with the app's tenant token and
   * append it to the handoff as untrusted reference material. Off means zero
   * document API calls. Uses only scopes the app already has; any missing
   * permission degrades to a short notice and never blocks the turn.
   */
  docReadingEnabled: boolean
  /**
   * How a forwarded bot reply is rendered. `smart` folds long replies into a
   * Card 2.0 panel, `compact` keeps a tighter first screen, `expanded` shows
   * the whole body without folding, and `classic` sends chunked markdown/plain
   * text (the pre-0.5.0 behavior). Changing it never reconnects.
   */
  replyCardMode: ReplyCardMode
  /**
   * Stream incremental assistant text into a CardKit 2.0 card while the bot is
   * working, then upgrade it in place to the final block-safe Card 2.0 when
   * done. Requires `cardkit:card:write` (auto-requested on QR onboarding); older
   * apps without the scope silently degrade to standard Card 2.0 replies.
   * Ignored in `classic` mode; changing it never reconnects.
   */
  streamingReplyEnabled: boolean
  /**
   * Append a minimal metadata footer (`Bot 名 · 用时 Xs`) to final Card 2.0
   * replies (coexists cleanly with the `owner-dm` return-to-group link). Off by
   * default to keep replies clean; changing it never reconnects.
   */
  replyCardMetaFooter: boolean
  /**
   * How many recent group messages one `@Bot` turn may read as untrusted
   * reference context. `0` (the default) disables the feature entirely; the
   * bridge never calls `im.message.list` unless this is greater than zero and
   * the tenant granted `im:message.group_msg` manually. Bounded by
   * `GROUP_RECENT_CONTEXT_MAX`.
   */
  groupRecentContextMessages: number
  /**
   * Per-group overrides of the global cap, as canonical `"<chat_id>=<count>"`
   * entries. An absent chat inherits the global value; `0` turns context off
   * for that group. The effective value is never above the global cap, so the
   * global setting stays a hard upper bound.
   */
  groupRecentContextOverrides: string[]
  /**
   * How group context is read for `@Bot` turns when `groupRecentContextMessages`
   * is enabled. `incremental` (default) fetches one bounded recent page and
   * only injects messages newer than this session's last cursor; `window`
   * keeps the pre-0.9 behavior of injecting the recent window every turn.
   * Topic mode still skips group history entirely.
   */
  groupContextMode: GroupContextMode
  /** Hold `Needs you` cards while the owner is actively using the desktop. */
  needsYouHoldWhenActive?: boolean
  /** Desktop idle threshold before a held card may be sent (minutes, 1–60). */
  needsYouIdleMinutes?: number
  /** Maximum hold time while the desktop stays active (minutes, 1–240). */
  needsYouHoldMaxMinutes?: number
  /** Optional Feishu in-app urgent reminder for sent decision cards. */
  needsYouUrgentMode?: NeedsYouUrgentMode
  /** Elapsed time before an `on-timeout` reminder fires (minutes, 1–120). */
  needsYouUrgentAfterMinutes?: number
  /**
   * Read-only group member allowlist, as canonical `"<chat_id>=<open_id>"`
   * entries. A matching member may trigger the bot only with a direct
   * @-mention in an allowlisted group, and every turn runs in the isolated
   * read-only namespace (pure-text Q&A only). Optional in Phase 1 so an older
   * config keeps loading; normalization supplies the default empty list.
   */
  groupReadOnlyAllowlist?: string[]
  /**
   * Let a full-trust group sender continue a topic without @-mentioning the
   * bot, but only inside a topic the bot already participates in. Off by
   * default; optional until the next phase adds it to the panel defaults.
   */
  groupThreadSticky?: boolean
}

/**
 * Normalized config: the optional Phase 1 fields are always materialized by
 * `normalizeConfig`/`cloneDefaultConfig`, while the panel-visible base type
 * keeps them optional until the next phase.
 */
export type NormalizedBridgeConfig = BridgeConfig & {
  needsYouHoldWhenActive: boolean
  needsYouIdleMinutes: number
  needsYouHoldMaxMinutes: number
  needsYouUrgentMode: NeedsYouUrgentMode
  needsYouUrgentAfterMinutes: number
  groupReadOnlyAllowlist: string[]
  groupThreadSticky: boolean
}

export type GroupContextMode = 'incremental' | 'window'

/** Optional in-app urgent delivery for a sent decision card. */
export type NeedsYouUrgentMode = 'off' | 'on-timeout' | 'always'
export const NEEDS_YOU_URGENT_MODES: readonly NeedsYouUrgentMode[] = ['off', 'on-timeout', 'always']
export function normalizeNeedsYouUrgentMode(value: unknown): NeedsYouUrgentMode {
  return value === 'on-timeout' || value === 'always' ? value : 'off'
}

export const NEEDS_YOU_IDLE_MINUTES = { default: 5, min: 1, max: 60 } as const
export const NEEDS_YOU_HOLD_MAX_MINUTES = { default: 10, min: 1, max: 240 } as const
export const NEEDS_YOU_URGENT_AFTER_MINUTES = { default: 10, min: 1, max: 120 } as const

function normalizeBoundedMinutes(value: unknown, spec: { default: number; min: number; max: number }): number {
  let parsed: number
  if (typeof value === 'number') parsed = value
  else if (typeof value === 'string' && value.trim() !== '') parsed = Number(value)
  else return spec.default
  if (!Number.isFinite(parsed)) return spec.default
  const whole = Math.trunc(parsed)
  return Math.min(spec.max, Math.max(spec.min, whole))
}

/** Idle threshold for holding a "Needs you" card on an active desktop (minutes, 1–60). */
export function normalizeNeedsYouIdleMinutes(value: unknown): number {
  return normalizeBoundedMinutes(value, NEEDS_YOU_IDLE_MINUTES)
}

/** Maximum time a "Needs you" card may be held while the desktop stays active (minutes, 1–240). */
export function normalizeNeedsYouHoldMaxMinutes(value: unknown): number {
  return normalizeBoundedMinutes(value, NEEDS_YOU_HOLD_MAX_MINUTES)
}

/** Elapsed time before an `on-timeout` in-app urgent reminder fires (minutes, 1–120). */
export function normalizeNeedsYouUrgentAfterMinutes(value: unknown): number {
  return normalizeBoundedMinutes(value, NEEDS_YOU_URGENT_AFTER_MINUTES)
}

/** Only the explicit `window` mode is distinct; absent or damaged means incremental. */
export function normalizeGroupContextMode(value: unknown): GroupContextMode {
  return value === 'window' ? 'window' : 'incremental'
}

export const STORAGE_KEYS = {
  config: 'config',
  mappings: 'mappings',
  lastRefused: 'lastRefused',
  refusedHistory: 'refusedHistory',
  lastStatus: 'lastStatus',
  /** Bounded `"<itemNumber>:<askEventId>"` history; never part of a backup. */
  pushedItems: 'pushedItems',
  /**
   * Bounded metadata of sent decision cards (message id -> item/ask/title
   * references only; no option text or message body); never part of a backup.
   */
  decisionCards: 'decisionCards',
  /** Last fetched bot avatar (`data:image/...;base64,...`); never part of a backup. */
  avatar: 'avatar',
  /**
   * Recovery metadata for handoffs sent but not yet answered (no message
   * text, names, paths or secrets). Never part of a backup.
   */
  openRuns: 'openRuns',
  /** Bounded `messageId`/ref ring of delivered replies; never part of a backup. */
  deliveredRefs: 'deliveredRefs',
  /**
   * Bounded metadata of groups where the bot was mentioned but refused
   * (`chatId`, optional name, lastSeenAt, count). Never message bodies and
   * never part of a backup.
   */
  discoveredGroups: 'discoveredGroups'
} as const

/**
 * The legacy single-app secret key. A `default` profile keeps using it so an
 * upgrade never asks the owner to paste the App Secret again. In Orca the
 * plugin's own store is namespaced by plugin id, which is why this is
 * conceptually `feishu.appSecret`.
 */
export const SECRET_KEY = 'appSecret'

/** The profile migrated from `v0.3.x`; it keeps the legacy secret and mapping keys. */
export const DEFAULT_PROFILE_ID = 'default'

/** Bounded fan-out: one worker runs at most this many Feishu apps at once. */
export const MAX_APPS = 10

/** A profile id is display-free and safe to embed in a storage or secret key. */
export const PROFILE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,48}$/

export function isValidProfileId(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_ID_PATTERN.test(value)
}

export interface ReconnectOnSaveInput {
  /** A Feishu channel is already open. */
  hasChannel: boolean
  previousAppId: string
  nextAppId: string
  /**
   * Request-only flag set by the panel's Connect button, which saves the form
   * and then calls `bridge.connect` itself. It is never persisted.
   */
  skipReconnect?: boolean
}

/**
 * A saved App ID change needs a fresh Feishu connection (one app, one long
 * connection). When the panel drives the connection itself it sets
 * `skipReconnect`, so the save must not start a second one.
 */
export function shouldReconnectOnSave(input: ReconnectOnSaveInput): boolean {
  return (
    input.hasChannel &&
    input.previousAppId !== input.nextAppId &&
    input.skipReconnect !== true
  )
}

export interface ReconnectOnProfileChangeInput {
  /** A Feishu channel is already open. */
  hasChannel: boolean
  /** The profile has a stored App Secret, so it can actually connect. */
  hasSecret: boolean
  /** Set by the panel's Connect button, which connects itself afterwards. */
  skipReconnect?: boolean
}

/**
 * Whether saving an existing profile's changes must refresh its connection:
 * a live app whose App ID or domain changed, or an app turned back on after
 * being disabled (its keychain entry is still there). A plain text or allowlist
 * save keeps the current connection.
 */
export function shouldReconnectProfileChange(
  previous: Pick<AppProfileConfig, 'appId' | 'domain' | 'enabled'>,
  next: Pick<AppProfileConfig, 'appId' | 'domain' | 'enabled'>,
  input: ReconnectOnProfileChangeInput
): boolean {
  if (input.skipReconnect === true) return false
  if (input.hasChannel && (previous.appId !== next.appId || previous.domain !== next.domain)) {
    return true
  }
  return previous.enabled === false && next.enabled === true && input.hasSecret
}

export const REPLY_TIMEOUT_MINUTES = { min: 1, max: 60, default: 2 } as const

/**
 * The hard ceiling for recent group context. Feishu's `im.message.list` caps
 * `page_size` at 50; keeping the same bound here means one turn can never ask
 * for an unbounded history read.
 */
export const GROUP_RECENT_CONTEXT_MAX = 50

/** One group chat's override entry: `oc_xxx=12`. */
const GROUP_OVERRIDE_PATTERN = /^(oc_[^\s=]{1,200})=(\d{1,3})$/

/** A count is an integer from 0 to the hard ceiling; anything else is 0. */
export function normalizeGroupRecentContextMessages(value: unknown): number {
  let parsed: number
  if (typeof value === 'number') parsed = value
  else if (typeof value === 'string' && value.trim() !== '') parsed = Number(value)
  else return 0
  if (!Number.isFinite(parsed)) return 0
  return Math.min(GROUP_RECENT_CONTEXT_MAX, Math.max(0, Math.trunc(parsed)))
}

/**
 * Normalizes the per-group override list. Entries are canonicalized to
 * `"<chat_id>=<count>"`, invalid lines are dropped, and a duplicated chat id
 * keeps its last value. The list is bounded so a pasted file cannot grow it
 * without limit.
 */
export function normalizeGroupRecentContextOverrides(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Map<string, number>()
  for (const item of raw.slice(0, 200)) {
    if (typeof item !== 'string') continue
    for (const line of item.split(/\r?\n/)) {
      const match = GROUP_OVERRIDE_PATTERN.exec(line.trim())
      if (!match) continue
      const count = normalizeGroupRecentContextMessages(match[2])
      seen.set(match[1], count)
    }
  }
  return [...seen.entries()]
    .slice(0, GROUP_RECENT_CONTEXT_MAX)
    .map(([chatId, count]) => `${chatId}=${count}`)
}

/** The override a group configured, or `undefined` when it inherits. */
export function groupRecentContextOverride(
  overrides: readonly string[],
  chatId: string
): number | undefined {
  for (const entry of overrides) {
    const match = GROUP_OVERRIDE_PATTERN.exec(entry)
    if (match && match[1] === chatId) return normalizeGroupRecentContextMessages(match[2])
  }
  return undefined
}

/**
 * The effective context limit for one group: the global switch must be on,
 * and a per-group override may only lower (or turn off) that global cap.
 */
export function groupRecentContextLimit(
  config: Pick<BridgeConfig, 'groupRecentContextMessages' | 'groupRecentContextOverrides'>,
  chatId: string
): number {
  const global = normalizeGroupRecentContextMessages(config.groupRecentContextMessages)
  if (global <= 0) return 0
  const override = groupRecentContextOverride(config.groupRecentContextOverrides ?? [], chatId)
  if (override === undefined) return global
  return Math.min(global, override)
}

/** Bounds the routing allowlist; the panel only offers local bots anyway. */
export const MAX_ROUTABLE_BOTS = 20

/** Bounded read-only group member entries; defeats an unbounded pasted list. */
export const MAX_GROUP_READ_ONLY_ALLOWLIST = 500

/**
 * One group read-only entry must name both a group chat and a member. Entries
 * are strictly one `oc_…=ou_…` pair per line: commas are not separators and
 * may not appear inside either id, so a joined `oc_a=ou_1,oc_b` line is
 * rejected instead of accidentally matching a prefix as one pair.
 */
const GROUP_READ_ONLY_PATTERN = /^(oc_[^\s=,]{1,200})=(ou_[^\s=,]{1,200})$/

/**
 * Normalizes the group read-only allowlist. Entries are canonicalized to
 * `"<chat_id>=<open_id>"`, invalid lines are dropped, duplicates collapse and
 * the list is bounded. Only explicit `oc_…=ou_…` pairs survive: wildcards and
 * non-open_id ids fail closed.
 */
export function normalizeGroupReadOnlyAllowlist(raw: unknown): string[] {
  if (typeof raw === 'string') return normalizeGroupReadOnlyAllowlist([raw])
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    for (const line of item.split(/\r?\n/)) {
      const value = line.trim()
      if (!value || value.startsWith('#')) continue
      const match = GROUP_READ_ONLY_PATTERN.exec(value)
      if (!match) continue
      const canonical = `${match[1]}=${match[2]}`
      if (seen.has(canonical)) continue
      seen.add(canonical)
      out.push(canonical)
      if (out.length >= MAX_GROUP_READ_ONLY_ALLOWLIST) return out
    }
  }
  return out
}

/** True when `(chatId, senderId)` has an explicit read-only entry. */
export function isGroupReadOnlyAllowed(
  raw: readonly string[] | undefined,
  chatId: string,
  senderId: string
): boolean {
  if (!Array.isArray(raw) || !chatId || !senderId) return false
  const pair = `${chatId}=${senderId}`
  return raw.includes(pair)
}

/** True only when every prerequisite for sticky topic replies is configured. */
export function isGroupThreadStickyEnabled(
  config: Pick<BridgeConfig, 'groupsEnabled' | 'groupThreadMode' | 'groupThreadSticky'>
): boolean {
  return (
    config.groupsEnabled === true &&
    config.groupThreadMode === true &&
    config.groupThreadSticky === true
  )
}

/**
 * Minutes one message may wait for a reply. A finite number (or a numeric
 * string) is truncated and clamped to 1–60; anything else falls back to 2.
 */
export function normalizeReplyTimeoutMinutes(value: unknown): number {
  let parsed: number
  if (typeof value === 'number') {
    parsed = value
  } else if (typeof value === 'string' && value.trim() !== '') {
    parsed = Number(value)
  } else {
    return REPLY_TIMEOUT_MINUTES.default
  }
  if (!Number.isFinite(parsed)) return REPLY_TIMEOUT_MINUTES.default
  const whole = Math.trunc(parsed)
  return Math.min(REPLY_TIMEOUT_MINUTES.max, Math.max(REPLY_TIMEOUT_MINUTES.min, whole))
}

export const DEFAULT_CONFIG: BridgeConfig = {
  appId: '',
  domain: 'feishu',
  botName: '',
  dmAllowlist: [],
  groupsEnabled: false,
  groupAllowlist: [],
  groupSenderAllowlist: [],
  groupReplyMode: 'in-place',
  groupThreadMode: false,
  routableBots: [],
  onItReaction: true,
  showProgress: false,
  replyTimeoutMinutes: REPLY_TIMEOUT_MINUTES.default,
  asyncPushEnabled: true,
  asyncWaitNoticeDm: '',
  asyncWaitNoticeGroup: '',
  asyncReplyTitleMode: 'default',
  asyncReplyTitleCustom: '',
  itemCardsEnabled: true,
  imageTransferEnabled: true,
  fileTransferEnabled: true,
  docReadingEnabled: true,
  replyCardMode: 'smart',
  streamingReplyEnabled: true,
  replyCardMetaFooter: false,
  groupRecentContextMessages: 0,
  groupRecentContextOverrides: [],
  groupContextMode: 'incremental'
}

/** A copy of the defaults with fresh arrays, so callers never share `DEFAULT_CONFIG` state. */
export function cloneDefaultConfig(): NormalizedBridgeConfig {
  return {
    ...DEFAULT_CONFIG,
    dmAllowlist: [...DEFAULT_CONFIG.dmAllowlist],
    groupAllowlist: [...DEFAULT_CONFIG.groupAllowlist],
    groupSenderAllowlist: [...DEFAULT_CONFIG.groupSenderAllowlist],
    routableBots: [...DEFAULT_CONFIG.routableBots],
    groupRecentContextOverrides: [...DEFAULT_CONFIG.groupRecentContextOverrides],
    groupContextMode: 'incremental',
    needsYouHoldWhenActive: false,
    needsYouIdleMinutes: NEEDS_YOU_IDLE_MINUTES.default,
    needsYouHoldMaxMinutes: NEEDS_YOU_HOLD_MAX_MINUTES.default,
    needsYouUrgentMode: 'off',
    needsYouUrgentAfterMinutes: NEEDS_YOU_URGENT_AFTER_MINUTES.default,
    groupReadOnlyAllowlist: [],
    groupThreadSticky: false
  }
}

/** Trims each line, drops blanks and `#` comments, and removes duplicates. */
export function normalizeStringList(raw: unknown): string[] {
  if (typeof raw === 'string') return normalizeStringList([raw])
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    for (const line of item.split(/\r?\n/)) {
      const value = line.trim()
      if (!value || value.startsWith('#')) continue
      if (seen.has(value)) continue
      seen.add(value)
      out.push(value)
    }
  }
  return out
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Reads a stored config value defensively: unknown or damaged shapes fall back to defaults. */
export function normalizeConfig(raw: unknown): NormalizedBridgeConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return cloneDefaultConfig()
  const value = raw as Record<string, unknown>
  return {
    appId: asString(value.appId),
    // Only the international brand is distinct; missing or damaged means Feishu.
    domain: value.domain === 'lark' ? 'lark' : 'feishu',
    botName: asString(value.botName),
    dmAllowlist: normalizeStringList(value.dmAllowlist),
    groupsEnabled: value.groupsEnabled === true,
    groupAllowlist: normalizeStringList(value.groupAllowlist),
    // An absent or empty list is strict: groups then accept nobody. Keeping
    // the value (rather than inserting the owner implicitly here) preserves
    // what the panel shows; QR onboarding adds the scanning owner explicitly.
    groupSenderAllowlist: normalizeStringList(value.groupSenderAllowlist),
    // Only the explicit private mode is distinct; anything else replies in place.
    groupReplyMode: value.groupReplyMode === 'owner-dm' ? 'owner-dm' : 'in-place',
    // Off by default: only an explicit `true` enables per-thread isolation, so
    // an older config keeps the exact pre-0.5.0 group mapping.
    groupThreadMode: value.groupThreadMode === true,
    // A `thread:`-prefixed or NUL-containing name would make the routed mapping
    // key ambiguous with a topic key, so such names never become routable.
    routableBots: normalizeStringList(value.routableBots)
      .filter((name) => !isReservedBotName(name))
      .slice(0, MAX_ROUTABLE_BOTS),
    // On by default. Only an explicit `false` turns the reaction off; an older
    // config (field absent) gets the new default, and a damaged value stays on.
    onItReaction: value.onItReaction !== false,
    // Opt-in only: an older config without the field, or a damaged value,
    // stays off rather than silently enabling rich progress cards.
    showProgress: value.showProgress === true,
    // Missing or damaged means the 2-minute default, clamped to 1–60.
    replyTimeoutMinutes: normalizeReplyTimeoutMinutes(value.replyTimeoutMinutes),
    // On by default: only an explicit `false` opts out, so a v0.4.0 upgrade
    // gets the zero-config background push.
    asyncPushEnabled: value.asyncPushEnabled !== false,
    asyncWaitNoticeDm: normalizeAsyncWaitNotice(value.asyncWaitNoticeDm),
    asyncWaitNoticeGroup: normalizeAsyncWaitNotice(value.asyncWaitNoticeGroup),
    asyncReplyTitleMode: normalizeAsyncReplyTitleMode(value.asyncReplyTitleMode),
    asyncReplyTitleCustom: normalizeAsyncReplyTitleCustom(value.asyncReplyTitleCustom),
    itemCardsEnabled: value.itemCardsEnabled !== false,
    // On by default: only an explicit `false` opts out, so an older config
    // keeps the new image capability without any migration.
    imageTransferEnabled: value.imageTransferEnabled !== false,
    // On by default for the same reason as images: an older config keeps the
    // new capability without a migration, and only an explicit `false` opts out.
    fileTransferEnabled: value.fileTransferEnabled !== false,
    // On by default: only an explicit `false` opts out, so an older config
    // keeps the new cloud-document reading capability without a migration.
    docReadingEnabled: value.docReadingEnabled !== false,
    // An older config (field absent) or a damaged value reads as the
    // recommended `smart` mode; a plain setting change never reconnects.
    replyCardMode: normalizeReplyCardMode(value.replyCardMode),
    // On by default: only an explicit `false` disables CardKit 2.0 streaming;
    // older apps without the scope degrade silently per connection.
    streamingReplyEnabled: value.streamingReplyEnabled !== false,
    // Opt-in only: keep replies clean by default; only an explicit `true`
    // appends the `Bot 名 · 用时 Xs` footer to final Card 2.0 replies.
    replyCardMetaFooter: value.replyCardMetaFooter === true,
    // Off by default: an older config, or one without the field, never reads
    // group history. Only an explicit positive value enables it.
    groupRecentContextMessages: normalizeGroupRecentContextMessages(
      value.groupRecentContextMessages
    ),
    groupRecentContextOverrides: normalizeGroupRecentContextOverrides(
      value.groupRecentContextOverrides
    ),
    // Incremental by default: an older config (field absent) gets the bounded
    // cursor behavior without any migration; `window` restores the old window.
    groupContextMode: normalizeGroupContextMode(value.groupContextMode),
    // Opt-in only: hold cards only when explicitly enabled; absent/damaged is off.
    needsYouHoldWhenActive: value.needsYouHoldWhenActive === true,
    needsYouIdleMinutes: normalizeNeedsYouIdleMinutes(value.needsYouIdleMinutes),
    needsYouHoldMaxMinutes: normalizeNeedsYouHoldMaxMinutes(value.needsYouHoldMaxMinutes),
    // Off unless explicitly chosen: never pre-request urgent scopes or send reminders.
    needsYouUrgentMode: normalizeNeedsYouUrgentMode(value.needsYouUrgentMode),
    needsYouUrgentAfterMinutes: normalizeNeedsYouUrgentAfterMinutes(
      value.needsYouUrgentAfterMinutes
    ),
    // Phase 1 optional fields: normalization always materializes the safe
    // defaults even though DEFAULT_CONFIG stays unchanged until the next phase.
    groupReadOnlyAllowlist: normalizeGroupReadOnlyAllowlist(value.groupReadOnlyAllowlist),
    groupThreadSticky: value.groupThreadSticky === true
  }
}

/**
 * One Feishu app plus the configuration that used to be the only app. `id` is
 * a stable key (never shown); the panel edits `name`.
 */
export interface AppProfileConfig extends BridgeConfig {
  id: string
  name: string
  enabled: boolean
}

/**
 * Normalized app profile: always carries the Phase 1 fields as concrete
 * values after `normalizeAppProfile`/`emptyAppProfile`.
 */
export type NormalizedAppProfileConfig = AppProfileConfig & {
  groupReadOnlyAllowlist: string[]
  groupThreadSticky: boolean
}

export const DEFAULT_APP_NAME = 'Feishu App'

/** A display name is panel/log text: one line, no controls, at most 80 units. */
export const MAX_APP_NAME_LENGTH = 80

/**
 * Cleans an app display name. The value comes from the panel or an untrusted
 * backup and is shown in the panel, the status bar and logs, so C0/C1 controls,
 * bidi and other format characters collapse into spaces and the length is
 * bounded. An empty result falls back to the caller's default.
 */
export function sanitizeAppName(value: unknown): string {
  const text = asString(value)
  const cleaned = collapseInlineUnrenderable(text).replace(/\s+/g, ' ').trim()
  return truncateUtf16(cleaned, MAX_APP_NAME_LENGTH).trimEnd()
}

/**
 * True when a profile has no substantive configuration: the default display
 * name, no App ID/bot/allowlists/routing, and every switch at its default. Used
 * to reuse a leftover "+ 添加机器人" profile instead of piling up more, and to
 * let the panel clean up such profiles. Secrets are checked by the caller
 * (`hasSecret` is runtime state, not part of a profile config).
 */
export function isBlankAppProfile(app: AppProfileConfig): boolean {
  return (
    app.appId.trim() === '' &&
    app.name.trim() === DEFAULT_APP_NAME &&
    app.enabled === true &&
    app.domain === DEFAULT_CONFIG.domain &&
    app.botName.trim() === '' &&
    app.dmAllowlist.length === 0 &&
    app.groupsEnabled === DEFAULT_CONFIG.groupsEnabled &&
    app.groupAllowlist.length === 0 &&
    app.groupSenderAllowlist.length === 0 &&
    app.groupReplyMode === DEFAULT_CONFIG.groupReplyMode &&
    app.groupThreadMode === DEFAULT_CONFIG.groupThreadMode &&
    app.routableBots.length === 0 &&
    app.onItReaction === DEFAULT_CONFIG.onItReaction &&
    app.showProgress === DEFAULT_CONFIG.showProgress &&
    app.replyTimeoutMinutes === DEFAULT_CONFIG.replyTimeoutMinutes &&
    app.asyncPushEnabled === DEFAULT_CONFIG.asyncPushEnabled &&
    app.asyncWaitNoticeDm === '' &&
    app.asyncWaitNoticeGroup === '' &&
    app.asyncReplyTitleMode === 'default' &&
    app.asyncReplyTitleCustom === '' &&
    app.itemCardsEnabled === DEFAULT_CONFIG.itemCardsEnabled &&
    app.imageTransferEnabled === DEFAULT_CONFIG.imageTransferEnabled &&
    app.fileTransferEnabled === DEFAULT_CONFIG.fileTransferEnabled &&
    app.docReadingEnabled === DEFAULT_CONFIG.docReadingEnabled &&
    app.replyCardMode === DEFAULT_CONFIG.replyCardMode &&
    app.streamingReplyEnabled === DEFAULT_CONFIG.streamingReplyEnabled &&
    app.replyCardMetaFooter === DEFAULT_CONFIG.replyCardMetaFooter &&
    app.groupRecentContextMessages === DEFAULT_CONFIG.groupRecentContextMessages &&
    app.groupRecentContextOverrides.length === 0 &&
    app.groupContextMode === DEFAULT_CONFIG.groupContextMode
  )
}

/** A new profile with the given id and otherwise default configuration. */
export function emptyAppProfile(id: string, name = ''): NormalizedAppProfileConfig {
  return {
    id,
    name: sanitizeAppName(name) || DEFAULT_APP_NAME,
    enabled: true,
    ...cloneDefaultConfig()
  }
}

/**
 * Reads one profile defensively. A missing or malformed id falls back to
 * `fallbackId`; the legacy single-app config therefore becomes `default`.
 */
export function normalizeAppProfile(
  raw: unknown,
  fallbackId: string = DEFAULT_PROFILE_ID
): NormalizedAppProfileConfig {
  const value =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {}
  const config = normalizeConfig(value)
  return {
    ...config,
    id: isValidProfileId(value.id) ? value.id : fallbackId,
    name: sanitizeAppName(value.name) || sanitizeAppName(config.botName) || DEFAULT_APP_NAME,
    // Only an explicit false disables a profile; a legacy config enables it.
    enabled: value.enabled !== false
  }
}

export interface NormalizedAppProfiles {
  apps: AppProfileConfig[]
  /** True when a `v0.3.x` single-app config was found and converted. */
  migrated: boolean
}

/**
 * Reads either the new `{ apps: [...] }` shape or a `v0.3.x` single-app config.
 * Duplicate ids are repaired so two profiles never share a secret/mapping key.
 */
export function normalizeAppProfiles(raw: unknown): NormalizedAppProfiles {
  let list: unknown[] = []
  let migrated = false
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const value = raw as Record<string, unknown>
    if (Array.isArray(value.apps)) {
      list = value.apps
    } else if (Object.keys(value).length > 0) {
      // The pre-0.4.0 shape: one app's fields at the top level.
      list = [value]
      migrated = true
    }
  } else if (Array.isArray(raw)) {
    // Be forgiving about an array written by an early build.
    list = raw
  }

  const used = new Set<string>()
  const apps: AppProfileConfig[] = []
  for (const item of list.slice(0, MAX_APPS)) {
    const fallback = apps.length === 0 ? DEFAULT_PROFILE_ID : nextProfileId(used)
    const profile = normalizeAppProfile(item, fallback)
    if (used.has(profile.id)) profile.id = nextProfileId(used)
    used.add(profile.id)
    apps.push(profile)
  }
  if (apps.length === 0) apps.push(emptyAppProfile(DEFAULT_PROFILE_ID))
  return { apps, migrated }
}

/** A fresh `app_<8>` id that is not in `used`; ids stay within PROFILE_ID_PATTERN. */
export function nextProfileId(used: Iterable<string> = []): string {
  const taken = new Set(used)
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const source =
      typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
    const id = `app_${source.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)}`
    if (!taken.has(id) && isValidProfileId(id)) return id
  }
  // Unreachable in practice; keeps the return type honest.
  return `app_${Math.random().toString(36).slice(2, 10)}`
}

/**
 * The first non-empty App ID configured twice, or null. Empty App IDs are
 * drafts in progress and may repeat.
 */
export function findDuplicateAppId(
  apps: readonly Pick<AppProfileConfig, 'appId'>[]
): string | null {
  const seen = new Set<string>()
  for (const app of apps) {
    const id = app.appId.trim()
    if (!id) continue
    if (seen.has(id)) return id
    seen.add(id)
  }
  return null
}

/** Legacy key for `default`, an isolated key for every newly added profile. */
export function secretKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID ? SECRET_KEY : `${SECRET_KEY}.${profileId}`
}

/** Legacy mapping key for `default`, a scoped key for every other profile. */
export function mappingKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID
    ? STORAGE_KEYS.mappings
    : `${STORAGE_KEYS.mappings}.${profileId}`
}

/** Legacy-adjacent refused history key; the old single value is migrated on read. */
export function refusedHistoryKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID
    ? STORAGE_KEYS.refusedHistory
    : `${STORAGE_KEYS.refusedHistory}.${profileId}`
}

/** Per-profile dedupe history of pushed decision cards; never exported. */
export function pushedItemsKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID
    ? STORAGE_KEYS.pushedItems
    : `${STORAGE_KEYS.pushedItems}.${profileId}`
}

/** Per-profile decision-card metadata; never exported and cleaned on profile delete. */
export function decisionCardsKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID
    ? STORAGE_KEYS.decisionCards
    : `${STORAGE_KEYS.decisionCards}.${profileId}`
}

/** Per-profile cached bot avatar; never exported and cleaned on profile delete. */
export function avatarKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID
    ? STORAGE_KEYS.avatar
    : `${STORAGE_KEYS.avatar}.${profileId}`
}

/** Per-profile restart-recovery metadata; never exported and cleaned on delete. */
export function openRunsKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID
    ? STORAGE_KEYS.openRuns
    : `${STORAGE_KEYS.openRuns}.${profileId}`
}

/** Per-profile delivered-reply ref ring; never exported and cleaned on delete. */
export function deliveredRefsKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID
    ? STORAGE_KEYS.deliveredRefs
    : `${STORAGE_KEYS.deliveredRefs}.${profileId}`
}

/** Per-profile discovered-group metadata; never exported and cleaned on delete. */
export function discoveredGroupsKeyForProfile(profileId: string): string {
  return profileId === DEFAULT_PROFILE_ID
    ? STORAGE_KEYS.discoveredGroups
    : `${STORAGE_KEYS.discoveredGroups}.${profileId}`
}

/** Display name: the configured name, else the bound bot, else a generic label. */
export function profileDisplayName(app: Pick<AppProfileConfig, 'name' | 'botName'>): string {
  return sanitizeAppName(app.name) || sanitizeAppName(app.botName) || DEFAULT_APP_NAME
}

/** Stores only an allowlist denial's source, never its message text. */
export function normalizeRefused(raw: unknown): LastRefused | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const kind = value.kind
  const id =
    typeof value.id === 'string'
      ? collapseInlineUnrenderable(value.id).trim().slice(0, REFUSED_ID_MAX_LENGTH)
      : ''
  const at = typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : 0
  if ((kind !== 'dm' && kind !== 'group' && kind !== 'group-sender') || !id) return null
  return { kind, id, at }
}
