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
 * Returns the single new, open chat whose title matches the subject (exact after
 * whitespace/case normalisation). As a fallback, returns the only new chat when
 * its title is empty. Never returns a closed chat, and never invents an id.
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
    const exact = fresh.find((chat) => normalizeTitle(chat.title) === wanted)
    if (exact) return exact
    if (fresh.length === 1 && !normalizeTitle(fresh[0].title)) return fresh[0]

    if (now() >= deadline) return null
    await sleep(intervalMs)
  }
}
