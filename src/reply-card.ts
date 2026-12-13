// Card JSON 2.0 reply rendering with block-safe folding.
//
// A bot reply can be long, and Feishu's chat list shows a short summary while
// the message body is a card. This module splits Markdown into *blocks* (a
// fenced code block, a GFM table, a continuous list, a heading, a quote, …) so
// a fold never cuts one in half, closes an unterminated fence, and keeps a
// heading from being stranded at the fold boundary. Everything is pure: no
// Node built-ins, no SDK, no IO. `src/delivery.ts` sends the resulting cards
// and falls back to Markdown/plain text when a tenant rejects Card 2.0.
//
// The four reading modes:
//   * `smart`    – short replies show in full; long ones keep a ~1000-char /
//                  20-line first screen and fold the rest into one panel.
//   * `compact`  – a tighter ~600-char / 12-line first screen.
//   * `expanded` – Card 2.0 typography with no automatic fold.
//   * `classic`  – no card at all; the caller uses chunkText + markdown/text.

export type ReplyCardMode = 'smart' | 'compact' | 'expanded' | 'classic'

export const REPLY_CARD_MODES = ['smart', 'compact', 'expanded', 'classic'] as const

/** Panel and selector copy; kept here so the panel and `/status` agree. */
export const REPLY_CARD_MODE_LABELS: Record<ReplyCardMode, string> = {
  smart: '智能折叠（推荐）',
  compact: '精简首屏',
  expanded: '正文展开',
  classic: '经典气泡'
}

export function isReplyCardMode(value: unknown): value is ReplyCardMode {
  return typeof value === 'string' && (REPLY_CARD_MODES as readonly string[]).includes(value)
}

/** Missing or damaged values fall back to the recommended `smart` mode. */
export function normalizeReplyCardMode(value: unknown): ReplyCardMode {
  return isReplyCardMode(value) ? value : 'smart'
}

/** Conservative UTF-8 capacity; Feishu rejects cards over 30 KB. */
export const REPLY_CARD_MAX_BYTES = 24_000
/** At most this many Markdown tables may appear on one card. */
export const REPLY_CARD_MAX_TABLES = 4
/** One `markdown` element may not exceed this many characters. */
export const REPLY_CARD_MAX_ELEMENT_CHARS = 3_800

const SMART_FIRST_CHARS = 1_000
const SMART_FIRST_LINES = 20
const COMPACT_FIRST_CHARS = 600
const COMPACT_FIRST_LINES = 12

export interface ReplyCardOptions {
  mode?: ReplyCardMode
  /** Chat-list summary; defaults to the first meaningful line. */
  summary?: string
  /** Shown outside the fold on the last card (e.g. the owner-dm AppLink). */
  footer?: string
  maxBytes?: number
  maxTables?: number
  maxElementChars?: number
}

export interface ReplyCardPlan {
  mode: ReplyCardMode
  /** Card 2.0 JSON objects; empty in `classic` mode. */
  cards: object[]
  /** The normalised full text; used by the classic markdown/text path. */
  text: string
}

type BlockKind =
  | 'blank'
  | 'heading'
  | 'fence'
  | 'table'
  | 'list'
  | 'quote'
  | 'hr'
  | 'paragraph'

interface Block {
  kind: BlockKind
  text: string
  /** Newline-separated lines, used for the line budget. */
  lineCount: number
}

interface Segment {
  content: string
  tables: number
}

interface CardChunk {
  expanded: Segment[]
  folded: Segment[]
  /** Panel header text; set when the folded content came from a fold split. */
  panelTitle?: string
}

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length
}

function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function fenceStart(line: string): { marker: string; info: string } | null {
  const match = /^\s{0,3}(`{3,}|~{3,})\s*(.*)$/.exec(line)
  if (!match) return null
  return { marker: match[1]!, info: match[2] ?? '' }
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('-')) return false
  const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|')
  if (cells.length === 0) return false
  return cells.every((cell) => /^\s*:?-{1,}:?\s*$/.test(cell))
}

function isTableRow(line: string): boolean {
  return line.includes('|') && line.trim() !== ''
}

function isListItem(line: string): boolean {
  return /^\s*(?:[-*+]|\d{1,9}[.)])\s+/.test(line)
}

function isHeading(line: string): boolean {
  return /^\s{0,3}#{1,6}\s+\S/.test(line)
}

function isHr(line: string): boolean {
  return (
    /^\s{0,3}(?:-\s*){3,}$/.test(line) ||
    /^\s{0,3}(?:\*\s*){3,}$/.test(line) ||
    /^\s{0,3}(?:_\s*){3,}$/.test(line)
  )
}

function isQuote(line: string): boolean {
  return /^\s{0,3}>/.test(line)
}

/**
 * Splits Markdown into blocks. Tables are recognised from their header plus
 * GFM separator line and then consume all following table rows. Lists consume
 * their items and indented continuation lines, so a fold never splits one.
 * An unterminated fence is closed automatically.
 */
export function splitMarkdownBlocks(input: string): Block[] {
  const text = typeof input === 'string' ? input.replace(/\r\n?/g, '\n') : ''
  if (!text) return []
  const lines = text.split('\n')
  const blocks: Block[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]!
    if (line.trim() === '') {
      blocks.push({ kind: 'blank', text: line, lineCount: 1 })
      index += 1
      continue
    }

    const fence = fenceStart(line)
    if (fence) {
      const start = index
      const marker = fence.marker[0]!
      const length = fence.marker.length
      index += 1
      let closed = false
      while (index < lines.length) {
        const candidate = lines[index]!
        const close = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(candidate)
        if (close && close[1]![0] === marker && close[1]!.length >= length) {
          index += 1
          closed = true
          break
        }
        index += 1
      }
      const body = lines.slice(start, index).join('\n')
      blocks.push({
        kind: 'fence',
        text: closed ? body : `${body}\n${fence.marker}`,
        lineCount: index - start + (closed ? 0 : 1)
      })
      continue
    }

    if (isTableRow(line) && index + 1 < lines.length && isTableSeparator(lines[index + 1]!)) {
      const start = index
      index += 2
      while (index < lines.length && isTableRow(lines[index]!)) index += 1
      blocks.push({
        kind: 'table',
        text: lines.slice(start, index).join('\n'),
        lineCount: index - start
      })
      continue
    }

    if (isListItem(line)) {
      const start = index
      index += 1
      while (index < lines.length) {
        const candidate = lines[index]!
        if (candidate.trim() === '') {
          const next = lines[index + 1]
          if (next !== undefined && isListItem(next)) {
            index += 1
            continue
          }
          break
        }
        if (isListItem(candidate) || /^\s{2,}\S/.test(candidate)) {
          index += 1
          continue
        }
        break
      }
      blocks.push({
        kind: 'list',
        text: lines.slice(start, index).join('\n'),
        lineCount: index - start
      })
      continue
    }

    if (isHeading(line)) {
      blocks.push({ kind: 'heading', text: line, lineCount: 1 })
      index += 1
      continue
    }

    if (isHr(line)) {
      blocks.push({ kind: 'hr', text: line, lineCount: 1 })
      index += 1
      continue
    }

    if (isQuote(line)) {
      const start = index
      index += 1
      while (index < lines.length && isQuote(lines[index]!)) index += 1
      blocks.push({
        kind: 'quote',
        text: lines.slice(start, index).join('\n'),
        lineCount: index - start
      })
      continue
    }

    const start = index
    index += 1
    while (index < lines.length) {
      const candidate = lines[index]!
      if (
        candidate.trim() === '' ||
        fenceStart(candidate) ||
        isHeading(candidate) ||
        isListItem(candidate) ||
        isHr(candidate) ||
        isQuote(candidate)
      ) {
        break
      }
      if (
        isTableRow(candidate) &&
        index + 1 < lines.length &&
        isTableSeparator(lines[index + 1]!)
      ) {
        break
      }
      index += 1
    }
    blocks.push({
      kind: 'paragraph',
      text: lines.slice(start, index).join('\n'),
      lineCount: index - start
    })
  }
  return blocks
}

function trimBlocks(blocks: readonly Block[]): Block[] {
  let start = 0
  let end = blocks.length
  while (start < end && blocks[start]!.kind === 'blank') start += 1
  while (end > start && blocks[end - 1]!.kind === 'blank') end -= 1
  return blocks.slice(start, end)
}

/**
 * Splits one oversized block at a safe boundary. Tables repeat their header and
 * separator in every piece; fences are closed and reopened; every other kind
 * splits on line boundaries. Used only when a single block is larger than the
 * first-screen or element budget.
 */
function splitOversizedBlock(block: Block, budget: number): Block[] {
  if (block.text.length <= budget) return [block]
  const lines = block.text.split('\n')
  if (block.kind === 'table' && lines.length >= 2) {
    const header = lines.slice(0, 2)
    const headerText = header.join('\n')
    const chunks: Block[] = []
    let rows: string[] = []
    let size = headerText.length
    const flush = (): void => {
      if (rows.length === 0) return
      chunks.push({
        kind: 'table',
        text: [...header, ...rows].join('\n'),
        lineCount: header.length + rows.length
      })
      rows = []
      size = headerText.length
    }
    for (const row of lines.slice(2)) {
      if (rows.length > 0 && size + row.length + 1 > budget) flush()
      rows.push(row)
      size += row.length + 1
    }
    flush()
    return chunks.length > 0 ? chunks : [block]
  }
  if (block.kind === 'fence' && lines.length >= 2) {
    const open = lines[0]!
    const last = lines[lines.length - 1]!
    const closed = /^\s{0,3}(`{3,}|~{3,})\s*$/.test(last)
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(open)?.[1] ?? '```'
    const inner = closed ? lines.slice(1, -1) : lines.slice(1)
    const chunks: Block[] = []
    let current: string[] = []
    let size = open.length + 1
    const flush = (): void => {
      if (current.length === 0) return
      chunks.push({
        kind: 'fence',
        text: [open, ...current, marker].join('\n'),
        lineCount: current.length + 2
      })
      current = []
      size = open.length + 1
    }
    const innerBudget = Math.max(1, budget - open.length - marker.length - 2)
    for (const line of inner) {
      if (line.length > innerBudget) {
        // A single pathological line (for example minified JSON) must still be
        // split inside the fence, with the fence closed and reopened around
        // every piece so the Markdown stays valid.
        if (current.length > 0) flush()
        for (const piece of hardSplit(line, innerBudget)) {
          chunks.push({
            kind: 'fence',
            text: [open, piece, marker].join('\n'),
            lineCount: 3
          })
        }
        continue
      }
      if (current.length > 0 && size + line.length + 1 > budget) flush()
      current.push(line)
      size += line.length + 1
    }
    flush()
    return chunks.length > 0 ? chunks : [block]
  }
  const chunks: Block[] = []
  let current: string[] = []
  let size = 0
  const flush = (): void => {
    if (current.length === 0) return
    chunks.push({ kind: block.kind, text: current.join('\n'), lineCount: current.length })
    current = []
    size = 0
  }
  for (const line of lines) {
    if (current.length > 0 && size + line.length + 1 > budget) flush()
    if (line.length > budget) {
      // One pathological line: hard-split it so no element exceeds the budget.
      for (const piece of hardSplit(line, budget)) {
        chunks.push({ kind: block.kind, text: piece, lineCount: 1 })
      }
      continue
    }
    current.push(line)
    size += line.length + 1
  }
  flush()
  return chunks.length > 0 ? chunks : [block]
}

interface FoldSplit {
  first: Block[]
  rest: Block[]
}

/**
 * Chooses the fold boundary. Blocks are atomic, so a table, fence or list is
 * never cut here. A heading sitting exactly on the boundary moves into the
 * folded remainder so it is not stranded above content the reader must expand.
 * An oversized single block is split only as a last resort.
 */
function chooseFold(
  blocks: readonly Block[],
  maxChars: number,
  maxLines: number,
  elementChars: number
): FoldSplit {
  const trimmed = trimBlocks(blocks)
  if (trimmed.length === 0) return { first: [], rest: [] }
  let chars = 0
  let lines = 0
  let boundary = 0
  for (; boundary < trimmed.length; boundary += 1) {
    const block = trimmed[boundary]!
    const nextChars = chars + block.text.length + (boundary > 0 ? 1 : 0)
    const nextLines = lines + block.lineCount
    if (boundary > 0 && (nextChars > maxChars || nextLines > maxLines)) break
    chars = nextChars
    lines = nextLines
  }
  if (boundary === 0) boundary = 1
  // A heading at the end of the first screen would be stranded above content
  // the reader must expand, so it moves into the folded remainder. Trailing
  // blank separators must not hide it from this check, and a reply that ends
  // with a heading is shown in full rather than forking an empty fold.
  let lastContent = boundary - 1
  while (lastContent >= 0 && trimmed[lastContent]!.kind === 'blank') lastContent -= 1
  if (boundary < trimmed.length && lastContent > 0 && trimmed[lastContent]!.kind === 'heading') {
    boundary = lastContent
  }
  // A leading heading followed by a block too tall for the line budget would
  // otherwise leave the heading alone on the first screen. Pull the next
  // non-blank block in; an oversized block is split by the logic below.
  if (
    boundary > 0 &&
    boundary < trimmed.length &&
    lastContent === 0 &&
    trimmed[0]!.kind === 'heading'
  ) {
    let contentIndex = boundary
    while (contentIndex < trimmed.length && trimmed[contentIndex]!.kind === 'blank') {
      contentIndex += 1
    }
    if (contentIndex < trimmed.length) boundary = contentIndex + 1
  }

  // A single block larger than one element is split only as a last resort. The
  // first piece stays on the first screen; the remainder joins the fold *in
  // order*, so no later block is reordered ahead of it.
  const oversizedAt = trimmed.findIndex(
    (block, index) => index < boundary && block.text.length > elementChars
  )
  if (oversizedAt >= 0) {
    const pieces = splitOversizedBlock(trimmed[oversizedAt]!, elementChars)
    return {
      first: [...trimmed.slice(0, oversizedAt), pieces[0]!],
      rest: [...pieces.slice(1), ...trimmed.slice(oversizedAt + 1)]
    }
  }
  return {
    first: trimmed.slice(0, boundary),
    rest: trimmed.slice(boundary)
  }
}

function toSegments(
  blocks: readonly Block[],
  maxChars: number,
  maxTables = Number.POSITIVE_INFINITY
): Segment[] {
  const segments: Segment[] = []
  let current = ''
  let tables = 0
  const flush = (): void => {
    const content = current.trim()
    if (content) segments.push({ content, tables })
    current = ''
    tables = 0
  }
  for (const block of blocks) {
    const pieces =
      block.text.length > maxChars ? splitOversizedBlock(block, maxChars) : [block]
    for (const piece of pieces) {
      // A card may carry at most `maxTables` tables, so a segment never
      // combines more than that even when the character budget would allow it.
      if (piece.kind === 'table' && current && tables >= maxTables) flush()
      const addition = current ? `\n${piece.text}` : piece.text
      if (current && current.length + addition.length > maxChars) flush()
      current += current ? `\n${piece.text}` : piece.text
      if (piece.kind === 'table') tables += 1
    }
  }
  flush()
  return segments
}

function markdownElement(content: string): object {
  return { tag: 'markdown', content }
}

function notationElement(content: string): object {
  return { tag: 'markdown', content, text_size: 'notation' }
}

function makeCard(elements: object[], summary: string): object {
  return {
    schema: '2.0',
    config: {
      width_mode: 'fill',
      update_multi: true,
      summary: { content: summary }
    },
    body: {
      direction: 'vertical',
      padding: '12px 12px 12px 12px',
      elements
    }
  }
}

function cardByteLength(elements: object[], summary: string): number {
  return utf8Length(JSON.stringify(makeCard(elements, summary)))
}

export function hardSplit(content: string, limit: number): string[] {
  const out: string[] = []
  let rest = content
  while (rest.length > limit) {
    let cut = limit
    // Never let the cut collapse to 0: with `limit === 1` and a leading
    // surrogate, `cut -= 1` would make the loop spin forever.
    if (cut < 1) cut = 1
    const code = rest.charCodeAt(cut - 1)
    if (code >= 0xd800 && code <= 0xdbff) cut -= 1
    // A leading valid surrogate pair is kept together even when it briefly
    // exceeds `limit` (`limit === 1`), and `cut` is never allowed to reach 0.
    if (
      cut <= 1 &&
      rest.length > 1 &&
      rest.charCodeAt(0) >= 0xd800 &&
      rest.charCodeAt(0) <= 0xdbff &&
      rest.charCodeAt(1) >= 0xdc00 &&
      rest.charCodeAt(1) <= 0xdfff
    ) {
      cut = 2
    } else if (cut < 1) {
      cut = 1
    }
    out.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  if (rest) out.push(rest)
  return out
}

/**
 * Splits one segment until every resulting card fits the byte budget. The
 * splitter is byte-aware (Chinese is three bytes per character and JSON
 * escaping can grow a string), not character-count based, so the returned
 * pieces really satisfy `cardByteLength(...) <= budget`.
 */
function splitSegmentToFit(
  content: string,
  budget: number,
  summary: string,
  makeElements: (segments: Segment[]) => object[]
): Segment[] {
  const pieces: string[] = []
  let rest = content
  while (rest.length > 0) {
    const fits = (value: string): boolean =>
      cardByteLength(makeElements([{ content: value, tables: 0 }]), summary) <= budget
    if (fits(rest)) {
      pieces.push(rest)
      break
    }
    let low = 1
    let high = rest.length - 1
    let best = 0
    while (low <= high) {
      const middle = Math.floor((low + high) / 2)
      if (fits(rest.slice(0, middle))) {
        best = middle
        low = middle + 1
      } else {
        high = middle - 1
      }
    }
    // Always make progress; a budget smaller than one character cannot be met
    // but must not loop forever. Never cut a UTF-16 surrogate pair.
    let cut = best > 0 ? best : 1
    const after = rest.charCodeAt(cut - 1)
    if (cut > 1 && after >= 0xd800 && after <= 0xdbff) {
      cut -= 1
    } else if (
      cut === 1 &&
      rest.length > 1 &&
      rest.charCodeAt(0) >= 0xd800 &&
      rest.charCodeAt(0) <= 0xdbff &&
      rest.charCodeAt(1) >= 0xdc00 &&
      rest.charCodeAt(1) <= 0xdfff
    ) {
      cut = 2
    }
    pieces.push(rest.slice(0, cut))
    rest = rest.slice(cut)
  }
  return pieces.map((piece) => ({ content: piece, tables: 0 }))
}

/**
 * Packs segments into cards. Each card respects the table and byte budgets;
 * `reserveBytes` accounts for card decorations (the `(i/N)` notation and the
 * owner-dm footer) that the caller adds after packing. A segment larger than a
 * whole card is split defensively with the same byte check.
 */
function packSegments(
  segments: readonly Segment[],
  maxTables: number,
  maxBytes: number,
  summary: string,
  makeElements: (segments: Segment[]) => object[],
  reserveBytes = 0
): Segment[][] {
  const groups: Segment[][] = []
  const budget = Math.max(1, maxBytes - reserveBytes)
  let current: Segment[] = []
  let tables = 0
  const fits = (candidate: Segment[], nextTables: number): boolean =>
    nextTables <= maxTables &&
    cardByteLength(makeElements(candidate), summary) <= budget
  const flush = (): void => {
    if (current.length === 0) return
    groups.push(current)
    current = []
    tables = 0
  }
  for (const segment of segments) {
    if (current.length > 0 && !fits([...current, segment], tables + segment.tables)) {
      flush()
    }
    if (current.length === 0 && !fits([segment], segment.tables)) {
      // A single segment does not fit: split its content on byte boundaries.
      // Each piece becomes its own card; the table counter is undercounted but
      // never allows more tables than the original segment, which already
      // respected `maxTables`.
      for (const piece of splitSegmentToFit(segment.content, budget, summary, makeElements)) {
        groups.push([piece])
      }
      continue
    }
    current.push(segment)
    tables += segment.tables
  }
  flush()
  return groups
}

function panelElement(
  segments: readonly Segment[],
  title: string
): object {
  return {
    tag: 'collapsible_panel',
    expanded: false,
    border: { color: 'grey', corner_radius: '5px' },
    vertical_spacing: '8px',
    padding: '8px 12px 8px 12px',
    header: {
      title: { tag: 'plain_text', content: title },
      vertical_align: 'center',
      icon: {
        tag: 'standard_icon',
        token: 'down-small-ccm_outlined',
        size: '16px 16px'
      },
      icon_position: 'right',
      icon_expanded_angle: -180
    },
    elements: segments.map((segment) => markdownElement(segment.content))
  }
}

function summarize(text: string): string {
  for (const line of text.split('\n')) {
    const cleaned = line
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s*(?:[-*+]|\d{1,9}[.)])\s+/, '')
      .replace(/[`*_~>|]/g, '')
      .trim()
    if (cleaned) return cleaned.length > 60 ? `${cleaned.slice(0, 60)}…` : cleaned
  }
  return '回复'
}

/** Conservative bytes for the `(i/N)` notation plus JSON element overhead. */
const CARD_DECORATION_RESERVE = 160

function decorationReserve(footer: string): number {
  return (
    CARD_DECORATION_RESERVE +
    (footer ? utf8Length(JSON.stringify(notationElement(footer))) + 2 : 0)
  )
}

function markdownElements(segments: readonly Segment[]): object[] {
  return segments.map((segment) => markdownElement(segment.content))
}

function panelMarkdown(segments: readonly Segment[]): object[] {
  // A placeholder title keeps the packing conservative; the real title is
  // applied (and re-checked) when the card is assembled.
  return [panelElement(segments, '展开剩余内容')]
}

function countTables(segments: readonly Segment[]): number {
  return segments.reduce((sum, segment) => sum + segment.tables, 0)
}

function panelTitleFor(index: number, groups: number, chars: number): string {
  return groups > 1
    ? `展开剩余内容（${index + 1}/${groups}，约 ${chars} 字）`
    : `展开剩余内容（约 ${chars} 字）`
}

function decoratedElements(
  chunk: CardChunk,
  index: number,
  totalCards: number,
  footer: string
): object[] {
  const elements: object[] = []
  if (totalCards > 1) elements.push(notationElement(`(${index + 1}/${totalCards})`))
  for (const segment of chunk.expanded) elements.push(markdownElement(segment.content))
  if (chunk.folded.length > 0) {
    const chars = chunk.folded.reduce((sum, segment) => sum + segment.content.length, 0)
    elements.push(panelElement(chunk.folded, chunk.panelTitle ?? panelTitleFor(0, 1, chars)))
  }
  if (footer && index === totalCards - 1) elements.push(notationElement(footer))
  return elements
}

function cardFits(
  chunk: CardChunk,
  index: number,
  totalCards: number,
  footer: string,
  maxBytes: number,
  summary: string
): boolean {
  return cardByteLength(decoratedElements(chunk, index, totalCards, footer), summary) <= maxBytes
}

/**
 * Splits one packed card that still exceeds the byte budget. The folded panel
 * leaves the card first; then trailing segments move to a new card; a single
 * oversized segment is split on a real byte boundary.
 */
function splitOversizedCard(
  chunks: CardChunk[],
  index: number,
  footer: string,
  maxBytes: number,
  summary: string
): void {
  const chunk = chunks[index]!
  if (chunk.expanded.length > 0 && chunk.folded.length > 0) {
    const folded = chunk.folded
    chunk.folded = []
    chunk.panelTitle = undefined
    chunks.splice(index + 1, 0, { expanded: [], folded, panelTitle: undefined })
    return
  }
  if (chunk.expanded.length > 1) {
    const moved = chunk.expanded.pop()!
    chunks.splice(index + 1, 0, { expanded: [moved], folded: [] })
    return
  }
  if (chunk.folded.length > 1) {
    const moved = chunk.folded.pop()!
    chunk.panelTitle = undefined
    chunks.splice(index + 1, 0, { expanded: [], folded: [moved], panelTitle: undefined })
    return
  }
  const segment = chunk.expanded[0] ?? chunk.folded[0]
  if (!segment) return
  const budget = Math.max(1, maxBytes - decorationReserve(footer))
  const makeElements = chunk.expanded.length > 0 ? markdownElements : panelMarkdown
  const pieces = splitSegmentToFit(segment.content, budget, summary, makeElements)
  if (pieces.length <= 1) return
  const replacements: CardChunk[] = pieces.map((piece) =>
    chunk.expanded.length > 0
      ? { expanded: [piece], folded: [] }
      : { expanded: [], folded: [piece], panelTitle: undefined }
  )
  chunks.splice(index, 1, ...replacements)
}

/** Shrinks cards until every assembled card fits the byte budget exactly. */
function finalizeChunks(
  chunks: CardChunk[],
  footer: string,
  maxBytes: number,
  summary: string
): void {
  for (let guard = 0; guard < 10_000; guard += 1) {
    let offending = -1
    for (let index = 0; index < chunks.length; index += 1) {
      if (!cardFits(chunks[index]!, index, chunks.length, footer, maxBytes, summary)) {
        offending = index
        break
      }
    }
    if (offending < 0) return
    const before = chunks.length
    splitOversizedCard(chunks, offending, footer, maxBytes, summary)
    if (chunks.length === before) return
  }
}

/**
 * Plans the Card 2.0 messages for one reply. Never throws and never loops: a
 * damaged Markdown string degrades to paragraph blocks, and every splitter is
 * monotonic. `classic` returns no cards so the caller keeps its existing
 * chunkText + markdown (`post`) → text path.
 */
export function planReplyCards(input: string, options: ReplyCardOptions = {}): ReplyCardPlan {
  const mode = normalizeReplyCardMode(options.mode)
  const text = typeof input === 'string' ? input.replace(/\r\n?/g, '\n') : ''
  if (mode === 'classic' || !text.trim()) return { mode, cards: [], text }

  const maxBytes = positive(options.maxBytes, REPLY_CARD_MAX_BYTES)
  const maxTables = positive(options.maxTables, REPLY_CARD_MAX_TABLES)
  const elementChars = positive(options.maxElementChars, REPLY_CARD_MAX_ELEMENT_CHARS)
  const summary = summarize(options.summary ?? text)
  const footer = typeof options.footer === 'string' ? options.footer.trim() : ''
  const decoration = decorationReserve(footer)

  const blocks = splitMarkdownBlocks(text)
  const chunks: CardChunk[] = []

  if (mode === 'expanded') {
    const segments = toSegments(trimBlocks(blocks), elementChars, maxTables)
    for (const group of packSegments(
      segments,
      maxTables,
      maxBytes,
      summary,
      markdownElements,
      decoration
    )) {
      chunks.push({ expanded: group, folded: [] })
    }
  } else {
    const maxChars = mode === 'compact' ? COMPACT_FIRST_CHARS : SMART_FIRST_CHARS
    const maxLines = mode === 'compact' ? COMPACT_FIRST_LINES : SMART_FIRST_LINES
    const { first, rest } = chooseFold(blocks, maxChars, maxLines, elementChars)
    const firstSegments = toSegments(first, elementChars, maxTables)
    const restSegments = toSegments(rest, elementChars, maxTables)

    const expandedGroups = packSegments(
      firstSegments,
      maxTables,
      maxBytes,
      summary,
      markdownElements,
      decoration
    )
    for (const group of expandedGroups) chunks.push({ expanded: group, folded: [] })

    if (restSegments.length > 0) {
      const groups = packSegments(
        restSegments,
        maxTables,
        maxBytes,
        summary,
        panelMarkdown,
        decoration
      )
      let start = 0
      if (groups.length > 0 && chunks.length > 0) {
        const firstGroup = groups[0]!
        const target = chunks[chunks.length - 1]!
        const groupChars = firstGroup.reduce((sum, segment) => sum + segment.content.length, 0)
        const title = panelTitleFor(0, groups.length, groupChars)
        const candidate: CardChunk = {
          expanded: target.expanded,
          folded: firstGroup,
          panelTitle: title
        }
        // The first panel may share the last first-screen card only when the
        // combined table count and the fully decorated card both fit.
        if (
          countTables(target.expanded) + countTables(firstGroup) <= maxTables &&
          cardFits(
            candidate,
            chunks.length - 1,
            chunks.length + groups.length,
            footer,
            maxBytes,
            summary
          )
        ) {
          target.folded = firstGroup
          target.panelTitle = title
          start = 1
        }
      }
      for (let index = start; index < groups.length; index += 1) {
        const group = groups[index]!
        const groupChars = group.reduce((sum, segment) => sum + segment.content.length, 0)
        chunks.push({
          expanded: [],
          folded: group,
          panelTitle: panelTitleFor(index, groups.length, groupChars)
        })
      }
    }
  }

  finalizeChunks(chunks, footer, maxBytes, summary)

  const cards = chunks.map((chunk, index) =>
    makeCard(decoratedElements(chunk, index, chunks.length, footer), summary)
  )

  return { mode, cards, text }
}

/** True when the reply should be a Card 2.0 message (not the classic path). */
export function usesReplyCard(mode: ReplyCardMode, text: string): boolean {
  return mode !== 'classic' && typeof text === 'string' && text.trim() !== ''
}
