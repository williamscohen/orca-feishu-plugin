// v1.0 B4: one-click live round-trip self-check.
//
// A probe card is sent to the first explicit owner DM. The operator taps the
// callback button and the same card turns green in place. State is worker
// memory only (bounded, 10-minute TTL), never persisted, backed up or logged;
// confirming never wakes Orca or creates task records.
import { randomUUID } from 'node:crypto'
import { isExplicitDmTarget } from './items'
import type { SelfCheckView } from './protocol'

/** At most this many probe records are held in memory at once. */
export const MAX_SELF_CHECK_PROBES = 20
/** A pending probe expires (and becomes failed) after 10 minutes. */
export const SELF_CHECK_TTL_MS = 10 * 60 * 1000
export const SELF_CHECK_PROMPT_TITLE = 'Feishu Bridge 往返自检'
export const SELF_CHECK_CALLBACK_KIND = 'orca_self_check'

const EXPIRED_ERROR = '自检超时未确认。'
const EXPIRED_TOAST = '自检已过期，请重新发起。'
const NOT_FOUND_TOAST = '自检已失效，请重新发起。'
export const SELF_CHECK_UNAUTHORIZED_TOAST = '仅 Owner 私聊白名单可确认自检。'
const MISMATCH_TOAST = '自检与当前应用不匹配。'

export interface SelfCheckProbe {
  probeId: string
  profileId: string
  sentAt: number
  expiresAt: number
  status: 'pending' | 'passed' | 'failed'
  confirmedAt?: number
  latencyMs?: number
  error?: string
}

function makeCard2(template: 'blue' | 'green', title: string, elements: object[]): object {
  return {
    schema: '2.0',
    config: { width_mode: 'fill', update_multi: true, summary: { content: title } },
    header: { template, title: { tag: 'plain_text', content: title } },
    body: { direction: 'vertical', padding: '12px 12px 12px 12px', elements }
  }
}

export interface SelfCheckPromptCardInput {
  profileId: string
  probeId: string
}

/** Blue Card 2.0 prompt with one callback button carrying only opaque ids. */
export function buildSelfCheckPromptCard(input: SelfCheckPromptCardInput): object {
  return makeCard2('blue', SELF_CHECK_PROMPT_TITLE, [
    {
      tag: 'div',
      text: {
        tag: 'plain_text',
        content: '点击下方按钮确认飞书往返可达。自检只更新卡片状态，不会触发 Orca 任务。'
      }
    },
    {
      tag: 'button',
      text: { tag: 'plain_text', content: '开始往返自检' },
      type: 'primary',
      behaviors: [
        {
          type: 'callback',
          value: {
            kind: SELF_CHECK_CALLBACK_KIND,
            probeId: input.probeId,
            profileId: input.profileId
          }
        }
      ]
    }
  ])
}

/** Green terminal card with no buttons. */
export function buildSelfCheckPassedCard(latencyMs: number): object {
  const seconds = (Math.max(0, latencyMs) / 1000).toFixed(1)
  return makeCard2('green', `✅ 往返自检通过 · 用时 ${seconds}s`, [
    {
      tag: 'div',
      text: { tag: 'plain_text', content: '飞书消息回调往返正常；未创建任何 Orca 任务。' }
    }
  ])
}

export type SelfCheckConfirmResult =
  | {
      ok: true
      probeId: string
      card: object
      view: SelfCheckView
      latencyMs: number
      confirmedAt: number
    }
  | {
      ok: false
      reason: 'not_found' | 'profile_mismatch' | 'unauthorized' | 'expired'
      toast: { type: 'error'; content: string }
    }

export interface SelfCheckManagerOptions {
  now?: () => number
  createProbeId?: () => string
}

/** Bounded memory-only probe table and the confirm state machine. */
export class SelfCheckManager {
  private probes = new Map<string, SelfCheckProbe>()
  private readonly now: () => number
  private readonly createProbeId: () => string

  constructor(options: SelfCheckManagerOptions = {}) {
    this.now = options.now ?? (() => Date.now())
    this.createProbeId = options.createProbeId ?? (() => `sc_${randomUUID()}`)
  }

  /** Creates a pending probe (evicting the oldest when at capacity) and its prompt card. */
  begin(profileId: string): { probeId: string; sentAt: number; card: object } {
    const sentAt = this.now()
    const probeId = this.createProbeId()
    while (this.probes.size >= MAX_SELF_CHECK_PROBES) {
      const oldest = this.probes.keys().next()
      if (oldest.done) break
      this.probes.delete(oldest.value)
    }
    this.probes.set(probeId, {
      probeId,
      profileId,
      sentAt,
      expiresAt: sentAt + SELF_CHECK_TTL_MS,
      status: 'pending'
    })
    return {
      probeId,
      sentAt,
      card: buildSelfCheckPromptCard({ profileId, probeId })
    }
  }

  /** Marks a probe failed (e.g. the send itself threw). Unknown ids are ignored. */
  fail(probeId: string, error: string): void {
    const probe = this.probes.get(probeId)
    if (!probe || probe.status !== 'pending') return
    probe.status = 'failed'
    probe.error = sanitizeError(error)
  }

  /** Marks the profile's latest pending probe failed after a send error with no id. */
  failProfile(profileId: string, error: string): void {
    const probe = this.latestFor(profileId)
    if (!probe || probe.status !== 'pending') return
    probe.status = 'failed'
    probe.error = sanitizeError(error)
  }

  /** The latest probe state for one profile, lazily applying TTL expiry. */
  current(profileId: string): SelfCheckView | undefined {
    const probe = this.latestFor(profileId)
    if (!probe) return undefined
    this.expireIfNeeded(probe)
    return toView(probe)
  }

  /**
   * Confirms a callback tap. Only an explicit owner DM allowlist operator may
   * confirm, the profile id must match the probe, and the probe must exist and
   * be unexpired. Success turns the probe green; the caller returns the card
   * raw in place and pushes `status.changed`.
   */
  confirm(input: {
    profileId: string
    probeId: string
    operatorOpenId: unknown
    dmAllowlist: readonly string[]
  }): SelfCheckConfirmResult {
    if (!isExplicitDmTarget(input.dmAllowlist, input.operatorOpenId)) {
      return {
        ok: false,
        reason: 'unauthorized',
        toast: { type: 'error', content: SELF_CHECK_UNAUTHORIZED_TOAST }
      }
    }
    if (typeof input.probeId !== 'string' || !input.probeId) {
      return { ok: false, reason: 'not_found', toast: { type: 'error', content: NOT_FOUND_TOAST } }
    }
    const probe = this.probes.get(input.probeId)
    if (!probe) {
      return { ok: false, reason: 'not_found', toast: { type: 'error', content: NOT_FOUND_TOAST } }
    }
    if (probe.profileId !== input.profileId) {
      return {
        ok: false,
        reason: 'profile_mismatch',
        toast: { type: 'error', content: MISMATCH_TOAST }
      }
    }
    if (this.expireIfNeeded(probe)) {
      return { ok: false, reason: 'expired', toast: { type: 'error', content: EXPIRED_TOAST } }
    }
    if (probe.status !== 'pending') {
      return { ok: false, reason: 'not_found', toast: { type: 'error', content: NOT_FOUND_TOAST } }
    }
    const now = this.now()
    const latencyMs = Math.max(0, now - probe.sentAt)
    probe.status = 'passed'
    probe.confirmedAt = now
    probe.latencyMs = latencyMs
    return {
      ok: true,
      probeId: probe.probeId,
      card: buildSelfCheckPassedCard(latencyMs),
      view: toView(probe),
      latencyMs,
      confirmedAt: now
    }
  }

  /** Clears all probes of one profile (disconnect or delete). */
  clear(profileId: string): void {
    for (const [id, probe] of this.probes) {
      if (probe.profileId === profileId) this.probes.delete(id)
    }
  }

  /** Clears the whole memory table. */
  clearAll(): void {
    this.probes.clear()
  }

  size(): number {
    return this.probes.size
  }

  private latestFor(profileId: string): SelfCheckProbe | undefined {
    let latest: SelfCheckProbe | undefined
    for (const probe of this.probes.values()) {
      if (probe.profileId !== profileId) continue
      if (!latest || probe.sentAt >= latest.sentAt) latest = probe
    }
    return latest
  }

  private expireIfNeeded(probe: SelfCheckProbe): boolean {
    if (probe.status !== 'pending') return false
    if (this.now() < probe.expiresAt) return false
    probe.status = 'failed'
    probe.error = EXPIRED_ERROR
    return true
  }
}

function sanitizeError(value: string): string {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  return text.slice(0, 120) || '发送失败。'
}

function toView(probe: SelfCheckProbe): SelfCheckView {
  return {
    status: probe.status,
    sentAt: probe.sentAt,
    ...(probe.confirmedAt !== undefined ? { confirmedAt: probe.confirmedAt } : {}),
    ...(probe.latencyMs !== undefined ? { latencyMs: probe.latencyMs } : {}),
    ...(probe.error !== undefined ? { error: probe.error } : {})
  }
}
