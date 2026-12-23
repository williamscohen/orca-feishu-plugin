import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DeliveredRefStore,
  MAX_DELIVERED_REFS,
  OpenRunStore,
  isExpiredOpenRun,
  normalizeDeliveredRefs,
  normalizeOpenRun,
  normalizeOpenRuns,
  openRunPolicyMessage,
  type OpenRunRecord
} from '../src/open-runs'
import { MAX_ASYNC_WATCHES } from '../src/async-watch'
import { deliveredRefsKeyForProfile, openRunsKeyForProfile } from '../src/config'
import { memoryStorage } from './helpers'

function record(overrides: Partial<OpenRunRecord> = {}): OpenRunRecord {
  return {
    key: 'oc_dm_1',
    bot: 'TestBot',
    orcaChatId: 'chat-1',
    messageId: 'm1',
    handoffRef: 'ref-1',
    chatId: 'oc_dm_1',
    chatType: 'p2p',
    senderId: 'ou_user',
    mentioned: false,
    baselineCount: 2,
    baselineEntryHash: 'a'.repeat(64),
    startedAt: 1_000,
    turnStartedAt: 1_000,
    ttlMs: 30 * 60_000,
    ...overrides
  }
}

test('normalizeOpenRun whitelists fields and never carries message or display text', () => {
  const raw = {
    ...record(),
    content: 'secret prompt',
    body: 'full handoff body',
    senderName: 'Alice',
    chatName: 'Private Group',
    newestAssistant: 'previous answer',
    attachmentPaths: ['/tmp/a.png'],
    extra: true
  }
  const normalized = normalizeOpenRun(raw)!
  assert.ok(normalized)
  assert.deepEqual(Object.keys(normalized).sort(), [
    'baselineCount',
    'baselineEntryHash',
    'bot',
    'chatId',
    'chatType',
    'handoffRef',
    'key',
    'mentioned',
    'messageId',
    'orcaChatId',
    'senderId',
    'startedAt',
    'ttlMs',
    'turnStartedAt'
  ])
  const serialized = JSON.stringify(normalized)
  for (const sensitive of [
    'secret prompt',
    'full handoff body',
    'Alice',
    'Private Group',
    'previous answer',
    '/tmp/a.png'
  ]) {
    assert.equal(serialized.includes(sensitive), false)
  }
})

test('normalizeOpenRun rejects missing ids, bad hashes, negative counts and non-positive ttl', () => {
  assert.equal(normalizeOpenRun(null), null)
  assert.equal(normalizeOpenRun([]), null)
  assert.equal(normalizeOpenRun({ ...record(), key: '' }), null)
  assert.equal(normalizeOpenRun({ ...record(), handoffRef: '   ' }), null)
  assert.equal(normalizeOpenRun({ ...record(), baselineEntryHash: 'not-a-hash' }), null)
  assert.equal(normalizeOpenRun({ ...record(), baselineCount: -1 }), null)
  assert.equal(normalizeOpenRun({ ...record(), ttlMs: 0 }), null)
  assert.equal(normalizeOpenRun({ ...record(), startedAt: Number.NaN }), null)
  assert.equal(normalizeOpenRun({ ...record(), chatType: 'other' }), null)
  assert.equal(normalizeOpenRun({ ...record(), senderId: 'bad\nid' }), null)
})

test('normalizeOpenRuns dedupes by key newest wins and caps at the configured limit', () => {
  const list = normalizeOpenRuns(
    [
      record({ key: 'k1', messageId: 'old' }),
      record({ key: 'k2', messageId: 'm2' }),
      record({ key: 'k1', messageId: 'new' }),
      { bad: true }
    ],
    2
  )
  assert.deepEqual(
    list.map((run) => [run.key, run.messageId]),
    [
      ['k2', 'm2'],
      ['k1', 'new']
    ]
  )
  assert.equal(normalizeOpenRuns(null).length, 0)
})

test('isExpiredOpenRun measures TTL from startedAt', () => {
  const run = record({ startedAt: 1_000, ttlMs: 500 })
  assert.equal(isExpiredOpenRun(run, 1_499), false)
  assert.equal(isExpiredOpenRun(run, 1_500), true)
})

test('OpenRunStore persists only whitelisted metadata, caps entries and prunes expired rows', async () => {
  let now = 1_000
  const storage = memoryStorage()
  const store = new OpenRunStore(storage, 'default', {
    now: () => now,
    defaultTtlMs: 500
  })
  assert.equal(store.key, openRunsKeyForProfile('default'))
  await store.put({
    ...record({ key: 'k1', messageId: 'm1', handoffRef: 'r1', ttlMs: 500 }),
    content: 'SECRET-BODY',
    body: 'SECRET-FULL-BODY',
    senderName: 'SECRET-NAME'
  } as unknown as OpenRunRecord)

  const persisted = storage.data.get('openRuns')
  assert.ok(Array.isArray(persisted))
  const serialized = JSON.stringify(persisted)
  assert.equal(serialized.includes('SECRET'), false)
  assert.equal(serialized.includes('content'), false)
  assert.equal(serialized.includes('senderName'), false)
  assert.equal(store.entries().length, 1)

  // Cap oldest rows at MAX_ASYNC_WATCHES (20), newest kept.
  for (let index = 0; index < MAX_ASYNC_WATCHES + 3; index += 1) {
    await store.put(
      record({
        key: `cap-${index}`,
        handoffRef: `ref-${index}`,
        messageId: `m-${index}`,
        startedAt: now,
        ttlMs: 500
      })
    )
  }
  assert.equal(store.size, MAX_ASYNC_WATCHES)
  assert.equal(store.entries()[0]!.key, 'cap-3')

  // TTL cleanup drops rows started more than 500ms ago.
  now += 500
  assert.equal(await store.pruneExpired(now), MAX_ASYNC_WATCHES)
  assert.equal(store.size, 0)
})

test('OpenRunStore load filters corrupt/expired rows and rewrites cleaned data', async () => {
  let now = 10_000
  const storage = memoryStorage({
    openRuns: [
      { ...record({ key: 'kept', startedAt: 9_800, ttlMs: 500 }), content: 'LEAK' },
      record({ key: 'expired', startedAt: 9_000, ttlMs: 500 }),
      { key: 'invalid', body: 'LEAK' }
    ]
  })
  const store = new OpenRunStore(storage, 'default', { now: () => now })
  await store.load()
  assert.deepEqual(store.entries().map((run) => run.key), ['kept'])
  const cleaned = JSON.stringify(storage.data.get('openRuns'))
  assert.equal(cleaned.includes('LEAK'), false)
  assert.equal(cleaned.includes('expired'), false)
})

test('OpenRunStore removes by key, message id and ref and serializes writes', async () => {
  const storage = memoryStorage()
  const store = new OpenRunStore(storage, 'default')
  await Promise.all([
    store.put(record({ key: 'k1', handoffRef: 'r1', messageId: 'm1' })),
    store.put(record({ key: 'k2', handoffRef: 'r2', messageId: 'm2' })),
    store.put(record({ key: 'k3', handoffRef: 'r3', messageId: 'm3' }))
  ])
  assert.equal(store.size, 3)
  assert.equal(await store.removeByRef('r1'), true)
  assert.equal(await store.removeByMessageId('m2'), true)
  assert.equal(await store.removeByKey('k3'), true)
  assert.equal(await store.removeByKey('missing'), false)
  assert.equal(store.size, 0)
})

test('OpenRunStore retire blocks later writes and removals', async () => {
  const storage = memoryStorage()
  const store = new OpenRunStore(storage, 'profile-p')
  assert.equal(store.key, 'openRuns.profile-p')
  store.retire()
  await store.put(record())
  await store.load()
  assert.equal(store.size, 0)
  assert.equal(storage.data.has('openRuns.profile-p'), false)
  assert.equal(await store.removeByKey('oc_dm_1'), false)
})

test('DeliveredRefStore dedupes, caps at 50 and uses a per-profile key', async () => {
  const storage = memoryStorage()
  const store = new DeliveredRefStore(storage, 'profile-q')
  assert.equal(store.key, deliveredRefsKeyForProfile('profile-q'))
  assert.equal(store.key, 'deliveredRefs.profile-q')
  for (let index = 0; index < MAX_DELIVERED_REFS + 5; index += 1) {
    await store.remember(`ref-${index}`, `m-${index}`)
  }
  assert.equal(store.size, MAX_DELIVERED_REFS)
  assert.equal(store.has('ref-0'), false)
  assert.equal(store.has('ref-4'), false)
  assert.equal(store.has('ref-5'), true)
  assert.equal(store.has(`ref-${MAX_DELIVERED_REFS + 4}`), true)
  // Re-remembering the same ref replaces instead of duplicating.
  const before = store.size
  await store.remember('ref-6', 'm-6')
  assert.equal(store.size, before)
  assert.equal(store.has('m-6'), true)
  assert.equal(store.has('unknown-ref'), false)
})

test('DeliveredRefStore normalizes corrupt entries and retire disables writes', async () => {
  const storage = memoryStorage({
    deliveredRefs: [
      { ref: 'r1', messageId: 'm1', body: 'LEAK' },
      { ref: '' },
      { messageId: 'missing-ref' },
      null
    ]
  })
  const store = new DeliveredRefStore(storage)
  await store.load()
  assert.deepEqual(store.entries(), [{ messageId: 'm1', ref: 'r1' }])
  store.retire()
  await store.remember('r2', 'm2')
  assert.equal(store.size, 0)
  assert.equal(normalizeDeliveredRefs('bad').length, 0)
})

test('openRunPolicyMessage builds a constant placeholder policy message for recovery gates', () => {
  const run = record({
    chatType: 'group',
    chatId: 'oc_group',
    senderId: 'ou_user',
    mentioned: true
  })
  const message = openRunPolicyMessage(run)
  assert.deepEqual(message, {
    chatType: 'group',
    chatId: 'oc_group',
    senderId: 'ou_user',
    mentionedBot: true,
    mentionAll: false,
    senderType: 'user',
    rawContentType: 'text',
    content: '[recovered]'
  })
})

test('openRunPolicyMessage carries recovered threadId and rootId when present', () => {
  const run = record({
    chatType: 'group',
    chatId: 'oc_group',
    threadId: 'omt_thr_1',
    rootId: 'om_root_1'
  })
  const message = openRunPolicyMessage(run)
  assert.equal(message.threadId, 'omt_thr_1')
  assert.equal(message.rootId, 'om_root_1')
  const withoutThreads = openRunPolicyMessage(record())
  assert.equal('threadId' in withoutThreads, false)
  assert.equal('rootId' in withoutThreads, false)
})

test('normalizeOpenRun accepts multi-bot and group-topic mapping keys and rejects malformed keys', () => {
  for (const key of [
    'oc_chat\u0000Helper',
    'oc_chat\u0000thread:om_root',
    'oc_chat\u0000Helper\u0000thread:om_root'
  ]) {
    assert.equal(normalizeOpenRun(record({ key }))?.key, key)
  }
  for (const key of [
    '',
    'oc_chat\u0000',
    'oc_chat\u0000\u0000thread:om_root',
    'oc_chat\u0000Helper\u0000',
    'oc_chat\u0000Helper\u0000bad',
    'oc_chat\u0000thread:',
    'oc_chat\u0000thread:   ',
    'oc_chat\u0000Helper\u0000thread:',
    'oc_chat\nbad',
    '__proto__',
    'constructor',
    'oc_chat\u0000__proto__',
    'oc_chat\u0000thread:constructor',
    'x'.repeat(321)
  ]) {
    assert.equal(normalizeOpenRun(record({ key })), null, `expected ${JSON.stringify(key)} to fail`)
  }
})

test('OpenRunStore persists, recovers and removes multi-bot and threaded session keys', async () => {
  const storage = memoryStorage()
  const store = new OpenRunStore(storage, 'default', { now: () => 1_100 })
  const cases = [
    { key: 'oc_chat\u0000Helper', bot: 'Helper' },
    { key: 'oc_chat\u0000thread:om_root', bot: 'TestBot' },
    { key: 'oc_chat\u0000Helper\u0000thread:om_root', bot: 'Helper' }
  ]
  for (const [index, item] of cases.entries()) {
    await store.put(
      record({
        key: item.key,
        bot: item.bot,
        handoffRef: `ref-${index}`,
        messageId: `m-${index}`
      })
    )
  }
  assert.deepEqual(
    store.entries().map((run) => run.key),
    cases.map((item) => item.key)
  )
  assert.ok(Array.isArray(storage.data.get('openRuns')))

  const reloaded = new OpenRunStore(storage, 'default', { now: () => 1_100 })
  await reloaded.load()
  assert.deepEqual(
    reloaded.entries().map((run) => run.key),
    cases.map((item) => item.key)
  )
  assert.equal(await reloaded.removeByKey('oc_chat\u0000Helper'), true)
  assert.equal(
    reloaded
      .entries()
      .some((run) => run.key === 'oc_chat\u0000Helper'),
    false
  )
  assert.equal(await reloaded.removeByKey('oc_chat\u0000Helper\u0000thread:om_root'), true)
  assert.deepEqual(
    reloaded.entries().map((run) => run.key),
    ['oc_chat\u0000thread:om_root']
  )
  assert.equal(await reloaded.removeByKey('oc_chat\u0000'), false)
  assert.equal(await reloaded.removeByKey('oc_chat\u0000__proto__'), false)
})

