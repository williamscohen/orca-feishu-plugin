// Non-secret configuration lives in the plugin's storage. The app secret never
// passes through here: it lives only in the plugin's encrypted secrets store.
import type { LastRefused, QrDomain } from './protocol'
import { REFUSED_ID_MAX_LENGTH } from './refused'
import { collapseInlineUnrenderable } from './text'

export type GroupReplyMode = 'in-place' | 'owner-dm'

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
}

export const STORAGE_KEYS = {
  config: 'config',
  mappings: 'mappings',
  lastRefused: 'lastRefused',
  lastStatus: 'lastStatus'
} as const

export const SECRET_KEY = 'appSecret'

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

export const REPLY_TIMEOUT_MINUTES = { min: 1, max: 60, default: 2 } as const

/** Bounds the routing allowlist; the panel only offers local bots anyway. */
export const MAX_ROUTABLE_BOTS = 20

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
  routableBots: [],
  onItReaction: true,
  showProgress: false,
  replyTimeoutMinutes: REPLY_TIMEOUT_MINUTES.default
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
export function normalizeConfig(raw: unknown): BridgeConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_CONFIG }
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
    routableBots: normalizeStringList(value.routableBots).slice(0, MAX_ROUTABLE_BOTS),
    // On by default. Only an explicit `false` turns the reaction off; an older
    // config (field absent) gets the new default, and a damaged value stays on.
    onItReaction: value.onItReaction !== false,
    // Opt-in only: an older config without the field, or a damaged value,
    // stays off rather than silently enabling rich progress cards.
    showProgress: value.showProgress === true,
    // Missing or damaged means the 2-minute default, clamped to 1–60.
    replyTimeoutMinutes: normalizeReplyTimeoutMinutes(value.replyTimeoutMinutes)
  }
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
