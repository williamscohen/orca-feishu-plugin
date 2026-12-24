import test from 'node:test'
import assert from 'node:assert/strict'
import {
  I18N,
  LANG_STORAGE_KEY,
  LANGS,
  loadLanguage,
  makeT,
  readStoredChoice,
  saveLanguage,
  t,
  writeStoredChoice,
  type KeyValueStorage
} from '../src/panel/i18n'

test('zh and en dictionaries have identical key sets', () => {
  const zh = Object.keys(I18N.zh).sort()
  const en = Object.keys(I18N.en).sort()
  assert.deepEqual(zh, en)
  assert.ok(zh.length > 0)
})

test('every translation is non-empty and placeholders match across locales', () => {
  const placeholders = (value: string): string[] =>
    Array.from(value.matchAll(/\{(\w+)\}/g), (match) => match[1]).sort()
  for (const key of Object.keys(I18N.zh)) {
    const zh = I18N.zh[key]
    const en = I18N.en[key]
    assert.equal(typeof zh, 'string', `zh.${key}`)
    assert.equal(typeof en, 'string', `en.${key}`)
    assert.ok(zh.trim().length > 0, `zh.${key} is empty`)
    assert.ok(en.trim().length > 0, `en.${key} is empty`)
    assert.deepEqual(placeholders(zh), placeholders(en), `placeholders differ for ${key}`)
  }
})

test('required zh labels keep the mockup wording', () => {
  assert.equal(t('zh', 'trustCaps'), '最小权限 · 2 项')
  assert.equal(t('zh', 'trustTlsReady'), '企业 TLS · 根证书就绪')
  assert.equal(t('zh', 'trustDeny'), '默认拒绝 · 双层白名单')
  assert.equal(t('zh', 'trustPending', { count: 3 }), '待确认事项 · 3')
  assert.ok(t('zh', 'groupSenderLabel').includes('群成员'))
  assert.equal(t('zh', 'rebindOccupied'), '已被占用')
})

test('permission and setup copy covers recall events and v0.7 capabilities in both locales', () => {
  for (const lang of LANGS) {
    assert.ok(I18N[lang].permDesc.includes('im.message.receive_v1'), `${lang}.permDesc receive`)
    assert.ok(I18N[lang].permDesc.includes('im.message.recalled_v1'), `${lang}.permDesc recalled`)
    assert.ok(I18N[lang].permDesc.includes('im:message'), `${lang}.permDesc scope reuse`)
    assert.ok(I18N[lang].setupFootnote.includes('Card 2.0'), `${lang}.setupFootnote cards`)
  }
  for (const lang of LANGS) {
    assert.equal('protoLayoutLabel' in I18N[lang], false)
    assert.equal('layoutDesktop' in I18N[lang], false)
    assert.equal('layoutSidebar' in I18N[lang], false)
  }
})

test('interpolation replaces known placeholders and leaves unknown ones intact', () => {
  assert.equal(t('en', 'railApps', { count: 2 }), 'Feishu Apps (2)')
  assert.equal(t('zh', 'railApps', { count: 2 }), '飞书应用（2）')
  assert.equal(t('en', 'trustPendingTip', { count: 4 }), '4 item(s) await your decision.')
  assert.equal(t('en', 'trustPendingTip', {}), '{count} item(s) await your decision.')
})

test('unknown keys fall back to zh and then to the key itself', () => {
  assert.equal(t('en', 'brandTitle'), 'Feishu Bridge')
  assert.equal(t('en', 'does.not.exist'), 'does.not.exist')
  const tr = makeT('en')
  assert.equal(tr('tabOverview'), I18N.en.tabOverview)
})

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & {
  data: Record<string, string>
} {
  const data = { ...initial }
  return {
    data,
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null
    },
    setItem(key, value) {
      data[key] = value
    }
  }
}

test('readStoredChoice only accepts allowed values', () => {
  const storage = memoryStorage({ [LANG_STORAGE_KEY]: 'en' })
  assert.equal(readStoredChoice(LANG_STORAGE_KEY, LANGS, 'zh', storage), 'en')
  assert.equal(
    readStoredChoice(LANG_STORAGE_KEY, LANGS, 'zh', memoryStorage({ [LANG_STORAGE_KEY]: 'fr' })),
    'zh'
  )
  assert.equal(readStoredChoice(LANG_STORAGE_KEY, LANGS, 'zh', null), 'zh')
})

test('readStoredChoice and writeStoredChoice survive storage exceptions', () => {
  const broken: KeyValueStorage = {
    getItem() {
      throw new Error('blocked')
    },
    setItem() {
      throw new Error('quota')
    }
  }
  assert.equal(readStoredChoice(LANG_STORAGE_KEY, LANGS, 'zh', broken), 'zh')
  assert.doesNotThrow(() => writeStoredChoice(LANG_STORAGE_KEY, 'en', broken))
})

test('loadLanguage and saveLanguage persist the preference safely', () => {
  const storage = memoryStorage()
  assert.equal(loadLanguage(storage), 'zh')
  saveLanguage('en', storage)
  assert.equal(storage.data[LANG_STORAGE_KEY], 'en')
  assert.equal(loadLanguage(storage), 'en')
  assert.doesNotThrow(() => saveLanguage('zh', null))
})

test('async wait notice and reply title copy exists in both locales', () => {
  const keys = [
    'asyncWaitNoticeDmLabel',
    'asyncWaitNoticeGroupLabel',
    'asyncWaitNoticeDmPlaceholder',
    'asyncWaitNoticeGroupPlaceholder',
    'asyncWaitNoticeHint',
    'asyncReplyTitleLabel',
    'asyncReplyTitleModeDefault',
    'asyncReplyTitleModeCustom',
    'asyncReplyTitleModeHidden',
    'asyncReplyTitleHint',
    'asyncReplyTitleCustomLabel',
    'asyncReplyTitleCustomPlaceholder',
    'asyncReplyTitleCustomHint',
    'asyncReplyTitleHiddenHint',
    'asyncCopyDisabledHint'
  ]
  for (const lang of LANGS) {
    for (const key of keys) {
      assert.equal(typeof I18N[lang][key], 'string', `${lang}.${key}`)
      assert.ok(I18N[lang][key].trim().length > 0, `${lang}.${key} is empty`)
    }
  }
  for (const lang of LANGS) {
    const modes = [
      I18N[lang].asyncReplyTitleModeDefault,
      I18N[lang].asyncReplyTitleModeCustom,
      I18N[lang].asyncReplyTitleModeHidden
    ]
    assert.equal(new Set(modes).size, 3, `${lang} title mode labels must differ`)
    assert.ok(I18N[lang].asyncWaitNoticeHint.includes('私聊') || I18N[lang].asyncWaitNoticeHint.includes('DM'))
    assert.ok(I18N[lang].asyncReplyTitleCustomPlaceholder.includes('{bot}'))
    assert.ok(I18N[lang].asyncReplyTitleCustomHint.includes('{bot}'))
  }
})

test('text draft save copy covers every text draft, not just allowlists', () => {
  assert.ok(I18N.zh.saveBarLabel.includes('{count}'))
  assert.equal(I18N.zh.saveBarLabel.includes('白名单'), false)
  assert.equal(I18N.en.saveBarLabel.toLowerCase().includes('allowlist'), false)
  assert.equal(I18N.zh.modalLeaveTitle.includes('白名单'), false)
  assert.ok(I18N.zh.modalLeaveBody.includes('{count}'))
  assert.equal(I18N.zh.savedTextToast.includes('白名单'), false)
  assert.equal(I18N.en.savedTextToast.toLowerCase().includes('allowlist'), false)
  assert.ok(I18N.zh.routingFootnote.includes('异步'))
  assert.ok(I18N.en.routingFootnote.toLowerCase().includes('async'))
})

test('v1.0.0 console copy covers version label, recovered runs and group context mode', () => {
  assert.equal(I18N.zh.brandSub, 'v1.0.0 控制台')
  assert.equal(I18N.en.brandSub, 'v1.0.0 Console')
  for (const lang of LANGS) {
    assert.ok(I18N[lang].permDesc.includes('cardkit:card:write'), `${lang}.permDesc cardkit`)
    for (const key of [
      'updateTitle',
      'updateCheckBtn',
      'updateUpToDate',
      'updateAvailableRange',
      'updateViewRelease',
      'updateCopyLink',
      'capStreamingReply',
      'capReplyMetaFooter',
      'cardEnhancementsClassicHint',
      'pickGroupsRefresh',
      'pickGroupsManualAdd',
      'bindingPreviewShow',
      'bindingPreviewHide',
      'bindingSend',
      'bindingSendOfflineTip',
      'bindingSendSubmit',
      'groupContextModeLabel',
      'groupContextModeHint',
      'groupContextIncremental',
      'groupContextIncrementalDesc',
      'groupContextWindow',
      'groupContextWindowDesc',
      'kpiRecovered',
      'kpiActiveSubWithRecovered'
    ]) {
      assert.ok(I18N[lang][key]?.trim().length > 0, `${lang}.${key}`)
    }
    assert.ok(I18N[lang].capItemCardsHint.includes('card.action.trigger'), `${lang} card trigger`)
    assert.ok(
      I18N[lang].capAsyncHint.includes('恢复') || I18N[lang].capAsyncHint.toLowerCase().includes('resum'),
      `${lang} async recovery`
    )
  }
  assert.ok(I18N.zh.kpiRecovered.includes('{count}'))
  assert.ok(I18N.en.kpiRecovered.includes('{count}'))
  assert.ok(I18N.zh.capItemCardsHint.includes('仅适用于 v0.9+ 发出且当前 worker 本地追踪的卡片'))
  assert.ok(I18N.zh.capItemCardsHint.includes('对所有卡片始终有效'))
  assert.ok(I18N.en.capItemCardsHint.includes('only for v0.9+ cards tracked locally by the current worker'))
  assert.ok(I18N.en.capItemCardsHint.includes('always valid for all cards'))
})

test('v1.0.0 copy covers needs-you rules, task controls and console tools in both locales', () => {
  const keys = [
    'needsYouRulesTitle',
    'needsYouRulesDesc',
    'needsYouHoldLabel',
    'needsYouHoldHint',
    'needsYouIdleLabel',
    'needsYouIdleHint',
    'needsYouHoldMaxLabel',
    'needsYouHoldMaxHint',
    'needsYouHoldDisabledHint',
    'needsYouUrgentModeLabel',
    'needsYouUrgentOff',
    'needsYouUrgentOffDesc',
    'needsYouUrgentOnTimeout',
    'needsYouUrgentOnTimeoutDesc',
    'needsYouUrgentAlways',
    'needsYouUrgentAlwaysDesc',
    'needsYouUrgentModeHint',
    'needsYouUrgentAfterLabel',
    'needsYouUrgentAfterHint',
    'needsYouUrgentAfterDisabledHint',
    'needsYouUrgentScopeNote',
    'taskControlTitle',
    'taskStopHint',
    'taskUsageHint',
    'groupReadOnlyLabel',
    'groupReadOnlyCount',
    'groupReadOnlyPlaceholder',
    'groupReadOnlyHint',
    'groupReadOnlyBoundaryNote',
    'groupThreadStickyLabel',
    'groupThreadStickyHint',
    'groupThreadStickyDisabledHint',
    'appUpgradeTitle',
    'appUpgradeDesc',
    'upgradePresetLabel',
    'upgradePresetStandard',
    'upgradePresetStandardDesc',
    'upgradePresetGroupHistory',
    'upgradePresetGroupHistoryDesc',
    'upgradePresetUrgent',
    'upgradePresetUrgentDesc',
    'appUpgradeGenerate',
    'appUpgradeGenerating',
    'appUpgradeFailed',
    'appUpgradeNeedAppId',
    'appUpgradeResultTitle',
    'appUpgradeResultBadge',
    'upgradeDomainFeishu',
    'upgradeDomainLark',
    'appUpgradeCopy',
    'appUpgradeCopied',
    'appUpgradeCopyFailed',
    'appUpgradeOpen',
    'appUpgradeOpenHint',
    'appUpgradeEmptyHint',
    'appUpgradeGeneratingHint',
    'appUpgradeInvalidUrl',
    'appUpgradeNewInstallNote',
    'selfCheckTitle',
    'selfCheckDesc',
    'selfCheckSend',
    'selfCheckSending',
    'selfCheckSentToast',
    'selfCheckSendFailed',
    'selfCheckDisabledOffline',
    'selfCheckDisabledNoDm',
    'selfCheckTargetHint',
    'selfCheckBadgeIdle',
    'selfCheckBadgePending',
    'selfCheckBadgePassed',
    'selfCheckBadgeFailed',
    'selfCheckIdleHint',
    'selfCheckPendingHint',
    'selfCheckPassedHint',
    'selfCheckFailedHint',
    'selfCheckSentAtLabel',
    'selfCheckConfirmedAtLabel',
    'selfCheckLatencyLabel',
    'selfCheckErrorLine',
    'selfCheckConfirmNote',
    'discoveredGroupsTitle',
    'discoveredGroupsDesc',
    'discoveredGroupsCount',
    'discoveredGroupsEmptyTitle',
    'discoveredGroupsEmptyHint',
    'discoveredUnknownName',
    'discoveredTimes',
    'discoveredAddAllowlist',
    'discoveredAlreadyAllowed',
    'discoveredInDraft',
    'discoveredDismiss',
    'discoveredDismissing',
    'discoveredDismissedToast',
    'discoveredDismissFailed',
    'discoveredAddedDraftToast',
    'discoveredAddHint',
    'overviewV1Title',
    'overviewV1Desc',
    'overviewV1NeedsYou',
    'overviewV1StopUsage',
    'overviewV1ReadOnly',
    'overviewV1Tools'
  ]
  for (const lang of LANGS) {
    for (const key of keys) {
      assert.ok(I18N[lang][key]?.trim().length > 0, `${lang}.${key}`)
    }
  }
  assert.ok(I18N.zh.needsYouHoldHint.includes('15 秒'))
  assert.ok(I18N.en.needsYouHoldHint.includes('15 seconds'))
  assert.ok(I18N.zh.taskStopHint.includes('/stop'))
  assert.ok(I18N.zh.taskUsageHint.includes('/usage'))
  assert.ok(I18N.en.taskStopHint.includes('/stop'))
  assert.ok(I18N.en.taskUsageHint.includes('/usage'))
  assert.ok(I18N.zh.groupReadOnlyPlaceholder.includes('# 注释'))
  assert.ok(I18N.en.groupReadOnlyPlaceholder.includes('# comment'))
  assert.equal(I18N.zh.groupReadOnlyPlaceholder.includes(','), false)
  assert.equal(I18N.en.groupReadOnlyPlaceholder.includes(','), false)
  assert.ok(I18N.zh.groupReadOnlyHint.includes('每行一条'))
  assert.ok(I18N.zh.groupReadOnlyHint.includes('逗号不是分隔符'))
  assert.ok(I18N.en.groupReadOnlyHint.includes('per line'))
  assert.ok(I18N.en.groupReadOnlyHint.includes('commas are not separators'))
  assert.ok(I18N.zh.capItemCardsHint.includes('多选'))
  assert.ok(I18N.zh.capItemCardsHint.includes('2.2'))
  assert.ok(I18N.zh.capItemCardsHint.includes('orca bot item show'))
  assert.ok(I18N.zh.capItemCardsHint.includes('空选择'))
  assert.ok(I18N.en.capItemCardsHint.includes('multi-select'))
  assert.ok(I18N.en.capItemCardsHint.includes('2.2'))
  assert.ok(I18N.en.capItemCardsHint.includes('orca bot item show'))
  assert.ok(I18N.en.capItemCardsHint.includes('empty'))
})

test('read-only group boundary note is explicit in both zh and en, not just comments', () => {
  const zh = I18N.zh.groupReadOnlyBoundaryNote
  const en = I18N.en.groupReadOnlyBoundaryNote
  assert.ok(zh.includes('[FEISHU_READ_ONLY_GROUP_MEMBER]'))
  assert.ok(zh.includes('不是 Orca Agent 工具沙箱'))
  assert.ok(zh.includes('全权发送者'))
  assert.ok(zh.includes('纯文本问答'))
  assert.ok(zh.includes('/help'))
  assert.ok(zh.includes('控制指令'))
  assert.ok(zh.includes('云文档'))
  assert.ok(zh.includes('本地文件/图片回传'))
  assert.ok(zh.includes('决策卡'))
  assert.ok(zh.includes('硬隔离'))
  assert.ok(zh.includes('声明'))
  assert.ok(en.includes('[FEISHU_READ_ONLY_GROUP_MEMBER]'))
  assert.ok(en.includes('not an Orca Agent tool sandbox'))
  assert.ok(en.includes('full-trust'))
  assert.ok(en.includes('pure-text Q&A'))
  assert.ok(en.includes('/help'))
  assert.ok(en.includes('control commands'))
  assert.ok(en.includes('cloud doc'))
  assert.ok(en.includes('local file'))
  assert.ok(en.includes('decision cards'))
  assert.ok(en.includes('bridge-layer hard isolation'))
  assert.ok(en.includes('declaration'))
  assert.ok(I18N.zh.overviewV1ReadOnly.includes('[FEISHU_READ_ONLY_GROUP_MEMBER]'))
  assert.ok(I18N.en.overviewV1ReadOnly.includes('[FEISHU_READ_ONLY_GROUP_MEMBER]'))
})
