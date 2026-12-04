// Who may drive the Orca Bot. Default deny:
// - a DM needs its sender open_id in the DM allowlist;
// - a group needs groups enabled, its chat_id in the group allowlist, and a
//   direct @-mention of the bot; if a group sender allowlist is configured,
//   the sender open_id must also be in it.
// `@all` is a broadcast, not a mention of the bot: an @all-only message is
// refused (`mention_all_only`), while an @all that also mentions the bot is
// treated like any other direct mention.
// Bot/self messages and non-text messages are dropped before this point.
// A missing or unexpected `sender_type`/`message_type` fails closed instead of
// being treated as a normal text message from a user.
import type { BridgeConfig } from './config'

export type RefusalReason =
  | 'bot_sender'
  | 'unknown_sender_type'
  | 'unsupported_type'
  | 'unknown_message_type'
  | 'empty_text'
  | 'stale'
  | 'duplicate'
  | 'group_disabled'
  | 'group_not_allowed'
  | 'group_sender_not_allowed'
  | 'dm_not_allowed'
  | 'mention_all_only'
  | 'no_mention'
  // Not policy: the bridge admits a message only when its chat queue and the
  // sender's token bucket have room. Both are reported like other drops.
  | 'queue_full'
  | 'rate_limited'

/**
 * Only these refusals are worth showing in the panel's allowlist helper.
 * `unknown_sender_type`/`unknown_message_type` describe a malformed event, not
 * an allowlist decision, so they are deliberately not recorded there.
 */
const ALLOWLIST_REASONS = new Set<RefusalReason>(['group_disabled', 'group_not_allowed', 'dm_not_allowed'])

export interface PolicyMessage {
  chatType: 'p2p' | 'group'
  chatId: string
  senderId: string
  mentionedBot: boolean
  mentionAll?: boolean
  /** Raw `sender.sender_type`; only `user` is an expected message source. */
  senderType?: string
  senderIsBot?: boolean
  /** Raw `message.message_type`; only `text` is supported. */
  rawContentType?: string
  content?: string
  createTime?: number
}

export interface PolicyOptions {
  now: number
  staleMs: number
}

export type Decision = { allowed: true } | { allowed: false; reason: RefusalReason }

export function isAllowlistRefusal(reason: RefusalReason): boolean {
  return ALLOWLIST_REASONS.has(reason)
}

export function evaluatePolicy(
  message: PolicyMessage,
  config: BridgeConfig,
  options: PolicyOptions
): Decision {
  if (message.senderIsBot === true || message.senderType === 'bot') {
    return { allowed: false, reason: 'bot_sender' }
  }
  // Fail closed on a missing or unexpected sender_type. The SDK passes it
  // through from `sender.sender_type`; anything but a user message is refused.
  if (message.senderType !== 'user') {
    return { allowed: false, reason: 'unknown_sender_type' }
  }
  // Fail closed on a missing message_type, and keep refusing every non-text
  // type (`image`, `post`, …) with its own reason.
  if (typeof message.rawContentType !== 'string' || message.rawContentType.trim() === '') {
    return { allowed: false, reason: 'unknown_message_type' }
  }
  if (message.rawContentType !== 'text') {
    return { allowed: false, reason: 'unsupported_type' }
  }
  if (!message.content || !message.content.trim()) return { allowed: false, reason: 'empty_text' }
  if (isStale(message.createTime, options.now, options.staleMs)) {
    return { allowed: false, reason: 'stale' }
  }

  if (message.chatType === 'p2p') {
    if (!config.dmAllowlist.includes(message.senderId)) {
      return { allowed: false, reason: 'dm_not_allowed' }
    }
    return { allowed: true }
  }

  if (!config.groupsEnabled) return { allowed: false, reason: 'group_disabled' }
  if (!config.groupAllowlist.includes(message.chatId)) {
    return { allowed: false, reason: 'group_not_allowed' }
  }
  // An empty sender allowlist keeps the original whole-group behaviour; only
  // when the owner opts in does the sender open_id become a second gate.
  if (
    config.groupSenderAllowlist.length > 0 &&
    !config.groupSenderAllowlist.includes(message.senderId)
  ) {
    return { allowed: false, reason: 'group_sender_not_allowed' }
  }
  // @all broadcasts to the group, not to the bot. Only a direct @bot authorizes
  // the bot to act; an @all that also @s the bot still passes.
  if (message.mentionAll === true && message.mentionedBot !== true) {
    return { allowed: false, reason: 'mention_all_only' }
  }
  if (!message.mentionedBot) return { allowed: false, reason: 'no_mention' }
  return { allowed: true }
}

function isStale(createTime: number | undefined, now: number, staleMs: number): boolean {
  if (typeof createTime !== 'number' || !Number.isFinite(createTime) || createTime <= 0) {
    return false
  }
  // Feishu sends milliseconds; tolerate a seconds-based value just in case.
  const at = createTime < 1e12 ? createTime * 1000 : createTime
  return now - at > staleMs
}
