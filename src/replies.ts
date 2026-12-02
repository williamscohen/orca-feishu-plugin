// Reading `orca bot chats` and `orca agent read` output.

export interface BotChatView {
  id: string
  title: string | null
  lastActivityAt: number | null
  lastAsked?: string | null
  lastSaid: string | null
  home?: boolean
  closed?: boolean
}

export interface TranscriptEntry {
  kind?: string
  role?: string
  text?: string
}

/**
 * A reply is seen when the chat is open, `lastSaid` is no longer the baseline
 * (including the first non-null value for a new chat), and the chat was active
 * at or after the moment the handoff was sent.
 */
export function replyDetected(
  chat: BotChatView | null | undefined,
  baseline: string | null,
  sentAt: number
): boolean {
  if (!chat || chat.closed) return false
  if (typeof chat.lastSaid !== 'string' || chat.lastSaid.length === 0) return false
  if (chat.lastSaid === baseline) return false
  const activity = typeof chat.lastActivityAt === 'number' ? chat.lastActivityAt : 0
  return activity >= sentAt
}

/** The newest assistant message in a transcript; the preview in `lastSaid` is never used. */
export function newestAssistantText(entries: readonly TranscriptEntry[] | null | undefined): string | null {
  if (!Array.isArray(entries)) return null
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]
    if (!entry || entry.kind !== 'message' || entry.role !== 'assistant') continue
    if (typeof entry.text === 'string' && entry.text.trim()) return entry.text
  }
  return null
}
