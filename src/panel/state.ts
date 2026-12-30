// Pure panel state helpers. This module deliberately has no DOM or `window`
// access so Node tests can cover the view decision, drafts and QR reducer.
import type {
  ConfigInput,
  ConfigView,
  AppProfileView,
  ConnectionState,
  LastRefused,
  ProfileStatusView,
  QrDomain,
  QrUpdateEvent,
  SessionBindingView,
  StatusView
} from '../protocol'
import type { ReplyCardMode } from '../reply-card'
import { normalizeDirectSendText } from '../text'
import {
  isBlankAppProfile,
  normalizeAsyncReplyTitleCustom,
  normalizeAsyncReplyTitleMode,
  normalizeAsyncWaitNotice,
  normalizeGroupReadOnlyAllowlist,
  normalizeGroupRecentContextOverrides,
  normalizeNeedsYouHoldMaxMinutes,
  normalizeNeedsYouIdleMinutes,
  normalizeNeedsYouUrgentAfterMinutes,
  normalizeNeedsYouUrgentMode,
  type AsyncReplyTitleMode,
  type GroupContextMode,
  type NeedsYouUrgentMode
} from '../config'

export type PanelView = 'setup' | 'settings'

/**
 * Installed plugin version displayed by the panel before an on-demand update
 * check completes. Tested against `orca-plugin.json` in `test/update-checker.test.ts`.
 */
export const INSTALLED_PLUGIN_VERSION = '1.0.0'

/** Setup is the first-run view until an app id and a stored secret both exist. */
export function decideView(config: Pick<AppProfileView, 'appId' | 'hasSecret'>): PanelView {
  return config.appId.trim() !== '' && config.hasSecret ? 'settings' : 'setup'
}

/**
 * A setup-view delete first lets the worker re-check blankness. When it refuses
 * because the app became partially configured (for example an App ID without a
 * secret), the panel must ask the owner once more before an unconditional
 * delete; the settings page is not reachable for that shape.
 */
export function setupDeleteNeedsOwnerConfirm(
  view: PanelView,
  error: string | undefined
): boolean {
  return view === 'setup' && error === '该应用已配置，未删除。'
}

export function blankCleanupNotice(input: {
  removed: number
  skipped: number
  failed: number
  warned: number
}): { text: string; tone: 'success' | 'info' | 'danger' } {
  const skipped = input.skipped > 0 ? `，${input.skipped} 个应用已配置，已跳过` : ''
  const failed = input.failed > 0 ? `，${input.failed} 个删除失败` : ''
  const warned = input.warned > 0 ? `，${input.warned} 个清理不完整` : ''
  if (input.removed > 0) {
    return {
      text: `已清理 ${input.removed} 个未配置应用${skipped}${failed}${warned}。`,
      tone: input.warned > 0 || input.failed > 0 ? 'danger' : 'success'
    }
  }
  if (input.skipped > 0 || input.failed > 0) {
    return { text: `没有删除任何应用${skipped}${failed}${warned}。`, tone: 'info' }
  }
  if (input.warned > 0) {
    return { text: `没有删除任何应用${warned}。`, tone: 'danger' }
  }
  return { text: '没有可清理的未配置应用。', tone: 'info' }
}

export const CONNECTION_LABEL: Record<ConnectionState, string> = {
  connected: '已连接',
  connecting: '连接中',
  disconnected: '未连接',
  error: '连接错误'
}

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

export const CONNECTION_TONE: Record<ConnectionState, Tone> = {
  connected: 'success',
  connecting: 'accent',
  disconnected: 'neutral',
  error: 'danger'
}

export const DOMAIN_LABEL: Record<QrDomain, string> = {
  feishu: '飞书（中国）',
  lark: 'Lark（国际版）'
}

export interface DraftConfig {
  /** Display name of the app; empty falls back to the bot name on the worker. */
  name: string
  /** Whether the worker opens a long connection for this app. */
  enabled: boolean
  appId: string
  domain: QrDomain
  botName: string
  /** One id per line; parsed on save. */
  dmAllowlist: string
  groupsEnabled: boolean
  groupAllowlist: string
  groupSenderAllowlist: string
  groupReplyMode: 'in-place' | 'owner-dm'
  /** Isolate each group topic thread into its own Orca conversation. */
  groupThreadMode: boolean
  /** Names ticked in the routing allowlist. */
  routableBots: string[]
  onItReaction: boolean
  showProgress: boolean
  replyTimeoutMinutes: number
  asyncPushEnabled: boolean
  /** Custom timeout wait notice for DM/owner-dm pushes; text draft. */
  asyncWaitNoticeDm: string
  /** Custom timeout wait notice for in-place group pushes; text draft. */
  asyncWaitNoticeGroup: string
  /** Async reply header mode; discrete. */
  asyncReplyTitleMode: AsyncReplyTitleMode
  /** Custom async reply header text; text draft. */
  asyncReplyTitleCustom: string
  itemCardsEnabled: boolean
  /** Inbound image download and outbound local-image upload. */
  imageTransferEnabled: boolean
  /** Inbound text/file download and outbound local-file upload. */
  fileTransferEnabled: boolean
  /** Try reading linked Feishu cloud documents into the handoff. */
  docReadingEnabled: boolean
  /** Card 2.0 reply reading mode; saved as soon as it changes. */
  replyCardMode: ReplyCardMode
  /** Stream incremental replies via CardKit 2.0; discrete. */
  streamingReplyEnabled: boolean
  /** Append `Bot 名 · 用时 Xs` footer to final Card 2.0 replies; discrete. */
  replyCardMetaFooter: boolean
  /** Global cap for optional recent group context; 0 keeps it off. */
  groupRecentContextMessages: number
  /** Per-group overrides, one canonical `oc_xxx=n` line each. */
  groupRecentContextOverrides: string
  /** Incremental cursor mode or the fixed window from v0.8. */
  groupContextMode: GroupContextMode
  /** Read-only group member allowlist, one canonical `oc_xxx=ou_xxx` line each. */
  groupReadOnlyAllowlist: string
  /** Hold decision cards while the desktop is actively used. */
  needsYouHoldWhenActive: boolean
  /** Desktop idle threshold before a held card may be sent (minutes). */
  needsYouIdleMinutes: number
  /** Maximum hold time while the desktop stays active (minutes). */
  needsYouHoldMaxMinutes: number
  /** Optional in-app urgent reminder mode for sent decision cards. */
  needsYouUrgentMode: NeedsYouUrgentMode
  /** Elapsed minutes before an `on-timeout` reminder fires. */
  needsYouUrgentAfterMinutes: number
  /** Full-trust senders may continue an already bound topic without @-mention. */
  groupThreadSticky: boolean
}

/** Multi-line allowlist fields: edited as text, saved explicitly. */
export type ListTextDraftKey =
  | 'dmAllowlist'
  | 'groupAllowlist'
  | 'groupSenderAllowlist'
  | 'groupRecentContextOverrides'
  | 'groupReadOnlyAllowlist'
/** Single/multi-line custom copy text fields: edited as text, saved explicitly. */
export type StringTextDraftKey = 'asyncWaitNoticeDm' | 'asyncWaitNoticeGroup' | 'asyncReplyTitleCustom'
export type TextDraftKey = ListTextDraftKey | StringTextDraftKey

/**
 * Fields whose controls save on change. They never carry the raw allowlist
 * textarea contents, so an auto-save cannot commit a half-typed id.
 */
export type DiscreteDraftKey =
  | 'name'
  | 'enabled'
  | 'botName'
  | 'groupsEnabled'
  | 'groupReplyMode'
  | 'groupThreadMode'
  | 'routableBots'
  | 'onItReaction'
  | 'showProgress'
  | 'replyTimeoutMinutes'
  | 'asyncPushEnabled'
  | 'asyncReplyTitleMode'
  | 'itemCardsEnabled'
  | 'imageTransferEnabled'
  | 'fileTransferEnabled'
  | 'docReadingEnabled'
  | 'replyCardMode'
  | 'streamingReplyEnabled'
  | 'replyCardMetaFooter'
  | 'groupRecentContextMessages'
  | 'groupContextMode'
  | 'needsYouHoldWhenActive'
  | 'needsYouIdleMinutes'
  | 'needsYouHoldMaxMinutes'
  | 'needsYouUrgentMode'
  | 'needsYouUrgentAfterMinutes'
  | 'groupThreadSticky'

export const TEXT_DRAFT_KEYS: readonly TextDraftKey[] = [
  'dmAllowlist',
  'groupAllowlist',
  'groupSenderAllowlist',
  'groupRecentContextOverrides',
  'groupReadOnlyAllowlist',
  'asyncWaitNoticeDm',
  'asyncWaitNoticeGroup',
  'asyncReplyTitleCustom'
]

export const DISCRETE_DRAFT_KEYS: readonly DiscreteDraftKey[] = [
  'name',
  'enabled',
  'botName',
  'groupsEnabled',
  'groupReplyMode',
  'groupThreadMode',
  'routableBots',
  'onItReaction',
  'showProgress',
  'replyTimeoutMinutes',
  'asyncPushEnabled',
  'asyncReplyTitleMode',
  'itemCardsEnabled',
  'imageTransferEnabled',
  'fileTransferEnabled',
  'docReadingEnabled',
  'replyCardMode',
  'streamingReplyEnabled',
  'replyCardMetaFooter',
  'groupRecentContextMessages',
  'groupContextMode',
  'needsYouHoldWhenActive',
  'needsYouIdleMinutes',
  'needsYouHoldMaxMinutes',
  'needsYouUrgentMode',
  'needsYouUrgentAfterMinutes',
  'groupThreadSticky'
]

export function isDiscreteDraftKey(key: string): key is DiscreteDraftKey {
  return (DISCRETE_DRAFT_KEYS as readonly string[]).includes(key)
}

export function draftFromConfig(config: AppProfileView): DraftConfig {
  return {
    name: config.name,
    enabled: config.enabled,
    appId: config.appId,
    domain: config.domain,
    botName: config.botName,
    dmAllowlist: idsToText(config.dmAllowlist),
    groupsEnabled: config.groupsEnabled,
    groupAllowlist: idsToText(config.groupAllowlist),
    groupSenderAllowlist: idsToText(config.groupSenderAllowlist),
    groupReplyMode: config.groupReplyMode,
    groupThreadMode: config.groupThreadMode,
    routableBots: [...config.routableBots],
    onItReaction: config.onItReaction,
    showProgress: config.showProgress,
    replyTimeoutMinutes: config.replyTimeoutMinutes,
    asyncPushEnabled: config.asyncPushEnabled,
    asyncWaitNoticeDm: config.asyncWaitNoticeDm,
    asyncWaitNoticeGroup: config.asyncWaitNoticeGroup,
    asyncReplyTitleMode: config.asyncReplyTitleMode,
    asyncReplyTitleCustom: config.asyncReplyTitleCustom,
    itemCardsEnabled: config.itemCardsEnabled,
    imageTransferEnabled: config.imageTransferEnabled,
    fileTransferEnabled: config.fileTransferEnabled,
    docReadingEnabled: config.docReadingEnabled,
    replyCardMode: config.replyCardMode,
    streamingReplyEnabled: config.streamingReplyEnabled,
    replyCardMetaFooter: config.replyCardMetaFooter,
    groupRecentContextMessages: config.groupRecentContextMessages,
    groupRecentContextOverrides: idsToText(config.groupRecentContextOverrides),
    groupContextMode: config.groupContextMode,
    groupReadOnlyAllowlist: idsToText(config.groupReadOnlyAllowlist ?? []),
    needsYouHoldWhenActive: config.needsYouHoldWhenActive === true,
    needsYouIdleMinutes: normalizeNeedsYouIdleMinutes(config.needsYouIdleMinutes),
    needsYouHoldMaxMinutes: normalizeNeedsYouHoldMaxMinutes(config.needsYouHoldMaxMinutes),
    needsYouUrgentMode: normalizeNeedsYouUrgentMode(config.needsYouUrgentMode),
    needsYouUrgentAfterMinutes: normalizeNeedsYouUrgentAfterMinutes(
      config.needsYouUrgentAfterMinutes
    ),
    groupThreadSticky: config.groupThreadSticky === true
  }
}

/** Splits a textarea into ids: trims, drops blanks and `#` comments, dedupes. */
export function parseIdLines(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const value = raw.trim()
    if (!value || value.startsWith('#')) continue
    if (seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

export function idsToText(ids: readonly string[]): string {
  return ids.join('\n')
}

/** Canonicalizes a `groupRecentContextOverrides` textarea draft. */
export function parseGroupRecentContextOverrideText(text: string): string[] {
  return normalizeGroupRecentContextOverrides([text])
}

/** Canonicalizes a `groupReadOnlyAllowlist` textarea draft. */
export function parseGroupReadOnlyAllowlistText(text: string): string[] {
  return normalizeGroupReadOnlyAllowlist([text])
}

/** Explicit `ou_` DM targets in an editable textarea, in first-seen order. */
export function explicitDmTargetsInText(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const id of parseIdLines(text)) {
    if (!id.startsWith('ou_') || seen.has(id)) continue
    seen.add(id)
    out.push(id)
  }
  return out
}

export function isStringTextDraftKey(key: TextDraftKey): key is StringTextDraftKey {
  return key === 'asyncWaitNoticeDm' || key === 'asyncWaitNoticeGroup' || key === 'asyncReplyTitleCustom'
}

export function isListTextDraftKey(key: TextDraftKey): key is ListTextDraftKey {
  return !isStringTextDraftKey(key)
}

/** Normalizes a string text draft the same way the worker stores it. */
function normalizeStringTextDraft(key: StringTextDraftKey, text: string): string {
  return key === 'asyncReplyTitleCustom' ? normalizeAsyncReplyTitleCustom(text) : normalizeAsyncWaitNotice(text)
}

/** The parsed value of one textarea key; overrides use their canonical form. */
function parsedTextKey(
  draft: Pick<DraftConfig, ListTextDraftKey>,
  key: ListTextDraftKey
): string[] {
  return key === 'groupRecentContextOverrides'
    ? parseGroupRecentContextOverrideText(draft[key])
    : key === 'groupReadOnlyAllowlist'
      ? parseGroupReadOnlyAllowlistText(draft[key])
      : parseIdLines(draft[key])
}

/**
 * Appends an id to a textarea draft without rewriting what is already there:
 * comments, blank lines and spacing survive. Already-present ids leave the
 * text untouched; blank ids are ignored.
 */
export function appendAllowedId(text: string, id: string): string {
  const value = id.trim()
  if (!value) return text
  const ids = parseIdLines(text)
  if (ids.includes(value)) return text
  const kept = text.replace(/\s+$/, '')
  return kept ? `${kept}\n${value}` : value
}

/**
 * Guards asynchronous panel reads against stale responses. Each request takes
 * a generation token; switching profile (or opening the picker again) bumps the
 * generation, so an older response can never overwrite the current list.
 */
export class RequestGeneration {
  private generation = 0

  /** Starts a new request and returns its token. */
  next(): number {
    this.generation += 1
    return this.generation
  }

  /** Invalidates every in-flight response. */
  invalidate(): void {
    this.generation += 1
  }

  /** True only for the newest request. */
  isCurrent(token: number): boolean {
    return token === this.generation
  }
}

export interface SessionRequestStamp {
  /** Whether the owning component was mounted when the request started. */
  mounted: boolean
  /** The profile id resolved when the request started. */
  profileId: string
}

/**
 * Starts a panel session request only for a mounted component on its current
 * profile; otherwise returns null without bumping the generation. This keeps a
 * stale callback from invalidating a newer profile's in-flight request.
 */
export function startSessionRequest(
  gate: RequestGeneration,
  stamp: SessionRequestStamp,
  current: { mounted: boolean; profileId: string }
): number | null {
  if (!stamp.mounted || !current.mounted || stamp.profileId !== current.profileId) {
    return null
  }
  return gate.next()
}

/** True only when a session response still belongs to the current view. */
export function sessionResponseIsCurrent(
  gate: RequestGeneration,
  token: number,
  stamp: SessionRequestStamp,
  current: { mounted: boolean; profileId: string }
): boolean {
  return (
    stamp.mounted &&
    current.mounted &&
    stamp.profileId === current.profileId &&
    gate.isCurrent(token)
  )
}

/**
 * Appends every selected `oc_…` group id to the group allowlist draft, keeping
 * comments, blank lines and every other unsaved textarea untouched. Ids already
 * present (or duplicated in `ids`) are ignored.
 */
export function mergeGroupIds(text: string, ids: readonly string[]): string {
  let next = text
  const seen = new Set(parseIdLines(next))
  for (const raw of ids) {
    const id = raw.trim()
    if (id.length <= 3 || !id.startsWith('oc_') || seen.has(id)) continue
    seen.add(id)
    next = appendAllowedId(next, id)
  }
  return next
}

/** The draft from the settings view, in the shape `config.save` takes. */
export function draftToInput(draft: DraftConfig): ConfigInput {
  return {
    name: draft.name.trim(),
    enabled: draft.enabled,
    appId: draft.appId.trim(),
    domain: draft.domain,
    botName: draft.botName.trim(),
    dmAllowlist: parseIdLines(draft.dmAllowlist),
    groupsEnabled: draft.groupsEnabled,
    groupAllowlist: parseIdLines(draft.groupAllowlist),
    groupSenderAllowlist: parseIdLines(draft.groupSenderAllowlist),
    groupReplyMode: draft.groupReplyMode,
    groupThreadMode: draft.groupThreadMode,
    routableBots: draft.routableBots,
    onItReaction: draft.onItReaction,
    showProgress: draft.showProgress,
    replyTimeoutMinutes: draft.replyTimeoutMinutes,
    asyncPushEnabled: draft.asyncPushEnabled,
    asyncWaitNoticeDm: normalizeAsyncWaitNotice(draft.asyncWaitNoticeDm),
    asyncWaitNoticeGroup: normalizeAsyncWaitNotice(draft.asyncWaitNoticeGroup),
    asyncReplyTitleMode: normalizeAsyncReplyTitleMode(draft.asyncReplyTitleMode),
    asyncReplyTitleCustom: normalizeAsyncReplyTitleCustom(draft.asyncReplyTitleCustom),
    itemCardsEnabled: draft.itemCardsEnabled,
    imageTransferEnabled: draft.imageTransferEnabled,
    fileTransferEnabled: draft.fileTransferEnabled,
    docReadingEnabled: draft.docReadingEnabled,
    replyCardMode: draft.replyCardMode,
    streamingReplyEnabled: draft.streamingReplyEnabled,
    replyCardMetaFooter: draft.replyCardMetaFooter,
    groupRecentContextMessages: draft.groupRecentContextMessages,
    groupRecentContextOverrides: parseGroupRecentContextOverrideText(
      draft.groupRecentContextOverrides
    ),
    groupContextMode: draft.groupContextMode,
    groupReadOnlyAllowlist: parseGroupReadOnlyAllowlistText(draft.groupReadOnlyAllowlist),
    needsYouHoldWhenActive: draft.needsYouHoldWhenActive === true,
    needsYouIdleMinutes: normalizeNeedsYouIdleMinutes(draft.needsYouIdleMinutes),
    needsYouHoldMaxMinutes: normalizeNeedsYouHoldMaxMinutes(draft.needsYouHoldMaxMinutes),
    needsYouUrgentMode: normalizeNeedsYouUrgentMode(draft.needsYouUrgentMode),
    needsYouUrgentAfterMinutes: normalizeNeedsYouUrgentAfterMinutes(
      draft.needsYouUrgentAfterMinutes
    ),
    groupThreadSticky: draft.groupThreadSticky === true
  }
}

/** True when saving the draft would change what the worker stores. */
export function isConfigDirty(draft: DraftConfig, saved: AppProfileView): boolean {
  return (
    draft.name.trim() !== saved.name.trim() ||
    draft.enabled !== saved.enabled ||
    draft.appId.trim() !== saved.appId.trim() ||
    draft.domain !== saved.domain ||
    draft.botName.trim() !== saved.botName.trim() ||
    !sameList(parseIdLines(draft.dmAllowlist), saved.dmAllowlist) ||
    draft.groupsEnabled !== saved.groupsEnabled ||
    !sameList(parseIdLines(draft.groupAllowlist), saved.groupAllowlist) ||
    !sameList(parseIdLines(draft.groupSenderAllowlist), saved.groupSenderAllowlist) ||
    draft.groupReplyMode !== saved.groupReplyMode ||
    draft.groupThreadMode !== saved.groupThreadMode ||
    !sameList(draft.routableBots, saved.routableBots) ||
    draft.onItReaction !== saved.onItReaction ||
    draft.showProgress !== saved.showProgress ||
    draft.replyTimeoutMinutes !== saved.replyTimeoutMinutes ||
    draft.asyncPushEnabled !== saved.asyncPushEnabled ||
    normalizeAsyncWaitNotice(draft.asyncWaitNoticeDm) !== saved.asyncWaitNoticeDm ||
    normalizeAsyncWaitNotice(draft.asyncWaitNoticeGroup) !== saved.asyncWaitNoticeGroup ||
    draft.asyncReplyTitleMode !== saved.asyncReplyTitleMode ||
    normalizeAsyncReplyTitleCustom(draft.asyncReplyTitleCustom) !== saved.asyncReplyTitleCustom ||
    draft.itemCardsEnabled !== saved.itemCardsEnabled ||
    draft.imageTransferEnabled !== saved.imageTransferEnabled ||
    draft.fileTransferEnabled !== saved.fileTransferEnabled ||
    draft.docReadingEnabled !== saved.docReadingEnabled ||
    draft.replyCardMode !== saved.replyCardMode ||
    draft.streamingReplyEnabled !== saved.streamingReplyEnabled ||
    draft.replyCardMetaFooter !== saved.replyCardMetaFooter ||
    draft.groupRecentContextMessages !== saved.groupRecentContextMessages ||
    draft.groupContextMode !== saved.groupContextMode ||
    !sameList(
      parseGroupRecentContextOverrideText(draft.groupRecentContextOverrides),
      saved.groupRecentContextOverrides
    ) ||
    !sameList(
      parseGroupReadOnlyAllowlistText(draft.groupReadOnlyAllowlist),
      saved.groupReadOnlyAllowlist ?? []
    ) ||
    draft.needsYouHoldWhenActive !== (saved.needsYouHoldWhenActive === true) ||
    normalizeNeedsYouIdleMinutes(draft.needsYouIdleMinutes) !==
      normalizeNeedsYouIdleMinutes(saved.needsYouIdleMinutes) ||
    normalizeNeedsYouHoldMaxMinutes(draft.needsYouHoldMaxMinutes) !==
      normalizeNeedsYouHoldMaxMinutes(saved.needsYouHoldMaxMinutes) ||
    normalizeNeedsYouUrgentMode(draft.needsYouUrgentMode) !==
      normalizeNeedsYouUrgentMode(saved.needsYouUrgentMode) ||
    normalizeNeedsYouUrgentAfterMinutes(draft.needsYouUrgentAfterMinutes) !==
      normalizeNeedsYouUrgentAfterMinutes(saved.needsYouUrgentAfterMinutes) ||
    draft.groupThreadSticky !== (saved.groupThreadSticky === true)
  )
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

/** The textareas and custom text fields whose current text differs from what was saved. */
export function dirtyTextKeys(draft: DraftConfig, saved: AppProfileView): TextDraftKey[] {
  return TEXT_DRAFT_KEYS.filter((key) => {
    if (isStringTextDraftKey(key)) {
      return normalizeStringTextDraft(key, draft[key]) !== saved[key]
    }
    return !sameList(parsedTextKey(draft, key), saved[key] ?? [])
  })
}

export function countDirtyTextKeys(draft: DraftConfig, saved: AppProfileView): number {
  return dirtyTextKeys(draft, saved).length
}

export function isTextDraftDirty(draft: DraftConfig, saved: AppProfileView): boolean {
  return countDirtyTextKeys(draft, saved) > 0
}

export type DraftRefusedKind = LastRefused['kind']

/** The textarea that owns a refused id, by the source kind. */
export function textKeyForRefused(kind: DraftRefusedKind): TextDraftKey {
  if (kind === 'dm') return 'dmAllowlist'
  if (kind === 'group-sender') return 'groupSenderAllowlist'
  return 'groupAllowlist'
}

/** Returns a copy of `draft` with one allowlist textarea replaced. */
export function withTextDraft(draft: DraftConfig, key: TextDraftKey, text: string): DraftConfig {
  switch (key) {
    case 'dmAllowlist':
      return { ...draft, dmAllowlist: text }
    case 'groupAllowlist':
      return { ...draft, groupAllowlist: text }
    case 'groupSenderAllowlist':
      return { ...draft, groupSenderAllowlist: text }
    case 'groupRecentContextOverrides':
      return { ...draft, groupRecentContextOverrides: text }
    case 'groupReadOnlyAllowlist':
      return { ...draft, groupReadOnlyAllowlist: text }
    case 'asyncWaitNoticeDm':
      return { ...draft, asyncWaitNoticeDm: text }
    case 'asyncWaitNoticeGroup':
      return { ...draft, asyncWaitNoticeGroup: text }
    case 'asyncReplyTitleCustom':
      return { ...draft, asyncReplyTitleCustom: text }
  }
}

/**
 * The request an auto-saved discrete control sends: only the fields in its own
 * patch, merged onto the last saved config when the queued request actually
 * runs. A half-written textarea is deliberately never included, and a patch
 * from an earlier, failed save is never re-sent by a later one.
 */
export function buildDiscreteSaveInput(
  saved: AppProfileView,
  patch: Partial<DraftConfig>
): ConfigInput {
  const merged = draftFromConfig(saved)
  if (patch.name !== undefined) merged.name = patch.name
  if (patch.enabled !== undefined) merged.enabled = patch.enabled
  if (patch.botName !== undefined) merged.botName = patch.botName
  if (patch.groupsEnabled !== undefined) merged.groupsEnabled = patch.groupsEnabled
  if (patch.groupReplyMode !== undefined) merged.groupReplyMode = patch.groupReplyMode
  if (patch.groupThreadMode !== undefined) merged.groupThreadMode = patch.groupThreadMode
  if (patch.routableBots !== undefined) merged.routableBots = [...patch.routableBots]
  if (patch.onItReaction !== undefined) merged.onItReaction = patch.onItReaction
  if (patch.showProgress !== undefined) merged.showProgress = patch.showProgress
  if (patch.replyTimeoutMinutes !== undefined) {
    merged.replyTimeoutMinutes = patch.replyTimeoutMinutes
  }
  if (patch.asyncPushEnabled !== undefined) merged.asyncPushEnabled = patch.asyncPushEnabled
  if (patch.asyncReplyTitleMode !== undefined) {
    merged.asyncReplyTitleMode = patch.asyncReplyTitleMode
  }
  if (patch.itemCardsEnabled !== undefined) merged.itemCardsEnabled = patch.itemCardsEnabled
  if (patch.imageTransferEnabled !== undefined) {
    merged.imageTransferEnabled = patch.imageTransferEnabled
  }
  if (patch.fileTransferEnabled !== undefined) {
    merged.fileTransferEnabled = patch.fileTransferEnabled
  }
  if (patch.docReadingEnabled !== undefined) {
    merged.docReadingEnabled = patch.docReadingEnabled
  }
  if (patch.replyCardMode !== undefined) merged.replyCardMode = patch.replyCardMode
  if (patch.streamingReplyEnabled !== undefined) {
    merged.streamingReplyEnabled = patch.streamingReplyEnabled
  }
  if (patch.replyCardMetaFooter !== undefined) {
    merged.replyCardMetaFooter = patch.replyCardMetaFooter
  }
  if (patch.groupRecentContextMessages !== undefined) {
    merged.groupRecentContextMessages = patch.groupRecentContextMessages
  }
  if (patch.groupContextMode !== undefined) {
    merged.groupContextMode = patch.groupContextMode
  }
  if (patch.needsYouHoldWhenActive !== undefined) {
    merged.needsYouHoldWhenActive = patch.needsYouHoldWhenActive
  }
  if (patch.needsYouIdleMinutes !== undefined) {
    merged.needsYouIdleMinutes = patch.needsYouIdleMinutes
  }
  if (patch.needsYouHoldMaxMinutes !== undefined) {
    merged.needsYouHoldMaxMinutes = patch.needsYouHoldMaxMinutes
  }
  if (patch.needsYouUrgentMode !== undefined) {
    merged.needsYouUrgentMode = patch.needsYouUrgentMode
  }
  if (patch.needsYouUrgentAfterMinutes !== undefined) {
    merged.needsYouUrgentAfterMinutes = patch.needsYouUrgentAfterMinutes
  }
  if (patch.groupThreadSticky !== undefined) {
    merged.groupThreadSticky = patch.groupThreadSticky
  }
  return draftToInput(merged)
}

/** The explicit "save whitelist" request: everything the user sees, parsed. */
export function buildTextSaveInput(saved: AppProfileView, draft: DraftConfig): ConfigInput {
  // App identity fields stay on their own auto-save path: a whitelist save
  // never persists a half-typed rename or an unsaved enable toggle.
  return {
    ...draftToInput(draft),
    name: saved.name,
    enabled: saved.enabled,
    appId: saved.appId,
    domain: saved.domain
  }
}

function addToList(list: readonly string[], id: string): string[] {
  const value = id.trim()
  if (!value || list.includes(value)) return [...list]
  return [...list, value]
}

/** Persists a refused id on top of the saved lists only, never the draft text. */
export function buildRefusedSaveInput(saved: AppProfileView, kind: DraftRefusedKind, id: string): ConfigInput {
  const input = draftToInput(draftFromConfig(saved))
  if (kind === 'dm') input.dmAllowlist = addToList(input.dmAllowlist, id)
  else if (kind === 'group-sender') input.groupSenderAllowlist = addToList(input.groupSenderAllowlist, id)
  else input.groupAllowlist = addToList(input.groupAllowlist, id)
  return input
}

/**
 * Adds a refused id to the matching textarea draft, keeping every other
 * unsaved line and comment exactly as typed.
 */
export function appendRefusedToDraft(
  draft: DraftConfig,
  kind: DraftRefusedKind,
  id: string
): DraftConfig {
  const key = textKeyForRefused(kind)
  return withTextDraft(draft, key, appendAllowedId(draft[key], id))
}

/** Restores every allowlist textarea and custom text field from the last saved config. */
export function revertTextDraft(draft: DraftConfig, saved: AppProfileView): DraftConfig {
  return {
    ...draft,
    dmAllowlist: idsToText(saved.dmAllowlist),
    groupAllowlist: idsToText(saved.groupAllowlist),
    groupSenderAllowlist: idsToText(saved.groupSenderAllowlist),
    groupRecentContextOverrides: idsToText(saved.groupRecentContextOverrides),
    groupReadOnlyAllowlist: idsToText(saved.groupReadOnlyAllowlist ?? []),
    asyncWaitNoticeDm: saved.asyncWaitNoticeDm,
    asyncWaitNoticeGroup: saved.asyncWaitNoticeGroup,
    asyncReplyTitleCustom: saved.asyncReplyTitleCustom
  }
}

/**
 * Applies a server config while keeping work the user has not saved yet:
 * dirty allowlist textareas stay untouched, and only discrete controls whose
 * save is still in flight (`pendingDiscreteKeys`) keep their optimistic value.
 * Every other discrete control follows the server, so a normalized or clipped
 * value is never stuck behind a local draft that happens to match `previous`.
 */
export function mergeConfigIntoDraft(
  next: AppProfileView,
  draft: DraftConfig,
  previous: AppProfileView,
  pendingDiscreteKeys: ReadonlySet<DiscreteDraftKey> = new Set()
): DraftConfig {
  const merged = draftFromConfig(next)
  for (const key of TEXT_DRAFT_KEYS) {
    if (isStringTextDraftKey(key)) {
      const draftValue = normalizeStringTextDraft(key, draft[key])
      // Adopt the canonical server text once the normalised draft matches it,
      // so a normalised or truncated saved value never stays stuck dirty.
      if (draftValue === next[key]) continue
      if (draftValue !== previous[key]) merged[key] = draft[key]
      continue
    }
    const draftList = parsedTextKey(draft, key)
    const nextList = next[key] ?? []
    const previousList = previous[key] ?? []
    if (key === 'groupRecentContextOverrides') {
      // A saved noncanonical textarea (duplicate keys, stray spacing, invalid
      // lines, over-limit entries) now means exactly the canonical server
      // value: adopt the server text so the draft is not stuck dirty.
      if (sameList(draftList, nextList)) continue
      if (!sameList(draftList, previousList)) merged[key] = draft[key]
      continue
    }
    if (key === 'groupReadOnlyAllowlist') {
      const canonicalNext = nextList.join('\n')
      // A canonical draft is already the server text, so it never stays dirty.
      if (draft.groupReadOnlyAllowlist === canonicalNext) continue
      // A noncanonical draft (half-typed invalid line, comment, spacing) with
      // an unchanged server list is still the user's in-progress text: keep it
      // rather than letting a same-value refresh overwrite what they typed.
      if (sameList(nextList, previousList)) {
        merged[key] = draft[key]
      }
      // When the server value really changed, adopt the new canonical text.
      continue
    }
    if (!sameList(draftList, previousList)) merged[key] = draft[key]
  }
  // App identity is typed in the setup view and only saved by "保存并进入设置"
  // (or an auto-save). A `hasSecret: true` push or `config.changed` arriving
  // while the user is still typing must not replace a hand-typed App ID or
  // open-platform choice with the server's older value (usually empty).
  if (draft.appId.trim() !== previous.appId.trim()) merged.appId = draft.appId
  if (draft.domain !== previous.domain) merged.domain = draft.domain
  if (pendingDiscreteKeys.has('name')) merged.name = draft.name
  if (pendingDiscreteKeys.has('enabled')) merged.enabled = draft.enabled
  if (pendingDiscreteKeys.has('botName')) merged.botName = draft.botName
  if (pendingDiscreteKeys.has('groupsEnabled')) merged.groupsEnabled = draft.groupsEnabled
  if (pendingDiscreteKeys.has('groupReplyMode')) merged.groupReplyMode = draft.groupReplyMode
  if (pendingDiscreteKeys.has('groupThreadMode')) merged.groupThreadMode = draft.groupThreadMode
  if (pendingDiscreteKeys.has('routableBots')) merged.routableBots = [...draft.routableBots]
  if (pendingDiscreteKeys.has('onItReaction')) merged.onItReaction = draft.onItReaction
  if (pendingDiscreteKeys.has('showProgress')) merged.showProgress = draft.showProgress
  if (pendingDiscreteKeys.has('replyTimeoutMinutes')) {
    merged.replyTimeoutMinutes = draft.replyTimeoutMinutes
  }
  if (pendingDiscreteKeys.has('asyncPushEnabled')) {
    merged.asyncPushEnabled = draft.asyncPushEnabled
  }
  if (pendingDiscreteKeys.has('asyncReplyTitleMode')) {
    merged.asyncReplyTitleMode = draft.asyncReplyTitleMode
  }
  if (pendingDiscreteKeys.has('itemCardsEnabled')) {
    merged.itemCardsEnabled = draft.itemCardsEnabled
  }
  if (pendingDiscreteKeys.has('imageTransferEnabled')) {
    merged.imageTransferEnabled = draft.imageTransferEnabled
  }
  if (pendingDiscreteKeys.has('fileTransferEnabled')) {
    merged.fileTransferEnabled = draft.fileTransferEnabled
  }
  if (pendingDiscreteKeys.has('docReadingEnabled')) {
    merged.docReadingEnabled = draft.docReadingEnabled
  }
  if (pendingDiscreteKeys.has('replyCardMode')) merged.replyCardMode = draft.replyCardMode
  if (pendingDiscreteKeys.has('streamingReplyEnabled')) {
    merged.streamingReplyEnabled = draft.streamingReplyEnabled
  }
  if (pendingDiscreteKeys.has('replyCardMetaFooter')) {
    merged.replyCardMetaFooter = draft.replyCardMetaFooter
  }
  if (pendingDiscreteKeys.has('groupRecentContextMessages')) {
    merged.groupRecentContextMessages = draft.groupRecentContextMessages
  }
  if (pendingDiscreteKeys.has('groupContextMode')) {
    merged.groupContextMode = draft.groupContextMode
  }
  if (pendingDiscreteKeys.has('needsYouHoldWhenActive')) {
    merged.needsYouHoldWhenActive = draft.needsYouHoldWhenActive
  }
  if (pendingDiscreteKeys.has('needsYouIdleMinutes')) {
    merged.needsYouIdleMinutes = draft.needsYouIdleMinutes
  }
  if (pendingDiscreteKeys.has('needsYouHoldMaxMinutes')) {
    merged.needsYouHoldMaxMinutes = draft.needsYouHoldMaxMinutes
  }
  if (pendingDiscreteKeys.has('needsYouUrgentMode')) {
    merged.needsYouUrgentMode = draft.needsYouUrgentMode
  }
  if (pendingDiscreteKeys.has('needsYouUrgentAfterMinutes')) {
    merged.needsYouUrgentAfterMinutes = draft.needsYouUrgentAfterMinutes
  }
  if (pendingDiscreteKeys.has('groupThreadSticky')) {
    merged.groupThreadSticky = draft.groupThreadSticky
  }
  return merged
}

function discreteValueMatches(
  draft: DraftConfig,
  values: Partial<DraftConfig>,
  key: DiscreteDraftKey
): boolean {
  switch (key) {
    case 'name':
      return draft.name === values.name
    case 'enabled':
      return draft.enabled === values.enabled
    case 'botName':
      return draft.botName === values.botName
    case 'groupsEnabled':
      return draft.groupsEnabled === values.groupsEnabled
    case 'groupReplyMode':
      return draft.groupReplyMode === values.groupReplyMode
    case 'groupThreadMode':
      return draft.groupThreadMode === values.groupThreadMode
    case 'routableBots':
      return sameList(draft.routableBots, values.routableBots ?? [])
    case 'onItReaction':
      return draft.onItReaction === values.onItReaction
    case 'showProgress':
      return draft.showProgress === values.showProgress
    case 'replyTimeoutMinutes':
      return draft.replyTimeoutMinutes === values.replyTimeoutMinutes
    case 'asyncPushEnabled':
      return draft.asyncPushEnabled === values.asyncPushEnabled
    case 'asyncReplyTitleMode':
      return draft.asyncReplyTitleMode === values.asyncReplyTitleMode
    case 'itemCardsEnabled':
      return draft.itemCardsEnabled === values.itemCardsEnabled
    case 'imageTransferEnabled':
      return draft.imageTransferEnabled === values.imageTransferEnabled
    case 'fileTransferEnabled':
      return draft.fileTransferEnabled === values.fileTransferEnabled
    case 'docReadingEnabled':
      return draft.docReadingEnabled === values.docReadingEnabled
    case 'replyCardMode':
      return draft.replyCardMode === values.replyCardMode
    case 'streamingReplyEnabled':
      return draft.streamingReplyEnabled === values.streamingReplyEnabled
    case 'replyCardMetaFooter':
      return draft.replyCardMetaFooter === values.replyCardMetaFooter
    case 'groupRecentContextMessages':
      return draft.groupRecentContextMessages === values.groupRecentContextMessages
    case 'groupContextMode':
      return draft.groupContextMode === values.groupContextMode
    case 'needsYouHoldWhenActive':
      return draft.needsYouHoldWhenActive === values.needsYouHoldWhenActive
    case 'needsYouIdleMinutes':
      return draft.needsYouIdleMinutes === values.needsYouIdleMinutes
    case 'needsYouHoldMaxMinutes':
      return draft.needsYouHoldMaxMinutes === values.needsYouHoldMaxMinutes
    case 'needsYouUrgentMode':
      return draft.needsYouUrgentMode === values.needsYouUrgentMode
    case 'needsYouUrgentAfterMinutes':
      return draft.needsYouUrgentAfterMinutes === values.needsYouUrgentAfterMinutes
    case 'groupThreadSticky':
      return draft.groupThreadSticky === values.groupThreadSticky
  }
}

/**
 * Rolls back a failed optimistic auto-save. A field is restored only if it
 * still holds the value that failed to save; a newer edit is left alone.
 */
export function rollbackDiscreteDraft(
  draft: DraftConfig,
  attempted: Partial<DraftConfig>,
  saved: AppProfileView,
  keys: readonly DiscreteDraftKey[]
): DraftConfig {
  let next = draft
  for (const key of keys) {
    if (!discreteValueMatches(draft, attempted, key)) continue
    switch (key) {
      case 'name':
        next = { ...next, name: saved.name }
        break
      case 'enabled':
        next = { ...next, enabled: saved.enabled }
        break
      case 'botName':
        next = { ...next, botName: saved.botName }
        break
      case 'groupsEnabled':
        next = { ...next, groupsEnabled: saved.groupsEnabled }
        break
      case 'groupReplyMode':
        next = { ...next, groupReplyMode: saved.groupReplyMode }
        break
      case 'groupThreadMode':
        next = { ...next, groupThreadMode: saved.groupThreadMode }
        break
      case 'routableBots':
        next = { ...next, routableBots: [...saved.routableBots] }
        break
      case 'onItReaction':
        next = { ...next, onItReaction: saved.onItReaction }
        break
      case 'showProgress':
        next = { ...next, showProgress: saved.showProgress }
        break
      case 'replyTimeoutMinutes':
        next = { ...next, replyTimeoutMinutes: saved.replyTimeoutMinutes }
        break
      case 'asyncPushEnabled':
        next = { ...next, asyncPushEnabled: saved.asyncPushEnabled }
        break
      case 'asyncReplyTitleMode':
        next = { ...next, asyncReplyTitleMode: saved.asyncReplyTitleMode }
        break
      case 'itemCardsEnabled':
        next = { ...next, itemCardsEnabled: saved.itemCardsEnabled }
        break
      case 'imageTransferEnabled':
        next = { ...next, imageTransferEnabled: saved.imageTransferEnabled }
        break
      case 'fileTransferEnabled':
        next = { ...next, fileTransferEnabled: saved.fileTransferEnabled }
        break
      case 'docReadingEnabled':
        next = { ...next, docReadingEnabled: saved.docReadingEnabled }
        break
      case 'replyCardMode':
        next = { ...next, replyCardMode: saved.replyCardMode }
        break
      case 'streamingReplyEnabled':
        next = { ...next, streamingReplyEnabled: saved.streamingReplyEnabled }
        break
      case 'replyCardMetaFooter':
        next = { ...next, replyCardMetaFooter: saved.replyCardMetaFooter }
        break
      case 'groupRecentContextMessages':
        next = { ...next, groupRecentContextMessages: saved.groupRecentContextMessages }
        break
      case 'groupContextMode':
        next = { ...next, groupContextMode: saved.groupContextMode }
        break
      case 'needsYouHoldWhenActive':
        next = { ...next, needsYouHoldWhenActive: saved.needsYouHoldWhenActive === true }
        break
      case 'needsYouIdleMinutes':
        next = { ...next, needsYouIdleMinutes: normalizeNeedsYouIdleMinutes(saved.needsYouIdleMinutes) }
        break
      case 'needsYouHoldMaxMinutes':
        next = {
          ...next,
          needsYouHoldMaxMinutes: normalizeNeedsYouHoldMaxMinutes(saved.needsYouHoldMaxMinutes)
        }
        break
      case 'needsYouUrgentMode':
        next = { ...next, needsYouUrgentMode: normalizeNeedsYouUrgentMode(saved.needsYouUrgentMode) }
        break
      case 'needsYouUrgentAfterMinutes':
        next = {
          ...next,
          needsYouUrgentAfterMinutes: normalizeNeedsYouUrgentAfterMinutes(
            saved.needsYouUrgentAfterMinutes
          )
        }
        break
      case 'groupThreadSticky':
        next = { ...next, groupThreadSticky: saved.groupThreadSticky === true }
        break
    }
  }
  return next
}

export type QrViewStatus = 'idle' | 'polling' | 'success' | 'error' | 'cancelled'

export interface QrSessionView {
  sessionId: string
  authUrl: string
  qrDataUri?: string
  expireIn?: number
}

export interface QrState {
  status: QrViewStatus
  session: QrSessionView | null
  error: string | null
  /** A request is in flight: starting, cancelling or waiting for a start result. */
  busy: boolean
}

export const INITIAL_QR_STATE: QrState = {
  status: 'idle',
  session: null,
  error: null,
  busy: false
}

export type QrAction =
  | { type: 'reset' }
  | { type: 'start' }
  | { type: 'ready'; session: QrSessionView }
  | { type: 'failed'; error: string }
  | { type: 'cancel-requested' }
  | { type: 'update'; event: QrUpdateEvent }

export const QR_STATUS_LABEL: Record<QrViewStatus, string> = {
  idle: '未开始',
  polling: '等待手机确认',
  success: '已成功授权',
  error: '授权失败',
  cancelled: '已取消'
}

export const QR_STATUS_TONE: Record<QrViewStatus, Tone> = {
  idle: 'neutral',
  polling: 'accent',
  success: 'success',
  error: 'danger',
  cancelled: 'warning'
}

export function qrReducer(state: QrState, action: QrAction): QrState {
  switch (action.type) {
    case 'reset':
      return INITIAL_QR_STATE
    case 'start':
      return { status: 'idle', session: null, error: null, busy: true }
    case 'ready':
      return { status: 'polling', session: action.session, error: null, busy: false }
    case 'failed':
      return { status: 'error', session: null, error: action.error, busy: false }
    case 'cancel-requested':
      return { ...state, busy: true }
    case 'update':
      switch (action.event.status) {
        case 'success':
          return { status: 'success', session: null, error: null, busy: false }
        case 'error':
          return {
            status: 'error',
            session: null,
            error: action.event.error ?? '授权失败，请重试。',
            busy: false
          }
        case 'cancelled':
          return {
            status: 'cancelled',
            session: null,
            error: action.event.error ?? '授权已取消。',
            busy: false
          }
        case 'polling':
        default:
          return { ...state, status: 'polling', busy: false }
      }
  }
}

/**
 * The saved profile an already-queued save must write. A non-empty id that no
 * longer exists returns null so the queued save aborts instead of silently
 * falling back to another app's config. An empty id means "the first profile",
 * matching the worker's own default.
 */
export function saveTargetProfile(config: ConfigView, profileId: string): AppProfileView | null {
  if (!profileId) return config.apps[0] ?? null
  return config.apps.find((app) => app.id === profileId) ?? null
}

/**
 * Which discrete keys have a save in flight, kept per profile. An optimistic
 * value from app A's queued save must never survive a server update for app B,
 * and vice versa, so the two apps cannot pollute each other's drafts.
 */
export class PendingDiscreteTracker {
  private readonly byProfile = new Map<string, Map<DiscreteDraftKey, number>>()

  /** Records that one more queued save carries each key for this profile. */
  retain(profileId: string, keys: readonly DiscreteDraftKey[]): void {
    if (keys.length === 0) return
    let counts = this.byProfile.get(profileId)
    if (!counts) {
      counts = new Map()
      this.byProfile.set(profileId, counts)
    }
    for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  /** Drops one reference per key; a key with no reference left stops holding. */
  release(profileId: string, keys: readonly DiscreteDraftKey[]): void {
    const counts = this.byProfile.get(profileId)
    if (!counts) return
    for (const key of keys) {
      const count = counts.get(key) ?? 0
      if (count <= 1) counts.delete(key)
      else counts.set(key, count - 1)
    }
    if (counts.size === 0) this.byProfile.delete(profileId)
  }

  /** The in-flight keys of exactly this profile, never another app's. */
  keysFor(profileId: string): Set<DiscreteDraftKey> {
    return new Set(this.byProfile.get(profileId)?.keys() ?? [])
  }

  /** How many queued saves still carry this key; exposed for tests. */
  countFor(profileId: string, key: DiscreteDraftKey): number {
    return this.byProfile.get(profileId)?.get(key) ?? 0
  }

  /** True when no profile has anything in flight. */
  get empty(): boolean {
    return this.byProfile.size === 0
  }
}

/**
 * True only for a profile that was created by "+ 添加机器人" and never
 * configured. The test is deliberately strict: an App ID, a stored secret, an
 * edited name or any non-default access/routing switch makes a profile real.
 * Only such a profile may ever be cleaned up automatically.
 */
export function isBlankProfile(app: AppProfileView): boolean {
  return app.hasSecret === false && isBlankAppProfile(app)
}

/** Every blank profile id; used by the add guard and the cleanup action. */
export function blankProfileIds(apps: readonly AppProfileView[]): string[] {
  return apps.filter((app) => isBlankProfile(app)).map((app) => app.id)
}

/** The profile the panel is editing: the requested id, else the first one. */
export function profileById(config: ConfigView, id: string | null): AppProfileView | null {
  if (id) {
    const found = config.apps.find((app) => app.id === id)
    if (found) return found
  }
  return config.apps[0] ?? null
}

/** The first profile, or null while the worker has not answered yet. */
export function firstProfile(config: ConfigView): AppProfileView | null {
  return config.apps[0] ?? null
}

/** One profile's live status row, if the worker reported it. */
export function statusForProfile(
  status: StatusView | null,
  profileId: string | null
): ProfileStatusView | null {
  if (!status) return null
  // An explicit id that the worker did not report is unknown, not "the first
  // app": a just-added or just-imported profile must not briefly borrow the
  // first app's state and refused history. Only an empty id means the default.
  if (profileId) {
    return status.profiles.find((profile) => profile.id === profileId) ?? null
  }
  return status.profiles[0] ?? null
}

/** Display name: configured name, else the bound bot, else a generic label. */
export function profileLabel(profile: Pick<AppProfileView, 'name' | 'botName'>): string {
  return profile.name.trim() || profile.botName.trim() || 'Feishu App'
}

/**
 * A serial queue for saves. Each task starts only after the previous settles,
 * and a failure never blocks the next one. Exported so the state machine has a
 * deterministic unit-test surface outside the Preact component.
 */
export class SaveQueue {
  private tail: Promise<void> = Promise.resolve()

  run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.tail.then(task, task)
    this.tail = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }
}


/**
 * True when an app still has neither an App ID nor a stored secret. Used when
 * leaving the "add app" wizard: the check must run inside the save queue on the
 * *current* config, not on the snapshot taken before the user clicked.
 */
export function isUnconfiguredProfile(
  app: Pick<AppProfileView, 'appId' | 'hasSecret'> | null | undefined
): boolean {
  return Boolean(app) && app!.appId.trim() === '' && app!.hasSecret !== true
}

/**
 * The Feishu / Lark hosts this plugin ever opens in the OS browser. Only the
 * account (QR authorization) and official open-platform / AppLink hosts are
 * listed; any other host is refused even when the URL is HTTPS.
 */
export const OFFICIAL_EXTERNAL_HOSTS: readonly string[] = [
  'accounts.feishu.cn',
  'accounts.larksuite.com',
  'open.feishu.cn',
  'open.larksuite.com',
  'applink.feishu.cn',
  'applink.larksuite.com'
]

/**
 * The auth URL is opened through the frame's `shell.openExternal`. Only HTTPS
 * URLs on a listed Feishu / Lark official host are allowed; a `javascript:`,
 * `file:`, `http:` URL or any third-party host is refused before the OS browser
 * ever sees it.
 */
export function isSafeExternalUrl(url: unknown): boolean {
  if (typeof url !== 'string' || !url.trim()) return false
  try {
    const parsed = new URL(url.trim())
    if (parsed.protocol !== 'https:') return false
    return OFFICIAL_EXTERNAL_HOSTS.includes(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}

/** Hosts allowed for B3 existing-app permission upgrade launcher links. */
export const SAFE_UPGRADE_HOSTS: readonly string[] = ['open.feishu.cn', 'open.larksuite.com']
const UPGRADE_CLIENT_ID_RE = /^cli_[a-zA-Z0-9_-]{4,64}$/
const UPGRADE_ADDONS_RE = /^[A-Za-z0-9_-]{1,4096}$/
const CANONICAL_UPGRADE_URL_RE =
  /^https:\/\/(?:open\.feishu\.cn|open\.larksuite\.com)\/page\/launcher\?clientID=(cli_[A-Za-z0-9_-]{4,64})&addons=([A-Za-z0-9_-]{1,4096})$/

/**
 * B3 upgrade links are opened only through the frame's `shell.openExternal`.
 * Unlike the broader auth allowlist, this validator accepts strictly a
 * canonical raw `open.feishu.cn` / `open.larksuite.com` launcher URL with
 * `clientID` and `addons` as its only query parameters, no credentials, port,
 * fragment, percent-encoding, path normalization, backslashes or control
 * characters. The raw string must itself match the canonical form, so a
 * browser-normalized variant (backslashes, `/x/../page/launcher`, explicit
 * `:443`, uppercase host or `%5F` / `%2F` escapes) is refused, not silently
 * repaired. Any other HTTPS URL is refused.
 */
export function isSafeUpgradeUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false
  if (/[\u0000-\u001f\u007f]/.test(url)) return false
  const trimmed = url.trim()
  if (!trimmed || /\s/.test(trimmed) || trimmed.includes('#')) return false
  if (!CANONICAL_UPGRADE_URL_RE.test(trimmed)) return false
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return false
    if (parsed.href !== trimmed) return false
    if (parsed.port !== '') return false
    if (parsed.username !== '' || parsed.password !== '') return false
    if (parsed.hash !== '') return false
    if (!SAFE_UPGRADE_HOSTS.includes(parsed.hostname)) return false
    if (parsed.pathname !== '/page/launcher') return false
    const keys = [...parsed.searchParams.keys()]
    if (keys.length !== 2 || keys[0] !== 'clientID' || keys[1] !== 'addons') return false
    const clientIds = parsed.searchParams.getAll('clientID')
    const addons = parsed.searchParams.getAll('addons')
    if (clientIds.length !== 1 || addons.length !== 1) return false
    if (!UPGRADE_CLIENT_ID_RE.test(clientIds[0]) || !UPGRADE_ADDONS_RE.test(addons[0])) {
      return false
    }
    return true
  } catch {
    return false
  }
}

const SAFE_RELEASE_PATH_RE =
  /^\/williamscohen\/orca-feishu-plugin\/releases\/tag\/v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

/**
 * Validates that a release page URL points strictly to this repository's
 * GitHub stable-semver tag page over HTTPS on the default port with no
 * credentials, query string or fragment.
 */
export function isSafeReleaseUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false
  if (/[\u0000-\u001f\u007f]/.test(url)) return false
  const trimmed = url.trim()
  if (!trimmed || /[\s?#]/.test(trimmed)) return false
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:') return false
    if (parsed.port !== '') return false
    if (parsed.username !== '' || parsed.password !== '') return false
    if (parsed.search !== '' || parsed.hash !== '') return false
    if (parsed.hostname.toLowerCase() !== 'github.com') return false
    if (!SAFE_RELEASE_PATH_RE.test(parsed.pathname)) return false
    return parsed.href.toLowerCase() === trimmed.toLowerCase()
  } catch {
    return false
  }
}

export interface DirectSendRequestState {
  requestId: string
  signature: string
}

/**
 * Identity of one direct-send attempt: the Feishu delivery target (`key`,
 * `chatId`, `threadKey`) plus the body normalized exactly as `mapping.send`
 * does. Orca chat/bot rebinding and cosmetic whitespace or line-ending edits
 * do not change the signature, so the worker's 60 s dedupe cache can still
 * answer a retry without replaying delivered cards.
 */
export function directSendSignature(
  binding: Pick<SessionBindingView, 'key' | 'chatId' | 'threadKey'>,
  draft: string
): string {
  return [
    binding.key,
    binding.chatId,
    binding.threadKey ?? '',
    normalizeDirectSendText(draft)
  ].join('\u0000')
}

/** Reuse the request id only while the draft and binding are unchanged. */
export function resolveDirectSendRequest(
  previous: DirectSendRequestState | undefined,
  signature: string,
  generate: () => string
): DirectSendRequestState {
  if (previous && previous.requestId !== '' && previous.signature === signature) return previous
  return { requestId: generate(), signature }
}

export interface DirectSendStateFields {
  sending: boolean
  sent?: boolean
  error?: string
  partial?: boolean
  uncertain?: boolean
  requestId?: string
  requestSignature?: string
}

/**
 * Clears transient sent/error feedback after an edit while preserving the
 * partial flag and request identity; whether sending stays blocked is decided
 * by the normalized signature, not by clearing state.
 */
export function clearDirectSendFeedback<T extends DirectSendStateFields>(state: T): T {
  return { ...state, sending: false, sent: undefined, error: undefined }
}

/** A partial multi-card failure blocks resending the unmodified draft. */
export function directSendBlockedByPartial(
  state: { partial?: boolean; requestSignature?: string } | undefined,
  signature: string
): boolean {
  return state?.partial === true && state.requestSignature === signature
}

/** An uncertain outcome also blocks resending the same normalized draft. */
export function directSendBlockedByUncertain(
  state: { uncertain?: boolean; requestSignature?: string } | undefined,
  signature: string
): boolean {
  return state?.uncertain === true && state.requestSignature === signature
}

export function directSendBlockedByRetryGuard(
  state: { partial?: boolean; uncertain?: boolean; requestSignature?: string } | undefined,
  signature: string
): boolean {
  return (
    (state?.partial === true || state?.uncertain === true) &&
    state.requestSignature === signature
  )
}

export interface DirectSendProfileMemory {
  drafts: Record<string, string>
  /** Per binding, then per normalized direct-send signature. */
  states: Record<string, Record<string, DirectSendStateFields>>
}

/**
 * Keeps drafts and per-draft send guards across tab unmounts and app switches.
 * The profile id is the isolation boundary; no draft is shared between apps.
 */
export class DirectSendDraftStore {
  private readonly profiles = new Map<string, DirectSendProfileMemory>()

  private profile(profileId: string): DirectSendProfileMemory {
    let profile = this.profiles.get(profileId)
    if (!profile) {
      profile = { drafts: {}, states: {} }
      this.profiles.set(profileId, profile)
    }
    return profile
  }

  drafts(profileId: string): Record<string, string> {
    const drafts = this.profiles.get(profileId)?.drafts
    return drafts ? { ...drafts } : {}
  }

  states(profileId: string): Record<string, Record<string, DirectSendStateFields>> {
    const source = this.profiles.get(profileId)?.states ?? {}
    return Object.fromEntries(
      Object.entries(source).map(([key, bySignature]) => [
        key,
        Object.fromEntries(
          Object.entries(bySignature).map(([signature, state]) => [signature, { ...state }])
        )
      ])
    )
  }

  setDraft(profileId: string, key: string, value: string): void {
    const profile = this.profile(profileId)
    if (value === '') delete profile.drafts[key]
    else profile.drafts[key] = value
  }

  setState(
    profileId: string,
    key: string,
    signature: string,
    state: DirectSendStateFields
  ): void {
    const profile = this.profile(profileId)
    profile.states[key] ??= {}
    profile.states[key][signature] = { ...state }
  }

  retain(profileIds: Iterable<string>): void {
    const keep = new Set(profileIds)
    for (const profileId of this.profiles.keys()) {
      if (!keep.has(profileId)) this.profiles.delete(profileId)
    }
  }
}

export const directSendDraftStore = new DirectSendDraftStore()
