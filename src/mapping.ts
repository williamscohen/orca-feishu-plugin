// The Feishu chat -> Orca Bot chat mapping survives worker restarts in storage.
import { STORAGE_KEYS } from './config'
import { isReservedObjectKey } from './route'

/**
 * Non-secret metadata recorded when a turn binds a Feishu conversation. It
 * lets the panel tell DM, group and topic scopes apart and name the bot a
 * mapping belongs to, without ever storing message text or credentials.
 */
export interface MappingScope {
  chatType: 'p2p' | 'group'
  /** A sanitized group display name, when one was available. */
  chatName?: string
  /** The configured bot name this mapping was created for. */
  botName?: string
  /** The topic/thread dimension when `groupThreadMode` produced the key. */
  threadKey?: string
}

export interface ChatMapping {
  orcaChatId: string
  updatedAt: number
  /** Absent for mappings written by versions before scope metadata existed. */
  scope?: MappingScope
}

const SCOPE_TEXT_MAX = 120

function scopeText(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, SCOPE_TEXT_MAX)
}

/** Reads optional scope metadata defensively; a damaged value is dropped. */
export function normalizeMappingScope(raw: unknown): MappingScope | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const value = raw as Record<string, unknown>
  if (value.chatType !== 'p2p' && value.chatType !== 'group') return undefined
  const scope: MappingScope = { chatType: value.chatType }
  const chatName = scopeText(value.chatName)
  if (chatName) scope.chatName = chatName
  const botName = scopeText(value.botName)
  if (botName) scope.botName = botName
  const threadKey = scopeText(value.threadKey)
  if (threadKey) scope.threadKey = threadKey
  return scope
}

export interface JsonStorage {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
  /** Removes one key; used when a profile is deleted. */
  delete?(key: string): Promise<void>
}

/**
 * Serializes storage operations by key, across every instance that shares it.
 *
 * Refused history, pushed-item dedupe and conversation mappings are scoped to
 * a profile id, but a profile can be deleted and rebuilt with the same id.
 * Those are different component instances talking to the same storage key, so
 * a per-instance queue cannot order an old write against the delete cleanup or
 * the rebuild's first read. The runtime owns one of these for the whole worker
 * lifetime and passes it to the per-profile mappings, history and dedupe
 * stores.
 *
 * A delete enqueued after a write therefore runs after that write settles,
 * even when the write is the one that was already handed to storage before
 * the delete commit. Reads join the same chain, so a same-id rebuild cannot
 * observe a value that a queued delete is about to remove.
 *
 * The stored tail always resolves: one failed operation rejects its caller
 * but never blocks the next operation for that key.
 */
export class KeyedStorage implements JsonStorage {
  private readonly tails = new Map<string, Promise<void>>()

  constructor(private readonly storage: JsonStorage) {}

  get(key: string): Promise<unknown> {
    return this.withKey(key, () => this.storage.get(key))
  }

  set(key: string, value: unknown): Promise<void> {
    return this.withKey(key, () => this.storage.set(key, value))
  }

  async delete(key: string): Promise<void> {
    await this.withKey(key, async () => {
      await this.storage.delete?.(key)
    })
  }

  private withKey<T>(key: string, run: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve()
    const next = previous.then(run, run)
    const settled = next.then(
      () => undefined,
      () => undefined
    )
    this.tails.set(key, settled)
    // Keep the map bounded by long-lived profiles. A newer operation replaces
    // the tail first, so this cleanup only removes an already-finished chain.
    void settled.then(() => {
      if (this.tails.get(key) === settled) this.tails.delete(key)
    })
    return next
  }
}

/**
 * Bounded conversation map. `groupThreadMode` multiplies the entries of an
 * active group (one per topic), so the cap is higher than the pre-0.5.0 value
 * to keep LRU eviction from dropping an active thread's context.
 */
export const MAX_MAPPINGS = 500

function normalizeMappings(raw: unknown): Record<string, ChatMapping> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const entries: Array<[string, ChatMapping]> = []
  for (const [feishuChatId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isReservedObjectKey(feishuChatId)) continue
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    if (!Object.hasOwn(value, 'orcaChatId')) continue
    const entry = value as Record<string, unknown>
    if (typeof entry.orcaChatId !== 'string' || !entry.orcaChatId) continue
    const updatedAt =
      typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0
    const scope = normalizeMappingScope(Object.hasOwn(entry, 'scope') ? entry.scope : undefined)
    entries.push([
      feishuChatId,
      scope
        ? { orcaChatId: entry.orcaChatId, updatedAt, scope }
        : { orcaChatId: entry.orcaChatId, updatedAt }
    ])
  }
  return Object.fromEntries(entries)
}

/** Own-property read that never resolves an `Object.prototype` member. */
export function findMapping(
  all: Record<string, ChatMapping>,
  key: string
): ChatMapping | null {
  if (isReservedObjectKey(key) || !Object.hasOwn(all, key)) return null
  return all[key] ?? null
}

/** True when two mappings carry the same value, version and scope snapshot. */
function sameMapping(left: ChatMapping, right: ChatMapping): boolean {
  if (left.orcaChatId !== right.orcaChatId || left.updatedAt !== right.updatedAt) return false
  const leftScope = normalizeMappingScope(left.scope)
  const rightScope = normalizeMappingScope(right.scope)
  return JSON.stringify(leftScope ?? null) === JSON.stringify(rightScope ?? null)
}

function rejectedKeyError(): Error {
  return new Error('无效的会话映射键。')
}

export type ConditionalWriteResult =
  | { ok: true; mapping?: ChatMapping }
  | { ok: false; reason: 'reserved' | 'retired' | 'changed' | 'conflict' | 'bot'; error: string }

/** Result of an unconditional mapping write; conflicts never overwrite a row. */
export type MappingSetResult =
  | { ok: true; mapping: ChatMapping }
  | { ok: false; reason: 'retired' | 'conflict'; error: string }

const TARGET_CONFLICT_ERROR = '目标 Orca 会话已绑定到其它飞书会话，请选择其他会话。'

/** Returns another mapping key that already owns `orcaChatId`, if any. */
function targetOwner(
  all: Record<string, ChatMapping>,
  key: string,
  orcaChatId: string
): string | null {
  for (const [otherKey, other] of Object.entries(all)) {
    if (otherKey === key) continue
    if (other.orcaChatId === orcaChatId) return otherKey
  }
  return null
}

export interface ConditionalRebindInput {
  key: string
  /** The exact value observed when the rebind was initiated. */
  expected: ChatMapping
  /** The bot that owned the mapping when the rebind was initiated. */
  expectedBot: string
  targetChatId: string
  now: number
  scope?: MappingScope
  /** Derives the mapping's current owning bot from the current config. */
  botOf: (mapping: ChatMapping) => string
  /** True only when that bot is still configured for this app. */
  isBotConfigured: (bot: string) => boolean
}

export class MappingStore {
  /**
   * `set`/`remove` persist the whole mapping table. Different Feishu chats are
   * not serialized by the Bridge, so two overlapping read-modify-write calls
   * could otherwise both load the same snapshot and one would erase the other.
   * This queue is per store instance (per profile); it never spans workers or
   * processes, and failures do not poison the next mutation.
   */
  private mutationChain: Promise<void> = Promise.resolve()
  /** Set synchronously by the delete commit before its key delete is queued. */
  private retired = false

  constructor(
    private readonly storage: JsonStorage,
    private readonly key: string = STORAGE_KEYS.mappings
  ) {}

  /** Permanently stops this store from writing; its profile is being deleted. */
  retire(): void {
    this.retired = true
  }

  async load(): Promise<Record<string, ChatMapping>> {
    if (this.retired) return {}
    return normalizeMappings(await this.storage.get(this.key))
  }

  async get(feishuChatId: string): Promise<ChatMapping | null> {
    if (isReservedObjectKey(feishuChatId)) return null
    const all = await this.load()
    return findMapping(all, feishuChatId)
  }

  async set(
    feishuChatId: string,
    orcaChatId: string,
    now = Date.now(),
    scope?: MappingScope
  ): Promise<MappingSetResult> {
    if (isReservedObjectKey(feishuChatId)) throw rejectedKeyError()
    if (this.retired) {
      return { ok: false, reason: 'retired', error: '应用已删除，操作已取消。' }
    }
    return this.withMutation(async () => {
      // The load can wait behind storage. A delete may commit in that window;
      // its key delete is already queued, so a write appended after this load
      // would land behind the delete and resurrect the mapping. Abort instead.
      if (this.retired) {
        return { ok: false as const, reason: 'retired' as const, error: '应用已删除，操作已取消。' }
      }
      const all = await this.load()
      if (this.retired) {
        return { ok: false as const, reason: 'retired' as const, error: '应用已删除，操作已取消。' }
      }
      // Target uniqueness is enforced inside the same mutation FIFO as every
      // other mapping write, so ordinary discovery cannot overwrite/duplicate
      // a target that a conditional rebind just claimed (and vice versa).
      if (targetOwner(all, feishuChatId, orcaChatId)) {
        return { ok: false as const, reason: 'conflict' as const, error: TARGET_CONFLICT_ERROR }
      }
      const normalized = normalizeMappingScope(scope)
      const next: ChatMapping = normalized
        ? { orcaChatId, updatedAt: now, scope: normalized }
        : { orcaChatId, updatedAt: now }
      const table = Object.fromEntries(
        [
          ...Object.entries(all).filter(([key]) => key !== feishuChatId),
          [feishuChatId, next] as [string, ChatMapping]
        ]
      )
      if (this.retired) {
        return { ok: false as const, reason: 'retired' as const, error: '应用已删除，操作已取消。' }
      }
      await this.storage.set(this.key, prune(table))
      return { ok: true as const, mapping: next }
    })
  }

  async remove(feishuChatId: string): Promise<void> {
    if (isReservedObjectKey(feishuChatId)) throw rejectedKeyError()
    if (this.retired) return
    await this.withMutation(async () => {
      if (this.retired) return
      const all = await this.load()
      if (this.retired) return
      const table = Object.fromEntries(
        Object.entries(all).filter(([key]) => key !== feishuChatId)
      )
      if (this.retired) return
      await this.storage.set(this.key, table)
    })
  }

  /**
   * Conditionally rewrites one existing mapping inside the same mutation queue
   * as every other write. The snapshot must still match the stored value, the
   * owning bot must still be current, and the target Orca chat must not be
   * bound to another Feishu conversation in this profile.
   */
  async conditionalRebind(input: ConditionalRebindInput): Promise<ConditionalWriteResult> {
    if (isReservedObjectKey(input.key)) {
      return { ok: false, reason: 'reserved', error: '会话映射无效。' }
    }
    if (this.retired) return { ok: false, reason: 'retired', error: '应用已删除，操作已取消。' }
    return this.withMutation(async () => {
      if (this.retired) {
        return { ok: false, reason: 'retired', error: '应用已删除，操作已取消。' }
      }
      const all = await this.load()
      if (this.retired) {
        return { ok: false, reason: 'retired', error: '应用已删除，操作已取消。' }
      }
      const current = findMapping(all, input.key)
      if (!current || !sameMapping(current, input.expected)) {
        return { ok: false, reason: 'changed', error: '映射已变化，请刷新后重试。' }
      }
      const currentBot = input.botOf(current).trim()
      if (
        !currentBot ||
        currentBot.toLowerCase() !== input.expectedBot.trim().toLowerCase() ||
        !input.isBotConfigured(currentBot)
      ) {
        return {
          ok: false,
          reason: 'bot',
          error: '该映射的目标 Bot 已不在当前应用配置中，无法修改。'
        }
      }
      if (targetOwner(all, input.key, input.targetChatId)) {
        return {
          ok: false,
          reason: 'conflict',
          error: TARGET_CONFLICT_ERROR
        }
      }
      const normalized = normalizeMappingScope(input.scope)
      const updated: ChatMapping = normalized
        ? { orcaChatId: input.targetChatId, updatedAt: input.now, scope: normalized }
        : { orcaChatId: input.targetChatId, updatedAt: input.now }
      const table = Object.fromEntries(
        [
          ...Object.entries(all).filter(([key]) => key !== input.key),
          [input.key, updated] as [string, ChatMapping]
        ]
      )
      if (this.retired) {
        return { ok: false, reason: 'retired', error: '应用已删除，操作已取消。' }
      }
      await this.storage.set(this.key, prune(table))
      return { ok: true, mapping: updated }
    })
  }

  /** Removes one mapping only if its stored value still matches the snapshot. */
  async removeIfUnchanged(
    feishuChatId: string,
    expected: ChatMapping
  ): Promise<ConditionalWriteResult> {
    if (isReservedObjectKey(feishuChatId)) {
      return { ok: false, reason: 'reserved', error: '会话映射无效。' }
    }
    if (this.retired) return { ok: false, reason: 'retired', error: '应用已删除，操作已取消。' }
    return this.withMutation(async () => {
      if (this.retired) {
        return { ok: false, reason: 'retired', error: '应用已删除，操作已取消。' }
      }
      const all = await this.load()
      if (this.retired) {
        return { ok: false, reason: 'retired', error: '应用已删除，操作已取消。' }
      }
      const current = findMapping(all, feishuChatId)
      if (!current || !sameMapping(current, expected)) {
        return { ok: false, reason: 'changed', error: '映射已变化，请刷新后重试。' }
      }
      const table = Object.fromEntries(
        Object.entries(all).filter(([key]) => key !== feishuChatId)
      )
      if (this.retired) {
        return { ok: false, reason: 'retired', error: '应用已删除，操作已取消。' }
      }
      await this.storage.set(this.key, table)
      return { ok: true }
    })
  }

  private withMutation<T>(run: () => Promise<T>): Promise<T> {
    const next = this.mutationChain.then(run, run)
    // The stored tail always resolves, so one failed write cannot block later
    // mappings; the caller still receives its own rejection through `next`.
    this.mutationChain = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }
}

/** Keeps the store bounded; the least recently updated mappings go first. */
function prune(all: Record<string, ChatMapping>): Record<string, ChatMapping> {
  const entries = Object.entries(all).filter(([key]) => !isReservedObjectKey(key))
  if (entries.length <= MAX_MAPPINGS) return Object.fromEntries(entries)
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt)
  return Object.fromEntries(entries.slice(0, MAX_MAPPINGS))
}
