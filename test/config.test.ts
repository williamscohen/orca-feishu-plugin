import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_CONFIG,
  normalizeConfig,
  normalizeRefused,
  normalizeReplyTimeoutMinutes,
  normalizeStringList,
  REPLY_TIMEOUT_MINUTES,
  shouldReconnectOnSave
} from '../src/config'

test('allowlist text is trimmed, de-duplicated and comments are dropped', () => {
  assert.deepEqual(normalizeStringList([' ou_a \n# comment\nou_b', 'ou_a', '', 42]), ['ou_a', 'ou_b'])
  assert.deepEqual(normalizeStringList(' ou_a\nou_b\n'), ['ou_a', 'ou_b'])
  assert.deepEqual(normalizeStringList(42), [])
})

test('a damaged config falls back to defaults', () => {
  assert.deepEqual(normalizeConfig(null), DEFAULT_CONFIG)
  assert.deepEqual(normalizeConfig('nope'), DEFAULT_CONFIG)
  assert.deepEqual(normalizeConfig({ appId: 42, groupsEnabled: 'yes' }), DEFAULT_CONFIG)
})

test('a valid config is normalised, including string textareas', () => {
  assert.deepEqual(
    normalizeConfig({
      appId: ' cli_1 ',
      botName: ' Bot ',
      dmAllowlist: 'ou_a\nou_b',
      groupsEnabled: true,
      groupAllowlist: ['oc_1', 'oc_1'],
      groupSenderAllowlist: ' ou_trusted \n# note\nou_trusted'
    }),
    {
      appId: 'cli_1',
      domain: 'feishu',
      botName: 'Bot',
      dmAllowlist: ['ou_a', 'ou_b'],
      groupsEnabled: true,
      groupAllowlist: ['oc_1'],
      groupSenderAllowlist: ['ou_trusted'],
      groupReplyMode: 'in-place',
      routableBots: [],
      onItReaction: true,
      showProgress: false,
      replyTimeoutMinutes: 2
    }
  )
})

test('the domain defaults to feishu and only accepts lark explicitly', () => {
  assert.equal(DEFAULT_CONFIG.domain, 'feishu')
  assert.equal(normalizeConfig({}).domain, 'feishu')
  assert.equal(normalizeConfig({ domain: 'lark' }).domain, 'lark')
  assert.equal(normalizeConfig({ domain: 'Lark' }).domain, 'feishu')
  assert.equal(normalizeConfig({ domain: 42 }).domain, 'feishu')
})

test('the reply timeout is truncated and clamped to 1–60 minutes', () => {
  assert.deepEqual(REPLY_TIMEOUT_MINUTES, { min: 1, max: 60, default: 2 })
  assert.equal(DEFAULT_CONFIG.replyTimeoutMinutes, 2)
  assert.equal(normalizeConfig({}).replyTimeoutMinutes, 2)
  assert.equal(normalizeReplyTimeoutMinutes(undefined), 2)
  assert.equal(normalizeReplyTimeoutMinutes(null), 2)
  assert.equal(normalizeReplyTimeoutMinutes(Number.NaN), 2)
  assert.equal(normalizeReplyTimeoutMinutes(Number.POSITIVE_INFINITY), 2)
  assert.equal(normalizeReplyTimeoutMinutes('abc'), 2)
  assert.equal(normalizeReplyTimeoutMinutes(''), 2)
  assert.equal(normalizeReplyTimeoutMinutes('   '), 2)
  assert.equal(normalizeReplyTimeoutMinutes(0), 1)
  assert.equal(normalizeReplyTimeoutMinutes(-3), 1)
  assert.equal(normalizeReplyTimeoutMinutes(1000), 60)
  assert.equal(normalizeReplyTimeoutMinutes(2.9), 2)
  assert.equal(normalizeReplyTimeoutMinutes('10'), 10)
  assert.equal(normalizeReplyTimeoutMinutes(60), 60)
})

test('the group sender allowlist defaults empty and only accepts strings', () => {
  assert.deepEqual(DEFAULT_CONFIG.groupSenderAllowlist, [])
  assert.deepEqual(normalizeConfig({}).groupSenderAllowlist, [])
  assert.deepEqual(normalizeConfig({ groupSenderAllowlist: 42 }).groupSenderAllowlist, [])
  assert.deepEqual(
    normalizeConfig({ groupSenderAllowlist: ['ou_a', 42, 'ou_a'] }).groupSenderAllowlist,
    ['ou_a']
  )
})

test('the group reply mode defaults in place and only accepts owner-dm explicitly', () => {
  assert.equal(DEFAULT_CONFIG.groupReplyMode, 'in-place')
  assert.equal(normalizeConfig({}).groupReplyMode, 'in-place')
  assert.equal(normalizeConfig({ groupReplyMode: 'owner-dm' }).groupReplyMode, 'owner-dm')
  assert.equal(normalizeConfig({ groupReplyMode: 'OWNER-DM' }).groupReplyMode, 'in-place')
  assert.equal(normalizeConfig({ groupReplyMode: 42 }).groupReplyMode, 'in-place')
})

test('onItReaction defaults on and only an explicit false turns it off', () => {
  assert.equal(DEFAULT_CONFIG.onItReaction, true)
  assert.equal(normalizeConfig({}).onItReaction, true)
  assert.equal(normalizeConfig({ onItReaction: false }).onItReaction, false)
  assert.equal(normalizeConfig({ onItReaction: 'no' }).onItReaction, true)
  assert.equal(normalizeConfig({ onItReaction: 0 }).onItReaction, true)
})

test('routableBots is a bounded, de-duplicated name list', () => {
  assert.deepEqual(DEFAULT_CONFIG.routableBots, [])
  assert.deepEqual(normalizeConfig({}).routableBots, [])
  assert.deepEqual(
    normalizeConfig({ routableBots: ['Bot B', ' bot b ', 'Bot A', 42] }).routableBots,
    ['Bot B', 'bot b', 'Bot A']
  )
})

test('showProgress defaults to false and only an explicit true enables it', () => {
  assert.equal(normalizeConfig({}).showProgress, false)
  assert.equal(normalizeConfig({ showProgress: true }).showProgress, true)
  assert.equal(normalizeConfig({ showProgress: false }).showProgress, false)
  assert.equal(normalizeConfig({ showProgress: 'no' }).showProgress, false)
  assert.equal(normalizeConfig({ showProgress: 1 }).showProgress, false)
  assert.equal(normalizeConfig(null).showProgress, false)
  assert.equal(DEFAULT_CONFIG.showProgress, false)
})

test('shouldReconnectOnSave only fires for an open channel, a changed App ID and no skip', () => {
  const changed = {
    hasChannel: true,
    previousAppId: 'cli_old',
    nextAppId: 'cli_new',
    skipReconnect: false
  }
  assert.equal(shouldReconnectOnSave(changed), true)
  assert.equal(shouldReconnectOnSave({ ...changed, hasChannel: false }), false)
  assert.equal(shouldReconnectOnSave({ ...changed, nextAppId: 'cli_old' }), false)
  assert.equal(shouldReconnectOnSave({ ...changed, skipReconnect: true }), false)
  // An absent flag behaves like an explicit false.
  assert.equal(
    shouldReconnectOnSave({
      hasChannel: true,
      previousAppId: 'cli_old',
      nextAppId: 'cli_new'
    }),
    true
  )
})

test('the last-refused helper accepts only a source id', () => {
  assert.deepEqual(normalizeRefused({ kind: 'dm', id: 'ou_a', at: 5 }), {
    kind: 'dm',
    id: 'ou_a',
    at: 5
  })
  assert.deepEqual(normalizeRefused({ kind: 'group', id: 'oc_1' }), {
    kind: 'group',
    id: 'oc_1',
    at: 0
  })
  assert.deepEqual(normalizeRefused({ kind: 'group-sender', id: 'ou_member' }), {
    kind: 'group-sender',
    id: 'ou_member',
    at: 0
  })
  assert.equal(normalizeRefused({ kind: 'other', id: 'x' }), null)
  assert.equal(normalizeRefused({ kind: 'dm', id: '  ' }), null)
  assert.equal(normalizeRefused(null), null)
})
