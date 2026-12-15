import test from 'node:test'
import assert from 'node:assert/strict'
import { parseMappingKey } from '../src/route'
import {
  buildSessionBinding,
  canSwitchSession,
  sessionBotOf,
  sessionScopeOf,
  sortSessions,
  type SessionBindingView
} from '../src/session'
import type { ChatMapping } from '../src/mapping'
import { SessionSwitchGate } from '../src/session-gate'

const PRIMARY = 'TestBot'

test('parseMappingKey decodes every key shape mappingKey writes', () => {
  assert.deepEqual(parseMappingKey('oc_dm'), { chatId: 'oc_dm', botName: '', threadKey: '' })
  assert.deepEqual(parseMappingKey('oc_dm\u0000OtherBot'), {
    chatId: 'oc_dm',
    botName: 'OtherBot',
    threadKey: ''
  })
  assert.deepEqual(parseMappingKey('oc_group\u0000thread:root-1'), {
    chatId: 'oc_group',
    botName: '',
    threadKey: 'root-1'
  })
  assert.deepEqual(parseMappingKey('oc_group\u0000OtherBot\u0000thread:root-1'), {
    chatId: 'oc_group',
    botName: 'OtherBot',
    threadKey: 'root-1'
  })
  // Surrounding whitespace in the bot segment is trimmed, never treated as a
  // different bot than the configured name.
  assert.equal(parseMappingKey('oc_dm\u0000 OtherBot ')?.botName, 'OtherBot')
})

test('parseMappingKey rejects malformed or out-of-range keys', () => {
  for (const key of [
    '',
    '\u0000',
    '\u0000Bot',
    'oc_a\u0000Bot\u0000thread:x\u0000extra',
    'oc_a\u0000Bot\u0000not-a-thread'
  ]) {
    assert.equal(parseMappingKey(key), null, `${JSON.stringify(key)} must be rejected`)
  }
})

test('scope metadata distinguishes DM, group and topic; legacy rows stay unknown', () => {
  const dm = parseMappingKey('oc_dm')!
  const group = parseMappingKey('oc_group')!
  const topic = parseMappingKey('oc_group\u0000thread:root-1')!
  assert.equal(
    sessionScopeOf({ orcaChatId: 'c', updatedAt: 1, scope: { chatType: 'p2p' } }, dm),
    'dm'
  )
  assert.equal(
    sessionScopeOf({ orcaChatId: 'c', updatedAt: 1, scope: { chatType: 'group' } }, group),
    'group'
  )
  assert.equal(
    sessionScopeOf({ orcaChatId: 'c', updatedAt: 1, scope: { chatType: 'group' } }, topic),
    'topic'
  )
  // A thread dimension in the key is authoritative even without metadata.
  assert.equal(sessionScopeOf({ orcaChatId: 'c', updatedAt: 1 }, topic), 'topic')
  // Without metadata and without a thread, guessing DM vs group would be wrong.
  assert.equal(sessionScopeOf({ orcaChatId: 'c', updatedAt: 1 }, dm), 'unknown')
})

test('an explicit bot key belongs to its routed bot; a bare key belongs to the current primary', () => {
  const routed = parseMappingKey('oc_dm\u0000OtherBot')!
  // Stale scope metadata never overrides an explicit routed bot segment.
  assert.equal(
    sessionBotOf({ orcaChatId: 'c', updatedAt: 1, scope: { chatType: 'p2p', botName: 'Scoped' } }, routed, PRIMARY),
    'OtherBot'
  )
  assert.equal(sessionBotOf({ orcaChatId: 'c', updatedAt: 1 }, routed, PRIMARY), 'OtherBot')
  // A bare key is the primary bot's legacy shape. After the primary is renamed,
  // ownership follows the current primary, not the old scope.botName.
  const bare = parseMappingKey('oc_dm')!
  assert.equal(
    sessionBotOf({ orcaChatId: 'c', updatedAt: 1, scope: { chatType: 'p2p', botName: 'OldPrimary' } }, bare, 'NewPrimary'),
    'NewPrimary'
  )
  assert.equal(sessionBotOf({ orcaChatId: 'c', updatedAt: 1 }, bare, PRIMARY), PRIMARY)
  // With no current primary configured, a stale scope name is not trusted.
  assert.equal(
    sessionBotOf({ orcaChatId: 'c', updatedAt: 1, scope: { chatType: 'p2p', botName: 'OldPrimary' } }, bare, ''),
    ''
  )
})

test('a binding view carries only display data, never message text or a secret', () => {
  const mapping: ChatMapping = {
    orcaChatId: 'chat-1',
    updatedAt: 42,
    scope: { chatType: 'group', chatName: 'security-group', botName: 'TestBot' }
  }
  const parsed = parseMappingKey('oc_group\u0000thread:root-1')!
  const view = buildSessionBinding({
    key: 'oc_group\u0000thread:root-1',
    mapping,
    parsed,
    primaryBot: PRIMARY,
    busy: false,
    status: 'open',
    title: '  Release planning  '
  })
  assert.deepEqual(view, {
    key: 'oc_group\u0000thread:root-1',
    scope: 'topic',
    chatId: 'oc_group',
    botName: 'TestBot',
    threadKey: 'root-1',
    chatName: 'security-group',
    orcaChatId: 'chat-1',
    orcaChatTitle: 'Release planning',
    status: 'open',
    updatedAt: 42,
    busy: false
  })
  assert.deepEqual(
    Object.keys(view).sort(),
    [
      'botName',
      'busy',
      'chatId',
      'chatName',
      'key',
      'orcaChatId',
      'orcaChatTitle',
      'scope',
      'status',
      'threadKey',
      'updatedAt'
    ].sort()
  )
})

test('a legacy mapping without metadata is still listed, as unknown', () => {
  const view = buildSessionBinding({
    key: 'oc_legacy',
    mapping: { orcaChatId: 'chat-1', updatedAt: 7 },
    parsed: parseMappingKey('oc_legacy')!,
    primaryBot: PRIMARY,
    busy: false,
    status: 'missing',
    title: null
  })
  assert.equal(view.scope, 'unknown')
  assert.equal(view.status, 'missing')
  assert.equal(view.botName, PRIMARY)
  assert.equal('chatName' in view, false)
  assert.equal('orcaChatTitle' in view, false)
})

test('sessions sort DM, group, topic, legacy, then by display name', () => {
  const make = (
    key: string,
    scope: SessionBindingView['scope'],
    chatName?: string
  ): SessionBindingView => ({
    key,
    scope,
    chatId: key.split('\u0000')[0]!,
    botName: PRIMARY,
    orcaChatId: 'chat-1',
    status: 'open',
    updatedAt: 1,
    busy: false,
    ...(chatName ? { chatName } : {})
  })
  const sorted = sortSessions([
    make('oc_u', 'unknown'),
    make('oc_t', 'topic'),
    make('oc_g2', 'group', 'Beta'),
    make('oc_g1', 'group', 'Alpha'),
    make('oc_d2', 'dm', 'Zed'),
    make('oc_d1', 'dm', 'Amy')
  ])
  assert.deepEqual(
    sorted.map((view) => view.key),
    ['oc_d1', 'oc_d2', 'oc_g1', 'oc_g2', 'oc_t', 'oc_u']
  )
})

test('a binding may switch only when it exists and is completely idle', () => {
  assert.equal(canSwitchSession({ busy: false, status: 'open' }), true)
  assert.equal(canSwitchSession({ busy: false, status: 'unknown' }), true)
  assert.equal(canSwitchSession({ busy: true, status: 'open' }), false)
  assert.equal(canSwitchSession({ busy: false, status: 'closed' }), false)
  assert.equal(canSwitchSession({ busy: false, status: 'missing' }), false)
})

test('the session switch gate is exclusive per key and releases idempotently', () => {
  const gate = new SessionSwitchGate()
  const first = gate.tryBegin('oc_a')!
  assert.ok(first)
  assert.equal(gate.isSwitching('oc_a'), true)
  assert.equal(gate.tryBegin('oc_a'), null)
  // A different key has its own local gate.
  const other = gate.tryBegin('oc_b')!
  assert.ok(other)
  first.release()
  first.release()
  assert.equal(gate.isSwitching('oc_a'), false)
  assert.equal(gate.isSwitching('oc_b'), true)
  const again = gate.tryBegin('oc_a')
  assert.ok(again)
  other.release()
  again.release()
  assert.equal(gate.isSwitching('oc_b'), false)
  assert.equal(gate.isSwitching(''), false)
  assert.equal(gate.tryBegin(''), null)
})
