// Message-recall bookkeeping for v0.7.0.
//
// A recalled user message must never be handed to the agent, and an in-flight
// turn for it must stop before sending anything else. Recalls can also arrive
// before the message itself (out of order) or be delivered twice, so the
// bridge keeps a small, bounded, in-memory registry of recalled message ids.
// It is pure memory: never persisted, never written to disk, never logged with
// message content, and cleared when the bridge stops.

export interface RecallEvent {
  messageId: string
  chatId?: string
  recallType?: string
}

export const RECALL_LIMITS = {
  maxEntries: 256,
  ttlMs: 10 * 60 * 1000
} as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}

/**
 * Defensively parses an `im.message.recalled_v1` raw event payload.
 * Accepts both flat `{ message_id, chat_id, ... }` payloads and enveloped
 * `{ header, event: { message_id, ... } }` payloads; anything without a
 * non-empty string `message_id` is rejected.
 */
export function parseRecallPayload(payload: unknown): RecallEvent | null {
  if (!isRecord(payload)) return null
  const candidates: Record<string, unknown>[] = []
  candidates.push(payload)
  if (isRecord(payload.event)) {
    candidates.push(payload.event)
    if (isRecord(payload.event.event)) candidates.push(payload.event.event)
  }
  let messageId: string | undefined
  let chatId: string | undefined
  let recallType: string | undefined
  for (const candidate of candidates) {
    if (messageId === undefined) messageId = nonEmptyString(candidate.message_id)
    if (chatId === undefined) chatId = nonEmptyString(candidate.chat_id)
    if (recallType === undefined) {
      recallType =
        nonEmptyString(candidate.recall_type) ?? nonEmptyString(candidate.recallType)
    }
  }
  if (messageId === undefined) return null
  const event: RecallEvent = { messageId }
  if (chatId !== undefined) event.chatId = chatId
  if (recallType !== undefined) event.recallType = recallType
  return event
}

export interface RecallRegistryOptions {
  maxEntries?: number
  ttlMs?: number
  now?: () => number
}

/**
 * Bounded FIFO registry of recalled message ids with a TTL. Duplicate marks
 * refresh the entry; adding beyond the cap drops the oldest entries first.
 */
export class RecallRegistry {
  private readonly entries = new Map<string, { at: number; chatId?: string }>()
  private readonly maxEntries: number
  private readonly ttlMs: number
  private readonly now: () => number

  constructor(options: RecallRegistryOptions = {}) {
    const maxEntries = options.maxEntries
    this.maxEntries =
      typeof maxEntries === 'number' && Number.isFinite(maxEntries) && maxEntries > 0
        ? Math.trunc(maxEntries)
        : RECALL_LIMITS.maxEntries
    const ttlMs = options.ttlMs
    this.ttlMs =
      typeof ttlMs === 'number' && Number.isFinite(ttlMs) && ttlMs > 0
        ? Math.trunc(ttlMs)
        : RECALL_LIMITS.ttlMs
    this.now = options.now ?? Date.now
  }

  /** Drops expired entries; callers do not need to invoke this manually. */
  prune(): void {
    const cutoff = this.now() - this.ttlMs
    for (const [messageId, entry] of this.entries) {
      if (entry.at <= cutoff) this.entries.delete(messageId)
    }
  }

  mark(messageId: string, chatId?: string): void {
    const id = nonEmptyString(messageId)
    if (id === undefined) return
    this.prune()
    this.entries.delete(id)
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next()
      if (oldest.done) break
      this.entries.delete(oldest.value)
    }
    const entry: { at: number; chatId?: string } = { at: this.now() }
    if (chatId !== undefined) entry.chatId = chatId
    this.entries.set(id, entry)
  }

  has(messageId: string): boolean {
    const id = nonEmptyString(messageId)
    if (id === undefined) return false
    this.prune()
    return this.entries.has(id)
  }

  clear(): void {
    this.entries.clear()
  }

  get size(): number {
    this.prune()
    return this.entries.size
  }
}
