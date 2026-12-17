// Pure display/formatting helpers for the console panel. No DOM or Orca API
// access so they can be exercised from `node --test` directly.
import type {
  LogEntryView,
  LogLevel,
  ProfileStatusView,
  SessionBindingView,
  StatusView
} from '../protocol'

export const MAX_AVATAR_DATA_URI_LENGTH = 512 * 1024

const AVATAR_DATA_URI_RE =
  /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/

/**
 * Accepts only bounded inline raster avatars supplied by the worker. Any
 * remote URL, SVG (scriptable), malformed or oversized value is treated as
 * absent so the panel falls back to a monogram and never makes a network
 * request for an avatar.
 */
export function safeAvatarDataUri(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (value.length === 0 || value.length > MAX_AVATAR_DATA_URI_LENGTH) {
    return undefined
  }
  const match = AVATAR_DATA_URI_RE.exec(value)
  if (!match) return undefined
  const payload = match[2]
  if (payload.length < 4 || payload.length % 4 === 1) return undefined
  return value
}

/** Two-character monogram used when no validated avatar is available. */
export function monogramFor(name: string | undefined | null): string {
  const trimmed = (name ?? '').trim()
  if (!trimmed) return 'FB'
  const words = trimmed.split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    const first = Array.from(words[0])[0] ?? ''
    const second = Array.from(words[1])[0] ?? ''
    return (first + second).toUpperCase() || 'FB'
  }
  const chars = Array.from(words[0])
  return chars.slice(0, 2).join('').toUpperCase() || 'FB'
}

function trimFixed(value: number, digits: number): string {
  const fixed = value.toFixed(digits)
  return fixed.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1')
}

/** Compact human duration: `420 ms`, `3.2 s`, `2m 05s`, `1h 12m`, `2d 3h`. */
export function formatDuration(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${trimFixed(ms / 1000, 1)} s`
  const totalSeconds = Math.round(ms / 1000)
  if (totalSeconds < 3600) {
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`
  }
  if (totalSeconds < 86_400) {
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    return `${hours}h ${String(minutes).padStart(2, '0')}m`
  }
  const days = Math.floor(totalSeconds / 86_400)
  const hours = Math.floor((totalSeconds % 86_400) / 3600)
  return `${days}d ${hours}h`
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** Local wall-clock `HH:MM:SS` for log rows; `—` when the timestamp is invalid. */
export function formatLocalTime(at: number | null | undefined): string {
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return '—'
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return '—'
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

/** Local `YYYY-MM-DD HH:MM:SS`. */
export function formatLocalDateTime(at: number | null | undefined): string {
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return '—'
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return '—'
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`
}

export type RelativeTimeKind = 'just-now' | 'minutes' | 'hours' | 'days' | 'unknown'

/** Buckets a timestamp relative to `now`; the caller localizes with `t()`. */
export function relativeTimeParts(
  at: number | null | undefined,
  now: number
): { kind: RelativeTimeKind; n: number } {
  if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) {
    return { kind: 'unknown', n: 0 }
  }
  const diff = Math.max(0, now - at)
  if (diff < 60_000) return { kind: 'just-now', n: 0 }
  if (diff < 3_600_000) return { kind: 'minutes', n: Math.floor(diff / 60_000) }
  if (diff < 86_400_000) return { kind: 'hours', n: Math.floor(diff / 3_600_000) }
  return { kind: 'days', n: Math.floor(diff / 86_400_000) }
}

export type TranslateFn = (
  key: string,
  params?: Record<string, string | number>
) => string

export function formatRelativeTime(
  at: number | null | undefined,
  now: number,
  tr: TranslateFn
): string {
  const parts = relativeTimeParts(at, now)
  switch (parts.kind) {
    case 'just-now':
      return tr('relativeJustNow')
    case 'minutes':
      return tr('relativeMinutes', { n: parts.n })
    case 'hours':
      return tr('relativeHours', { n: parts.n })
    case 'days':
      return tr('relativeDays', { n: parts.n })
    default:
      return tr('timeUnknown')
  }
}

export type LogLevelFilter = 'all' | LogLevel

export const LOG_LEVEL_FILTERS: readonly LogLevelFilter[] = [
  'all',
  'info',
  'warn',
  'error'
]

/** Filters diagnostic rows by level; `all` keeps every entry in order. */
export function filterLogEntries(
  entries: readonly LogEntryView[],
  level: LogLevelFilter
): LogEntryView[] {
  if (level === 'all') return entries.slice()
  return entries.filter((entry) => entry.level === level)
}

/** Plain-text export of the currently visible log rows. */
export function formatLogsText(
  entries: readonly LogEntryView[],
  formatTime: (at: number) => string = formatLocalTime
): string {
  return entries
    .map((entry) => {
      const level = String(entry.level || 'info').toUpperCase()
      const scope = entry.scope ? `[${entry.scope}] ` : ''
      return `${formatTime(entry.at)} ${level} ${scope}${entry.message}`
    })
    .join('\n')
}

export type BindingScopeFilter = 'all' | 'dm' | 'group' | 'topic'

export const BINDING_SCOPE_FILTERS: readonly BindingScopeFilter[] = [
  'all',
  'dm',
  'group',
  'topic'
]

function bindingHaystack(binding: SessionBindingView): string {
  return [
    binding.chatName,
    binding.chatId,
    binding.botName,
    binding.threadKey,
    binding.orcaChatId,
    binding.orcaChatTitle,
    binding.key
  ]
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join('\n')
    .toLowerCase()
}

/** Case-insensitive search across chat/Bot/Orca labels plus scope filtering. */
export function filterBindings(
  bindings: readonly SessionBindingView[],
  query: string,
  scope: BindingScopeFilter
): SessionBindingView[] {
  const needle = query.trim().toLowerCase()
  return bindings.filter((binding) => {
    if (scope !== 'all' && binding.scope !== scope) return false
    if (!needle) return true
    return bindingHaystack(binding).includes(needle)
  })
}

export function countBindingsByScope(
  bindings: readonly SessionBindingView[]
): Record<BindingScopeFilter, number> {
  const counts: Record<BindingScopeFilter, number> = {
    all: bindings.length,
    dm: 0,
    group: 0,
    topic: 0
  }
  for (const binding of bindings) {
    if (binding.scope === 'dm') counts.dm++
    else if (binding.scope === 'group') counts.group++
    else if (binding.scope === 'topic') counts.topic++
  }
  return counts
}

/** Counts effective allowlist IDs: trimmed non-empty lines before `#`. */
export function countAllowlistIds(text: string | readonly string[] | undefined | null): number {
  if (!text) return 0
  if (Array.isArray(text)) {
    const seen = new Set<string>()
    for (const raw of text) {
      const cleaned = typeof raw === 'string' ? raw.trim() : ''
      if (cleaned) seen.add(cleaned)
    }
    return seen.size
  }
  const seen = new Set<string>()
  for (const raw of String(text).split(/\r?\n/)) {
    const cleaned = raw.replace(/#.*$/, '').trim()
    if (cleaned) seen.add(cleaned)
  }
  return seen.size
}

export type SystemCaState = 'ready' | 'not-ready' | 'unknown'

/** Enterprise TLS trust state derived from `StatusView.systemCa`. */
export function systemCaState(
  systemCa: StatusView['systemCa'] | undefined | null
): SystemCaState {
  if (!systemCa) return 'unknown'
  const total = typeof systemCa.total === 'number' ? systemCa.total : 0
  const system = typeof systemCa.system === 'number' ? systemCa.system : 0
  return systemCa.installed === true && total > 0 && system >= 0
    ? 'ready'
    : 'not-ready'
}

export interface TrustSummary {
  caState: SystemCaState
  caSystem: number
  caTotal: number
  dmCount: number
  groupCount: number
  pendingCount: number
}

/** Aggregates the four trust-strip facts from status + saved allowlists. */
export function trustSummary(
  profileStatus: Pick<ProfileStatusView, 'pendingItemsCount'> | undefined | null,
  systemCa: StatusView['systemCa'] | undefined | null,
  saved:
    | {
        dmAllowlist?: readonly string[]
        groupAllowlist?: readonly string[]
        allowedDmIds?: string | readonly string[]
        allowedGroupIds?: string | readonly string[]
      }
    | undefined
    | null
): TrustSummary {
  const ca = systemCa
  const pending = profileStatus?.pendingItemsCount
  return {
    caState: systemCaState(ca),
    caSystem: typeof ca?.system === 'number' && ca.system >= 0 ? ca.system : 0,
    caTotal: typeof ca?.total === 'number' && ca.total >= 0 ? ca.total : 0,
    dmCount: countAllowlistIds(saved?.dmAllowlist ?? saved?.allowedDmIds),
    groupCount: countAllowlistIds(saved?.groupAllowlist ?? saved?.allowedGroupIds),
    pendingCount:
      typeof pending === 'number' && Number.isFinite(pending) && pending > 0
        ? Math.floor(pending)
        : 0
  }
}

/** Safe non-negative integer metric with `—` fallback for partial workers. */
export function metricCount(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return undefined
  }
  return Math.floor(value)
}

/** Normalizes a free-form per-group override text into canonical entries. */
export function normalizeGroupOverrides(
  text: string,
  maxEntries = 50
): Array<{ chatId: string; count: number }> {
  const map = new Map<string, number>()
  for (const raw of text.split(/\r?\n/)) {
    const cleaned = raw.replace(/#.*$/, '').trim()
    if (!cleaned) continue
    const eq = cleaned.indexOf('=')
    if (eq <= 0 || eq === cleaned.length - 1) continue
    const chatId = cleaned.slice(0, eq).trim()
    const countText = cleaned.slice(eq + 1).trim()
    if (!/^oc_[A-Za-z0-9_-]+$/.test(chatId)) continue
    if (!/^\d+$/.test(countText)) continue
    const count = Number(countText)
    if (!Number.isFinite(count) || count < 0) continue
    map.delete(chatId)
    map.set(chatId, Math.floor(count))
  }
  const entries = Array.from(map.entries())
  return entries.slice(Math.max(0, entries.length - maxEntries)).map(([chatId, count]) => ({
    chatId,
    count
  }))
}
