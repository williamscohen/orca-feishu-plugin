// v1.0 B5: bounded metadata of groups where the bot was @-mentioned but the
// message was refused by group_disabled / group_not_allowed.
//
// Recording is silent (no Feishu response, no log line) and stores metadata
// only: chatId, optional display name, lastSeenAt and a throttled count. It
// never keeps message bodies, and the storage key is forbidden in backups.
import { sanitizeGroupName, REFUSED_WINDOW_MS } from './refused'
import type { DiscoveredGroupView } from './protocol'

/** At most this many refused @-mentioned groups are remembered per app. */
export const MAX_DISCOVERED_GROUPS = 20
/** Repeated sightings of one group within this window collapse into one update. */
export const DISCOVERED_GROUP_WINDOW_MS = REFUSED_WINDOW_MS
const CHAT_ID_PATTERN = /^oc_[^\s=]{1,200}$/
const MAX_TRACKED_DISCOVERED = 500

export function isValidDiscoveredChatId(value: unknown): value is string {
  return typeof value === 'string' && CHAT_ID_PATTERN.test(value)
}

function toPositiveInt(raw: unknown, fallback = 1): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback
  const whole = Math.trunc(raw)
  return whole >= 1 ? whole : fallback
}

function toTime(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : 0
}

/** Defensively normalizes persisted/discovered rows, newest first, bounded. */
export function normalizeDiscoveredGroups(raw: unknown): DiscoveredGroupView[] {
  const source = Array.isArray(raw) ? raw : []
  const byId = new Map<string, DiscoveredGroupView>()
  for (const item of source) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const record = item as Record<string, unknown>
    if (!isValidDiscoveredChatId(record.chatId)) continue
    const chatName = sanitizeGroupName(record.chatName)
    const entry: DiscoveredGroupView = {
      chatId: record.chatId,
      ...(chatName ? { chatName } : {}),
      lastSeenAt: toTime(record.lastSeenAt),
      count: toPositiveInt(record.count)
    }
    const existing = byId.get(entry.chatId)
    if (!existing || entry.lastSeenAt >= existing.lastSeenAt) byId.set(entry.chatId, entry)
  }
  const sorted = [...byId.values()].sort((a, b) => b.lastSeenAt - a.lastSeenAt)
  return sorted.slice(0, MAX_DISCOVERED_GROUPS)
}

export interface DiscoveredGroupStoreOptions {
  /** Older rows read from the profile's storage key, or null. */
  initial?: unknown
  /** Persists the accepted rows. Errors are swallowed (best effort). */
  write: (entries: DiscoveredGroupView[]) => Promise<void>
  notify?: (entries: DiscoveredGroupView[]) => void
  now?: () => number
  windowMs?: number
}

export class DiscoveredGroupStore {
  private readonly writeValue: (entries: DiscoveredGroupView[]) => Promise<void>
  private readonly notify?: (entries: DiscoveredGroupView[]) => void
  private readonly now: () => number
  private readonly windowMs: number
  private readonly lastWriteAt = new Map<string, number>()
  private groups: DiscoveredGroupView[]
  private retired = false

  constructor(options: DiscoveredGroupStoreOptions) {
    this.writeValue = options.write
    this.notify = options.notify
    this.now = options.now ?? (() => Date.now())
    this.windowMs =
      typeof options.windowMs === 'number' && options.windowMs >= 0
        ? options.windowMs
        : DISCOVERED_GROUP_WINDOW_MS
    this.groups = normalizeDiscoveredGroups(options.initial ?? null)
  }

  /** A copy of the current rows, newest first. */
  get entries(): DiscoveredGroupView[] {
    return this.groups.map((entry) => ({
      chatId: entry.chatId,
      ...(entry.chatName ? { chatName: entry.chatName } : {}),
      lastSeenAt: entry.lastSeenAt,
      count: entry.count
    }))
  }

  /**
   * Records one refused @-mentioned group. The same chat is throttled for 60 s
   * and otherwise merges into its row (count +1, newer lastSeenAt, best-effort
   * name). Returns true only when a persisted/notified update happened.
   */
  async record(input: { chatId: unknown; chatName?: string }): Promise<boolean> {
    if (this.retired) return false
    if (!isValidDiscoveredChatId(input.chatId)) return false
    const chatId = input.chatId
    const now = this.now()
    const previous = this.lastWriteAt.get(chatId)
    if (previous !== undefined && now >= previous && now - previous < this.windowMs) {
      return false
    }
    this.lastWriteAt.set(chatId, now)
    this.pruneTracked(now)

    const cleanName = sanitizeGroupName(input.chatName)
    const existing = this.groups.find((entry) => entry.chatId === chatId)
    const entry: DiscoveredGroupView = existing
      ? {
          ...existing,
          count: existing.count + 1,
          lastSeenAt: now,
          ...(cleanName ? { chatName: cleanName } : {})
        }
      : {
          chatId,
          ...(cleanName ? { chatName: cleanName } : {}),
          lastSeenAt: now,
          count: 1
        }
    this.groups = normalizeDiscoveredGroups([
      entry,
      ...this.groups.filter((row) => row.chatId !== chatId)
    ])
    const snapshot = this.entries
    if (this.retired) return false
    try {
      await this.writeValue(snapshot)
    } catch {
      // Best effort; never block message handling.
    }
    if (this.retired) return false
    try {
      this.notify?.(snapshot)
    } catch {
      // A closed panel is not an error.
    }
    return true
  }

  /**
   * Drops every discovered group that is now present in the config allowlist.
   * Called after a successful config save. Returns true when rows changed.
   */
  async cleanupAllowed(groupAllowlist: readonly string[]): Promise<boolean> {
    if (this.retired) return false
    const allowed = new Set(
      (Array.isArray(groupAllowlist) ? groupAllowlist : [])
        .map((entry) => (typeof entry === 'string' ? entry.trim() : ''))
        .filter(Boolean)
    )
    const next = this.groups.filter((entry) => !allowed.has(entry.chatId))
    if (next.length === this.groups.length) return false
    for (const entry of this.groups) {
      if (allowed.has(entry.chatId)) this.lastWriteAt.delete(entry.chatId)
    }
    this.groups = next
    await this.persist()
    return true
  }

  /** Removes one row (panel dismiss). Returns the remaining rows. */
  async dismiss(chatId: unknown): Promise<DiscoveredGroupView[]> {
    if (this.retired) return this.entries
    if (!isValidDiscoveredChatId(chatId)) return this.entries
    const next = this.groups.filter((entry) => entry.chatId !== chatId)
    if (next.length === this.groups.length) return this.entries
    this.lastWriteAt.delete(chatId)
    this.groups = next
    return this.persist()
  }

  /** Permanently disables this store; called from profile delete. */
  retire(): void {
    this.retired = true
  }

  private pruneTracked(now: number): void {
    if (this.lastWriteAt.size <= MAX_TRACKED_DISCOVERED) return
    for (const [id, at] of this.lastWriteAt) {
      if (now >= at && now - at >= this.windowMs) this.lastWriteAt.delete(id)
    }
    while (this.lastWriteAt.size > MAX_TRACKED_DISCOVERED) {
      const oldest = this.lastWriteAt.keys().next()
      if (oldest.done) break
      this.lastWriteAt.delete(oldest.value)
    }
  }

  private async persist(): Promise<DiscoveredGroupView[]> {
    const snapshot = this.entries
    if (this.retired) return snapshot
    try {
      await this.writeValue(snapshot)
    } catch {
      // Best effort.
    }
    if (this.retired) return snapshot
    try {
      this.notify?.(snapshot)
    } catch {
      // Panel may be closed.
    }
    return snapshot
  }
}
