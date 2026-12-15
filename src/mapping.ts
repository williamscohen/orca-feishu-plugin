// The Feishu chat -> Orca Bot chat mapping survives worker restarts in storage.
import { STORAGE_KEYS } from './config'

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
  const out: Record<string, ChatMapping> = {}
  for (const [feishuChatId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!feishuChatId || !value || typeof value !== 'object' || Array.isArray(value)) continue
    const entry = value as Record<string, unknown>
    if (typeof entry.orcaChatId !== 'string' || !entry.orcaChatId) continue
    const updatedAt =
      typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0
    const scope = normalizeMappingScope(entry.scope)
    out[feishuChatId] = scope
      ? { orcaChatId: entry.orcaChatId, updatedAt, scope }
      : { orcaChatId: entry.orcaChatId, updatedAt }
  }
  return out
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
    const all = await this.load()
    return all[feishuChatId] ?? null
  }

  async set(
    feishuChatId: string,
    orcaChatId: string,
    now = Date.now(),
    scope?: MappingScope
  ): Promise<void> {
    if (this.retired) return
    await this.withMutation(async () => {
      // The load can wait behind storage. A delete may commit in that window;
      // its key delete is already queued, so a write appended after this load
      // would land behind the delete and resurrect the mapping. Abort instead.
      if (this.retired) return
      const all = await this.load()
      if (this.retired) return
      const normalized = normalizeMappingScope(scope)
      all[feishuChatId] = normalized
        ? { orcaChatId, updatedAt: now, scope: normalized }
        : { orcaChatId, updatedAt: now }
      if (this.retired) return
      await this.storage.set(this.key, prune(all))
    })
  }

  async remove(feishuChatId: string): Promise<void> {
    if (this.retired) return
    await this.withMutation(async () => {
      if (this.retired) return
      const all = await this.load()
      if (this.retired) return
      delete all[feishuChatId]
      if (this.retired) return
      await this.storage.set(this.key, all)
    })
  }

  private withMutation(run: () => Promise<void>): Promise<void> {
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
  const entries = Object.entries(all)
  if (entries.length <= MAX_MAPPINGS) return all
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt)
  return Object.fromEntries(entries.slice(0, MAX_MAPPINGS))
}
