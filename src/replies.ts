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

export interface ProgressStep {
  name: string
  state?: string
  /** A one-line tool argument summary (command, path, pattern…). */
  detail?: string
  /** The newest step's output summary, first line only. */
  output?: string
}

/** What the progress card shows for the current turn. */
export interface ProgressView {
  steps: ProgressStep[]
  /** The newest thinking summary, truncated. */
  thinking?: string
  /** The newest pending approval/question text, truncated. */
  pending?: string
  /** The newest error text, truncated. */
  error?: string
}

/** A cheap fingerprint of the transcript, taken before a handoff is sent. */
export interface TranscriptSnapshot {
  count: number
  newestAssistant: string | null
  /** The last entry's stable signature (kind/role/name/text's first 120 chars). */
  newestEntry: string
}

const EMPTY_SNAPSHOT: TranscriptSnapshot = {
  count: 0,
  newestAssistant: null,
  newestEntry: ''
}

export function emptyTranscriptSnapshot(): TranscriptSnapshot {
  return { ...EMPTY_SNAPSHOT }
}

function entrySignature(entry: TranscriptEntry): string {
  const text = typeof entry.text === 'string' ? entry.text.slice(0, 120) : ''
  return [entry.kind ?? '', entry.role ?? '', entry.name ?? '', text]
    .map((part) => part.replace(/[\r\n]+/g, ' '))
    .join('|')
}

export function transcriptSnapshot(
  entries: readonly TranscriptEntry[] | null | undefined
): TranscriptSnapshot {
  if (!Array.isArray(entries)) return emptyTranscriptSnapshot()
  const last = entries.length > 0 ? entries[entries.length - 1] : undefined
  return {
    count: entries.length,
    newestAssistant: newestAssistantText(entries),
    newestEntry: last ? entrySignature(last) : ''
  }
}

/**
 * True when the transcript gained entries, gained a different newest assistant
 * text, or changed its newest entry. Taken after the handoff was sent, so an
 * unchanged transcript never counts even if an earlier reply is still in view.
 */
export function transcriptChanged(
  baseline: TranscriptSnapshot,
  entries: readonly TranscriptEntry[] | null | undefined
): boolean {
  const current = transcriptSnapshot(entries)
  return (
    current.count !== baseline.count ||
    current.newestAssistant !== baseline.newestAssistant ||
    current.newestEntry !== baseline.newestEntry
  )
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

/** The newest non-empty assistant text after `start` (exclusive). */
function latestAssistantAfter(
  entries: readonly TranscriptEntry[],
  start: number
): string | null {
  for (let index = entries.length - 1; index > start; index -= 1) {
    const entry = entries[index]
    if (!entry || entry.kind !== 'message' || entry.role !== 'assistant') continue
    if (typeof entry.text === 'string' && entry.text.trim()) return entry.text
  }
  return null
}

/**
 * The reply for the turn that follows the last user message. Returns null when
 * the window has no user message (so an old reply cannot be mistaken for one).
 */
export function turnReplyText(
  entries: readonly TranscriptEntry[] | null | undefined
): string | null {
  if (!Array.isArray(entries)) return null
  let start = -1
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]
    if (entry && entry.kind === 'message' && entry.role === 'user') {
      start = index
      break
    }
  }
  if (start < 0) return null
  return latestAssistantAfter(entries, start)
}

/** The first 120 characters of the handoff body, used to recognise our entry. */
export function handoffPrefix(body: string | null | undefined): string {
  return typeof body === 'string' ? body.trim().slice(0, 120) : ''
}

/**
 * The newest transcript user entry carrying our handoff body. A previous turn
 * that finishes late must not be attributed to this Feishu message, so replies
 * are anchored to the handoff text we actually sent. Returns -1 when absent.
 *
 * The real entry is a mail envelope, not the bare body: `orca agent read`
 * returns it as `──── From: PLUGIN:FEISHU-BRIDGE … ────\nSubject: …\n<body>
 * \n[Payload: …]`, so the body sits in the middle and we must search for it.
 */
export function handoffEntryIndex(
  entries: readonly TranscriptEntry[] | null | undefined,
  body: string | null | undefined
): number {
  if (!Array.isArray(entries)) return -1
  const prefix = handoffPrefix(body)
  if (!prefix) return -1
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]
    if (!entry || entry.kind !== 'message' || entry.role !== 'user') continue
    if (typeof entry.text === 'string' && entry.text.includes(prefix)) return index
  }
  return -1
}

/**
 * The newest assistant reply after the user entry matching our handoff body.
 * Returns null when our handoff is not in the window yet, so a still-running
 * previous turn can never be forwarded as this message's answer.
 */
export function handoffReplyText(
  entries: readonly TranscriptEntry[] | null | undefined,
  body: string | null | undefined
): string | null {
  if (!Array.isArray(entries)) return null
  const start = handoffEntryIndex(entries, body)
  if (start < 0) return null
  return latestAssistantAfter(entries, start)
}

/**
 * Collapses the transcript of the current turn into the progress view: tool
 * names and states after the last user message, plus — only when `detail` is
 * true — the newest pending approval/question and the newest error. Thinking is
 * not available in `orca agent read`; `src/journal.ts` adds it when the local
 * log is readable.
 *
 * `detail: false` is the group-safe basic view: pending approvals and errors can
 * carry commands, paths and stack traces, so they never reach a group card.
 */
export function progressView(
  entries: readonly TranscriptEntry[] | null | undefined,
  maxSteps = 8,
  detail = true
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

  const steps: ProgressStep[] = []
  let pending: string | undefined
  let error: string | undefined

  for (let index = start; index < entries.length; index += 1) {
    const entry = entries[index]
    if (!entry) continue
    if (entry.kind === 'tool') {
      const name = sanitizeCliText(entry.name ?? '', 60) || '工具'
      const state = typeof entry.state === 'string' && entry.state ? entry.state : undefined
      steps.push(state ? { name, state } : { name })
    } else if (!detail) {
      // The basic view ignores approval/question and error entries entirely.
      continue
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
