// `orca orchestration send --chat new` does not return the new chat id, so find
// it by diffing `orca bot chats` before and after the send.
import type { BotChatView } from './replies'

export interface DiscoverOptions {
  listChats: () => Promise<BotChatView[]>
  beforeIds: ReadonlySet<string>
  subject: string
  timeoutMs: number
  intervalMs: number
  now: () => number
  sleep: (ms: number) => Promise<void>
}

function normalizeTitle(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
}

/**
 * Returns the single new, open chat created by the handoff. Orca prefixes a
 * plugin sender's title with "plugin:feishu-bridge: ", so matching order is:
 * exact title, then exactly one title containing the subject. Never returns a
 * closed chat, never resorts to "the only fresh chat", and never guesses between
 * multiple fresh chats: binding an unrelated session would leak its replies into
 * this Feishu conversation, so ambiguity must fail instead.
 */
export async function discoverNewChat(options: DiscoverOptions): Promise<BotChatView | null> {
  const { listChats, beforeIds, subject, timeoutMs, intervalMs, now, sleep } = options
  const wanted = normalizeTitle(subject)
  const deadline = now() + timeoutMs

  for (;;) {
    let chats: BotChatView[] = []
    try {
      const listed = await listChats()
      // A malformed response is a failed read, not an empty chat list.
      chats = Array.isArray(listed) ? listed : []
    } catch {
      // A transient CLI failure is retried until the deadline.
    }
    const fresh = chats.filter((chat) => !chat.closed && !beforeIds.has(chat.id))
    const exact = wanted ? fresh.filter((chat) => normalizeTitle(chat.title) === wanted) : []
    if (exact.length === 1) return exact[0]
    if (exact.length === 0) {
      // Orca may decorate the title, e.g. "plugin:feishu-bridge: Feishu: user-1".
      const containing = wanted
        ? fresh.filter((chat) => normalizeTitle(chat.title).includes(wanted))
        : []
      if (containing.length === 1) return containing[0]
    }

    if (now() >= deadline) return null
    await sleep(intervalMs)
  }
}
