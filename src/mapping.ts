// The Feishu chat -> Orca Bot chat mapping survives worker restarts in storage.
import { STORAGE_KEYS } from './config'

export interface ChatMapping {
  orcaChatId: string
  updatedAt: number
}

export interface JsonStorage {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
  /** Removes one key; used when a profile is deleted. */
  delete?(key: string): Promise<void>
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
    out[feishuChatId] = { orcaChatId: entry.orcaChatId, updatedAt }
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

  constructor(
    private readonly storage: JsonStorage,
    private readonly key: string = STORAGE_KEYS.mappings
  ) {}

  async load(): Promise<Record<string, ChatMapping>> {
    return normalizeMappings(await this.storage.get(this.key))
  }

  async get(feishuChatId: string): Promise<ChatMapping | null> {
    const all = await this.load()
    return all[feishuChatId] ?? null
  }

  async set(feishuChatId: string, orcaChatId: string, now = Date.now()): Promise<void> {
    await this.withMutation(async () => {
      const all = await this.load()
      all[feishuChatId] = { orcaChatId, updatedAt: now }
      await this.storage.set(this.key, prune(all))
    })
  }

  async remove(feishuChatId: string): Promise<void> {
    await this.withMutation(async () => {
      const all = await this.load()
      delete all[feishuChatId]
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
