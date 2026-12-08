// Pure HTML-panel state: no Preact, no DOM, no Orca test host.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ConfigView, QrUpdateEvent } from '../src/protocol'
import {
  appendAllowedId,
  decideView,
  draftFromConfig,
  draftToInput,
  idsToText,
  INITIAL_QR_STATE,
  isConfigDirty,
  parseIdLines,
  qrReducer,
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
