// Pure HTML-panel state: no Preact, no DOM, no Orca test host.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ConfigView, QrUpdateEvent } from '../src/protocol'
import {
  appendAllowedId,
  appendRefusedToDraft,
  buildDiscreteSaveInput,
  buildRefusedSaveInput,
  buildTextSaveInput,
  countDirtyTextKeys,
  decideView,
  dirtyTextKeys,
  draftFromConfig,
  draftToInput,
  idsToText,
  INITIAL_QR_STATE,
  isConfigDirty,
  mergeConfigIntoDraft,
  parseIdLines,
  qrReducer,
  revertTextDraft,
  rollbackDiscreteDraft,
  withTextDraft,
  type QrState
} from '../src/panel/state'

const CONFIG: ConfigView = {
  appId: 'cli_example',
  domain: 'feishu',
  botName: 'TestBot',
  dmAllowlist: ['ou_a', 'ou_b'],
  groupsEnabled: true,
  groupAllowlist: ['oc_a'],
  groupSenderAllowlist: ['ou_group'],
  groupReplyMode: 'in-place',
  routableBots: [],
  onItReaction: true,
  showProgress: false,
  replyTimeoutMinutes: 2,
  hasSecret: true
}

test('decideView needs both an app id and a stored secret', () => {
  assert.equal(decideView({ appId: '', hasSecret: false }), 'setup')
  assert.equal(decideView({ appId: 'cli_1', hasSecret: false }), 'setup')
  assert.equal(decideView({ appId: '', hasSecret: true }), 'setup')
  assert.equal(decideView({ appId: '   ', hasSecret: true }), 'setup')
  assert.equal(decideView({ appId: 'cli_1', hasSecret: true }), 'settings')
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

test('draftFromConfig and draftToInput round-trip normalized values', () => {
  const draft = draftFromConfig(CONFIG)
  assert.deepEqual(parseIdLines(draft.dmAllowlist), ['ou_a', 'ou_b'])
  assert.deepEqual(draftToInput(draft), {
    appId: 'cli_example',
    domain: 'feishu',
    botName: 'TestBot',
    dmAllowlist: ['ou_a', 'ou_b'],
    groupsEnabled: true,
    groupAllowlist: ['oc_a'],
    groupSenderAllowlist: ['ou_group'],
    groupReplyMode: 'in-place',
    routableBots: [],
    onItReaction: true,
    showProgress: false,
    replyTimeoutMinutes: 2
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
  const next: ConfigView = {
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

test('server normalization wins over a stale draft when nothing is in flight', () => {
  const capped = Array.from({ length: 20 }, (_, index) => `bot_${index}`)
  const previous: ConfigView = { ...CONFIG, routableBots: capped }
  const draft = { ...draftFromConfig(previous), routableBots: [...capped, 'bot_extra'] }
  // The server clipped the list back to exactly what `previous` already had.
  const next: ConfigView = { ...previous, routableBots: [...capped] }

  const merged = mergeConfigIntoDraft(next, draft, previous, new Set())
  assert.deepEqual(merged.routableBots, capped)
})

test('an in-flight discrete key keeps its optimistic value over the server', () => {
  const capped = Array.from({ length: 20 }, (_, index) => `bot_${index}`)
  const previous: ConfigView = { ...CONFIG, routableBots: capped }
  const draft = { ...draftFromConfig(previous), routableBots: [...capped, 'bot_extra'] }
  const next: ConfigView = { ...previous, routableBots: [...capped] }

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
