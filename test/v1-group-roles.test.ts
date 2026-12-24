import test from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import {
  normalizeConfig,
  normalizeAppProfile,
  normalizeGroupReadOnlyAllowlist,
  isGroupReadOnlyAllowed,
  MAX_GROUP_READ_ONLY_ALLOWLIST
} from '../src/config'
import { exportBackup, parseBackup, serializeBackup, mergeBackupIntoProfiles } from '../src/backup'
import { evaluatePolicy, READ_ONLY_GROUP_MEMBER_MARKER, type PolicyMessage } from '../src/policy'
import {
  mappingKey,
  parseMappingKey,
  resolveReadOnlyRoute,
  isReservedBotName
} from '../src/route'
import { buildAppUpgradeUrl, APP_UPGRADE_DOMAINS } from '../src/qr'
import {
  SelfCheckManager,
  SELF_CHECK_TTL_MS,
  MAX_SELF_CHECK_PROBES,
  buildSelfCheckPromptCard,
  buildSelfCheckPassedCard
} from '../src/self-check'
import { DiscoveredGroupStore, MAX_DISCOVERED_GROUPS } from '../src/discovered-groups'

const NOW = 1_700_000_000_000

function policyConfig(overrides: Record<string, unknown> = {}) {
  return normalizeConfig({
    appId: 'cli_test',
    botName: 'TestBot',
    dmAllowlist: ['ou_owner'],
    groupsEnabled: true,
    groupAllowlist: ['oc_group'],
    groupSenderAllowlist: ['ou_full', 'ou_both'],
    groupReadOnlyAllowlist: ['oc_group=ou_ro', 'oc_group=ou_both'],
    groupReplyMode: 'in-place',
    groupThreadMode: true,
    groupThreadSticky: true,
    ...overrides
  })
}

function groupMessage(overrides: Partial<PolicyMessage> = {}): PolicyMessage {
  return {
    chatType: 'group',
    chatId: 'oc_group',
    senderId: 'ou_ro',
    mentionedBot: true,
    senderType: 'user',
    rawContentType: 'text',
    content: 'hello',
    createTime: NOW,
    ...overrides
  }
}

test('v1 config: read-only allowlist normalizes, dedupes and caps at 500', () => {
  assert.deepEqual(normalizeGroupReadOnlyAllowlist(null), [])
  assert.deepEqual(
    normalizeGroupReadOnlyAllowlist(
      'oc_a=ou_1\n oc_a=ou_1 \n# comment\nbad\noc_b=ou_2=extra\n oc_c = ou_3 \n'
    ),
    ['oc_a=ou_1']
  )
  assert.deepEqual(
    normalizeGroupReadOnlyAllowlist(['oc_b=ou_2', 'oc_b=ou_2', 42, 'oc_d=ou_4']),
    ['oc_b=ou_2', 'oc_d=ou_4']
  )
  // One entry per line only: a comma is not a separator and never leaks into
  // either id, so comma-joined or comma-containing lines are all rejected.
  for (const bad of [
    'oc_a=ou_1,oc_b',
    'oc_a,oc_b=ou_1',
    'oc_a=ou_1,oc_b=ou_2',
    'oc_a=ou_1, ou_2=oc_c',
  ]) {
    assert.deepEqual(normalizeGroupReadOnlyAllowlist(bad), [], bad)
  }
  const many = Array.from({ length: 520 }, (_, index) => `oc_${index}=ou_${index}`)
  const capped = normalizeGroupReadOnlyAllowlist(many)
  assert.equal(capped.length, MAX_GROUP_READ_ONLY_ALLOWLIST)
  assert.equal(capped[0], 'oc_0=ou_0')
  assert.equal(isGroupReadOnlyAllowed(capped, 'oc_0', 'ou_0'), true)
  assert.equal(isGroupReadOnlyAllowed(capped, 'oc_0', 'ou_1'), false)

  const normalized = normalizeConfig({
    groupReadOnlyAllowlist: 'oc_group=ou_ro',
    groupThreadSticky: true
  })
  assert.deepEqual(normalized.groupReadOnlyAllowlist, ['oc_group=ou_ro'])
  assert.equal(normalized.groupThreadSticky, true)
  const defaults = normalizeConfig({})
  assert.deepEqual(defaults.groupReadOnlyAllowlist, [])
  assert.equal(defaults.groupThreadSticky, false)
})

test('v1 config: profile normalization keeps the new optional fields', () => {
  const profile = normalizeAppProfile(
    {
      appId: 'cli_1',
      groupReadOnlyAllowlist: ['oc_group=ou_ro'],
      groupThreadSticky: true
    },
    'default'
  )
  assert.deepEqual(profile.groupReadOnlyAllowlist, ['oc_group=ou_ro'])
  assert.equal(profile.groupThreadSticky, true)
})

test('v1 backup: new fields round-trip and discoveredGroups is forbidden', () => {
  const profile = normalizeAppProfile(
    {
      appId: 'cli_backup',
      dmAllowlist: ['ou_owner'],
      groupReadOnlyAllowlist: ['oc_group=ou_ro'],
      groupThreadSticky: true
    },
    'default'
  )
  const exported = exportBackup([profile], NOW)
  const text = serializeBackup(exported)
  const parsed = parseBackup(text)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.deepEqual(parsed.apps[0]!.groupReadOnlyAllowlist, ['oc_group=ou_ro'])
  assert.equal(parsed.apps[0]!.groupThreadSticky, true)
  const merged = mergeBackupIntoProfiles([], parsed.apps)
  assert.equal(merged.ok, true)
  if (!merged.ok) return
  assert.deepEqual(merged.apps[0]!.groupReadOnlyAllowlist, ['oc_group=ou_ro'])
  assert.equal(merged.apps[0]!.groupThreadSticky, true)

  const forbidden = JSON.stringify({
    schemaVersion: 1,
    exportedAt: new Date(NOW).toISOString(),
    apps: [{ appId: 'cli_1', discoveredGroups: [{ chatId: 'oc_x' }] }]
  })
  const refused = parseBackup(forbidden)
  assert.equal(refused.ok, false)
  if (!refused.ok) assert.match(refused.error, /discoveredGroups/)
})

test('v1 policy B1: full trust wins over read-only and read-only needs mention', () => {
  const config = policyConfig()
  const opts = { now: NOW, staleMs: 60_000 }
  assert.deepEqual(evaluatePolicy(groupMessage({ senderId: 'ou_ro' }), config, opts), {
    allowed: true,
    accessLevel: 'read-only'
  })
  // Same sender on both lists is always full access.
  assert.deepEqual(
    evaluatePolicy(groupMessage({ senderId: 'ou_both', mentionedBot: true }), config, opts),
    { allowed: true, accessLevel: 'full' }
  )
  // Read-only without a mention is refused, as is @all-only.
  assert.deepEqual(
    evaluatePolicy(
      groupMessage({ senderId: 'ou_ro', mentionedBot: false, threadId: 'omt_1' }),
      config,
      opts
    ),
    { allowed: false, reason: 'no_mention' }
  )
  assert.deepEqual(
    evaluatePolicy(
      groupMessage({ senderId: 'ou_ro', mentionedBot: false, mentionAll: true }),
      config,
      opts
    ),
    { allowed: false, reason: 'mention_all_only' }
  )
  // owner-dm disables the read-only tier entirely.
  const ownerDm = policyConfig({ groupReplyMode: 'owner-dm' })
  assert.deepEqual(evaluatePolicy(groupMessage({ senderId: 'ou_ro' }), ownerDm, opts), {
    allowed: false,
    reason: 'group_sender_not_allowed'
  })
  // Disabled or unlisted group still refuses read-only members.
  assert.deepEqual(
    evaluatePolicy(groupMessage({ senderId: 'ou_ro' }), policyConfig({ groupsEnabled: false }), opts),
    { allowed: false, reason: 'group_disabled' }
  )
  assert.deepEqual(
    evaluatePolicy(
      groupMessage({ senderId: 'ou_ro', chatId: 'oc_other' }),
      config,
      opts
    ),
    { allowed: false, reason: 'group_not_allowed' }
  )
  assert.ok(READ_ONLY_GROUP_MEMBER_MARKER.includes('FEISHU_READ_ONLY_GROUP_MEMBER'))
})

test('v1 policy B2: sticky topics only for full senders with a topic and both switches', () => {
  const config = policyConfig()
  const opts = { now: NOW, staleMs: 60_000 }
  const sticky = groupMessage({ senderId: 'ou_full', mentionedBot: false, rootId: 'om_root' })
  assert.deepEqual(evaluatePolicy(sticky, config, opts), {
    allowed: true,
    accessLevel: 'full'
  })
  // Main-group timeline (no thread/root) is not sticky.
  assert.deepEqual(
    evaluatePolicy({ ...sticky, rootId: undefined, threadId: undefined }, config, opts),
    { allowed: false, reason: 'no_mention' }
  )
  // @all-only is never rescued by sticky.
  assert.deepEqual(
    evaluatePolicy({ ...sticky, mentionAll: true }, config, opts),
    { allowed: false, reason: 'mention_all_only' }
  )
  // Both switches must be on.
  assert.deepEqual(
    evaluatePolicy(sticky, policyConfig({ groupThreadSticky: false }), opts),
    { allowed: false, reason: 'no_mention' }
  )
  assert.deepEqual(
    evaluatePolicy(sticky, policyConfig({ groupThreadMode: false }), opts),
    { allowed: false, reason: 'no_mention' }
  )
  // Read-only members never get sticky flow.
  assert.deepEqual(
    evaluatePolicy({ ...sticky, senderId: 'ou_ro' }, config, opts),
    { allowed: false, reason: 'no_mention' }
  )
})

test('v1 route B1: read-only namespace, reserved ro and uniform command gate', () => {
  const key = mappingKey('oc_group', 'TestBot', 'TestBot', 'om_root', true)
  assert.equal(key, 'oc_group\u0000thread:om_root\u0000ro')
  assert.deepEqual(parseMappingKey(key), {
    chatId: 'oc_group',
    botName: '',
    threadKey: 'om_root',
    readOnly: true
  })
  assert.equal(isReservedBotName('ro'), true)
  assert.equal(isReservedBotName('RO'), true)

  assert.deepEqual(resolveReadOnlyRoute('hello', 'TestBot', ['OtherBot']), {
    kind: 'message',
    text: 'hello'
  })
  assert.deepEqual(resolveReadOnlyRoute('/help', 'TestBot', ['OtherBot']), { kind: 'help' })
  assert.deepEqual(resolveReadOnlyRoute('/help me', 'TestBot', []), {
    kind: 'message',
    text: '/help me'
  })
  assert.deepEqual(resolveReadOnlyRoute('/OtherBot hello', 'TestBot', ['OtherBot']), {
    kind: 'message',
    text: 'hello'
  })
  for (const text of [
    '/pair 123',
    '/new',
    '/status',
    '/items',
    '/answer 1 yes',
    '/stop',
    '/bots',
    '/usage',
    '/future-command',
    '/OtherBot /new',
    '/OtherBot /pair abc'
  ]) {
    assert.deepEqual(resolveReadOnlyRoute(text, 'TestBot', ['OtherBot']), { kind: 'forbidden' }, text)
  }
})

test('v1 qr B3: upgrade links encode preset addons and validate inputs', () => {
  assert.equal(APP_UPGRADE_DOMAINS.feishu, 'https://open.feishu.cn')
  assert.equal(APP_UPGRADE_DOMAINS.lark, 'https://open.larksuite.com')
  const standard = buildAppUpgradeUrl('feishu', 'cli_123456', 'standard')
  assert.equal(standard.ok, true)
  assert.equal(standard.preset, 'standard')
  assert.equal(standard.domain, 'feishu')
  const url = new URL(standard.url!)
  assert.equal(url.origin, 'https://open.feishu.cn')
  assert.equal(url.pathname, '/page/launcher')
  assert.equal(url.searchParams.get('clientID'), 'cli_123456')
  type UpgradeAddons = {
    preset?: boolean
    scopes: { tenant: string[]; user?: string[] }
    events?: { items: { tenant: string[]; user?: string[] } }
    callbacks?: { items: string[] }
  }
  const decoded = JSON.parse(
    gunzipSync(Buffer.from(url.searchParams.get('addons')!, 'base64url')).toString('utf8')
  ) as UpgradeAddons
  // Existing-app incremental upgrades must not remove the app template; the
  // `preset: false` switch belongs only to new-app creation.
  assert.equal(Object.hasOwn(decoded, 'preset'), false)
  assert.equal(decoded.scopes.tenant.length, 9)
  assert.deepEqual(decoded.scopes.user, [])
  assert.deepEqual(decoded.events?.items.tenant, ['im.message.receive_v1', 'im.message.recalled_v1'])
  assert.deepEqual(decoded.events?.items.user, [])
  assert.deepEqual(decoded.callbacks?.items, ['card.action.trigger'])

  const history = buildAppUpgradeUrl('lark', 'cli_abcdef', 'group-history')
  const historyUrl = new URL(history.url!)
  assert.equal(historyUrl.origin, 'https://open.larksuite.com')
  const historyAddons = JSON.parse(
    gunzipSync(Buffer.from(historyUrl.searchParams.get('addons')!, 'base64url')).toString('utf8')
  ) as UpgradeAddons
  assert.equal(Object.hasOwn(historyAddons, 'preset'), false)
  assert.deepEqual(historyAddons.scopes.tenant, [
    'im:message.group_msg',
    'im:chat:readonly',
    'im:chat.members:read'
  ])
  assert.deepEqual(historyAddons.scopes.user, [])
  const urgent = buildAppUpgradeUrl('feishu', 'cli_abcdef', 'urgent')
  const urgentAddons = JSON.parse(
    gunzipSync(
      Buffer.from(new URL(urgent.url!).searchParams.get('addons')!, 'base64url')
    ).toString('utf8')
  ) as UpgradeAddons
  assert.equal(Object.hasOwn(urgentAddons, 'preset'), false)
  assert.deepEqual(urgentAddons.scopes.tenant, ['im:message.urgent'])
  assert.deepEqual(urgentAddons.scopes.user, [])

  assert.equal(buildAppUpgradeUrl('feishu', 'not-an-app', 'standard').ok, false)
  assert.equal(buildAppUpgradeUrl('feishu', 'cli_1', 'wrong' as never).ok, false)
})

test('v1 self-check B4: cards, confirm, operator gate, TTL and bounded cleanup', () => {
  const prompt = buildSelfCheckPromptCard({ profileId: 'default', probeId: 'p1' }) as {
    header: { template: string; title: { content: string } }
    body: { elements: Array<Record<string, any>> }
  }
  assert.equal(prompt.header.template, 'blue')
  assert.equal(prompt.header.title.content, 'Feishu Bridge 往返自检')
  const button = prompt.body.elements.find((element) => element.tag === 'button')!
  assert.deepEqual(button.behaviors[0].value, {
    kind: 'orca_self_check',
    probeId: 'p1',
    profileId: 'default'
  })
  // probeId precedes the potentially long profileId so a 128-char platform
  // value truncation cannot cut off the probe id.
  assert.deepEqual(Object.keys(button.behaviors[0].value), ['kind', 'probeId', 'profileId'])
  const passed = buildSelfCheckPassedCard(3456) as {
    header: { template: string; title: { content: string } }
    body: { elements: Array<Record<string, unknown>> }
  }
  assert.equal(passed.header.template, 'green')
  assert.equal(passed.header.title.content, '✅ 往返自检通过 · 用时 3.5s')
  assert.equal(passed.body.elements.some((element) => element.tag === 'button'), false)

  let now = NOW
  let seq = 0
  const manager = new SelfCheckManager({ now: () => now, createProbeId: () => `p${++seq}` })
  const probe = manager.begin('default')
  assert.equal(manager.current('default')?.status, 'pending')
  assert.equal(
    manager.confirm({
      profileId: 'default',
      probeId: probe.probeId,
      operatorOpenId: 'ou_stranger',
      dmAllowlist: ['ou_owner']
    }).ok,
    false
  )
  const mismatch = manager.confirm({
    profileId: 'other',
    probeId: probe.probeId,
    operatorOpenId: 'ou_owner',
    dmAllowlist: ['ou_owner']
  })
  assert.equal(mismatch.ok, false)
  if (!mismatch.ok) assert.equal(mismatch.reason, 'profile_mismatch')
  // An unauthorized operator must not learn that the profile mismatches.
  const unauthorizedMismatch = manager.confirm({
    profileId: 'other',
    probeId: probe.probeId,
    operatorOpenId: 'ou_stranger',
    dmAllowlist: ['ou_owner']
  })
  assert.equal(unauthorizedMismatch.ok, false)
  if (!unauthorizedMismatch.ok) assert.equal(unauthorizedMismatch.reason, 'unauthorized')
  now += 3456
  const confirmed = manager.confirm({
    profileId: 'default',
    probeId: probe.probeId,
    operatorOpenId: 'ou_owner',
    dmAllowlist: ['not-ou', 'ou_owner']
  })
  assert.equal(confirmed.ok, true)
  if (confirmed.ok) {
    assert.equal(confirmed.latencyMs, 3456)
    assert.equal(confirmed.view.status, 'passed')
    assert.equal(confirmed.view.confirmedAt, NOW + 3456)
    const card = confirmed.card as {
      header: { template: string; title: { content: string } }
      body: { elements: Array<Record<string, unknown>> }
    }
    assert.equal(card.header.template, 'green')
    assert.match(card.header.title.content, /^\u2705 往返自检通过 · 用时 3\.5s$/)
    assert.equal(card.body.elements.some((element) => element.tag === 'button'), false)
  }
  // Second click after pass is rejected.
  assert.equal(
    manager.confirm({
      profileId: 'default',
      probeId: probe.probeId,
      operatorOpenId: 'ou_owner',
      dmAllowlist: ['ou_owner']
    }).ok,
    false
  )

  // TTL expiry rejects the click and reports failed.
  const expiring = manager.begin('default')
  now += SELF_CHECK_TTL_MS
  assert.equal(manager.current('default')?.status, 'failed')
  assert.equal(
    manager.confirm({
      profileId: 'default',
      probeId: expiring.probeId,
      operatorOpenId: 'ou_owner',
      dmAllowlist: ['ou_owner']
    }).ok,
    false
  )

  // Send failure is stored sanitized.
  const failing = manager.begin('other')
  manager.fail(failing.probeId, 'boom\nsecret-token')
  assert.equal(manager.current('other')?.status, 'failed')
  assert.equal(manager.current('other')?.error?.includes('\n'), false)

  // Bound and clear.
  for (let index = 0; index < MAX_SELF_CHECK_PROBES + 5; index += 1) {
    manager.begin('bulk')
  }
  assert.equal(manager.size(), MAX_SELF_CHECK_PROBES)
  manager.clear('default')
  assert.equal(manager.current('default'), undefined)
  manager.clearAll()
  assert.equal(manager.size(), 0)
})

test('v1 discovered B5: records metadata with throttle, bound, dismiss and allowlist cleanup', async () => {
  let now = NOW
  const writes: unknown[] = []
  const store = new DiscoveredGroupStore({
    initial: [],
    write: async (entries) => {
      writes.push(entries)
    },
    now: () => now
  })
  assert.equal(await store.record({ chatId: 'oc_a', chatName: 'Alpha' }), true)
  assert.equal(await store.record({ chatId: 'oc_a' }), false)
  assert.equal(store.entries[0]!.count, 1)
  now += 60_000
  assert.equal(await store.record({ chatId: 'oc_a', chatName: 'Alpha 2' }), true)
  assert.equal(store.entries[0]!.count, 2)
  assert.equal(store.entries[0]!.chatName, 'Alpha 2')
  assert.equal(await store.record({ chatId: 'bad id', chatName: 'x' }), false)

  for (let index = 0; index < MAX_DISCOVERED_GROUPS + 5; index += 1) {
    now += 60_000
    await store.record({ chatId: `oc_x${index}`, chatName: `Group ${index}` })
  }
  assert.equal(store.entries.length, MAX_DISCOVERED_GROUPS)
  assert.equal(store.entries.some((entry) => entry.chatId === 'oc_a'), false)
  assert.equal(JSON.stringify(writes).includes('message body'), false)

  const newest = store.entries[0]!.chatId
  const afterDismiss = await store.dismiss(newest)
  assert.equal(afterDismiss.some((entry) => entry.chatId === newest), false)
  assert.equal((await store.dismiss('bad id')).length, MAX_DISCOVERED_GROUPS - 1)

  const cleanupTarget = store.entries[0]!.chatId
  assert.equal(await store.cleanupAllowed([cleanupTarget]), true)
  assert.equal(store.entries.some((entry) => entry.chatId === cleanupTarget), false)
  assert.equal(await store.cleanupAllowed([cleanupTarget]), false)

  store.retire()
  assert.equal(await store.record({ chatId: 'oc_retired' }), false)
})


test('v1 discovered B5: dismiss and allowlist cleanup reset the per-chat throttle', async () => {
  let now = NOW
  const store = new DiscoveredGroupStore({
    initial: [],
    write: async () => {},
    now: () => now
  })
  assert.equal(await store.record({ chatId: 'oc_a' }), true)
  assert.equal(await store.record({ chatId: 'oc_a' }), false)
  await store.dismiss('oc_a')
  assert.equal(await store.record({ chatId: 'oc_a' }), true)

  assert.equal(await store.record({ chatId: 'oc_b' }), true)
  assert.equal(await store.record({ chatId: 'oc_b' }), false)
  assert.equal(await store.cleanupAllowed(['oc_b']), true)
  assert.equal(await store.record({ chatId: 'oc_b' }), true)
  assert.equal(await store.record({ chatId: 'oc_b' }), false)
})
