// Reading `orca bot chats` and `orca agent read` output.
import { sanitizeCliText } from './cli'

export interface BotChatView {
  id: string
  title: string | null
  lastActivityAt: number | null
  lastAsked?: string | null
  lastSaid: string | null
  home?: boolean
  closed?: boolean
}

export interface TranscriptTool {
  name?: string
  state?: string
}

export interface TranscriptEntry {
  kind?: string
  role?: string
  text?: string
  name?: string
  state?: string
  pending?: boolean
  tools?: TranscriptTool[]
}

/** What the progress card shows for the current turn; never tool arguments or output. */
export interface ProgressView {
  steps: Array<{ name: string; state?: string }>
  /** The newest pending approval/question text, truncated. */
  pending?: string
  /** The newest error text, truncated. */
  error?: string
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

/**
 * Collapses the transcript of the current turn into the progress view: tool
 * names and states after the last user message, plus the newest pending
 * approval/question and the newest error. Thinking is not available in
 * `orca agent read`, and tool arguments/output are never included.
 */
export function progressView(
  entries: readonly TranscriptEntry[] | null | undefined,
  maxSteps = 8
): ProgressView {
  if (!Array.isArray(entries)) return { steps: [] }

  // Only the current turn matters: everything after the last user message.
  let start = 0
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]
    if (entry && entry.kind === 'message' && entry.role === 'user') {
      start = index + 1
      break
    }
  }

  const steps: Array<{ name: string; state?: string }> = []
  let pending: string | undefined
  let error: string | undefined

  for (let index = start; index < entries.length; index += 1) {
    const entry = entries[index]
    if (!entry) continue
    if (entry.kind === 'tool') {
      const name = sanitizeCliText(entry.name ?? '', 60) || '工具'
      const state = typeof entry.state === 'string' && entry.state ? entry.state : undefined
      steps.push(state ? { name, state } : { name })
    } else if ((entry.kind === 'approval' || entry.kind === 'question') && entry.pending === true) {
      pending = sanitizeCliText(entry.text ?? '', 200)
    } else if (entry.kind === 'error') {
      error = sanitizeCliText(entry.text ?? '', 200)
    }
  }

  const limit = Number.isFinite(maxSteps) ? Math.max(0, Math.trunc(maxSteps)) : 8
  const view: ProgressView = { steps: limit === 0 ? [] : steps.slice(-limit) }
  if (pending) view.pending = pending
  if (error) view.error = error
  return view
}
