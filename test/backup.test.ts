import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BACKUP_SCHEMA_VERSION,
  exportBackup,
  MAX_BACKUP_BYTES,
  mergeBackupIntoProfiles,
  parseBackup,
  serializeBackup
} from '../src/backup'
import { emptyAppProfile, MAX_APPS, type AppProfileConfig } from '../src/config'

function profile(id: string, appId: string, overrides: Partial<AppProfileConfig> = {}): AppProfileConfig {
  return {
    ...emptyAppProfile(id, `App ${id}`),
    appId,
    botName: `Bot ${id}`,
    dmAllowlist: [`ou_${id}`],
    ...overrides
  }
}

function payload(apps: unknown[]): string {
  return JSON.stringify({
    schemaVersion: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    apps
  })
}

test('an export never contains secrets, secret flags, refused history or mappings', () => {
  const app = profile('default', 'cli_1') as AppProfileConfig & Record<string, unknown>
  // A hostile runtime object: export must still copy only the whitelist.
  app.appSecret = 'must-not-leak'
  app.hasSecret = true
  app.refusedHistory = [{ kind: 'dm', id: 'ou_x' }]
  app.mappings = { chat: { orcaChatId: 'x' } }

  const result = exportBackup([app], Date.UTC(2026, 0, 1))
  assert.equal(result.schemaVersion, BACKUP_SCHEMA_VERSION)
  assert.equal(result.exportedAt, '2026-01-01T00:00:00.000Z')
  const json = serializeBackup(result)
  for (const forbidden of ['appSecret', 'hasSecret', 'refusedHistory', 'mappings', 'must-not-leak']) {
    assert.equal(json.includes(forbidden), false, `export leaked ${forbidden}`)
  }
  assert.equal(result.apps[0].appId, 'cli_1')
  assert.deepEqual(result.apps[0].dmAllowlist, ['ou_default'])
})

test('file transfer is exported, and pairing state is never exported or imported', () => {
  const app = profile('default', 'cli_1', { fileTransferEnabled: false }) as AppProfileConfig &
    Record<string, unknown>
  app.pairing = { code: '123456' }
  app.pairingCode = '654321'
  const result = exportBackup([app], Date.UTC(2026, 0, 1))
  assert.equal(result.apps[0].fileTransferEnabled, false)
  const json = serializeBackup(result)
  assert.equal(json.includes('pairing'), false)
  assert.equal(json.includes('123456'), false)
  assert.equal(json.includes('654321'), false)

  const exported = parseBackup(payload([{ appId: 'cli_1', fileTransferEnabled: false }]))
  assert.equal(exported.ok, true)
  if (exported.ok) assert.equal(exported.apps[0].fileTransferEnabled, false)

  for (const field of ['pairing', 'pairingCode']) {
    const parsed = parseBackup(payload([{ appId: 'cli_1', [field]: { code: '1' } }]))
    assert.equal(parsed.ok, false)
    assert.match((parsed as { error: string }).error, /敏感字段/)
  }
})

test('the parser rejects unknown and secret-looking fields instead of importing them', () => {
  const unknown = parseBackup(payload([{ appId: 'cli_1', extra: true }]))
  assert.equal(unknown.ok, false)
  assert.match((unknown as { error: string }).error, /不支持的字段：extra/)

  const secret = parseBackup(payload([{ appId: 'cli_1', appSecret: 'x' }]))
  assert.equal(secret.ok, false)
  assert.match((secret as { error: string }).error, /敏感字段 appSecret/)

  const topLevel = parseBackup(
    JSON.stringify({ schemaVersion: 1, exportedAt: 'x', apps: [], mappings: {} })
  )
  assert.equal(topLevel.ok, false)
  assert.match((topLevel as { error: string }).error, /敏感字段 mappings/)
})

test('oversized backups are rejected before parsing', () => {
  const huge = 'x'.repeat(MAX_BACKUP_BYTES + 1)
  const result = parseBackup(huge)
  assert.equal(result.ok, false)
  assert.match((result as { error: string }).error, /256 KB/)
  // A large but valid payload just under the limit still parses.
  const padding = 'y'.repeat(MAX_BACKUP_BYTES - 512)
  const valid = parseBackup(payload([{ appId: 'cli_1', name: padding }]))
  assert.equal(valid.ok, true)
})

test('the schema version, shape and app count are validated strictly', () => {
  assert.equal(parseBackup('').ok, false)
  assert.equal(parseBackup('not json').ok, false)
  assert.equal(parseBackup('[]').ok, false)

  const wrongVersion = parseBackup(
    JSON.stringify({ schemaVersion: 2, exportedAt: 'x', apps: [{ appId: 'cli_1' }] })
  )
  assert.equal(wrongVersion.ok, false)
  assert.match((wrongVersion as { error: string }).error, /schemaVersion 1/)

  const missingApps = parseBackup(
    JSON.stringify({ schemaVersion: 1, exportedAt: 'x' })
  )
  assert.equal(missingApps.ok, false)

  const empty = parseBackup(payload([]))
  assert.equal(empty.ok, false)

  const tooMany = parseBackup(
    payload(Array.from({ length: MAX_APPS + 1 }, (_, index) => ({ appId: `cli_${index}` })))
  )
  assert.equal(tooMany.ok, false)
  assert.match((tooMany as { error: string }).error, /超过上限/)

  const badApp = parseBackup(payload([42]))
  assert.equal(badApp.ok, false)
  assert.match((badApp as { error: string }).error, /第 1 个应用配置无效/)
})

test('invalid ids and duplicate non-empty App IDs are rejected', () => {
  const badId = parseBackup(payload([{ id: 'bad id', appId: 'cli_1' }]))
  assert.equal(badId.ok, false)
  assert.match((badId as { error: string }).error, /id 无效/)

  const duplicate = parseBackup(
    payload([
      { appId: 'cli_same', name: 'A' },
      { appId: 'cli_same', name: 'B' }
    ])
  )
  assert.equal(duplicate.ok, false)
  assert.match((duplicate as { error: string }).error, /重复的 App ID/)

  const duplicateId = parseBackup(
    payload([
      { id: 'app_one', appId: 'cli_1' },
      { id: 'app_one', appId: 'cli_2' }
    ])
  )
  assert.equal(duplicateId.ok, false)
  assert.match((duplicateId as { error: string }).error, /重复的应用 id/)
})

test('a valid backup parses into normalized config without a secret', () => {
  const result = parseBackup(
    payload([
      {
        appId: ' cli_1 ',
        name: 'Named',
        domain: 'lark',
        dmAllowlist: ['ou_a', 'ou_a'],
        groupsEnabled: true,
        groupAllowlist: ['oc_a'],
        groupSenderAllowlist: 'ou_member',
        onItReaction: false,
        showProgress: true,
        replyTimeoutMinutes: 99
      }
    ])
  )
  assert.equal(result.ok, true)
  if (!result.ok) return
  const app = result.apps[0]
  assert.equal(app.appId, 'cli_1')
  assert.equal(app.name, 'Named')
  assert.equal(app.domain, 'lark')
  assert.deepEqual(app.dmAllowlist, ['ou_a'])
  assert.deepEqual(app.groupSenderAllowlist, ['ou_member'])
  assert.equal(app.onItReaction, false)
  assert.equal(app.showProgress, true)
  assert.equal(app.replyTimeoutMinutes, 60)
  assert.equal(Object.hasOwn(app, 'appSecret'), false)
  assert.equal(Object.hasOwn(app, 'hasSecret'), false)
})

test('merge keeps the local id so a matched profile keeps its keychain entry', () => {
  const local = [profile('default', 'cli_1'), profile('app_two', 'cli_2')]
  const parsed = parseBackup(
    payload([
      {
        id: 'app_imported',
        name: 'Renamed',
        appId: 'cli_1',
        dmAllowlist: ['ou_new']
      },
      { appId: 'cli_new', name: 'Brand New' }
    ])
  )
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return

  const merged = mergeBackupIntoProfiles(local, parsed.apps, () => 'app_generated')
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.deepEqual(merged.updated, ['Renamed'])
  assert.deepEqual(merged.added, ['Brand New'])
  assert.equal(merged.apps.length, 3)

  const updated = merged.apps.find((app) => app.appId === 'cli_1')!
  // The id (and therefore the secret key) is unchanged, even though the
  // backup carried a different one.
  assert.equal(updated.id, 'default')
  assert.equal(updated.name, 'Renamed')
  assert.deepEqual(updated.dmAllowlist, ['ou_new'])
  // The unmatched local profile survives untouched.
  assert.equal(merged.apps.some((app) => app.id === 'app_two'), true)
  // A new profile is disconnected by definition: no secret is in the config.
  const added = merged.apps.find((app) => app.appId === 'cli_new')!
  assert.equal(added.id, 'app_generated')
})

test('merge matches by id when the backup has no App ID and never erases one', () => {
  const local = [profile('default', 'cli_1')]
  const parsed = parseBackup(payload([{ id: 'default', name: 'By Id', appId: '' }]))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const merged = mergeBackupIntoProfiles(local, parsed.apps, () => 'app_generated')
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.equal(merged.apps.length, 1)
  assert.equal(merged.apps[0].id, 'default')
  assert.equal(merged.apps[0].appId, 'cli_1')
  assert.equal(merged.apps[0].name, 'By Id')
})

test('merge keeps the local name when the imported record omits one', () => {
  const local = [profile('default', 'cli_1', { name: 'Local Name' })]
  const parsed = parseBackup(payload([{ appId: 'cli_1', dmAllowlist: ['ou_updated'] }]))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(Object.hasOwn(parsed.apps[0], 'name'), false)

  const merged = mergeBackupIntoProfiles(local, parsed.apps, () => 'app_generated')
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.equal(merged.apps[0].name, 'Local Name')
  assert.deepEqual(merged.updated, ['Local Name'])
  assert.deepEqual(merged.apps[0].dmAllowlist, ['ou_updated'])
})

test('two imported records never rewrite the same local profile index', () => {
  const local = [profile('default', 'cli_1')]
  const parsed = parseBackup(
    payload([
      { appId: 'cli_1', name: 'By App ID' },
      { id: 'default', appId: '', name: 'By Id' }
    ])
  )
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return

  const merged = mergeBackupIntoProfiles(local, parsed.apps, () => 'app_generated')
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  // The first record updates the matched profile; the second cannot match the
  // same index again, so it becomes its own profile instead of overwriting it.
  assert.equal(merged.apps.length, 2)
  const matched = merged.apps.find((app) => app.id === 'default')!
  assert.equal(matched.appId, 'cli_1')
  assert.equal(matched.name, 'By App ID')
  const added = merged.apps.find((app) => app.id === 'app_generated')!
  assert.equal(added.name, 'By Id')
})

test('merge rejects a result that would duplicate an App ID', () => {
  // A record matched by id (empty App ID keeps the local one) followed by a
  // record matched by App ID would otherwise produce two cli_1 profiles.
  const local = [profile('default', 'cli_1')]
  const parsed = parseBackup(
    payload([
      { id: 'default', appId: '', name: 'By Id' },
      { appId: 'cli_1', name: 'By App ID' }
    ])
  )
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return

  const merged = mergeBackupIntoProfiles(local, parsed.apps, () => 'app_generated')
  assert.equal(merged.ok, false)
  assert.match((merged as { error: string }).error, /重复的 App ID/)
})

test('merge refuses to exceed MAX_APPS', () => {
  const local = Array.from({ length: MAX_APPS }, (_, index) => profile(`app_${index}`, `cli_${index}`))
  const parsed = parseBackup(payload([{ appId: 'cli_extra' }]))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const merged = mergeBackupIntoProfiles(local, parsed.apps, () => 'app_generated')
  assert.equal(merged.ok, false)
  assert.match((merged as { error: string }).error, /超过上限/)
})

test('async push and item card switches are exported, imported and default on', () => {
  const exported = exportBackup(
    [profile('default', 'cli_1', { asyncPushEnabled: false, itemCardsEnabled: false })],
    Date.UTC(2026, 0, 1)
  )
  assert.equal(exported.apps[0].asyncPushEnabled, false)
  assert.equal(exported.apps[0].itemCardsEnabled, false)

  const parsed = parseBackup(
    payload([{ appId: 'cli_1', asyncPushEnabled: false, itemCardsEnabled: false }])
  )
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.apps[0].asyncPushEnabled, false)
  assert.equal(parsed.apps[0].itemCardsEnabled, false)

  // An older backup without the switches imports with both features enabled.
  const legacy = parseBackup(payload([{ appId: 'cli_1' }]))
  assert.equal(legacy.ok, true)
  if (!legacy.ok) return
  assert.equal(legacy.apps[0].asyncPushEnabled, true)
  assert.equal(legacy.apps[0].itemCardsEnabled, true)
})

test('doc reading survives an export/import round-trip and defaults on', () => {
  const exported = exportBackup(
    [profile('default', 'cli_1', { docReadingEnabled: false })],
    Date.UTC(2026, 0, 1)
  )
  assert.equal(exported.apps[0].docReadingEnabled, false)

  const parsed = parseBackup(serializeBackup(exported))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.apps[0].docReadingEnabled, false)

  const merged = mergeBackupIntoProfiles(
    [profile('default', 'cli_1', { docReadingEnabled: true })],
    parsed.apps,
    () => 'app_generated'
  )
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.equal(merged.apps[0].docReadingEnabled, false)

  // An older backup without the field imports with document reading on.
  const legacy = parseBackup(payload([{ appId: 'cli_2' }]))
  assert.equal(legacy.ok, true)
  if (!legacy.ok) return
  assert.equal(legacy.apps[0].docReadingEnabled, true)
})

test('streamingReplyEnabled and replyCardMetaFooter survive backup round-trip with safe legacy defaults', () => {
  const exported = exportBackup(
    [profile('default', 'cli_1', { streamingReplyEnabled: false, replyCardMetaFooter: true })],
    Date.UTC(2026, 0, 1)
  )
  assert.equal(exported.apps[0].streamingReplyEnabled, false)
  assert.equal(exported.apps[0].replyCardMetaFooter, true)

  const parsed = parseBackup(serializeBackup(exported))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.apps[0].streamingReplyEnabled, false)
  assert.equal(parsed.apps[0].replyCardMetaFooter, true)

  const merged = mergeBackupIntoProfiles(
    [profile('default', 'cli_1', { streamingReplyEnabled: true, replyCardMetaFooter: false })],
    parsed.apps,
    () => 'app_generated'
  )
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.equal(merged.apps[0].streamingReplyEnabled, false)
  assert.equal(merged.apps[0].replyCardMetaFooter, true)

  const legacy = parseBackup(payload([{ appId: 'cli_legacy' }]))
  assert.equal(legacy.ok, true)
  if (!legacy.ok) return
  assert.equal(legacy.apps[0].streamingReplyEnabled, true)
  assert.equal(legacy.apps[0].replyCardMetaFooter, false)
})

test('group thread mode and image transfer survive an export/import round-trip', () => {
  const exported = exportBackup(
    [profile('default', 'cli_1', { groupThreadMode: true, imageTransferEnabled: false })],
    Date.UTC(2026, 0, 1)
  )
  assert.equal(exported.apps[0].groupThreadMode, true)
  assert.equal(exported.apps[0].imageTransferEnabled, false)

  const parsed = parseBackup(serializeBackup(exported))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.apps[0].groupThreadMode, true)
  assert.equal(parsed.apps[0].imageTransferEnabled, false)

  const merged = mergeBackupIntoProfiles(
    [profile('default', 'cli_1')],
    parsed.apps,
    () => 'app_generated'
  )
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.equal(merged.apps[0].groupThreadMode, true)
  assert.equal(merged.apps[0].imageTransferEnabled, false)

  // An older backup without either field imports with the new defaults.
  const legacy = parseBackup(payload([{ appId: 'cli_2' }]))
  assert.equal(legacy.ok, true)
  if (!legacy.ok) return
  assert.equal(legacy.apps[0].groupThreadMode, false)
  assert.equal(legacy.apps[0].imageTransferEnabled, true)
})

test('the reply reading mode survives an export/import round-trip', () => {
  const exported = exportBackup(
    [profile('default', 'cli_1', { replyCardMode: 'expanded' })],
    Date.UTC(2026, 0, 1)
  )
  assert.equal(exported.apps[0].replyCardMode, 'expanded')

  const parsed = parseBackup(serializeBackup(exported))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.apps[0].replyCardMode, 'expanded')

  const merged = mergeBackupIntoProfiles(
    [profile('default', 'cli_1')],
    parsed.apps,
    () => 'app_generated'
  )
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.equal(merged.apps[0].replyCardMode, 'expanded')

  // An older backup without the field imports with the recommended default.
  const legacy = parseBackup(payload([{ appId: 'cli_2' }]))
  assert.equal(legacy.ok, true)
  if (!legacy.ok) return
  assert.equal(legacy.apps[0].replyCardMode, 'smart')

  // A damaged value is normalized instead of failing the whole import.
  const damaged = parseBackup(payload([{ appId: 'cli_3', replyCardMode: 'wide' }]))
  assert.equal(damaged.ok, true)
  if (!damaged.ok) return
  assert.equal(damaged.apps[0].replyCardMode, 'smart')
})

test('recent group context settings survive an export/import round-trip', () => {
  const exported = exportBackup(
    [
      profile('default', 'cli_1', {
        groupRecentContextMessages: 8,
        groupRecentContextOverrides: ['oc_group=3', 'oc_off=0'],
        groupContextMode: 'window'
      })
    ],
    Date.UTC(2026, 0, 1)
  )
  assert.equal(exported.apps[0].groupRecentContextMessages, 8)
  assert.deepEqual(exported.apps[0].groupRecentContextOverrides, ['oc_group=3', 'oc_off=0'])
  assert.equal(exported.apps[0].groupContextMode, 'window')

  const parsed = parseBackup(serializeBackup(exported))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.apps[0].groupRecentContextMessages, 8)
  assert.deepEqual(parsed.apps[0].groupRecentContextOverrides, ['oc_group=3', 'oc_off=0'])
  assert.equal(parsed.apps[0].groupContextMode, 'window')

  const merged = mergeBackupIntoProfiles(
    [profile('default', 'cli_1')],
    parsed.apps,
    () => 'app_generated'
  )
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.equal(merged.apps[0].groupRecentContextMessages, 8)
  assert.deepEqual(merged.apps[0].groupRecentContextOverrides, ['oc_group=3', 'oc_off=0'])
  assert.equal(merged.apps[0].groupContextMode, 'window')

  // An older backup imports with the feature off and no overrides.
  const legacy = parseBackup(payload([{ appId: 'cli_2' }]))
  assert.equal(legacy.ok, true)
  if (!legacy.ok) return
  assert.equal(legacy.apps[0].groupRecentContextMessages, 0)
  assert.deepEqual(legacy.apps[0].groupRecentContextOverrides, [])
  assert.equal(legacy.apps[0].groupContextMode, 'incremental')

  // Damaged values are normalized rather than failing the whole import.
  const damaged = parseBackup(
    payload([
      {
        appId: 'cli_3',
        groupRecentContextMessages: 999,
        groupRecentContextOverrides: ['oc_group=abc', 'oc_group=4']
      }
    ])
  )
  assert.equal(damaged.ok, true)
  if (!damaged.ok) return
  assert.equal(damaged.apps[0].groupRecentContextMessages, 50)
  assert.deepEqual(damaged.apps[0].groupRecentContextOverrides, ['oc_group=4'])
  assert.equal(damaged.apps[0].groupContextMode, 'incremental')

  const damagedMode = parseBackup(payload([{ appId: 'cli_4', groupContextMode: 'bogus' }]))
  assert.equal(damagedMode.ok, true)
  if (!damagedMode.ok) return
  assert.equal(damagedMode.apps[0].groupContextMode, 'incremental')
})

test('local pushed-item history is never exported or accepted from a backup', () => {
  const app = profile('default', 'cli_1') as AppProfileConfig & Record<string, unknown>
  app.pushedItems = ['42:e9']
  const json = serializeBackup(exportBackup([app], Date.UTC(2026, 0, 1)))
  assert.equal(json.includes('pushedItems'), false)
  assert.equal(json.includes('42:e9'), false)

  const nested = parseBackup(payload([{ appId: 'cli_1', pushedItems: ['42:e9'] }]))
  assert.equal(nested.ok, false)
  assert.match((nested as { error: string }).error, /敏感字段 pushedItems/)

  const topLevel = parseBackup(
    JSON.stringify({ schemaVersion: 1, exportedAt: 'x', apps: [{ appId: 'cli_1' }], pushedItems: [] })
  )
  assert.equal(topLevel.ok, false)
  assert.match((topLevel as { error: string }).error, /敏感字段 pushedItems/)
})

test('an imported display name is stripped of control characters and capped at 80', () => {
  const result = parseBackup(
    payload([
      { appId: 'cli_1', name: `  Bad\u0000\u0007Name  ` },
      { appId: 'cli_2', name: 'N'.repeat(200) }
    ])
  )
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.apps[0].name, 'Bad Name')
  const second = result.apps[1]!
  assert.equal(second.name!.length, 80)
  assert.equal(second.name, 'N'.repeat(80))
})

test('async notice and reply title settings are exported and round-trip through a backup', () => {
  const app = profile('default', 'cli_1', {
    asyncWaitNoticeDm: '私聊等待提示',
    asyncWaitNoticeGroup: '群聊等待提示\n第二行',
    asyncReplyTitleMode: 'custom',
    asyncReplyTitleCustom: '结果来自 {bot}'
  })
  const exported = exportBackup([app], Date.UTC(2026, 0, 1))
  const out = exported.apps[0]
  assert.equal(out.asyncWaitNoticeDm, '私聊等待提示')
  assert.equal(out.asyncWaitNoticeGroup, '群聊等待提示\n第二行')
  assert.equal(out.asyncReplyTitleMode, 'custom')
  assert.equal(out.asyncReplyTitleCustom, '结果来自 {bot}')

  const parsed = parseBackup(serializeBackup(exported))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.apps[0].asyncWaitNoticeDm, '私聊等待提示')
  assert.equal(parsed.apps[0].asyncWaitNoticeGroup, '群聊等待提示\n第二行')
  assert.equal(parsed.apps[0].asyncReplyTitleMode, 'custom')
  assert.equal(parsed.apps[0].asyncReplyTitleCustom, '结果来自 {bot}')

  const merged = mergeBackupIntoProfiles([], parsed.apps)
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.equal(merged.apps[0].asyncWaitNoticeDm, '私聊等待提示')
  assert.equal(merged.apps[0].asyncWaitNoticeGroup, '群聊等待提示\n第二行')
  assert.equal(merged.apps[0].asyncReplyTitleMode, 'custom')
  assert.equal(merged.apps[0].asyncReplyTitleCustom, '结果来自 {bot}')
})

test('imported async notice and title fields are normalized from hostile input', () => {
  const dirtyNotice = `  ${'n'.repeat(400)} \u0000\u202E`
  const dirtyTitle = `  {bot}\r\n\t完成 ${'t'.repeat(200)}  `
  const result = parseBackup(
    payload([
      {
        appId: 'cli_1',
        asyncWaitNoticeDm: dirtyNotice,
        asyncWaitNoticeGroup: ' line1\r\nline2 ',
        asyncReplyTitleMode: 'bogus',
        asyncReplyTitleCustom: dirtyTitle
      }
    ])
  )
  assert.equal(result.ok, true)
  if (!result.ok) return
  const app = result.apps[0]
  assert.equal(app.asyncWaitNoticeDm.length, 300)
  assert.equal(app.asyncWaitNoticeDm.includes('\u0000'), false)
  assert.equal(app.asyncWaitNoticeDm.includes('\u202E'), false)
  assert.equal(app.asyncWaitNoticeGroup, 'line1\nline2')
  assert.equal(app.asyncReplyTitleMode, 'default')
  assert.equal(app.asyncReplyTitleCustom.startsWith('{bot} 完成 t'), true)
  assert.equal(app.asyncReplyTitleCustom.length, 120)
})

test('an older backup without the async notice/title fields imports with defaults', () => {
  const legacy = parseBackup(
    payload([
      {
        id: 'app_old',
        appId: 'cli_old',
        name: 'Legacy',
        botName: 'OldBot',
        asyncPushEnabled: true,
        replyCardMode: 'classic'
      }
    ])
  )
  assert.equal(legacy.ok, true)
  if (!legacy.ok) return
  const app = legacy.apps[0]
  assert.equal(app.appId, 'cli_old')
  assert.equal(app.botName, 'OldBot')
  assert.equal(app.replyCardMode, 'classic')
  assert.equal(app.asyncWaitNoticeDm, '')
  assert.equal(app.asyncWaitNoticeGroup, '')
  assert.equal(app.asyncReplyTitleMode, 'default')
  assert.equal(app.asyncReplyTitleCustom, '')
  const merged = mergeBackupIntoProfiles([profile('default', 'cli_other')], legacy.apps)
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  const imported = merged.apps.find((item) => item.appId === 'cli_old')
  assert.ok(imported)
  assert.equal(imported.asyncWaitNoticeDm, '')
  assert.equal(imported.asyncWaitNoticeGroup, '')
  assert.equal(imported.asyncReplyTitleMode, 'default')
  assert.equal(imported.asyncReplyTitleCustom, '')
})

test('the async fields do not widen the backup field whitelist', () => {
  for (const field of ['asyncWaitNotice', 'asyncReplyTitle', 'asyncReplyHeader']) {
    const result = parseBackup(payload([{ appId: 'cli_1', [field]: 'x' }]))
    assert.equal(result.ok, false)
    assert.match((result as { error: string }).error, /不支持的字段/)
  }
})

test('open-run recovery metadata and delivered refs are never exported or accepted from a backup', () => {
  const app = profile('default', 'cli_1') as AppProfileConfig & Record<string, unknown>
  app.openRuns = [{ key: 'oc_dm_1', handoffRef: 'SECRET-REF' }]
  app.deliveredRefs = [{ ref: 'SECRET-DELIVERED', messageId: 'm1' }]
  const result = exportBackup([app], Date.UTC(2026, 0, 1))
  const json = serializeBackup(result)
  for (const forbidden of ['openRuns', 'deliveredRefs', 'SECRET-REF', 'SECRET-DELIVERED']) {
    assert.equal(json.includes(forbidden), false, `export leaked ${forbidden}`)
  }
  for (const field of ['openRuns', 'deliveredRefs']) {
    const nested = parseBackup(payload([{ appId: 'cli_1', [field]: [{ key: 'k' }] }]))
    assert.equal(nested.ok, false)
    assert.match((nested as { error: string }).error, new RegExp(`敏感字段 ${field}`))
    const topLevel = parseBackup(
      JSON.stringify({ schemaVersion: 1, exportedAt: 'x', apps: [], [field]: [] })
    )
    assert.equal(topLevel.ok, false)
    assert.match((topLevel as { error: string }).error, new RegExp(`敏感字段 ${field}`))
  }
})

test('decision card metadata is local state and never exported or accepted from a backup', () => {
  const app = profile('default', 'cli_1') as AppProfileConfig & Record<string, unknown>
  app.decisionCards = {
    om_card: {
      itemNumber: 42,
      botName: 'TestBot',
      chatId: 'chat-1',
      askEventId: 'e9',
      title: 'Decision',
      createdAt: 1
    }
  }
  const json = serializeBackup(exportBackup([app], Date.UTC(2026, 0, 1)))
  assert.equal(json.includes('decisionCards'), false)
  assert.equal(json.includes('om_card'), false)
  assert.equal(json.includes('Decision'), false)

  const nested = parseBackup(payload([{ appId: 'cli_1', decisionCards: { om_card: {} } }]))
  assert.equal(nested.ok, false)
  assert.match((nested as { error: string }).error, /敏感字段 decisionCards/)

  const topLevel = parseBackup(
    JSON.stringify({ schemaVersion: 1, exportedAt: 'x', apps: [{ appId: 'cli_1' }], decisionCards: {} })
  )
  assert.equal(topLevel.ok, false)
  assert.match((topLevel as { error: string }).error, /敏感字段 decisionCards/)
})


test('needs-you presence and urgent settings survive an export/import round-trip', () => {
  const exported = exportBackup(
    [
      profile('default', 'cli_1', {
        needsYouHoldWhenActive: true,
        needsYouIdleMinutes: 12,
        needsYouHoldMaxMinutes: 25,
        needsYouUrgentMode: 'on-timeout',
        needsYouUrgentAfterMinutes: 7
      })
    ],
    Date.UTC(2026, 0, 1)
  )
  assert.equal(exported.apps[0].needsYouHoldWhenActive, true)
  assert.equal(exported.apps[0].needsYouIdleMinutes, 12)
  assert.equal(exported.apps[0].needsYouHoldMaxMinutes, 25)
  assert.equal(exported.apps[0].needsYouUrgentMode, 'on-timeout')
  assert.equal(exported.apps[0].needsYouUrgentAfterMinutes, 7)

  const parsed = parseBackup(serializeBackup(exported))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(parsed.apps[0].needsYouHoldWhenActive, true)
  assert.equal(parsed.apps[0].needsYouIdleMinutes, 12)
  assert.equal(parsed.apps[0].needsYouHoldMaxMinutes, 25)
  assert.equal(parsed.apps[0].needsYouUrgentMode, 'on-timeout')
  assert.equal(parsed.apps[0].needsYouUrgentAfterMinutes, 7)

  const merged = mergeBackupIntoProfiles(
    [profile('default', 'cli_1')],
    parsed.apps,
    () => 'app_generated'
  )
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.equal(merged.apps[0].needsYouHoldWhenActive, true)
  assert.equal(merged.apps[0].needsYouUrgentMode, 'on-timeout')

  const legacy = parseBackup(payload([{ appId: 'cli_2' }]))
  assert.equal(legacy.ok, true)
  if (!legacy.ok) return
  assert.equal(legacy.apps[0].needsYouHoldWhenActive, false)
  assert.equal(legacy.apps[0].needsYouIdleMinutes, 5)
  assert.equal(legacy.apps[0].needsYouHoldMaxMinutes, 10)
  assert.equal(legacy.apps[0].needsYouUrgentMode, 'off')
  assert.equal(legacy.apps[0].needsYouUrgentAfterMinutes, 10)
})
