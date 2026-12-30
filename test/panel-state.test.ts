// Pure HTML-panel state: no Preact, no DOM, no Orca test host.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { AppProfileView, QrUpdateEvent } from '../src/protocol'
import {
  appendAllowedId,
  appendRefusedToDraft,
  blankCleanupNotice,
  blankProfileIds,
  buildDiscreteSaveInput,
  buildRefusedSaveInput,
  buildTextSaveInput,
  countDirtyTextKeys,
  clearDirectSendFeedback,
  decideView,
  directSendBlockedByPartial,
  directSendBlockedByRetryGuard,
  directSendBlockedByUncertain,
  directSendSignature,
  DirectSendDraftStore,
  resolveDirectSendRequest,
  dirtyTextKeys,
  DISCRETE_DRAFT_KEYS,
  draftFromConfig,
  draftToInput,
  explicitDmTargetsInText,
  idsToText,
  INITIAL_QR_STATE,
  isBlankProfile,
  isConfigDirty,
  isDiscreteDraftKey,
  isListTextDraftKey,
  isSafeExternalUrl,
  isSafeReleaseUrl,
  isSafeUpgradeUrl,
  isStringTextDraftKey,
  isTextDraftDirty,
  isUnconfiguredProfile,
  mergeConfigIntoDraft,
  mergeGroupIds,
  parseGroupReadOnlyAllowlistText,
  parseGroupRecentContextOverrideText,
  parseIdLines,
  PendingDiscreteTracker,
  RequestGeneration,
  profileById,
  profileLabel,
  qrReducer,
  revertTextDraft,
  rollbackDiscreteDraft,
  saveTargetProfile,
  SaveQueue,
  sessionResponseIsCurrent,
  setupDeleteNeedsOwnerConfirm,
  startSessionRequest,
  statusForProfile,
  TEXT_DRAFT_KEYS,
  withTextDraft,
  type DiscreteDraftKey,
  type QrState
} from '../src/panel/state'
import { redactSecrets } from '../src/redact'
import type { ConfigView, StatusView } from '../src/protocol'

const CONFIG: AppProfileView = {
  id: 'default',
  name: 'Test App',
  enabled: true,
  appId: 'cli_example',
  domain: 'feishu',
  botName: 'TestBot',
  dmAllowlist: ['ou_a', 'ou_b'],
  groupsEnabled: true,
  groupAllowlist: ['oc_a'],
  groupSenderAllowlist: ['ou_group'],
  groupReplyMode: 'in-place',
  groupThreadMode: false,
  routableBots: [],
  onItReaction: true,
  showProgress: false,
  replyTimeoutMinutes: 2,
  asyncPushEnabled: true,
  asyncWaitNoticeDm: '',
  asyncWaitNoticeGroup: '',
  asyncReplyTitleMode: 'default',
  asyncReplyTitleCustom: '',
  itemCardsEnabled: true,
  imageTransferEnabled: true,
  fileTransferEnabled: true,
  docReadingEnabled: true,
  replyCardMode: 'smart',
  streamingReplyEnabled: true,
  replyCardMetaFooter: false,
  groupRecentContextMessages: 0,
  groupRecentContextOverrides: [],
  groupContextMode: 'incremental',
  hasSecret: true,
  revision: 1
}

test('decideView needs both an app id and a stored secret', () => {
  assert.equal(decideView({ appId: '', hasSecret: false }), 'setup')
  assert.equal(decideView({ appId: 'cli_1', hasSecret: false }), 'setup')
  assert.equal(decideView({ appId: '', hasSecret: true }), 'setup')
  assert.equal(decideView({ appId: '   ', hasSecret: true }), 'setup')
  assert.equal(decideView({ appId: 'cli_1', hasSecret: true }), 'settings')
})

test('a partially configured setup app gets one explicit owner delete confirm', () => {
  assert.equal(
    setupDeleteNeedsOwnerConfirm('setup', '该应用已配置，未删除。'),
    true
  )
  assert.equal(setupDeleteNeedsOwnerConfirm('settings', '该应用已配置，未删除。'), false)
  assert.equal(setupDeleteNeedsOwnerConfirm('setup', '目标应用不存在。'), false)
  assert.equal(setupDeleteNeedsOwnerConfirm('setup', undefined), false)
})

test('blank cleanup reports incomplete cleanup instead of a clean success', () => {
  assert.deepEqual(blankCleanupNotice({ removed: 0, skipped: 0, failed: 0, warned: 0 }), {
    text: '没有可清理的未配置应用。',
    tone: 'info'
  })
  assert.deepEqual(blankCleanupNotice({ removed: 2, skipped: 1, failed: 0, warned: 0 }), {
    text: '已清理 2 个未配置应用，1 个应用已配置，已跳过。',
    tone: 'success'
  })
  const partial = blankCleanupNotice({ removed: 2, skipped: 0, failed: 0, warned: 1 })
  assert.equal(partial.text, '已清理 2 个未配置应用，1 个清理不完整。')
  assert.equal(partial.tone, 'danger')
})

test('parseIdLines trims, drops blanks and comments, and dedupes', () => {
  assert.deepEqual(parseIdLines('  ou_a  \r\n\n# comment\nou_b\nou_a\n'), ['ou_a', 'ou_b'])
  assert.deepEqual(parseIdLines(''), [])
  assert.deepEqual(parseIdLines('   \n\t\n'), [])
  assert.equal(idsToText(['ou_a', 'ou_b']), 'ou_a\nou_b')
})

test('appendAllowedId adds a new id once and leaves existing text alone', () => {
  assert.equal(appendAllowedId('', 'ou_new'), 'ou_new')
  assert.equal(appendAllowedId('ou_a', 'ou_new'), 'ou_a\nou_new')
  assert.equal(appendAllowedId('ou_a\nou_new', 'ou_new'), 'ou_a\nou_new')
  assert.equal(appendAllowedId('ou_a', '   '), 'ou_a')
  // A comment survives when nothing needs to be appended.
  assert.equal(appendAllowedId('# keep\nou_a', 'ou_a'), '# keep\nou_a')
})

test('mergeGroupIds dedupes, ignores non-oc_ ids and keeps drafts untouched', () => {
  assert.equal(mergeGroupIds('', ['oc_a', 'oc_a']), 'oc_a')
  // Comments, blank lines, other ids and existing entries survive exactly.
  const draft = '# 现有群\noc_a\n\nou_person'
  assert.equal(
    mergeGroupIds(draft, ['oc_a', 'oc_b', 'not_a_chat', '  oc_c  ']),
    '# 现有群\noc_a\n\nou_person\noc_b\noc_c'
  )
  assert.equal(mergeGroupIds('oc_a\n', []), 'oc_a\n')
  assert.equal(mergeGroupIds('', ['oc_', 'ou_x', '']), '')
})

test('draftFromConfig and draftToInput round-trip normalized values', () => {
  const draft = draftFromConfig(CONFIG)
  assert.deepEqual(parseIdLines(draft.dmAllowlist), ['ou_a', 'ou_b'])
  assert.deepEqual(draftToInput(draft), {
    name: 'Test App',
    enabled: true,
    appId: 'cli_example',
    domain: 'feishu',
    botName: 'TestBot',
    dmAllowlist: ['ou_a', 'ou_b'],
    groupsEnabled: true,
    groupAllowlist: ['oc_a'],
    groupSenderAllowlist: ['ou_group'],
    groupReplyMode: 'in-place',
    groupThreadMode: false,
    routableBots: [],
    onItReaction: true,
    showProgress: false,
    replyTimeoutMinutes: 2,
    asyncPushEnabled: true,
    asyncWaitNoticeDm: '',
    asyncWaitNoticeGroup: '',
    asyncReplyTitleMode: 'default',
    asyncReplyTitleCustom: '',
    itemCardsEnabled: true,
    imageTransferEnabled: true,
    fileTransferEnabled: true,
    docReadingEnabled: true,
    replyCardMode: 'smart',
    streamingReplyEnabled: true,
    replyCardMetaFooter: false,
    groupRecentContextMessages: 0,
    groupRecentContextOverrides: [],
    groupContextMode: 'incremental',
    groupReadOnlyAllowlist: [],
    needsYouHoldWhenActive: false,
    needsYouIdleMinutes: 5,
    needsYouHoldMaxMinutes: 10,
    needsYouUrgentMode: 'off',
    needsYouUrgentAfterMinutes: 10,
    groupThreadSticky: false
  })
})

test('isConfigDirty compares trimmed ids and normalizes list text', () => {
  const draft = draftFromConfig(CONFIG)
  assert.equal(isConfigDirty(draft, CONFIG), false)

  // Whitespace, blank lines and comments in the textarea are not edits.
  assert.equal(
    isConfigDirty({ ...draft, dmAllowlist: '  ou_a\r\n\n# note\nou_b  ' }, CONFIG),
    false
  )

  assert.equal(isConfigDirty({ ...draft, name: 'Other name' }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, enabled: false }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, appId: ' cli_other ' }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, botName: 'Other' }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, domain: 'lark' }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, groupsEnabled: false }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, groupReplyMode: 'owner-dm' }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, routableBots: ['Other'] }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, onItReaction: false }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, showProgress: true }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, replyTimeoutMinutes: 5 }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, dmAllowlist: 'ou_a' }, CONFIG), true)
})

test('dirty text keys split allowlist edits from discrete controls', () => {
  const base = draftFromConfig(CONFIG)

  // A comment is formatting, not a new id.
  const commented = {
    ...base,
    dmAllowlist: 'ou_a\nou_b\n# keep this note',
    groupAllowlist: 'oc_a'
  }
  assert.deepEqual(dirtyTextKeys(commented, CONFIG), [])

  const twoDirty = {
    ...base,
    dmAllowlist: 'ou_a\nou_new',
    groupAllowlist: 'oc_a\n# keep this note',
    groupSenderAllowlist: 'ou_group\nou_extra'
  }
  assert.deepEqual(dirtyTextKeys(twoDirty, CONFIG), ['dmAllowlist', 'groupSenderAllowlist'])
  assert.equal(countDirtyTextKeys(twoDirty, CONFIG), 2)

  const allDirty = {
    ...twoDirty,
    groupAllowlist: 'oc_a\noc_new',
    groupsEnabled: false,
    showProgress: true
  }
  assert.equal(countDirtyTextKeys(allDirty, CONFIG), 3)

  // Discrete edits alone never count as unsaved text.
  const discreteOnly = { ...base, botName: 'Other', showProgress: true }
  assert.equal(countDirtyTextKeys(discreteOnly, CONFIG), 0)
})

test('an auto-save request applies only its own patch onto the saved config', () => {
  const input = buildDiscreteSaveInput(CONFIG, {
    botName: 'Other Bot',
    routableBots: ['Other Bot'],
    replyTimeoutMinutes: 7,
    // A stray text field in a patch must never reach the wire.
    dmAllowlist: 'ou_half'
  })
  assert.deepEqual(input.dmAllowlist, ['ou_a', 'ou_b'])
  assert.deepEqual(input.groupAllowlist, ['oc_a'])
  assert.deepEqual(input.groupSenderAllowlist, ['ou_group'])
  assert.equal(input.botName, 'Other Bot')
  assert.deepEqual(input.routableBots, ['Other Bot'])
  assert.equal(input.replyTimeoutMinutes, 7)
  // Everything outside the patch comes from the saved config, never from a
  // stale optimistic draft captured by an earlier click.
  assert.equal(input.appId, CONFIG.appId)
  assert.equal(input.domain, CONFIG.domain)
  assert.equal(input.groupsEnabled, CONFIG.groupsEnabled)
  assert.equal(input.groupReplyMode, CONFIG.groupReplyMode)
  assert.equal(input.onItReaction, CONFIG.onItReaction)
  assert.equal(input.showProgress, CONFIG.showProgress)
  // The explicit text save is the only path that carries the text.
  assert.deepEqual(
    buildTextSaveInput(CONFIG, { ...draftFromConfig(CONFIG), dmAllowlist: 'ou_a\nou_half' })
      .dmAllowlist,
    ['ou_a', 'ou_half']
  )
})

test('a server update keeps dirty text drafts and only in-flight discrete edits', () => {
  const dirtyDraft = {
    ...draftFromConfig(CONFIG),
    dmAllowlist: 'ou_a\nou_draft',
    groupAllowlist: 'oc_a\noc_draft',
    // This control's save is still queued; this one's is not.
    showProgress: true,
    botName: 'LocalOnly'
  }
  const next: AppProfileView = {
    ...CONFIG,
    botName: 'ServerBot',
    dmAllowlist: ['ou_a', 'ou_b', 'ou_server'],
    groupAllowlist: ['oc_a', 'oc_server'],
    groupSenderAllowlist: ['ou_group', 'ou_server'],
    showProgress: false
  }

  const merged = mergeConfigIntoDraft(next, dirtyDraft, CONFIG, new Set(['showProgress']))
  // Dirty textareas stay exactly as the user typed them.
  assert.equal(merged.dmAllowlist, 'ou_a\nou_draft')
  assert.equal(merged.groupAllowlist, 'oc_a\noc_draft')
  // A clean textarea follows the server.
  assert.equal(merged.groupSenderAllowlist, idsToText(next.groupSenderAllowlist))
  // The in-flight optimistic value survives until its own save lands.
  assert.equal(merged.showProgress, true)
  // A differing discrete value with no save in flight follows the server.
  assert.equal(merged.botName, 'ServerBot')
})

test('a server push keeps a hand-typed, not-yet-saved App ID and domain', () => {
  // The manual setup page: the user typed an App ID and picked Lark, but has
  // not pressed "保存并进入设置" yet. Saving the secret triggers a config.get
  // whose server value still has the old (empty) App ID and Feishu domain.
  const draft = {
    ...draftFromConfig(CONFIG),
    appId: 'cli_typed_by_hand',
    domain: 'lark' as const
  }
  const next: AppProfileView = {
    ...CONFIG,
    appId: '',
    domain: 'feishu',
    hasSecret: true
  }

  const merged = mergeConfigIntoDraft(next, draft, CONFIG)
  assert.equal(merged.appId, 'cli_typed_by_hand')
  assert.equal(merged.domain, 'lark')

  // Once the draft matches what was saved, the server value wins as before.
  const clean = mergeConfigIntoDraft(
    { ...next, appId: 'cli_saved', domain: 'lark' },
    { ...draft, appId: 'cli_saved', domain: 'lark' },
    CONFIG
  )
  assert.equal(clean.appId, 'cli_saved')
  assert.equal(clean.domain, 'lark')
})

test('server normalization wins over a stale draft when nothing is in flight', () => {
  const capped = Array.from({ length: 20 }, (_, index) => `bot_${index}`)
  const previous: AppProfileView = { ...CONFIG, routableBots: capped }
  const draft = { ...draftFromConfig(previous), routableBots: [...capped, 'bot_extra'] }
  // The server clipped the list back to exactly what `previous` already had.
  const next: AppProfileView = { ...previous, routableBots: [...capped] }

  const merged = mergeConfigIntoDraft(next, draft, previous, new Set())
  assert.deepEqual(merged.routableBots, capped)
})

test('an in-flight discrete key keeps its optimistic value over the server', () => {
  const capped = Array.from({ length: 20 }, (_, index) => `bot_${index}`)
  const previous: AppProfileView = { ...CONFIG, routableBots: capped }
  const draft = { ...draftFromConfig(previous), routableBots: [...capped, 'bot_extra'] }
  const next: AppProfileView = { ...previous, routableBots: [...capped] }

  const merged = mergeConfigIntoDraft(next, draft, previous, new Set(['routableBots']))
  assert.deepEqual(merged.routableBots, [...capped, 'bot_extra'])
})

test('allowRefused saves only the id and keeps unsaved textarea text', () => {
  const draft = {
    ...draftFromConfig(CONFIG),
    dmAllowlist: '# keep\nou_a\nou_b\nou_pending',
    groupAllowlist: 'oc_unsaved',
    botName: 'Other'
  }

  const nextDraft = appendRefusedToDraft(draft, 'dm', 'ou_new')
  assert.equal(nextDraft.dmAllowlist, '# keep\nou_a\nou_b\nou_pending\nou_new')
  // Other allowlists keep their unsaved text untouched.
  assert.equal(nextDraft.groupAllowlist, 'oc_unsaved')
  assert.equal(nextDraft.botName, 'Other')

  const input = buildRefusedSaveInput(CONFIG, 'dm', 'ou_new')
  // Persisted: the last saved lists plus the new id; never the half-typed text.
  assert.deepEqual(input.dmAllowlist, ['ou_a', 'ou_b', 'ou_new'])
  assert.deepEqual(input.groupAllowlist, ['oc_a'])
  assert.deepEqual(input.groupSenderAllowlist, ['ou_group'])

  const senderInput = buildRefusedSaveInput(CONFIG, 'group-sender', 'ou_extra')
  assert.deepEqual(senderInput.groupSenderAllowlist, ['ou_group', 'ou_extra'])
  const groupInput = buildRefusedSaveInput(CONFIG, 'group', 'oc_extra')
  assert.deepEqual(groupInput.groupAllowlist, ['oc_a', 'oc_extra'])
})

test('revertTextDraft restores only the allowlist textareas', () => {
  const draft = {
    ...draftFromConfig(CONFIG),
    dmAllowlist: 'changed',
    groupAllowlist: 'changed',
    groupSenderAllowlist: 'changed',
    botName: 'Keep Me',
    showProgress: true
  }
  const reverted = revertTextDraft(draft, CONFIG)
  assert.equal(reverted.dmAllowlist, idsToText(CONFIG.dmAllowlist))
  assert.equal(reverted.groupAllowlist, idsToText(CONFIG.groupAllowlist))
  assert.equal(reverted.groupSenderAllowlist, idsToText(CONFIG.groupSenderAllowlist))
  assert.equal(reverted.botName, 'Keep Me')
  assert.equal(reverted.showProgress, true)
  assert.equal(countDirtyTextKeys(reverted, CONFIG), 0)
})

test('rollback restores failed fields but never a newer edit', () => {
  const attempted = { botName: 'Other', showProgress: true }
  const failed = {
    ...draftFromConfig(CONFIG),
    botName: 'Other',
    showProgress: true,
    onItReaction: false
  }
  const rolledBack = rollbackDiscreteDraft(
    failed,
    attempted,
    CONFIG,
    ['botName', 'showProgress']
  )
  assert.equal(rolledBack.botName, CONFIG.botName)
  assert.equal(rolledBack.showProgress, CONFIG.showProgress)
  // A key outside the failed request is untouched.
  assert.equal(rolledBack.onItReaction, false)

  // App identity fields roll back the same way.
  const identityFailed = { ...draftFromConfig(CONFIG), name: 'Other name', enabled: false }
  const identityRolledBack = rollbackDiscreteDraft(
    identityFailed,
    { name: 'Other name', enabled: false },
    CONFIG,
    ['name', 'enabled']
  )
  assert.equal(identityRolledBack.name, CONFIG.name)
  assert.equal(identityRolledBack.enabled, CONFIG.enabled)

  // The user changed botName again before the failure arrived: keep it.
  const newer = { ...failed, botName: 'Newer' }
  assert.equal(
    rollbackDiscreteDraft(newer, attempted, CONFIG, ['botName']).botName,
    'Newer'
  )
})

test('withTextDraft replaces exactly one allowlist field', () => {
  const draft = draftFromConfig(CONFIG)
  const next = withTextDraft(draft, 'groupAllowlist', 'oc_x')
  assert.equal(next.groupAllowlist, 'oc_x')
  assert.equal(next.dmAllowlist, draft.dmAllowlist)
  assert.equal(next.groupSenderAllowlist, draft.groupSenderAllowlist)
})

function update(status: QrUpdateEvent['status'], error?: string): QrUpdateEvent {
  return { sessionId: 'session-1', status, ...(error ? { error } : {}) }
}

test('the QR reducer tracks start, polling, success, error and cancel', () => {
  const starting = qrReducer(INITIAL_QR_STATE, { type: 'start' })
  assert.deepEqual(starting, { status: 'idle', session: null, error: null, busy: true })

  const ready = qrReducer(starting, {
    type: 'ready',
    session: {
      sessionId: 'session-1',
      authUrl: 'https://example.test/qr',
      qrDataUri: 'data:image/png;base64,AAAA',
      expireIn: 300
    }
  })
  assert.equal(ready.status, 'polling')
  assert.equal(ready.busy, false)
  assert.equal(ready.session?.authUrl, 'https://example.test/qr')

  const polling = qrReducer(ready, { type: 'update', event: update('polling') })
  assert.equal(polling.status, 'polling')

  const success = qrReducer(polling, { type: 'update', event: update('success') })
  assert.deepEqual(success, { status: 'success', session: null, error: null, busy: false })

  // Leaving the wizard (or switching apps) drops any QR session state.
  assert.deepEqual(
    qrReducer(ready, { type: 'reset' }),
    INITIAL_QR_STATE
  )

  const failed = qrReducer(
    ready,
    { type: 'update', event: update('error', '扫码被拒绝') }
  )
  assert.deepEqual(failed, { status: 'error', session: null, error: '扫码被拒绝', busy: false })

  const cancelled = qrReducer(ready, { type: 'update', event: update('cancelled') })
  assert.deepEqual(cancelled, {
    status: 'cancelled',
    session: null,
    error: '授权已取消。',
    busy: false
  })
})

test('the QR reducer reports start and cancel failures and defaults error text', () => {
  const failedStart = qrReducer(INITIAL_QR_STATE, { type: 'failed', error: '生成失败' })
  assert.deepEqual(failedStart, {
    status: 'error',
    session: null,
    error: '生成失败',
    busy: false
  })

  const ready: QrState = {
    status: 'polling',
    session: { sessionId: 'session-1', authUrl: 'https://example.test/qr' },
    error: null,
    busy: false
  }
  assert.deepEqual(qrReducer(ready, { type: 'cancel-requested' }).busy, true)

  const missingText = qrReducer(ready, { type: 'update', event: update('error') })
  assert.equal(missingText.error, '授权失败，请重试。')
})

const SECOND: AppProfileView = {
  ...CONFIG,
  id: 'app_second',
  name: 'Second App',
  appId: 'cli_second',
  botName: 'SecondBot',
  dmAllowlist: ['ou_second'],
  groupAllowlist: ['oc_second'],
  groupSenderAllowlist: ['ou_second_sender'],
  hasSecret: false
}

function twoAppConfig(): ConfigView {
  return { apps: [CONFIG, SECOND], activeProfileId: CONFIG.id }
}

test('the active profile is selected by id and never leaks another app\'s fields', () => {
  const config = twoAppConfig()
  assert.equal(profileById(config, SECOND.id)?.appId, 'cli_second')
  assert.equal(profileById(config, 'missing')?.id, CONFIG.id)
  assert.equal(profileById({ apps: [], activeProfileId: '' }, SECOND.id), null)

  const secondDraft = draftFromConfig(SECOND)
  assert.deepEqual(parseIdLines(secondDraft.dmAllowlist), ['ou_second'])
  assert.equal(secondDraft.botName, 'SecondBot')

  const first = profileById(config, CONFIG.id)!
  const pending = new Set<DiscreteDraftKey>()
  pending.add('showProgress')
  const merged = mergeConfigIntoDraft(
    { ...first, dmAllowlist: ['ou_server'], showProgress: false },
    { ...draftFromConfig(first), dmAllowlist: 'ou_draft', showProgress: true },
    first,
    pending
  )
  assert.equal(merged.dmAllowlist, 'ou_draft')
  assert.equal(merged.showProgress, true)
  // The second app is never part of the first app's draft merge.
  assert.equal(merged.botName, CONFIG.botName)
})

test('per-profile status rows drive the connection badge', () => {
  const status: StatusView = {
    state: 'connected',
    error: null,
    lastRefused: null,
    appId: CONFIG.appId,
    hasSecret: true,
    botName: CONFIG.botName,
    connectedCount: 1,
    totalCount: 2,
    profiles: [
      {
        id: CONFIG.id,
        name: CONFIG.name,
        enabled: true,
        state: 'connected',
        error: null,
        appId: CONFIG.appId,
        hasSecret: true,
        botName: CONFIG.botName,
        refusedHistory: []
      },
      {
        id: SECOND.id,
        name: SECOND.name,
        enabled: true,
        state: 'error',
        error: '连接错误',
        appId: SECOND.appId,
        hasSecret: false,
        botName: SECOND.botName,
        refusedHistory: []
      }
    ]
  }
  assert.equal(statusForProfile(status, SECOND.id)?.state, 'error')
  // An explicit id the worker did not report is unknown: never borrow app one's
  // state or refused history while an app is being added or imported.
  assert.equal(statusForProfile(status, 'missing'), null)
  assert.equal(statusForProfile(status, 'app_just_added'), null)
  // Only an empty id means "the default app".
  assert.equal(statusForProfile(status, '')?.id, CONFIG.id)
  assert.equal(statusForProfile(status, null)?.id, CONFIG.id)
  assert.equal(statusForProfile(null, CONFIG.id), null)
  assert.equal(profileLabel({ name: '', botName: 'Bot' }), 'Bot')
  assert.equal(profileLabel({ name: '', botName: '' }), 'Feishu App')
})

test('SaveQueue runs saves strictly one after another and survives a failure', async () => {
  const queue = new SaveQueue()
  const events: string[] = []
  const gate: { release?: () => void } = {}
  const first = queue.run(async () => {
    events.push('first:start')
    await new Promise<void>((resolve) => {
      gate.release = resolve
    })
    events.push('first:end')
    return 1
  })
  const second = queue.run(async () => {
    events.push('second:start')
    throw new Error('failed save')
  })
  const third = queue.run(async () => {
    events.push('third:start')
    return 3
  })

  // Let the queue start its first task; it then blocks on the gate.
  await Promise.resolve()
  await Promise.resolve()
  // The first save is still running: nothing else may start.
  assert.deepEqual(events, ['first:start'])
  gate.release?.()
  assert.equal(await first, 1)
  await assert.rejects(second, /failed save/)
  assert.equal(await third, 3)
  assert.deepEqual(events, ['first:start', 'first:end', 'second:start', 'third:start'])
})

test('saving one profile never rewrites another profile\'s patched fields', () => {
  const config = twoAppConfig()
  const firstDraft = { ...draftFromConfig(config.apps[0]), showProgress: true }
  const secondDraft = { ...draftFromConfig(config.apps[1]), dmAllowlist: 'ou_typed' }

  const firstInput = buildDiscreteSaveInput(config.apps[0], { showProgress: true })
  const secondInput = buildTextSaveInput(config.apps[1], secondDraft)
  assert.equal(firstInput.showProgress, true)
  assert.deepEqual(firstInput.dmAllowlist, CONFIG.dmAllowlist)
  assert.equal(firstDraft.showProgress, true)

  assert.deepEqual(secondInput.appId, SECOND.appId)
  assert.deepEqual(secondInput.dmAllowlist, ['ou_typed'])
  assert.equal(secondInput.showProgress, SECOND.showProgress)
})

test('a queued save resolves its own profile by id and aborts once deleted', () => {
  const config = twoAppConfig()
  assert.equal(saveTargetProfile(config, CONFIG.id)?.appId, 'cli_example')
  assert.equal(saveTargetProfile(config, SECOND.id)?.appId, 'cli_second')
  // A captured profile that no longer exists must abort, never fall back to
  // whichever app happens to be first now.
  assert.equal(saveTargetProfile(config, 'app_deleted'), null)
  // An empty id means the worker's own default (the first profile).
  assert.equal(saveTargetProfile(config, '')?.id, CONFIG.id)
  assert.equal(saveTargetProfile({ apps: [], activeProfileId: '' }, ''), null)
})

test('pending discrete keys are isolated per profile', () => {
  const pending = new PendingDiscreteTracker()
  pending.retain(CONFIG.id, ['showProgress', 'name'])
  pending.retain(SECOND.id, ['botName'])

  assert.deepEqual([...pending.keysFor(CONFIG.id)].sort(), ['name', 'showProgress'])
  assert.deepEqual([...pending.keysFor(SECOND.id)], ['botName'])
  assert.equal(pending.keysFor('app_other').size, 0)

  // Two queued saves of the same key need two releases.
  assert.equal(pending.countFor(CONFIG.id, 'showProgress'), 1)
  pending.retain(CONFIG.id, ['showProgress'])
  pending.release(CONFIG.id, ['showProgress'])
  assert.equal(pending.keysFor(CONFIG.id).has('showProgress'), true)
  pending.release(CONFIG.id, ['showProgress'])
  assert.equal(pending.countFor(CONFIG.id, 'showProgress'), 0)

  // Releasing app A's keys never drops app B's in-flight key.
  pending.release(CONFIG.id, ['name'])
  assert.deepEqual([...pending.keysFor(SECOND.id)], ['botName'])
  pending.release(SECOND.id, ['botName'])
  assert.equal(pending.empty, true)
})

test('a server update for one app ignores another app\'s in-flight keys', () => {
  const config = twoAppConfig()
  const pending = new PendingDiscreteTracker()
  pending.retain(config.apps[0].id, ['showProgress'])

  const second = config.apps[1]
  const secondDraft = {
    ...draftFromConfig(second),
    showProgress: true,
    botName: 'LocalSecond'
  }
  const mergedSecond = mergeConfigIntoDraft(
    { ...second, showProgress: false, botName: 'ServerSecond' },
    secondDraft,
    second,
    // App B has nothing queued, so app A's in-flight key must not hold it.
    pending.keysFor(second.id)
  )
  assert.equal(mergedSecond.showProgress, false)
  assert.equal(mergedSecond.botName, 'ServerSecond')
})

test('app name and enabled save discretely and never ride a whitelist save', () => {
  const dirtyDraft = {
    ...draftFromConfig(CONFIG),
    name: 'Renamed',
    enabled: false,
    dmAllowlist: 'ou_half'
  }
  const discrete = buildDiscreteSaveInput(CONFIG, {
    name: 'Renamed',
    enabled: false,
    dmAllowlist: 'ou_half'
  })
  assert.equal(discrete.name, 'Renamed')
  assert.equal(discrete.enabled, false)
  // The unsaved textarea never reaches a name/enabled auto-save.
  assert.deepEqual(discrete.dmAllowlist, CONFIG.dmAllowlist)

  // A whitelist save keeps the saved app identity, so a half-typed rename or
  // an unsaved toggle is not persisted by the save bar.
  const text = buildTextSaveInput(CONFIG, dirtyDraft)
  assert.equal(text.name, CONFIG.name)
  assert.equal(text.enabled, CONFIG.enabled)
  assert.deepEqual(text.dmAllowlist, ['ou_half'])
})

test('worker/panel error text is redacted before it reaches a person', () => {
  const secret = 'local-test-secret-value'
  const text = '保存失败：request body {"app_secret":"local-test-secret-value"}'
  const redacted = redactSecrets(text, [secret])
  assert.equal(redacted.includes(secret), false)
  assert.match(redacted, /\[已隐藏\]/)
  // Short values are left alone so ordinary words are not mangled.
  assert.equal(redactSecrets('a secret word', ['a']), 'a secret word')
  assert.equal(redactSecrets('', [secret]), '')
})

test('the async push and item card switches are dirty and save discretely', () => {
  const draft = draftFromConfig(CONFIG)
  assert.equal(isConfigDirty({ ...draft, asyncPushEnabled: false }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, itemCardsEnabled: false }, CONFIG), true)

  const input = buildDiscreteSaveInput(CONFIG, {
    asyncPushEnabled: false,
    itemCardsEnabled: false,
    // A stray textarea field must never ride a switch save.
    dmAllowlist: 'ou_half'
  })
  assert.equal(input.asyncPushEnabled, false)
  assert.equal(input.itemCardsEnabled, false)
  assert.deepEqual(input.dmAllowlist, CONFIG.dmAllowlist)

  // A whitelist save carries the draft's non-identity controls, like every
  // other switch; only app identity is pinned to the saved config.
  const text = buildTextSaveInput(CONFIG, {
    ...draft,
    dmAllowlist: 'ou_half',
    asyncPushEnabled: false
  })
  assert.equal(text.asyncPushEnabled, false)
  assert.equal(text.itemCardsEnabled, CONFIG.itemCardsEnabled)
})

test('doc reading is dirty, saves discretely and rolls back like other switches', () => {
  const draft = draftFromConfig(CONFIG)
  assert.equal(draft.docReadingEnabled, true)
  assert.equal(isConfigDirty(draft, CONFIG), false)
  assert.equal(isConfigDirty({ ...draft, docReadingEnabled: false }, CONFIG), true)

  const input = buildDiscreteSaveInput(CONFIG, {
    docReadingEnabled: false,
    // A stray textarea field must never ride a switch save.
    dmAllowlist: 'ou_half'
  })
  assert.equal(input.docReadingEnabled, false)
  assert.deepEqual(input.dmAllowlist, CONFIG.dmAllowlist)

  const text = buildTextSaveInput(CONFIG, {
    ...draft,
    docReadingEnabled: false,
    dmAllowlist: 'ou_half'
  })
  assert.equal(text.docReadingEnabled, false)
  assert.equal(text.appId, CONFIG.appId)

  // An in-flight discrete save keeps the optimistic value over a server push.
  const pending = mergeConfigIntoDraft(
    CONFIG,
    { ...draft, docReadingEnabled: false },
    CONFIG,
    new Set(['docReadingEnabled'])
  )
  assert.equal(pending.docReadingEnabled, false)
  // Once landed, a server value wins over an old draft.
  const merged = mergeConfigIntoDraft(
    { ...CONFIG, docReadingEnabled: false },
    { ...draft, docReadingEnabled: false },
    CONFIG
  )
  assert.equal(merged.docReadingEnabled, false)

  // A failed save rolls back only the matching attempted value.
  const failed = { ...draft, docReadingEnabled: false, showProgress: true }
  const rolledBack = rollbackDiscreteDraft(
    failed,
    { docReadingEnabled: false },
    CONFIG,
    ['docReadingEnabled']
  )
  assert.equal(rolledBack.docReadingEnabled, true)
  assert.equal(rolledBack.showProgress, true)
})

test('streamingReplyEnabled and replyCardMetaFooter save discretely, merge and roll back', () => {
  const draft = draftFromConfig(CONFIG)
  assert.equal(draft.streamingReplyEnabled, true)
  assert.equal(draft.replyCardMetaFooter, false)
  assert.equal(isConfigDirty({ ...draft, streamingReplyEnabled: false }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, replyCardMetaFooter: true }, CONFIG), true)

  const input = buildDiscreteSaveInput(CONFIG, {
    streamingReplyEnabled: false,
    replyCardMetaFooter: true,
    dmAllowlist: 'ou_uncommitted'
  })
  assert.equal(input.streamingReplyEnabled, false)
  assert.equal(input.replyCardMetaFooter, true)
  assert.deepEqual(input.dmAllowlist, CONFIG.dmAllowlist)

  const pending = mergeConfigIntoDraft(
    CONFIG,
    { ...draft, streamingReplyEnabled: false, replyCardMetaFooter: true },
    CONFIG,
    new Set(['streamingReplyEnabled', 'replyCardMetaFooter'])
  )
  assert.equal(pending.streamingReplyEnabled, false)
  assert.equal(pending.replyCardMetaFooter, true)

  const rolledBack = rollbackDiscreteDraft(
    { ...draft, streamingReplyEnabled: false, replyCardMetaFooter: true },
    { streamingReplyEnabled: false, replyCardMetaFooter: true },
    CONFIG,
    ['streamingReplyEnabled', 'replyCardMetaFooter']
  )
  assert.equal(rolledBack.streamingReplyEnabled, true)
  assert.equal(rolledBack.replyCardMetaFooter, false)
})

test('the reply reading mode is dirty, saves discretely and rolls back', () => {
  const draft = draftFromConfig(CONFIG)
  assert.equal(isConfigDirty({ ...draft, replyCardMode: 'expanded' }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, replyCardMode: 'smart' }, CONFIG), false)

  const input = buildDiscreteSaveInput(CONFIG, {
    replyCardMode: 'compact',
    // A stray textarea field must never ride the mode save.
    dmAllowlist: 'ou_half'
  })
  assert.equal(input.replyCardMode, 'compact')
  assert.deepEqual(input.dmAllowlist, CONFIG.dmAllowlist)
  assert.equal(input.botName, CONFIG.botName)

  // A whitelist save carries the current mode; only app identity is pinned.
  const text = buildTextSaveInput(CONFIG, { ...draft, dmAllowlist: 'ou_half', replyCardMode: 'classic' })
  assert.equal(text.replyCardMode, 'classic')

  // An in-flight mode value survives a server push; a settled one follows it.
  const pending = mergeConfigIntoDraft(
    { ...CONFIG, replyCardMode: 'expanded' },
    { ...draft, replyCardMode: 'compact' },
    CONFIG,
    new Set(['replyCardMode'])
  )
  assert.equal(pending.replyCardMode, 'compact')
  const settled = mergeConfigIntoDraft(
    { ...CONFIG, replyCardMode: 'expanded' },
    { ...draft, replyCardMode: 'compact' },
    CONFIG,
    new Set()
  )
  assert.equal(settled.replyCardMode, 'expanded')

  const rolledBack = rollbackDiscreteDraft(
    { ...draft, replyCardMode: 'classic' },
    { replyCardMode: 'classic' },
    CONFIG,
    ['replyCardMode']
  )
  assert.equal(rolledBack.replyCardMode, 'smart')
})

test('group recent context: the cap is discrete, the overrides textarea is text', () => {
  const draft = draftFromConfig(CONFIG)
  assert.equal(isConfigDirty({ ...draft, groupRecentContextMessages: 5 }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, groupRecentContextMessages: 0 }, CONFIG), false)
  assert.equal(
    isConfigDirty({ ...draft, groupRecentContextOverrides: 'oc_group=5' }, CONFIG),
    true
  )

  // The slider saves like every other discrete switch and never carries the
  // half-typed override textarea.
  const discrete = buildDiscreteSaveInput(CONFIG, {
    groupRecentContextMessages: 5,
    groupRecentContextOverrides: 'oc_group=5'
  })
  assert.equal(discrete.groupRecentContextMessages, 5)
  assert.deepEqual(discrete.groupRecentContextOverrides, [])

  // The textarea saves only through the explicit text save.
  const overrides = withTextDraft(draft, 'groupRecentContextOverrides', 'oc_group=5\noc_off=0')
  assert.deepEqual(dirtyTextKeys(overrides, CONFIG), ['groupRecentContextOverrides'])
  assert.deepEqual(buildTextSaveInput(CONFIG, overrides).groupRecentContextOverrides, [
    'oc_group=5',
    'oc_off=0'
  ])
  assert.equal(
    buildTextSaveInput(CONFIG, overrides).groupRecentContextMessages,
    CONFIG.groupRecentContextMessages
  )

  // A failed slider save restores the server value; a server push wins only
  // once the optimistic save is settled.
  const rolledBack = rollbackDiscreteDraft(
    { ...draft, groupRecentContextMessages: 9 },
    { groupRecentContextMessages: 9 },
    CONFIG,
    ['groupRecentContextMessages']
  )
  assert.equal(rolledBack.groupRecentContextMessages, 0)
  const pending = mergeConfigIntoDraft(
    { ...CONFIG, groupRecentContextMessages: 8 },
    { ...draft, groupRecentContextMessages: 9 },
    CONFIG,
    new Set(['groupRecentContextMessages'])
  )
  assert.equal(pending.groupRecentContextMessages, 9)

  // Unsaved override text survives a server refresh.
  const merged = mergeConfigIntoDraft(
    { ...CONFIG, groupRecentContextOverrides: ['oc_server=2'] },
    overrides,
    CONFIG,
    new Set()
  )
  assert.equal(merged.groupRecentContextOverrides, 'oc_group=5\noc_off=0')

  // Reverting the textarea restores the saved overrides.
  assert.equal(
    revertTextDraft(overrides, { ...CONFIG, groupRecentContextOverrides: ['oc_saved=1'] })
      .groupRecentContextOverrides,
    'oc_saved=1'
  )
})

test('group context mode is a discrete auto-saved control with rollback and pending merge', () => {
  const draft = draftFromConfig(CONFIG)
  assert.equal(draft.groupContextMode, 'incremental')
  assert.equal(isDiscreteDraftKey('groupContextMode'), true)
  assert.equal(isConfigDirty({ ...draft, groupContextMode: 'window' }, CONFIG), true)

  const input = buildDiscreteSaveInput(CONFIG, { groupContextMode: 'window' })
  assert.equal(input.groupContextMode, 'window')
  // Unrelated fields still come from the saved profile.
  assert.equal(input.groupRecentContextMessages, CONFIG.groupRecentContextMessages)

  const pending = mergeConfigIntoDraft(
    { ...CONFIG, groupContextMode: 'incremental' },
    { ...draft, groupContextMode: 'window' },
    CONFIG,
    new Set(['groupContextMode'])
  )
  assert.equal(pending.groupContextMode, 'window')
  const settled = mergeConfigIntoDraft(
    { ...CONFIG, groupContextMode: 'incremental' },
    { ...draft, groupContextMode: 'window' },
    CONFIG,
    new Set()
  )
  assert.equal(settled.groupContextMode, 'incremental')
  const rolledBack = rollbackDiscreteDraft(
    { ...draft, groupContextMode: 'window' },
    { groupContextMode: 'window' },
    CONFIG,
    ['groupContextMode']
  )
  assert.equal(rolledBack.groupContextMode, 'incremental')
})

test('a failed switch rollback restores only the failed keys', () => {
  const failed = {
    ...draftFromConfig(CONFIG),
    asyncPushEnabled: false,
    itemCardsEnabled: false,
    showProgress: true
  }
  const rolledBack = rollbackDiscreteDraft(
    failed,
    { asyncPushEnabled: false, itemCardsEnabled: false },
    CONFIG,
    ['asyncPushEnabled', 'itemCardsEnabled']
  )
  assert.equal(rolledBack.asyncPushEnabled, CONFIG.asyncPushEnabled)
  assert.equal(rolledBack.itemCardsEnabled, CONFIG.itemCardsEnabled)
  // A key outside the failed request stays as the user left it.
  assert.equal(rolledBack.showProgress, true)
})

test('only official Feishu/Lark https URLs may be opened externally', () => {
  assert.equal(isSafeExternalUrl('https://accounts.feishu.cn/open-apis/authen/v1/index?x=1'), true)
  assert.equal(isSafeExternalUrl('  https://open.feishu.cn/app  '), true)
  assert.equal(isSafeExternalUrl('https://open.larksuite.com/app'), true)
  assert.equal(isSafeExternalUrl('https://applink.feishu.cn/client/chat/open'), true)
  // Any other host is rejected, including look-alike subdomains.
  assert.equal(isSafeExternalUrl('https://example.test/path'), false)
  assert.equal(isSafeExternalUrl('https://accounts.feishu.cn.evil.test/x'), false)
  assert.equal(isSafeExternalUrl('https://evil.feishu.cn/x'), false)
  assert.equal(isSafeExternalUrl('http://open.feishu.cn/app'), false)
  assert.equal(isSafeExternalUrl('file:///C:/Windows/System32/calc.exe'), false)
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false)
  assert.equal(isSafeExternalUrl('data:text/html,<script>alert(1)</script>'), false)
  assert.equal(isSafeExternalUrl('//example.test/path'), false)
  assert.equal(isSafeExternalUrl(''), false)
  assert.equal(isSafeExternalUrl('   '), false)
  assert.equal(isSafeExternalUrl(null), false)
  assert.equal(isSafeExternalUrl(42), false)
})

test('isSafeReleaseUrl accepts only exact stable-semver GitHub release tag URLs for this repo', () => {
  // Valid stable-semver release tag URLs
  assert.equal(
    isSafeReleaseUrl('https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0'),
    true
  )
  assert.equal(
    isSafeReleaseUrl('  https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v1.2.3  '),
    true
  )
  assert.equal(
    isSafeReleaseUrl('https://GITHUB.COM/williamscohen/orca-feishu-plugin/releases/tag/v10.20.30'),
    true
  )
  assert.equal(
    isSafeReleaseUrl('https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.0.0'),
    true
  )

  // Rejected URLs: http, wrong host, wrong path, query/hash/port/userinfo, prerelease, malformed
  const rejected: unknown[] = [
    'http://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://api.github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://github.com.evil.test/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://evil.github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://example.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://github.com/other/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://github.com/williamscohen/other-repo/releases/tag/v0.8.0',
    'https://github.com/Williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/latest',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/0.8.0',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0/',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/../tag/v0.8.0',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0?ref=1',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0?',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0#notes',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0#',
    'https://github.com:443/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://github.com:8443/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://user@github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://user:pass@github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://:@github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0-rc.1',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0-beta.2',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0+build.1',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v01.0.0',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.08.0',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0.1',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0\n',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.\t8.0',
    'javascript:alert(1)',
    'file:///C:/Windows/System32/calc.exe',
    '//github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'not-a-url',
    '',
    '   ',
    null,
    undefined,
    123,
    {}
  ]
  for (const candidate of rejected) {
    assert.equal(
      isSafeReleaseUrl(candidate),
      false,
      `expected rejection for ${String(candidate)}`
    )
  }
})

test('an unconfigured profile needs both an empty App ID and no stored secret', () => {
  assert.equal(isUnconfiguredProfile({ appId: '', hasSecret: false }), true)
  assert.equal(isUnconfiguredProfile({ appId: '   ', hasSecret: false }), true)
  assert.equal(isUnconfiguredProfile({ appId: 'cli_1', hasSecret: false }), false)
  assert.equal(isUnconfiguredProfile({ appId: '', hasSecret: true }), false)
  assert.equal(isUnconfiguredProfile(null), false)
  assert.equal(isUnconfiguredProfile(undefined), false)
})

const BLANK: AppProfileView = {
  ...CONFIG,
  id: 'app_2',
  name: 'Feishu App',
  appId: '',
  botName: '',
  dmAllowlist: [],
  groupsEnabled: false,
  groupAllowlist: [],
  groupSenderAllowlist: [],
  routableBots: [],
  hasSecret: false
}

test('a profile is blank only when untouched and secret-free', () => {
  assert.equal(isBlankProfile(BLANK), true)
  // A stored secret makes the profile real even with an empty App ID.
  assert.equal(isBlankProfile({ ...BLANK, hasSecret: true }), false)
  const edits: Array<[string, Partial<AppProfileView>]> = [
    ['appId', { appId: 'cli_1' }],
    ['name', { name: 'Renamed' }],
    ['enabled', { enabled: false }],
    ['domain', { domain: 'lark' }],
    ['botName', { botName: 'Bot' }],
    ['dmAllowlist', { dmAllowlist: ['ou_x'] }],
    ['groupsEnabled', { groupsEnabled: true }],
    ['groupAllowlist', { groupAllowlist: ['oc_x'] }],
    ['groupSenderAllowlist', { groupSenderAllowlist: ['ou_x'] }],
    ['groupReplyMode', { groupReplyMode: 'owner-dm' }],
    ['groupThreadMode', { groupThreadMode: true }],
    ['routableBots', { routableBots: ['Claude'] }],
    ['onItReaction', { onItReaction: false }],
    ['showProgress', { showProgress: true }],
    ['replyTimeoutMinutes', { replyTimeoutMinutes: 5 }],
    ['asyncPushEnabled', { asyncPushEnabled: false }],
    ['itemCardsEnabled', { itemCardsEnabled: false }],
    ['imageTransferEnabled', { imageTransferEnabled: false }],
    ['fileTransferEnabled', { fileTransferEnabled: false }],
    ['docReadingEnabled', { docReadingEnabled: false }],
    ['replyCardMode', { replyCardMode: 'classic' }],
    ['streamingReplyEnabled', { streamingReplyEnabled: false }],
    ['replyCardMetaFooter', { replyCardMetaFooter: true }],
    ['groupRecentContextMessages', { groupRecentContextMessages: 5 }],
    ['groupRecentContextOverrides', { groupRecentContextOverrides: ['oc_x=5'] }],
    ['groupContextMode', { groupContextMode: 'window' }]
  ]
  for (const [field, patch] of edits) {
    assert.equal(isBlankProfile({ ...BLANK, ...patch }), false, `${field} must be non-blank`)
  }
})

test('blankProfileIds lists only blank profiles and never the configured one', () => {
  assert.deepEqual(blankProfileIds([CONFIG, BLANK]), ['app_2'])
  assert.deepEqual(blankProfileIds([BLANK, { ...BLANK, id: 'app_3' }]), ['app_2', 'app_3'])
  assert.deepEqual(blankProfileIds([CONFIG]), [])
  assert.deepEqual(blankProfileIds([]), [])
})

test('RequestGeneration drops every response older than the newest request', () => {
  const gate = new RequestGeneration()
  const first = gate.next()
  assert.equal(gate.isCurrent(first), true)
  const second = gate.next()
  // The first (slow) response is now stale, the newest one is current.
  assert.equal(gate.isCurrent(first), false)
  assert.equal(gate.isCurrent(second), true)
  // Switching app invalidates in-flight work without starting a new request.
  gate.invalidate()
  assert.equal(gate.isCurrent(second), false)
  const third = gate.next()
  assert.equal(gate.isCurrent(third), true)
  assert.equal(gate.isCurrent(second), false)
})

test('session request helpers discard stale profile/mounted responses and never bump a newer gate', () => {
  const gate = new RequestGeneration()
  const stampA = { mounted: true, profileId: 'app_a' }
  const viewA = { mounted: true, profileId: 'app_a' }
  const tokenA = startSessionRequest(gate, stampA, viewA)
  assert.ok(tokenA !== null)
  assert.equal(sessionResponseIsCurrent(gate, tokenA, stampA, viewA), true)

  // Switch to app_b: invalidate the old view and start a new request there.
  gate.invalidate()
  const stampB = { mounted: true, profileId: 'app_b' }
  const viewB = { mounted: true, profileId: 'app_b' }
  const tokenB = startSessionRequest(gate, stampB, viewB)
  assert.ok(tokenB !== null)
  // A stale callback from app_a must neither start a request nor bump app_b.
  assert.equal(startSessionRequest(gate, stampA, viewB), null)
  assert.equal(gate.isCurrent(tokenB), true)
  // Even if an old token number were reissued, the profile mismatch rejects it.
  assert.equal(sessionResponseIsCurrent(gate, tokenA, stampA, viewB), false)
  assert.equal(sessionResponseIsCurrent(gate, tokenB, stampB, viewB), true)
  // Unmounting makes every in-flight response stale.
  assert.equal(
    sessionResponseIsCurrent(gate, tokenB, stampB, { mounted: false, profileId: 'app_b' }),
    false
  )
  assert.equal(
    startSessionRequest(gate, stampB, { mounted: false, profileId: 'app_b' }),
    null
  )
})

test('noncanonical override text is normalized for dirty checks and adopts the saved canonical value', () => {
  const previous: AppProfileView = { ...CONFIG, groupRecentContextOverrides: [] }
  const saved: AppProfileView = {
    ...CONFIG,
    groupRecentContextOverrides: ['oc_x=5', 'oc_huge=50']
  }
  const draft = {
    ...draftFromConfig(saved),
    groupRecentContextOverrides:
      '  oc_x=5  \noc_x=5\noc_huge=999\nnot-a-chat=3\noc_bad=abc\n'
  }
  assert.deepEqual(
    parseGroupRecentContextOverrideText(draft.groupRecentContextOverrides),
    ['oc_x=5', 'oc_huge=50']
  )
  // The canonical worker value means the noncanonical draft is not dirty.
  assert.equal(isConfigDirty(draft, saved), false)
  assert.deepEqual(dirtyTextKeys(draft, saved), [])
  assert.deepEqual(draftToInput(draft).groupRecentContextOverrides, ['oc_x=5', 'oc_huge=50'])
  // When the save response arrives, the draft adopts the canonical text.
  const merged = mergeConfigIntoDraft(saved, draft, previous)
  assert.equal(merged.groupRecentContextOverrides, 'oc_x=5\noc_huge=50')
  assert.equal(isConfigDirty(merged, saved), false)
  // A genuinely unsaved value is still preserved across an unrelated update.
  const typed = { ...draftFromConfig(saved), groupRecentContextOverrides: 'oc_z=3' }
  const kept = mergeConfigIntoDraft(saved, typed, saved)
  assert.equal(kept.groupRecentContextOverrides, 'oc_z=3')
  // Over 50 entries: bounded, duplicates keep the last value.
  const many = Array.from({ length: 60 }, (_, index) => `oc_g${index}=${index % 5}`)
  many.push('oc_g0=9')
  const normalized = parseGroupRecentContextOverrideText(many.join('\n'))
  assert.equal(normalized.length, 50)
  assert.equal(normalized[0], 'oc_g0=9')
})

test('the async notice and reply title keys are classified as text or discrete', () => {
  for (const key of ['asyncWaitNoticeDm', 'asyncWaitNoticeGroup', 'asyncReplyTitleCustom'] as const) {
    assert.equal((TEXT_DRAFT_KEYS as readonly string[]).includes(key), true)
    assert.equal(isDiscreteDraftKey(key), false)
    assert.equal(isStringTextDraftKey(key), true)
    assert.equal(isListTextDraftKey(key), false)
  }
  for (const key of ['dmAllowlist', 'groupAllowlist', 'groupSenderAllowlist', 'groupRecentContextOverrides', 'groupReadOnlyAllowlist'] as const) {
    assert.equal(isStringTextDraftKey(key), false)
    assert.equal(isListTextDraftKey(key), true)
  }
  assert.equal((DISCRETE_DRAFT_KEYS as readonly string[]).includes('asyncReplyTitleMode'), true)
  assert.equal(isDiscreteDraftKey('asyncReplyTitleMode'), true)
  assert.equal(TEXT_DRAFT_KEYS.length, 8)
  assert.deepEqual(TEXT_DRAFT_KEYS.slice(5), [
    'asyncWaitNoticeDm',
    'asyncWaitNoticeGroup',
    'asyncReplyTitleCustom'
  ])
})

test('draftFromConfig and draftToInput carry and normalize the async notice/title fields', () => {
  const saved: AppProfileView = {
    ...CONFIG,
    asyncWaitNoticeDm: '私聊等待',
    asyncWaitNoticeGroup: '群聊等待',
    asyncReplyTitleMode: 'custom',
    asyncReplyTitleCustom: '结果 {bot}'
  }
  const draft = draftFromConfig(saved)
  assert.equal(draft.asyncWaitNoticeDm, '私聊等待')
  assert.equal(draft.asyncWaitNoticeGroup, '群聊等待')
  assert.equal(draft.asyncReplyTitleMode, 'custom')
  assert.equal(draft.asyncReplyTitleCustom, '结果 {bot}')

  const input = draftToInput({
    ...draft,
    asyncWaitNoticeDm: '  dm\r\nline\u0000  ',
    asyncWaitNoticeGroup: ` ${'g'.repeat(400)} `,
    asyncReplyTitleMode: 'bogus' as unknown as typeof draft.asyncReplyTitleMode,
    asyncReplyTitleCustom: '  {bot}\r\n finish\t ' + 'x'.repeat(200)
  })
  assert.equal(input.asyncWaitNoticeDm, 'dm\nline')
  assert.equal(input.asyncWaitNoticeGroup?.length, 300)
  assert.equal(input.asyncReplyTitleMode, 'default')
  assert.equal(input.asyncReplyTitleCustom?.startsWith('{bot} finish x'), true)
  assert.equal(input.asyncReplyTitleCustom?.length, 120)
})

test('withTextDraft replaces one async string field at a time', () => {
  const base = draftFromConfig(CONFIG)
  const dm = withTextDraft(base, 'asyncWaitNoticeDm', 'dm text')
  assert.equal(dm.asyncWaitNoticeDm, 'dm text')
  assert.equal(dm.asyncWaitNoticeGroup, base.asyncWaitNoticeGroup)
  assert.equal(dm.asyncReplyTitleCustom, base.asyncReplyTitleCustom)
  assert.equal(dm.dmAllowlist, base.dmAllowlist)

  const group = withTextDraft(base, 'asyncWaitNoticeGroup', 'group text')
  assert.equal(group.asyncWaitNoticeGroup, 'group text')
  assert.equal(group.asyncWaitNoticeDm, base.asyncWaitNoticeDm)
  assert.equal(group.asyncReplyTitleCustom, base.asyncReplyTitleCustom)

  const title = withTextDraft(base, 'asyncReplyTitleCustom', '{bot} done')
  assert.equal(title.asyncReplyTitleCustom, '{bot} done')
  assert.equal(title.asyncWaitNoticeDm, base.asyncWaitNoticeDm)
  assert.equal(title.asyncWaitNoticeGroup, base.asyncWaitNoticeGroup)
  assert.equal(title.asyncReplyTitleMode, base.asyncReplyTitleMode)
})

test('async string drafts are dirty only when their normalized value differs', () => {
  const base = draftFromConfig(CONFIG)
  // Pure formatting differences normalize to what was saved: not dirty.
  assert.deepEqual(
    dirtyTextKeys(
      {
        ...base,
        asyncWaitNoticeDm: '   \n ',
        asyncWaitNoticeGroup: '  \t',
        asyncReplyTitleCustom: '  \r\n\t '
      },
      CONFIG
    ),
    []
  )
  assert.equal(isTextDraftDirty({ ...base, asyncWaitNoticeDm: '  ' }, CONFIG), false)

  assert.deepEqual(
    dirtyTextKeys({ ...base, asyncWaitNoticeDm: 'new dm' }, CONFIG),
    ['asyncWaitNoticeDm']
  )
  assert.deepEqual(
    dirtyTextKeys({ ...base, asyncWaitNoticeGroup: 'new group' }, CONFIG),
    ['asyncWaitNoticeGroup']
  )
  assert.deepEqual(
    dirtyTextKeys({ ...base, asyncReplyTitleCustom: 'new title' }, CONFIG),
    ['asyncReplyTitleCustom']
  )
  assert.equal(
    countDirtyTextKeys(
      {
        ...base,
        asyncWaitNoticeDm: 'new dm',
        asyncWaitNoticeGroup: 'new group',
        asyncReplyTitleCustom: 'new title'
      },
      CONFIG
    ),
    3
  )

  const saved: AppProfileView = {
    ...CONFIG,
    asyncWaitNoticeDm: 'line1\nline2',
    asyncWaitNoticeGroup: '群通知',
    asyncReplyTitleCustom: '自定义标题'
  }
  const clean = draftFromConfig(saved)
  // CRLF and surrounding whitespace for the saved text are equivalent.
  assert.deepEqual(
    dirtyTextKeys(
      {
        ...clean,
        asyncWaitNoticeDm: '  line1\r\nline2  ',
        asyncWaitNoticeGroup: ' 群通知 ',
        asyncReplyTitleCustom: '  自定义标题\r\n '
      },
      saved
    ),
    []
  )
  // Changing only the title mode is discrete, never a dirty text draft.
  assert.deepEqual(dirtyTextKeys({ ...clean, asyncReplyTitleMode: 'hidden' }, saved), [])
  // Truncated-over-limit text that normalizes to the saved value is clean too.
  const longSaved: AppProfileView = { ...CONFIG, asyncReplyTitleCustom: 'x'.repeat(120) }
  assert.equal(
    isTextDraftDirty(
      { ...draftFromConfig(longSaved), asyncReplyTitleCustom: `  ${'x'.repeat(130)}  ` },
      longSaved
    ),
    false
  )
})

test('revertTextDraft restores async strings but leaves the discrete title mode alone', () => {
  const saved: AppProfileView = {
    ...CONFIG,
    asyncWaitNoticeDm: 'saved dm',
    asyncWaitNoticeGroup: 'saved group',
    asyncReplyTitleMode: 'default',
    asyncReplyTitleCustom: 'saved title'
  }
  const draft = {
    ...draftFromConfig(saved),
    dmAllowlist: 'changed',
    asyncWaitNoticeDm: 'draft dm',
    asyncWaitNoticeGroup: 'draft group',
    asyncReplyTitleMode: 'hidden' as const,
    asyncReplyTitleCustom: 'draft title',
    botName: 'Keep Me'
  }
  const reverted = revertTextDraft(draft, saved)
  assert.equal(reverted.asyncWaitNoticeDm, 'saved dm')
  assert.equal(reverted.asyncWaitNoticeGroup, 'saved group')
  assert.equal(reverted.asyncReplyTitleCustom, 'saved title')
  assert.equal(reverted.asyncReplyTitleMode, 'hidden')
  assert.equal(reverted.dmAllowlist, idsToText(saved.dmAllowlist))
  assert.equal(reverted.botName, 'Keep Me')
  assert.equal(dirtyTextKeys(reverted, saved).length, 0)
})

test('text and discrete save inputs carry the async notice/title fields', () => {
  const saved: AppProfileView = {
    ...CONFIG,
    asyncWaitNoticeDm: 'saved dm',
    asyncWaitNoticeGroup: 'saved group',
    asyncReplyTitleMode: 'custom',
    asyncReplyTitleCustom: 'saved {bot}'
  }
  const draft = {
    ...draftFromConfig(saved),
    name: 'Half-typed name',
    enabled: false,
    appId: 'cli_half',
    domain: 'lark' as const,
    asyncWaitNoticeDm: '  new dm  ',
    asyncWaitNoticeGroup: 'new\r\ngroup',
    asyncReplyTitleMode: 'hidden' as const,
    asyncReplyTitleCustom: '  new\t{bot}\r\ntitle  '
  }
  const textInput = buildTextSaveInput(saved, draft)
  assert.equal(textInput.asyncWaitNoticeDm, 'new dm')
  assert.equal(textInput.asyncWaitNoticeGroup, 'new\ngroup')
  assert.equal(textInput.asyncReplyTitleMode, 'hidden')
  assert.equal(textInput.asyncReplyTitleCustom, 'new {bot} title')
  assert.equal(textInput.name, saved.name)
  assert.equal(textInput.enabled, saved.enabled)
  assert.equal(textInput.appId, saved.appId)
  assert.equal(textInput.domain, saved.domain)

  const discreteInput = buildDiscreteSaveInput(saved, { asyncReplyTitleMode: 'hidden' })
  assert.equal(discreteInput.asyncReplyTitleMode, 'hidden')
  assert.equal(discreteInput.asyncWaitNoticeDm, 'saved dm')
  assert.equal(discreteInput.asyncWaitNoticeGroup, 'saved group')
  assert.equal(discreteInput.asyncReplyTitleCustom, 'saved {bot}')
  assert.equal(discreteInput.name, saved.name)
  // An in-progress text draft never leaks into a discrete save.
  const fromDraft = buildTextSaveInput(saved, draft)
  assert.equal(fromDraft.asyncWaitNoticeDm, 'new dm')
  const second = buildDiscreteSaveInput(saved, { showProgress: true })
  assert.equal(second.asyncWaitNoticeDm, 'saved dm')
  assert.equal(second.asyncReplyTitleMode, 'custom')
})

test('isConfigDirty tracks async strings by normalizer and title mode directly', () => {
  const saved: AppProfileView = {
    ...CONFIG,
    asyncWaitNoticeDm: 'dm',
    asyncWaitNoticeGroup: 'group',
    asyncReplyTitleMode: 'custom',
    asyncReplyTitleCustom: 'title'
  }
  const draft = draftFromConfig(saved)
  assert.equal(isConfigDirty(draft, saved), false)
  assert.equal(isConfigDirty({ ...draft, asyncWaitNoticeDm: '  dm  ' }, saved), false)
  assert.equal(isConfigDirty({ ...draft, asyncWaitNoticeGroup: 'group\r\n' }, saved), false)
  assert.equal(isConfigDirty({ ...draft, asyncReplyTitleCustom: ' title ' }, saved), false)
  assert.equal(isConfigDirty({ ...draft, asyncReplyTitleMode: 'hidden' }, saved), true)
  assert.equal(isConfigDirty({ ...draft, asyncWaitNoticeDm: 'dm2' }, saved), true)
  assert.equal(isConfigDirty({ ...draft, asyncWaitNoticeGroup: 'group2' }, saved), true)
  assert.equal(isConfigDirty({ ...draft, asyncReplyTitleCustom: 'title2' }, saved), true)
  assert.equal(isConfigDirty(draftFromConfig(CONFIG), CONFIG), false)
})

test('mergeConfigIntoDraft keeps genuinely dirty async drafts and adopts normalized server values', () => {
  const previous: AppProfileView = {
    ...CONFIG,
    asyncWaitNoticeDm: 'prev dm',
    asyncWaitNoticeGroup: 'prev group',
    asyncReplyTitleMode: 'default',
    asyncReplyTitleCustom: 'prev title'
  }
  const base = draftFromConfig(previous)

  // Genuinely unsaved edits survive a server update, raw text preserved.
  const editing = {
    ...base,
    asyncWaitNoticeDm: '  my dm draft  ',
    asyncWaitNoticeGroup: 'my group draft',
    asyncReplyTitleCustom: 'my title draft'
  }
  const next: AppProfileView = {
    ...previous,
    botName: 'ServerBot',
    asyncWaitNoticeDm: 'server dm',
    asyncWaitNoticeGroup: 'server group',
    asyncReplyTitleCustom: 'server title'
  }
  const kept = mergeConfigIntoDraft(next, editing, previous, new Set())
  assert.equal(kept.asyncWaitNoticeDm, '  my dm draft  ')
  assert.equal(kept.asyncWaitNoticeGroup, 'my group draft')
  assert.equal(kept.asyncReplyTitleCustom, 'my title draft')
  assert.equal(kept.botName, 'ServerBot')

  // A draft that normalizes to the server's new value adopts the canonical text
  // and is no longer dirty.
  const normalizedToNext = {
    ...base,
    asyncWaitNoticeDm: '  server dm\r\n ',
    asyncWaitNoticeGroup: ' server group ',
    asyncReplyTitleCustom: '  server\ttitle  '
  }
  const adopted = mergeConfigIntoDraft(next, normalizedToNext, previous, new Set())
  assert.equal(adopted.asyncWaitNoticeDm, next.asyncWaitNoticeDm)
  assert.equal(adopted.asyncWaitNoticeGroup, next.asyncWaitNoticeGroup)
  assert.equal(adopted.asyncReplyTitleCustom, next.asyncReplyTitleCustom)
  assert.deepEqual(dirtyTextKeys(adopted, next), [])

  // A draft that still normalizes to `previous` and not to `next` follows the server.
  const untouched = mergeConfigIntoDraft(next, base, previous, new Set())
  assert.equal(untouched.asyncWaitNoticeDm, next.asyncWaitNoticeDm)
  assert.equal(untouched.asyncWaitNoticeGroup, next.asyncWaitNoticeGroup)
  assert.equal(untouched.asyncReplyTitleCustom, next.asyncReplyTitleCustom)

  // Each string key independently: only the matching key survives / adopts.
  const onlyDm = mergeConfigIntoDraft(
    next,
    { ...base, asyncWaitNoticeDm: 'server dm' },
    previous,
    new Set()
  )
  assert.equal(onlyDm.asyncWaitNoticeDm, 'server dm')
  assert.equal(onlyDm.asyncWaitNoticeGroup, 'server group')
  assert.equal(onlyDm.asyncReplyTitleCustom, 'server title')
})

test('mergeConfigIntoDraft keeps the optimistic title mode only while its save is pending', () => {
  const previous = CONFIG
  const next: AppProfileView = { ...CONFIG, asyncReplyTitleMode: 'custom' }
  const draft = { ...draftFromConfig(previous), asyncReplyTitleMode: 'hidden' as const }
  const pending = mergeConfigIntoDraft(next, draft, previous, new Set(['asyncReplyTitleMode']))
  assert.equal(pending.asyncReplyTitleMode, 'hidden')
  const settled = mergeConfigIntoDraft(next, draft, previous, new Set())
  assert.equal(settled.asyncReplyTitleMode, 'custom')
})

test('rollbackDiscreteDraft restores the async title mode only if it still matches the attempt', () => {
  const saved: AppProfileView = { ...CONFIG, asyncReplyTitleMode: 'default' }
  const draft = { ...draftFromConfig(saved), asyncReplyTitleMode: 'custom' as const }
  const rolledBack = rollbackDiscreteDraft(draft, { asyncReplyTitleMode: 'custom' }, saved, [
    'asyncReplyTitleMode'
  ])
  assert.equal(rolledBack.asyncReplyTitleMode, 'default')
  // A newer edit is left alone, matching the other discrete keys.
  const newer = { ...draft, asyncReplyTitleMode: 'hidden' as const }
  const kept = rollbackDiscreteDraft(newer, { asyncReplyTitleMode: 'custom' }, saved, [
    'asyncReplyTitleMode'
  ])
  assert.equal(kept.asyncReplyTitleMode, 'hidden')
})

test('v1.0 optional fields default safely for legacy worker profiles', () => {
  const draft = draftFromConfig(CONFIG)
  assert.equal(draft.groupReadOnlyAllowlist, '')
  assert.equal(draft.needsYouHoldWhenActive, false)
  assert.equal(draft.needsYouIdleMinutes, 5)
  assert.equal(draft.needsYouHoldMaxMinutes, 10)
  assert.equal(draft.needsYouUrgentMode, 'off')
  assert.equal(draft.needsYouUrgentAfterMinutes, 10)
  assert.equal(draft.groupThreadSticky, false)
  assert.equal(isConfigDirty(draft, CONFIG), false)
  assert.deepEqual(dirtyTextKeys(draft, CONFIG), [])

  // Out-of-range or damaged values normalize like the worker.
  const raw = draftFromConfig({
    ...CONFIG,
    needsYouIdleMinutes: 999,
    needsYouHoldMaxMinutes: 0,
    needsYouUrgentMode: 'bogus' as never,
    needsYouUrgentAfterMinutes: 'bogus' as never
  })
  assert.equal(raw.needsYouIdleMinutes, 60)
  assert.equal(raw.needsYouHoldMaxMinutes, 1)
  assert.equal(raw.needsYouUrgentMode, 'off')
  assert.equal(raw.needsYouUrgentAfterMinutes, 10)
})

test('v1.0 optional fields are dirty, auto-saved and deserialized independently', () => {
  const draft = draftFromConfig(CONFIG)
  assert.equal(isConfigDirty({ ...draft, groupReadOnlyAllowlist: 'oc_g=ou_r' }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, needsYouHoldWhenActive: true }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, needsYouIdleMinutes: 7 }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, needsYouHoldMaxMinutes: 20 }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, needsYouUrgentMode: 'on-timeout' }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, needsYouUrgentAfterMinutes: 15 }, CONFIG), true)
  assert.equal(isConfigDirty({ ...draft, groupThreadSticky: true }, CONFIG), true)

  const discrete = buildDiscreteSaveInput(CONFIG, {
    needsYouHoldWhenActive: true,
    needsYouIdleMinutes: 7,
    needsYouHoldMaxMinutes: 20,
    needsYouUrgentMode: 'on-timeout',
    needsYouUrgentAfterMinutes: 15,
    groupThreadSticky: true,
    groupReadOnlyAllowlist: 'oc_g=ou_r'
  })
  assert.equal(discrete.needsYouHoldWhenActive, true)
  assert.equal(discrete.needsYouIdleMinutes, 7)
  assert.equal(discrete.needsYouHoldMaxMinutes, 20)
  assert.equal(discrete.needsYouUrgentMode, 'on-timeout')
  assert.equal(discrete.needsYouUrgentAfterMinutes, 15)
  assert.equal(discrete.groupThreadSticky, true)
  // Textarea text never rides a discrete auto-save.
  assert.deepEqual(discrete.groupReadOnlyAllowlist, [])

  const textDraft = withTextDraft(draft, 'groupReadOnlyAllowlist', 'oc_g=ou_r\n# note')
  assert.deepEqual(dirtyTextKeys(textDraft, CONFIG), ['groupReadOnlyAllowlist'])
  assert.deepEqual(buildTextSaveInput(CONFIG, textDraft).groupReadOnlyAllowlist, ['oc_g=ou_r'])
  assert.equal(
    revertTextDraft(textDraft, { ...CONFIG, groupReadOnlyAllowlist: ['oc_g=ou_s'] })
      .groupReadOnlyAllowlist,
    'oc_g=ou_s'
  )

  // Pending optimistic values survive a server push; settled values adopt server.
  const next: AppProfileView = {
    ...CONFIG,
    needsYouHoldWhenActive: false,
    needsYouIdleMinutes: 5,
    needsYouHoldMaxMinutes: 10,
    needsYouUrgentMode: 'off',
    needsYouUrgentAfterMinutes: 10,
    groupThreadSticky: false
  }
  const optimistic = {
    ...draft,
    needsYouHoldWhenActive: true,
    needsYouUrgentMode: 'scratch' as never
  }
  const pendingKeys = new Set<DiscreteDraftKey>([
    'needsYouHoldWhenActive',
    'needsYouIdleMinutes',
    'needsYouHoldMaxMinutes',
    'needsYouUrgentMode',
    'needsYouUrgentAfterMinutes',
    'groupThreadSticky'
  ])
  const kept = mergeConfigIntoDraft(next, { ...draft, needsYouHoldWhenActive: true }, CONFIG, pendingKeys)
  assert.equal(kept.needsYouHoldWhenActive, true)
  const settled = mergeConfigIntoDraft(next, optimistic, CONFIG, new Set())
  assert.equal(settled.needsYouHoldWhenActive, false)
  assert.equal(settled.needsYouUrgentMode, 'off')

  const rolledBack = rollbackDiscreteDraft(
    {
      ...draft,
      needsYouHoldWhenActive: true,
      needsYouIdleMinutes: 8,
      needsYouHoldMaxMinutes: 20,
      needsYouUrgentMode: 'always',
      needsYouUrgentAfterMinutes: 15,
      groupThreadSticky: true
    },
    {
      needsYouHoldWhenActive: true,
      needsYouIdleMinutes: 8,
      needsYouHoldMaxMinutes: 20,
      needsYouUrgentMode: 'always',
      needsYouUrgentAfterMinutes: 15,
      groupThreadSticky: true
    },
    CONFIG,
    [
      'needsYouHoldWhenActive',
      'needsYouIdleMinutes',
      'needsYouHoldMaxMinutes',
      'needsYouUrgentMode',
      'needsYouUrgentAfterMinutes',
      'groupThreadSticky'
    ]
  )
  assert.equal(rolledBack.needsYouHoldWhenActive, false)
  assert.equal(rolledBack.needsYouIdleMinutes, 5)
  assert.equal(rolledBack.needsYouHoldMaxMinutes, 10)
  assert.equal(rolledBack.needsYouUrgentMode, 'off')
  assert.equal(rolledBack.needsYouUrgentAfterMinutes, 10)
  assert.equal(rolledBack.groupThreadSticky, false)

  // A newer edit to one of these fields is never undone by an older failure.
  const newer = {
    ...draft,
    needsYouIdleMinutes: 9,
    needsYouHoldMaxMinutes: 21,
    needsYouUrgentAfterMinutes: 16
  }
  const newerRolledBack = rollbackDiscreteDraft(
    newer,
    { needsYouIdleMinutes: 8, needsYouHoldMaxMinutes: 20, needsYouUrgentAfterMinutes: 15 },
    CONFIG,
    ['needsYouIdleMinutes', 'needsYouHoldMaxMinutes', 'needsYouUrgentAfterMinutes']
  )
  assert.equal(newerRolledBack.needsYouIdleMinutes, 9)
  assert.equal(newerRolledBack.needsYouHoldMaxMinutes, 21)
  assert.equal(newerRolledBack.needsYouUrgentAfterMinutes, 16)
})

test('group read-only draft keeps noncanonical text on same-value refresh and adopts changed server text', () => {
  const previous: AppProfileView = { ...CONFIG, groupReadOnlyAllowlist: ['oc_a=ou_1'] }
  const noncanonical = {
    ...draftFromConfig(previous),
    groupReadOnlyAllowlist: 'oc_a=ou_1\n# note\noc_broken,line'
  }
  // Same server value (a read-only push triggered by an unrelated auto-save)
  // must not overwrite the half-typed/comment-preserving draft text.
  const kept = mergeConfigIntoDraft(previous, noncanonical, previous, new Set())
  assert.equal(kept.groupReadOnlyAllowlist, noncanonical.groupReadOnlyAllowlist)
  assert.equal(isConfigDirty(kept, previous), false)

  // A canonical draft stays canonical and never sticks dirty.
  const canonical = { ...draftFromConfig(previous), groupReadOnlyAllowlist: 'oc_a=ou_1' }
  const stable = mergeConfigIntoDraft(previous, canonical, previous, new Set())
  assert.equal(stable.groupReadOnlyAllowlist, 'oc_a=ou_1')
  assert.equal(isConfigDirty(stable, previous), false)

  // When the server list really changes, its canonical text wins.
  const next: AppProfileView = { ...CONFIG, groupReadOnlyAllowlist: ['oc_b=ou_2'] }
  const adopted = mergeConfigIntoDraft(next, noncanonical, previous, new Set())
  assert.equal(adopted.groupReadOnlyAllowlist, 'oc_b=ou_2')
  assert.equal(isConfigDirty(adopted, next), false)
})

test('group read-only parsing canonicalizes, dedupes and enforces the 500 cap', () => {
  assert.deepEqual(
    parseGroupReadOnlyAllowlistText(
      ' # note\noc_a=ou_x\n  oc_b = ou_y  \noc_a=ou_x\nbad\noc_c=ou_z=extra\n*'
    ),
    ['oc_a=ou_x']
  )
  assert.equal(
    parseGroupReadOnlyAllowlistText('oc_b=ou_y\r\noc_a=ou_x\noc_b=ou_y').length,
    2
  )
  for (const bad of ['oc_a=ou_1,oc_b', 'oc_a,oc_b=ou_1', 'oc_a=ou_1,oc_b=ou_2']) {
    assert.deepEqual(parseGroupReadOnlyAllowlistText(bad), [], bad)
  }
  const many = Array.from({ length: 520 }, (_, index) => `oc_g${index}=ou_u${index}`)
  assert.equal(parseGroupReadOnlyAllowlistText(many.join('\n')).length, 500)

  assert.deepEqual(explicitDmTargetsInText('ou_b\nou_a\nou_b\n# c\nfoo\n'), ['ou_b', 'ou_a'])
})

test('upgrade links accept only official launcher URLs with clientID and addons', () => {
  const okFeishu =
    'https://open.feishu.cn/page/launcher?clientID=cli_abcdefgh&addons=AbC_123-xyz'
  const okLark =
    'https://open.larksuite.com/page/launcher?clientID=cli_abcd&addons=Zz9_-'
  assert.equal(isSafeUpgradeUrl(okFeishu), true)
  assert.equal(isSafeUpgradeUrl(okLark), true)
  assert.equal(isSafeUpgradeUrl(`  ${okFeishu}  `), true)
  for (const bad of [
    '',
    'http://open.feishu.cn/page/launcher?clientID=cli_abcdefgh&addons=abc',
    'https://evil.example/page/launcher?clientID=cli_abcdefgh&addons=abc',
    'https://open.feishu.cn/other?clientID=cli_abcdefgh&addons=abc',
    'https://open.feishu.cn/page/launcher?clientID=cli_abcdefgh&addons=abc&extra=1',
    'https://open.feishu.cn/page/launcher?addons=abc',
    'https://open.feishu.cn/page/launcher?clientID=cli_abcdefgh',
    'https://open.feishu.cn/page/launcher?clientID=bad&addons=abc',
    'https://open.feishu.cn/page/launcher?clientID=cli_abcdefgh&addons=',
    'https://open.feishu.cn/page/launcher?clientID=cli_abcdefgh&addons=abc#frag',
    'https://user:pass@open.feishu.cn/page/launcher?clientID=cli_abcdefgh&addons=abc',
    'https://open.feishu.cn:8443/page/launcher?clientID=cli_abcdefgh&addons=abc',
    'https://open.feishu.cn:443/page/launcher?clientID=cli_abcdefgh&addons=abc',
    'https://OPEN.FEISHU.CN/page/launcher?clientID=cli_abcdefgh&addons=abc',
    'https://open.feishu.cn\\page\\launcher?clientID=cli_abcdefgh&addons=abc',
    'https://open.feishu.cn/x/../page/launcher?clientID=cli_abcdefgh&addons=abc',
    'https://open.feishu.cn/page/launcher?clientID=cli_abcdefgh&addons=abc%5Fdef',
    'https://open.feishu.cn/page/launcher?clientID=cli_abcdefgh&addons=abc%2Fdef',
    'https://open.feishu.cn/page/launcher?clientID=cli_abc%5Fdef&addons=abc',
    'https://open.feishu.cn/page/launcher?clientID=cli_abcdefgh&addons=a%20b',
    'https://open.feishu.cn/page/launcher?clientID=cli_abcdefgh&addons=abc\n'
  ]) {
    assert.equal(isSafeUpgradeUrl(bad), false, bad)
  }
})

test('direct send reuses its request id while the Feishu target and normalized draft are unchanged', () => {
  const binding = {
    key: 'oc_chat\u0000thread:om_root',
    chatId: 'oc_chat',
    threadKey: 'om_root',
    orcaChatId: 'chat-1',
    botName: 'TestBot'
  }
  const signature = directSendSignature(binding, 'hello')
  let generated = 0
  const generate = () => `req-${++generated}`
  const first = resolveDirectSendRequest(undefined, signature, generate)
  assert.equal(first.requestId, 'req-1')
  // Retrying the same draft against the same Feishu target keeps the id so the
  // worker's dedupe cache can answer without replaying delivered cards.
  const retry = resolveDirectSendRequest(first, signature, generate)
  assert.equal(retry.requestId, 'req-1')
  assert.equal(generated, 1)
  // Rebinding the Orca session/bot does not change the Feishu delivery target.
  const reboundChat = { ...binding, orcaChatId: 'chat-2' }
  const reboundBot = { ...binding, botName: 'OtherBot' }
  assert.equal(directSendSignature(reboundChat, 'hello'), signature)
  assert.equal(directSendSignature(reboundBot, 'hello'), signature)
  // Whitespace, line endings and stripped control/format characters normalize
  // to the same body as the worker does.
  for (const draft of [
    '  hello  ',
    'hello\r\n',
    '\thello\n',
    'he\u0000llo',
    'he\u200bllo'
  ]) {
    assert.equal(directSendSignature(binding, draft), signature, JSON.stringify(draft))
  }
  // A real normalized content change or a different Feishu target gets a new id.
  const editedSignature = directSendSignature(binding, 'hello world')
  assert.notEqual(editedSignature, signature)
  assert.equal(resolveDirectSendRequest(first, editedSignature, generate).requestId, 'req-2')
  const changedTarget = directSendSignature({ ...binding, chatId: 'oc_other' }, 'hello')
  assert.notEqual(changedTarget, signature)
  assert.equal(resolveDirectSendRequest(first, changedTarget, generate).requestId, 'req-3')
  assert.equal(resolveDirectSendRequest(undefined, signature, generate).requestId, 'req-4')
})

test('a partial delivery keeps blocking after rebind, whitespace edits and edit-then-revert', () => {
  const binding = {
    key: 'oc_chat',
    chatId: 'oc_chat',
    threadKey: 'om_root',
    orcaChatId: 'chat-1',
    botName: 'TestBot'
  }
  const signature = directSendSignature(binding, 'report')
  const state = { partial: true, requestSignature: signature, requestId: 'req-1' }
  // Rebinding to another Orca chat keeps the same Feishu target and stays blocked.
  const rebound = { ...binding, orcaChatId: 'chat-2' }
  assert.equal(
    directSendBlockedByPartial(state, directSendSignature(rebound, 'report')),
    true
  )
  // Editing one character and then reverting to the original draft is blocked again.
  const edited = directSendSignature(binding, 'report!')
  assert.equal(directSendBlockedByPartial(state, edited), false)
  assert.equal(directSendBlockedByPartial(state, signature), true)
  // Adding or removing whitespace/newlines does not release the block.
  for (const draft of [' report ', 'report\n', 'report\r\n', '\treport']) {
    assert.equal(directSendSignature(binding, draft), signature, JSON.stringify(draft))
    assert.equal(directSendBlockedByPartial(state, directSendSignature(binding, draft)), true)
  }
  // A real normalized content change releases the block and yields a new request id.
  const changed = directSendSignature(binding, 'report updated')
  assert.equal(directSendBlockedByPartial(state, changed), false)
  const next = resolveDirectSendRequest(
    { requestId: 'req-1', signature },
    changed,
    () => 'req-new'
  )
  assert.equal(next.requestId, 'req-new')
  // Input edits clear transient feedback but keep partial/request identity.
  const editedState = clearDirectSendFeedback({
    sending: false,
    sent: true,
    error: 'partial failure',
    partial: true,
    requestId: 'req-1',
    requestSignature: signature
  })
  assert.equal(editedState.sent, undefined)
  assert.equal(editedState.error, undefined)
  assert.equal(editedState.partial, true)
  assert.equal(editedState.requestId, 'req-1')
  assert.equal(editedState.requestSignature, signature)
  // A non-partial state and a missing state never block sending.
  assert.equal(
    directSendBlockedByPartial({ partial: false, requestSignature: signature }, signature),
    false
  )
  assert.equal(directSendBlockedByPartial(undefined, signature), false)
})

test('uncertain direct-send guards and per-profile drafts survive tab and profile remounts', () => {
  const binding = {
    key: 'oc_chat',
    chatId: 'oc_chat',
    threadKey: '',
    orcaChatId: 'chat-1',
    botName: 'TestBot'
  }
  const signatureA = directSendSignature(binding, 'draft A')
  const signatureB = directSendSignature(binding, 'draft B')
  const store = new DirectSendDraftStore()
  store.setDraft('app_a', binding.key, 'draft A')
  store.setState('app_a', binding.key, signatureA, {
    sending: false,
    uncertain: true,
    requestId: 'req-a',
    requestSignature: signatureA
  })
  store.setDraft('app_b', binding.key, 'draft B')
  store.setState('app_b', binding.key, signatureB, {
    sending: false,
    partial: true,
    requestId: 'req-b',
    requestSignature: signatureB
  })

  // A remount (tab switch) reads the same per-profile draft and guard.
  const restoredA = store.states('app_a')[binding.key]?.[signatureA]
  assert.equal(restoredA?.uncertain, true)
  assert.equal(directSendBlockedByUncertain(restoredA, signatureA), true)
  assert.equal(directSendBlockedByRetryGuard(restoredA, signatureA), true)
  assert.equal(store.drafts('app_a')[binding.key], 'draft A')

  // Draft B in the same profile gets its own guard and does not overwrite A.
  store.setState('app_a', binding.key, signatureB, {
    sending: false,
    partial: true,
    requestId: 'req-b-a',
    requestSignature: signatureB
  })
  const afterB = store.states('app_a')[binding.key]
  assert.equal(afterB?.[signatureA]?.uncertain, true)
  assert.equal(afterB?.[signatureB]?.partial, true)
  assert.equal(directSendBlockedByRetryGuard(afterB?.[signatureA], signatureA), true)

  // Profiles are isolated; retaining the live profile drops a deleted one.
  assert.equal(store.drafts('app_b')[binding.key], 'draft B')
  assert.equal(store.states('app_b')[binding.key]?.[signatureA], undefined)
  store.retain(['app_a'])
  assert.deepEqual(store.drafts('app_b'), {})
  assert.deepEqual(store.states('app_b'), {})
})
