import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ASYNC_REPLY_TITLE_MODES,
  DEFAULT_APP_NAME,
  DEFAULT_CONFIG,
  DEFAULT_PROFILE_ID,
  emptyAppProfile,
  findDuplicateAppId,
  isAsyncReplyTitleMode,
  isBlankAppProfile,
  isValidProfileId,
  mappingKeyForProfile,
  MAX_APPS,
  MAX_ASYNC_REPLY_TITLE_LENGTH,
  MAX_ASYNC_WAIT_NOTICE_LENGTH,
  nextProfileId,
  normalizeAppProfile,
  normalizeAppProfiles,
  normalizeAsyncReplyTitleCustom,
  normalizeAsyncReplyTitleMode,
  normalizeAsyncWaitNotice,
  normalizeConfig,
  normalizeGroupContextMode,
  normalizeNeedsYouHoldMaxMinutes,
  normalizeNeedsYouIdleMinutes,
  normalizeNeedsYouUrgentAfterMinutes,
  normalizeNeedsYouUrgentMode,
  normalizeRefused,
  normalizeReplyTimeoutMinutes,
  normalizeStringList,
  profileDisplayName,
  refusedHistoryKeyForProfile,
  REPLY_TIMEOUT_MINUTES,
  SECRET_KEY,
  secretKeyForProfile,
  shouldReconnectOnSave,
  shouldReconnectProfileChange,
  STORAGE_KEYS,
  decisionCardsKeyForProfile
} from '../src/config'

test('allowlist text is trimmed, de-duplicated and comments are dropped', () => {
  assert.deepEqual(normalizeStringList([' ou_a \n# comment\nou_b', 'ou_a', '', 42]), ['ou_a', 'ou_b'])
  assert.deepEqual(normalizeStringList(' ou_a\nou_b\n'), ['ou_a', 'ou_b'])
  assert.deepEqual(normalizeStringList(42), [])
})

test('a damaged config falls back to defaults', () => {
  const expected = {
    ...DEFAULT_CONFIG,
    groupContextMode: 'incremental',
    needsYouHoldWhenActive: false,
    needsYouIdleMinutes: 5,
    needsYouHoldMaxMinutes: 10,
    needsYouUrgentMode: 'off',
    needsYouUrgentAfterMinutes: 10,
    groupReadOnlyAllowlist: [],
    groupThreadSticky: false
  }
  assert.deepEqual(normalizeConfig(null), expected)
  assert.deepEqual(normalizeConfig('nope'), expected)
  assert.deepEqual(normalizeConfig({ appId: 42, groupsEnabled: 'yes' }), expected)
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
      groupThreadMode: false,
      groupReadOnlyAllowlist: [],
      groupThreadSticky: false,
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
      needsYouHoldWhenActive: false,
      needsYouIdleMinutes: 5,
      needsYouHoldMaxMinutes: 10,
      needsYouUrgentMode: 'off',
      needsYouUrgentAfterMinutes: 10
    }
  )
})

test('Phase 1 presence and urgent fields normalize to safe defaults and clamped ranges', () => {
  const base = normalizeConfig({})
  assert.equal(base.needsYouHoldWhenActive, false)
  assert.equal(base.needsYouIdleMinutes, 5)
  assert.equal(base.needsYouHoldMaxMinutes, 10)
  assert.equal(base.needsYouUrgentMode, 'off')
  assert.equal(base.needsYouUrgentAfterMinutes, 10)
  assert.equal(normalizeConfig({ needsYouHoldWhenActive: 'yes' }).needsYouHoldWhenActive, false)
  assert.equal(normalizeConfig({ needsYouHoldWhenActive: true }).needsYouHoldWhenActive, true)
  assert.equal(normalizeNeedsYouIdleMinutes(0), 1)
  assert.equal(normalizeNeedsYouIdleMinutes(-2), 1)
  assert.equal(normalizeNeedsYouIdleMinutes(61), 60)
  assert.equal(normalizeNeedsYouIdleMinutes('12'), 12)
  assert.equal(normalizeNeedsYouIdleMinutes('bad'), 5)
  assert.equal(normalizeNeedsYouHoldMaxMinutes(0), 1)
  assert.equal(normalizeNeedsYouHoldMaxMinutes(999), 240)
  assert.equal(normalizeNeedsYouHoldMaxMinutes(undefined), 10)
  assert.equal(normalizeNeedsYouUrgentAfterMinutes(0), 1)
  assert.equal(normalizeNeedsYouUrgentAfterMinutes(500), 120)
  assert.equal(normalizeNeedsYouUrgentAfterMinutes('bad'), 10)
  assert.equal(normalizeNeedsYouUrgentMode('always'), 'always')
  assert.equal(normalizeNeedsYouUrgentMode('on-timeout'), 'on-timeout')
  assert.equal(normalizeNeedsYouUrgentMode('phone'), 'off')
  assert.equal(normalizeConfig({ needsYouUrgentMode: 'on-timeout' }).needsYouUrgentMode, 'on-timeout')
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

test('a live app reconnects on an App ID or domain change, and re-enabling reconnects', () => {
  const previous = { appId: 'cli_old', domain: 'feishu' as const, enabled: true }
  const appIdChange = { ...previous, appId: 'cli_new' }
  const domainChange = { ...previous, domain: 'lark' as const }
  const live = { hasChannel: true, hasSecret: true }

  assert.equal(shouldReconnectProfileChange(previous, appIdChange, live), true)
  assert.equal(shouldReconnectProfileChange(previous, domainChange, live), true)
  // Nothing changed, no channel, or a panel-driven connect skips the reconnect.
  assert.equal(shouldReconnectProfileChange(previous, previous, live), false)
  assert.equal(
    shouldReconnectProfileChange(previous, appIdChange, { hasChannel: false, hasSecret: true }),
    false
  )
  assert.equal(
    shouldReconnectProfileChange(previous, appIdChange, { ...live, skipReconnect: true }),
    false
  )

  const disabled = { ...previous, enabled: false }
  // Re-enabling reconnects only when a secret is actually stored.
  assert.equal(
    shouldReconnectProfileChange(disabled, previous, { hasChannel: false, hasSecret: true }),
    true
  )
  assert.equal(
    shouldReconnectProfileChange(disabled, previous, { hasChannel: false, hasSecret: false }),
    false
  )
  assert.equal(
    shouldReconnectProfileChange(disabled, previous, {
      hasChannel: false,
      hasSecret: true,
      skipReconnect: true
    }),
    false
  )
})

test('a v0.3.x single app migrates losslessly to the default profile', () => {
  const legacy = {
    appId: 'cli_legacy',
    domain: 'lark',
    botName: 'LegacyBot',
    dmAllowlist: ['ou_a'],
    groupsEnabled: true,
    groupAllowlist: ['oc_a'],
    groupSenderAllowlist: ['ou_member'],
    groupReplyMode: 'owner-dm',
    routableBots: ['Other'],
    onItReaction: false,
    showProgress: true,
    replyTimeoutMinutes: 9
  }
  const { apps, migrated } = normalizeAppProfiles(legacy)
  assert.equal(migrated, true)
  assert.equal(apps.length, 1)
  assert.equal(apps[0].id, DEFAULT_PROFILE_ID)
  // Every old value survives: secret key and mapping key stay the legacy ones.
  assert.deepEqual(
    { ...apps[0], id: undefined, name: undefined, enabled: undefined },
    {
      ...normalizeConfig(legacy),
      id: undefined,
      name: undefined,
      enabled: undefined
    }
  )
  assert.equal(apps[0].name, 'LegacyBot')
  assert.equal(apps[0].enabled, true)

  const fresh = normalizeAppProfiles({ apps: [legacy, { id: 'app_two', appId: 'cli_two' }] })
  assert.equal(fresh.migrated, false)
  assert.equal(fresh.apps.length, 2)
  assert.equal(fresh.apps[1].id, 'app_two')
  // No stored config still yields one empty default profile, not zero.
  assert.equal(normalizeAppProfiles(null).apps.length, 1)
  assert.equal(normalizeAppProfiles(null).apps[0].id, DEFAULT_PROFILE_ID)
})

test('profiles cap at MAX_APPS and duplicate ids are repaired', () => {
  assert.equal(MAX_APPS, 10)
  const many = Array.from({ length: 14 }, (_, index) => ({ id: 'same', appId: `cli_${index}` }))
  const { apps } = normalizeAppProfiles({ apps: many })
  assert.equal(apps.length, MAX_APPS)
  assert.equal(new Set(apps.map((app) => app.id)).size, MAX_APPS)
  for (const app of apps) assert.match(app.id, /^[a-zA-Z0-9_-]{1,48}$/)
})

test('the default profile keeps legacy keys; every other profile is isolated', () => {
  assert.equal(secretKeyForProfile(DEFAULT_PROFILE_ID), SECRET_KEY)
  assert.equal(mappingKeyForProfile(DEFAULT_PROFILE_ID), STORAGE_KEYS.mappings)
  assert.equal(
    refusedHistoryKeyForProfile(DEFAULT_PROFILE_ID),
    STORAGE_KEYS.refusedHistory
  )
  assert.equal(secretKeyForProfile('app_abc'), `${SECRET_KEY}.app_abc`)
  assert.equal(mappingKeyForProfile('app_abc'), `${STORAGE_KEYS.mappings}.app_abc`)
  assert.equal(
    refusedHistoryKeyForProfile('app_abc'),
    `${STORAGE_KEYS.refusedHistory}.app_abc`
  )
  assert.notEqual(secretKeyForProfile('app_a'), secretKeyForProfile('app_b'))
})

test('two different profiles may not share a non-empty App ID', () => {
  assert.equal(findDuplicateAppId([{ appId: 'cli_1' }, { appId: 'cli_1' }]), 'cli_1')
  assert.equal(findDuplicateAppId([{ appId: '' }, { appId: '' }]), null)
  assert.equal(findDuplicateAppId([{ appId: ' cli_1 ' }, { appId: 'cli_1' }]), 'cli_1')
  assert.equal(findDuplicateAppId([{ appId: 'cli_1' }, { appId: 'cli_2' }]), null)
})

test('profile ids and display names are validated and bounded', () => {
  assert.equal(isValidProfileId('default'), true)
  assert.equal(isValidProfileId('app_1234'), true)
  assert.equal(isValidProfileId('bad id'), false)
  assert.equal(isValidProfileId(''), false)
  assert.equal(isValidProfileId('x'.repeat(49)), false)
  assert.equal(isValidProfileId(42), false)

  const id = nextProfileId(['app_12345678'])
  assert.match(id, /^[a-zA-Z0-9_-]{1,48}$/)
  assert.notEqual(id, 'app_12345678')

  const fallback = normalizeAppProfile({ appId: 'cli_1', botName: 'MyBot' }, 'app_fallback')
  assert.equal(fallback.id, 'app_fallback')
  assert.equal(fallback.name, 'MyBot')
  assert.equal(normalizeAppProfile({}, 'app_fallback').name, 'Feishu App')
  assert.equal(profileDisplayName({ name: 'Named', botName: 'Bot' }), 'Named')
  assert.equal(profileDisplayName({ name: '', botName: 'Bot' }), 'Bot')
  assert.equal(profileDisplayName({ name: '', botName: '' }), 'Feishu App')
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

test('group thread mode defaults off and only an explicit true enables it', () => {
  assert.equal(DEFAULT_CONFIG.groupThreadMode, false)
  assert.equal(normalizeConfig({}).groupThreadMode, false)
  assert.equal(normalizeConfig({ groupThreadMode: true }).groupThreadMode, true)
  assert.equal(normalizeConfig({ groupThreadMode: 'yes' }).groupThreadMode, false)
  assert.equal(normalizeConfig({ groupThreadMode: 1 }).groupThreadMode, false)
})

test('async push and item cards default on; only an explicit false disables them', () => {
  assert.equal(DEFAULT_CONFIG.asyncPushEnabled, true)
  assert.equal(DEFAULT_CONFIG.itemCardsEnabled, true)
  assert.equal(normalizeConfig({}).asyncPushEnabled, true)
  assert.equal(normalizeConfig({ asyncPushEnabled: false }).asyncPushEnabled, false)
  assert.equal(normalizeConfig({ asyncPushEnabled: 'no' }).asyncPushEnabled, true)
  assert.equal(normalizeConfig({}).itemCardsEnabled, true)
  assert.equal(normalizeConfig({ itemCardsEnabled: false }).itemCardsEnabled, false)
  assert.equal(normalizeConfig({ itemCardsEnabled: 0 }).itemCardsEnabled, true)
})

test('image transfer defaults on and is independent from the other switches', () => {
  assert.equal(DEFAULT_CONFIG.imageTransferEnabled, true)
  assert.equal(normalizeConfig({}).imageTransferEnabled, true)
  assert.equal(normalizeConfig({ imageTransferEnabled: false }).imageTransferEnabled, false)
  assert.equal(normalizeConfig({ imageTransferEnabled: 'off' }).imageTransferEnabled, true)
  // Turning it off does not touch auto-save or async push.
  const value = normalizeConfig({ imageTransferEnabled: false, asyncPushEnabled: true })
  assert.equal(value.imageTransferEnabled, false)
  assert.equal(value.asyncPushEnabled, true)
})

test('replyCardMode defaults to smart and only accepts the four documented modes', () => {
  assert.equal(DEFAULT_CONFIG.replyCardMode, 'smart')
  assert.equal(normalizeConfig({}).replyCardMode, 'smart')
  for (const mode of ['smart', 'compact', 'expanded', 'classic'] as const) {
    assert.equal(normalizeConfig({ replyCardMode: mode }).replyCardMode, mode)
  }
  // Damaged or unknown values fall back without changing any other switch.
  const damaged = normalizeConfig({ replyCardMode: 'wide', imageTransferEnabled: false })
  assert.equal(damaged.replyCardMode, 'smart')
  assert.equal(damaged.imageTransferEnabled, false)
  assert.equal(normalizeConfig({ replyCardMode: 42 }).replyCardMode, 'smart')
})

test('changing the reply reading mode never reconnects the channel', () => {
  const previous = { appId: 'cli_1', domain: 'feishu' as const, enabled: true }
  const next = { ...previous, replyCardMode: 'expanded' as const }
  assert.equal(
    shouldReconnectProfileChange(previous, next, { hasChannel: true, hasSecret: true }),
    false
  )
})

test('an app display name drops control characters and is capped at 80 units', () => {
  const cleaned = normalizeAppProfile(
    { appId: 'cli_1', name: '  Hello\u0001\u202E World  ' },
    'app_x'
  )
  assert.equal(cleaned.name, 'Hello World')
  const long = normalizeAppProfile({ appId: 'cli_1', name: 'A'.repeat(200) }, 'app_x')
  assert.equal(long.name.length, 80)
  // A name made only of controls falls back to the bot name, then the default.
  assert.equal(
    normalizeAppProfile({ appId: 'cli_1', name: '\u0000\u0001', botName: 'MyBot' }, 'app_x').name,
    'MyBot'
  )
  assert.equal(normalizeAppProfile({ appId: 'cli_1', name: '\u0000' }, 'app_x').name, 'Feishu App')
  assert.equal(emptyAppProfileName(), 'Feishu App')
})

function emptyAppProfileName(): string {
  return normalizeAppProfiles(null).apps[0].name
}

test('file transfer defaults on and only an explicit false disables it', () => {
  assert.equal(DEFAULT_CONFIG.fileTransferEnabled, true)
  assert.equal(normalizeConfig({}).fileTransferEnabled, true)
  assert.equal(normalizeConfig({ fileTransferEnabled: false }).fileTransferEnabled, false)
  assert.equal(normalizeConfig({ fileTransferEnabled: 'no' }).fileTransferEnabled, true)
  assert.equal(normalizeConfig({ fileTransferEnabled: 0 }).fileTransferEnabled, true)
})

test('doc reading defaults on; only an explicit false disables it', () => {
  assert.equal(DEFAULT_CONFIG.docReadingEnabled, true)
  assert.equal(normalizeConfig({}).docReadingEnabled, true)
  assert.equal(normalizeConfig({ docReadingEnabled: false }).docReadingEnabled, false)
  assert.equal(normalizeConfig({ docReadingEnabled: true }).docReadingEnabled, true)
  assert.equal(normalizeConfig({ docReadingEnabled: 'no' }).docReadingEnabled, true)
  assert.equal(normalizeConfig({ docReadingEnabled: 0 }).docReadingEnabled, true)
  assert.equal(emptyAppProfile('app_1').docReadingEnabled, true)
})

test('streaming reply defaults on and reply card meta footer defaults off', () => {
  assert.equal(DEFAULT_CONFIG.streamingReplyEnabled, true)
  assert.equal(normalizeConfig({}).streamingReplyEnabled, true)
  assert.equal(normalizeConfig({ streamingReplyEnabled: false }).streamingReplyEnabled, false)
  assert.equal(normalizeConfig({ streamingReplyEnabled: true }).streamingReplyEnabled, true)
  assert.equal(normalizeConfig({ streamingReplyEnabled: 'no' }).streamingReplyEnabled, true)
  assert.equal(emptyAppProfile('app_1').streamingReplyEnabled, true)

  assert.equal(DEFAULT_CONFIG.replyCardMetaFooter, false)
  assert.equal(normalizeConfig({}).replyCardMetaFooter, false)
  assert.equal(normalizeConfig({ replyCardMetaFooter: true }).replyCardMetaFooter, true)
  assert.equal(normalizeConfig({ replyCardMetaFooter: false }).replyCardMetaFooter, false)
  assert.equal(normalizeConfig({ replyCardMetaFooter: 'yes' }).replyCardMetaFooter, false)
  assert.equal(emptyAppProfile('app_1').replyCardMetaFooter, false)
})

test('a profile is blank only when every field is at its default', () => {
  const blank = emptyAppProfile('app_1')
  assert.equal(blank.name, DEFAULT_APP_NAME)
  assert.equal(isBlankAppProfile(blank), true)
  // A normalized default profile (what an old store produces) is blank too.
  assert.equal(isBlankAppProfile(normalizeAppProfile({}, 'app_1')), true)

  const edits: Array<[string, (app: typeof blank) => void]> = [
    ['appId', (app) => { app.appId = 'cli_1' }],
    ['name', (app) => { app.name = 'Renamed' }],
    ['enabled', (app) => { app.enabled = false }],
    ['domain', (app) => { app.domain = 'lark' }],
    ['botName', (app) => { app.botName = 'Bot' }],
    ['dmAllowlist', (app) => { app.dmAllowlist = ['ou_x'] }],
    ['groupsEnabled', (app) => { app.groupsEnabled = true }],
    ['groupAllowlist', (app) => { app.groupAllowlist = ['oc_x'] }],
    ['groupSenderAllowlist', (app) => { app.groupSenderAllowlist = ['ou_x'] }],
    ['groupReplyMode', (app) => { app.groupReplyMode = 'owner-dm' }],
    ['groupThreadMode', (app) => { app.groupThreadMode = true }],
    ['routableBots', (app) => { app.routableBots = ['Claude'] }],
    ['onItReaction', (app) => { app.onItReaction = false }],
    ['showProgress', (app) => { app.showProgress = true }],
    ['replyTimeoutMinutes', (app) => { app.replyTimeoutMinutes = 5 }],
    ['asyncPushEnabled', (app) => { app.asyncPushEnabled = false }],
    ['asyncWaitNoticeDm', (app) => { app.asyncWaitNoticeDm = '稍后私聊推送' }],
    ['asyncWaitNoticeGroup', (app) => { app.asyncWaitNoticeGroup = '稍后群内推送' }],
    ['asyncReplyTitleMode', (app) => { app.asyncReplyTitleMode = 'hidden' }],
    ['asyncReplyTitleCustom', (app) => { app.asyncReplyTitleCustom = '结果如下' }],
    ['itemCardsEnabled', (app) => { app.itemCardsEnabled = false }],
    ['imageTransferEnabled', (app) => { app.imageTransferEnabled = false }],
    ['fileTransferEnabled', (app) => { app.fileTransferEnabled = false }],
    ['docReadingEnabled', (app) => { app.docReadingEnabled = false }],
    ['replyCardMode', (app) => { app.replyCardMode = 'classic' }],
    ['streamingReplyEnabled', (app) => { app.streamingReplyEnabled = false }],
    ['replyCardMetaFooter', (app) => { app.replyCardMetaFooter = true }]
  ]
  for (const [field, mutate] of edits) {
    const app = { ...blank, dmAllowlist: [...blank.dmAllowlist] }
    mutate(app)
    assert.equal(isBlankAppProfile(app), false, `${field} must make the profile non-blank`)
  }
})

test('routable bot names that collide with key syntax or Object.prototype are filtered', () => {
  const config = normalizeConfig({
    routableBots: ['Claude', 'thread:root', 'THREAD:other', 'Bot\u0000X', 'constructor', '__proto__', 'codex']
  })
  assert.deepEqual(config.routableBots, ['Claude', 'codex'])
})

test('default config clones never share mutable array references', () => {
  const first = emptyAppProfile('first')
  const second = emptyAppProfile('second')
  assert.notEqual(first.routableBots, second.routableBots)
  assert.notEqual(first.dmAllowlist, second.dmAllowlist)
  assert.notEqual(first.groupRecentContextOverrides, second.groupRecentContextOverrides)
  first.routableBots.push('Mutated')
  assert.deepEqual(second.routableBots, [])
  assert.deepEqual(DEFAULT_CONFIG.routableBots, [])
  const malformed = normalizeConfig(null)
  assert.notEqual(malformed.routableBots, DEFAULT_CONFIG.routableBots)
})

test('async notice and reply title fields default to empty/default and survive old configs', () => {
  for (const config of [DEFAULT_CONFIG, normalizeConfig({}), normalizeConfig(null), emptyAppProfile('app_1')]) {
    assert.equal(config.asyncWaitNoticeDm, '')
    assert.equal(config.asyncWaitNoticeGroup, '')
    assert.equal(config.asyncReplyTitleMode, 'default')
    assert.equal(config.asyncReplyTitleCustom, '')
  }
  const old = normalizeConfig({ appId: 'cli_1', botName: 'Bot', asyncPushEnabled: false })
  assert.equal(old.appId, 'cli_1')
  assert.equal(old.botName, 'Bot')
  assert.equal(old.asyncPushEnabled, false)
  assert.equal(old.asyncWaitNoticeDm, '')
  assert.equal(old.asyncWaitNoticeGroup, '')
  assert.equal(old.asyncReplyTitleMode, 'default')
  assert.equal(old.asyncReplyTitleCustom, '')
  const cloned = normalizeConfig({ asyncWaitNoticeDm: 'custom', asyncReplyTitleMode: 'hidden' })
  assert.equal(cloned.asyncWaitNoticeDm, 'custom')
  assert.equal(cloned.asyncReplyTitleMode, 'hidden')
})

test('normalizeAsyncWaitNotice rejects non-strings and cleans line endings and controls', () => {
  assert.equal(normalizeAsyncWaitNotice(undefined), '')
  assert.equal(normalizeAsyncWaitNotice(null), '')
  assert.equal(normalizeAsyncWaitNotice(42), '')
  assert.equal(normalizeAsyncWaitNotice({ text: 'x' }), '')
  assert.equal(normalizeAsyncWaitNotice(['x']), '')
  assert.equal(normalizeAsyncWaitNotice('  line1\r\nline2\rline3  '), 'line1\nline2\nline3')
  assert.equal(normalizeAsyncWaitNotice('\u0000a\u0007b\u0085c\u202Ed\uD800e'), 'abcde')
  // Legal newlines and tabs survive; ZWNJ/ZWJ stay.
  assert.equal(normalizeAsyncWaitNotice('a\tb\n\nc\u200Cd\u200De'), 'a\tb\n\nc\u200Cd\u200De')
  assert.equal(normalizeAsyncWaitNotice('a\u2028b\u2029c'), 'a\nb\nc')
  assert.equal(normalizeAsyncWaitNotice('\uD83D\uDE00 ok'), '\uD83D\uDE00 ok')
})

test('normalizeAsyncWaitNotice bounds to 300 UTF-16 units without leaving a lone surrogate', () => {
  assert.equal(MAX_ASYNC_WAIT_NOTICE_LENGTH, 300)
  const short = 'x'.repeat(300)
  assert.equal(normalizeAsyncWaitNotice(short), short)
  const over = `  ${'x'.repeat(301)}  `
  assert.equal(normalizeAsyncWaitNotice(over).length, 300)
  // Two-unit emoji straddling the boundary is dropped as a whole.
  const emoji = `${'a'.repeat(299)}😀tail`
  const cut = normalizeAsyncWaitNotice(emoji)
  assert.equal(cut, 'a'.repeat(299))
  assert.equal(/[\uD800-\uDFFF]$/.test(cut), false)
  // Continuation spaces exposed by the cut are trimmed without shortening the cut.
  const padded = `${'a'.repeat(299)} ${'b'.repeat(10)}`
  assert.equal(normalizeAsyncWaitNotice(padded), 'a'.repeat(299))
  const trailing = `${'a'.repeat(300)}   `
  assert.equal(normalizeAsyncWaitNotice(trailing).length, 300)
})

test('normalizeAsyncReplyTitleCustom collapses to one clean bounded line', () => {
  assert.equal(normalizeAsyncReplyTitleCustom(undefined), '')
  assert.equal(normalizeAsyncReplyTitleCustom(null), '')
  assert.equal(normalizeAsyncReplyTitleCustom(12), '')
  assert.equal(normalizeAsyncReplyTitleCustom({}), '')
  assert.equal(normalizeAsyncReplyTitleCustom('  Hello\r\n\tWorld   {bot}  '), 'Hello World {bot}')
  assert.equal(normalizeAsyncReplyTitleCustom('\u0000A\u202E\u0085B'), 'A B')
  assert.equal(normalizeAsyncReplyTitleCustom('a\uD800b'), 'ab')
  assert.equal(MAX_ASYNC_REPLY_TITLE_LENGTH, 120)
  assert.equal(normalizeAsyncReplyTitleCustom('x'.repeat(120)), 'x'.repeat(120))
  assert.equal(normalizeAsyncReplyTitleCustom(`  ${'x'.repeat(121)}  `), 'x'.repeat(120))
  const emoji = normalizeAsyncReplyTitleCustom(`${'a'.repeat(119)}😀tail`)
  assert.equal(emoji, 'a'.repeat(119))
})

test('async reply title mode accepts only the three known values', () => {
  assert.deepEqual([...ASYNC_REPLY_TITLE_MODES], ['default', 'custom', 'hidden'])
  for (const mode of ASYNC_REPLY_TITLE_MODES) {
    assert.equal(isAsyncReplyTitleMode(mode), true)
    assert.equal(normalizeAsyncReplyTitleMode(mode), mode)
  }
  for (const invalid of ['DEFAULT', 'hidden ', 'other', '', 42, null, undefined, {}, ['custom']]) {
    assert.equal(isAsyncReplyTitleMode(invalid), false)
    assert.equal(normalizeAsyncReplyTitleMode(invalid), 'default')
  }
})

test('normalizeConfig normalizes the four async notice/title fields', () => {
  const config = normalizeConfig({
    asyncWaitNoticeDm: '  dm\r\nnotice\u0000  ',
    asyncWaitNoticeGroup: ` ${'g'.repeat(400)} `,
    asyncReplyTitleMode: 'custom',
    asyncReplyTitleCustom: '  {bot}\r\n完成\t了 ' + 'z'.repeat(200)
  })
  assert.equal(config.asyncWaitNoticeDm, 'dm\nnotice')
  assert.equal(config.asyncWaitNoticeGroup.length, 300)
  assert.equal(config.asyncReplyTitleMode, 'custom')
  assert.equal(config.asyncReplyTitleCustom.startsWith('{bot} 完成 了 z'), true)
  assert.equal(config.asyncReplyTitleCustom.length, 120)
  const fallback = normalizeConfig({
    asyncReplyTitleMode: 'bogus',
    asyncWaitNoticeDm: 123,
    asyncReplyTitleCustom: null
  })
  assert.equal(fallback.asyncReplyTitleMode, 'default')
  assert.equal(fallback.asyncWaitNoticeDm, '')
  assert.equal(fallback.asyncReplyTitleCustom, '')
})

test('the four async notice/title fields never trigger a reconnect on change', () => {
  const previous = emptyAppProfile('app_1')
  const next = {
    ...previous,
    asyncWaitNoticeDm: 'custom dm',
    asyncWaitNoticeGroup: 'custom group',
    asyncReplyTitleMode: 'hidden' as const,
    asyncReplyTitleCustom: '标题 {bot}'
  }
  assert.equal(
    shouldReconnectProfileChange(previous, next, { hasChannel: true, hasSecret: true }),
    false
  )
  // App ID changes still reconnect, as the control.
  assert.equal(
    shouldReconnectProfileChange(previous, { ...next, appId: 'cli_2' }, {
      hasChannel: true,
      hasSecret: true
    }),
    true
  )
})


test('group context mode defaults to incremental and accepts only explicit window', () => {
  assert.equal(normalizeConfig(null).groupContextMode, 'incremental')
  assert.equal(normalizeConfig({}).groupContextMode, 'incremental')
  assert.equal(emptyAppProfile('app_1').groupContextMode, 'incremental')
  assert.equal(normalizeGroupContextMode(undefined), 'incremental')
  assert.equal(normalizeGroupContextMode('window'), 'window')
  assert.equal(normalizeGroupContextMode('window '), 'incremental')
  assert.equal(normalizeGroupContextMode('WINDOW'), 'incremental')
  assert.equal(normalizeGroupContextMode('incremental'), 'incremental')
  assert.equal(normalizeGroupContextMode('other'), 'incremental')
  assert.equal(normalizeConfig({ groupContextMode: 'window' }).groupContextMode, 'window')
  assert.equal(normalizeConfig({ groupContextMode: 'bogus' }).groupContextMode, 'incremental')
  assert.equal(isBlankAppProfile(emptyAppProfile('app_1')), true)
})

test('decision card metadata storage keys are profile-scoped', () => {
  assert.equal(STORAGE_KEYS.decisionCards, 'decisionCards')
  assert.equal(decisionCardsKeyForProfile(DEFAULT_PROFILE_ID), 'decisionCards')
  assert.equal(decisionCardsKeyForProfile('app_x'), 'decisionCards.app_x')
})

test('optional Phase 1 and v1 fields remain outside DEFAULT_CONFIG', () => {
  for (const key of [
    'needsYouHoldWhenActive',
    'needsYouIdleMinutes',
    'needsYouHoldMaxMinutes',
    'needsYouUrgentMode',
    'needsYouUrgentAfterMinutes',
    'groupReadOnlyAllowlist',
    'groupThreadSticky'
  ]) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(DEFAULT_CONFIG, key),
      false,
      `${key} must stay optional and not become required in DEFAULT_CONFIG`
    )
  }
})
