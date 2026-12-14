// Bounded, throttled history of allowlist refusals.
//
// The panel shows refused sources so the owner can add them to an allowlist.
// That path is reachable by any Feishu user who can DM the bot, so an
// unauthenticated sender must not be able to force a storage write and a
// status/panel update per message. Record at most once per conversation per
// window, cap the stored id, and keep the tracker itself bounded.
import type { LastRefused, RefusedEntry, RefusedKind } from './protocol'
import { collapseInlineUnrenderable } from './text'

/** Window in which a conversation's repeated refusals collapse into one write. */
export const REFUSED_WINDOW_MS = 60_000
/** The id is display-only; cap it so a hostile value cannot grow storage. */
export const REFUSED_ID_MAX_LENGTH = 128
/** How many refused sources one profile remembers. */
export const MAX_REFUSED_HISTORY = 20
/** A group name is display-only; keep it short and on one line. */
export const REFUSED_NAME_MAX_LENGTH = 80
/** Best-effort group-name lookup budget. */
export const GROUP_NAME_TIMEOUT_MS = 3_000
/** A chat's name is fetched at most once per window. */
export const GROUP_NAME_WINDOW_MS = 60_000
/** Upper bound on per-conversation throttle entries kept in memory. */
export const MAX_TRACKED_CONVERSATIONS = 500
/** Upper bound on the group-name cache. */
const MAX_GROUP_NAME_CACHE = 200

export interface RefusedRecorderOptions {
  /** Older history, a legacy single value, or null. */
  initial?: RefusedEntry[] | LastRefused | null
  /** Persists the accepted history. Errors are swallowed (best effort). */
  write: (entries: RefusedEntry[]) => Promise<void>
  /** Called after a successful write, e.g. to push the panel status. */
  notify?: (entries: RefusedEntry[]) => void
  now?: () => number
  windowMs?: number
}

function isRefusedKind(value: unknown): value is RefusedKind {
  return value === 'dm' || value === 'group' || value === 'group-sender'
}

/** Trims, de-formats and bounds a refused id; empty when it has no usable id. */
export function sanitizeRefusedId(raw: unknown): string {
  return typeof raw === 'string'
    ? collapseInlineUnrenderable(raw).trim().slice(0, REFUSED_ID_MAX_LENGTH)
    : ''
}

/** A group name is display-only: one line, no controls, at most 80 characters. */
export function sanitizeGroupName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const name = collapseInlineUnrenderable(raw).trim().slice(0, REFUSED_NAME_MAX_LENGTH)
  return name || undefined
}

/** Trims, de-formats and bounds a refusal; null when it has no usable id. */
export function normalizeRefusedValue(input: LastRefused, at: number): LastRefused | null {
  if (!isRefusedKind(input.kind)) return null
  const id = sanitizeRefusedId(input.id)
  if (!id) return null
  return { kind: input.kind, id, at: Number.isFinite(at) ? at : 0 }
}

function toPositiveCount(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1
  const whole = Math.trunc(raw)
  return whole >= 1 ? whole : 1
}

function toTime(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback
}

function mergeEntry(
  current: RefusedEntry | undefined,
  next: RefusedEntry
): RefusedEntry {
  if (!current) return next
  return {
    kind: next.kind,
    id: next.id,
    count: current.count + next.count,
    firstAt: Math.min(current.firstAt, next.firstAt),
    lastAt: Math.max(current.lastAt, next.lastAt),
    ...(current.name || next.name ? { name: current.name ?? next.name } : {})
  }
}

/**
 * Reads the stored history: the new list shape, a legacy single `lastRefused`,
 * or anything damaged. Duplicates merge their counts and time range, and the
 * result is newest-first and capped.
 */
export function normalizeRefusedHistory(raw: unknown): RefusedEntry[] {
  const items: unknown[] = Array.isArray(raw) ? raw : raw ? [raw] : []
  const merged = new Map<string, RefusedEntry>()
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const value = item as Record<string, unknown>
    if (!isRefusedKind(value.kind)) continue
    const id = sanitizeRefusedId(value.id)
    if (!id) continue
    // The legacy shape stores only `at`; the list shape stores first/last.
    const legacyAt = toTime(value.at, 0)
    const lastAt = toTime(value.lastAt, legacyAt)
    const firstAt = Math.min(toTime(value.firstAt, legacyAt), lastAt)
    const name = sanitizeGroupName(value.name)
    const entry: RefusedEntry = {
      kind: value.kind,
      id,
      count: toPositiveCount(value.count),
      firstAt,
      lastAt,
      ...(name ? { name } : {})
    }
    const key = `${entry.kind}:${entry.id}`
    merged.set(key, mergeEntry(merged.get(key), entry))
  }
  return [...merged.values()]
    .sort((a, b) => b.lastAt - a.lastAt)
    .slice(0, MAX_REFUSED_HISTORY)
}

function touchNewest(entries: RefusedEntry[], entry: RefusedEntry): RefusedEntry[] {
  const without = entries.filter(
    (current) => !(current.kind === entry.kind && current.id === entry.id)
  )
  return [entry, ...without].sort((a, b) => b.lastAt - a.lastAt).slice(0, MAX_REFUSED_HISTORY)
}

/**
 * Throttles refusal recording by conversation (`kind:id`). A conversation's
 * first refusal in a window is written and announced; repeats are ignored.
 * Different conversations keep independent windows.
 */
export class RefusedRecorder {
  private readonly writeValue: (entries: RefusedEntry[]) => Promise<void>
  private readonly notify?: (entries: RefusedEntry[]) => void
  private readonly now: () => number
  private readonly windowMs: number
  private readonly lastWriteAt = new Map<string, number>()
  private history: RefusedEntry[]
  /** Set synchronously when the owning profile is deleted. */
  private retired = false

  constructor(options: RefusedRecorderOptions) {
    this.writeValue = options.write
    this.notify = options.notify
    this.now = options.now ?? Date.now
    this.windowMs =
      typeof options.windowMs === 'number' && options.windowMs >= 0
        ? options.windowMs
        : REFUSED_WINDOW_MS
    this.history = normalizeRefusedHistory(options.initial ?? null)
  }

  /** A copy of the current history, newest first. */
  get entries(): RefusedEntry[] {
    return this.history.map((entry) => ({ ...entry, ...(entry.name ? { name: entry.name } : {}) }))
  }

  /** The newest accepted refusal, for older status-view consumers. */
  get current(): LastRefused | null {
    const newest = this.history[0]
    return newest ? { kind: newest.kind, id: newest.id, at: newest.lastAt } : null
  }

  /**
   * Returns true when this refusal was accepted for storage/notification. An
   * accepted repeat merges into its existing row: count grows, `firstAt` keeps
   * the first sighting and `lastAt` becomes now. A best-effort group name is
   * merged when provided.
   */
  async record(input: LastRefused, name?: string): Promise<boolean> {
    if (this.retired) return false
    const now = this.now()
    const value = normalizeRefusedValue(input, now)
    if (!value) return false

    const key = `${value.kind}:${value.id}`
    const previous = this.lastWriteAt.get(key)
    // A clock that went backwards is not a reason to suppress this conversation
    // until the wall clock catches up again: treat `now < previous` as an
    // expired window, allow the write, and store the current time so a repeat
    // right after is throttled normally.
    if (previous !== undefined && now >= previous && now - previous < this.windowMs) {
      return false
    }

    this.lastWriteAt.set(key, now)
    this.pruneTracked(now)
    const cleanName = sanitizeGroupName(name)
    const existing = this.history.find(
      (entry) => entry.kind === value.kind && entry.id === value.id
    )
    const entry: RefusedEntry = existing
      ? {
          ...existing,
          count: existing.count + 1,
          lastAt: now,
          ...(cleanName ? { name: cleanName } : {})
        }
      : {
          kind: value.kind,
          id: value.id,
          count: 1,
          firstAt: now,
          lastAt: now,
          ...(cleanName ? { name: cleanName } : {})
        }
    this.history = touchNewest(this.history, entry)
    const snapshot = this.entries
    // A delete commit may have landed while the group-name lookup or an
    // earlier await was pending. Do not start a write for a revoked instance,
    // and do not notify after one.
    if (this.retired) return false
    try {
      await this.writeValue(snapshot)
    } catch {
      // The panel helper must never block message handling.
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
   * Permanently disables this recorder. Called synchronously from the delete
   * commit before the instance leaves the registry. An in-flight record can no
   * longer notify after this point.
   */
  retire(): void {
    this.retired = true
  }

  /** Removes one row (the panel's "忽略") and persists the result. */
  async dismiss(kind: RefusedKind, id: string): Promise<RefusedEntry[]> {
    // A delete may have committed while the panel request waited. Do not even
    // mutate the discarded in-memory history, let alone write or notify.
    if (this.retired) return this.entries
    const cleanId = sanitizeRefusedId(id)
    this.history = this.history.filter(
      (entry) => !(entry.kind === kind && entry.id === cleanId)
    )
    return this.persist()
  }

  /** Empties the history (the panel's "清空记录"). */
  async clear(): Promise<RefusedEntry[]> {
    if (this.retired) return this.entries
    this.history = []
    return this.persist()
  }

  private async persist(): Promise<RefusedEntry[]> {
    const snapshot = this.entries
    // Check immediately before starting the storage write, then again before
    // exposing the result. An already-issued write cannot be recalled, but a
    // retired recorder must not issue a new one or notify the panel.
    if (this.retired) return snapshot
    try {
      await this.writeValue(snapshot)
    } catch {
      // Best effort, as above.
    }
    if (this.retired) return snapshot
    try {
      this.notify?.(snapshot)
    } catch {
      // A closed panel is not an error.
    }
    return snapshot
  }

  /** Drops expired entries, then the oldest ones if still over the cap. */
  private pruneTracked(now: number): void {
    for (const [key, at] of this.lastWriteAt) {
      if (now - at >= this.windowMs) this.lastWriteAt.delete(key)
    }
    if (this.lastWriteAt.size <= MAX_TRACKED_CONVERSATIONS) return
    const oldest = [...this.lastWriteAt.entries()]
      .sort((a, b) => a[1] - b[1])
      .slice(0, this.lastWriteAt.size - MAX_TRACKED_CONVERSATIONS)
    for (const [key] of oldest) this.lastWriteAt.delete(key)
  }
}

export interface GroupNameResolverOptions {
  /** Best-effort lookup; may reject or hang (a timeout bounds it). */
  fetchName: (chatId: string) => Promise<string | undefined>
  now?: () => number
  timeoutMs?: number
  windowMs?: number
  maxCache?: number
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('group name lookup timed out')), timeoutMs)
    // A pending timer must not keep a test process alive.
    ;(timer as { unref?: () => void }).unref?.()
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

/**
 * Fetches a group's display name at most once per chat per window, with a
 * short timeout and an in-memory cache. Any failure degrades to `undefined`;
 * the caller stores the id without a name.
 */
export class GroupNameResolver {
  private readonly fetchName: (chatId: string) => Promise<string | undefined>
  private readonly now: () => number
  private readonly timeoutMs: number
  private readonly windowMs: number
  private readonly maxCache: number
  private readonly cache = new Map<string, { name?: string; at: number }>()

  constructor(options: GroupNameResolverOptions) {
    this.fetchName = options.fetchName
    this.now = options.now ?? Date.now
    this.timeoutMs =
      typeof options.timeoutMs === 'number' && options.timeoutMs > 0
        ? options.timeoutMs
        : GROUP_NAME_TIMEOUT_MS
    this.windowMs =
      typeof options.windowMs === 'number' && options.windowMs >= 0
        ? options.windowMs
        : GROUP_NAME_WINDOW_MS
    this.maxCache =
      typeof options.maxCache === 'number' && options.maxCache > 0
        ? options.maxCache
        : MAX_GROUP_NAME_CACHE
  }

  async resolve(chatId: string): Promise<string | undefined> {
    if (typeof chatId !== 'string' || !chatId) return undefined
    const now = this.now()
    const cached = this.cache.get(chatId)
    if (cached && now >= cached.at && now - cached.at < this.windowMs) {
      return cached.name
    }
    // Claim this window before awaiting so concurrent refusals for one chat
    // collapse into a single lookup.
    this.cache.set(chatId, { name: cached?.name, at: now })
    let raw: unknown
    try {
      raw = await withTimeout(Promise.resolve(this.fetchName(chatId)), this.timeoutMs)
    } catch {
      raw = undefined
    }
    const name = sanitizeGroupName(raw)
    this.cache.set(chatId, { name, at: now })
    this.prune()
    return name
  }

  private prune(): void {
    if (this.cache.size <= this.maxCache) return
    const oldest = [...this.cache.entries()]
      .sort((a, b) => a[1].at - b[1].at)
      .slice(0, this.cache.size - this.maxCache)
    for (const [key] of oldest) this.cache.delete(key)
  }
}
