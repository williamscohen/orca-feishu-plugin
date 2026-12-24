// Redacted, config-only export/import.
//
// A backup carries what the owner typed into the panel, and nothing from the
// encrypted secret store: no App Secret, no `hasSecret`, no refused history and
// no Feishu-chat -> Orca-chat mappings. Parsing is strict because the file is
// untrusted input: a bounded size, one schema version, a known field set, a
// bounded app count and the same config normalisation the live worker uses.
import {
  DEFAULT_APP_NAME,
  findDuplicateAppId,
  isValidProfileId,
  MAX_APPS,
  nextProfileId,
  normalizeAppProfile,
  normalizeConfig,
  sanitizeAppName,
  type AppProfileConfig,
  type BridgeConfig
} from './config'

export const BACKUP_SCHEMA_VERSION = 1
/** Parsed input is rejected above this size, before JSON parsing. */
export const MAX_BACKUP_BYTES = 256 * 1024

export interface BackupPayload {
  schemaVersion: typeof BACKUP_SCHEMA_VERSION
  exportedAt: string
  apps: AppProfileConfig[]
}

/** An app as read from a backup: `id` is optional so a hand-written file works. */
export interface ImportedAppConfig extends BridgeConfig {
  id?: string
  name?: string
  enabled: boolean
}

export type BackupParseResult =
  | { ok: true; apps: ImportedAppConfig[] }
  | { ok: false; error: string }

export type BackupMergeResult =
  | { ok: true; apps: AppProfileConfig[]; added: string[]; updated: string[] }
  | { ok: false; error: string }

/** The exact non-secret fields a backup may carry for one app. */
const APP_FIELDS = [
  'id',
  'name',
  'enabled',
  'appId',
  'domain',
  'botName',
  'dmAllowlist',
  'groupsEnabled',
  'groupAllowlist',
  'groupSenderAllowlist',
  'groupReplyMode',
  'groupThreadMode',
  'routableBots',
  'onItReaction',
  'showProgress',
  'replyTimeoutMinutes',
  'asyncPushEnabled',
  'asyncWaitNoticeDm',
  'asyncWaitNoticeGroup',
  'asyncReplyTitleMode',
  'asyncReplyTitleCustom',
  'itemCardsEnabled',
  'imageTransferEnabled',
  'fileTransferEnabled',
  'docReadingEnabled',
  'replyCardMode',
  'streamingReplyEnabled',
  'replyCardMetaFooter',
  'groupRecentContextMessages',
  'groupRecentContextOverrides',
  'groupContextMode',
  'needsYouHoldWhenActive',
  'needsYouIdleMinutes',
  'needsYouHoldMaxMinutes',
  'needsYouUrgentMode',
  'needsYouUrgentAfterMinutes',
  'groupReadOnlyAllowlist',
  'groupThreadSticky'
] as const

const TOP_LEVEL_FIELDS = ['schemaVersion', 'exportedAt', 'apps'] as const

/** Values that must never appear in a backup, in either direction. */
const FORBIDDEN_FIELDS = [
  'appSecret',
  'hasSecret',
  'refusedHistory',
  'mappings',
  // Runtime dedupe history for pushed decision cards: local state, never a
  // portable setting, so neither direction accepts it.
  'pushedItems',
  // Sent decision-card metadata (message ids/titles) stays local profile state.
  'decisionCards',
  // A pairing code lives only in worker memory; it must never round-trip
  // through a backup file.
  'pairing',
  'pairingCode',
  // Restart-recovery metadata and the delivered-reply dedupe ring are local
  // runtime state, never portable settings.
  'openRuns',
  'deliveredRefs',
  // Discovered-group metadata is local runtime state derived from messages;
  // it must never round-trip through a portable backup.
  'discoveredGroups'
] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Copies only the whitelisted, non-secret fields of one profile. */
function exportApp(app: AppProfileConfig): AppProfileConfig {
  return {
    id: app.id,
    name: app.name,
    enabled: app.enabled !== false,
    appId: app.appId,
    domain: app.domain,
    botName: app.botName,
    dmAllowlist: [...app.dmAllowlist],
    groupsEnabled: app.groupsEnabled,
    groupAllowlist: [...app.groupAllowlist],
    groupSenderAllowlist: [...app.groupSenderAllowlist],
    groupReplyMode: app.groupReplyMode,
    groupThreadMode: app.groupThreadMode,
    routableBots: [...app.routableBots],
    onItReaction: app.onItReaction,
    showProgress: app.showProgress,
    replyTimeoutMinutes: app.replyTimeoutMinutes,
    asyncPushEnabled: app.asyncPushEnabled,
    asyncWaitNoticeDm: app.asyncWaitNoticeDm,
    asyncWaitNoticeGroup: app.asyncWaitNoticeGroup,
    asyncReplyTitleMode: app.asyncReplyTitleMode,
    asyncReplyTitleCustom: app.asyncReplyTitleCustom,
    itemCardsEnabled: app.itemCardsEnabled,
    imageTransferEnabled: app.imageTransferEnabled,
    fileTransferEnabled: app.fileTransferEnabled,
    docReadingEnabled: app.docReadingEnabled,
    replyCardMode: app.replyCardMode,
    streamingReplyEnabled: app.streamingReplyEnabled,
    replyCardMetaFooter: app.replyCardMetaFooter,
    groupRecentContextMessages: app.groupRecentContextMessages,
    groupRecentContextOverrides: [...app.groupRecentContextOverrides],
    groupContextMode: app.groupContextMode ?? 'incremental',
    needsYouHoldWhenActive: app.needsYouHoldWhenActive === true,
    needsYouIdleMinutes: app.needsYouIdleMinutes ?? 5,
    needsYouHoldMaxMinutes: app.needsYouHoldMaxMinutes ?? 10,
    needsYouUrgentMode: app.needsYouUrgentMode ?? 'off',
    needsYouUrgentAfterMinutes: app.needsYouUrgentAfterMinutes ?? 10,
    groupReadOnlyAllowlist: [...(app.groupReadOnlyAllowlist ?? [])],
    groupThreadSticky: app.groupThreadSticky === true
  }
}

/** The redacted payload; secrets and runtime state are excluded by construction. */
export function exportBackup(apps: readonly AppProfileConfig[], now = Date.now()): BackupPayload {
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date(now).toISOString(),
    apps: apps.map(exportApp)
  }
}

/** Serialised with two-space indentation so a person can inspect it. */
export function serializeBackup(payload: BackupPayload): string {
  return JSON.stringify(payload, null, 2)
}

/**
 * Strictly parses untrusted JSON. Rejects oversized input, an unknown schema
 * version, unknown or secret-looking fields, more than MAX_APPS apps, duplicate
 * non-empty App IDs and non-object app entries. Field values are then passed
 * through the worker's own normaliser.
 */
export function parseBackup(text: unknown): BackupParseResult {
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: false, error: '请粘贴或选择一个备份 JSON 文件。' }
  }
  if (new TextEncoder().encode(text).byteLength > MAX_BACKUP_BYTES) {
    return { ok: false, error: '备份文件过大（超过 256 KB）。' }
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: '备份不是有效的 JSON。' }
  }
  if (!isRecord(raw)) return { ok: false, error: '备份格式无效：顶层必须是对象。' }

  for (const key of Object.keys(raw)) {
    if ((TOP_LEVEL_FIELDS as readonly string[]).includes(key)) continue
    if ((FORBIDDEN_FIELDS as readonly string[]).includes(key)) {
      return { ok: false, error: `备份包含敏感字段 ${key}，已拒绝导入。` }
    }
    return { ok: false, error: `备份包含不支持的字段：${key}。` }
  }

  if (raw.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: '不支持的备份版本（需要 schemaVersion 1）。' }
  }
  if (typeof raw.exportedAt !== 'string' || raw.exportedAt.trim() === '') {
    return { ok: false, error: '备份缺少 exportedAt。' }
  }
  if (!Array.isArray(raw.apps)) {
    return { ok: false, error: '备份缺少 apps 列表。' }
  }
  if (raw.apps.length === 0) {
    return { ok: false, error: '备份中没有应用配置。' }
  }
  if (raw.apps.length > MAX_APPS) {
    return { ok: false, error: `备份中的应用数量超过上限（最多 ${MAX_APPS} 个）。` }
  }

  const apps: ImportedAppConfig[] = []
  const ids = new Set<string>()
  for (const [index, item] of raw.apps.entries()) {
    if (!isRecord(item)) {
      return { ok: false, error: `第 ${index + 1} 个应用配置无效：必须是对象。` }
    }
    for (const key of Object.keys(item)) {
      if ((FORBIDDEN_FIELDS as readonly string[]).includes(key)) {
        return { ok: false, error: `备份包含敏感字段 ${key}，已拒绝导入。` }
      }
      if (!(APP_FIELDS as readonly string[]).includes(key)) {
        return { ok: false, error: `备份包含不支持的字段：${key}。` }
      }
    }
    if (item.id !== undefined && !isValidProfileId(item.id)) {
      return { ok: false, error: `第 ${index + 1} 个应用的 id 无效。` }
    }
    if (isValidProfileId(item.id)) {
      if (ids.has(item.id)) {
        return { ok: false, error: `备份中存在重复的应用 id：${item.id}。` }
      }
      ids.add(item.id)
    }
    if (item.name !== undefined && typeof item.name !== 'string') {
      return { ok: false, error: `第 ${index + 1} 个应用的 name 无效。` }
    }
    if (item.enabled !== undefined && typeof item.enabled !== 'boolean') {
      return { ok: false, error: `第 ${index + 1} 个应用的 enabled 无效。` }
    }
    if (item.appId !== undefined && typeof item.appId !== 'string') {
      return { ok: false, error: `第 ${index + 1} 个应用的 appId 无效。` }
    }

    const config = normalizeConfig(item)
    apps.push({
      ...config,
      ...(isValidProfileId(item.id) ? { id: item.id } : {}),
      ...(sanitizeAppName(item.name) ? { name: sanitizeAppName(item.name) } : {}),
      enabled: item.enabled !== false
    })
  }

  const duplicate = findDuplicateAppId(apps)
  if (duplicate) {
    return { ok: false, error: `备份中存在重复的 App ID：${duplicate}。` }
  }
  return { ok: true, apps }
}

function uniqueProfileId(used: Set<string>, makeId: () => string): string {
  let id = makeId()
  if (!isValidProfileId(id) || used.has(id)) id = nextProfileId(used)
  let suffix = 1
  while (used.has(id)) {
    id = `app_${`${suffix}`}`.slice(0, 48)
    suffix += 1
  }
  return id
}

/**
 * Merges a parsed backup into the local profiles without touching secrets.
 * A profile is matched by non-empty App ID first, then by id; a matched profile
 * keeps its local id so its keychain entry still resolves. New profiles get a
 * fresh id and stay unconnected until the owner adds a secret.
 */
export function mergeBackupIntoProfiles(
  local: readonly AppProfileConfig[],
  imported: readonly ImportedAppConfig[],
  makeId: () => string = nextProfileId
): BackupMergeResult {
  const apps = local.map((app) => ({
    ...app,
    dmAllowlist: [...app.dmAllowlist],
    groupAllowlist: [...app.groupAllowlist],
    groupSenderAllowlist: [...app.groupSenderAllowlist],
    routableBots: [...app.routableBots],
    groupRecentContextOverrides: [...app.groupRecentContextOverrides],
    groupReadOnlyAllowlist: [...(app.groupReadOnlyAllowlist ?? [])]
  }))
  const used = new Set(apps.map((app) => app.id))
  /** Local indexes already written by an earlier imported record. */
  const claimed = new Set<number>()
  const added: string[] = []
  const updated: string[] = []

  for (const item of imported) {
    const appId = item.appId.trim()
    let index = appId
      ? apps.findIndex(
          (app, at) =>
            !claimed.has(at) && app.appId.trim() !== '' && app.appId.trim() === appId
        )
      : -1
    if (index < 0 && item.id) {
      index = apps.findIndex((app, at) => !claimed.has(at) && app.id === item.id)
    }

    if (index >= 0) {
      // Two imported records (say one matching by id, one by App ID) must never
      // rewrite the same local profile twice.
      claimed.add(index)
      const previous = apps[index]
      const normalized = normalizeAppProfile(item, previous.id)
      const name = trimmed(item.name) ? normalized.name : previous.name
      apps[index] = {
        ...normalized,
        // Keep the local id: the secret key is derived from it.
        id: previous.id,
        // An empty App ID in the backup must not erase the local one.
        appId: appId || previous.appId,
        // A backup without a name keeps the local one instead of renaming the
        // profile to its bot name.
        name
      }
      updated.push(name)
      continue
    }

    const id = item.id && isValidProfileId(item.id) && !used.has(item.id)
      ? item.id
      : uniqueProfileId(used, makeId)
    used.add(id)
    const normalized = normalizeAppProfile(item, id)
    apps.push({ ...normalized, id, name: normalized.name || DEFAULT_APP_NAME })
    claimed.add(apps.length - 1)
    added.push(normalized.name || DEFAULT_APP_NAME)
  }

  if (apps.length > MAX_APPS) {
    return {
      ok: false,
      error: `导入后应用数量为 ${apps.length} 个，超过上限（最多 ${MAX_APPS} 个）。`
    }
  }
  // A backup that changes an App ID onto one that another profile already uses
  // (or two records landing on the same profile) must be rejected as a whole.
  const duplicate = findDuplicateAppId(apps)
  if (duplicate) {
    return { ok: false, error: `导入后存在重复的 App ID：${duplicate}。` }
  }
  return { ok: true, apps, added, updated }
}
