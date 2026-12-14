// One-time 6-digit DM pairing codes, kept in memory for one app profile.
//
// A code is generated only from the Orca panel; a stranger who was refused by
// the DM allowlist may redeem it in a private chat with `/pair <code>`. The
// store never touches storage, backups or logs: `deleteProfile`/`dispose`
// simply drop the instance. Verification compares equal-length byte buffers
// with `timingSafeEqual`, consumes a matching code immediately, and allows at
// most five wrong attempts before the code becomes void.
import { randomInt, timingSafeEqual } from 'node:crypto'

export const PAIRING_CODE_TTL_MS = 10 * 60 * 1000
export const PAIRING_MAX_ATTEMPTS = 5
export const PAIRING_CODE_LENGTH = 6

export interface PairingView {
  active: boolean
  code?: string
  expiresAt?: number
  attemptsLeft?: number
}

export type PairingVerifyResult =
  | { ok: true }
  | { ok: false; reason: 'inactive' }
  | { ok: false; reason: 'mismatch'; attemptsLeft: number }
  | { ok: false; reason: 'exhausted' }

interface PairingState {
  code: string
  expiresAt: number
  attemptsLeft: number
}

/** A per-profile in-memory pairing code. Never persisted, never logged. */
export class PairingStore {
  private state: PairingState | null = null

  /**
   * Creates a fresh 6-digit code, replacing any earlier one. `now` is passed
   * explicitly so tests and the worker share one clock seam.
   */
  generate(now: number): PairingView {
    const code = String(randomInt(100000, 1000000))
    this.state = {
      code,
      expiresAt: now + PAIRING_CODE_TTL_MS,
      attemptsLeft: PAIRING_MAX_ATTEMPTS
    }
    return this.status(now)
  }

  /** The live view, or `{ active: false }`; an expired code is dropped. */
  status(now: number): PairingView {
    const state = this.state
    if (!state) return { active: false }
    if (!Number.isFinite(now) || now >= state.expiresAt) {
      this.state = null
      return { active: false }
    }
    return {
      active: true,
      code: state.code,
      expiresAt: state.expiresAt,
      attemptsLeft: state.attemptsLeft
    }
  }

  /** Voids the current code immediately. */
  revoke(): void {
    this.state = null
  }

  /** Same as `revoke`; named for the profile lifecycle callers. */
  clear(): void {
    this.state = null
  }

  /**
   * Checks one attempt. A match consumes the code. A mismatch spends one
   * attempt; spending the last one also voids the code. An absent or expired
   * code always reports `inactive`, so an attacker cannot tell the two apart.
   */
  verify(input: unknown, now: number): PairingVerifyResult {
    const state = this.state
    if (!state || !Number.isFinite(now) || now >= state.expiresAt) {
      this.state = null
      return { ok: false, reason: 'inactive' }
    }
    const candidate = typeof input === 'string' ? input.trim() : ''
    const expected = Buffer.from(state.code, 'utf8')
    const given = Buffer.from(candidate, 'utf8')
    const matches =
      given.length === expected.length && timingSafeEqual(given, expected)
    if (matches) {
      this.state = null
      return { ok: true }
    }
    state.attemptsLeft -= 1
    if (state.attemptsLeft <= 0) {
      this.state = null
      return { ok: false, reason: 'exhausted' }
    }
    return { ok: false, reason: 'mismatch', attemptsLeft: state.attemptsLeft }
  }
}

/** A display-safe `/pair <code>` command label for the panel. */
export function pairCommand(code: string): string {
  return `/pair ${code}`
}
