// Who may drive the Orca Bot. Default deny:
// - a DM needs its sender open_id in the DM allowlist;
// - a group needs groups enabled, its chat_id in the group allowlist, its
//   sender open_id in the group sender allowlist, and a direct @-mention of
//   the bot. The sender allowlist is strict: an empty list accepts nobody.
// `@all` is a broadcast, not a mention of the bot: an @all-only message is
// refused (`mention_all_only`), while an @all that also mentions the bot is
// treated like any other direct mention.
// Bot/self messages and unsupported message types are dropped before this
// point. `text` and `merge_forward` are the supported types; a forwarded chat
// record may carry no text of its own, so it is admitted with empty content
// (the bridge then treats it as read-only reference material).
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
const ALLOWLIST_REASONS = new Set<RefusalReason>([
  'group_disabled',
  'group_not_allowed',
  'group_sender_not_allowed',
  'dm_not_allowed'
])

/** One resource the SDK attached to a message (images are the only ones read). */
export interface MessageResource {
  type?: string
  fileKey?: string
}

export interface PolicyMessage {
  chatType: 'p2p' | 'group'
  chatId: string
  senderId: string
  mentionedBot: boolean
  mentionAll?: boolean
  /** Raw `sender.sender_type`; only `user` is an expected message source. */
  senderType?: string
  senderIsBot?: boolean
  /**
   * Raw `message.message_type`. `text` and `merge_forward` are always
   * supported; `image` / `post` are admitted only when they carry a usable
   * image resource (an `image` message has no text of its own).
   */
  rawContentType?: string
  content?: string
  /** SDK `NormalizedMessage.resources`, narrowed to what the bridge reads. */
  resources?: readonly MessageResource[]
  /** `parent_id` of a quoted reply; expanded as untrusted reference context. */
  parentId?: string
  /** Feishu topic-thread id, when the message belongs to one. */
  threadId?: string
  /** Root message id of a topic thread (used when `threadId` is absent). */
  rootId?: string
  createTime?: number
}

export interface PolicyOptions {
  now: number
  staleMs: number
}

export type Decision = { allowed: true } | { allowed: false; reason: RefusalReason }

/** Usable image resources: the SDK descriptor has an image type and a key. */
export function imageResourcesOf(
  message: Pick<PolicyMessage, 'resources'>
): MessageResource[] {
  if (!Array.isArray(message.resources)) return []
  const out: MessageResource[] = []
  for (const resource of message.resources) {
    if (!resource || resource.type !== 'image') continue
    if (typeof resource.fileKey !== 'string' || resource.fileKey.trim() === '') continue
    out.push(resource)
  }
  return out
}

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
  // Fail closed on a missing message_type, and keep refusing every type not
  // listed here with its own reason.
  if (typeof message.rawContentType !== 'string' || message.rawContentType.trim() === '') {
    return { allowed: false, reason: 'unknown_message_type' }
  }
  const imageBearing =
    message.rawContentType === 'image' || message.rawContentType === 'post'
  if (
    message.rawContentType !== 'text' &&
    message.rawContentType !== 'merge_forward' &&
    !imageBearing
  ) {
    return { allowed: false, reason: 'unsupported_type' }
  }
  // An image message carries no text; a rich-text `post` may carry text plus
  // images. Both are admitted only when the SDK attached at least one usable
  // image resource, so a malformed event cannot turn into an empty turn.
  if (imageBearing && imageResourcesOf(message).length === 0) {
    return { allowed: false, reason: 'unsupported_type' }
  }
  // A forwarded chat record legitimately has no text of its own; the bridge
  // expands it as reference data and asks the bot for a read-only summary.
  // A pure image message is likewise admitted with empty content.
  if (
    message.rawContentType === 'text' &&
    (!message.content || !message.content.trim())
  ) {
    return { allowed: false, reason: 'empty_text' }
  }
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
  // Strict sender gate: an empty list accepts nobody. A group allowlist alone
  // no longer grants every member; the owner must list each trusted sender.
  if (!config.groupSenderAllowlist.includes(message.senderId)) {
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
