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
//   /new            forget the current (Feishu chat, bot) session mapping
//   /new <text>     forget it, then send <text> in the new Orca chat
//   /status         report the primary bot and connection state
//   /status <Bot>   report that routable bot instead
//
// Parsing is pure and never touches config or state.

export type RouteCommand =
  | { kind: 'new'; text: string }
  | { kind: 'status'; bot: string | null }
  | { kind: 'route'; bot: string; text: string }
  | { kind: 'message'; text: string }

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

/** Finds the configured name whose case-insensitive spelling matches `token`. */
function matchBot(token: string, names: readonly string[]): string | null {
  for (const name of names) {
    if (name.trim() && sameName(token, name.trim())) return name.trim()
  }
  return null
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

  const { token, rest } = splitToken(text)
  if (!token.startsWith('/') || token.length < 2) return { kind: 'message', text }

  const name = token.slice(1)
  if (sameName(name, 'new')) return { kind: 'new', text: rest }
  if (sameName(name, 'status')) {
    const requested = rest ? matchBot(rest.split(/\s+/)[0] ?? '', routableBots) : null
    return { kind: 'status', bot: requested }
  }

  // A routable bot wins over the primary so an owner can also prefix the
  // primary explicitly; only configured names are ever matched.
  const routable = matchBot(name, routableBots)
  if (routable) return { kind: 'route', bot: routable, text: rest }
  if (primary && sameName(name, primary)) return { kind: 'route', bot: primary, text: rest }

  return { kind: 'message', text }
}

/**
 * The per-(Feishu chat, bot) mapping key. The primary bot keeps the plain
 * chat id so existing installations keep their mapped Orca chats; other bots
 * get their own namespace.
 */
export function mappingKey(chatId: string, bot: string, primaryBot: string): string {
  const primary = primaryBot.trim()
  if (!primary || bot.trim().toLowerCase() === primary.toLowerCase()) return chatId
  return `${chatId}\u0000${bot.trim()}`
}

/** `true` when the text is exactly one of the built-ins (no bot prefix). */
export function isBuiltInCommand(content: string): boolean {
  const { token, rest } = splitToken(content)
  const name = token.startsWith('/') ? token.slice(1) : ''
  if (rest) return false
  return sameName(name, 'new') || sameName(name, 'status')
}
