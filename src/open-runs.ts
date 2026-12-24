// Restart recovery for handoffs that were sent but not yet answered.
//
// Privacy contract: this module persists only the minimal metadata needed to
// re-anchor a pending turn after a worker restart. Message bodies, prompts,
// sender/chat display names, assistant previews, attachment paths and secrets
// are deliberately absent from both stored shapes and never written here.
import type { JsonStorage } from './mapping'
import type { PolicyMessage } from './policy'
import {
  DEFAULT_PROFILE_ID,
  deliveredRefsKeyForProfile,
  openRunsKeyForProfile
} from './config'
import {
  ASYNC_WATCH_TTL_MS,
  MAX_ASYNC_WATCHES
} from './async-watch'
import { parseMappingKey } from './route'

/** One pending handoff's recovery metadata. No message or reply text. */
export interface OpenRunRecord {
  /** Conversation+bot session key (`mappingKey`); dedupes a conversation. */
  key: string
  bot: string
  orcaChatId: string
  messageId: string
  /** The `[ref: <handoffRef>]` marker appended to the handoff body. */
  handoffRef: string
  chatId: string
  chatType: 'p2p' | 'group'
  senderId: string
  mentioned: boolean
  threadId?: string
  rootId?: string
  baselineCount: number
  baselineEntryHash: string
  /** Epoch ms when recovery tracking started (TTL is measured from here). */
  startedAt: number
  /** Epoch ms when the foreground turn sent its handoff (elapsed display). */
  turnStartedAt: number
  ttlMs: number
}

export interface OpenRunStoreOptions {
  now?: () => number
  maxRuns?: number
  defaultTtlMs?: number
  maxTtlMs?: number
}

/** Options controlling defensive normalization of one stored record. */
export interface NormalizeOpenRunOptions {
  /** Clock used to reject an impossible future `startedAt` and filter expiry. */
  now?: number
  /** Upper bound applied to persisted `ttlMs`; defaults to the watch TTL. */
  maxTtlMs?: number
}

/** One delivered `(messageId, ref)` pair kept for cross-restart idempotency. */
export interface DeliveredRefEntry {
  messageId: string
  ref: string
}

export interface DeliveredRefStoreOptions {
  maxEntries?: number
}

/** Bound of the delivered-ref ring, newest kept. */
export const MAX_DELIVERED_REFS = 50

const MAX_KEY_LENGTH = 320
const MAX_BOT_LENGTH = 200
const MAX_ID_LENGTH = 256
const MAX_REF_LENGTH = 160
const HASH_PATTERN = /^[a-f0-9]{64}$/
const MAX_FUTURE_START_SKEW_MS = 60_000
const UNSAFE_CONTROL_PATTERN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/
const UNSAFE_SEGMENT_CONTROL_PATTERN = /[\u0001-\u001f\u007f-\u009f\u2028\u2029]/

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > maxLength) return ''
  // Identifiers are single-line; reject control characters (including C1)
  // and Unicode line/paragraph separators from corrupted data.
  if (UNSAFE_CONTROL_PATTERN.test(trimmed)) return ''
  return trimmed
}

/**
 * Session keys are `mappingKey` values, so multi-bot and group-topic keys
 * legitimately contain `\u0000` segment separators. Validate the whole shape
 * through `parseMappingKey` while still rejecting other controls, empty
 * segments, segment padding, double thread segments and reserved prototype keys.
 */
function cleanSessionKey(value: unknown): string {
  if (typeof value !== 'string') return ''
  if (!value || value.length > MAX_KEY_LENGTH) return ''
  if (value.trim() !== value) return ''
  if (UNSAFE_SEGMENT_CONTROL_PATTERN.test(value)) return ''
  const allParts = value.split('\u0000')
  const parts = allParts[allParts.length - 1] === 'ro' ? allParts.slice(0, -1) : allParts
  if (parts.length === 0 || parts.length > 3) return ''
  if (parts.some((part) => part === '' || part !== part.trim())) return ''
  if (parts.slice(1).some((part) => part === 'ro')) return ''
  if (
    parts.length === 3 &&
    parts[1]!.startsWith('thread:') &&
    parts[2]!.startsWith('thread:')
  ) {
    return ''
  }
  const parsed = parseMappingKey(value)
  if (parsed === null) return ''
  if (parts.length > 1) {
    const second = parts[1]!
    if (second.startsWith('thread:')) {
      if (!parsed.threadKey) return ''
    } else if (!parsed.botName) {
      return ''
    }
  }
  if (parts.length > 2 && !parsed.threadKey) return ''
  return value
}

function resolvedMaxTtlMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return ASYNC_WATCH_TTL_MS
  }
  const truncated = Math.trunc(value)
  return truncated < 1 ? ASYNC_WATCH_TTL_MS : Math.min(truncated, ASYNC_WATCH_TTL_MS)
}

function optionalText(value: unknown): string | undefined {
  const cleaned = cleanText(value, MAX_ID_LENGTH)
  return cleaned || undefined
}

function finiteTime(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

/**
 * Validates and whitelists one stored record. Unknown fields (including any
 * content/body/preview someone may have injected) are dropped, never echoed.
 */
export function normalizeOpenRun(
  raw: unknown,
  options: NormalizeOpenRunOptions = {}
): OpenRunRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const now =
    typeof options.now === 'number' && Number.isFinite(options.now)
      ? options.now
      : Date.now()
  const maxTtlMs = resolvedMaxTtlMs(options.maxTtlMs)
  const key = cleanSessionKey(value.key)
  const bot = cleanText(value.bot, MAX_BOT_LENGTH)
  const orcaChatId = cleanText(value.orcaChatId, MAX_ID_LENGTH)
  const messageId = cleanText(value.messageId, MAX_ID_LENGTH)
  const handoffRef = cleanText(value.handoffRef, MAX_REF_LENGTH)
  const chatId = cleanText(value.chatId, MAX_ID_LENGTH)
  const chatType = value.chatType === 'group' ? 'group' : value.chatType === 'p2p' ? 'p2p' : null
  const senderId = cleanText(value.senderId, MAX_ID_LENGTH)
  if (!key || !bot || !orcaChatId || !messageId || !handoffRef || !chatId || !chatType || !senderId) {
    return null
  }
  const baselineCount =
    typeof value.baselineCount === 'number' &&
    Number.isFinite(value.baselineCount) &&
    value.baselineCount >= 0
      ? Math.trunc(value.baselineCount)
      : -1
  const baselineEntryHash =
    typeof value.baselineEntryHash === 'string' ? value.baselineEntryHash : ''
  if (baselineCount < 0 || !HASH_PATTERN.test(baselineEntryHash)) return null
  const startedAt = finiteTime(value.startedAt)
  const turnStartedAt = finiteTime(value.turnStartedAt)
  const rawTtlMs =
    typeof value.ttlMs === 'number' &&
    Number.isFinite(value.ttlMs) &&
    value.ttlMs > 0 &&
    Math.trunc(value.ttlMs) >= 1
      ? Math.trunc(value.ttlMs)
      : null
  if (startedAt === null || turnStartedAt === null || rawTtlMs === null) return null
  if (startedAt > now + MAX_FUTURE_START_SKEW_MS) return null
  const ttlMs = Math.min(rawTtlMs, maxTtlMs)
  const threadId = optionalText(value.threadId)
  const rootId = optionalText(value.rootId)
  return {
    key,
    bot,
    orcaChatId,
    messageId,
    handoffRef,
    chatId,
    chatType,
    senderId,
    mentioned: value.mentioned === true,
    ...(threadId ? { threadId } : {}),
    ...(rootId ? { rootId } : {}),
    baselineCount,
    baselineEntryHash,
    startedAt,
    turnStartedAt,
    ttlMs
  }
}

/** True once `now` is at or past the run's persisted TTL. */
export function isExpiredOpenRun(
  run: Pick<OpenRunRecord, 'startedAt' | 'ttlMs'>,
  now: number
): boolean {
  return now - run.startedAt >= run.ttlMs
}

/**
 * Normalizes a stored list: drops invalid rows, dedupes keys (newest wins),
 * optionally filters expired rows before applying the newest `maxRuns` cap.
 */
export function normalizeOpenRuns(
  raw: unknown,
  maxRuns = MAX_ASYNC_WATCHES,
  options: NormalizeOpenRunOptions = {}
): OpenRunRecord[] {
  if (!Array.isArray(raw)) return []
  const now =
    typeof options.now === 'number' && Number.isFinite(options.now)
      ? options.now
      : undefined
  const byKey = new Map<string, OpenRunRecord>()
  for (const item of raw) {
    const record = normalizeOpenRun(item, options)
    if (!record) continue
    if (now !== undefined && isExpiredOpenRun(record, now)) continue
    // Later rows are newer: move the key to the end.
    byKey.delete(record.key)
    byKey.set(record.key, record)
  }
  const limit =
    typeof maxRuns === 'number' && Number.isFinite(maxRuns) && maxRuns >= 0
      ? Math.trunc(maxRuns)
      : MAX_ASYNC_WATCHES
  const list = [...byKey.values()]
  return limit === 0 ? [] : list.slice(-limit)
}

function cloneRun(run: OpenRunRecord): OpenRunRecord {
  return {
    key: run.key,
    bot: run.bot,
    orcaChatId: run.orcaChatId,
    messageId: run.messageId,
    handoffRef: run.handoffRef,
    chatId: run.chatId,
    chatType: run.chatType,
    senderId: run.senderId,
    mentioned: run.mentioned,
    ...(run.threadId ? { threadId: run.threadId } : {}),
    ...(run.rootId ? { rootId: run.rootId } : {}),
    baselineCount: run.baselineCount,
    baselineEntryHash: run.baselineEntryHash,
    startedAt: run.startedAt,
    turnStartedAt: run.turnStartedAt,
    ttlMs: run.ttlMs
  }
}

/**
 * Bounded, per-profile persistent table of pending open runs. Reads are
 * normalized defensively and writes are serialized so concurrent turns cannot
 * clobber each other's records. `retire()` permanently disables an instance
 * whose profile is being deleted (the caller then queues the key delete).
 */
export class OpenRunStore {
  private readonly storage: JsonStorage
  private readonly profileId: string
  private readonly now: () => number
  private readonly maxRuns: number
  private readonly defaultTtlMs: number
  private readonly maxTtlMs: number
  private runs: OpenRunRecord[] = []
  private loaded = false
  private loading: Promise<void> | null = null
  private writeChain: Promise<void> = Promise.resolve()
  private retired = false

  constructor(storage: JsonStorage, profileId?: string, options?: OpenRunStoreOptions)
  constructor(storage: JsonStorage, options?: OpenRunStoreOptions)
  constructor(
    storage: JsonStorage,
    profileIdOrOptions: string | OpenRunStoreOptions = DEFAULT_PROFILE_ID,
    maybeOptions: OpenRunStoreOptions = {}
  ) {
    this.storage = storage
    const options = typeof profileIdOrOptions === 'string' ? maybeOptions : profileIdOrOptions
    this.profileId =
      typeof profileIdOrOptions === 'string' ? profileIdOrOptions : DEFAULT_PROFILE_ID
    this.now = options.now ?? Date.now
    this.maxRuns =
      typeof options.maxRuns === 'number' && Number.isFinite(options.maxRuns) && options.maxRuns >= 0
        ? Math.trunc(options.maxRuns)
        : MAX_ASYNC_WATCHES
    this.defaultTtlMs =
      typeof options.defaultTtlMs === 'number' &&
      Number.isFinite(options.defaultTtlMs) &&
      options.defaultTtlMs > 0
        ? Math.trunc(options.defaultTtlMs)
        : ASYNC_WATCH_TTL_MS
    this.maxTtlMs = resolvedMaxTtlMs(options.maxTtlMs)
  }

  get key(): string {
    return openRunsKeyForProfile(this.profileId)
  }

  /** The default TTL for records built without an explicit `ttlMs`. */
  get ttlMs(): number {
    return this.defaultTtlMs
  }

  get size(): number {
    return this.runs.length
  }

  /** Permanently disables this store; used when its profile is deleted. */
  retire(): void {
    this.retired = true
    this.runs = []
  }

  load(): Promise<void> {
    return this.ensureLoaded()
  }

  entries(): OpenRunRecord[] {
    return this.runs.map(cloneRun)
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return
    if (!this.loading) {
      const pending = (async () => {
        try {
          // Always yield so `this.loading` is assigned before a synchronous
          // storage failure can clear it in `finally`.
          const raw = await Promise.resolve().then(() => this.storage.get(this.key))
          if (this.retired) {
            this.runs = []
            this.loaded = true
            return
          }
          const now = this.now()
          // Filter expired rows before applying the cap so fresh rows behind
          // stale overflow entries are still retained.
          const normalized = normalizeOpenRuns(raw, this.maxRuns, {
            now,
            maxTtlMs: this.maxTtlMs
          })
          this.runs = normalized
          this.loaded = true
          const hadRaw = raw !== null && raw !== undefined
          const needsCleanup =
            hadRaw && (!Array.isArray(raw) || normalized.length !== raw.length)
          if (needsCleanup && !this.retired) {
            try {
              await this.storage.set(this.key, normalized.map(cloneRun))
            } catch {
              // A failed cleanup write must not make the loaded state unusable.
            }
          }
        } finally {
          this.loading = null
        }
      })()
      this.loading = pending
    }
    await this.loading
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const execute = async (): Promise<T> => {
      await this.ensureLoaded()
      return run()
    }
    const next = this.writeChain.then(execute, execute)
    this.writeChain = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  /** Stores (or replaces) one open run; drops unknown input fields. */
  put(input: OpenRunRecord | Record<string, unknown>): Promise<void> {
    return this.enqueue(async () => {
      if (this.retired) return
      const now = this.now()
      const normalized = normalizeOpenRun(input, { now, maxTtlMs: this.maxTtlMs })
      if (!normalized) throw new Error('无效的待恢复任务记录。')
      const record: OpenRunRecord = {
        ...normalized,
        ttlMs: normalized.ttlMs
      }
      const previous = this.runs
      let next = previous.filter((existing) => existing.key !== record.key)
      next.push(record)
      if (next.length > this.maxRuns) {
        // Drop expired overflow rows before evicting the oldest active rows.
        next = next.filter((run) => !isExpiredOpenRun(run, now))
        while (next.length > this.maxRuns) next.shift()
      }
      this.runs = next
      if (this.retired) {
        this.runs = []
        return
      }
      try {
        await this.storage.set(this.key, next.map(cloneRun))
      } catch (error) {
        this.runs = this.retired ? [] : previous
        throw error
      }
    })
  }

  private removeMatching(match: (run: OpenRunRecord) => boolean): Promise<boolean> {
    return this.enqueue(async () => {
      if (this.retired) return false
      const previous = this.runs
      const next = previous.filter((run) => !match(run))
      if (next.length === previous.length) return false
      this.runs = next
      if (this.retired) {
        this.runs = []
        return false
      }
      try {
        await this.storage.set(this.key, next.map(cloneRun))
      } catch (error) {
        this.runs = this.retired ? [] : previous
        throw error
      }
      return true
    })
  }

  removeByKey(key: string): Promise<boolean> {
    const normalized = cleanSessionKey(key)
    if (!normalized) return Promise.resolve(false)
    return this.removeMatching((run) => run.key === normalized)
  }

  removeByMessageId(messageId: string): Promise<boolean> {
    const normalized = cleanText(messageId, MAX_ID_LENGTH)
    if (!normalized) return Promise.resolve(false)
    return this.removeMatching((run) => run.messageId === normalized)
  }

  removeByRef(ref: string): Promise<boolean> {
    const normalized = cleanText(ref, MAX_REF_LENGTH)
    if (!normalized) return Promise.resolve(false)
    return this.removeMatching((run) => run.handoffRef === normalized)
  }

  /** Drops every expired run and persists the cleaner list; returns removed count. */
  pruneExpired(now = this.now()): Promise<number> {
    return this.enqueue(async () => {
      if (this.retired) return 0
      const previous = this.runs
      const next = previous.filter((run) => !isExpiredOpenRun(run, now))
      const removed = previous.length - next.length
      if (removed === 0) return 0
      this.runs = next
      if (this.retired) {
        this.runs = []
        return 0
      }
      try {
        await this.storage.set(this.key, next.map(cloneRun))
      } catch {
        this.runs = this.retired ? [] : previous
        return 0
      }
      return this.retired ? 0 : removed
    })
  }
}

/** Validates one persisted delivered-ref entry. */
export function normalizeDeliveredRef(raw: unknown): DeliveredRefEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const ref = cleanText(value.ref, MAX_REF_LENGTH)
  if (!ref) return null
  const messageId = cleanText(value.messageId, MAX_ID_LENGTH)
  return { messageId, ref }
}

/** Normalizes the delivered-ref ring: drops invalid rows, dedupes refs, keeps newest. */
export function normalizeDeliveredRefs(
  raw: unknown,
  maxEntries = MAX_DELIVERED_REFS
): DeliveredRefEntry[] {
  if (!Array.isArray(raw)) return []
  const byRef = new Map<string, DeliveredRefEntry>()
  for (const item of raw) {
    const entry = normalizeDeliveredRef(item)
    if (!entry) continue
    byRef.delete(entry.ref)
    byRef.set(entry.ref, entry)
  }
  const limit =
    typeof maxEntries === 'number' && Number.isFinite(maxEntries) && maxEntries >= 0
      ? Math.trunc(maxEntries)
      : MAX_DELIVERED_REFS
  const list = [...byRef.values()]
  return limit === 0 ? [] : list.slice(-limit)
}

/**
 * Bounded persistent ring of already-delivered handoff refs, shared across a
 * restart/reconnect so a crash after a successful push cannot send it twice.
 */
export class DeliveredRefStore {
  private readonly storage: JsonStorage
  private readonly profileId: string
  private readonly maxEntries: number
  private entriesList: DeliveredRefEntry[] = []
  private loaded = false
  private loading: Promise<void> | null = null
  private writeChain: Promise<void> = Promise.resolve()
  private retired = false

  constructor(
    storage: JsonStorage,
    profileId: string = DEFAULT_PROFILE_ID,
    options: DeliveredRefStoreOptions = {}
  ) {
    this.storage = storage
    this.profileId = profileId
    this.maxEntries =
      typeof options.maxEntries === 'number' &&
      Number.isFinite(options.maxEntries) &&
      options.maxEntries >= 0
        ? Math.trunc(options.maxEntries)
        : MAX_DELIVERED_REFS
  }

  get key(): string {
    return deliveredRefsKeyForProfile(this.profileId)
  }

  get size(): number {
    return this.entriesList.length
  }

  retire(): void {
    this.retired = true
    this.entriesList = []
  }

  load(): Promise<void> {
    return this.ensureLoaded()
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return
    if (!this.loading) {
      const pending = (async () => {
        try {
          // Always yield so `this.loading` is assigned before a synchronous
          // storage failure can clear it in `finally`.
          const raw = await Promise.resolve().then(() => this.storage.get(this.key))
          if (this.retired) {
            this.entriesList = []
            this.loaded = true
            return
          }
          this.entriesList = normalizeDeliveredRefs(raw, this.maxEntries)
          this.loaded = true
        } finally {
          this.loading = null
        }
      })()
      this.loading = pending
    }
    await this.loading
  }

  entries(): DeliveredRefEntry[] {
    return this.entriesList.map((entry) => ({ ...entry }))
  }

  /** True when this handoff ref was already delivered (or its id matched). */
  has(ref: string): boolean {
    const normalized = cleanText(ref, MAX_REF_LENGTH)
    if (!normalized) return false
    return this.entriesList.some(
      (entry) => entry.ref === normalized || (entry.messageId !== '' && entry.messageId === normalized)
    )
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const execute = async (): Promise<T> => {
      await this.ensureLoaded()
      return run()
    }
    const next = this.writeChain.then(execute, execute)
    this.writeChain = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  /** Remembers one delivered ref, keeping only the newest bounded entries. */
  remember(input: string | DeliveredRefEntry, messageId = ''): Promise<void> {
    return this.enqueue(async () => {
      if (this.retired) return
      const rawInput = typeof input === 'string' ? { ref: input, messageId } : input
      const entry = normalizeDeliveredRef(rawInput)
      if (!entry) return
      const previous = this.entriesList
      const next = previous.filter((existing) => existing.ref !== entry.ref)
      next.push(entry)
      while (next.length > this.maxEntries) next.shift()
      this.entriesList = next
      if (this.retired) {
        this.entriesList = []
        return
      }
      try {
        await this.storage.set(
          this.key,
          next.map((item) => ({ ...item }))
        )
      } catch (error) {
        this.entriesList = this.retired ? [] : previous
        throw error
      }
    })
  }
}

/**
 * The minimal policy message used to re-check current allowlists for a
 * recovered run. The placeholder content is a constant and is never persisted
 * or sent anywhere; policy only needs a non-empty text marker here.
 */
export function openRunPolicyMessage(run: OpenRunRecord): PolicyMessage {
  const readOnly = parseMappingKey(run.key)?.readOnly === true
  return {
    chatType: run.chatType,
    chatId: run.chatId,
    senderId: run.senderId,
    mentionedBot: run.mentioned,
    mentionAll: false,
    senderType: 'user',
    rawContentType: 'text',
    content: '[recovered]',
    ...(readOnly ? { accessLevel: 'read-only' as const } : {}),
    ...(run.threadId ? { threadId: run.threadId } : {}),
    ...(run.rootId ? { rootId: run.rootId } : {})
  }
}
