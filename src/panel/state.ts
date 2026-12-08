// Pure panel state helpers. This module deliberately has no DOM or `window`
// access so Node tests can cover the view decision, drafts and QR reducer.
import type {
  ConfigInput,
  ConfigView,
  ConnectionState,
  QrDomain,
  QrUpdateEvent
} from '../protocol'

export type PanelView = 'setup' | 'settings'

/** Setup is the first-run view until an app id and a stored secret both exist. */
export function decideView(config: Pick<ConfigView, 'appId' | 'hasSecret'>): PanelView {
  return config.appId.trim() !== '' && config.hasSecret ? 'settings' : 'setup'
}

export const CONNECTION_LABEL: Record<ConnectionState, string> = {
  connected: '已连接',
  connecting: '连接中',
  disconnected: '未连接',
  error: '连接错误'
}

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

export const CONNECTION_TONE: Record<ConnectionState, Tone> = {
  connected: 'success',
  connecting: 'accent',
  disconnected: 'neutral',
  error: 'danger'
}

export const DOMAIN_LABEL: Record<QrDomain, string> = {
  feishu: '飞书（中国）',
  lark: 'Lark（国际版）'
}

export interface DraftConfig {
  appId: string
  domain: QrDomain
  botName: string
  /** One id per line; parsed on save. */
  dmAllowlist: string
  groupsEnabled: boolean
  groupAllowlist: string
  groupSenderAllowlist: string
  groupReplyMode: 'in-place' | 'owner-dm'
  /** Names ticked in the routing allowlist. */
  routableBots: string[]
  onItReaction: boolean
  showProgress: boolean
  replyTimeoutMinutes: number
}

export function draftFromConfig(config: ConfigView): DraftConfig {
  return {
    appId: config.appId,
    domain: config.domain,
    botName: config.botName,
    dmAllowlist: idsToText(config.dmAllowlist),
    groupsEnabled: config.groupsEnabled,
    groupAllowlist: idsToText(config.groupAllowlist),
    groupSenderAllowlist: idsToText(config.groupSenderAllowlist),
    groupReplyMode: config.groupReplyMode,
    routableBots: [...config.routableBots],
    onItReaction: config.onItReaction,
    showProgress: config.showProgress,
    replyTimeoutMinutes: config.replyTimeoutMinutes
  }
}

/** Splits a textarea into ids: trims, drops blanks and `#` comments, dedupes. */
export function parseIdLines(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const value = raw.trim()
    if (!value || value.startsWith('#')) continue
    if (seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

export function idsToText(ids: readonly string[]): string {
  return ids.join('\n')
}

/**
 * Appends an id to a textarea draft. Already-present ids leave the text
 * untouched (so comments and formatting survive); blank ids are ignored.
 */
export function appendAllowedId(text: string, id: string): string {
  const value = id.trim()
  if (!value) return text
  const ids = parseIdLines(text)
  if (ids.includes(value)) return text
  return idsToText([...ids, value])
}

/** The draft from the settings view, in the shape `config.save` takes. */
export function draftToInput(draft: DraftConfig): ConfigInput {
  return {
    appId: draft.appId.trim(),
    domain: draft.domain,
    botName: draft.botName.trim(),
    dmAllowlist: parseIdLines(draft.dmAllowlist),
    groupsEnabled: draft.groupsEnabled,
    groupAllowlist: parseIdLines(draft.groupAllowlist),
    groupSenderAllowlist: parseIdLines(draft.groupSenderAllowlist),
    groupReplyMode: draft.groupReplyMode,
    routableBots: draft.routableBots,
    onItReaction: draft.onItReaction,
    showProgress: draft.showProgress,
    replyTimeoutMinutes: draft.replyTimeoutMinutes
  }
}

/** True when saving the draft would change what the worker stores. */
export function isConfigDirty(draft: DraftConfig, saved: ConfigView): boolean {
  return (
    draft.appId.trim() !== saved.appId.trim() ||
    draft.domain !== saved.domain ||
    draft.botName.trim() !== saved.botName.trim() ||
    !sameList(parseIdLines(draft.dmAllowlist), saved.dmAllowlist) ||
    draft.groupsEnabled !== saved.groupsEnabled ||
    !sameList(parseIdLines(draft.groupAllowlist), saved.groupAllowlist) ||
    !sameList(parseIdLines(draft.groupSenderAllowlist), saved.groupSenderAllowlist) ||
    draft.groupReplyMode !== saved.groupReplyMode ||
    !sameList(draft.routableBots, saved.routableBots) ||
    draft.onItReaction !== saved.onItReaction ||
    draft.showProgress !== saved.showProgress ||
    draft.replyTimeoutMinutes !== saved.replyTimeoutMinutes
  )
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

export type QrViewStatus = 'idle' | 'polling' | 'success' | 'error' | 'cancelled'

export interface QrSessionView {
  sessionId: string
  authUrl: string
  qrDataUri?: string
  expireIn?: number
}

export interface QrState {
  status: QrViewStatus
  session: QrSessionView | null
  error: string | null
  /** A request is in flight: starting, cancelling or waiting for a start result. */
  busy: boolean
}

export const INITIAL_QR_STATE: QrState = {
  status: 'idle',
  session: null,
  error: null,
  busy: false
}

export type QrAction =
  | { type: 'start' }
  | { type: 'ready'; session: QrSessionView }
  | { type: 'failed'; error: string }
  | { type: 'cancel-requested' }
  | { type: 'update'; event: QrUpdateEvent }

export const QR_STATUS_LABEL: Record<QrViewStatus, string> = {
  idle: '未开始',
  polling: '等待手机确认',
  success: '已成功授权',
  error: '授权失败',
  cancelled: '已取消'
}

export const QR_STATUS_TONE: Record<QrViewStatus, Tone> = {
  idle: 'neutral',
  polling: 'accent',
  success: 'success',
  error: 'danger',
  cancelled: 'warning'
}

export function qrReducer(state: QrState, action: QrAction): QrState {
  switch (action.type) {
    case 'start':
      return { status: 'idle', session: null, error: null, busy: true }
    case 'ready':
      return { status: 'polling', session: action.session, error: null, busy: false }
    case 'failed':
      return { status: 'error', session: null, error: action.error, busy: false }
    case 'cancel-requested':
      return { ...state, busy: true }
    case 'update':
      switch (action.event.status) {
        case 'success':
          return { status: 'success', session: null, error: null, busy: false }
        case 'error':
          return {
            status: 'error',
            session: null,
            error: action.event.error ?? '授权失败，请重试。',
            busy: false
          }
        case 'cancelled':
          return {
            status: 'cancelled',
            session: null,
            error: action.event.error ?? '授权已取消。',
            busy: false
          }
        case 'polling':
        default:
          return { ...state, status: 'polling', busy: false }
      }
  }
}
