// Pure helpers for the panel's session-binding view. Nothing here reads
// storage, the CLI or a channel: the worker resolves those and hands the
// result in, which keeps the scope rules unit-testable in isolation.

import type { ChatMapping } from './mapping'
import type { ParsedMappingKey } from './route'

/**
 * `dm` and `group` come from the metadata recorded at bind time; `topic` adds
 * the thread dimension of `groupThreadMode`; `unknown` is a legacy mapping
 * written before scope metadata existed.
 */
export type SessionScope = 'dm' | 'group' | 'topic' | 'unknown'

/** Whether the mapped Orca chat still exists, as far as a live read can tell. */
export type SessionChatStatus = 'open' | 'closed' | 'missing' | 'unknown'

export interface SessionBindingView {
  /** The exact mapping key; the panel sends it back for rebind/reset. */
  key: string
  scope: SessionScope
  chatId: string
  botName: string
  threadKey?: string
  chatName?: string
  orcaChatId: string
  orcaChatTitle?: string
  status: SessionChatStatus
  updatedAt: number
  /** True while a turn, queued message or background reply watch owns it. */
  busy: boolean
}

/**
 * The scope of one mapping. A recorded `chatType` is authoritative; for a
 * legacy entry without metadata only the key can tell us that a topic
 * dimension exists, and DM versus group stays unknown instead of guessing.
 */
export function sessionScopeOf(
  mapping: ChatMapping,
  parsed: ParsedMappingKey
): SessionScope {
  if (parsed.threadKey) return 'topic'
  const chatType = mapping.scope?.chatType
  if (chatType === 'p2p') return 'dm'
  if (chatType === 'group') return 'group'
  return 'unknown'
}

/**
 * The bot a mapping belongs to. A key with an explicit routed bot segment
 * (`chat\0Bot`) belongs to that bot, regardless of stale scope metadata. A
 * key without one is the primary bot's legacy key shape, so its owner is the
 * profile's *current* primary bot; a recorded old `scope.botName` is stale
 * after the primary bot is renamed. Only used for display and for validating a
 * switch against that bot's own configured list.
 */
export function sessionBotOf(
  _mapping: ChatMapping,
  parsed: ParsedMappingKey,
  primaryBot: string
): string {
  const explicit = parsed.botName.trim()
  if (explicit) return explicit
  return primaryBot.trim()
}

export interface BuildSessionInput {
  key: string
  mapping: ChatMapping
  parsed: ParsedMappingKey
  primaryBot: string
  busy: boolean
  status: SessionChatStatus
  title?: string | null
}

export function buildSessionBinding(input: BuildSessionInput): SessionBindingView {
  const { key, mapping, parsed, primaryBot, busy, status, title } = input
  const threadKey = parsed.threadKey || mapping.scope?.threadKey || ''
  const view: SessionBindingView = {
    key,
    scope: sessionScopeOf(mapping, { ...parsed, threadKey }),
    chatId: parsed.chatId,
    botName: sessionBotOf(mapping, parsed, primaryBot),
    orcaChatId: mapping.orcaChatId,
    status,
    updatedAt: mapping.updatedAt,
    busy
  }
  if (threadKey) view.threadKey = threadKey
  const chatName = mapping.scope?.chatName?.trim()
  if (chatName) view.chatName = chatName
  if (typeof title === 'string' && title.trim()) view.orcaChatTitle = title.trim()
  return view
}

const SCOPE_ORDER: Record<SessionScope, number> = {
  dm: 0,
  group: 1,
  topic: 2,
  unknown: 3
}

/** Stable display order: DM, group, topic, legacy; then by name and chat id. */
export function sortSessions(sessions: readonly SessionBindingView[]): SessionBindingView[] {
  return [...sessions].sort((left, right) => {
    const byScope = SCOPE_ORDER[left.scope] - SCOPE_ORDER[right.scope]
    if (byScope !== 0) return byScope
    return (
      (left.chatName ?? left.chatId).localeCompare(right.chatName ?? right.chatId) ||
      left.chatId.localeCompare(right.chatId)
    )
  })
}

/** True when the mapping may be switched: it must exist and be completely idle. */
export function canSwitchSession(
  view: Pick<SessionBindingView, 'busy' | 'status'>
): boolean {
  return !view.busy && view.status !== 'closed' && view.status !== 'missing'
}
