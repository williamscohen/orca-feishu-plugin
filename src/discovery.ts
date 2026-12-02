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
 * Returns the single new, open chat created by the handoff. Orca prefixes the
 * title with "your owner's agent: " (botRequestChatTitle), so matching order is:
 * exact title, then exactly one title containing the subject, then exactly one
 * fresh chat at all. Never returns a closed chat, and never guesses between
 * multiple fresh chats.
 */
export async function discoverNewChat(options: DiscoverOptions): Promise<BotChatView | null> {
  const { listChats, beforeIds, subject, timeoutMs, intervalMs, now, sleep } = options
  const wanted = normalizeTitle(subject)
  const deadline = now() + timeoutMs

  for (;;) {
    let chats: BotChatView[] = []
    try {
      chats = await listChats()
    } catch {
      // A transient CLI failure is retried until the deadline.
    }
    const fresh = chats.filter((chat) => !chat.closed && !beforeIds.has(chat.id))
    const exact = wanted ? fresh.filter((chat) => normalizeTitle(chat.title) === wanted) : []
    if (exact.length === 1) return exact[0]
    if (exact.length === 0) {
      // Orca may decorate the title, e.g. "your owner's agent: Feishu: user-1".
      const containing = wanted
        ? fresh.filter((chat) => normalizeTitle(chat.title).includes(wanted))
        : []
      if (containing.length === 1) return containing[0]
      // Last resort: the send produced exactly one new chat, so it must be ours.
      if (fresh.length === 1) return fresh[0]
    }

    if (now() >= deadline) return null
    await sleep(intervalMs)
  }
}
