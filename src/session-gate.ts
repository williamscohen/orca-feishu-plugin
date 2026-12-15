/**
 * Per-session-key switch gate shared by the panel's mapping mutations and the
 * Bridge's message admission. It is in-memory, local to one app profile
 * instance, and never part of the global profile lifecycle FIFO.
 *
 * `tryBegin` must be called in the same synchronous turn as the final idle
 * check: no await may sit between `isSessionBusy` returning false and the gate
 * being marked. A switch registered here makes `isSessionBusy` true, so a new
 * message either arrives before the gate (and is seen as pending/active/busy)
 * or after it (and is rejected instead of reading the old mapping), and a
 * second switch for the same key cannot pass the gate concurrently.
 */
export interface SessionSwitchLease {
  release(): void
}

export class SessionSwitchGate {
  private readonly switching = new Set<string>()

  /** Marks a key as switching; null when it is already switching. */
  tryBegin(key: string): SessionSwitchLease | null {
    if (!key || this.switching.has(key)) return null
    this.switching.add(key)
    let released = false
    return {
      release: () => {
        if (released) return
        released = true
        this.switching.delete(key)
      }
    }
  }

  isSwitching(key: string): boolean {
    return key !== '' && this.switching.has(key)
  }
}
