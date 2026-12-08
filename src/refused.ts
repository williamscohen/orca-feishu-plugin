// Bounded, throttled record of the most recent allowlist refusal.
//
// The panel shows the last refused source so the owner can add it to an
// allowlist. That path is reachable by any Feishu user who can DM the bot, so
// an unauthenticated sender must not be able to force a storage write and a
// status/panel update per message. Record at most once per conversation per
// window, cap the stored id, and keep the tracker itself bounded.
import type { LastRefused } from './protocol'
import { collapseInlineUnrenderable } from './text'

/** Window in which a conversation's repeated refusals collapse into one. */
export const REFUSED_WINDOW_MS = 60_000
/** The id is display-only; cap it so a hostile value cannot grow storage. */
export const REFUSED_ID_MAX_LENGTH = 128
/** Upper bound on per-conversation throttle entries kept in memory. */
const MAX_TRACKED_CONVERSATIONS = 500

export interface RefusedRecorderOptions {
  initial?: LastRefused | null
  /** Persists an accepted refusal. Errors are swallowed (best effort). */
  write: (value: LastRefused) => Promise<void>
  /** Called after a successful write, e.g. to push the panel status. */
  notify?: (value: LastRefused) => void
  now?: () => number
  windowMs?: number
}

/** Trims, de-formats and bounds a refusal; null when it has no usable id. */
export function normalizeRefusedValue(input: LastRefused, at: number): LastRefused | null {
  if (input.kind !== 'dm' && input.kind !== 'group' && input.kind !== 'group-sender') return null
  const id =
    typeof input.id === 'string'
      ? collapseInlineUnrenderable(input.id).trim().slice(0, REFUSED_ID_MAX_LENGTH)
      : ''
  if (!id) return null
  return { kind: input.kind, id, at: Number.isFinite(at) ? at : 0 }
}

/**
 * Throttles refusal recording by conversation (`kind:id`). A conversation's
 * first refusal in a window is written and announced; repeats are ignored.
 * Different conversations keep independent windows.
 */
export class RefusedRecorder {
  private readonly writeValue: (value: LastRefused) => Promise<void>
  private readonly notify?: (value: LastRefused) => void
  private readonly now: () => number
  private readonly windowMs: number
  private readonly lastWriteAt = new Map<string, number>()
  private last: LastRefused | null

  constructor(options: RefusedRecorderOptions) {
    this.writeValue = options.write
    this.notify = options.notify
    this.now = options.now ?? Date.now
    this.windowMs =
      typeof options.windowMs === 'number' && options.windowMs >= 0
        ? options.windowMs
        : REFUSED_WINDOW_MS
    this.last = options.initial ?? null
  }

  /** The last accepted refusal, for the status view. */
  get current(): LastRefused | null {
    return this.last
  }

  /** Returns true when this refusal was accepted for storage/notification. */
  async record(input: LastRefused): Promise<boolean> {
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
    this.prune(now)
    this.last = value
    try {
      await this.writeValue(value)
    } catch {
      // The panel helper must never block message handling.
    }
    try {
      this.notify?.(value)
    } catch {
      // A closed panel is not an error.
    }
    return true
  }

  /** Drops expired entries, then the oldest ones if still over the cap. */
  private prune(now: number): void {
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
