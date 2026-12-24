// In-message routing for one Feishu app with several local Orca bots.
//
// The primary `botName` is the default target. A request may instead start
// with `/<BotName>` (case-insensitive, exact on the whole first token), but
// only for a bot the owner ticked in the panel's routing allowlist. A name
// outside that list is never looked up or driven: an unrecognized `/token`
// is ordinary text for the primary bot, so slash commands aimed at the bot
// (`/help`, …) keep working.
//
// Built-ins take precedence over bot names:
//   /new                 forget the primary bot's mapping for this chat
//   /new <Bot>           forget that routable bot's mapping
//   /new <text>          forget the primary mapping, then send <text>
//   /<Bot> /new          forget that routed bot's mapping
//   /status              report the primary bot and connection state
//   /status <Bot>        report that routable bot instead
//   /help                zero-token command cheatsheet and configured bots
//   /bots                only this app's configured bots and their state
//   /items [Bot]         this app's open items (private chats only)
//   /answer <n> <text>   answer a pending item (private chats only)
//   /stop                cancel this session's running/queued Feishu tasks
//   /usage               zero-token memory-only usage summary
//
// `/help me` is deliberately ordinary text: built-ins match only the bare
// command, so a bot prompt that starts with a built-in name still works.
//
// Parsing is pure and never touches config or state.

export type RouteCommand =
  | { kind: 'new'; bot: string | null; text: string }
  | { kind: 'status'; bot: string | null }
  | { kind: 'help' }
  | { kind: 'bots' }
  /** `requested` is the raw token the owner typed, so the bridge can refuse a
   * Bot this app does not configure instead of listing every configured bot. */
  | { kind: 'items'; bot: string | null; requested: string | null }
  | { kind: 'answer'; text: string }
  /** `/pair [code]`: always intercepted, never forwarded to a bot. */
  | { kind: 'pair'; code: string }
  | { kind: 'stop' }
  | { kind: 'usage' }
  | { kind: 'route'; bot: string; text: string }
  | { kind: 'message'; text: string }
  /** A read-only member tried a control/admin command other than `/help`. */
  | { kind: 'forbidden' }

/** The first whitespace-delimited token, and the remainder with one space removed. */
function splitToken(content: string): { token: string; rest: string } {
  const trimmed = content.trimStart()
  const match = /^(\S+)(?:\s+([\s\S]*))?/.exec(trimmed)
  if (!match) return { token: '', rest: '' }
  return { token: match[1], rest: (match[2] ?? '').trim() }
}

function sameName(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase()
}

/**
 * Recognizes `/pair ...` at the head of a command or after any number of
 * nested bot-prefix / `/new` / optional bot-target layers. Only exact slash
 * tokens advance the walk, so `/pairing`, ordinary prose and `/help me` never
 * match; every step consumes at least one token, and the walk is linear with
 * no recursion. Returns the final pair command so `resolveRoute` and
 * `isPairControlText` share the exact same boundary.
 */
function nestedPairCommand(text: string): { kind: 'pair'; code: string } | null {
  let current = text.trim()
  while (current !== '') {
    const { token, rest } = splitToken(current)
    if (!token.startsWith('/') || token.length < 2) return null
    const name = token.slice(1)
    if (sameName(name, 'pair')) return { kind: 'pair', code: rest }
    if (!rest) return null
    if (sameName(name, 'new')) {
      if (rest.startsWith('/')) {
        current = rest
        continue
      }
      // `/new <bot> <nested...>`: skip the optional target token; without a
      // trailing command there is no pair boundary left to reach.
      const nested = splitToken(rest)
      if (!nested.rest) return null
      current = nested.rest
      continue
    }
    // A bot-prefix layer only nests when another slash command follows.
    if (rest.startsWith('/')) {
      current = rest
      continue
    }
    return null
  }
  return null
}

/** Matches the JS object-prototype key namespace used as mapping keys. */
const OBJECT_RESERVED_NAMES = new Set([
  '__proto__',
  'prototype',
  'constructor',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__'
])

/**
 * True for a key that collides with `Object.prototype` (or is empty). Mapping
 * keys and parsed chat ids are used to index plain objects, so accepting one of
 * these would produce fake existence or prototype pollution instead of a
 * mapping lookup.
 */
export function isReservedObjectKey(key: unknown): boolean {
  if (typeof key !== 'string' || key === '') return true
  if (OBJECT_RESERVED_NAMES.has(key)) return true
  return Object.prototype.hasOwnProperty.call(Object.prototype, key)
}

/**
 * `thread:` starts the topic segment of a mapping key, and a NUL splits key
 * segments. A routed Bot named `thread:foo` would produce a key that parses as
 * a topic instead of a bot, so such names are refused as routing targets.
 */
export function isReservedBotName(name: unknown): boolean {
  if (typeof name !== 'string') return true
  const trimmed = name.trim()
  if (!trimmed) return false
  if (trimmed.includes('\u0000')) return true
  if (isReservedObjectKey(trimmed)) return true
  if (/^thread:/i.test(trimmed)) return true
  // `ro` is the read-only mapping-key suffix; never let a bot name collide.
  return trimmed.toLowerCase() === 'ro'
}

/** Finds the configured name whose case-insensitive spelling matches `token`. */
function matchBot(token: string, names: readonly string[]): string | null {
  for (const name of names) {
    if (name.trim() && !isReservedBotName(name) && sameName(token, name.trim())) {
      return name.trim()
    }
  }
  return null
}

/**
 * The bot a token names: a routed bot first, then the primary. Only configured
 * names are ever returned, and the configured spelling is preserved.
 */
function knownBot(
  token: string,
  primary: string,
  routableBots: readonly string[]
): string | null {
  return matchBot(token, routableBots) ?? (primary && sameName(token, primary) ? primary : null)
}

/**
 * Resolves one message's target. `primaryBot` may be empty (the bridge then
 * only answers built-ins and reports that no bot is configured).
 */
export function resolveRoute(
  content: string,
  primaryBot: string,
  routableBots: readonly string[]
): RouteCommand {
  const primary = primaryBot.trim()
  const text = content.trim()
  if (!text.startsWith('/')) return { kind: 'message', text }

  // Nested `/pair` (through `/new`, bot prefixes or any depth of both) is
  // consumed before any reset/route so a pairing code never reaches a bot.
  const nestedPair = nestedPairCommand(text)
  if (nestedPair) return nestedPair

  const { token, rest } = splitToken(text)
  if (!token.startsWith('/') || token.length < 2) return { kind: 'message', text }

  const name = token.slice(1)
  if (sameName(name, 'new')) {
    // `/new <RoutableBot> [text]` resets that bot; anything else is the
    // primary's mapping plus an optional request that follows the reset.
    const nested = rest ? splitToken(rest) : { token: '', rest: '' }
    const routed = nested.token ? knownBot(nested.token, primary, routableBots) : null
    if (routed) {
      return { kind: 'new', bot: routed, text: nested.rest }
    }
    return { kind: 'new', bot: null, text: rest }
  }
  if (sameName(name, 'status')) {
    const requested = rest ? matchBot(rest.split(/\s+/)[0] ?? '', routableBots) : null
    return { kind: 'status', bot: requested }
  }
  // Zero-token built-ins match only the bare command: `/help me` stays a
  // request for the primary bot (a documented backward-compatibility rule).
  if (sameName(name, 'help') && !rest) return { kind: 'help' }
  if (sameName(name, 'bots') && !rest) return { kind: 'bots' }
  if (sameName(name, 'items')) {
    const requested = rest ? splitToken(rest).token : ''
    return { kind: 'items', bot: requested ? knownBot(requested, primary, routableBots) : null, requested: requested || null }
  }
  if (sameName(name, 'answer')) return { kind: 'answer', text: rest }
  if (sameName(name, 'stop') && !rest) return { kind: 'stop' }
  if (sameName(name, 'usage') && !rest) return { kind: 'usage' }
  // `/pair` at the head was already consumed above by `nestedPairCommand`.

  // A routable bot wins over the primary so an owner can also prefix the
  // primary explicitly; only configured names are ever matched.
  const bot = knownBot(name, primary, routableBots)
  if (!bot) return { kind: 'message', text }
  // `/<Bot> /new [text]` resets that bot instead of sending the literal
  // command to it. A non-built-in slash text still reaches the bot.
  if (rest.startsWith('/')) {
    const nested = splitToken(rest)
    const nestedName = nested.token.slice(1)
    if (nested.token.startsWith('/') && sameName(nestedName, 'new')) {
      return { kind: 'new', bot, text: nested.rest }
    }
  }
  return { kind: 'route', bot, text: rest }
}

/**
 * The conversation dimension for `groupThreadMode`.
 *
 * Priority is `rootId || messageId || threadId`. A first top-level message has
 * neither `rootId` nor `threadId`, so its own `messageId` becomes the key; the
 * bot's threaded reply then makes the next turn carry that id as `rootId`, and
 * both turns land on the same key. Native topic roots and their replies also
 * converge on the root message id. Empty means "not threaded", keeping the
 * legacy per-chat key byte-identical.
 */
export function threadSessionKey(
  rootId?: string,
  messageId?: string,
  threadId?: string
): string {
  const root = typeof rootId === 'string' ? rootId.trim() : ''
  if (root) return root
  const message = typeof messageId === 'string' ? messageId.trim() : ''
  if (message) return message
  return typeof threadId === 'string' ? threadId.trim() : ''
}

/**
 * The per-(Feishu chat, bot) mapping key. The primary bot keeps the plain
 * chat id so existing installations keep their mapped Orca chats; every other
 * bot gets its own namespace. With no primary configured, the bot is always
 * part of the key so two routed bots never share one chat id.
 *
 * `threadKey` is only supplied when the owner enabled `groupThreadMode` for a
 * group, so default installations keep exactly the old keys. Different topics
 * in one group then map to different Orca chats and are fully isolated.
 */
export function mappingKey(
  chatId: string,
  bot: string,
  primaryBot: string,
  threadKey?: string,
  readOnly = false
): string {
  const primary = primaryBot.trim()
  const thread = typeof threadKey === 'string' ? threadKey.trim() : ''
  const base =
    primary && bot.trim().toLowerCase() === primary.toLowerCase()
      ? chatId
      : `${chatId}\u0000${bot.trim()}`
  const threaded = thread ? `${base}\u0000thread:${thread}` : base
  // Read-only members always get an isolated namespace, even in the same chat
  // or topic as an owner/trusted sender.
  return readOnly ? `${threaded}\u0000ro` : threaded
}

export interface ParsedMappingKey {
  /** The Feishu chat id (`oc_…`). */
  chatId: string
  /** The routed bot's name; empty for the primary bot's legacy key shape. */
  botName: string
  /** The topic/thread dimension; empty unless `groupThreadMode` was on. */
  threadKey: string
  /** True when the key belongs to the isolated read-only member namespace. */
  readOnly?: boolean
}

/**
 * Decodes the key produced by `mappingKey`. The panel uses this to show scope
 * and the worker uses it to find the bot a mapping belongs to. A malformed
 * key returns null so an untrusted panel value can never address another
 * conversation.
 */
export function parseMappingKey(key: string): ParsedMappingKey | null {
  if (typeof key !== 'string' || key === '') return null
  const allParts = key.split('\u0000')
  let readOnly = false
  let parts = allParts
  if (parts[parts.length - 1] === 'ro') {
    readOnly = true
    parts = parts.slice(0, -1)
  }
  if (parts.length > 3) return null
  if (parts.some((part) => part === '')) return null
  if (parts.slice(1).some((part) => part === 'ro')) return null
  const chatId = parts[0] ?? ''
  if (!chatId.trim()) return null
  // A reserved object key would be read as an own/prototype property instead
  // of a mapping; reject it before any lookup or write could see it.
  if (isReservedObjectKey(chatId) || isReservedObjectKey(key)) return null
  let botName = ''
  let threadKey = ''
  const second = parts[1]
  if (second !== undefined) {
    if (second.startsWith('thread:')) threadKey = second.slice('thread:'.length)
    else botName = second
  }
  const third = parts[2]
  if (third !== undefined) {
    if (!third.startsWith('thread:')) return null
    threadKey = third.slice('thread:'.length)
  }
  const trimmedBot = botName.trim()
  const trimmedThread = threadKey.trim()
  if (trimmedBot && (isReservedObjectKey(trimmedBot) || isReservedBotName(trimmedBot))) return null
  if (trimmedThread && isReservedObjectKey(trimmedThread)) return null
  return {
    chatId,
    botName: trimmedBot,
    threadKey: trimmedThread,
    ...(readOnly ? { readOnly: true } : {})
  }
}

/**
 * Strips leading whitespace-delimited `@mention` tokens in linear time
 * (no nested quantifiers or regex backtracking).
 */
export function stripLeadingMentions(input: string): string {
  let rest = input.trimStart()
  while (rest.startsWith('@')) {
    const { rest: after } = splitToken(rest)
    if (!after) return ''
    rest = after
  }
  return rest
}

/**
 * True when `text` carries a `/pair` command in any shape `resolveRoute`
 * intercepts: `/pair ...`, `/new /pair ...`, `/new <Bot> /pair ...`,
 * `/<Bot> /pair ...`, or `/<Bot> /new /pair ...` (with optional leading
 * `@mention` tokens and arbitrary Unicode bot names). Used by group history
 * filtering so pairing codes never enter `GROUP_CONTEXT`.
 */
export function isPairControlText(text: string): boolean {
  if (typeof text !== 'string') return false
  const body = stripLeadingMentions(text)
  if (!body.startsWith('/')) return false
  return nestedPairCommand(body) !== null
}

/** `true` when the text is exactly one of the built-ins (no bot prefix). */
export function isBuiltInCommand(content: string): boolean {
  const { token, rest } = splitToken(content)
  const name = token.startsWith('/') ? token.slice(1) : ''
  if (rest) return false
  return (
    sameName(name, 'new') ||
    sameName(name, 'status') ||
    sameName(name, 'help') ||
    sameName(name, 'bots') ||
    sameName(name, 'items') ||
    sameName(name, 'answer') ||
    sameName(name, 'pair') ||
    sameName(name, 'stop') ||
    sameName(name, 'usage')
  )
}


/** Control/admin slash names a read-only member may never drive. */
const READ_ONLY_BLOCKED_COMMANDS = new Set([
  'pair',
  'new',
  'status',
  'bots',
  'items',
  'answer',
  'stop',
  'usage'
])

/**
 * Route resolution for a read-only group member. Only `/help` and ordinary
 * text reach the default primary bot. A `/<Bot>` prefix never switches bots:
 * it falls back to the primary bot with the prefix stripped. Every other slash
 * command is `forbidden`, including future commands resolved elsewhere.
 */
export function resolveReadOnlyRoute(
  content: string,
  primaryBot: string,
  routableBots: readonly string[]
): RouteCommand {
  const primary = primaryBot.trim()
  const raw = typeof content === 'string' ? content.trim() : ''
  const body = stripLeadingMentions(raw)
  if (!body.startsWith('/')) return { kind: 'message', text: raw }
  const { token, rest } = splitToken(body)
  if (!token.startsWith('/') || token.length < 2) return { kind: 'message', text: raw }
  const name = token.slice(1)
  // Built-ins win over configured bot names, exactly like `resolveRoute`.
  if (READ_ONLY_BLOCKED_COMMANDS.has(name.toLowerCase())) return { kind: 'forbidden' }
  if (sameName(name, 'help')) {
    return rest ? { kind: 'message', text: body } : { kind: 'help' }
  }
  const namedBot = knownBot(name, primary, routableBots)
  if (namedBot) {
    const nested = stripLeadingMentions(rest)
    if (!nested) return { kind: 'message', text: '' }
    if (nested.startsWith('/')) {
      // A nested command after a bot prefix is still checked by the same
      // read-only gate (e.g. `/Bot /new` cannot reset a mapping).
      return resolveReadOnlyRoute(nested, primary, routableBots)
    }
    return { kind: 'message', text: rest }
  }
  // Any other slash token is treated as a control-like command and refused.
  return { kind: 'forbidden' }
}
