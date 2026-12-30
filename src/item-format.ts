// Pure parsers for the `orca bot item list|show --json` envelopes.
//
// Kept separate from `src/items.ts` (the privacy gate, dedupe history and
// answer service) so `src/cli.ts` can import the parsers without a module
// cycle: cli -> item-format, items -> cli is never the other way around.

export interface OrcaItemOwner {
  botId?: string
  name: string
}

export interface OrcaItemChat {
  id: string
  kind?: string
  title?: string
  /** True only when Orca confirmed the chat record is gone (not merely unreadable). */
  gone?: boolean
}

/** One row from `orca bot item list --json`. */
export interface OrcaItem {
  uid: string
  number: number
  owner: OrcaItemOwner | null
  title: string
  status: string
  chat: OrcaItemChat | null
  question: string | null
  version: number
  lastEventId: string
  updatedAt: number
}

export interface OrcaItemAskOption {
  label: string
  detail?: string
}

/** The newest unanswered `ask` of an item. */
export interface OrcaItemAsk {
  askEventId: string
  context: string
  prompt: string
  options: OrcaItemAskOption[]
  /** Zero-based index of the recommended option, or null. */
  recommended: number | null
  /** Questions in this ask; >1 means only the first is shown on a card. */
  questionCount?: number
  /** True when the first question allows multi-select (`multi: true`). */
  multiSelect?: boolean
}

/** `orca bot item show <n> --json`: the item plus its pending question. */
export interface OrcaItemDetail {
  item: OrcaItem
  ask: OrcaItemAsk | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function toItem(raw: unknown): OrcaItem | null {
  if (!isRecord(raw)) return null
  const number = finiteNumber(raw.number)
  if (number === null || !Number.isInteger(number) || number <= 0) return null
  const owner = isRecord(raw.owner)
    ? { botId: text(raw.owner.botId) || undefined, name: text(raw.owner.name) }
    : null
  const chat = isRecord(raw.chat)
    ? {
        id: text(raw.chat.id),
        kind: text(raw.chat.kind) || undefined,
        title: text(raw.chat.title) || undefined,
        ...(raw.chat.gone === true ? { gone: true } : {})
      }
    : null
  return {
    uid: text(raw.uid),
    number,
    owner,
    title: text(raw.title),
    status: text(raw.status),
    chat: chat && chat.id ? chat : null,
    question: typeof raw.question === 'string' ? raw.question : null,
    version: finiteNumber(raw.version) ?? 0,
    lastEventId: text(raw.lastEventId),
    updatedAt: finiteNumber(raw.updatedAt) ?? 0
  }
}

/** Parses `{ ok, result: { botId, botName, items: [...] } }`. */
export function parseItemListResult(result: unknown): OrcaItem[] {
  if (!isRecord(result) || !Array.isArray(result.items)) return []
  return result.items.flatMap((raw) => {
    const item = toItem(raw)
    return item ? [item] : []
  })
}

function parseAsk(event: Record<string, unknown>): OrcaItemAsk | null {
  const id = text(event.id)
  if (!id || !isRecord(event.data) || !isRecord(event.data.ask)) return null
  const ask = event.data.ask
  const questions = Array.isArray(ask.questions)
    ? ask.questions.filter((raw): raw is Record<string, unknown> => isRecord(raw))
    : []
  const question = questions[0] ?? null
  if (!question) return null
  const options: OrcaItemAskOption[] = Array.isArray(question.options)
    ? question.options.flatMap((raw) => {
        if (!isRecord(raw)) return []
        const label = text(raw.label)
        if (!label) return []
        const detail = text(raw.detail)
        return [{ label, ...(detail ? { detail } : {}) }]
      })
    : []
  const recommendedRaw = finiteNumber(question.recommended)
  const recommended =
    recommendedRaw !== null &&
    Number.isInteger(recommendedRaw) &&
    recommendedRaw >= 0 &&
    recommendedRaw < options.length
      ? recommendedRaw
      : null
  const multiSelect =
    question.multi === true || question.multiSelect === true || question.multiple === true
  return {
    askEventId: id,
    context: text(ask.context),
    prompt: text(question.prompt),
    options,
    recommended,
    ...(questions.length > 1 ? { questionCount: questions.length } : {}),
    ...(multiSelect ? { multiSelect: true } : {})
  }
}

/**
 * Extracts the newest *unanswered* ask. An answer is a later event whose
 * `data.answers` names the ask event id (the observed CLI shape), so a new
 * question with a fresh id is pushed even when an older one was answered.
 */
export function extractPendingAsk(events: unknown): OrcaItemAsk | null {
  if (!Array.isArray(events)) return null
  const answered = new Set<string>()
  for (const raw of events) {
    if (!isRecord(raw) || !isRecord(raw.data)) continue
    const answers = raw.data.answers
    if (typeof answers === 'string' && answers) answered.add(answers)
  }
  let pending: OrcaItemAsk | null = null
  for (const raw of events) {
    if (!isRecord(raw)) continue
    const ask = parseAsk(raw)
    if (!ask || answered.has(ask.askEventId)) continue
    pending = ask
  }
  return pending
}

/** Parses `{ ok, result: { item, events } }`. */
export function parseItemDetailResult(result: unknown): OrcaItemDetail | null {
  if (!isRecord(result)) return null
  const item = toItem(result.item)
  if (!item) return null
  return { item, ask: extractPendingAsk(result.events) }
}

/** Normalizes the two spellings the CLI may use (`needs-you`/`needs_you`). */
export function normalizeItemStatus(status: string | null | undefined): string {
  return (status ?? '').trim().toLowerCase().replace(/-/g, '_')
}

export function isNeedsYou(item: Pick<OrcaItem, 'status'>): boolean {
  return normalizeItemStatus(item.status) === 'needs_you'
}
