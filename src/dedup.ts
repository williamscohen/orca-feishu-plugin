// Feishu retries an event it could not acknowledge, and a reconnect can replay a
// short window. Remember each message_id for a while so one message is handled once.
export class Deduper {
  private readonly seen = new Map<string, number>()

  constructor(
    private readonly ttlMs = 10 * 60 * 1000,
    private readonly maxEntries = 2000
  ) {}

  /** True when the id was already seen inside the TTL. An expired entry is forgotten. */
  has(id: string, now = Date.now()): boolean {
    const at = this.seen.get(id)
    if (at === undefined) return false
    if (now - at > this.ttlMs) {
      this.seen.delete(id)
      return false
    }
    return true
  }

  /** Records the id. Returns false when it was already there. */
  add(id: string, now = Date.now()): boolean {
    if (this.has(id, now)) return false
    this.seen.set(id, now)
    this.evict(now)
    return true
  }

  /** Records the id and says whether this is its first sighting. */
  first(id: string, now = Date.now()): boolean {
    return this.add(id, now)
  }

  get size(): number {
    return this.seen.size
  }

  private evict(now: number): void {
    // Map iteration is insertion order, so the oldest entries come first.
    for (const [id, at] of this.seen) {
      if (this.seen.size <= this.maxEntries && now - at <= this.ttlMs) break
      this.seen.delete(id)
    }
  }
}
