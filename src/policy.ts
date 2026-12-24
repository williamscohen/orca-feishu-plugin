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
import {
  isGroupReadOnlyAllowed,
  isGroupThreadStickyEnabled,
  type BridgeConfig
} from './config'

export const READ_ONLY_GROUP_MEMBER_MARKER = '[FEISHU_READ_ONLY_GROUP_MEMBER]'

export const READ_ONLY_GROUP_MEMBER_DECLARATION =
  `${READ_ONLY_GROUP_MEMBER_MARKER} 本条消息来自只读群成员（非 Owner）。请只做纯文字只读问答：` +
  '不要修改文件、不要执行写操作或控制命令、不要读取或引用任何外部或本地资源，' +
  '也不要向对方承诺文件、图片或其他本地资源。'

export type AccessLevel = 'full' | 'read-only'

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
  // A panel mapping switch currently owns this session key; the message is
  // refused with a temporary busy notice instead of racing the write.
  | 'switching'
  // The message was recalled (an `im.message.recalled_v1` event arrived
  // before the message itself); it is dropped without any processing.
  | 'recalled'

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

/** One resource the SDK attached to a message. */
export interface MessageResource {
  type?: string
  fileKey?: string
  /** The sender-supplied display name; untrusted and never used as a path. */
  fileName?: string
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
  /** Set by the bridge after policy admission; never trusted from raw input. */
  accessLevel?: AccessLevel
}

export interface PolicyOptions {
  now: number
  staleMs: number
}

export type Decision =
  | { allowed: true; accessLevel?: AccessLevel }
  | { allowed: false; reason: RefusalReason }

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

/** Usable file resources: a `file` descriptor with a non-empty key. */
export function fileResourcesOf(
  message: Pick<PolicyMessage, 'resources'>
): MessageResource[] {
  if (!Array.isArray(message.resources)) return []
  const out: MessageResource[] = []
  for (const resource of message.resources) {
    if (!resource || resource.type !== 'file') continue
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
  const rawType = message.rawContentType
  if (
    rawType !== 'text' &&
    rawType !== 'merge_forward' &&
    rawType !== 'image' &&
    rawType !== 'post' &&
    rawType !== 'file'
  ) {
    return { allowed: false, reason: 'unsupported_type' }
  }
  // An image message carries no text; a rich-text `post` may carry text plus
  // images and/or files; a pure `file` message has no text either. Each is
  // admitted only when the SDK attached at least one usable resource of the
  // matching kind, so a malformed event cannot turn into an empty turn.
  if (rawType === 'image' && imageResourcesOf(message).length === 0) {
    return { allowed: false, reason: 'unsupported_type' }
  }
  if (
    rawType === 'post' &&
    imageResourcesOf(message).length === 0 &&
    fileResourcesOf(message).length === 0
  ) {
    return { allowed: false, reason: 'unsupported_type' }
  }
  if (rawType === 'file' && fileResourcesOf(message).length === 0) {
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
    return { allowed: true, accessLevel: 'full' }
  }

  if (!config.groupsEnabled) return { allowed: false, reason: 'group_disabled' }
  if (!config.groupAllowlist.includes(message.chatId)) {
    return { allowed: false, reason: 'group_not_allowed' }
  }
  // A trusted group sender always stays full-access, even when the same person
  // also has a read-only entry. Read-only members are a separate, lower tier:
  // they need a direct @-mention and never work under `owner-dm`.
  const fullSender = config.groupSenderAllowlist.includes(message.senderId)
  const readOnlySender =
    !fullSender &&
    config.groupReplyMode !== 'owner-dm' &&
    isGroupReadOnlyAllowed(config.groupReadOnlyAllowlist, message.chatId, message.senderId)
  if (!fullSender && !readOnlySender) {
    return { allowed: false, reason: 'group_sender_not_allowed' }
  }
  // @all broadcasts to the group, not to the bot. Only a direct @bot authorizes
  // the bot to act; an @all that also @s the bot still passes.
  if (message.mentionAll === true && message.mentionedBot !== true) {
    return { allowed: false, reason: 'mention_all_only' }
  }
  if (fullSender) {
    if (message.mentionedBot) return { allowed: true, accessLevel: 'full' }
    // Sticky topic replies: a full-trust sender may continue a topic without a
    // new @mention once the topic is established. The bridge additionally
    // requires an existing topic binding before admitting such a message.
    if (
      isGroupThreadStickyEnabled(config) &&
      message.mentionAll !== true &&
      hasTopicThread(message)
    ) {
      return { allowed: true, accessLevel: 'full' }
    }
    return { allowed: false, reason: 'no_mention' }
  }
  // Read-only members must directly mention the bot on every turn.
  if (!message.mentionedBot) return { allowed: false, reason: 'no_mention' }
  return { allowed: true, accessLevel: 'read-only' }
}

/** True when the message belongs to a topic thread (`threadId` or `rootId`). */
export function hasTopicThread(message: Pick<PolicyMessage, 'threadId' | 'rootId'>): boolean {
  const threadId = typeof message.threadId === 'string' ? message.threadId.trim() : ''
  const rootId = typeof message.rootId === 'string' ? message.rootId.trim() : ''
  return threadId !== '' || rootId !== ''
}

function isStale(createTime: number | undefined, now: number, staleMs: number): boolean {
  if (typeof createTime !== 'number' || !Number.isFinite(createTime) || createTime <= 0) {
    return false
  }
  // Feishu sends milliseconds; tolerate a seconds-based value just in case.
  const at = createTime < 1e12 ? createTime * 1000 : createTime
  return now - at > staleMs
}
