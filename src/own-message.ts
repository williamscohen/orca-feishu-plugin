// A bounded set of the card message ids this app itself sent.
//
// Reference expansion must never treat one of our own cards as trusted material:
// a quoted progress or decision card carries our rendering, not a person's
// words, and expanding it could feed callback-shaped text back to a bot. The
// set is insertion-ordered so the oldest id is evicted first, keeping memory
// bounded without a timer.
export const MAX_OWN_MESSAGE_IDS = 300

export class OwnMessageIds {
  private readonly ids = new Set<string>()

  constructor(private readonly max = MAX_OWN_MESSAGE_IDS) {}

  add(messageId: string | undefined | null): void {
    const id = typeof messageId === 'string' ? messageId.trim() : ''
    if (!id) return
    if (this.ids.has(id)) this.ids.delete(id)
    while (this.ids.size >= this.max) {
      const oldest = this.ids.values().next()
      if (oldest.done) break
      this.ids.delete(oldest.value)
    }
    this.ids.add(id)
  }

  has(messageId: string | undefined | null): boolean {
    const id = typeof messageId === 'string' ? messageId.trim() : ''
    return id !== '' && this.ids.has(id)
  }

  get size(): number {
    return this.ids.size
  }

  /** Clears the set on stop / profile deletion so a reused id starts clean. */
  clear(): void {
    this.ids.clear()
  }
}
