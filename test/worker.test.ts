// Runs the built worker entry (dist/main.mjs) against Orca's mock host, without
// Feishu: no credentials means it never opens a network connection. The Orca
// test loader only allows relative imports and "orca", so import the bundle:
// the sources import @larksuite/channel and cannot load there directly.
import test from 'node:test'
import assert from 'node:assert/strict'
import { hostError, mockHost, mountWorker } from 'orca/testing'
import type { JsonValue } from 'orca'
import type { ActionResult, ConfigInput } from '../src/protocol'
import type { QrRegisterOptions, QrRegisterResult } from '../src/qr'
import { emptyTranscriptSnapshot, hashTranscriptAnchor } from '../src/replies'

/** The QR flow's side effects, replaced so tests never open a browser or a connection. */
interface QrOverrides {
  register?: (options: QrRegisterOptions) => Promise<QrRegisterResult>
  renderQr?: (url: string) => Promise<string>
  connect?: (profileId?: string) => Promise<ActionResult>
}

// A variable keeps TypeScript from statically resolving the untyped bundle.
const bundlePath = '../dist/main.mjs'
interface RuntimeOverrides {
  channelFactory?: (options: unknown) => unknown
  cli?: () => unknown
  bridgeOptions?: Record<string, unknown>
  avatar?: Record<string, unknown>
  updateChecker?: Record<string, unknown>
  now?: () => number
  cardActionBudgetMs?: number
  presenceRunner?: (
    file: string,
    args: readonly string[],
    options: { timeoutMs: number }
  ) => Promise<string>
  presencePlatform?: () => string
}

const main = (await import(bundlePath)) as unknown as Parameters<typeof mountWorker>[0] & {
  setQrRuntimeOverrides: (overrides: QrOverrides) => void
  resetQrRuntimeOverrides: () => void
  setRuntimeOverrides: (overrides: RuntimeOverrides) => void
  resetRuntimeOverrides: () => void
  pollItemsOnceForTest: () => Promise<void>
  pollAsyncOnceForTest: () => Promise<void>
  dispatchCardActionForTest: (profileId: string, event: unknown) => Promise<unknown>
}

function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const tick = (): void => {
      if (predicate()) {
        resolve()
        return
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error('timed out waiting for a condition'))
        return
      }
      setTimeout(tick, 5)
    }
    tick()
  })
}

interface OpenActionResponse {
  toast?: { type: string; content: string }
  card?: { type: string; data: object }
}

function openActionValue(card: unknown): Record<string, unknown> {
  const { body } = card as { body: { elements: { behaviors?: { value: Record<string, unknown> }[] }[] } }
  const value = body.elements
    .flatMap((element) => element.behaviors ?? [])
    .find((behavior) => behavior.value.kind === 'orca_item_open')
  assert.ok(value)
  return value.value
}

function rawOpenCard(response: OpenActionResponse | undefined): object {
  assert.equal(response?.card?.type, 'raw')
  return response!.card!.data
}

function cardElements(card: unknown): Array<Record<string, unknown>> {
  return (card as { body: { elements: Array<Record<string, unknown>> } }).body.elements
}

function cardFormCheckers(card: unknown): Array<Record<string, unknown>> {
  const form = cardElements(card).find((element) => element.tag === 'form')
  assert.ok(form, 'expected a multi-select form')
  return ((form.elements as Array<Record<string, unknown>>) ?? []).filter(
    (element) => element.tag === 'checker'
  )
}

function cardFoldPanel(card: unknown): Record<string, unknown> {
  const panel = cardElements(card).find((element) => element.tag === 'collapsible_panel')
  assert.ok(panel, 'expected a folded context panel')
  return panel
}

function answerActionValues(card: unknown): unknown[] {
  return cardElements(card)
    .flatMap((element) => (element.behaviors as Array<{ value: Record<string, unknown> }>) ?? [])
    .filter((behavior) => behavior.value.kind === 'orca_item_answer')
    .map((behavior) => behavior.value)
}

/** Rejects instead of hanging when a callback ignores its response budget. */
function settleWithin<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('card callback did not return within the test budget')),
      timeoutMs
    )
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

const EMPTY_PROFILE = {
  id: 'default',
  name: 'Feishu App',
  enabled: true,
  appId: '',
  domain: 'feishu',
  botName: '',
  dmAllowlist: [],
  groupsEnabled: false,
  groupAllowlist: [],
  groupSenderAllowlist: [],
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
  needsYouUrgentAfterMinutes: 10,
  hasSecret: false,
  revision: 1
}

const EMPTY_CONFIG = { apps: [EMPTY_PROFILE], activeProfileId: 'default' }

function appOf(view: unknown): Record<string, unknown> {
  const config = view as { apps: Array<Record<string, unknown>> }
  return config.apps[0]
}

test('the worker starts with one default profile and reads the default config', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    assert.deepEqual(await worker.request('config.get'), EMPTY_CONFIG)
    const status = (await worker.request('status.get')) as {
      state: string
      profiles: Array<{ id: string }>
      totalCount: number
    }
    assert.equal(status.state, 'disconnected')
    assert.deepEqual(status.profiles.map((profile) => profile.id), ['default'])
    assert.equal(status.totalCount, 1)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('a v0.3.x config and secret load as the default profile without loss', async () => {
  const host = mockHost({
    results: { 'secrets.protection': { status: 'os-keyring' } },
    storage: {
      config: {
        appId: '',
        domain: 'lark',
        botName: 'LegacyBot',
        dmAllowlist: ['ou_legacy'],
        groupsEnabled: true,
        groupAllowlist: ['oc_legacy'],
        groupSenderAllowlist: ['ou_member'],
        replyTimeoutMinutes: 7
      },
      mappings: { oc_legacy: { orcaChatId: 'chat-1', updatedAt: 1 } }
    },
    secrets: { appSecret: 'legacy-secret-value' }
  })
  const worker = await mountWorker(main, { host })
  try {
    const view = appOf(await worker.request('config.get'))
    assert.equal(view.id, 'default')
    assert.equal(view.domain, 'lark')
    assert.equal(view.botName, 'LegacyBot')
    assert.deepEqual(view.dmAllowlist, ['ou_legacy'])
    assert.deepEqual(view.groupAllowlist, ['oc_legacy'])
    assert.equal(view.hasSecret, true)
    // v0.3.x config has no switches: both v0.4 features default to on.
    assert.equal(view.asyncPushEnabled, true)
    assert.equal(view.itemCardsEnabled, true)
    // The new shape is persisted, but the legacy keys are untouched.
    const stored = host.data().storage.config as { apps: Array<{ id: string }> }
    assert.equal(stored.apps[0].id, 'default')
    assert.equal(host.data().secrets.appSecret, 'legacy-secret-value')
    assert.deepEqual(host.data().storage.mappings, {
      oc_legacy: { orcaChatId: 'chat-1', updatedAt: 1 }
    })
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('a failed migration write-back keeps the config that was read', async () => {
  const host = mockHost({
    results: {
      'secrets.protection': { status: 'os-keyring' },
      // The read succeeds; only the one-time v0.3.x -> { apps } write fails.
      'storage.set': () => {
        throw hostError('action_failed', 'disk read-only')
      }
    },
    storage: {
      config: {
        appId: 'cli_legacy',
        domain: 'lark',
        botName: 'LegacyBot',
        dmAllowlist: ['ou_legacy']
      }
    }
  })
  const worker = await mountWorker(main, { host })
  try {
    // Falling back to empty defaults here would let a later save overwrite the
    // old config on disk with a blank app.
    const view = appOf(await worker.request('config.get')) as {
      id: string
      appId: string
      domain: string
      botName: string
      dmAllowlist: string[]
    }
    assert.equal(view.id, 'default')
    assert.equal(view.appId, 'cli_legacy')
    assert.equal(view.domain, 'lark')
    assert.equal(view.botName, 'LegacyBot')
    assert.deepEqual(view.dmAllowlist, ['ou_legacy'])
    // The failed write did not alter the on-disk v0.3.x shape either.
    const stored = host.data().storage.config as Record<string, unknown>
    assert.equal(stored.appId, 'cli_legacy')
    assert.equal(stored.apps, undefined)
    assert.ok(worker.logs.some((line) => line.includes('迁移配置写回失败')))
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('config is saved per profile and the app secret never comes back', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const saved = (await worker.request('config.save', {
      appId: 'cli_example',
      botName: 'TestBot',
      dmAllowlist: ['ou_a'],
      groupsEnabled: true,
      groupAllowlist: ['oc_b'],
      groupSenderAllowlist: ['ou_b'],
      showProgress: false,
      replyTimeoutMinutes: 2
    })) as { ok: boolean }
    assert.equal(saved.ok, true)

    const afterConfig = appOf(await worker.request('config.get'))
    assert.equal(afterConfig.appId, 'cli_example')
    assert.deepEqual(afterConfig.dmAllowlist, ['ou_a'])
    assert.deepEqual(afterConfig.groupSenderAllowlist, ['ou_b'])
    assert.equal(afterConfig.showProgress, false)
    assert.equal(afterConfig.hasSecret, false)

    const savedSecret = (await worker.request('secret.set', { value: 'super-secret' })) as {
      ok: boolean
      hasSecret?: boolean
    }
    assert.equal(savedSecret.ok, true)
    assert.equal(savedSecret.hasSecret, true)

    const afterSecret = appOf(await worker.request('config.get'))
    assert.equal(afterSecret.hasSecret, true)
    assert.equal(JSON.stringify(afterSecret).includes('super-secret'), false)
    assert.equal(host.data().secrets?.appSecret, 'super-secret')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('skipReconnect is accepted on save but never reaches config or storage', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const saved = (await worker.request('config.save', {
      appId: 'cli_example',
      botName: 'TestBot',
      dmAllowlist: ['ou_a'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean }
    assert.equal(saved.ok, true)

    const view = appOf(await worker.request('config.get'))
    assert.equal(view.appId, 'cli_example')
    assert.deepEqual(view.dmAllowlist, ['ou_a'])
    assert.equal(Object.hasOwn(view, 'skipReconnect'), false)

    const stored = (host.data().storage.config as { apps: Array<Record<string, unknown>> }).apps[0]
    assert.equal(stored.appId, 'cli_example')
    assert.equal(Object.hasOwn(stored, 'skipReconnect'), false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('a new profile has isolated secret, mapping and config entries', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    // Configure the default first: an untouched blank profile is reused by
    // `profile.create` by design (Module F), so it would not yield a new app.
    await worker.request('config.save', {
      appId: 'cli_first',
      botName: 'First',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    const created = (await worker.request('profile.create', { name: 'Second' })) as {
      ok: boolean
      profile?: { id: string; name: string }
      config?: { apps: Array<{ id: string }> }
    }
    assert.equal(created.ok, true)
    assert.ok(created.profile)
    const profileId = created.profile!.id
    assert.match(profileId, /^app_[a-zA-Z0-9]{1,8}$/)
    assert.equal(created.profile!.name, 'Second')
    assert.equal(created.config!.apps.length, 2)

    const saved = (await worker.request('config.save', {
      profileId,
      appId: 'cli_second',
      botName: 'SecondBot',
      dmAllowlist: ['ou_second'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })) as { ok: boolean }
    assert.equal(saved.ok, true)

    const secret = (await worker.request('secret.set', {
      profileId,
      value: 'second-secret-value'
    })) as { ok: boolean }
    assert.equal(secret.ok, true)
    assert.equal(host.data().secrets.appSecret, undefined)
    assert.equal(host.data().secrets[`appSecret.${profileId}`], 'second-secret-value')

    const config = (await worker.request('config.get')) as {
      apps: Array<{ id: string; hasSecret: boolean; appId: string }>
    }
    assert.equal(config.apps.length, 2)
    assert.equal(config.apps[0].hasSecret, false)
    assert.equal(config.apps[1].hasSecret, true)
    assert.equal(config.apps[1].appId, 'cli_second')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('two profiles may not share a non-empty App ID', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: 'cli_same',
      botName: 'A',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })
    const created = (await worker.request('profile.create', { name: 'B' })) as {
      profile: { id: string }
    }
    const rejected = (await worker.request('config.save', {
      profileId: created.profile.id,
      appId: 'cli_same',
      botName: 'B',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })) as { ok: boolean; error?: string }
    assert.equal(rejected.ok, false)
    assert.match(rejected.error ?? '', /App ID/)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('deleting a profile cleans its secret, mappings and refused history', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    // Keep one configured app so `profile.create` makes a second, deletable one.
    await worker.request('config.save', {
      appId: 'cli_keep',
      botName: 'Keep',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    const created = (await worker.request('profile.create', { name: 'Doomed' })) as {
      profile: { id: string }
    }
    const id = created.profile.id
    await worker.request('config.save', {
      profileId: id,
      appId: 'cli_doomed',
      botName: 'Doomed',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })
    await worker.request('secret.set', { profileId: id, value: 'doomed-secret-value' })
    // Preload scoped mapping/history so deletion has something to clean.
    host.respond('storage.get', null)
    host.data().storage[`pushedItems.${id}`] = ['1:e1']
    host.data().storage[`openRuns.${id}`] = [{ key: 'oc_dm_1' }]
    host.data().storage[`deliveredRefs.${id}`] = [{ ref: 'r1', messageId: 'm1' }]
    const deleted = (await worker.request('profile.delete', { profileId: id })) as {
      ok: boolean
      config?: { apps: unknown[] }
    }
    assert.equal(deleted.ok, true)
    assert.equal(deleted.config!.apps.length, 1)
    assert.equal(host.data().secrets[`appSecret.${id}`], undefined)
    assert.equal(host.data().storage[`mappings.${id}`], undefined)
    assert.equal(host.data().storage[`refusedHistory.${id}`], undefined)
    assert.equal(host.data().storage[`pushedItems.${id}`], undefined)
    assert.equal(host.data().storage[`openRuns.${id}`], undefined)
    assert.equal(host.data().storage[`deliveredRefs.${id}`], undefined)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('the app count is capped at MAX_APPS', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: 'cli_app_0',
      name: 'App 0',
      botName: 'Bot 0',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    for (let index = 1; index < 10; index += 1) {
      const created = (await worker.request('profile.create', { name: `App ${index}` })) as {
        ok: boolean
        profile?: { id: string }
      }
      assert.equal(created.ok, true)
      // Mark the new profile non-blank; otherwise the next create would (by
      // Module F design) reuse this leftover instead of adding another app.
      await worker.request('config.save', {
        profileId: created.profile!.id,
        appId: `cli_app_${index}`,
        name: `App ${index}`,
        botName: `Bot ${index}`,
        dmAllowlist: [],
        groupsEnabled: false,
        groupAllowlist: [],
        groupSenderAllowlist: [],
        showProgress: false,
        replyTimeoutMinutes: 2,
        skipReconnect: true
      })
    }
    const rejected = (await worker.request('profile.create', { name: 'Too many' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(rejected.ok, false)
    assert.match(rejected.error ?? '', /上限/)
    const config = (await worker.request('config.get')) as { apps: unknown[] }
    assert.equal(config.apps.length, 10)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('a secret is refused when no OS keyring is available', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'unavailable' } } })
  const worker = await mountWorker(main, { host })
  try {
    const result = (await worker.request('secret.set', { value: 'x' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /密钥库/)
    assert.equal(host.data().secrets?.appSecret, undefined)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('a failing secret write returns an error with the secret redacted', async () => {
  const host = mockHost({
    results: {
      'secrets.protection': { status: 'os-keyring' },
      'secrets.set': () => {
        throw hostError('action_failed', 'keyring echoed super-secret-value')
      }
    }
  })
  const worker = await mountWorker(main, { host })
  try {
    const result = (await worker.request('secret.set', { value: 'super-secret-value' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(result.ok, false)
    assert.equal((result.error ?? '').includes('super-secret-value'), false)
    assert.match(result.error ?? '', /\[已隐藏\]/)
    assert.equal(worker.logs.some((line) => line.includes('super-secret-value')), false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('connect without credentials reports an error and opens no connection', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const result = (await worker.request('bridge.connect')) as { ok: boolean; error?: string }
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /App ID/)
    const status = (await worker.request('status.get')) as {
      state: string
      error: string | null
    }
    assert.equal(status.state, 'error')
    assert.ok(status.error)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('connecting a disabled profile is refused without touching the connection', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const base = {
      appId: 'cli_disabled',
      botName: 'Off',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    }
    await worker.request('config.save', { ...base, skipReconnect: true })
    await worker.request('secret.set', { value: 'disabled-secret-value' })
    await worker.request('config.save', { ...base, enabled: false })

    const result = (await worker.request('bridge.connect', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /已停用/)
    const status = (await worker.request('status.get')) as {
      profiles: Array<{ state: string; error: string | null }>
    }
    assert.equal(status.profiles[0].state, 'disconnected')
    assert.equal(status.profiles[0].error, null)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('batch connect skips an app with no App ID or secret instead of marking it an error', async () => {
  const host = mockHost({
    results: { 'secrets.protection': { status: 'os-keyring' } },
    secrets: { appSecret: 'configured-secret-value' }
  })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: 'cli_configured',
      botName: 'Configured',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    const created = (await worker.request('profile.create', { name: 'Unconfigured' })) as {
      profile: { id: string }
    }
    const freshId = created.profile.id

    // Fail the eligible app before it reaches the network; the unconfigured app
    // must never be attempted at all.
    host.respond('secrets.get', null)

    const result = (await worker.request('bridge.connect')) as { ok: boolean; error?: string }
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /App Secret/)

    const status = (await worker.request('status.get')) as {
      profiles: Array<{ id: string; state: string; error: string | null }>
    }
    const fresh = status.profiles.find((profile) => profile.id === freshId)!
    assert.equal(fresh.state, 'disconnected')
    assert.equal(fresh.error, null)
    // The eligible app did try, and its failure is reported on it alone.
    const configured = status.profiles.find((profile) => profile.id === 'default')!
    assert.equal(configured.state, 'error')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('disconnect is safe when nothing is connected', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    assert.deepEqual(await worker.request('bridge.disconnect'), { ok: true })
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('qr.start saves the secret, config and DM allowlist, then connects', async () => {
  let connects = 0
  let connectedProfileId = ''
  main.setQrRuntimeOverrides({
    renderQr: async () => 'data:image/png;base64,ZmFrZS1xcg==',
    register: async (options) => {
      options.onQRCodeReady({ url: 'https://accounts.feishu.cn/qr/1', expireIn: 300 })
      return {
        client_id: 'cli_qr',
        client_secret: '{{SECRET_x1vw0qoe}}',
        user_info: { open_id: 'ou_scan', tenant_brand: 'feishu' }
      }
    },
    connect: async (profileId) => {
      connects += 1
      connectedProfileId = profileId ?? ''
      return { ok: true }
    }
  })
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const start = (await worker.request('qr.start', {
      domain: 'feishu',
      profileId: 'default'
    })) as {
      ok: boolean
      sessionId?: string
      authUrl?: string
      qrDataUri?: string
      profileId?: string
    }
    assert.equal(start.ok, true)
    assert.ok(start.sessionId)
    assert.ok(start.authUrl)
    assert.equal(start.qrDataUri, 'data:image/png;base64,ZmFrZS1xcg==')
    assert.equal(start.profileId, 'default')

    await waitFor(() => host.data().secrets?.appSecret === '{{SECRET_x1vw0qoe}}')
    await waitFor(() => connects === 1)
    assert.equal(connectedProfileId, 'default')

    const view = appOf(await worker.request('config.get'))
    assert.equal(view.appId, 'cli_qr')
    assert.equal(view.domain, 'feishu')
    assert.deepEqual(view.dmAllowlist, ['ou_scan'])
    // Group senders are strict: the scanning owner is also added there so a
    // freshly created app works for them in an allowlisted group.
    assert.deepEqual(view.groupSenderAllowlist, ['ou_scan'])
    assert.equal(view.hasSecret, true)

    const updates = worker.posts.filter((post) => post.event === 'qr.update')
    assert.ok(updates.some((post) => (post.payload as { status?: string }).status === 'success'))
    // The secret travels only to secrets.set, never to a panel event.
    assert.equal(JSON.stringify(worker.posts).includes('{{SECRET_x1vw0qoe}}'), false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
    main.resetQrRuntimeOverrides()
  }
})

test('qr.start with no target creates a new profile on success', async () => {
  let connects = 0
  main.setQrRuntimeOverrides({
    renderQr: async () => 'QR',
    register: async () => ({
      client_id: 'cli_new',
      client_secret: '{{SECRET_zz3lpq8m}}',
      user_info: { open_id: 'ou_new', tenant_brand: 'feishu' }
    }),
    connect: async () => {
      connects += 1
      return { ok: true }
    }
  })
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    // Fill the default profile so the scan cannot reuse the empty first-run slot.
    await worker.request('config.save', {
      appId: 'cli_first',
      botName: 'First',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })
    await worker.request('secret.set', { value: 'first-secret-value' })
    await worker.request('qr.start', { domain: 'feishu' })
    await waitFor(() => connects === 1)

    const config = (await worker.request('config.get')) as {
      apps: Array<{ id: string; appId: string; hasSecret: boolean }>
    }
    assert.equal(config.apps.length, 2)
    const created = config.apps[1]
    assert.match(created.id, /^app_/)
    assert.equal(created.appId, 'cli_new')
    assert.equal(created.hasSecret, true)
    assert.equal(host.data().secrets[`appSecret.${created.id}`], '{{SECRET_zz3lpq8m}}')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
    main.resetQrRuntimeOverrides()
  }
})

test('a failed qr.start writes no secret and leaves the config unchanged', async () => {
  main.setQrRuntimeOverrides({
    renderQr: async () => 'QR',
    register: async () => {
      throw { code: 'access_denied', description: 'user denied' }
    }
  })
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const start = (await worker.request('qr.start', { domain: 'feishu' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(start.ok, false)
    assert.match(start.error ?? '', /取消授权/)
    assert.equal(host.data().secrets?.appSecret, undefined)
    const view = appOf(await worker.request('config.get'))
    assert.equal(view.appId, '')
    assert.equal(view.hasSecret, false)
    assert.deepEqual(view.dmAllowlist, [])
  } finally {
    await worker.deactivate()
    main.resetQrRuntimeOverrides()
  }
})

test('qr success refuses a duplicate App ID before writing a secret or config', async () => {
  let connects = 0
  main.setQrRuntimeOverrides({
    renderQr: async () => 'QR',
    register: async () => ({
      client_id: 'cli_dup',
      client_secret: 'dup-secret-value',
      user_info: { open_id: 'ou_dup', tenant_brand: 'feishu' }
    }),
    connect: async () => {
      connects += 1
      return { ok: true }
    }
  })
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: 'cli_dup',
      botName: 'Primary',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })
    const created = (await worker.request('profile.create', { name: 'Second' })) as {
      profile: { id: string }
    }
    const secondId = created.profile.id

    const started = (await worker.request('qr.start', {
      domain: 'feishu',
      profileId: secondId
    })) as { ok: boolean }
    assert.equal(started.ok, true)

    await waitFor(
      () =>
        worker.posts.some(
          (post) =>
            post.event === 'qr.update' &&
            (post.payload as { status?: string }).status === 'error'
        )
    )
    const errorPost = worker.posts
      .filter((post) => post.event === 'qr.update')
      .map((post) => post.payload as { status?: string; error?: string })
      .filter((payload) => payload.status === 'error')
      .at(-1)
    assert.match(errorPost?.error ?? '', /App ID/)

    // No secret was written, no profile changed, and no connection started.
    assert.equal(connects, 0)
    assert.equal(host.data().secrets[`appSecret.${secondId}`], undefined)
    const config = (await worker.request('config.get')) as {
      apps: Array<{ id: string; appId: string; hasSecret: boolean }>
    }
    const second = config.apps.find((app) => app.id === secondId)!
    assert.equal(second.appId, '')
    assert.equal(second.hasSecret, false)
    const primary = config.apps.find((app) => app.id === 'default')!
    assert.equal(primary.appId, 'cli_dup')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
    main.resetQrRuntimeOverrides()
  }
})

test('a failed QR persist rolls back the secret and the in-memory profile', async () => {
  let connects = 0
  main.setQrRuntimeOverrides({
    renderQr: async () => 'QR',
    register: async () => ({
      client_id: 'cli_rollback',
      client_secret: 'qr-rollback-secret',
      user_info: { open_id: 'ou_rollback', tenant_brand: 'feishu' }
    }),
    connect: async () => {
      connects += 1
      return { ok: true }
    }
  })
  const host = mockHost({
    results: {
      'secrets.protection': { status: 'os-keyring' },
      'storage.set': () => {
        throw hostError('action_failed', 'disk full')
      }
    }
  })
  const worker = await mountWorker(main, { host })
  try {
    const started = (await worker.request('qr.start', {
      domain: 'feishu',
      profileId: 'default'
    })) as { ok: boolean }
    assert.equal(started.ok, true)

    await waitFor(
      () =>
        worker.posts.some(
          (post) =>
            post.event === 'qr.update' &&
            (post.payload as { status?: string }).status === 'error'
        )
    )
    // The just-written secret is rolled back and no connection is opened.
    assert.equal(connects, 0)
    assert.equal(host.data().secrets.appSecret, undefined)
    const view = appOf(await worker.request('config.get')) as {
      appId: string
      hasSecret: boolean
    }
    assert.equal(view.appId, '')
    assert.equal(view.hasSecret, false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
    main.resetQrRuntimeOverrides()
  }
})

test('a failed QR persist leaves memory untouched and restores the previous secret', async () => {
  let connects = 0
  main.setQrRuntimeOverrides({
    renderQr: async () => 'QR',
    register: async () => ({
      client_id: 'cli_replaced',
      client_secret: 'new-secret-value',
      user_info: { open_id: 'ou_replace', tenant_brand: 'feishu' }
    }),
    connect: async () => {
      connects += 1
      return { ok: true }
    }
  })
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: 'cli_existing',
      botName: 'Existing',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    await worker.request('secret.set', { value: 'old-secret-value' })

    // Only from here does the config write fail.
    host.respond('storage.set', () => {
      throw hostError('action_failed', 'disk full')
    })

    await worker.request('qr.start', { domain: 'feishu', profileId: 'default' })
    await waitFor(() =>
      worker.posts.some(
        (post) =>
          post.event === 'qr.update' &&
          (post.payload as { status?: string }).status === 'error'
      )
    )

    // Persist runs before the memory commit, so the profile is unchanged.
    assert.equal(connects, 0)
    const view = appOf(await worker.request('config.get')) as {
      appId: string
      hasSecret: boolean
    }
    assert.equal(view.appId, 'cli_existing')
    assert.equal(view.hasSecret, true)
    // The previous string secret is restored, not deleted.
    assert.equal(host.data().secrets.appSecret, 'old-secret-value')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
    main.resetQrRuntimeOverrides()
  }
})

test('a QR rollback skips deleting a secret whose previous value could not be read', async () => {
  main.setQrRuntimeOverrides({
    renderQr: async () => 'QR',
    register: async () => ({
      client_id: 'cli_unknown_previous',
      client_secret: 'new-secret-value',
      user_info: { open_id: 'ou_unknown', tenant_brand: 'feishu' }
    }),
    connect: async () => ({ ok: true })
  })
  const host = mockHost({
    results: {
      'secrets.protection': { status: 'os-keyring' },
      // The read fails before the QR write, so the rollback cannot know whether
      // a key existed; deleting it could destroy a working secret.
      'secrets.get': () => {
        throw hostError('action_failed', 'keyring locked')
      },
      'storage.set': () => {
        throw hostError('action_failed', 'disk full')
      }
    }
  })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('qr.start', { domain: 'feishu', profileId: 'default' })
    await waitFor(() =>
      worker.posts.some(
        (post) =>
          post.event === 'qr.update' &&
          (post.payload as { status?: string }).status === 'error'
      )
    )
    // The freshly written secret stays: the prior state was unknown.
    assert.equal(host.data().secrets.appSecret, 'new-secret-value')
    const view = appOf(await worker.request('config.get')) as { appId: string }
    assert.equal(view.appId, '')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
    main.resetQrRuntimeOverrides()
  }
})

test('a failed persist leaves an in-memory config save unapplied', async () => {
  const host = mockHost({
    results: {
      'secrets.protection': { status: 'os-keyring' },
      'storage.set': () => {
        throw hostError('action_failed', 'disk full')
      }
    }
  })
  const worker = await mountWorker(main, { host })
  try {
    const saved = (await worker.request('config.save', {
      appId: 'cli_not_saved',
      botName: 'Never',
      dmAllowlist: ['ou_lost'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, false)

    // config.get reads the live in-memory state, which must not have changed.
    const view = appOf(await worker.request('config.get')) as {
      appId: string
      dmAllowlist: string[]
    }
    assert.equal(view.appId, '')
    assert.deepEqual(view.dmAllowlist, [])
    assert.equal(host.data().storage.config, undefined)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('re-enabling a configured profile reconnects it', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const base = {
      appId: '',
      name: 'Alpha',
      botName: 'AlphaBot',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    }
    const disabled = (await worker.request('config.save', {
      ...base,
      enabled: false
    })) as { ok: boolean }
    assert.equal(disabled.ok, true)
    await worker.request('secret.set', { value: 'reenable-secret-value' })

    const reenabled = (await worker.request('config.save', {
      ...base,
      enabled: true
    })) as { ok: boolean }
    assert.equal(reenabled.ok, true)

    // The reconnect runs with an empty App ID, so it fails without a network
    // call and leaves the profile in the error state.
    type Status = { profiles: Array<{ state: string; error: string | null }> }
    const deadline = Date.now() + 2000
    let status = (await worker.request('status.get')) as Status
    while (status.profiles[0].state !== 'error' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 10))
      status = (await worker.request('status.get')) as Status
    }
    assert.equal(status.profiles[0].state, 'error')
    assert.match(status.profiles[0].error ?? '', /App ID/)
    // Saving with enabled=false again disconnects instead of reconnecting.
    const disabledAgain = (await worker.request('config.save', {
      ...base,
      enabled: false
    })) as { ok: boolean }
    assert.equal(disabledAgain.ok, true)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('a single profile keeps the v0.3.2 status bar text and tooltip', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: '',
      botName: 'TestBot',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })
    const answer = await worker.command('feishu.status')
    assert.match(String(answer), /Bot：TestBot/)
    const updates = host.callsOf('statusBar.update') as Array<{
      text?: string
      tooltip?: string
      tone?: string
    }>
    const last = updates.at(-1)
    assert.equal(last?.text, 'Feishu 未连接')
    assert.equal(last?.tone, 'neutral')
    assert.match(last?.tooltip ?? '', /Feishu Bridge/)
    assert.match(last?.tooltip ?? '', /Bot：TestBot/)
    assert.match(last?.tooltip ?? '', /未连接/)
    // The tooltip never carries the App Secret.
    assert.equal(JSON.stringify(updates).includes('super-secret'), false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('multiple profiles show an aggregate, sanitized status bar within 180 chars', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: '',
      name: 'Alpha',
      botName: 'AlphaBot',
      dmAllowlist: ['ou_secret_member'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })
    await worker.request('profile.create', { name: 'Beta' })
    await worker.command('feishu.status')

    const updates = host.callsOf('statusBar.update') as Array<{
      text?: string
      tooltip?: string
    }>
    const last = updates.at(-1)
    assert.equal(last?.text, 'Feishu 0/2 已连接')
    assert.match(last?.tooltip ?? '', /0\/2 已连接/)
    assert.match(last?.tooltip ?? '', /Alpha/)
    assert.match(last?.tooltip ?? '', /Beta/)
    assert.ok((last?.tooltip ?? '').length <= 180)
    // No raw allowlist id and no secret in the tooltip.
    assert.equal((last?.tooltip ?? '').includes('ou_secret_member'), false)
    assert.equal(JSON.stringify(updates).includes('super-secret'), false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('saving config refreshes the status bar tooltip immediately', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const saved = (await worker.request('config.save', {
      appId: '',
      botName: 'StatusBot',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })) as { ok: boolean }
    assert.equal(saved.ok, true)

    // No explicit feishu.status command: the save itself refreshes the bar.
    await waitFor(() => {
      const updates = host.callsOf('statusBar.update') as Array<{ tooltip?: string }>
      return (updates.at(-1)?.tooltip ?? '').includes('Bot：StatusBot')
    })
    const updates = host.callsOf('statusBar.update') as Array<{ tooltip?: string }>
    assert.match(updates.at(-1)?.tooltip ?? '', /Bot：StatusBot/)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('refused history is listed, dismissed and cleared per profile', async () => {
  const host = mockHost({
    results: { 'secrets.protection': { status: 'os-keyring' } },
    storage: {
      refusedHistory: [
        { kind: 'group', id: 'oc_1', count: 3, firstAt: 10, lastAt: 30, name: 'Team' },
        { kind: 'dm', id: 'ou_1', count: 1, firstAt: 20, lastAt: 20 }
      ]
    }
  })
  const worker = await mountWorker(main, { host })
  try {
    const list = (await worker.request('refused.list')) as {
      ok: boolean
      entries: Array<{ id: string; count: number; name?: string }>
    }
    assert.equal(list.ok, true)
    assert.deepEqual(list.entries.map((entry) => entry.id), ['oc_1', 'ou_1'])
    assert.equal(list.entries[0].name, 'Team')

    const dismissed = (await worker.request('refused.dismiss', {
      kind: 'group',
      id: 'oc_1'
    })) as { ok: boolean; entries: Array<{ id: string }> }
    assert.deepEqual(dismissed.entries.map((entry) => entry.id), ['ou_1'])

    const cleared = (await worker.request('refused.clear')) as {
      ok: boolean
      entries: unknown[]
    }
    assert.deepEqual(cleared.entries, [])
    assert.deepEqual(host.data().storage.refusedHistory, [])
    // The status view carries the same per-profile history.
    const status = (await worker.request('status.get')) as {
      profiles: Array<{ refusedHistory: unknown[] }>
    }
    assert.deepEqual(status.profiles[0].refusedHistory, [])
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('backup export is secret-free and import previews before applying', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: 'cli_export',
      botName: 'Export',
      dmAllowlist: ['ou_export'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    })
    await worker.request('secret.set', { value: 'export-secret-value' })

    const exported = (await worker.request('backup.export')) as {
      ok: boolean
      json?: string
      filename?: string
    }
    assert.equal(exported.ok, true)
    assert.match(exported.filename ?? '', /^feishu-bridge-backup-.*\.json$/)
    const json = exported.json!
    for (const forbidden of ['appSecret', 'hasSecret', 'refusedHistory', 'mappings', 'export-secret-value']) {
      assert.equal(json.includes(forbidden), false, `backup leaked ${forbidden}`)
    }

    // A second profile, imported by App ID, keeps the local secret.
    const incoming = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      apps: [
        {
          id: 'app_imported',
          name: 'Imported',
          appId: 'cli_export',
          dmAllowlist: ['ou_imported']
        },
        { id: 'app_new', name: 'New', appId: 'cli_new' }
      ]
    })
    const preview = (await worker.request('backup.import', {
      json: incoming,
      dryRun: true
    })) as { ok: boolean; preview?: { added: number; updated: number } }
    assert.equal(preview.ok, true)
    assert.equal(preview.preview?.updated, 1)
    assert.equal(preview.preview?.added, 1)
    // Dry run must not change anything.
    assert.equal((await worker.request('config.get') as { apps: unknown[] }).apps.length, 1)

    const applied = (await worker.request('backup.import', { json: incoming })) as {
      ok: boolean
      config?: { apps: Array<{ id: string; appId: string; hasSecret: boolean; dmAllowlist: string[] }> }
    }
    assert.equal(applied.ok, true)
    const apps = applied.config!.apps
    assert.equal(apps.length, 2)
    const updated = apps.find((app) => app.appId === 'cli_export')!
    assert.equal(updated.id, 'default')
    assert.equal(updated.hasSecret, true)
    assert.deepEqual(updated.dmAllowlist, ['ou_imported'])
    const added = apps.find((app) => app.appId === 'cli_new')!
    assert.equal(added.hasSecret, false)
    assert.equal(host.data().secrets.appSecret, 'export-secret-value')
    assert.equal(host.data().secrets[`appSecret.${added.id}`], undefined)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('worker logs redact secrets before sanitizing', async () => {
  // Overrides are captured when the worker activates, so install them first.
  main.setQrRuntimeOverrides({
    register: async () => {
      throw { code: 'server_error', description: 'upstream echoed log-secret-value' }
    }
  })
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const saved = (await worker.request('secret.set', { value: 'log-secret-value' })) as {
      ok: boolean
    }
    assert.equal(saved.ok, true)

    // The QR failure log line carries the SDK's description, which echoes the
    // secret that was just stored.
    const started = (await worker.request('qr.start', { domain: 'feishu' })) as {
      ok: boolean
    }
    assert.equal(started.ok, false)

    const line = worker.logs.find((entry) => entry.includes('二维码授权失败'))
    assert.ok(line, 'expected a QR failure log line')
    assert.equal(line.includes('log-secret-value'), false)
    assert.match(line, /\[已隐藏\]/)

    // Profile-less diagnostics go to the global ring only: the first app's
    // ring stays clean so another app's errors can never pollute it.
    const listed = (await worker.request('logs.list', { profileId: 'default' })) as {
      ok: boolean
      entries: Array<{ level: string; scope: string; message: string; profileId?: string }>
    }
    assert.equal(listed.ok, true)
    assert.equal(
      listed.entries.some((entry) => entry.message.includes('二维码授权失败')),
      false
    )
    const global = (await worker.request('logs.list')) as {
      ok: boolean
      entries: Array<{ level: string; scope: string; message: string; profileId?: string }>
    }
    assert.equal(global.ok, true)
    const ringLine = global.entries.find((entry) => entry.message.includes('二维码授权失败'))
    assert.ok(ringLine, 'expected the QR failure in the global log ring')
    assert.equal(ringLine!.level, 'warn')
    assert.equal(ringLine!.scope, 'qr')
    assert.equal(ringLine!.profileId, undefined)
    assert.equal(ringLine!.message.includes('log-secret-value'), false)
    assert.match(ringLine!.message, /\[已隐藏\]/)
  } finally {
    await worker.deactivate()
    main.resetQrRuntimeOverrides()
  }
})

test('qr.cancel is safe for a session that is not open', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    assert.deepEqual(await worker.request('qr.cancel', { sessionId: 'missing' }), { ok: true })
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('the async push and item card switches persist as off and default on', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const base = {
      appId: '',
      botName: '',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    }
    const saved = (await worker.request('config.save', {
      ...base,
      asyncPushEnabled: false,
      itemCardsEnabled: false,
      docReadingEnabled: false
    })) as { ok: boolean }
    assert.equal(saved.ok, true)

    const view = appOf(await worker.request('config.get'))
    assert.equal(view.asyncPushEnabled, false)
    assert.equal(view.itemCardsEnabled, false)
    assert.equal(view.docReadingEnabled, false)
    const stored = host.data().storage.config as { apps: Array<Record<string, unknown>> }
    assert.equal(stored.apps[0].asyncPushEnabled, false)
    assert.equal(stored.apps[0].itemCardsEnabled, false)
    assert.equal(stored.apps[0].docReadingEnabled, false)

    // Saving without the switches keeps the stored false values (no reset).
    await worker.request('config.save', { ...base, botName: 'Still Off' })
    const kept = appOf(await worker.request('config.get'))
    assert.equal(kept.asyncPushEnabled, false)
    assert.equal(kept.itemCardsEnabled, false)
    assert.equal(kept.docReadingEnabled, false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('doc reading switch saves discretely with changedFields', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const base = {
      appId: 'cli_doc_switch',
      botName: 'DocBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    }
    const saved = (await worker.request('config.save', {
      ...base,
      docReadingEnabled: false,
      changedFields: ['docReadingEnabled']
    })) as { ok: boolean }
    assert.equal(saved.ok, true)
    const view = appOf(await worker.request('config.get'))
    assert.equal(view.docReadingEnabled, false)
    // The next full save without the field keeps the stored false value.
    await worker.request('config.save', { ...base, botName: 'Still DocBot' })
    assert.equal(appOf(await worker.request('config.get')).docReadingEnabled, false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('streamingReplyEnabled and replyCardMetaFooter save discretely and never reconnect', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const base = {
      appId: 'cli_stream_switch',
      botName: 'StreamBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    }
    const saved = (await worker.request('config.save', {
      ...base,
      streamingReplyEnabled: false,
      replyCardMetaFooter: true,
      changedFields: ['streamingReplyEnabled', 'replyCardMetaFooter']
    })) as { ok: boolean }
    assert.equal(saved.ok, true)
    const view = appOf(await worker.request('config.get'))
    assert.equal(view.streamingReplyEnabled, false)
    assert.equal(view.replyCardMetaFooter, true)

    // Subsequent save omitting those fields keeps their stored values.
    await worker.request('config.save', { ...base, botName: 'StreamBot2' })
    const kept = appOf(await worker.request('config.get'))
    assert.equal(kept.streamingReplyEnabled, false)
    assert.equal(kept.replyCardMetaFooter, true)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('backup.import refuses local pushed-item history', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const incoming = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      apps: [{ appId: 'cli_1', pushedItems: ['42:e9'] }]
    })
    const result = (await worker.request('backup.import', { json: incoming })) as {
      ok: boolean
      error?: string
    }
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /pushedItems/)
    // A refused import leaves the live config untouched.
    assert.equal((await worker.request('config.get') as { apps: unknown[] }).apps.length, 1)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

interface FakeChannelRecord {
  chatId: string
  input: { markdown?: string; text?: string; card?: object }
  messageId: string
}

function fakeChannel(chats: Array<{ id: string; name: string }>): {
  channel: Record<string, unknown>
  sent: FakeChannelRecord[]
  setChats: (next: Array<{ id: string; name: string }>) => void
  failChats: (error: Error) => void
  /** Delivers a normalized channel event as the SDK would. */
  emit: (event: string, payload: unknown) => void
  /** Delivers a raw IM event as the SDK's `onRawEvent` would. */
  emitRaw: (eventType: string, payload: unknown) => void
} {
  const sent: FakeChannelRecord[] = []
  let nextChats = chats
  let chatError: Error | null = null
  let seq = 0
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>()
  const rawHandlers = new Map<string, Array<(payload: unknown) => void | Promise<void>>>()
  const channel: Record<string, unknown> = {
    on(event: string, handler: (...args: unknown[]) => void) {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
    },
    onRawEvent(eventType: string, handler: (payload: unknown) => void | Promise<void>) {
      const list = rawHandlers.get(eventType) ?? []
      list.push(handler)
      rawHandlers.set(eventType, list)
      return () => {
        const current = rawHandlers.get(eventType) ?? []
        rawHandlers.set(
          eventType,
          current.filter((candidate) => candidate !== handler)
        )
      }
    },
    getBotIdentity() {
      return { openId: 'ou_bot', name: 'TestBot' }
    },
    async connect() {},
    async disconnect() {},
    async send(chatId: string, input: FakeChannelRecord['input']) {
      seq += 1
      const record = { chatId, input, messageId: `fake-${seq}` }
      sent.push(record)
      return { messageId: record.messageId }
    },
    async updateCard() {},
    async recallMessage() {},
    async addReaction() {
      return 'reaction-1'
    },
    async removeReaction() {},
    async fetchRawMessage() {
      return []
    },
    async listChats() {
      if (chatError) throw chatError
      return nextChats
    },
    async getChatInfo() {
      return { name: 'Group' }
    }
  }
  return {
    channel,
    sent,
    setChats(value) {
      nextChats = value
    },
    failChats(error) {
      chatError = error
    },
    emit(event, payload) {
      for (const handler of handlers.get(event) ?? []) handler(payload)
    },
    emitRaw(eventType, payload) {
      for (const handler of rawHandlers.get(eventType) ?? []) void handler(payload)
    }
  }
}

/**
 * A channel whose `connect`/`disconnect` are observable and can be held open.
 * `gateConnect` parks `connect` on a deferred so a lifecycle delete can commit
 * while the connect handler is still waiting; `failDisconnect` lets a delete's
 * lock-external teardown fail visibly.
 */
function controlledChannel(options: { gateConnect?: boolean; failDisconnect?: boolean } = {}) {
  const base = fakeChannel([])
  const entered = deferred()
  const release = deferred()
  const state = { connects: 0, disconnects: 0, connected: false }
  base.channel.connect = async () => {
    state.connects += 1
    entered.resolve()
    if (options.gateConnect !== false) await release.promise
    state.connected = true
  }
  base.channel.disconnect = async () => {
    state.disconnects += 1
    state.connected = false
    if (options.failDisconnect) throw new Error('disconnect failed')
  }
  return {
    ...base,
    state,
    connectEntered: entered.promise,
    releaseConnect: release.resolve
  }
}

/** Lets handler microtasks and queued bridge work run without sleeping. */
async function flushAsyncWork(): Promise<void> {
  await new Promise<void>((resolve) => setImmediate(resolve))
  await new Promise<void>((resolve) => setImmediate(resolve))
}

function fakeCli(row: Record<string, unknown>, options: { questionCount?: number; multiSelect?: boolean } = {}) {
  const calls = { listItems: 0, showItem: 0, handoffs: [] as Array<{ bot: string; subject: string; body: string }> }
  const ask = {
    askEventId: 'evt-1',
    context: 'A release decision',
    prompt: 'Ship it?',
    options: [{ label: 'Yes' }, { label: 'No' }],
    recommended: 0,
    ...(options.questionCount && options.questionCount > 1
      ? { questionCount: options.questionCount }
      : {}),
    ...(options.multiSelect ? { multiSelect: true } : {})
  }
  return {
    calls,
    cli: {
      async listBots() {
        return []
      },
      chatSubject(subject: string) {
        return subject
      },
      async listItems() {
        calls.listItems += 1
        return [row]
      },
      async showItem() {
        calls.showItem += 1
        return { item: row, ask }
      },
      async sendHandoff(input: { bot: string; subject: string; body: string }) {
        calls.handoffs.push(input)
      },
      async readReply() {
        return { text: null, state: 'done', entries: [], limited: false }
      }
    }
  }
}

async function connectedWorker(options: {
  itemCards?: boolean
  channel: ReturnType<typeof fakeChannel>
  cli: ReturnType<typeof fakeCli> | { cli: Record<string, unknown>; calls?: unknown }
  storage?: Record<string, JsonValue>
  overrides?: Record<string, unknown>
  config?: Record<string, unknown>
}) {
  const host = mockHost({
    results: { 'secrets.protection': { status: 'os-keyring' } },
    ...(options.storage ? { storage: options.storage } : {})
  })
  const worker = await mountWorker(main, { host })
  main.setRuntimeOverrides({
    channelFactory: () => options.channel.channel,
    cli: () => options.cli.cli,
    ...(options.overrides ? options.overrides : {})
  })
  await worker.request('config.save', {
    appId: 'cli_worker_test',
    enabled: true,
    botName: 'TestBot',
    dmAllowlist: ['ou_user'],
    groupsEnabled: false,
    groupAllowlist: [],
    groupSenderAllowlist: [],
    showProgress: false,
    itemCardsEnabled: options.itemCards !== false,
    replyTimeoutMinutes: 2,
    skipReconnect: true,
    ...(options.config ? options.config : {})
  })
  await worker.request('secret.set', { value: 'worker-secret-value' })
  await worker.request('bridge.connect', { profileId: 'default' })
  return { worker, host }
}

test('chats.list needs a connection and returns a sorted, deduped id/name list', async () => {
  const channel = fakeChannel([
    { id: 'oc_b', name: 'Beta' },
    { id: 'oc_a', name: 'Alpha' },
    { id: 'oc_b', name: 'Beta duplicate' }
  ])
  const cli = fakeCli({
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Ship?',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 4,
    lastEventId: 'evt-l',
    updatedAt: 0
  })
  const { worker } = await connectedWorker({ channel, cli, itemCards: false })
  try {
    const result = (await worker.request('chats.list')) as {
      ok: boolean
      error?: string
      chats: Array<{ id: string; name?: string }>
    }
    assert.equal(result.ok, true)
    assert.deepEqual(result.chats, [
      { id: 'oc_a', name: 'Alpha' },
      { id: 'oc_b', name: 'Beta' }
    ])

    channel.failChats(new Error('permission denied: worker-secret-value leaked'))
    const failed = (await worker.request('chats.list')) as { ok: boolean; error?: string; chats: unknown[] }
    assert.equal(failed.ok, false)
    assert.deepEqual(failed.chats, [])
    assert.match(failed.error ?? '', /^读取群列表失败/)
    assert.equal((failed.error ?? '').includes('worker-secret-value'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('opening a decision only uses the tracked local owner and does not consume its reply', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli({
    uid: 'u1', number: 42, owner: { name: 'TestBot', botId: 'owner-1' },
    title: 'Question', status: 'needs_you', chat: { id: 'bot-group-member-abc' },
    question: null, version: 4, lastEventId: 'evt-1', updatedAt: 1
  })
  const opened: string[] = []
  const { worker } = await connectedWorker({
    channel, cli, overrides: { openItemLink: async (url: string) => { opened.push(url) } }
  })
  try {
    await main.pollItemsOnceForTest()
    const sent = channel.sent.find((record) => record.input.card)!
    const value = { kind: 'orca_item_open', itemNumber: 42, askEventId: 'evt-1', profileId: 'default' }
    const click = (patch: Record<string, unknown>, openId = 'ou_user', messageId = sent.messageId) =>
      main.dispatchCardActionForTest('default', {
        messageId, operator: { openId }, action: { value: { ...value, ...patch } }
      })
    await click({}, 'ou_stranger')
    await click({}, 'ou_user', 'om_wrong')
    await click({ profileId: 'other' })
    await click({ itemNumber: 43 })
    await click({ askEventId: 'evt-2' })
    assert.deepEqual(opened, [])
    const refreshed = await click({ url: 'https://example.invalid/', botId: 'someone-else' })
    const openValue = (card: unknown) => {
      const { body } = card as { body: { elements: { behaviors?: { value: Record<string, unknown> }[] }[] } }
      const value = body.elements.flatMap(el => el.behaviors ?? []).find(b => b.value.kind === 'orca_item_open')
      assert.ok(value)
      return value.value
    }
    const updatedCard = (response: unknown) => {
      const { card } = response as { card: { type: string; data: object } }
      assert.equal(card.type, 'raw')
      return card.data
    }
    const initial = openValue(sent.input.card)
    const next = openValue(updatedCard(refreshed))
    // The channel deduplicates button values by their first 128 characters.
    assert.notEqual(JSON.stringify(initial).slice(0, 128), JSON.stringify(next).slice(0, 128))
    const again = await click(next)
    assert.notEqual(openValue(updatedCard(again)).nonce, next.nonce)
    assert.deepEqual(opened, Array(2).fill('orca://bot/owner-1?botItem=42'))
    assert.equal(cli.calls.handoffs.length, 0)
    await click({ kind: 'orca_item_answer', botName: 'TestBot', optionIndex: 0 })
    assert.equal(cli.calls.handoffs.length, 1)
    assert.match(cli.calls.handoffs[0]!.body, /--to bot:owner-1 --item 42 --type handoff/)
    assert.match(cli.calls.handoffs[0]!.body, /"answer":"Yes"/)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a failed open returns a fresh nonce so the same card can be opened again', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli({
    uid: 'u1', number: 42, owner: { name: 'TestBot', botId: 'owner-1' },
    title: 'Question', status: 'needs_you', chat: { id: 'chat-1' },
    question: null, version: 4, lastEventId: 'evt-1', updatedAt: 1
  })
  let attempts = 0
  const { worker } = await connectedWorker({
    channel, cli,
    overrides: {
      openItemLink: async () => {
        attempts += 1
        if (attempts === 1) throw new Error('launcher unavailable')
      }
    }
  })
  try {
    await main.pollItemsOnceForTest()
    const sent = channel.sent.find((record) => record.input.card)!
    const initial = openActionValue(sent.input.card)
    const value = { kind: 'orca_item_open', itemNumber: 42, askEventId: 'evt-1', profileId: 'default' }
    const click = (next: Record<string, unknown>) =>
      main.dispatchCardActionForTest('default', {
        messageId: sent.messageId,
        operator: { openId: 'ou_user' },
        action: { value: next }
      }) as Promise<OpenActionResponse | undefined>
    const failed = await click({ ...value, nonce: initial.nonce })
    assert.equal(failed?.toast?.type, 'error')
    const next = openActionValue(rawOpenCard(failed))
    assert.notEqual(next.nonce, initial.nonce)
    assert.notEqual(JSON.stringify(initial).slice(0, 128), JSON.stringify(next).slice(0, 128))
    assert.equal(attempts, 1)
    const retried = await click(next)
    assert.equal(retried?.toast?.type, 'success')
    assert.notEqual(openActionValue(rawOpenCard(retried)).nonce, next.nonce)
    assert.equal(attempts, 2)
    assert.equal(cli.calls.handoffs.length, 0)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a hanging open returns within the callback budget and can be clicked again', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli({
    uid: 'u1', number: 42, owner: { name: 'TestBot', botId: 'owner-1' },
    title: 'Question', status: 'needs_you', chat: { id: 'chat-1' },
    question: null, version: 4, lastEventId: 'evt-1', updatedAt: 1
  })
  let attempts = 0
  const { worker } = await connectedWorker({
    channel, cli,
    overrides: {
      cardActionBudgetMs: 20,
      openItemLink: () => {
        attempts += 1
        if (attempts === 1) return new Promise<void>(() => {})
        return Promise.resolve()
      }
    }
  })
  try {
    await main.pollItemsOnceForTest()
    const sent = channel.sent.find((record) => record.input.card)!
    const initial = openActionValue(sent.input.card)
    const value = { kind: 'orca_item_open', itemNumber: 42, askEventId: 'evt-1', profileId: 'default' }
    const click = (next: Record<string, unknown>) =>
      main.dispatchCardActionForTest('default', {
        messageId: sent.messageId,
        operator: { openId: 'ou_user' },
        action: { value: next }
      }) as Promise<OpenActionResponse | undefined>
    const started = Date.now()
    const first = await settleWithin(click({ ...value, nonce: initial.nonce }), 1000)
    assert.ok(Date.now() - started < 1000)
    assert.equal(first?.toast?.type, 'error')
    const next = openActionValue(rawOpenCard(first))
    assert.notEqual(next.nonce, initial.nonce)
    assert.equal(attempts, 1)
    const second = await settleWithin(click(next), 1000)
    assert.equal(second?.toast?.type, 'success')
    assert.equal(attempts, 2)
    assert.notEqual(openActionValue(rawOpenCard(second)).nonce, next.nonce)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a slow open that finishes after the callback budget is treated as a failure', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli({
    uid: 'u1', number: 42, owner: { name: 'TestBot', botId: 'owner-1' },
    title: 'Question', status: 'needs_you', chat: { id: 'chat-1' },
    question: null, version: 4, lastEventId: 'evt-1', updatedAt: 1
  })
  const { worker } = await connectedWorker({
    channel, cli,
    overrides: {
      cardActionBudgetMs: 20,
      openItemLink: () => new Promise<void>((resolve) => { setTimeout(resolve, 500) })
    }
  })
  try {
    await main.pollItemsOnceForTest()
    const sent = channel.sent.find((record) => record.input.card)!
    const initial = openActionValue(sent.input.card)
    const value = { kind: 'orca_item_open', itemNumber: 42, askEventId: 'evt-1', profileId: 'default' }
    const started = Date.now()
    const response = (await settleWithin(
      main.dispatchCardActionForTest('default', {
        messageId: sent.messageId,
        operator: { openId: 'ou_user' },
        action: { value: { ...value, nonce: initial.nonce } }
      }) as Promise<OpenActionResponse | undefined>,
      1500
    ))
    assert.ok(Date.now() - started < 400)
    assert.equal(response?.toast?.type, 'error')
    const next = openActionValue(rawOpenCard(response))
    assert.notEqual(next.nonce, initial.nonce)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a blue relay receipt keeps a working open button with the same guards', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli({
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot', botId: 'owner-1' },
    title: 'Question',
    status: 'needs_you',
    chat: { id: 'bot-group-member-seat' },
    question: null,
    version: 4,
    lastEventId: 'evt-1',
    updatedAt: 1
  })
  const opened: string[] = []
  const { worker } = await connectedWorker({
    channel,
    cli,
    overrides: { openItemLink: async (url: string) => { opened.push(url) } }
  })
  try {
    await main.pollItemsOnceForTest()
    const sent = channel.sent.find((record) => record.input.card)!
    const answer = (await main.dispatchCardActionForTest('default', {
      messageId: sent.messageId,
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 0,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    })) as OpenActionResponse | undefined
    assert.equal(answer?.toast?.type, 'success')
    const receipt = rawOpenCard(answer)
    assert.equal((receipt as { header: { template: string } }).header.template, 'blue')
    assert.match(JSON.stringify(receipt), /首页会话（Home Chat）/)
    assert.doesNotMatch(JSON.stringify(receipt), /等待群组处理/)
    const firstOpen = openActionValue(receipt)

    const clickOpen = (
      patch: Record<string, unknown> = {},
      openId = 'ou_user',
      messageId = sent.messageId
    ) =>
      main.dispatchCardActionForTest('default', {
        messageId,
        operator: { openId },
        action: { value: { ...firstOpen, ...patch } }
      }) as Promise<OpenActionResponse | undefined>

    const stranger = await clickOpen({}, 'ou_stranger')
    assert.equal(stranger?.toast?.type, 'error')
    assert.equal(stranger?.toast?.content, '无权打开此事项。')
    assert.equal(stranger?.card, undefined)
    assert.equal((await clickOpen({ profileId: 'other' }))?.toast?.content, '卡片已失效或与应用不匹配。')
    assert.equal((await clickOpen({ itemNumber: 43 }))?.toast?.content, '卡片已失效或与应用不匹配。')
    assert.equal((await clickOpen({ askEventId: 'evt-2' }))?.toast?.content, '卡片已失效或与应用不匹配。')
    assert.deepEqual(opened, [])

    const refreshed = await clickOpen()
    assert.equal(refreshed?.toast?.type, 'success')
    assert.deepEqual(opened, ['orca://bot/owner-1?botItem=42'])
    const refreshedCard = rawOpenCard(refreshed)
    assert.equal((refreshedCard as { header: { template: string } }).header.template, 'blue')
    const next = openActionValue(refreshedCard)
    assert.notEqual(next.nonce, firstOpen.nonce)

    // The rotated nonce keeps working on the same receipt.
    const again = await clickOpen(next)
    assert.equal(again?.toast?.type, 'success')
    assert.notEqual(openActionValue(rawOpenCard(again)).nonce, next.nonce)
    assert.equal(opened.length, 2)
    assert.equal(cli.calls.handoffs.length, 1)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a blue relay receipt without a valid botId falls back to the search hint and refreshes', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli({
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot', botId: 'owner-1' },
    title: 'Question',
    status: 'needs_you',
    chat: { id: 'bot-group-member-seat' },
    question: null,
    version: 4,
    lastEventId: 'evt-1',
    updatedAt: 1
  })
  const opened: string[] = []
  const { worker } = await connectedWorker({
    channel,
    cli,
    storage: {
      decisionCards: {
        om_old: {
          itemNumber: 42,
          botName: 'TestBot',
          chatId: 'bot-group-member-seat',
          askEventId: 'evt-1',
          title: 'Old card',
          createdAt: 1
        }
      }
    },
    overrides: { openItemLink: async (url: string) => { opened.push(url) } }
  })
  try {
    // The old persisted card has no botId, but the item still relays with its
    // current owner; the receipt inherits the old card's missing botId.
    const answer = (await main.dispatchCardActionForTest('default', {
      messageId: 'om_old',
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 0,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    })) as OpenActionResponse | undefined
    assert.equal(answer?.toast?.type, 'success')
    const open = openActionValue(rawOpenCard(answer))
    const failed = (await main.dispatchCardActionForTest('default', {
      messageId: 'om_old',
      operator: { openId: 'ou_user' },
      action: { value: open }
    })) as OpenActionResponse | undefined
    assert.equal(failed?.toast?.type, 'error')
    assert.match(failed?.toast?.content ?? '', /搜索 #42/)
    assert.deepEqual(opened, [])
    const refreshed = rawOpenCard(failed)
    assert.equal((refreshed as { header: { template: string } }).header.template, 'blue')
    assert.notEqual(openActionValue(refreshed).nonce, open.nonce)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('an open that finishes after a concurrent answer never overwrites the receipt', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli({
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot', botId: 'owner-1' },
    title: 'Question',
    status: 'needs_you',
    chat: { id: 'bot-group-member-seat' },
    question: null,
    version: 4,
    lastEventId: 'evt-1',
    updatedAt: 1
  })
  let releaseOpen!: () => void
  const openGate = new Promise<void>((resolve) => {
    releaseOpen = resolve
  })
  const opened: string[] = []
  const { worker } = await connectedWorker({
    channel,
    cli,
    overrides: {
      openItemLink: async (url: string) => {
        opened.push(url)
        await openGate
      }
    }
  })
  try {
    await main.pollItemsOnceForTest()
    const sent = channel.sent.find((record) => record.input.card)!
    const pendingOpen = main.dispatchCardActionForTest('default', {
      messageId: sent.messageId,
      operator: { openId: 'ou_user' },
      action: { value: openActionValue(sent.input.card) }
    }) as Promise<OpenActionResponse | undefined>
    const answer = (await main.dispatchCardActionForTest('default', {
      messageId: sent.messageId,
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 0,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    })) as OpenActionResponse | undefined
    assert.equal(answer?.toast?.type, 'success')
    assert.equal((rawOpenCard(answer) as { header: { template: string } }).header.template, 'blue')
    releaseOpen()
    const openResponse = await pendingOpen
    assert.equal(openResponse?.toast?.type, 'success')
    assert.equal(opened.length, 1)
    // No refreshed card in the open response, so the blue receipt stays put.
    assert.equal(openResponse?.card, undefined)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('an open refresh is suppressed while the same round is answering', async () => {
  const channel = fakeChannel([])
  const row = {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot', botId: 'owner-1' },
    title: 'Question',
    status: 'needs_you',
    chat: { id: 'bot-group-member-seat' },
    question: null,
    version: 4,
    lastEventId: 'evt-1',
    updatedAt: 1
  }
  const base = fakeCli(row)
  let releaseHandoff!: () => void
  const handoffGate = new Promise<void>((resolve) => {
    releaseHandoff = resolve
  })
  const handoffEntered = deferred()
  const cli = {
    calls: base.calls,
    cli: {
      ...base.cli,
      async sendHandoff(input: { bot: string; subject: string; body: string }) {
        base.calls.handoffs.push(input)
        handoffEntered.resolve()
        await handoffGate
      }
    }
  }
  const { worker } = await connectedWorker({
    channel,
    cli,
    overrides: { openItemLink: async () => {} }
  })
  try {
    await main.pollItemsOnceForTest()
    const sent = channel.sent.find((record) => record.input.card)!
    const answering = main.dispatchCardActionForTest('default', {
      messageId: sent.messageId,
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 0,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    }) as Promise<OpenActionResponse | undefined>
    await handoffEntered.promise
    const openResponse = (await main.dispatchCardActionForTest('default', {
      messageId: sent.messageId,
      operator: { openId: 'ou_user' },
      action: { value: openActionValue(sent.input.card) }
    })) as OpenActionResponse | undefined
    assert.equal(openResponse?.toast?.type, 'success')
    assert.equal(openResponse?.card, undefined, 'an in-flight answer blocks the refresh')
    releaseHandoff()
    const answered = await answering
    assert.equal(answered?.toast?.type, 'success')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a persisted card without render still opens after a restart', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli(needsYouRow({ owner: { name: 'TestBot', botId: 'owner-1' } }))
  const opened: string[] = []
  const { worker } = await connectedWorker({
    channel,
    cli,
    storage: {
      decisionCards: {
        om_persisted: {
          itemNumber: 42,
          botId: 'owner-1',
          botName: 'TestBot',
          chatId: 'chat-1',
          askEventId: 'evt-1',
          title: 'Persisted',
          createdAt: 1
        }
      }
    },
    overrides: { openItemLink: async (url: string) => { opened.push(url) } }
  })
  try {
    const response = (await main.dispatchCardActionForTest('default', {
      messageId: 'om_persisted',
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_open',
          nonce: 'n1',
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default'
        }
      }
    })) as OpenActionResponse | undefined
    assert.equal(response?.toast?.type, 'success')
    assert.deepEqual(opened, ['orca://bot/owner-1?botItem=42'])
    // The restart dropped `render`, so there is no card to refresh.
    assert.equal(response?.card, undefined)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('opening a multi-select card resets its checkers and fold on every outcome', async () => {
  const longContext = '上下文'.repeat(100)
  const cases: Array<{
    name: string
    botId?: string
    open: () => Promise<void>
    budgetMs?: number
    toast: 'success' | 'error'
  }> = [
    { name: 'success', botId: 'owner-1', open: async () => {}, toast: 'success' },
    {
      name: 'failure',
      botId: 'owner-1',
      open: async () => {
        throw new Error('no launcher')
      },
      toast: 'error'
    },
    {
      name: 'timeout',
      botId: 'owner-1',
      open: () => new Promise<void>(() => {}),
      budgetMs: 20,
      toast: 'error'
    },
    { name: 'invalid botId', open: async () => {}, toast: 'error' }
  ]
  for (const testCase of cases) {
    const channel = fakeChannel([])
    const row = needsYouRow({
      owner: { name: 'TestBot', ...(testCase.botId ? { botId: testCase.botId } : {}) },
      chat: { id: 'chat-1' }
    })
    const base = fakeCli(row, { multiSelect: true })
    const cli = {
      calls: base.calls,
      cli: {
        ...base.cli,
        async showItem() {
          const detail = await base.cli.showItem()
          return detail && detail.ask
            ? { ...detail, ask: { ...detail.ask, context: longContext } }
            : detail
        }
      }
    }
    let openCalls = 0
    const { worker } = await connectedWorker({
      channel,
      cli,
      overrides: {
        ...(testCase.budgetMs ? { cardActionBudgetMs: testCase.budgetMs } : {}),
        openItemLink: async () => {
          openCalls += 1
          await testCase.open()
        }
      }
    })
    try {
      await main.pollItemsOnceForTest()
      const sent = channel.sent.find((record) => record.input.card)!
      const initial = sent.input.card
      assert.equal(cardFormCheckers(initial).every((checker) => checker.checked === false), true)
      assert.equal(cardFoldPanel(initial).expanded, false)
      assert.match(JSON.stringify(initial), /重置未提交的多选勾选与上下文折叠状态/)
      const initialOpen = openActionValue(initial)
      const response = (await main.dispatchCardActionForTest('default', {
        messageId: sent.messageId,
        operator: { openId: 'ou_user' },
        action: { value: initialOpen }
      })) as OpenActionResponse | undefined
      assert.equal(response?.toast?.type, testCase.toast, testCase.name)
      if (testCase.name === 'invalid botId') {
        assert.equal(openCalls, 0, testCase.name)
        assert.match(response?.toast?.content ?? '', /搜索 #42/)
      } else {
        assert.equal(openCalls, 1, testCase.name)
      }
      const refreshed = rawOpenCard(response)
      const nextOpen = openActionValue(refreshed)
      assert.notEqual(nextOpen.nonce, initialOpen.nonce, testCase.name)
      assert.equal(cardFormCheckers(refreshed).every((checker) => checker.checked === false), true)
      assert.equal(cardFoldPanel(refreshed).expanded, false)
      assert.match(JSON.stringify(refreshed), /重置未提交的多选勾选与上下文折叠状态/)
    } finally {
      main.resetRuntimeOverrides()
      await worker.deactivate()
    }
  }
})

test('refreshing the card keeps every answer button callback value identical', async () => {
  const cases: Array<{
    name: string
    open: () => Promise<void>
    budgetMs?: number
    toast: 'success' | 'error'
  }> = [
    { name: 'success', open: async () => {}, toast: 'success' },
    {
      name: 'failure',
      open: async () => {
        throw new Error('no launcher')
      },
      toast: 'error'
    },
    {
      name: 'timeout',
      open: () => new Promise<void>(() => {}),
      budgetMs: 20,
      toast: 'error'
    }
  ]
  for (const testCase of cases) {
    const channel = fakeChannel([])
    const cli = fakeCli(needsYouRow({ owner: { name: 'TestBot', botId: 'owner-1' } }))
    const { worker } = await connectedWorker({
      channel,
      cli,
      overrides: {
        ...(testCase.budgetMs ? { cardActionBudgetMs: testCase.budgetMs } : {}),
        openItemLink: testCase.open
      }
    })
    try {
      await main.pollItemsOnceForTest()
      const sent = channel.sent.find((record) => record.input.card)!
      const before = answerActionValues(sent.input.card)
      assert.equal(before.length, 2, testCase.name)
      const initialOpen = openActionValue(sent.input.card)
      const response = (await main.dispatchCardActionForTest('default', {
        messageId: sent.messageId,
        operator: { openId: 'ou_user' },
        action: { value: initialOpen }
      })) as OpenActionResponse | undefined
      assert.equal(response?.toast?.type, testCase.toast, testCase.name)
      const refreshed = rawOpenCard(response)
      assert.deepEqual(answerActionValues(refreshed), before, testCase.name)
      assert.notEqual(openActionValue(refreshed).nonce, initialOpen.nonce, testCase.name)
    } finally {
      main.resetRuntimeOverrides()
      await worker.deactivate()
    }
  }
})

test('the item scan pre-dedupes, pushes one card, and card actions answer once', async () => {
  const row = {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Ship the release?',
    status: 'needs_you',
    chat: { id: 'chat-1', title: 'Home' },
    question: null,
    version: 4,
    lastEventId: 'evt-1',
    updatedAt: 1
  }
  const channel = fakeChannel([])
  const cli = fakeCli(row, { questionCount: 2, multiSelect: true })
  const { worker } = await connectedWorker({ channel, cli })
  try {
    const beforeScan = (await worker.request('status.get')) as {
      profiles: Array<{ pendingItemsCount?: number }>
    }
    assert.equal(beforeScan.profiles[0]!.pendingItemsCount, undefined)
    await main.pollItemsOnceForTest()
    const afterScan = (await worker.request('status.get')) as {
      profiles: Array<{ pendingItemsCount?: number }>
    }
    assert.equal(afterScan.profiles[0]!.pendingItemsCount, 1)
    const cardSend = channel.sent.find((record) => record.input.card)
    assert.ok(cardSend)
    const cardJson = JSON.stringify(cardSend.input.card)
    assert.match(cardJson, /包含 2 个问题/)
    assert.match(cardJson, /支持多选/)
    assert.equal(cli.calls.showItem, 1)

    // Same version/lastEventId: `showItem` is skipped before the card pipeline.
    await main.pollItemsOnceForTest()
    assert.equal(cli.calls.showItem, 1)
    assert.equal(channel.sent.filter((record) => record.input.card).length, 1)

    const value = {
      kind: 'orca_item_answer',
      optionIndex: 0,
      itemNumber: 42,
      askEventId: 'evt-1',
      profileId: 'default',
      botName: 'TestBot'
    }
    const response = (await main.dispatchCardActionForTest('default', {
      messageId: cardSend.messageId,
      operator: { openId: 'ou_user' },
      action: { value }
    })) as { toast?: { type: string; content: string } } | undefined
    assert.equal(response?.toast?.type, 'success')
    assert.equal(cli.calls.handoffs.length, 1)
    assert.match(cli.calls.handoffs[0].body, /Yes/)

    // A second click is stopped by the idempotence gate, not a thrown error.
    const again = (await main.dispatchCardActionForTest('default', {
      messageId: cardSend.messageId,
      operator: { openId: 'ou_user' },
      action: { value }
    })) as { toast?: { type: string; content: string } } | undefined
    assert.equal(again?.toast?.type, 'error')
    assert.equal(cli.calls.handoffs.length, 1)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('card actions reject strangers, stale cards and malformed payloads without throwing', async () => {
  const row = {
    uid: 'u1',
    number: 7,
    owner: { name: 'TestBot' },
    title: 'Q',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 2,
    lastEventId: 'e7',
    updatedAt: 1
  }
  const channel = fakeChannel([])
  const cli = fakeCli(row)
  const { worker } = await connectedWorker({ channel, cli })
  try {
    const value = {
      kind: 'orca_item_answer',
      optionIndex: 0,
      itemNumber: 7,
      askEventId: 'evt-1',
      profileId: 'default',
      botName: 'TestBot'
    }
    const stranger = (await main.dispatchCardActionForTest('default', {
      messageId: 'unknown-card',
      operator: { openId: 'ou_stranger' },
      action: { value }
    })) as { toast?: { type: string } } | undefined
    assert.ok(stranger?.toast)
    assert.equal(cli.calls.handoffs.length, 0)

    const malformed = (await main.dispatchCardActionForTest('default', {
      messageId: 'unknown-card',
      operator: { openId: 'ou_user' },
      action: { value: { kind: 'something_else' } }
    })) as { toast?: { type: string } } | void
    assert.equal(malformed, undefined)

    // A tracked card whose item/round no longer matches is stale.
    await main.pollItemsOnceForTest()
    const cardSend = channel.sent.find((record) => record.input.card)
    assert.ok(cardSend)
    const stale = (await main.dispatchCardActionForTest('default', {
      messageId: cardSend.messageId,
      operator: { openId: 'ou_user' },
      action: { value: { ...value, askEventId: 'older-event' } }
    })) as { toast?: { type: string; content: string } } | undefined
    assert.equal(stale?.toast?.type, 'info')
    assert.match(stale?.toast?.content ?? '', /已处理/)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('decision-card metadata survives a worker restart for quoted replies and same-round DM cards', async () => {
  const row = {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Ship the release?',
    status: 'needs_you',
    chat: { id: 'chat-1', title: 'Home' },
    question: null,
    version: 4,
    lastEventId: 'evt-1',
    updatedAt: 1
  }
  const channel = fakeChannel([])
  const updates: Array<{ messageId: string; card: Record<string, unknown> }> = []
  channel.channel.updateCard = async (messageId: string, card: Record<string, unknown>) => {
    updates.push({ messageId, card })
  }
  const baseCli = fakeCli(row)
  const cli = {
    ...baseCli.cli,
    async listChats() {
      return [{ id: 'chat-open', title: 'Open chat', lastActivityAt: 1, closed: false }]
    }
  }
  const { worker } = await connectedWorker({
    channel,
    cli: { cli },
    storage: {
      mappings: {
        oc_dm_owner: {
          orcaChatId: 'chat-open',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      },
      decisionCards: {
        om_persisted_a: {
          itemNumber: 42,
          botName: 'TestBot',
          chatId: 'chat-1',
          askEventId: 'evt-1',
          title: 'Persisted A',
          createdAt: 1,
          options: [{ label: 'leaked-option-should-not-matter' }]
        },
        om_persisted_b: {
          itemNumber: 42,
          botName: 'TestBot',
          chatId: 'chat-2',
          askEventId: 'evt-1',
          title: 'Persisted B',
          createdAt: 2
        }
      }
    }
  })
  try {
    channel.emit('message', {
      messageId: 'm_quote_card',
      chatId: 'oc_dm_owner',
      chatType: 'p2p',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'text',
      content: 'Ship it',
      mentionedBot: false,
      replyToMessageId: 'om_persisted_a',
      createTime: Date.now()
    })
    await waitFor(() => baseCli.calls.handoffs.length >= 1)
    await waitFor(() => updates.length >= 2)
    assert.match(baseCli.calls.handoffs[0]!.body, /答复：Ship it/)
    assert.match(baseCli.calls.handoffs[0]!.body, /askEventId：evt-1/)
    assert.deepEqual(
      updates.map((update) => update.messageId).sort(),
      ['om_persisted_a', 'om_persisted_b']
    )
    for (const update of updates) {
      assert.equal(
        (update.card as { header: { template: string } }).header.template,
        'green'
      )
    }
    // The persisted option text was not used or echoed by the restart path.
    assert.equal(JSON.stringify(baseCli.calls.handoffs).includes('leaked-option'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a card action within the immediate budget returns the green raw card for the clicked message', async () => {
  const row = {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Ship the release?',
    status: 'needs_you',
    chat: { id: 'chat-1', title: 'Home' },
    question: null,
    version: 4,
    lastEventId: 'event-1',
    updatedAt: 1
  }
  const channel = fakeChannel([])
  const updates: Array<{ messageId: string; card: Record<string, unknown> }> = []
  channel.channel.updateCard = async (messageId: string, card: Record<string, unknown>) => {
    updates.push({ messageId, card })
  }
  const cli = fakeCli(row)
  const { worker } = await connectedWorker({
    channel,
    cli,
    storage: {
      decisionCards: {
        om_clicked: {
          itemNumber: 42,
          botName: 'TestBot',
          chatId: 'chat-1',
          askEventId: 'evt-1',
          title: 'Ship the release?',
          createdAt: 1
        }
      }
    }
  })
  try {
    const response = (await main.dispatchCardActionForTest('default', {
      messageId: 'om_clicked',
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 0,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    })) as {
      toast?: { type: string; content: string }
      card?: { type: string; data: Record<string, unknown> }
    } | undefined
    assert.equal(response?.toast?.type, 'success')
    assert.ok(response?.card)
    assert.equal(response.card.type, 'raw')
    const raw = response.card.data as {
      header: { template: string }
      body: { elements: unknown[] }
    }
    assert.equal(raw.header.template, 'green')
    assert.match(JSON.stringify(raw), /已回复 · #42/)
    assert.match(JSON.stringify(raw), /答复：Yes/)
    await flushAsyncWork()
    // The clicked card is updated in place by the raw card response, so the
    // immediate path must not also call updateCard for that message id.
    assert.equal(updates.length, 0)
    assert.equal(cli.calls.handoffs.length, 1)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a slow card answer returns a loading toast and finishes the green card in the background', async () => {
  const row = {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Slow?',
    status: 'needs_you',
    chat: { id: 'chat-1', title: 'Home' },
    question: null,
    version: 4,
    lastEventId: 'evt-slow-ok',
    updatedAt: 1
  }
  const channel = fakeChannel([])
  const updates: Array<{ messageId: string; card: Record<string, unknown> }> = []
  channel.channel.updateCard = async (messageId: string, card: Record<string, unknown>) => {
    updates.push({ messageId, card })
  }
  const baseCli = fakeCli(row)
  const entered = deferred()
  const release = deferred()
  const cli = {
    ...baseCli.cli,
    async sendHandoff(input: { bot: string; subject: string; body: string }) {
      baseCli.calls.handoffs.push(input)
      entered.resolve()
      await release.promise
    }
  }
  const { worker } = await connectedWorker({
    channel,
    cli: { cli },
    storage: {
      decisionCards: {
        om_slow_ok: {
          itemNumber: 42,
          botName: 'TestBot',
          chatId: 'chat-1',
          askEventId: 'evt-1',
          title: 'Slow?',
          createdAt: 1
        }
      }
    },
    overrides: { cardActionBudgetMs: 20 }
  })
  try {
    const pending = main.dispatchCardActionForTest('default', {
      messageId: 'om_slow_ok',
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 0,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    }) as Promise<{ toast?: { type: string; content: string } } | undefined>
    await entered.promise
    const response = await pending
    assert.equal(response?.toast?.type, 'loading')
    assert.equal(response?.toast?.content, '正在提交答复…')
    assert.equal(updates.length, 0)
    release.resolve()
    await waitFor(() => updates.length >= 1)
    assert.equal(
      (updates[0]!.card as { header: { template: string } }).header.template,
      'green'
    )
    assert.match(JSON.stringify(updates[0]!.card), /答复：Yes/)
    await flushAsyncWork()
    assert.equal(
      channel.sent.some(
        (record) => record.chatId === 'ou_user' && (record.input.text ?? '').includes('答复失败')
      ),
      false
    )
    assert.equal(baseCli.calls.handoffs.length, 1)
  } finally {
    release.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a slow multi-select form submit returns a loading toast and turns the tracked card green in the background', async () => {
  const row = {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Slow multi?',
    status: 'needs_you',
    chat: { id: 'chat-1', title: 'Home' },
    question: null,
    version: 4,
    lastEventId: 'evt-slow-multi',
    updatedAt: 1
  }
  const channel = fakeChannel([])
  const updates: Array<{ messageId: string; card: Record<string, unknown> }> = []
  channel.channel.updateCard = async (messageId: string, card: Record<string, unknown>) => {
    updates.push({ messageId, card })
  }
  const baseCli = fakeCli(row, { questionCount: 2, multiSelect: true })
  const entered = deferred()
  const release = deferred()
  const cli = {
    ...baseCli.cli,
    async sendHandoff(input: { bot: string; subject: string; body: string }) {
      baseCli.calls.handoffs.push(input)
      entered.resolve()
      await release.promise
    }
  }
  const { worker } = await connectedWorker({
    channel,
    cli: { cli },
    storage: {
      decisionCards: {
        om_slow_multi: {
          itemNumber: 42,
          botName: 'TestBot',
          chatId: 'chat-1',
          askEventId: 'evt-1',
          title: 'Slow multi?',
          createdAt: 1
        }
      }
    },
    overrides: { cardActionBudgetMs: 20 }
  })
  try {
    const pending = main.dispatchCardActionForTest('default', {
      messageId: 'om_slow_multi',
      operator: { openId: 'ou_user' },
      action: { name: 'fb_ask_submit', form_value: { fb_opt_0: true, fb_opt_1: true } }
    }) as Promise<{ toast?: { type: string; content: string } } | undefined>
    await entered.promise
    const response = await pending
    assert.equal(response?.toast?.type, 'loading')
    assert.equal(response?.toast?.content, '正在提交答复…')
    assert.equal(updates.length, 0)
    release.resolve()
    await waitFor(() => updates.length >= 1)
    const updated = updates[0]!
    assert.equal(updated.messageId, 'om_slow_multi')
    assert.equal(
      (updated.card as { header: { template: string } }).header.template,
      'green'
    )
    assert.match(JSON.stringify(updated.card), /答复：Yes、No/)
    await flushAsyncWork()
    assert.equal(baseCli.calls.handoffs.length, 1)
    assert.match(baseCli.calls.handoffs[0]!.body, /答复：Yes、No/)
  } finally {
    release.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a failed slow card answer privately notifies the operator with a brief generic hint', async () => {
  const row = {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Slow fail?',
    status: 'needs_you',
    chat: { id: 'chat-1', title: 'Home' },
    question: null,
    version: 4,
    lastEventId: 'evt-slow-fail',
    updatedAt: 1
  }
  const channel = fakeChannel([])
  const baseCli = fakeCli(row)
  const entered = deferred()
  const release = deferred()
  const cli = {
    ...baseCli.cli,
    async sendHandoff(input: { bot: string; subject: string; body: string }) {
      baseCli.calls.handoffs.push(input)
      entered.resolve()
      await release.promise
      throw new Error('handoff down {{SECRET_slowfail}}')
    }
  }
  const { worker } = await connectedWorker({
    channel,
    cli: { cli },
    overrides: { cardActionBudgetMs: 20 }
  })
  try {
    const pending = main.dispatchCardActionForTest('default', {
      messageId: 'om_slow_fail',
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 1,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    }) as Promise<{ toast?: { type: string; content: string } } | undefined>
    await entered.promise
    const response = await pending
    assert.equal(response?.toast?.type, 'loading')
    release.resolve()
    await waitFor(() =>
      channel.sent.some(
        (record) => record.chatId === 'ou_user' && (record.input.text ?? '').includes('答复失败')
      )
    )
    const notice = channel.sent.find((record) => record.chatId === 'ou_user')!
    assert.ok('text' in notice.input)
    assert.match(notice.input.text ?? '', /答复失败/)
    assert.match(notice.input.text ?? '', /发送答复失败/)
    assert.equal((notice.input.text ?? '').includes('handoff down'), false)
    assert.equal((notice.input.text ?? '').includes('slowfail'), false)
  } finally {
    release.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a late card-answer failure after profile deletion never DMs the operator', async () => {
  const row = {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Deleted?',
    status: 'needs_you',
    chat: { id: 'chat-1', title: 'Home' },
    question: null,
    version: 4,
    lastEventId: 'evt-delete',
    updatedAt: 1
  }
  const channel = fakeChannel([])
  const baseCli = fakeCli(row)
  const entered = deferred()
  const release = deferred()
  const cli = {
    ...baseCli.cli,
    async sendHandoff(input: { bot: string; subject: string; body: string }) {
      baseCli.calls.handoffs.push(input)
      entered.resolve()
      await release.promise
      throw new Error('handoff down')
    }
  }
  const { worker } = await connectedWorker({
    channel,
    cli: { cli },
    overrides: { cardActionBudgetMs: 20 }
  })
  try {
    const pending = main.dispatchCardActionForTest('default', {
      messageId: 'om_deleted',
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 0,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    }) as Promise<{ toast?: { type: string } } | undefined>
    await entered.promise
    const response = await pending
    assert.equal(response?.toast?.type, 'loading')
    const created = (await worker.request('profile.create', { name: 'Second' })) as {
      ok: boolean
      profile?: { id: string }
    }
    assert.equal(created.ok, true)
    const deleted = (await worker.request('profile.delete', { profileId: 'default' })) as {
      ok: boolean
    }
    assert.equal(deleted.ok, true)
    release.resolve()
    await flushAsyncWork()
    await flushAsyncWork()
    assert.equal(
      channel.sent.some(
        (record) => record.chatId === 'ou_user' && (record.input.text ?? '').includes('答复失败')
      ),
      false
    )
    // The deleted instance's late completion must not log either.
    assert.equal(
      worker.logs.some((line) => line.includes('决策卡后台答复')),
      false
    )
  } finally {
    release.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('chats.list sanitizes names and puts unnamed groups last', async () => {
  const channel = fakeChannel([
    { id: 'oc_z', name: '  Beta\u0007  ' },
    { id: 'oc_a', name: 'Alpha\nGroup' },
    { id: 'oc_blank', name: ' \u0000 ' },
    { id: 'oc_z', name: 'duplicate id' },
    { id: 'oc_m', name: 'Alpha Group' }
  ])
  const cli = fakeCli({
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Ship?',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 4,
    lastEventId: 'evt-l',
    updatedAt: 0
  })
  const { worker } = await connectedWorker({ channel, cli, itemCards: false })
  try {
    const result = (await worker.request('chats.list')) as {
      ok: boolean
      chats: Array<{ id: string; name?: string }>
    }
    assert.equal(result.ok, true)
    // Control characters and newlines are collapsed, duplicates are dropped,
    // named groups sort first, and the unnamed group sorts last.
    assert.deepEqual(result.chats, [
      { id: 'oc_a', name: 'Alpha Group' },
      { id: 'oc_m', name: 'Alpha Group' },
      { id: 'oc_z', name: 'Beta' },
      { id: 'oc_blank' }
    ])
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('profile.create reuses an untouched blank profile instead of piling up', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const first = (await worker.request('profile.create', { name: 'Second' })) as {
      ok: boolean
      profile: { id: string }
      config: { apps: Array<{ id: string }> }
    }
    assert.equal(first.ok, true)
    assert.equal(first.profile.id, 'default')
    assert.equal(first.config.apps.length, 1)

    // A double click (or a second panel) must not create another blank app.
    const second = (await worker.request('profile.create', { name: 'Third' })) as {
      ok: boolean
      profile: { id: string }
      config: { apps: Array<{ id: string }> }
    }
    assert.equal(second.profile.id, 'default')
    assert.equal(second.config.apps.length, 1)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('a blank leftover next to a configured app is reused before creating a new one', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: 'cli_real',
      botName: 'Real',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    // No custom name: an edited name alone makes a profile non-blank.
    const leftover = (await worker.request('profile.create', {})) as {
      profile: { id: string }
    }
    const leftoverId = leftover.profile.id
    const reused = (await worker.request('profile.create', {})) as {
      profile: { id: string }
      config: { apps: Array<{ id: string }> }
    }
    assert.equal(reused.profile.id, leftoverId)
    assert.equal(reused.config.apps.length, 2)

    // Once that profile is configured it is no longer blank, so a new app is
    // created instead of reusing it again.
    await worker.request('config.save', {
      profileId: leftoverId,
      appId: 'cli_leftover',
      name: 'Leftover',
      botName: 'LeftoverBot',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    const created = (await worker.request('profile.create', { name: 'Fresh' })) as {
      profile: { id: string }
      config: { apps: Array<{ id: string }> }
    }
    assert.notEqual(created.profile.id, leftoverId)
    assert.notEqual(created.profile.id, 'default')
    assert.equal(created.config.apps.length, 3)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('pairing RPCs generate, read back and revoke an in-memory code', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const before = (await worker.request('pairing.get')) as {
      ok: boolean
      pairing: { active: boolean }
    }
    assert.equal(before.ok, true)
    assert.deepEqual(before.pairing, { active: false })

    const started = (await worker.request('pairing.generate')) as {
      ok: boolean
      pairing: { active: boolean; code?: string; expiresAt?: number; attemptsLeft?: number }
    }
    assert.equal(started.ok, true)
    assert.equal(started.pairing.active, true)
    assert.match(started.pairing.code ?? '', /^\d{6}$/)
    assert.equal(started.pairing.attemptsLeft, 5)
    assert.ok(
      Math.abs((started.pairing.expiresAt ?? 0) - Date.now() - 10 * 60 * 1000) < 60_000
    )

    const read = (await worker.request('pairing.get')) as {
      pairing: { code?: string }
    }
    assert.equal(read.pairing.code, started.pairing.code)

    assert.equal(
      worker.posts.some((post) => post.event === 'pairing.changed'),
      true
    )

    const revoked = (await worker.request('pairing.revoke')) as {
      ok: boolean
      pairing: { active: boolean }
    }
    assert.equal(revoked.ok, true)
    assert.deepEqual(revoked.pairing, { active: false })

    // An unknown profile fails closed without leaking anything.
    const missing = (await worker.request('pairing.generate', { profileId: 'app_nope' })) as {
      ok: boolean
      error?: string
      pairing: { active: boolean }
    }
    assert.equal(missing.ok, false)
    assert.match(missing.error ?? '', /不存在/)
    assert.deepEqual(missing.pairing, { active: false })

    // The code never enters storage.
    assert.equal(JSON.stringify(host.data().storage).includes(started.pairing.code!), false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('profile.delete onlyIfBlank removes a genuinely blank profile', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: 'cli_keep',
      botName: 'Keep',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    const created = (await worker.request('profile.create', {})) as { profile: { id: string } }
    const blankId = created.profile.id
    const deleted = (await worker.request('profile.delete', {
      profileId: blankId,
      onlyIfBlank: true
    })) as { ok: boolean; config?: { apps: unknown[] } }
    assert.equal(deleted.ok, true)
    assert.equal(deleted.config!.apps.length, 1)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('profile.delete onlyIfBlank refuses every non-blank shape and keeps its data', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: 'cli_keep',
      botName: 'Keep',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })

    // appId set
    const withAppId = (await worker.request('profile.create', {})) as { profile: { id: string } }
    const appIdProfile = withAppId.profile.id
    await worker.request('config.save', {
      profileId: appIdProfile,
      appId: 'cli_configured',
      botName: 'Configured',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    // stored secret only (no App ID)
    const withSecret = (await worker.request('profile.create', {})) as { profile: { id: string } }
    const secretProfile = withSecret.profile.id
    await worker.request('secret.set', { profileId: secretProfile, value: 'kept-secret-value' })
    // edited name only
    const renamed = (await worker.request('profile.create', { name: 'Renamed' })) as {
      profile: { id: string }
    }
    const renamedProfile = renamed.profile.id
    // non-empty allowlist only
    const withList = (await worker.request('profile.create', {})) as { profile: { id: string } }
    const listProfile = withList.profile.id
    await worker.request('config.save', {
      profileId: listProfile,
      appId: '',
      botName: '',
      dmAllowlist: ['ou_someone'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })

    for (const profileId of [appIdProfile, secretProfile, renamedProfile, listProfile]) {
      const result = (await worker.request('profile.delete', {
        profileId,
        onlyIfBlank: true
      })) as { ok: boolean; error?: string; config?: unknown }
      assert.equal(result.ok, false, profileId)
      assert.equal(result.error, '该应用已配置，未删除。')
      assert.equal(result.config, undefined)
    }

    const config = (await worker.request('config.get')) as {
      apps: Array<{ id: string; appId: string; name: string; hasSecret: boolean }>
    }
    assert.equal(config.apps.length, 5)
    const secretView = config.apps.find((app) => app.id === secretProfile)!
    assert.equal(secretView.hasSecret, true)
    assert.equal(host.data().secrets[`appSecret.${secretProfile}`], 'kept-secret-value')
    // A refused delete must not reach any storage deletion.
    const deletedKeys = (host.callsOf('storage.delete') as Array<{ key?: string }>).map(
      (call) => call.key
    )
    for (const profileId of [appIdProfile, secretProfile, renamedProfile, listProfile]) {
      assert.equal(deletedKeys.includes(`mappings.${profileId}`), false)
      assert.equal(deletedKeys.includes(`refusedHistory.${profileId}`), false)
      assert.equal(deletedKeys.includes(`pushedItems.${profileId}`), false)
    }
    assert.equal(config.apps.find((app) => app.id === appIdProfile)!.appId, 'cli_configured')
    assert.equal(config.apps.find((app) => app.id === renamedProfile)!.name, 'Renamed')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('a profile configured while the panel looked blank is refused by the server', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('config.save', {
      appId: 'cli_keep',
      botName: 'Keep',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    const created = (await worker.request('profile.create', {})) as { profile: { id: string } }
    const id = created.profile.id
    // Simulate another panel / the QR flow finishing configuration after this
    // panel cached its blank view but before its cleanup delete arrives.
    await worker.request('config.save', {
      profileId: id,
      appId: 'cli_raced',
      botName: 'Raced',
      dmAllowlist: ['ou_raced'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    await worker.request('secret.set', { profileId: id, value: 'raced-secret-value' })
    host.data().storage[`mappings.${id}`] = { chat: { orcaChatId: 'y' } }

    const deleted = (await worker.request('profile.delete', {
      profileId: id,
      onlyIfBlank: true
    })) as { ok: boolean; error?: string }
    assert.equal(deleted.ok, false)
    assert.equal(deleted.error, '该应用已配置，未删除。')

    const config = (await worker.request('config.get')) as {
      apps: Array<{ id: string; appId: string; hasSecret: boolean }>
    }
    const kept = config.apps.find((app) => app.id === id)!
    assert.equal(kept.appId, 'cli_raced')
    assert.equal(kept.hasSecret, true)
    assert.equal(host.data().secrets[`appSecret.${id}`], 'raced-secret-value')
    const deletedKeys = (host.callsOf('storage.delete') as Array<{ key?: string }>).map(
      (call) => call.key
    )
    assert.equal(deletedKeys.includes(`mappings.${id}`), false)
    assert.equal(deletedKeys.includes(`refusedHistory.${id}`), false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

// ---------------------------------------------------------------------------
// Profile-lifecycle linearization
//
// The tests below deliberately overlap two worker handlers. `worker.request`
// ends with `host.idle()`, which waits for *every* in-flight host call, so using
// it for both calls would turn the intended overlap into an accidental wait.
// `mockHost.bridge.call('plugin.request', ...)` goes through the exact same
// handler installed by `mountWorker`'s `routeRequests`, but returns as soon as
// that one handler settles. A deferred `storage.set` pins the first call
// between its guard and its commit while the second call is started; no sleep
// or timing guess is involved.
// ---------------------------------------------------------------------------

type RawMockHost = ReturnType<typeof mockHost> & {
  bridge: { call: (method: string, params: unknown) => Promise<unknown> }
}

/** Invokes one worker panel handler without `worker.request`'s trailing idle. */
async function rawRequest(
  host: ReturnType<typeof mockHost>,
  name: string,
  input: unknown = {}
): Promise<unknown> {
  const bridge = (host as unknown as RawMockHost).bridge
  const envelope = await bridge.call('plugin.request', { name, input })
  return (envelope as { output?: unknown }).output
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/**
 * Lets a test own the storage state instead of only counting calls. The first
 * set for `gateKey` parks after it was handed to storage; a later delete of
 * that key must either wait behind it (fixed) or erase the key and then be
 * overwritten when the set is released (stale). Tests read `store` directly to
 * assert the final key state.
 */
function takeoverStorage(
  host: ReturnType<typeof mockHost>,
  gateKey?: string
): {
  store: Map<string, unknown>
  deletedKeys: string[]
  writeEntered: Promise<void>
  releaseWrite: () => void
} {
  const store = new Map<string, unknown>(Object.entries(host.data().storage))
  const deletedKeys: string[] = []
  const entered = deferred()
  const release = deferred()
  let armed = gateKey !== undefined

  host.respond('storage.get', async (call: { key?: string }) => ({
    value: call.key && store.has(call.key) ? store.get(call.key) : null
  }))
  host.respond('storage.set', async (call: { key?: string; value?: unknown }) => {
    if (armed && call.key === gateKey) {
      armed = false
      entered.resolve()
      await release.promise
    }
    if (call.key) store.set(call.key, call.value)
    return { ok: true }
  })
  host.respond('storage.delete', async (call: { key?: string }) => {
    if (call.key) {
      deletedKeys.push(call.key)
      store.delete(call.key)
    }
    return { ok: true }
  })

  return { store, deletedKeys, writeEntered: entered.promise, releaseWrite: release.resolve }
}

/** Runs immediate turns until `condition`; no timers, so it cannot sleep. */
async function flushUntil(condition: () => boolean, turns = 50): Promise<void> {
  for (let turn = 0; turn < turns && !condition(); turn += 1) {
    await flushAsyncWork()
  }
}

async function saveKeepConfig(worker: ReturnType<typeof mountWorker> extends Promise<infer T> ? T : never, overrides: Record<string, unknown> = {}): Promise<void> {
  const saved = (await worker.request('config.save', {
    appId: 'cli_keep',
    botName: 'Keep',
    dmAllowlist: [],
    groupsEnabled: false,
    groupAllowlist: [],
    groupSenderAllowlist: [],
    showProgress: false,
    replyTimeoutMinutes: 2,
    skipReconnect: true,
    ...overrides
  })) as { ok: boolean; error?: string }
  assert.equal(saved.ok, true, saved.error)
}

async function createBlank(worker: Awaited<ReturnType<typeof mountWorker>>): Promise<string> {
  const created = (await worker.request('profile.create', {})) as { profile: { id: string } }
  return created.profile.id
}

/** The apps recorded in the last committed `storage.set` of the config key. */
function lastConfigWriteApps(host: ReturnType<typeof mockHost>): Array<Record<string, unknown>> {
  const writes = host.callsOf('storage.set') as Array<{
    key?: string
    value?: { apps?: Array<Record<string, unknown>> }
  }>
  const configWrites = writes.filter((write) => write.key === 'config')
  return configWrites.at(-1)?.value?.apps ?? []
}

function assertDiskMatchesMemory(
  host: ReturnType<typeof mockHost>,
  config: { apps: Array<{ id: string }> }
): void {
  // `respond('storage.set', ...)` replaces mockHost's state world, so the
  // snapshot is not the place to look. The call log still records the exact
  // value each write attempted; the last one must agree with live memory.
  assert.deepEqual(lastConfigWriteApps(host).map((app) => app.id), config.apps.map((app) => app.id))
}

test('delete(onlyIfBlank) and a concurrent secret.set never report a write that deletion erases', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const id = await createBlank(worker)

    let writes = 0
    const deleteEntered = deferred()
    const releaseDelete = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        deleteEntered.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })

    const deleting = rawRequest(host, 'profile.delete', { profileId: id, onlyIfBlank: true })
    await deleteEntered.promise
    // Start the competing write only after delete passed its blank guard and
    // is parked in its config write.
    const saving = rawRequest(host, 'secret.set', { profileId: id, value: 'racing-secret' })
    releaseDelete.resolve()
    const [deleted, saved] = (await Promise.all([deleting, saving])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string }
    ]

    assert.equal(deleted.ok, true)
    assert.equal(
      saved.ok,
      false,
      'secret.set must not succeed for the profile that deletion linearized away'
    )
    assert.equal(saved.error, '目标应用不存在。')

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string }>
    }
    assert.equal(config.apps.some((app) => app.id === id), false)
    assert.equal(host.data().secrets[`appSecret.${id}`], undefined)
    assertDiskMatchesMemory(host, config)

    // A late retry after the commit fails visibly too; it cannot revive a key.
    const late = (await rawRequest(host, 'secret.set', {
      profileId: id,
      value: 'late-secret'
    })) as { ok: boolean; error?: string }
    assert.equal(late.ok, false)
    assert.equal(late.error, '目标应用不存在。')
    assert.equal(host.data().secrets[`appSecret.${id}`], undefined)
  } finally {
    await worker.deactivate()
  }
})

test('delete(onlyIfBlank) and a concurrent config.save do not both succeed while losing one', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const id = await createBlank(worker)

    let writes = 0
    const deleteEntered = deferred()
    const releaseDelete = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        deleteEntered.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })

    const deleting = rawRequest(host, 'profile.delete', { profileId: id, onlyIfBlank: true })
    await deleteEntered.promise
    const saving = rawRequest(host, 'config.save', {
      profileId: id,
      appId: 'cli_raced',
      botName: 'Raced',
      dmAllowlist: ['ou_raced'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    releaseDelete.resolve()
    const [deleted, saved] = (await Promise.all([deleting, saving])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string }
    ]

    assert.equal(deleted.ok, true)
    assert.equal(saved.ok, false, 'config.save must not resurrect the deleted profile')
    assert.equal(saved.error, '目标应用不存在。')

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string }>
    }
    assert.equal(config.apps.some((app) => app.id === id), false)
    assert.equal(
      lastConfigWriteApps(host).some((app) => app.id === id),
      false,
      'the committed config write must not still carry the deleted profile'
    )
    assertDiskMatchesMemory(host, config)
  } finally {
    await worker.deactivate()
  }
})

test('QR completion racing a cleanup delete is refused instead of configured then erased', async () => {
  let registerEntered = false
  const registerGate = deferred()
  let connects = 0
  main.setQrRuntimeOverrides({
    renderQr: async () => 'QR',
    register: async (options) => {
      registerEntered = true
      options.onQRCodeReady({ url: 'https://accounts.feishu.cn/qr/race', expireIn: 300 })
      await registerGate.promise
      return {
        client_id: 'cli_qr_race',
        client_secret: 'qr-race-secret',
        user_info: { open_id: 'ou_qr_race', tenant_brand: 'feishu' }
      }
    },
    connect: async () => {
      connects += 1
      return { ok: true }
    }
  })
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const id = await createBlank(worker)

    let writes = 0
    const deleteEntered = deferred()
    const releaseDelete = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        deleteEntered.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })

    const deleting = rawRequest(host, 'profile.delete', { profileId: id, onlyIfBlank: true })
    await deleteEntered.promise

    const protectionCalls = host.callsOf('secrets.protection').length
    const started = (await rawRequest(host, 'qr.start', {
      domain: 'feishu',
      profileId: id
    })) as { ok: boolean; sessionId?: string }
    assert.equal(started.ok, true)
    assert.equal(registerEntered, true)
    // Let the scan resolve; completeQrAuth calls secrets.protection before it
    // takes the queue, which proves the completion path is live while delete
    // is still parked in its config write.
    registerGate.resolve()
    await waitFor(() => host.callsOf('secrets.protection').length > protectionCalls)
    releaseDelete.resolve()

    const deleted = (await deleting) as { ok: boolean; error?: string }
    assert.equal(deleted.ok, true)
    await waitFor(() =>
      worker.posts.some((post) => {
        const payload = post.payload as { sessionId?: string; status?: string }
        return (
          post.event === 'qr.update' &&
          payload.sessionId === started.sessionId &&
          (payload.status === 'success' || payload.status === 'error')
        )
      })
    )
    const terminal = worker.posts.find((post) => {
      const payload = post.payload as { sessionId?: string; status?: string }
      return (
        post.event === 'qr.update' &&
        payload.sessionId === started.sessionId &&
        (payload.status === 'success' || payload.status === 'error')
      )
    })?.payload as { status: string; error?: string }

    assert.equal(terminal.status, 'error', 'QR completion must not claim success for a deleted profile')
    assert.equal(terminal.error, '目标应用不存在。')

    const config = (await rawRequest(host, 'config.get')) as { apps: Array<{ id: string }> }
    assert.equal(config.apps.some((app) => app.id === id), false)
    assert.equal(host.data().secrets[`appSecret.${id}`], undefined)
    assertDiskMatchesMemory(host, config)
    assert.equal(connects, 0)
  } finally {
    main.resetQrRuntimeOverrides()
    await worker.deactivate()
  }
})

test('/pair allowlist write racing a cleanup delete keeps both the pair and the delete', async () => {
  const channel = fakeChannel([{ id: 'oc_group', name: 'Group' }])
  const cli = fakeCli({
    uid: 'u1',
    number: 1,
    owner: { name: 'TestBot' },
    title: 'Race',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt-race',
    updatedAt: 0
  })
  const { worker, host } = await connectedWorker({ channel, cli, itemCards: false })
  try {
    const id = await createBlank(worker)
    const pairing = (await worker.request('pairing.generate')) as {
      pairing: { active: boolean; code?: string }
    }
    assert.equal(pairing.pairing.active, true)
    const code = pairing.pairing.code!

    let writes = 0
    const deleteEntered = deferred()
    const releaseDelete = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        deleteEntered.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })

    const deleting = rawRequest(host, 'profile.delete', { profileId: id, onlyIfBlank: true })
    await deleteEntered.promise

    channel.emit('message', {
      messageId: 'm-pair-race',
      chatId: 'oc_pair_dm',
      chatType: 'p2p',
      senderId: 'ou_stranger',
      senderName: 'Stranger',
      content: `/pair ${code}`,
      rawContentType: 'text',
      senderType: 'user',
      senderIsBot: false,
      mentionedBot: false,
      mentionAll: false,
      createTime: Date.now()
    })
    // Observe the code being consumed; that is the point where the pair path
    // has verified the attempt and will next write the allowlist. The reply
    // itself is only sent after the write, so polling the reply would deadlock
    // against the queue in the fixed version.
    const pairStarted = Date.now()
    while (Date.now() - pairStarted < 2000) {
      const view = (await rawRequest(host, 'pairing.get')) as {
        pairing: { active: boolean }
      }
      if (!view.pairing.active) break
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const view = (await rawRequest(host, 'pairing.get')) as { pairing: { active: boolean } }
    assert.equal(view.pairing.active, false, 'the pairing code was not verified')

    releaseDelete.resolve()
    await waitFor(() =>
      channel.sent.some((record) => JSON.stringify(record.input).includes('配对成功'))
    )
    const deleted = (await deleting) as { ok: boolean }
    assert.equal(deleted.ok, true)

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; dmAllowlist: string[] }>
    }
    assert.equal(config.apps.some((app) => app.id === id), false)
    assert.equal(config.apps[0].dmAllowlist.includes('ou_stranger'), true)
    assert.deepEqual(
      lastConfigWriteApps(host).map((app) => app.id),
      config.apps.map((app) => app.id)
    )
    assert.equal(
      (lastConfigWriteApps(host)[0] as { dmAllowlist: string[] }).dmAllowlist.includes(
        'ou_stranger'
      ),
      true
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('backup.import racing a cleanup delete refuses visibly instead of restoring over it', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const id = await createBlank(worker)

    let writes = 0
    const deleteEntered = deferred()
    const releaseDelete = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        deleteEntered.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })

    const deleting = rawRequest(host, 'profile.delete', { profileId: id, onlyIfBlank: true })
    await deleteEntered.promise
    const backup = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-12-13T00:00:00.000Z',
      apps: [
        {
          id,
          name: 'Imported',
          appId: 'cli_imported',
          dmAllowlist: ['ou_imported']
        }
      ]
    })
    const importing = rawRequest(host, 'backup.import', { json: backup })
    releaseDelete.resolve()
    const [deleted, imported] = (await Promise.all([deleting, importing])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string; preview?: unknown }
    ]

    assert.equal(deleted.ok, true)
    assert.equal(imported.ok, false, 'a queued import must not resurrect the deleted profile')
    assert.equal(imported.error, '配置已被其他操作修改，请重新导入。')

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; appId: string }>
    }
    assert.equal(config.apps.some((app) => app.id === id), false)
    assert.equal(config.apps.some((app) => app.appId === 'cli_imported'), false)
    assert.equal(
      lastConfigWriteApps(host).some((app) => app.id === id),
      false
    )
    assertDiskMatchesMemory(host, config)
  } finally {
    await worker.deactivate()
  }
})

test('a config.save that waited behind a newer save is refused instead of silently overwriting it', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker, { appId: 'cli_base', botName: 'Base' })

    let writes = 0
    const firstEntered = deferred()
    const releaseFirst = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        firstEntered.resolve()
        await releaseFirst.promise
      }
      return { ok: true }
    })

    const first = rawRequest(host, 'config.save', {
      appId: 'cli_a',
      botName: 'A',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    await firstEntered.promise
    const second = rawRequest(host, 'config.save', {
      appId: 'cli_base',
      botName: 'Second',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    releaseFirst.resolve()
    const [a, b] = (await Promise.all([first, second])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string }
    ]

    assert.equal(a.ok, true)
    assert.equal(b.ok, false, 'the late full-form snapshot must not overwrite the newer save')
    assert.equal(b.error, '配置已被其他操作修改，请重新保存。')

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; appId: string; botName: string }>
    }
    assert.equal(config.apps[0].appId, 'cli_a')
    assert.equal(config.apps[0].botName, 'A')
    assert.deepEqual(
      lastConfigWriteApps(host).map((app) => (app as { appId: string }).appId),
      config.apps.map((app) => app.appId)
    )
  } finally {
    await worker.deactivate()
  }
})

test('two concurrent profile.create calls persist one new profile, never two', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const configWritesBefore = host.callsOf('storage.set').filter(
      (call) => (call as { key?: string }).key === 'config'
    ).length

    let writes = 0
    const firstEntered = deferred()
    const releaseFirst = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        firstEntered.resolve()
        await releaseFirst.promise
      }
      return { ok: true }
    })

    // A double click on "add app": neither call supplies a name, so the
    // second must find the first call's still-blank profile and reuse it.
    const first = rawRequest(host, 'profile.create', {})
    await firstEntered.promise
    const second = rawRequest(host, 'profile.create', {})
    releaseFirst.resolve()
    const [a, b] = (await Promise.all([first, second])) as [
      { ok: boolean; profile: { id: string } },
      { ok: boolean; profile: { id: string } }
    ]

    assert.equal(a.ok, true)
    assert.equal(b.ok, true)
    assert.equal(a.profile.id, b.profile.id)

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string }>
    }
    assert.equal(config.apps.length, 2)
    assert.equal(new Set(config.apps.map((app) => app.id)).size, 2)
    const configWrites = host.callsOf('storage.set').filter(
      (call) => (call as { key?: string }).key === 'config'
    ).length
    assert.equal(
      configWrites - configWritesBefore,
      1,
      'a concurrent double-create must reuse the first blank profile, not write twice'
    )
    assertDiskMatchesMemory(host, config)
  } finally {
    await worker.deactivate()
  }
})

test('a named double-create is refused instead of persisting two profiles', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)

    let writes = 0
    const firstEntered = deferred()
    const releaseFirst = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        firstEntered.resolve()
        await releaseFirst.promise
      }
      return { ok: true }
    })

    const first = rawRequest(host, 'profile.create', { name: 'First' })
    await firstEntered.promise
    const second = rawRequest(host, 'profile.create', { name: 'Second' })
    releaseFirst.resolve()
    const [a, b] = (await Promise.all([first, second])) as [
      { ok: boolean; error?: string; profile: { id: string } },
      { ok: boolean; error?: string }
    ]

    assert.equal(a.ok, true)
    assert.equal(b.ok, false, 'the second create must not add a duplicate app')
    assert.equal(b.error, '应用列表已被其他操作修改，请重新创建。')
    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; name: string }>
    }
    assert.equal(config.apps.length, 2)
    assert.equal(config.apps.filter((app) => app.name === 'First').length, 1)
    assert.equal(config.apps.some((app) => app.name === 'Second'), false)
    assertDiskMatchesMemory(host, config)
  } finally {
    await worker.deactivate()
  }
})

test('two deletes of different profiles both land; neither is silently kept', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    // `profile.create` reuses an untouched blank profile, so these two are
    // distinct only when each is given a name (which makes it non-blank). The
    // delete calls below are owner deletes: the blank guard is not the subject
    // here, the list-write ordering is.
    const madeFirst = (await worker.request('profile.create', { name: 'First' })) as {
      profile: { id: string }
    }
    const madeSecond = (await worker.request('profile.create', { name: 'Second' })) as {
      profile: { id: string }
    }
    const firstId = madeFirst.profile.id
    const secondId = madeSecond.profile.id
    assert.notEqual(firstId, secondId)

    let writes = 0
    const firstEntered = deferred()
    const releaseFirst = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        firstEntered.resolve()
        await releaseFirst.promise
      }
      return { ok: true }
    })

    const first = rawRequest(host, 'profile.delete', { profileId: firstId })
    await firstEntered.promise
    const second = rawRequest(host, 'profile.delete', { profileId: secondId })
    releaseFirst.resolve()
    const [a, b] = (await Promise.all([first, second])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string }
    ]

    assert.equal(a.ok, true)
    assert.equal(b.ok, true)
    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string }>
    }
    assert.equal(config.apps.length, 1)
    assert.equal(config.apps[0].id, 'default')
    assertDiskMatchesMemory(host, config)
  } finally {
    await worker.deactivate()
  }
})

test('isBlankAppProfile treats each newly added switch as configured', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const ids: string[] = []
    const switches: Array<Record<string, unknown>> = [
      { fileTransferEnabled: false },
      { asyncPushEnabled: false },
      { itemCardsEnabled: false }
    ]
    for (const flag of switches) {
      const id = await createBlank(worker)
      ids.push(id)
      await saveKeepConfig(worker, {
        profileId: id,
        appId: '',
        botName: '',
        name: '',
        ...flag
      })
    }
    for (const id of ids) {
      const deleted = (await worker.request('profile.delete', {
        profileId: id,
        onlyIfBlank: true
      })) as { ok: boolean; error?: string }
      assert.equal(deleted.ok, false)
      assert.equal(deleted.error, '该应用已配置，未删除。')
    }
    const config = (await worker.request('config.get')) as {
      apps: Array<{ id: string; fileTransferEnabled: boolean; asyncPushEnabled: boolean; itemCardsEnabled: boolean }>
    }
    assert.equal(config.apps.length, 4)
    for (const id of ids) assert.equal(config.apps.some((app) => app.id === id), true)
  } finally {
    await worker.deactivate()
  }
})

test('a failed lifecycle write rejects visibly and leaves the queue usable', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const id = await createBlank(worker)

    let writes = 0
    const deleteEntered = deferred()
    const releaseDelete = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        deleteEntered.resolve()
        await releaseDelete.promise
        throw hostError('action_failed', 'disk is full')
      }
      return { ok: true }
    })

    const deleting = rawRequest(host, 'profile.delete', { profileId: id, onlyIfBlank: true })
    await deleteEntered.promise
    const secretWriting = rawRequest(host, 'secret.set', {
      profileId: 'default',
      value: 'after-failure-secret'
    })
    releaseDelete.resolve()
    const [deleted, secret] = (await Promise.all([deleting, secretWriting])) as [
      { ok: boolean; error?: string },
      { ok: boolean; hasSecret?: boolean }
    ]

    assert.equal(deleted.ok, false)
    assert.equal(deleted.error, '保存配置失败，请查看插件日志。')
    assert.equal(secret.ok, true, 'the failed entry must not poison the queue')
    assert.equal(host.data().secrets.appSecret, 'after-failure-secret')

    // Memory was left untouched by the failed delete; a later attempt works.
    const config = (await rawRequest(host, 'config.get')) as { apps: Array<{ id: string }> }
    assert.equal(config.apps.some((app) => app.id === id), true)
    const retried = (await rawRequest(host, 'profile.delete', {
      profileId: id,
      onlyIfBlank: true
    })) as { ok: boolean; error?: string }
    assert.equal(retried.ok, true)
    const after = (await rawRequest(host, 'config.get')) as { apps: Array<{ id: string }> }
    assert.equal(after.apps.some((app) => app.id === id), false)

    // New configuration still works after the failure and the deletions.
    const created = (await rawRequest(host, 'profile.create', { name: 'Fresh' })) as {
      ok: boolean
      profile: { id: string }
    }
    assert.equal(created.ok, true)
    await saveKeepConfig(worker, {
      profileId: created.profile.id,
      appId: 'cli_fresh',
      name: 'Fresh'
    })
    const fresh = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; appId: string }>
    }
    assert.equal(fresh.apps.some((app) => app.id === created.profile.id && app.appId === 'cli_fresh'), true)
    assert.ok(worker.logs.some((line) => line.includes('保存配置失败')))
  } finally {
    await worker.deactivate()
  }
})

test('a failed post-commit secret cleanup is a visible warning, not a clean success', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const id = await createBlank(worker)
    host.respond('secrets.delete', async () => {
      throw hostError('action_failed', 'keychain is unavailable')
    })

    const deleted = (await worker.request('profile.delete', {
      profileId: id,
      onlyIfBlank: true
    })) as { ok: boolean; warning?: string; config?: { apps: Array<{ id: string }> } }
    assert.equal(deleted.ok, true)
    assert.equal(
      deleted.warning,
      '应用已删除，但部分密钥或映射清理失败；详见插件日志。'
    )
    assert.equal(deleted.config?.apps.some((app) => app.id === id), false)
    assert.ok(worker.logs.some((line) => line.includes('清除应用密钥失败')))
  } finally {
    await worker.deactivate()
  }
})

// ---------------------------------------------------------------------------
// B2: delete retires the live instance before it leaves `instances`
//
// These tests overlap a delete with the connect handler and with handlers that
// the SDK may still call after a delete commits. A deleted instance must never
// install a channel/Bridge, never process a message/card action, and never be
// re-fetched by id from the lock-external teardown. The interleavings use
// deferred host/channel promises; no sleep orders the two operations.
// ---------------------------------------------------------------------------

test('B2 connect waiting on channel.connect is refused after delete commits', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const channel = controlledChannel({ gateConnect: true })
  let factoryCalls = 0
  main.setRuntimeOverrides({
    channelFactory: () => {
      factoryCalls += 1
      return channel.channel
    },
    cli: () =>
      fakeCli({
        uid: 'u1',
        number: 1,
        owner: { name: 'TestBot' },
        title: 'Idle',
        status: 'needs_you',
        chat: null,
        question: null,
        version: 1,
        lastEventId: 'evt-idle',
        updatedAt: 0
      }).cli
  })
  try {
    await saveKeepConfig(worker)
    await worker.request('secret.set', { value: 'pending-connect-secret' })
    await createBlank(worker)

    // The first storage.delete runs after the delete committed: `apps` no
    // longer lists `default`, the instance has been retired, and the map entry
    // is gone. Holding it here pins that exact window while connect is still
    // waiting on `channel.connect`.
    let gateArmed = true
    const deleteCommitted = deferred()
    const releaseDelete = deferred()
    host.respond('storage.delete', async () => {
      if (gateArmed) {
        gateArmed = false
        deleteCommitted.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })

    const connecting = rawRequest(host, 'bridge.connect', { profileId: 'default' })
    await channel.connectEntered
    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' })
    await deleteCommitted.promise

    channel.releaseConnect()
    releaseDelete.resolve()
    const [connected, deleted] = (await Promise.all([connecting, deleting])) as [
      { ok: boolean; error?: string },
      { ok: boolean; warning?: string }
    ]

    assert.equal(connected.ok, false, 'the late connect must not silently succeed')
    assert.match(connected.error ?? '', /应用已删除，连接已取消/)
    assert.equal(deleted.ok, true)
    assert.equal(factoryCalls, 1)
    assert.equal(channel.state.connected, false)
    assert.ok(channel.state.disconnects >= 1, 'the late channel must be closed')
    assert.equal(channel.sent.length, 0)

    // The deleted profile is not revived by the late connection, and a later
    // connect fails at the target lookup without creating another channel.
    const late = (await rawRequest(host, 'bridge.connect', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(late.ok, false)
    assert.equal(late.error, '目标应用不存在。')
    assert.equal(factoryCalls, 1)
    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string }>
    }
    assert.equal(config.apps.some((app) => app.id === 'default'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a connect that arrives after delete completes is refused before a channel exists', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  let factoryCalls = 0
  main.setRuntimeOverrides({
    channelFactory: () => {
      factoryCalls += 1
      return fakeChannel([]).channel
    },
    cli: () => fakeCli({ uid: 'u1', number: 1, owner: { name: 'TestBot' } }).cli
  })
  try {
    await saveKeepConfig(worker)
    const id = await createBlank(worker)
    const deleted = (await worker.request('profile.delete', { profileId: id })) as {
      ok: boolean
      error?: string
    }
    assert.equal(deleted.ok, true)

    const late = (await rawRequest(host, 'bridge.connect', { profileId: id })) as {
      ok: boolean
      error?: string
    }
    assert.equal(late.ok, false)
    assert.equal(late.error, '目标应用不存在。')
    assert.equal(factoryCalls, 0, 'no channel may be created for a deleted profile')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 delete after a completed connect closes the old channel', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const channel = controlledChannel({ gateConnect: false })
  main.setRuntimeOverrides({
    channelFactory: () => channel.channel,
    cli: () =>
      fakeCli({
        uid: 'u1',
        number: 1,
        owner: { name: 'TestBot' },
        title: 'Idle',
        status: 'needs_you',
        chat: null,
        question: null,
        version: 1,
        lastEventId: 'evt-idle',
        updatedAt: 0
      }).cli
  })
  try {
    await saveKeepConfig(worker)
    await worker.request('secret.set', { value: 'connected-secret' })
    await createBlank(worker)
    const connected = (await worker.request('bridge.connect', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(connected.ok, true, connected.error)
    assert.equal(channel.state.connected, true)

    const deleted = (await rawRequest(host, 'profile.delete', { profileId: 'default' })) as {
      ok: boolean
      warning?: string
    }
    assert.equal(deleted.ok, true)
    assert.ok(channel.state.disconnects >= 1)
    assert.equal(channel.state.connected, false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a deleted instance message handler records no refusal', async () => {
  const channel = controlledChannel({ gateConnect: false })
  const cli = fakeCli({
    uid: 'u1',
    number: 1,
    owner: { name: 'TestBot' },
    title: 'Idle',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt-idle',
    updatedAt: 0
  })
  const { worker, host } = await connectedWorker({ channel, cli })
  try {
    await createBlank(worker)
    let gateArmed = true
    const deleteCommitted = deferred()
    const releaseDelete = deferred()
    host.respond('storage.delete', async () => {
      if (gateArmed) {
        gateArmed = false
        deleteCommitted.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })
    const refusedBefore = host.callsOf('storage.set').filter(
      (call) => (call as { key?: string }).key === 'refusedHistory'
    ).length

    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' })
    await deleteCommitted.promise
    // The old instance still has its Bridge object here; only retirement and
    // the map check can stop this handler.
    channel.emit('message', {
      messageId: 'm-b2-deleted',
      chatId: 'oc_b2_dm',
      chatType: 'p2p',
      senderId: 'ou_intruder',
      senderName: 'Intruder',
      content: 'hello after delete',
      rawContentType: 'text',
      senderType: 'user',
      senderIsBot: false,
      mentionedBot: false,
      mentionAll: false,
      createTime: Date.now()
    })
    await flushAsyncWork()
    releaseDelete.resolve()
    const deleted = (await deleting) as { ok: boolean }
    assert.equal(deleted.ok, true)
    await flushAsyncWork()

    const refusedAfter = host.callsOf('storage.set').filter(
      (call) => (call as { key?: string }).key === 'refusedHistory'
    ).length
    assert.equal(
      refusedAfter,
      refusedBefore,
      'a deleted instance must not evaluate policy or record a refusal'
    )
    assert.equal(channel.sent.length, 0, 'a deleted instance must not reply or route')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a deleted instance card action does not answer', async () => {
  const row = {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Ship the release?',
    status: 'needs_you',
    chat: { id: 'chat-1', title: 'Home' },
    question: null,
    version: 4,
    lastEventId: 'evt-1',
    updatedAt: 1
  }
  const channel = controlledChannel({ gateConnect: false })
  const cli = fakeCli(row, { questionCount: 2, multiSelect: true })
  const { worker, host } = await connectedWorker({ channel, cli })
  try {
    await main.pollItemsOnceForTest()
    const cardSend = channel.sent.find((record) => record.input.card)
    assert.ok(cardSend)
    await createBlank(worker)

    let gateArmed = true
    const deleteCommitted = deferred()
    const releaseDelete = deferred()
    host.respond('storage.delete', async () => {
      if (gateArmed) {
        gateArmed = false
        deleteCommitted.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })
    const handoffsBefore = cli.calls.handoffs.length

    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' })
    await deleteCommitted.promise
    channel.emit('cardAction', {
      messageId: cardSend.messageId,
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 0,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    })
    await flushAsyncWork()
    releaseDelete.resolve()
    const deleted = (await deleting) as { ok: boolean }
    assert.equal(deleted.ok, true)
    await flushAsyncWork()

    assert.equal(
      cli.calls.handoffs.length,
      handoffsBefore,
      'a deleted instance must not answer a card action'
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 same-id rebuild: old connect and cleanup never touch the new instance', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const oldChannel = controlledChannel({ gateConnect: true })
  const newChannel = controlledChannel({ gateConnect: false })
  const channels = [oldChannel, newChannel]
  main.setRuntimeOverrides({
    channelFactory: () => {
      const next = channels.shift()
      if (!next) throw new Error('unexpected extra channel')
      return next.channel
    },
    cli: () =>
      fakeCli({
        uid: 'u1',
        number: 1,
        owner: { name: 'TestBot' },
        title: 'Idle',
        status: 'needs_you',
        chat: null,
        question: null,
        version: 1,
        lastEventId: 'evt-idle',
        updatedAt: 0
      }).cli
  })
  try {
    await saveKeepConfig(worker)
    const created = (await worker.request('profile.create', { name: 'Second' })) as {
      profile: { id: string }
    }
    const id = created.profile.id
    const saved = (await worker.request('config.save', {
      profileId: id,
      appId: 'cli_second',
      botName: 'Second',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, true, saved.error)
    await worker.request('secret.set', { value: 'second-secret', profileId: id })

    const backup = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-12-13T00:00:00.000Z',
      apps: [
        {
          id,
          name: 'Second',
          appId: 'cli_second',
          dmAllowlist: ['ou_user']
        }
      ]
    })

    let gateArmed = true
    const deleteCommitted = deferred()
    const releaseDelete = deferred()
    host.respond('storage.delete', async () => {
      if (gateArmed) {
        gateArmed = false
        deleteCommitted.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })

    const oldConnecting = rawRequest(host, 'bridge.connect', { profileId: id })
    await oldChannel.connectEntered
    const deleting = rawRequest(host, 'profile.delete', { profileId: id })
    await deleteCommitted.promise
    releaseDelete.resolve()

    const imported = (await rawRequest(host, 'backup.import', { json: backup })) as {
      ok: boolean
      error?: string
    }
    assert.equal(imported.ok, true, imported.error)
    const secret = (await rawRequest(host, 'secret.set', {
      profileId: id,
      value: 'second-secret-rebuilt'
    })) as { ok: boolean; error?: string }
    assert.equal(secret.ok, true, secret.error)

    const newConnecting = (await rawRequest(host, 'bridge.connect', { profileId: id })) as {
      ok: boolean
      error?: string
    }
    assert.equal(newConnecting.ok, true, newConnecting.error)
    assert.equal(newChannel.state.connected, true)
    assert.equal(newChannel.state.disconnects, 0)

    oldChannel.releaseConnect()
    const [oldConnected, deleted] = (await Promise.all([oldConnecting, deleting])) as [
      { ok: boolean; error?: string },
      { ok: boolean; warning?: string }
    ]
    assert.equal(oldConnected.ok, false, 'the retired instance must not install its late channel')
    assert.match(oldConnected.error ?? '', /应用已删除，连接已取消/)
    assert.equal(oldChannel.state.connected, false)
    assert.ok(oldChannel.state.disconnects >= 1)
    assert.equal(deleted.ok, true)
    // The old cleanup only touched the captured old instance: the rebuilt
    // instance keeps its own connected channel.
    assert.equal(newChannel.state.connected, true)
    assert.equal(newChannel.state.disconnects, 0)

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; appId: string }>
    }
    assert.equal(config.apps.some((app) => app.id === id && app.appId === 'cli_second'), true)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 QR lock-external connect for a profile deleted after commit is refused', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  // QrAuthManager captures register/renderQr when the worker is constructed.
  main.setQrRuntimeOverrides({
    renderQr: async () => 'QR',
    register: async (options) => {
      options.onQRCodeReady({ url: 'https://accounts.feishu.cn/qr/race', expireIn: 300 })
      return {
        client_id: 'cli_qr_race',
        client_secret: 'qr-race-secret',
        user_info: { open_id: 'ou_qr_race', tenant_brand: 'feishu' }
      }
    }
  })
  const worker = await mountWorker(main, { host })
  let factoryCalls = 0
  main.setRuntimeOverrides({
    channelFactory: () => {
      factoryCalls += 1
      return fakeChannel([]).channel
    },
    cli: () =>
      fakeCli({
        uid: 'u1',
        number: 1,
        owner: { name: 'TestBot' },
        title: 'Idle',
        status: 'needs_you',
        chat: null,
        question: null,
        version: 1,
        lastEventId: 'evt-idle',
        updatedAt: 0
      }).cli
  })
  try {
    await saveKeepConfig(worker)
    const created = (await worker.request('profile.create', { name: 'QR Target' })) as {
      profile: { id: string }
    }
    const id = created.profile.id

    let gateStatusBar = false
    const qrCommitted = deferred()
    const releaseStatusBar = deferred()
    host.respond('statusBar.update', async () => {
      if (gateStatusBar) {
        gateStatusBar = false
        qrCommitted.resolve()
        await releaseStatusBar.promise
      }
      return { ok: true }
    })

    // Drain the setup's status-bar posts before arming the QR gate.
    await worker.request('config.get')
    gateStatusBar = true
    // rawRequest avoids worker.request's trailing host.idle(), which would wait
    // on the deliberately gated status-bar update inside completeQrAuth.
    const started = (await rawRequest(host, 'qr.start', {
      domain: 'feishu',
      profileId: id
    })) as {
      ok: boolean
      error?: string
    }
    assert.equal(started.ok, true, started.error)
    await qrCommitted.promise
    // The credential commit already ran; the lock-external connect has not.

    const deleted = (await rawRequest(host, 'profile.delete', { profileId: id })) as {
      ok: boolean
    }
    assert.equal(deleted.ok, true)
    releaseStatusBar.resolve()
    await flushAsyncWork()

    assert.equal(factoryCalls, 0, 'QR must not open a channel for an already deleted profile')
    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string }>
    }
    assert.equal(config.apps.some((app) => app.id === id), false)
    assert.equal(host.data().secrets[`appSecret.${id}`], undefined)
    const late = (await rawRequest(host, 'bridge.connect', { profileId: id })) as {
      ok: boolean
      error?: string
    }
    assert.equal(late.ok, false)
    assert.equal(late.error, '目标应用不存在。')
  } finally {
    main.resetQrRuntimeOverrides()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a failed disconnect in delete teardown is a visible warning', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const channel = controlledChannel({ gateConnect: false, failDisconnect: true })
  main.setRuntimeOverrides({
    channelFactory: () => channel.channel,
    cli: () =>
      fakeCli({
        uid: 'u1',
        number: 1,
        owner: { name: 'TestBot' },
        title: 'Idle',
        status: 'needs_you',
        chat: null,
        question: null,
        version: 1,
        lastEventId: 'evt-idle',
        updatedAt: 0
      }).cli
  })
  try {
    await saveKeepConfig(worker)
    await worker.request('secret.set', { value: 'warning-secret' })
    await createBlank(worker)
    const connected = (await worker.request('bridge.connect', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(connected.ok, true, connected.error)

    const deleted = (await rawRequest(host, 'profile.delete', { profileId: 'default' })) as {
      ok: boolean
      warning?: string
    }
    assert.equal(deleted.ok, true)
    assert.equal(
      deleted.warning,
      '应用已删除，但部分连接或媒体清理失败；详见插件日志。'
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a /pair queued behind a committed default delete sends no receipt', async () => {
  const channel = controlledChannel({ gateConnect: false })
  const cli = fakeCli({
    uid: 'u1',
    number: 1,
    owner: { name: 'TestBot' },
    title: 'Idle',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt-pair-delete',
    updatedAt: 0
  })
  const { worker, host } = await connectedWorker({ channel, cli, itemCards: false })
  try {
    await createBlank(worker)
    const pairing = (await worker.request('pairing.generate')) as {
      pairing: { active: boolean; code?: string }
    }
    assert.equal(pairing.pairing.active, true)
    const code = pairing.pairing.code!

    let gateArmed = true
    const deleteCommitted = deferred()
    const releaseDelete = deferred()
    host.respond('storage.set', async () => {
      if (gateArmed) {
        gateArmed = false
        deleteCommitted.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })

    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' })
    await deleteCommitted.promise
    channel.emit('message', {
      messageId: 'm-pair-delete',
      chatId: 'oc_pair_delete',
      chatType: 'p2p',
      senderId: 'ou_stranger',
      senderName: 'Stranger',
      content: `/pair ${code}`,
      rawContentType: 'text',
      senderType: 'user',
      senderIsBot: false,
      mentionedBot: false,
      mentionAll: false,
      createTime: Date.now()
    })
    // The code is consumed before the lifecycle queue; wait for that exact
    // point, then let the delete commit first.
    let consumed = false
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const view = (await rawRequest(host, 'pairing.get')) as {
        pairing: { active: boolean }
      }
      if (!view.pairing.active) {
        consumed = true
        break
      }
      await flushAsyncWork()
    }
    assert.equal(consumed, true, 'the pair attempt never reached the queue')
    const sentBefore = channel.sent.length
    const pairingPostsBefore = worker.posts.filter((post) => post.event === 'pairing.changed').length

    releaseDelete.resolve()
    const deleted = (await deleting) as { ok: boolean; error?: string }
    assert.equal(deleted.ok, true, deleted.error)
    await flushAsyncWork()
    await flushAsyncWork()

    assert.equal(
      channel.sent.length,
      sentBefore,
      'a pair attempt that finds the deleted profile must not send success or failure'
    )
    assert.equal(
      worker.posts.filter((post) => post.event === 'pairing.changed').length,
      pairingPostsBefore,
      'a deleted instance must not post pairing state after the delete'
    )
    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; dmAllowlist: string[] }>
    }
    assert.equal(config.apps.some((app) => app.id === 'default'), false)
    assert.equal(
      config.apps.some((app) => app.dmAllowlist.includes('ou_stranger')),
      false,
      'the deleted default profile must not be resurrected through pairing'
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a /pair whose refusal dismiss is in flight posts nothing after delete', async () => {
  const channel = controlledChannel({ gateConnect: false })
  const cli = fakeCli({
    uid: 'u1',
    number: 1,
    owner: { name: 'TestBot' },
    title: 'Idle',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt-pair-dismiss-delete',
    updatedAt: 0
  })
  const { worker, host } = await connectedWorker({ channel, cli, itemCards: false })
  let releaseWrite = (): void => {}
  try {
    await createBlank(worker)
    const pairing = (await worker.request('pairing.generate')) as {
      pairing: { active: boolean; code?: string }
    }
    assert.equal(pairing.pairing.active, true)
    const code = pairing.pairing.code!

    const storage = takeoverStorage(host, 'refusedHistory')
    releaseWrite = storage.releaseWrite

    channel.emit('message', {
      messageId: 'm-pair-dismiss-delete',
      chatId: 'oc_pair_dismiss_delete',
      chatType: 'p2p',
      senderId: 'ou_stranger',
      senderName: 'Stranger',
      content: `/pair ${code}`,
      rawContentType: 'text',
      senderType: 'user',
      senderIsBot: false,
      mentionedBot: false,
      mentionAll: false,
      createTime: Date.now()
    })
    // The allowlist write has committed and attemptPair is now parked in the
    // best-effort refusal dismiss, outside the lifecycle queue.
    await storage.writeEntered

    const sentBefore = channel.sent.length
    const configPostsBefore = worker.posts.filter((post) => post.event === 'config.changed').length
    const pairingPostsBefore = worker.posts.filter((post) => post.event === 'pairing.changed').length
    const statusBefore = host.callsOf('statusBar.update').length

    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' })
    // The mapping delete is the first cleanup step after the delete commit.
    // On the fixed code the history delete is still queued behind the parked
    // dismiss write; release only once the commit is known.
    await flushUntil(() => storage.deletedKeys.includes('mappings'))
    storage.releaseWrite()
    const deleted = (await deleting) as { ok: boolean; error?: string }
    assert.equal(deleted.ok, true, deleted.error)
    await flushAsyncWork()
    await flushAsyncWork()

    assert.equal(
      channel.sent.length,
      sentBefore,
      'a pair attempt that lost its instance during dismiss must not send a receipt'
    )
    assert.equal(
      worker.posts.filter((post) => post.event === 'config.changed').length,
      configPostsBefore + 1,
      'only the delete itself may post config after the pair attempt loses its instance'
    )
    assert.equal(
      worker.posts.filter((post) => post.event === 'pairing.changed').length,
      pairingPostsBefore,
      'a deleted instance must not post pairing state after its dismiss finishes'
    )
    assert.equal(
      host.callsOf('statusBar.update').length,
      statusBefore + 1,
      'only the delete itself may refresh the status bar after the pair attempt'
    )
  } finally {
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 showItem resolving after a committed delete sends no card or pushed history', async () => {
  const row = {
    uid: 'u1',
    number: 77,
    owner: { name: 'TestBot' },
    title: 'Late item',
    status: 'needs_you',
    chat: { id: 'chat-77', title: 'Home' },
    question: null,
    version: 1,
    lastEventId: 'evt-late-item',
    updatedAt: 1
  }
  const channel = controlledChannel({ gateConnect: false })
  const cli = fakeCli(row)
  const { worker, host } = await connectedWorker({ channel, cli })
  try {
    await createBlank(worker)
    const originalShowItem = cli.cli.showItem
    const showEntered = deferred()
    const releaseShow = deferred()
    cli.cli.showItem = async (...args: Parameters<typeof originalShowItem>) => {
      showEntered.resolve()
      await releaseShow.promise
      return originalShowItem(...args)
    }

    const polling = main.pollItemsOnceForTest()
    await showEntered.promise
    const deleted = (await rawRequest(host, 'profile.delete', {
      profileId: 'default'
    })) as { ok: boolean; error?: string }
    assert.equal(deleted.ok, true, deleted.error)

    const sentBefore = channel.sent.length
    const pushedWritesBefore = host.callsOf('storage.set').filter(
      (call) => (call as { key?: string }).key === 'pushedItems'
    ).length
    releaseShow.resolve()
    await polling
    await flushAsyncWork()

    assert.equal(channel.sent.length, sentBefore, 'the deleted instance sent a late card')
    const pushedWritesAfter = host.callsOf('storage.set').filter(
      (call) => (call as { key?: string }).key === 'pushedItems'
    ).length
    assert.equal(
      pushedWritesAfter,
      pushedWritesBefore,
      'the deleted instance must not write pushed history'
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a group-name lookup finishing after delete records no refusal or notification', async () => {
  const channel = controlledChannel({ gateConnect: false })
  const cli = fakeCli({
    uid: 'u1',
    number: 1,
    owner: { name: 'TestBot' },
    title: 'Idle',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt-refused-delete',
    updatedAt: 0
  })
  const { worker, host } = await connectedWorker({ channel, cli, itemCards: false })
  try {
    await createBlank(worker)
    const originalGetChatInfo = channel.channel.getChatInfo as (
      chatId: string
    ) => Promise<unknown>
    const nameEntered = deferred()
    const releaseName = deferred()
    channel.channel.getChatInfo = async (chatId: string) => {
      nameEntered.resolve()
      await releaseName.promise
      return originalGetChatInfo(chatId)
    }

    channel.emit('message', {
      messageId: 'm-refused-delete',
      chatId: 'oc_not_allowed',
      chatType: 'group',
      senderId: 'ou_group_sender',
      senderName: 'Group Sender',
      content: 'hello group',
      rawContentType: 'text',
      senderType: 'user',
      senderIsBot: false,
      mentionedBot: true,
      mentionAll: false,
      createTime: Date.now()
    })
    await nameEntered.promise
    const deleted = (await rawRequest(host, 'profile.delete', {
      profileId: 'default'
    })) as { ok: boolean; error?: string }
    assert.equal(deleted.ok, true, deleted.error)

    const refusedBefore = host.callsOf('storage.set').filter(
      (call) => (call as { key?: string }).key === 'refusedHistory'
    ).length
    const statusBefore = host.callsOf('statusBar.update').length
    releaseName.resolve()
    await flushAsyncWork()
    await flushAsyncWork()

    const refusedAfter = host.callsOf('storage.set').filter(
      (call) => (call as { key?: string }).key === 'refusedHistory'
    ).length
    assert.equal(refusedAfter, refusedBefore, 'a deleted instance wrote refused history')
    assert.equal(
      host.callsOf('statusBar.update').length,
      statusBefore,
      'a deleted instance notified the panel/status bar after its group lookup'
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a refused.dismiss waiting on storage is removed by the queued delete', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  let releaseWrite = (): void => {}
  try {
    await saveKeepConfig(worker)
    await createBlank(worker)
    const storage = takeoverStorage(host, 'refusedHistory')
    releaseWrite = storage.releaseWrite

    const configBefore = worker.posts.filter((post) => post.event === 'config.changed').length
    const statusBefore = host.callsOf('statusBar.update').length
    const dismissing = rawRequest(host, 'refused.dismiss', { kind: 'dm', id: 'ou_1' })
    await storage.writeEntered
    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' })
    await flushUntil(() => storage.deletedKeys.includes('mappings'))
    storage.releaseWrite()
    const [deleted, dismissed] = (await Promise.all([deleting, dismissing])) as [
      { ok: boolean; error?: string },
      { ok: boolean; entries: unknown[] }
    ]
    await flushAsyncWork()

    assert.equal(deleted.ok, true, deleted.error)
    assert.equal(dismissed.ok, false, 'a deleted instance answered a dismiss request')
    assert.equal(storage.store.has('refusedHistory'), false, 'the delete must be the final write')
    assert.equal(
      worker.posts.filter((post) => post.event === 'config.changed').length,
      configBefore + 1,
      'only the delete itself may post config'
    )
    assert.equal(
      host.callsOf('statusBar.update').length,
      statusBefore + 1,
      'only the delete itself may refresh the status bar'
    )
  } finally {
    releaseWrite()
    await worker.deactivate()
  }
})

test('B2 a refusal record waiting on storage writes nothing after delete', async () => {
  const channel = controlledChannel({ gateConnect: false })
  const cli = fakeCli({
    uid: 'u1',
    number: 1,
    owner: { name: 'TestBot' },
    title: 'Idle',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt-record-delete',
    updatedAt: 0
  })
  const { worker, host } = await connectedWorker({ channel, cli, itemCards: false })
  let releaseWrite = (): void => {}
  try {
    await createBlank(worker)
    const storage = takeoverStorage(host, 'refusedHistory')
    releaseWrite = storage.releaseWrite
    const statusBefore = host.callsOf('statusBar.update').length

    channel.emit('message', {
      messageId: 'm-record-delete',
      chatId: 'oc_record_delete',
      chatType: 'p2p',
      senderId: 'ou_intruder',
      senderName: 'Intruder',
      content: 'hello',
      rawContentType: 'text',
      senderType: 'user',
      senderIsBot: false,
      mentionedBot: false,
      mentionAll: false,
      createTime: Date.now()
    })
    await storage.writeEntered
    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' })
    await flushUntil(() => storage.deletedKeys.includes('mappings'))
    storage.releaseWrite()
    const deleted = (await deleting) as { ok: boolean; error?: string }
    assert.equal(deleted.ok, true, deleted.error)
    await flushAsyncWork()

    assert.equal(storage.store.has('refusedHistory'), false, 'the delete must be the final write')
    assert.equal(
      host.callsOf('statusBar.update').length,
      statusBefore + 1,
      'only the delete itself may refresh the status bar'
    )
  } finally {
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a delete queued behind a dismiss write leaves no refused history for a same-id rebuild', async () => {
  const historyKey = 'refusedHistory'
  const host = mockHost({
    results: { 'secrets.protection': { status: 'os-keyring' } },
    storage: {
      refusedHistory: [{ kind: 'dm', id: 'ou_old', count: 1, firstAt: 1, lastAt: 1 }]
    }
  })
  const worker = await mountWorker(main, { host })
  let releaseWrite = (): void => {}
  try {
    await saveKeepConfig(worker, { appId: 'cli_default', botName: 'Old Default' })
    await createBlank(worker)
    const storage = takeoverStorage(host, historyKey)
    releaseWrite = storage.releaseWrite

    const dismissing = rawRequest(host, 'refused.dismiss', { kind: 'dm', id: 'ou_old' })
    await storage.writeEntered
    let deleteSettled = false
    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' }).then(
      (result) => {
        deleteSettled = true
        return result
      }
    )
    // On the old code the delete finishes while the write is parked and is
    // then overwritten by the released set. With the key queue it stays
    // pending until the write lands, then removes the key.
    await flushUntil(() => deleteSettled)
    storage.releaseWrite()
    const [deleted, dismissed] = (await Promise.all([deleting, dismissing])) as [
      { ok: boolean; error?: string },
      { ok: boolean; entries: unknown[] }
    ]
    assert.equal(deleted.ok, true, deleted.error)
    assert.equal(storage.store.has(historyKey), false, 'the final storage must not hold stale history')
    assert.equal(dismissed.ok, false, 'a deleted instance answered a dismiss request')

    // Same id, fresh instance: its first read joins the same key chain after
    // the delete and must start empty.
    const imported = (await rawRequest(host, 'backup.import', {
      json: JSON.stringify({
        schemaVersion: 1,
        exportedAt: '2026-12-14T00:00:00.000Z',
        apps: [
          {
            id: 'default',
            name: 'Rebuilt',
            appId: 'cli_rebuilt',
            botName: 'Rebuilt',
            dmAllowlist: [],
            groupsEnabled: false,
            showProgress: false,
            replyTimeoutMinutes: 2
          }
        ]
      })
    })) as { ok: boolean; error?: string }
    assert.equal(imported.ok, true, imported.error)
    const list = (await rawRequest(host, 'refused.list', {
      profileId: 'default'
    })) as { ok: boolean; entries: unknown[] }
    assert.deepEqual(list.entries, [], 'a same-id rebuild loaded deleted refused history')
  } finally {
    releaseWrite()
    await worker.deactivate()
  }
})

test('B2 a delete queued behind a record write leaves no refused history', async () => {
  const historyKey = 'refusedHistory'
  const channel = controlledChannel({ gateConnect: false })
  const cli = fakeCli({
    uid: 'u1',
    number: 1,
    owner: { name: 'TestBot' },
    title: 'Idle',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt-record-final',
    updatedAt: 0
  })
  const { worker, host } = await connectedWorker({ channel, cli, itemCards: false })
  let releaseWrite = (): void => {}
  try {
    await createBlank(worker)
    const storage = takeoverStorage(host, historyKey)
    releaseWrite = storage.releaseWrite

    channel.emit('message', {
      messageId: 'm-record-final',
      chatId: 'oc_record_final',
      chatType: 'p2p',
      senderId: 'ou_intruder',
      senderName: 'Intruder',
      content: 'hello',
      rawContentType: 'text',
      senderType: 'user',
      senderIsBot: false,
      mentionedBot: false,
      mentionAll: false,
      createTime: Date.now()
    })
    await storage.writeEntered
    let deleteSettled = false
    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' }).then(
      (result) => {
        deleteSettled = true
        return result
      }
    )
    await flushUntil(() => deleteSettled)
    storage.releaseWrite()
    const deleted = (await deleting) as { ok: boolean; error?: string }
    assert.equal(deleted.ok, true, deleted.error)
    await flushAsyncWork()

    assert.equal(storage.store.has(historyKey), false, 'the final storage must not hold stale history')
  } finally {
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a delete queued behind a remember write leaves no pushed history', async () => {
  const pushedKey = 'pushedItems'
  const row = {
    uid: 'u1',
    number: 9,
    owner: { name: 'TestBot' },
    title: 'Final item',
    status: 'needs_you',
    chat: { id: 'chat-9', title: 'Home' },
    question: null,
    version: 1,
    lastEventId: 'evt-final-item',
    updatedAt: 1
  }
  const channel = controlledChannel({ gateConnect: false })
  const cli = fakeCli(row)
  const { worker, host } = await connectedWorker({ channel, cli, itemCards: true })
  let releaseWrite = (): void => {}
  try {
    await createBlank(worker)
    const storage = takeoverStorage(host, pushedKey)
    releaseWrite = storage.releaseWrite

    const polling = main.pollItemsOnceForTest()
    await storage.writeEntered
    let deleteSettled = false
    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' }).then(
      (result) => {
        deleteSettled = true
        return result
      }
    )
    await flushUntil(() => deleteSettled)
    storage.releaseWrite()
    const deleted = (await deleting) as { ok: boolean; error?: string }
    assert.equal(deleted.ok, true, deleted.error)
    await polling
    await flushAsyncWork()

    assert.equal(storage.store.has(pushedKey), false, 'the final storage must not hold stale pushed history')
  } finally {
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B2 a delete queued behind a mapping write leaves no conversation mapping', async () => {
  const mappingKey = 'mappings'
  const channel = controlledChannel({ gateConnect: false })
  const cli = fakeCli({
    uid: 'u1',
    number: 1,
    owner: { name: 'TestBot' },
    title: 'Idle',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt-mapping-final',
    updatedAt: 0
  })
  // The handoff creates a fresh chat; discovery then records its mapping.
  const chats: Array<{ id: string; title: string; closed: boolean }> = []
  const gateway = cli.cli as unknown as Record<string, unknown>
  gateway.listChats = async () => chats
  gateway.sendHandoff = async (input: { subject: string }) => {
    chats.push({ id: 'oc_handoff', title: input.subject, closed: false })
  }
  const { worker, host } = await connectedWorker({ channel, cli, itemCards: false })
  let releaseWrite = (): void => {}
  try {
    await createBlank(worker)
    const storage = takeoverStorage(host, mappingKey)
    releaseWrite = storage.releaseWrite

    channel.emit('message', {
      messageId: 'm-mapping-final',
      chatId: 'oc_mapping_final',
      chatType: 'p2p',
      senderId: 'ou_user',
      senderName: 'Owner',
      content: 'hello',
      rawContentType: 'text',
      senderType: 'user',
      senderIsBot: false,
      mentionedBot: false,
      mentionAll: false,
      createTime: Date.now()
    })
    await storage.writeEntered
    let deleteSettled = false
    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' }).then(
      (result) => {
        deleteSettled = true
        return result
      }
    )
    await flushUntil(() => deleteSettled)
    storage.releaseWrite()
    const deleted = (await deleting) as { ok: boolean; error?: string }
    assert.equal(deleted.ok, true, deleted.error)
    await flushAsyncWork()

    assert.equal(storage.store.has(mappingKey), false, 'the final storage must not hold a stale mapping')
  } finally {
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('H1 connect disables the SDK text/media batch debounce', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const channel = controlledChannel({ gateConnect: false })
  let captured: unknown
  main.setRuntimeOverrides({
    channelFactory: (options) => {
      captured = options
      return channel.channel
    },
    cli: () =>
      fakeCli({
        uid: 'u1',
        number: 1,
        owner: { name: 'TestBot' },
        title: 'Idle',
        status: 'needs_you',
        chat: null,
        question: null,
        version: 1,
        lastEventId: 'evt-idle',
        updatedAt: 0
      }).cli
  })
  try {
    await saveKeepConfig(worker)
    await worker.request('secret.set', { value: 'batch-secret' })
    const connected = (await worker.request('bridge.connect', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(connected.ok, true, connected.error)
    const safety = (
      captured as {
        safety?: {
          batch?: { text?: { delayMs?: number }; media?: { delayMs?: number } }
        }
      }
    ).safety
    assert.equal(safety?.batch?.text?.delayMs, 0)
    assert.equal(safety?.batch?.media?.delayMs, 0)
    assert.deepEqual(
      (captured as { outbound?: { retry?: unknown } }).outbound?.retry,
      { maxAttempts: 1 }
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('M3 delete A does not reject a queued save of unrelated profile B', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker, { appId: 'cli_a', botName: 'A' })
    const created = (await worker.request('profile.create', { name: 'B' })) as {
      profile: { id: string }
    }
    const bId = created.profile.id
    const firstSave = (await worker.request('config.save', {
      profileId: bId,
      appId: 'cli_b',
      botName: 'B',
      dmAllowlist: ['ou_b'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(firstSave.ok, true, firstSave.error)

    let gateArmed = true
    const deleteEntered = deferred()
    const releaseDelete = deferred()
    host.respond('storage.set', async () => {
      if (gateArmed) {
        gateArmed = false
        deleteEntered.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })

    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' })
    await deleteEntered.promise
    const saving = rawRequest(host, 'config.save', {
      profileId: bId,
      appId: 'cli_b2',
      botName: 'B2',
      dmAllowlist: ['ou_b2'],
      groupsEnabled: true,
      groupAllowlist: ['oc_b'],
      groupSenderAllowlist: [],
      showProgress: true,
      replyTimeoutMinutes: 3,
      skipReconnect: true
    })
    releaseDelete.resolve()
    const [deleted, saved] = (await Promise.all([deleting, saving])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string }
    ]
    assert.equal(deleted.ok, true, deleted.error)
    assert.equal(saved.ok, true, saved.error)

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{
        id: string
        appId: string
        botName: string
        dmAllowlist: string[]
        groupsEnabled: boolean
        showProgress: boolean
      }>
    }
    assert.equal(config.apps.some((app) => app.id === 'default'), false)
    const b = config.apps.find((app) => app.id === bId)!
    assert.equal(b.appId, 'cli_b2')
    assert.equal(b.botName, 'B2')
    assert.deepEqual(b.dmAllowlist, ['ou_b2'])
    assert.equal(b.groupsEnabled, true)
    assert.equal(b.showProgress, true)
  } finally {
    await worker.deactivate()
  }
})

test('M3 a secret.set that queues first makes a later blank-only delete refuse', async () => {
  const host = mockHost()
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const id = await createBlank(worker)

    let gateArmed = true
    const secretEntered = deferred()
    const releaseSecret = deferred()
    host.respond('secrets.protection', async () => {
      if (gateArmed) {
        gateArmed = false
        secretEntered.resolve()
        await releaseSecret.promise
      }
      return { status: 'os-keyring' }
    })

    const setting = rawRequest(host, 'secret.set', {
      profileId: id,
      value: 'first-secret-value'
    })
    await secretEntered.promise
    const deleting = rawRequest(host, 'profile.delete', { profileId: id, onlyIfBlank: true })
    releaseSecret.resolve()
    const [saved, deleted] = (await Promise.all([setting, deleting])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string }
    ]
    assert.equal(saved.ok, true, saved.error)
    assert.equal(deleted.ok, false)
    assert.equal(deleted.error, '该应用已配置，未删除。')

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string }>
    }
    assert.equal(config.apps.some((app) => app.id === id), true)
    assert.equal(host.data().secrets[`appSecret.${id}`], 'first-secret-value')
  } finally {
    await worker.deactivate()
  }
})

test('M3 two queued saves of one profile both land and keep each other\'s fields', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker, {
      appId: 'cli_base',
      botName: 'Base',
      itemCardsEnabled: false
    })
    const before = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; revision: number }>
    }
    const revision = before.apps.find((app) => app.id === 'default')!.revision
    assert.ok(revision > 0, 'the config view must expose a real revision')

    let writes = 0
    const firstEntered = deferred()
    const releaseFirst = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        firstEntered.resolve()
        await releaseFirst.promise
      }
      return { ok: true }
    })

    const first = rawRequest(host, 'config.save', {
      profileId: 'default',
      appId: 'cli_base',
      botName: 'Base',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: true,
      itemCardsEnabled: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true,
      baseRevision: revision,
      clientId: 'panel-one',
      clientSeq: 1,
      changedFields: ['showProgress']
    })
    await firstEntered.promise
    const second = rawRequest(host, 'config.save', {
      profileId: 'default',
      appId: 'cli_base',
      botName: 'Base',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: true,
      replyTimeoutMinutes: 2,
      skipReconnect: true,
      baseRevision: revision,
      clientId: 'panel-one',
      clientSeq: 2,
      changedFields: ['itemCardsEnabled']
    })
    releaseFirst.resolve()
    const [a, b] = (await Promise.all([first, second])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string }
    ]
    assert.equal(a.ok, true, a.error)
    assert.equal(b.ok, true, b.error)

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; showProgress: boolean; itemCardsEnabled: boolean }>
    }
    const app = config.apps.find((candidate) => candidate.id === 'default')!
    assert.equal(app.showProgress, true, 'the first queued field was reverted')
    assert.equal(app.itemCardsEnabled, true, 'the second queued field was lost')
  } finally {
    await worker.deactivate()
  }
})

test('M3 a stale second-panel snapshot is still refused after a same-profile save', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker, {
      appId: 'cli_base',
      botName: 'Base',
      itemCardsEnabled: false
    })
    const before = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; revision: number }>
    }
    const revision = before.apps.find((app) => app.id === 'default')!.revision

    let writes = 0
    const firstEntered = deferred()
    const releaseFirst = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        firstEntered.resolve()
        await releaseFirst.promise
      }
      return { ok: true }
    })

    const first = rawRequest(host, 'config.save', {
      profileId: 'default',
      appId: 'cli_base',
      botName: 'Base',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: true,
      itemCardsEnabled: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true,
      baseRevision: revision,
      clientId: 'panel-one',
      clientSeq: 1,
      changedFields: ['showProgress']
    })
    await firstEntered.promise
    const second = rawRequest(host, 'config.save', {
      profileId: 'default',
      appId: 'cli_base',
      botName: 'Base',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: true,
      replyTimeoutMinutes: 2,
      skipReconnect: true,
      baseRevision: revision,
      clientId: 'panel-two',
      clientSeq: 1,
      changedFields: ['itemCardsEnabled']
    })
    releaseFirst.resolve()
    const [a, b] = (await Promise.all([first, second])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string }
    ]
    assert.equal(a.ok, true, a.error)
    assert.equal(b.ok, false)
    assert.equal(b.error, '配置已被其他操作修改，请重新保存。')

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; showProgress: boolean; itemCardsEnabled: boolean }>
    }
    const app = config.apps.find((candidate) => candidate.id === 'default')!
    assert.equal(app.showProgress, true)
    assert.equal(app.itemCardsEnabled, false, 'the stale panel wrote its field')
  } finally {
    await worker.deactivate()
  }
})

test('M3 a stale save cannot pass after default is deleted and rebuilt by backup import', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker, { appId: 'cli_default', botName: 'Old Default' })
    await createBlank(worker)
    const before = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; revision: number }>
    }
    const oldRevision = before.apps.find((app) => app.id === 'default')!.revision

    const deleted = (await worker.request('profile.delete', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(deleted.ok, true, deleted.error)

    const restored = (await worker.request('backup.import', {
      json: JSON.stringify({
        schemaVersion: 1,
        exportedAt: '2026-12-14T00:00:00.000Z',
        apps: [
          {
            id: 'default',
            name: 'Old Default',
            appId: 'cli_default',
            dmAllowlist: [],
            groupsEnabled: false,
            showProgress: false,
            replyTimeoutMinutes: 2
          }
        ]
      })
    })) as { ok: boolean; error?: string }
    assert.equal(restored.ok, true, restored.error)
    const after = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; appId: string; revision: number }>
    }
    const rebuilt = after.apps.find((app) => app.id === 'default')!
    assert.equal(rebuilt.appId, 'cli_default')
    assert.notEqual(rebuilt.revision, oldRevision, 'same-id rebuild reused the old revision')

    const stale = (await rawRequest(host, 'config.save', {
      profileId: 'default',
      appId: 'cli_stale',
      botName: 'Stale',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true,
      baseRevision: oldRevision,
      clientId: 'panel-one',
      clientSeq: 2,
      changedFields: ['appId', 'botName']
    })) as { ok: boolean; error?: string }
    assert.equal(stale.ok, false)
    assert.equal(stale.error, '配置已被其他操作修改，请重新保存。')
    const final = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; appId: string }>
    }
    assert.equal(final.apps.find((app) => app.id === 'default')!.appId, 'cli_default')
  } finally {
    await worker.deactivate()
  }
})

test('M3 a stale save cannot pass after an app_ profile is deleted and restored', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const id = await createBlank(worker)
    const configured = (await worker.request('config.save', {
      profileId: id,
      appId: 'cli_app_one',
      botName: 'App One',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(configured.ok, true, configured.error)
    const before = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; revision: number }>
    }
    const oldRevision = before.apps.find((app) => app.id === id)!.revision

    const deleted = (await worker.request('profile.delete', { profileId: id })) as {
      ok: boolean
      error?: string
    }
    assert.equal(deleted.ok, true, deleted.error)
    const restored = (await worker.request('backup.import', {
      json: JSON.stringify({
        schemaVersion: 1,
        exportedAt: '2026-12-14T00:00:00.000Z',
        apps: [
          {
            id,
            name: 'App One',
            appId: 'cli_app_one',
            botName: 'App One',
            dmAllowlist: [],
            groupsEnabled: false,
            showProgress: false,
            replyTimeoutMinutes: 2
          }
        ]
      })
    })) as { ok: boolean; error?: string }
    assert.equal(restored.ok, true, restored.error)

    const after = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; appId: string; revision: number }>
    }
    const rebuilt = after.apps.find((app) => app.id === id)!
    assert.equal(rebuilt.appId, 'cli_app_one')
    assert.notEqual(rebuilt.revision, oldRevision)

    const stale = (await rawRequest(host, 'config.save', {
      profileId: id,
      appId: 'cli_stale_app',
      botName: 'Stale App',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: true,
      replyTimeoutMinutes: 2,
      skipReconnect: true,
      baseRevision: oldRevision,
      clientId: 'panel-one',
      clientSeq: 2,
      changedFields: ['appId', 'botName']
    })) as { ok: boolean; error?: string }
    assert.equal(stale.ok, false)
    assert.equal(stale.error, '配置已被其他操作修改，请重新保存。')
    const final = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; appId: string }>
    }
    assert.equal(final.apps.find((app) => app.id === id)!.appId, 'cli_app_one')
  } finally {
    await worker.deactivate()
  }
})

test('M3 a save queued before same-id default restore cannot use its pre-delete revision', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker, { appId: 'cli_default', botName: 'Old Default' })
    await createBlank(worker)
    const before = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; revision: number }>
    }
    const oldRevision = before.apps.find((app) => app.id === 'default')!.revision

    // The delete commit finishes before its first storage.delete cleanup, so
    // this deferred keeps the delete RPC pending *after* the commit. Import and
    // save are then queued behind it in that order while it is still pending.
    let deleteGateArmed = true
    const deleteCommitted = deferred()
    const releaseDelete = deferred()
    host.respond('storage.delete', async () => {
      if (deleteGateArmed) {
        deleteGateArmed = false
        deleteCommitted.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })
    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' })
    await deleteCommitted.promise

    // The same-id restore is now in flight: its persist is gated, so the old
    // full-form save is already queued behind it when the restore commits.
    let importGateArmed = true
    const importEntered = deferred()
    const releaseImport = deferred()
    host.respond('storage.set', async () => {
      if (importGateArmed) {
        importGateArmed = false
        importEntered.resolve()
        await releaseImport.promise
      }
      return { ok: true }
    })
    const importing = rawRequest(host, 'backup.import', {
      json: JSON.stringify({
        schemaVersion: 1,
        exportedAt: '2026-12-14T00:00:00.000Z',
        apps: [
          {
            id: 'default',
            name: 'Old Default',
            appId: 'cli_default',
            botName: 'Old Default',
            dmAllowlist: [],
            groupsEnabled: false,
            showProgress: false,
            replyTimeoutMinutes: 2
          }
        ]
      })
    })
    const saving = rawRequest(host, 'config.save', {
      profileId: 'default',
      appId: 'cli_stale',
      botName: 'Stale',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true,
      baseRevision: oldRevision,
      clientId: 'panel-old',
      clientSeq: 1,
      changedFields: ['appId']
    })

    releaseDelete.resolve()
    await importEntered.promise
    releaseImport.resolve()
    const [deleted, imported, saved] = (await Promise.all([
      deleting,
      importing,
      saving
    ])) as [
      { ok: boolean; error?: string },
      {
        ok: boolean
        error?: string
        config?: { apps: Array<{ id: string; revision: number }> }
      },
      { ok: boolean; error?: string }
    ]
    assert.equal(deleted.ok, true, deleted.error)
    assert.equal(imported.ok, true, imported.error)
    assert.equal(saved.ok, false)
    assert.equal(saved.error, '配置已被其他操作修改，请重新保存。')
    const restoredRevision = imported.config?.apps.find(
      (app) => app.id === 'default'
    )?.revision
    assert.ok(
      typeof restoredRevision === 'number' && restoredRevision > oldRevision,
      `restore must bump revision (old ${oldRevision}, restored ${restoredRevision})`
    )

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; appId: string; botName: string }>
    }
    const restored = config.apps.find((app) => app.id === 'default')!
    assert.equal(restored.appId, 'cli_default')
    assert.equal(restored.botName, 'Old Default')
  } finally {
    await worker.deactivate()
  }
})

test('M3 a save queued before same-id app_ restore cannot use its pre-delete revision', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker)
    const id = await createBlank(worker)
    const configured = (await worker.request('config.save', {
      profileId: id,
      appId: 'cli_app_one',
      botName: 'App One',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(configured.ok, true, configured.error)
    const before = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; revision: number }>
    }
    const oldRevision = before.apps.find((app) => app.id === id)!.revision

    let deleteGateArmed = true
    const deleteCommitted = deferred()
    const releaseDelete = deferred()
    host.respond('storage.delete', async () => {
      if (deleteGateArmed) {
        deleteGateArmed = false
        deleteCommitted.resolve()
        await releaseDelete.promise
      }
      return { ok: true }
    })
    const deleting = rawRequest(host, 'profile.delete', { profileId: id })
    await deleteCommitted.promise

    let importGateArmed = true
    const importEntered = deferred()
    const releaseImport = deferred()
    host.respond('storage.set', async () => {
      if (importGateArmed) {
        importGateArmed = false
        importEntered.resolve()
        await releaseImport.promise
      }
      return { ok: true }
    })
    const importing = rawRequest(host, 'backup.import', {
      json: JSON.stringify({
        schemaVersion: 1,
        exportedAt: '2026-12-14T00:00:00.000Z',
        apps: [
          {
            id,
            name: 'App One',
            appId: 'cli_app_one',
            botName: 'App One',
            dmAllowlist: [],
            groupsEnabled: false,
            showProgress: false,
            replyTimeoutMinutes: 2
          }
        ]
      })
    })
    const saving = rawRequest(host, 'config.save', {
      profileId: id,
      appId: 'cli_stale_app',
      botName: 'Stale App',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true,
      baseRevision: oldRevision,
      clientId: 'panel-old',
      clientSeq: 1,
      changedFields: ['appId']
    })

    releaseDelete.resolve()
    await importEntered.promise
    releaseImport.resolve()
    const [deleted, imported, saved] = (await Promise.all([
      deleting,
      importing,
      saving
    ])) as [
      { ok: boolean; error?: string },
      {
        ok: boolean
        error?: string
        config?: { apps: Array<{ id: string; revision: number }> }
      },
      { ok: boolean; error?: string }
    ]
    assert.equal(deleted.ok, true, deleted.error)
    assert.equal(imported.ok, true, imported.error)
    assert.equal(saved.ok, false)
    assert.equal(saved.error, '配置已被其他操作修改，请重新保存。')
    const restoredRevision = imported.config?.apps.find((app) => app.id === id)?.revision
    assert.ok(
      typeof restoredRevision === 'number' && restoredRevision > oldRevision,
      `restore must bump revision (old ${oldRevision}, restored ${restoredRevision})`
    )

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; appId: string; botName: string }>
    }
    const restored = config.apps.find((app) => app.id === id)!
    assert.equal(restored.appId, 'cli_app_one')
    assert.equal(restored.botName, 'App One')
  } finally {
    await worker.deactivate()
  }
})

// ---------------------------------------------------------------------------
// Panel session bindings (v0.6.0 Phase 2, Module C)
// ---------------------------------------------------------------------------

/** A CLI stand-in exposing only what the mapping handlers read. */
function mappingCli(chats: Array<Record<string, unknown>>) {
  const calls: string[] = []
  let failure: Error | null = null
  return {
    calls,
    cli: {
      async listBots() {
        return []
      },
      async listChats(bot: string) {
        calls.push(bot)
        if (failure) throw failure
        return chats.map((chat) => ({ ...chat }))
      }
    },
    fail(error: Error) {
      failure = error
    }
  }
}

const MAPPING_STORAGE = {
  mappings: {
    oc_dm: {
      orcaChatId: 'chat-open',
      updatedAt: 3,
      scope: { chatType: 'p2p', botName: 'TestBot' }
    },
    oc_group: {
      orcaChatId: 'chat-closed',
      updatedAt: 2,
      scope: { chatType: 'group', chatName: 'security-group', botName: 'TestBot' }
    },
    'oc_group\u0000thread:root': {
      orcaChatId: 'chat-gone',
      updatedAt: 1,
      scope: { chatType: 'group', chatName: 'security-group', botName: 'TestBot', threadKey: 'root' }
    }
  }
}

const MAPPING_CHATS = [
  { id: 'chat-open', title: 'Open chat', lastActivityAt: 30, closed: false },
  { id: 'chat-closed', title: 'Closed chat', lastActivityAt: 20, closed: true },
  { id: 'chat-target', title: 'Target chat', lastActivityAt: 40, closed: false },
  { id: 'chat-old', title: 'Older chat', lastActivityAt: 10, closed: false }
]

async function mappingWorker(
  storage: Record<string, any> = MAPPING_STORAGE,
  cli = mappingCli(MAPPING_CHATS)
) {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } }, storage })
  const worker = await mountWorker(main, { host })
  main.setRuntimeOverrides({ cli: () => cli.cli })
  await worker.request('config.save', {
    appId: 'cli_mapping',
    botName: 'TestBot',
    dmAllowlist: [],
    groupsEnabled: false,
    groupAllowlist: [],
    groupSenderAllowlist: [],
    showProgress: false,
    replyTimeoutMinutes: 2,
    skipReconnect: true
  })
  await worker.request('secret.set', { value: 'worker-secret-value' })
  return { worker, host, cli }
}

test('mappings.list shows every scope with its live chat state and never a secret', async () => {
  const { worker, cli } = await mappingWorker()
  try {
    const listed = await worker.request('mappings.list')
    assert.equal(listed.ok, true)
    assert.equal(listed.errors, undefined)
    // One read per distinct bot, not one per mapping.
    assert.deepEqual(cli.calls, ['TestBot'])
    assert.deepEqual(
      listed.sessions.map((row) => [row.key, row.scope, row.status]),
      [
        ['oc_dm', 'dm', 'open'],
        ['oc_group', 'group', 'closed'],
        ['oc_group\u0000thread:root', 'topic', 'missing']
      ]
    )
    assert.equal(listed.sessions[0]!.orcaChatTitle, 'Open chat')
    assert.equal(listed.sessions[0]!.busy, false)
    assert.equal(listed.sessions[1]!.chatName, 'security-group')
    assert.equal(listed.sessions[2]!.threadKey, 'root')
    const serialized = JSON.stringify(listed)
    assert.equal(serialized.includes('cli_mapping'), false)
    assert.equal(/secret/i.test(serialized), false)
    assert.equal(worker.refusals.length, 0)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a CLI read failure during mappings.list degrades to unknown status with a sanitized error', async () => {
  const cli = mappingCli(MAPPING_CHATS)
  cli.fail(new Error('permission denied for worker-secret-value'))
  const { worker } = await mappingWorker(MAPPING_STORAGE, cli)
  try {
    const listed = (await worker.request('mappings.list')) as {
      ok: boolean
      sessions: Array<{ status: string }>
      errors?: string[]
    }
    assert.equal(listed.ok, true)
    assert.equal(listed.sessions.every((row) => row.status === 'unknown'), true)
    assert.equal(listed.errors?.length, 1)
    assert.equal((listed.errors ?? []).join('').includes('worker-secret-value'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.sessions lists only open sessions of the mapping bot, newest first', async () => {
  const { worker, cli } = await mappingWorker()
  try {
    const result = (await worker.request('mapping.sessions', { key: 'oc_dm' })) as {
      ok: boolean
      chats: Array<{ id: string; title: string; lastActivityAt: number | null }>
    }
    assert.equal(result.ok, true)
    assert.deepEqual(
      result.chats.map((chat) => chat.id),
      ['chat-target', 'chat-open', 'chat-old']
    )
    assert.equal(result.chats.some((chat) => chat.id === 'chat-closed'), false)
    assert.deepEqual(cli.calls, ['TestBot'])
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.rebind moves only the chosen binding and keeps its scope', async () => {
  const { worker, host } = await mappingWorker()
  try {
    const result = (await worker.request('mapping.rebind', {
      key: 'oc_group\u0000thread:root',
      targetChatId: 'chat-target'
    })) as {
      ok: boolean
      error?: string
      session?: Record<string, unknown>
    }
    assert.equal(result.ok, true, result.error)
    assert.equal(result.session?.orcaChatId, 'chat-target')
    assert.equal(result.session?.scope, 'topic')
    assert.equal(result.session?.status, 'open')

    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored['oc_group\u0000thread:root']!.orcaChatId, 'chat-target')
    // The topic dimension and metadata survive; the other scopes never move.
    assert.deepEqual(stored['oc_group\u0000thread:root']!.scope, {
      chatType: 'group',
      chatName: 'security-group',
      botName: 'TestBot',
      threadKey: 'root'
    })
    assert.equal(stored.oc_dm!.orcaChatId, 'chat-open')
    assert.equal(stored.oc_group!.orcaChatId, 'chat-closed')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.rebind refuses a closed target and leaves the binding unchanged', async () => {
  const { worker, host } = await mappingWorker()
  try {
    const result = (await worker.request('mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-closed'
    })) as { ok: boolean; error?: string }
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /不存在或已关闭/)
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_dm!.orcaChatId, 'chat-open')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.reset removes one scope and keeps DM, group and topic bindings apart', async () => {
  const { worker, host } = await mappingWorker()
  try {
    const result = (await worker.request('mapping.reset', { key: 'oc_group' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(result.ok, true, result.error)
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_group, undefined)
    assert.equal(stored.oc_dm!.orcaChatId, 'chat-open')
    assert.equal(stored['oc_group\u0000thread:root']!.orcaChatId, 'chat-gone')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a save failure during rebind keeps the old binding and reports it', async () => {
  const { worker, host } = await mappingWorker()
  try {
    host.respond('storage.set', () => {
      throw hostError('storage_failed', 'disk full')
    })
    const result = (await worker.request('mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string; session?: unknown }
    assert.equal(result.ok, false)
    assert.equal(result.session, undefined)
    assert.match(result.error ?? '', /旧绑定已保留/)
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_dm!.orcaChatId, 'chat-open')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a routed mapping whose bot is no longer configured cannot be rebound', async () => {
  const cli = mappingCli(MAPPING_CHATS)
  const goneKey = 'oc_dm\u0000GoneBot'
  const storage = {
    mappings: {
      [goneKey]: {
        orcaChatId: 'chat-open',
        updatedAt: 3,
        scope: { chatType: 'p2p', botName: 'GoneBot' }
      }
    }
  }
  const { worker } = await mappingWorker(storage, cli)
  try {
    const result = (await worker.request('mapping.rebind', {
      key: goneKey,
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string }
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /已不在当前应用配置中/)
    assert.equal(cli.calls.includes('GoneBot'), false, 'never read a removed bot')
    const listed = (await worker.request('mappings.list')) as {
      sessions: Array<{ botName: string; status: string }>
    }
    assert.equal(listed.sessions[0]!.botName, 'GoneBot')
    assert.equal(listed.sessions[0]!.status, 'unknown')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})


async function connectedMappingWorker(options: {
  storage?: Record<string, any>
  cli: Record<string, any>
  channel: ReturnType<typeof fakeChannel>
  config?: Record<string, unknown>
  bridgeOptions?: Record<string, unknown>
}) {
  const host = mockHost({
    results: { 'secrets.protection': { status: 'os-keyring' } },
    ...(options.storage ? { storage: options.storage } : {})
  })
  const worker = await mountWorker(main, { host })
  main.setRuntimeOverrides({
    channelFactory: () => options.channel.channel,
    cli: () => options.cli,
    ...(options.bridgeOptions ? { bridgeOptions: options.bridgeOptions } : {})
  })
  await worker.request('config.save', {
    appId: 'cli_mapping_bridge',
    botName: 'TestBot',
    dmAllowlist: ['ou_user'],
    groupsEnabled: false,
    groupAllowlist: [],
    groupSenderAllowlist: [],
    showProgress: false,
    replyTimeoutMinutes: 2,
    skipReconnect: true,
    ...options.config
  })
  await worker.request('secret.set', { value: 'worker-secret-value' })
  await worker.request('bridge.connect', { profileId: 'default' })
  return { worker, host }
}

function dmEvent(messageId: string, chatId: string): Record<string, unknown> {
  return {
    messageId,
    chatId,
    chatType: 'p2p',
    senderId: 'ou_user',
    senderName: 'Owner',
    senderType: 'user',
    rawContentType: 'text',
    content: 'hello',
    mentionedBot: false,
    createTime: Date.now()
  }
}

test('a bare primary mapping follows the current primary after the bot is renamed', async () => {
  const cli = mappingCli(MAPPING_CHATS)
  const storage = {
    mappings: {
      oc_dm: {
        orcaChatId: 'chat-open',
        updatedAt: 3,
        scope: { chatType: 'p2p', botName: 'OldPrimary' }
      },
      oc_group: {
        orcaChatId: 'chat-closed',
        updatedAt: 2,
        scope: { chatType: 'group', botName: 'OldPrimary' }
      }
    }
  }
  const { worker, host } = await mappingWorker(storage, cli)
  try {
    await worker.request('config.save', {
      appId: 'cli_mapping',
      botName: 'NewPrimary',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    const listed = (await worker.request('mappings.list')) as {
      ok: boolean
      sessions: Array<{ key: string; botName: string; status: string }>
    }
    assert.equal(listed.ok, true)
    assert.deepEqual(
      listed.sessions.map((row) => [row.key, row.botName, row.status]),
      [
        ['oc_dm', 'NewPrimary', 'open'],
        ['oc_group', 'NewPrimary', 'closed']
      ]
    )
    assert.equal(cli.calls.includes('OldPrimary'), false)
    assert.deepEqual(cli.calls, ['NewPrimary'])

    const candidates = (await worker.request('mapping.sessions', { key: 'oc_dm' })) as {
      ok: boolean
      chats: Array<{ id: string }>
    }
    assert.equal(candidates.ok, true)
    assert.ok(candidates.chats.some((chat) => chat.id === 'chat-target'))
    assert.deepEqual(cli.calls, ['NewPrimary', 'NewPrimary'])

    const rebound = (await worker.request('mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string; session?: { botName?: string } }
    assert.equal(rebound.ok, true, rebound.error)
    assert.equal(rebound.session?.botName, 'NewPrimary')

    const reset = (await worker.request('mapping.reset', { key: 'oc_group' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(reset.ok, true, reset.error)

    const stored = host.data().storage.mappings as Record<string, Record<string, any>>
    assert.equal(stored.oc_dm!.orcaChatId, 'chat-target')
    assert.equal(stored.oc_dm!.scope.botName, 'NewPrimary')
    assert.equal(stored.oc_group, undefined)
    assert.equal(cli.calls.includes('OldPrimary'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a rebind queued behind another write rejects a new message instead of using the old mapping', async () => {
  const firstList = deferred()
  const secondList = deferred()
  const firstListEntered = deferred()
  const secondListEntered = deferred()
  const listGates = [firstList, secondList]
  let listCalls = 0
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      listCalls += 1
      const index = listCalls
      if (index === 1) firstListEntered.resolve()
      if (index === 2) secondListEntered.resolve()
      if (index <= 2) await listGates[index - 1]!.promise
      return [
        { id: 'chat-a', title: 'A', lastActivityAt: 1, closed: false },
        { id: 'chat-old', title: 'Old', lastActivityAt: 2, closed: false },
        { id: 'chat-a-target', title: 'A target', lastActivityAt: 3, closed: false },
        { id: 'chat-target', title: 'Target', lastActivityAt: 4, closed: false }
      ]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  let seq = 0
  channel.channel.send = async (chatId: string, input: { text?: string; markdown?: string }) => {
    seq += 1
    channel.sent.push({ chatId, input, messageId: `fake-${seq}` })
    return { messageId: `fake-${seq}` }
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_a: {
          orcaChatId: 'chat-a',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        },
        oc_target: {
          orcaChatId: 'chat-old',
          updatedAt: 2,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  const storage = takeoverStorage(host, 'mappings')
  let releaseWrite = storage.releaseWrite
  try {
    const rebindA = rawRequest(host, 'mapping.rebind', {
      key: 'oc_a',
      targetChatId: 'chat-a-target'
    })
    await firstListEntered.promise
    const rebindTarget = rawRequest(host, 'mapping.rebind', {
      key: 'oc_target',
      targetChatId: 'chat-target'
    })
    await secondListEntered.promise
    // Let the first rebind reach its storage write and park there.
    firstList.resolve()
    await storage.writeEntered
    // Release the second rebind's CLI read; it now claims oc_target's switch
    // gate and queues its whole-table write behind the first one.
    secondList.resolve()
    await flushAsyncWork()
    // A new message for oc_target arrives while its switch owns the gate.
    channel.emit('message', dmEvent('m-during-rebind', 'oc_target'))
    const switchingText = (record: FakeChannelRecord): boolean =>
      String(record.input.text ?? record.input.markdown ?? '').includes('绑定正在切换')
    await flushUntil(() => channel.sent.some(switchingText))
    assert.ok(channel.sent.some(switchingText), 'the new message must be rejected with a busy notice')
    assert.equal(handoffs.length, 0, 'the rejected message must not reach the old chat')
    // Release both serialized writes.
    releaseWrite()
    const [resultA, resultTarget] = (await Promise.all([rebindA, rebindTarget])) as Array<{
      ok: boolean
      error?: string
    }>
    assert.equal(resultA.ok, true, resultA.error)
    assert.equal(resultTarget.ok, true, resultTarget.error)
    await flushAsyncWork()
    assert.equal(handoffs.length, 0, 'no handoff may be sent to the old mapping')
    const final = storage.store.get('mappings') as Record<string, Record<string, unknown>>
    assert.equal(final.oc_a!.orcaChatId, 'chat-a-target')
    assert.equal(final.oc_target!.orcaChatId, 'chat-target')
  } finally {
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a reset parked at storage rejects a new message and the next turn starts a new chat', async () => {
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const newHandoff = deferred()
  const chats: Array<{ id: string; title: string; lastActivityAt: number; closed: boolean }> = [
    { id: 'chat-old', title: 'Old chat', lastActivityAt: 1, closed: false }
  ]
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return chats.map((chat) => ({ ...chat }))
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
      if (input.chat === 'new') {
        chats.push({
          id: 'chat-created',
          title: input.subject,
          lastActivityAt: 2,
          closed: false
        })
        newHandoff.resolve()
      }
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  let seq = 0
  channel.channel.send = async (chatId: string, input: { text?: string; markdown?: string }) => {
    seq += 1
    channel.sent.push({ chatId, input, messageId: `fake-${seq}` })
    return { messageId: `fake-${seq}` }
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_target: {
          orcaChatId: 'chat-old',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        },
        oc_other: {
          orcaChatId: 'chat-other',
          updatedAt: 2,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  const storage = takeoverStorage(host, 'mappings')
  let releaseWrite = storage.releaseWrite
  try {
    const resetting = rawRequest(host, 'mapping.reset', { key: 'oc_target' })
    await storage.writeEntered
    channel.emit('message', dmEvent('m-during-reset', 'oc_target'))
    const switchingText = (record: FakeChannelRecord): boolean =>
      String(record.input.text ?? record.input.markdown ?? '').includes('绑定正在切换')
    await flushUntil(() => channel.sent.some(switchingText))
    assert.ok(channel.sent.some(switchingText), 'the new message must be rejected with a busy notice')
    assert.equal(handoffs.length, 0, 'the rejected message must not use the old mapping')
    releaseWrite()
    const reset = (await resetting) as { ok: boolean; error?: string }
    assert.equal(reset.ok, true, reset.error)
    await flushAsyncWork()
    const afterReset = storage.store.get('mappings') as Record<string, Record<string, unknown>>
    assert.equal(afterReset.oc_target, undefined)
    assert.equal(afterReset.oc_other!.orcaChatId, 'chat-other')

    // The next message for the reset key starts a brand-new Orca chat.
    channel.emit('message', dmEvent('m-after-reset', 'oc_target'))
    await newHandoff.promise
    assert.equal(handoffs.length, 1)
    assert.equal(handoffs[0]!.chat, 'new')
    await flushUntil(() => {
      const current = storage.store.get('mappings') as
        | Record<string, { orcaChatId?: string }>
        | undefined
      return current?.oc_target?.orcaChatId === 'chat-created'
    })
    const afterNewTurn = storage.store.get('mappings') as Record<string, Record<string, unknown>>
    assert.equal(afterNewTurn.oc_target!.orcaChatId, 'chat-created')
  } finally {
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a failed rebind releases its switch gate so a later switch succeeds', async () => {
  const { worker, host } = await mappingWorker({
    mappings: {
      oc_dm: {
        orcaChatId: 'chat-open',
        updatedAt: 3,
        scope: { chatType: 'p2p', botName: 'TestBot' }
      }
    }
  })
  const store = new Map<string, unknown>(Object.entries(host.data().storage))
  let failNext = true
  host.respond('storage.get', async (call: { key?: string }) => ({
    value: call.key && store.has(call.key) ? store.get(call.key) : null
  }))
  host.respond('storage.set', async (call: { key?: string; value?: unknown }) => {
    if (call.key === 'mappings' && failNext) {
      failNext = false
      throw hostError('storage_failed', 'disk full')
    }
    if (call.key) store.set(call.key, call.value)
    return { ok: true }
  })
  try {
    const failed = (await worker.request('mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string }
    assert.equal(failed.ok, false)
    assert.match(failed.error ?? '', /旧绑定已保留/)
    const listed = (await worker.request('mappings.list')) as {
      sessions: Array<{ key: string; busy: boolean }>
    }
    assert.equal(listed.sessions.find((row) => row.key === 'oc_dm')?.busy, false)
    const retried = (await worker.request('mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string }
    assert.equal(retried.ok, true, retried.error)
    const final = store.get('mappings') as Record<string, Record<string, unknown>>
    assert.equal(final.oc_dm!.orcaChatId, 'chat-target')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('disconnect while a rebind is writing releases its switch gate afterwards', async () => {
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return MAPPING_CHATS.map((chat) => ({ ...chat }))
    },
    async sendHandoff() {},
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 3,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel
  })
  const storage = takeoverStorage(host, 'mappings')
  let releaseWrite = storage.releaseWrite
  try {
    const rebinding = rawRequest(host, 'mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-target'
    })
    await storage.writeEntered
    const disconnecting = rawRequest(host, 'bridge.disconnect', { profileId: 'default' })
    releaseWrite()
    await disconnecting
    const rebound = (await rebinding) as { ok: boolean; error?: string }
    assert.equal(rebound.ok, true, rebound.error)
    // The stopped bridge must not leave the key permanently busy.
    const reset = (await rawRequest(host, 'mapping.reset', { key: 'oc_dm' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(reset.ok, true, reset.error)
    const final = storage.store.get('mappings') as Record<string, Record<string, unknown>>
    assert.equal(final.oc_dm, undefined)
  } finally {
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})


async function asyncDeliveringWorker(failSend: boolean) {
  const timeoutNotice = deferred()
  const pushEntered = deferred()
  const releasePush = deferred()
  let gatePush = false
  let seq = 0
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  let handoffBody = ''
  let replyEntries: Array<Record<string, unknown>> = []
  let replyState: string | null = 'done'
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [
        { id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false },
        { id: 'chat-target', title: 'Target', lastActivityAt: 2, closed: false }
      ]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
      handoffBody = input.body
    },
    async readReply() {
      return { text: null, state: replyState, entries: replyEntries, limited: false }
    }
  }
  const channel = fakeChannel([])
  channel.channel.send = async (chatId: string, input: { text?: string; markdown?: string }) => {
    seq += 1
    channel.sent.push({ chatId, input, messageId: `fake-${seq}` })
    const text = input.text ?? input.markdown ?? ''
    if (text.includes('后台运行')) timeoutNotice.resolve()
    if (gatePush && text.includes('late answer')) {
      pushEntered.resolve()
      await releasePush.promise
      if (failSend) throw new Error('push send failed')
    }
    return { messageId: `fake-${seq}` }
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm_1: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: {
      asyncPushEnabled: true,
      replyCardMode: 'classic'
    },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  return {
    worker,
    host,
    channel,
    timeoutNotice: timeoutNotice.promise,
    pushEntered: pushEntered.promise,
    releasePush: releasePush.resolve,
    gateNextPush() {
      gatePush = true
      replyEntries = [
        { kind: 'message', role: 'user', text: handoffBody },
        { kind: 'message', role: 'assistant', text: 'late answer' }
      ]
      replyState = 'done'
    },
    handoffs
  }
}


test('deleting the profile while a rebind writes cancels it and cleans the mapping', async () => {
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return MAPPING_CHATS.map((chat) => ({ ...chat }))
    },
    async sendHandoff() {},
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 3,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel
  })
  await worker.request('profile.create', {})
  const storage = takeoverStorage(host, 'mappings')
  let releaseWrite = storage.releaseWrite
  const secretDeleteSeen = deferred()
  host.respond('secrets.delete', async () => {
    secretDeleteSeen.resolve()
    return null
  })
  try {
    const rebinding = rawRequest(host, 'mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-target'
    })
    await storage.writeEntered
    const deleting = rawRequest(host, 'profile.delete', { profileId: 'default' })
    // Wait until the delete commit retired the instance (secret cleanup runs
    // after retirement) and is queued behind the in-flight mapping write.
    await secretDeleteSeen.promise
    releaseWrite()
    const [deleted, rebound] = (await Promise.all([deleting, rebinding])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string }
    ]
    assert.equal(deleted.ok, true, deleted.error)
    assert.equal(rebound.ok, false)
    assert.match(rebound.error ?? '', /应用已删除/)
    await flushAsyncWork()
    const final = storage.store.get('mappings')
    const remaining = final && typeof final === 'object' ? Object.keys(final) : []
    assert.ok(!remaining.includes('oc_dm'), 'the deleted profile mapping is not resurrected')
  } finally {
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('an in-flight async delivery marks the binding busy until the push settles', async () => {
  const ctx = await asyncDeliveringWorker(false)
  let release = ctx.releasePush
  try {
    ctx.channel.emit('message', dmEvent('m-async-busy', 'oc_dm_1'))
    await ctx.timeoutNotice
    await flushAsyncWork()
    assert.equal(ctx.handoffs.length, 1)
    ctx.gateNextPush()
    const polling = main.pollAsyncOnceForTest()
    await ctx.pushEntered

    const listed = (await ctx.worker.request('mappings.list')) as {
      sessions: Array<{ key: string; busy: boolean }>
    }
    assert.equal(listed.sessions.find((row) => row.key === 'oc_dm_1')?.busy, true)
    const rebind = (await ctx.worker.request('mapping.rebind', {
      key: 'oc_dm_1',
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string }
    assert.equal(rebind.ok, false)
    assert.match(rebind.error ?? '', /暂不能切换绑定/)
    const reset = (await ctx.worker.request('mapping.reset', { key: 'oc_dm_1' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(reset.ok, false)
    assert.match(reset.error ?? '', /暂不能切换绑定/)
    const stored = ctx.host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_dm_1!.orcaChatId, 'chat-1')

    release()
    await polling
    await flushAsyncWork()
    const after = (await ctx.worker.request('mappings.list')) as {
      sessions: Array<{ key: string; busy: boolean }>
    }
    assert.equal(after.sessions.find((row) => row.key === 'oc_dm_1')?.busy, false)
    const rebound = (await ctx.worker.request('mapping.rebind', {
      key: 'oc_dm_1',
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string }
    assert.equal(rebound.ok, true, rebound.error)
    const final = ctx.host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(final.oc_dm_1!.orcaChatId, 'chat-target')
  } finally {
    release()
    main.resetRuntimeOverrides()
    await ctx.worker.deactivate()
  }
})

test('a failed async delivery releases its busy marker', async () => {
  const ctx = await asyncDeliveringWorker(true)
  let release = ctx.releasePush
  try {
    ctx.channel.emit('message', dmEvent('m-async-fail', 'oc_dm_1'))
    await ctx.timeoutNotice
    await flushAsyncWork()
    ctx.gateNextPush()
    const polling = main.pollAsyncOnceForTest()
    await ctx.pushEntered
    const during = (await ctx.worker.request('mappings.list')) as {
      sessions: Array<{ key: string; busy: boolean }>
    }
    assert.equal(during.sessions.find((row) => row.key === 'oc_dm_1')?.busy, true)

    release()
    await polling
    await flushAsyncWork()
    const after = (await ctx.worker.request('mappings.list')) as {
      sessions: Array<{ key: string; busy: boolean }>
    }
    assert.equal(after.sessions.find((row) => row.key === 'oc_dm_1')?.busy, false)
    const rebound = (await ctx.worker.request('mapping.rebind', {
      key: 'oc_dm_1',
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string }
    assert.equal(rebound.ok, true, rebound.error)
  } finally {
    release()
    main.resetRuntimeOverrides()
    await ctx.worker.deactivate()
  }
})


test('group history production wiring asks im.v1.message.list once and degrades cleanly', async () => {
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  let handoffSignal = deferred()
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [
        { id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false },
        { id: 'chat-topic-a', title: 'Topic A', lastActivityAt: 2, closed: false },
        { id: 'chat-topic-b', title: 'Topic B', lastActivityAt: 3, closed: false }
      ]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
      handoffSignal.resolve()
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const items = [
    {
      message_id: 'g-history',
      msg_type: 'text',
      body: { content: JSON.stringify({ text: 'group note' }) },
      sender: { id: 'ou_alice', sender_type: 'user' },
      create_time: '10'
    },
    {
      message_id: 'g-history-bob',
      msg_type: 'text',
      body: { content: JSON.stringify({ text: 'bob note' }) },
      sender: { id: 'ou_bob', sender_type: 'user' },
      create_time: '5'
    },
    {
      message_id: 'g-wire-ok',
      msg_type: 'text',
      body: { content: JSON.stringify({ text: 'trigger text' }) },
      sender: { id: 'ou_user', sender_type: 'user' },
      create_time: '20'
    }
  ]
  const calls: Array<Record<string, unknown>> = []
  let mode: 'items' | 'non-array' | 'missing' | 'throw' = 'items'
  const channel = fakeChannel([])
  channel.channel.rawClient = {
    im: {
      v1: {
        message: {
          async list(request: Record<string, unknown>) {
            calls.push(request)
            if (mode === 'throw') throw new Error('missing scope im:message.group_msg')
            if (mode === 'non-array') return { data: { items: 'd1-raw-response-detail' } }
            if (mode === 'missing') return { code: 0, data: { rawDetail: 'd1-raw-response-detail' } }
            return { data: { items } }
          }
        }
      }
    }
  }
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_group: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'group', chatName: 'Group', botName: 'TestBot' }
        },
        'oc_group\u0000thread:om_root_a': {
          orcaChatId: 'chat-topic-a',
          updatedAt: 1,
          scope: {
            chatType: 'group',
            chatName: 'Group',
            botName: 'TestBot',
            threadKey: 'om_root_a'
          }
        },
        'oc_group\u0000thread:om_root_b': {
          orcaChatId: 'chat-topic-b',
          updatedAt: 1,
          scope: {
            chatType: 'group',
            chatName: 'Group',
            botName: 'TestBot',
            threadKey: 'om_root_b'
          }
        }
      }
    },
    cli,
    channel,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupRecentContextMessages: 2,
      asyncPushEnabled: false,
      replyCardMode: 'classic'
    },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  const groupEvent = (
    messageId: string,
    extra: Record<string, unknown> = {}
  ): Record<string, unknown> => ({
    messageId,
    chatId: 'oc_group',
    chatType: 'group',
    senderId: 'ou_user',
    senderName: 'Owner',
    senderType: 'user',
    rawContentType: 'text',
    content: 'hello group',
    mentionedBot: true,
    createTime: Date.now(),
    ...extra
  })
  try {
    for (const [messageId, nextMode] of [
      ['g-wire-ok', 'items'],
      ['g-wire-non-array', 'non-array'],
      ['g-wire-missing', 'missing'],
      ['g-wire-throw', 'throw']
    ] as const) {
      mode = nextMode
      handoffSignal = deferred()
      channel.emit('message', groupEvent(messageId))
      await handoffSignal.promise
    }
    assert.equal(handoffs.length, 4)
    assert.deepEqual(calls[0], {
      params: {
        container_id_type: 'chat',
        container_id: 'oc_group',
        sort_type: 'ByCreateTimeDesc',
        page_size: 3,
        card_msg_content_type: 'user_card_content'
      }
    })
    assert.equal(calls.length, 4)
    assert.match(handoffs[0]!.body, /<<<GROUP_CONTEXT\n/)
    assert.match(handoffs[0]!.body, /- User 1: group note/)
    assert.match(handoffs[0]!.body, /- User 2: bob note/)
    assert.equal(handoffs[0]!.body.includes('ou_alice'), false)
    assert.equal(handoffs[0]!.body.includes('ou_bob'), false)
    assert.equal(handoffs[0]!.body.includes('trigger text'), false)
    for (const index of [1, 2, 3]) {
      assert.equal(handoffs[index]!.body.includes('GROUP_CONTEXT'), false)
    }
    const fallbackLogs = worker.logs.filter((line) =>
      line.includes('群聊近期上下文读取失败，已降级为无上下文。')
    )
    assert.equal(
      fallbackLogs.length,
      3,
      'non-array, missing and thrown history reads must all degrade through failed:true'
    )
    assert.equal(worker.logs.join('\n').includes('d1-raw-response-detail'), false)

    // B2: turn on topic isolation while the bridge is live; topic turns must
    // skip the whole-group history API entirely and never carry its text.
    const saved = (await worker.request('config.save', {
      appId: 'cli_mapping_bridge',
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupRecentContextMessages: 2,
      groupThreadMode: true,
      asyncPushEnabled: false,
      replyCardMode: 'classic',
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, true, saved.error)
    const callsBeforeTopics = calls.length
    for (const [messageId, rootId] of [
      ['g-topic-a', 'om_root_a'],
      ['g-topic-b', 'om_root_b']
    ] as const) {
      handoffSignal = deferred()
      channel.emit(
        'message',
        groupEvent(messageId, { rootId, content: `topic ${rootId}` })
      )
      await handoffSignal.promise
    }
    assert.equal(calls.length, callsBeforeTopics, 'topic mode must not call message.list')
    assert.equal(handoffs.length, 6)
    assert.equal(handoffs[4]!.chat, 'chat-topic-a')
    assert.equal(handoffs[5]!.chat, 'chat-topic-b')
    for (const index of [4, 5]) {
      const body = handoffs[index]!.body
      assert.equal(body.includes('GROUP_CONTEXT'), false)
      assert.equal(body.includes('group note'), false)
      assert.equal(body.includes('bob note'), false)
    }
    assert.match(handoffs[4]!.body, /topic om_root_a/)
    assert.match(handoffs[5]!.body, /topic om_root_b/)

    const logs = worker.logs.join('\n')
    for (const raw of [
      'group note',
      'bob note',
      'ou_alice',
      'ou_bob',
      'ou_user',
      'g-history',
      'd1-raw-response-detail'
    ]) {
      assert.equal(logs.includes(raw), false, `logs must not contain raw context/sender ${raw}`)
    }
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('incremental group context cursor resets on /new, mapping.reset and reconnect without persisting history', async () => {
  const chats = [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
  let newChatSeq = 0
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  let handoffSignal = deferred()
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return chats.map((chat) => ({ ...chat }))
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
      if (input.chat === 'new') {
        newChatSeq += 1
        chats.push({
          id: `chat-new-${newChatSeq}`,
          title: input.subject,
          lastActivityAt: handoffs.length + 1,
          closed: false
        })
      }
      handoffSignal.resolve()
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  type HistoryRow = {
    message_id: string
    msg_type: string
    body: { content: string }
    sender: { id: string; sender_type: string }
    create_time: string
  }
  const historyRow = (id: string, text: string, createTime: number): HistoryRow => ({
    message_id: id,
    msg_type: 'text',
    body: { content: JSON.stringify({ text }) },
    sender: { id: 'ou_alice', sender_type: 'user' },
    create_time: String(createTime)
  })
  let history: HistoryRow[] = [historyRow('inc-old', 'old note', 10)]
  const calls: Array<Record<string, unknown>> = []
  const channel = fakeChannel([])
  channel.channel.rawClient = {
    im: {
      v1: {
        message: {
          async list(request: Record<string, unknown>) {
            calls.push(request)
            return { data: { items: history } }
          }
        }
      }
    }
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_group: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'group', chatName: 'Group', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupRecentContextMessages: 5,
      asyncPushEnabled: false,
      replyCardMode: 'classic'
    },
    bridgeOptions: { replyTimeoutMs: 0, newChatTimeoutMs: 100, newChatPollMs: 1 }
  })
  const groupEvent = (messageId: string, extra: Record<string, unknown> = {}) => ({
    messageId,
    chatId: 'oc_group',
    chatType: 'group',
    senderId: 'ou_user',
    senderName: 'Owner',
    senderType: 'user',
    rawContentType: 'text',
    content: 'hello group',
    mentionedBot: true,
    createTime: Date.now(),
    ...extra
  })
  const turn = async (messageId: string): Promise<string> => {
    const before = handoffs.length
    handoffSignal = deferred()
    channel.emit('message', groupEvent(messageId))
    await handoffSignal.promise
    await flushAsyncWork()
    await new Promise<void>((resolve) => setTimeout(resolve, 5))
    return handoffs[before]!.body
  }
  const storedMapping = (): string | undefined => {
    const mappings = (host.data().storage.mappings ?? {}) as Record<
      string,
      { orcaChatId?: string }
    >
    return mappings.oc_group?.orcaChatId
  }
  try {
    // First turn reads one bounded recent page; the cursor is memory-only.
    let body = await turn('inc-1')
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0], {
      params: {
        container_id_type: 'chat',
        container_id: 'oc_group',
        sort_type: 'ByCreateTimeDesc',
        page_size: 6,
        card_msg_content_type: 'user_card_content'
      }
    })
    assert.match(body, /<<<GROUP_CONTEXT\n/)
    assert.match(body, /old note/)

    // Same page on the next turn: still one bounded call, but no block.
    body = await turn('inc-2')
    assert.equal(calls.length, 2)
    assert.equal(body.includes('GROUP_CONTEXT'), false)

    // A same-millisecond new message is kept; the already-seen same-ms row is not.
    history = [...history, historyRow('inc-same-new', 'same millisecond new note', 10)]
    body = await turn('inc-3')
    assert.equal(calls.length, 3)
    assert.match(body, /same millisecond new note/)
    assert.equal(body.includes('old note'), false)

    // `/new` clears the cursor; the next turn starts a new chat and reads a full page.
    const sentBefore = channel.sent.length
    channel.emit('message', groupEvent('inc-new', { content: '/new' }))
    await waitFor(() =>
      channel.sent
        .slice(sentBefore)
        .some((record) => JSON.stringify(record.input).includes('已重置当前会话映射'))
    )
    await flushAsyncWork()
    history = [...history, historyRow('inc-newer', 'brand new note', 20)]
    body = await turn('inc-4')
    assert.match(body, /<<<GROUP_CONTEXT\n/)
    assert.match(body, /old note/)
    assert.match(body, /brand new note/)
    await waitFor(() => storedMapping() === 'chat-new-1')

    // A subsequent turn in the recreated session is incremental again.
    body = await turn('inc-5')
    assert.equal(calls.length, 5)
    assert.equal(body.includes('GROUP_CONTEXT'), false)

    // Panel mapping.reset clears both the binding and its in-memory cursor.
    await new Promise<void>((resolve) => setTimeout(resolve, 10))
    const reset = (await worker.request('mapping.reset', { key: 'oc_group' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(reset.ok, true, reset.error)
    body = await turn('inc-6')
    assert.match(body, /<<<GROUP_CONTEXT\n/)
    assert.match(body, /old note/)
    await waitFor(() => storedMapping() === 'chat-new-2')

    // Reconnecting creates a new bridge and cursor; the persisted mapping survives.
    await new Promise<void>((resolve) => setTimeout(resolve, 10))
    await worker.request('bridge.disconnect', { profileId: 'default' })
    await worker.request('bridge.connect', { profileId: 'default' })
    const callsBeforeReconnect = calls.length
    body = await turn('inc-7')
    assert.equal(calls.length, callsBeforeReconnect + 1)
    assert.match(body, /<<<GROUP_CONTEXT\n/)
    assert.match(body, /brand new note/)

    assert.equal(calls.length, 7)
    for (const call of calls) {
      assert.deepEqual(call, {
        params: {
          container_id_type: 'chat',
          container_id: 'oc_group',
          sort_type: 'ByCreateTimeDesc',
          page_size: 6,
          card_msg_content_type: 'user_card_content'
        }
      })
    }
    const stored = JSON.stringify(host.data().storage)
    for (const leaked of ['old note', 'same millisecond new note', 'brand new note', 'lastCreateTime']) {
      assert.equal(stored.includes(leaked), false, `storage must not contain ${leaked}`)
    }
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('D1 production group history fails safe on business errors and late responses after disconnect', async () => {
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  let handoffSignal = deferred()
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
      handoffSignal.resolve()
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const calls: Array<Record<string, unknown>> = []
  let mode: 'code' | 'late' = 'code'
  const lateEntered = deferred()
  const releaseLate = deferred()
  const lateItems = [
    {
      message_id: 'd1-late-message',
      msg_type: 'text',
      body: { content: JSON.stringify({ text: 'd1-late-secret-body' }) },
      sender: { id: 'ou_late_sender', sender_type: 'user' },
      create_time: '30'
    }
  ]
  const channel = fakeChannel([])
  channel.channel.rawClient = {
    im: {
      v1: {
        message: {
          async list(request: Record<string, unknown>) {
            calls.push(request)
            if (mode === 'code') {
              return {
                code: 99991663,
                msg: 'd1-raw-business-detail',
                data: { items: lateItems }
              }
            }
            lateEntered.resolve()
            await releaseLate.promise
            return { code: 0, data: { items: lateItems } }
          }
        }
      }
    }
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_group: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'group', chatName: 'Group', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupRecentContextMessages: 2,
      asyncPushEnabled: false,
      replyCardMode: 'classic'
    },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  const groupEvent = (messageId: string): Record<string, unknown> => ({
    messageId,
    chatId: 'oc_group',
    chatType: 'group',
    senderId: 'ou_user',
    senderName: 'Owner',
    senderType: 'user',
    rawContentType: 'text',
    content: 'hello group',
    mentionedBot: true,
    createTime: Date.now()
  })
  try {
    channel.emit('message', groupEvent('d1-code-message'))
    await handoffSignal.promise
    assert.equal(handoffs.length, 1)
    assert.equal(handoffs[0]!.body.includes('GROUP_CONTEXT'), false)
    assert.equal(handoffs[0]!.body.includes('d1-late-secret-body'), false)
    assert.ok(worker.logs.some((line) => line.includes('错误码 99991663')))
    assert.equal(worker.logs.join('\n').includes('d1-raw-business-detail'), false)
    assert.equal(worker.logs.join('\n').includes('d1-late-secret-body'), false)

    mode = 'late'
    handoffSignal = deferred()
    channel.emit('message', groupEvent('d1-late-message'))
    await lateEntered.promise
    const disconnected = (await rawRequest(host, 'bridge.disconnect', {})) as {
      ok: boolean
      error?: string
    }
    assert.equal(disconnected.ok, true, disconnected.error)
    releaseLate.resolve()
    await flushAsyncWork()
    await flushAsyncWork()
    assert.equal(calls.length, 2)
    assert.equal(handoffs.length, 1, 'a late history response after disconnect must not hand off')
    const logs = worker.logs.join('\n')
    assert.equal(logs.includes('d1-late-secret-body'), false)
    assert.equal(logs.includes('ou_late_sender'), false)
  } finally {
    releaseLate.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('D1 delete during reference expansion makes no group history request or handoff', async () => {
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const refEntered = deferred()
  const releaseRef = deferred()
  const listCalls: Array<Record<string, unknown>> = []
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  let downloadCalls = 0
  channel.channel.downloadResourceToFile = async () => {
    downloadCalls += 1
    return { contentType: 'image/png', bytesWritten: 8 }
  }
  channel.channel.fetchRawMessage = async () => {
    refEntered.resolve()
    await releaseRef.promise
    throw new Error('late reference source failure')
  }
  channel.channel.rawClient = {
    im: {
      v1: {
        message: {
          async list(request: Record<string, unknown>) {
            listCalls.push(request)
            return { code: 0, data: { items: [] } }
          }
        }
      }
    }
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_group: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'group', chatName: 'Group', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupRecentContextMessages: 2,
      imageTransferEnabled: true,
      fileTransferEnabled: true,
      asyncPushEnabled: false,
      replyCardMode: 'classic'
    },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  try {
    const created = (await rawRequest(host, 'profile.create', {})) as { ok: boolean; error?: string }
    assert.equal(created.ok, true, created.error)
    channel.emit('message', {
      messageId: 'd1-delete-ref',
      chatId: 'oc_group',
      chatType: 'group',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'post',
      content: 'hello group',
      mentionedBot: true,
      replyToMessageId: 'om_parent',
      resources: [
        { type: 'image', fileKey: 'img_v2_1' },
        { type: 'file', fileKey: 'file_v2_1', fileName: 'note.txt' }
      ],
      createTime: Date.now()
    })
    await refEntered.promise
    const deleted = (await rawRequest(host, 'profile.delete', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(deleted.ok, true, deleted.error)
    const logsAfterDelete = worker.logs.length
    releaseRef.resolve()
    await flushAsyncWork()
    await flushAsyncWork()
    assert.equal(listCalls.length, 0, 'deleted turn must not call message.list')
    assert.equal(downloadCalls, 0, 'deleted turn must not start an image or file download')
    assert.equal(handoffs.length, 0)
    assert.equal(worker.logs.length, logsAfterDelete, 'deleted turn must not add failure logs')
  } finally {
    releaseRef.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('D1 disconnect during a parked merge-forward read never issues the parent read', async () => {
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const refEntered = deferred()
  let releaseRef!: (items: Array<Record<string, unknown>>) => void
  const refGate = new Promise<Array<Record<string, unknown>>>((resolve) => {
    releaseRef = resolve
  })
  const fetchCalls: string[] = []
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  channel.channel.fetchRawMessage = async (messageId: string) => {
    fetchCalls.push(messageId)
    refEntered.resolve()
    return refGate
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_group: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'group', chatName: 'Group', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupRecentContextMessages: 0,
      asyncPushEnabled: false,
      replyCardMode: 'classic'
    },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  try {
    channel.emit('message', {
      messageId: 'd1-disconnect-merge',
      chatId: 'oc_group',
      chatType: 'group',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'merge_forward',
      content: 'hello group',
      mentionedBot: true,
      replyToMessageId: 'om_parent',
      createTime: Date.now()
    })
    await refEntered.promise
    const disconnected = (await rawRequest(host, 'bridge.disconnect', {})) as {
      ok: boolean
      error?: string
    }
    assert.equal(disconnected.ok, true, disconnected.error)
    const logsAfterDisconnect = worker.logs.length
    releaseRef([
      {
        message_id: 'om_root',
        msg_type: 'merge_forward',
        sender: { id: 'ou_user', sender_type: 'user' }
      },
      {
        message_id: 'om_child',
        upper_message_id: 'om_root',
        msg_type: 'text',
        body: { content: JSON.stringify({ text: 'quoted child' }) },
        sender: { id: 'ou_user', sender_type: 'user' }
      }
    ])
    await flushAsyncWork()
    await flushAsyncWork()

    assert.deepEqual(fetchCalls, ['d1-disconnect-merge'])
    assert.equal(fetchCalls.includes('om_parent'), false, 'no parent read after disconnect')
    assert.equal(handoffs.length, 0)
    assert.equal(worker.logs.length, logsAfterDisconnect, 'no late failure log')
  } finally {
    releaseRef([])
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('D1 delete during a parked merge-forward read never issues the parent read', async () => {
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const refEntered = deferred()
  let releaseRef!: (items: Array<Record<string, unknown>>) => void
  const refGate = new Promise<Array<Record<string, unknown>>>((resolve) => {
    releaseRef = resolve
  })
  const fetchCalls: string[] = []
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  channel.channel.fetchRawMessage = async (messageId: string) => {
    fetchCalls.push(messageId)
    refEntered.resolve()
    return refGate
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_group: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'group', chatName: 'Group', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupRecentContextMessages: 0,
      asyncPushEnabled: false,
      replyCardMode: 'classic'
    },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  try {
    channel.emit('message', {
      messageId: 'd1-delete-merge',
      chatId: 'oc_group',
      chatType: 'group',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'merge_forward',
      content: 'hello group',
      mentionedBot: true,
      replyToMessageId: 'om_parent',
      createTime: Date.now()
    })
    await refEntered.promise
    // The runtime never deletes its last profile; add a spare one first.
    const created = (await rawRequest(host, 'profile.create', {})) as {
      ok: boolean
      error?: string
    }
    assert.equal(created.ok, true, created.error)
    const deleted = (await rawRequest(host, 'profile.delete', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(deleted.ok, true, deleted.error)
    const logsAfterDelete = worker.logs.length
    releaseRef([
      {
        message_id: 'om_root',
        msg_type: 'merge_forward',
        sender: { id: 'ou_user', sender_type: 'user' }
      },
      {
        message_id: 'om_child',
        upper_message_id: 'om_root',
        msg_type: 'text',
        body: { content: JSON.stringify({ text: 'quoted child' }) },
        sender: { id: 'ou_user', sender_type: 'user' }
      }
    ])
    await flushAsyncWork()
    await flushAsyncWork()

    assert.deepEqual(fetchCalls, ['d1-delete-merge'])
    assert.equal(fetchCalls.includes('om_parent'), false, 'no parent read after delete')
    assert.equal(handoffs.length, 0)
    assert.equal(worker.logs.length, logsAfterDelete, 'no late failure log')
  } finally {
    releaseRef([])
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('D1 delete during media download makes no group history request or handoff', async () => {
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const mediaEntered = deferred()
  const releaseMedia = deferred()
  const listCalls: Array<Record<string, unknown>> = []
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  let downloadCalls = 0
  channel.channel.downloadResourceToFile = async () => {
    downloadCalls += 1
    mediaEntered.resolve()
    await releaseMedia.promise
    return { contentType: 'image/png', bytesWritten: 8 }
  }
  channel.channel.rawClient = {
    im: {
      v1: {
        message: {
          async list(request: Record<string, unknown>) {
            listCalls.push(request)
            return { code: 0, data: { items: [] } }
          }
        }
      }
    }
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_group: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'group', chatName: 'Group', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupRecentContextMessages: 2,
      imageTransferEnabled: true,
      asyncPushEnabled: false,
      replyCardMode: 'classic'
    },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  try {
    const created = (await rawRequest(host, 'profile.create', {})) as { ok: boolean; error?: string }
    assert.equal(created.ok, true, created.error)
    channel.emit('message', {
      messageId: 'd1-delete-media',
      chatId: 'oc_group',
      chatType: 'group',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'image',
      content: '',
      mentionedBot: true,
      resources: [
        { type: 'image', fileKey: 'img_v2_1' },
        { type: 'image', fileKey: 'img_v2_2' }
      ],
      createTime: Date.now()
    })
    await mediaEntered.promise
    const deleted = (await rawRequest(host, 'profile.delete', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(deleted.ok, true, deleted.error)
    const logsAfterDelete = worker.logs.length
    releaseMedia.resolve()
    await flushAsyncWork()
    await flushAsyncWork()
    assert.equal(listCalls.length, 0, 'deleted turn must not call message.list after media')
    assert.equal(downloadCalls, 1, 'the retired instance must not start a second download')
    assert.equal(handoffs.length, 0)
    assert.equal(worker.logs.length, logsAfterDelete, 'deleted media turn must not add failure logs')
  } finally {
    releaseMedia.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('D1 reconnect invalidates an old media prepare log while the new connection can log', async () => {
  const firstEntered = deferred()
  const secondEntered = deferred()
  let releaseFirst!: () => void
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve
  })
  let downloadCalls = 0
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff() {},
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  channel.channel.downloadResourceToFile = async () => {
    downloadCalls += 1
    if (downloadCalls === 1) {
      firstEntered.resolve()
      await firstGate
      throw new Error('old connection image failure')
    }
    secondEntered.resolve()
    throw new Error('new connection image failure')
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } }
    },
    cli,
    channel,
    config: {
      imageTransferEnabled: true,
      fileTransferEnabled: false,
      asyncPushEnabled: false,
      replyCardMode: 'classic'
    },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  try {
    channel.emit('message', {
      ...dmEvent('d1-reconnect-media-old', 'oc_dm_1'),
      rawContentType: 'image',
      content: '',
      resources: [{ type: 'image', fileKey: 'img_old' }]
    })
    await firstEntered.promise

    const reconnected = (await rawRequest(host, 'bridge.connect', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(reconnected.ok, true, reconnected.error)
    const logsAfterReconnect = worker.logs.length

    releaseFirst()
    channel.emit('message', {
      ...dmEvent('d1-reconnect-media-new', 'oc_dm_1'),
      rawContentType: 'image',
      content: '',
      resources: [{ type: 'image', fileKey: 'img_new' }]
    })
    // The second download is the new connection's own prepare; wait until its
    // failure has actually reached the log instead of counting event turns.
    await secondEntered.promise
    await waitFor(() => worker.logs.slice(logsAfterReconnect).join('\n').includes('下载图片失败'))
    const afterReconnect = worker.logs.slice(logsAfterReconnect).join('\n')
    assert.equal(
      afterReconnect.includes('old connection image failure'),
      false,
      'the old prepare must not log after the reconnect'
    )
    assert.equal(
      afterReconnect.includes('new connection image failure'),
      true,
      'the new connection must still be able to log its own download failure'
    )
    assert.equal(
      (afterReconnect.match(/下载图片失败/g) ?? []).length,
      1,
      'only the new connection may add one download failure log'
    )
  } finally {
    releaseFirst()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a running turn marks its binding busy and refuses rebind and reset', async () => {
  const entered = deferred()
  const release = deferred()
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return MAPPING_CHATS.map((chat) => ({ ...chat }))
    },
    async sendHandoff() {
      entered.resolve()
      await release.promise
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const host = mockHost({
    results: { 'secrets.protection': { status: 'os-keyring' } },
    storage: {
      mappings: { oc_dm_1: { orcaChatId: 'chat-open', updatedAt: 1, scope: { chatType: 'p2p' } } }
    }
  })
  const worker = await mountWorker(main, { host })
  main.setRuntimeOverrides({ channelFactory: () => channel.channel, cli: () => cli })
  try {
    await worker.request('config.save', {
      appId: 'cli_busy',
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    await worker.request('secret.set', { value: 'worker-secret-value' })
    await worker.request('bridge.connect', { profileId: 'default' })

    channel.emit('message', {
      messageId: 'm-turn',
      chatId: 'oc_dm_1',
      chatType: 'p2p',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'text',
      content: 'hello',
      mentionedBot: false,
      createTime: Date.now()
    })
    await entered.promise

    const listed = (await worker.request('mappings.list')) as {
      sessions: Array<{ key: string; busy: boolean }>
    }
    assert.equal(listed.sessions.find((row) => row.key === 'oc_dm_1')?.busy, true)

    const rebind = (await worker.request('mapping.rebind', {
      key: 'oc_dm_1',
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string }
    assert.equal(rebind.ok, false, 'mapping.rebind must refuse a busy binding')
    assert.match(rebind.error ?? '', /暂不能切换绑定/)
    const reset = (await worker.request('mapping.reset', { key: 'oc_dm_1' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(reset.ok, false, 'mapping.reset must refuse a busy binding')
    assert.match(reset.error ?? '', /暂不能切换绑定/)
    // Neither refusal touched storage.
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_dm_1!.orcaChatId, 'chat-open')
  } finally {
    release.resolve()
    await worker.request('bridge.disconnect')
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B1 a reset during a rebind CLI read wins and the late rebind is rejected', async () => {
  const listEntered = deferred()
  const releaseList = deferred()
  let listCalls = 0
  const base = mappingCli(MAPPING_CHATS)
  const cli = {
    ...base.cli,
    async listChats(bot: string) {
      base.calls.push(bot)
      listCalls += 1
      if (listCalls === 1) {
        listEntered.resolve()
        await releaseList.promise
      }
      return MAPPING_CHATS.map((chat) => ({ ...chat }))
    }
  }
  const { worker, host } = await mappingWorker(
    {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 3,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    { calls: base.calls, cli, fail: base.fail }
  )
  try {
    const rebinding = rawRequest(host, 'mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-target'
    })
    await listEntered.promise
    const reset = (await rawRequest(host, 'mapping.reset', { key: 'oc_dm' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(reset.ok, true, reset.error)
    releaseList.resolve()
    const late = (await rebinding) as { ok: boolean; error?: string }
    assert.equal(late.ok, false)
    assert.equal(late.error, '映射已变化，请刷新后重试。')
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_dm, undefined, 'the late rebind must not resurrect a reset mapping')
  } finally {
    releaseList.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B1 a late rebind cannot overwrite a mapping recreated by /new and a new turn', async () => {
  const listEntered = deferred()
  const releaseList = deferred()
  let parkFirst = true
  const chats: Array<{ id: string; title: string; lastActivityAt: number; closed: boolean }> = [
    { id: 'chat-open', title: 'Open', lastActivityAt: 1, closed: false },
    { id: 'chat-target', title: 'Target', lastActivityAt: 2, closed: false }
  ]
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      if (parkFirst) {
        parkFirst = false
        listEntered.resolve()
        await releaseList.promise
      }
      return chats.map((chat) => ({ ...chat }))
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      if (input.chat === 'new') {
        chats.push({
          id: 'chat-new',
          title: input.subject,
          lastActivityAt: 3,
          closed: false
        })
      }
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: { asyncPushEnabled: false },
    bridgeOptions: { replyTimeoutMs: 0, newChatTimeoutMs: 100, newChatPollMs: 1 }
  })
  try {
    const rebinding = rawRequest(host, 'mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-target'
    })
    await listEntered.promise
    channel.emit('message', {
      ...dmEvent('m-new-reset', 'oc_dm'),
      content: '/new'
    })
    await flushUntil(() => {
      const stored = host.data().storage.mappings as Record<string, unknown>
      return stored.oc_dm === undefined
    })
    channel.emit('message', dmEvent('m-new-hello', 'oc_dm'))
    await flushUntil(() => {
      const stored = host.data().storage.mappings as
        | Record<string, { orcaChatId?: string }>
        | undefined
      return stored?.oc_dm?.orcaChatId === 'chat-new'
    })
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await flushAsyncWork()
      const listed = (await rawRequest(host, 'mappings.list')) as {
        sessions: Array<{ key: string; busy: boolean }>
      }
      if (listed.sessions.find((row) => row.key === 'oc_dm')?.busy === false) break
    }
    releaseList.resolve()
    const late = (await rebinding) as { ok: boolean; error?: string }
    assert.equal(late.ok, false)
    assert.equal(late.error, '映射已变化，请刷新后重试。')
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_dm!.orcaChatId, 'chat-new')
  } finally {
    releaseList.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B1 two concurrent rebinds of one key: the stale snapshot is rejected', async () => {
  const listEntered = deferred()
  const releaseList = deferred()
  let listCalls = 0
  const base = mappingCli(MAPPING_CHATS)
  const cli = {
    ...base.cli,
    async listChats(bot: string) {
      base.calls.push(bot)
      listCalls += 1
      if (listCalls === 1) {
        listEntered.resolve()
        await releaseList.promise
      }
      return MAPPING_CHATS.map((chat) => ({ ...chat }))
    }
  }
  const { worker, host } = await mappingWorker(
    {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 3,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    { calls: base.calls, cli, fail: base.fail }
  )
  try {
    const first = rawRequest(host, 'mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-target'
    })
    await listEntered.promise
    const second = (await rawRequest(host, 'mapping.rebind', {
      key: 'oc_dm',
      targetChatId: 'chat-old'
    })) as { ok: boolean; error?: string; session?: { busy?: boolean; orcaChatId?: string } }
    assert.equal(second.ok, true, second.error)
    assert.equal(second.session?.busy, false)
    releaseList.resolve()
    const late = (await first) as { ok: boolean; error?: string }
    assert.equal(late.ok, false)
    assert.equal(late.error, '映射已变化，请刷新后重试。')
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_dm!.orcaChatId, 'chat-old')
  } finally {
    releaseList.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B1 two different keys cannot bind the same Orca chat; only one rebind succeeds', async () => {
  const { worker, host } = await mappingWorker({
    mappings: {
      oc_a: {
        orcaChatId: 'chat-open',
        updatedAt: 1,
        scope: { chatType: 'p2p', botName: 'TestBot' }
      },
      oc_b: {
        orcaChatId: 'chat-old',
        updatedAt: 2,
        scope: { chatType: 'group', botName: 'TestBot' }
      }
    }
  })
  try {
    const [first, second] = (await Promise.all([
      rawRequest(host, 'mapping.rebind', { key: 'oc_a', targetChatId: 'chat-target' }),
      rawRequest(host, 'mapping.rebind', { key: 'oc_b', targetChatId: 'chat-target' })
    ])) as Array<{ ok: boolean; error?: string }>
    const results = [first, second]
    assert.equal(results.filter((result) => result.ok).length, 1)
    const failed = results.find((result) => !result.ok)!
    assert.match(failed.error ?? '', /已绑定到其它飞书会话/)
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    const targets = [stored.oc_a!.orcaChatId, stored.oc_b!.orcaChatId]
    assert.equal(targets.filter((target) => target === 'chat-target').length, 1)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B1 resetting a binding releases its Orca chat so another binding can rebind to it', async () => {
  const { worker, host } = await mappingWorker({
    mappings: {
      oc_a: {
        orcaChatId: 'chat-target',
        updatedAt: 1,
        scope: { chatType: 'p2p', botName: 'TestBot' }
      },
      oc_b: {
        orcaChatId: 'chat-old',
        updatedAt: 2,
        scope: { chatType: 'group', botName: 'TestBot' }
      }
    }
  })
  try {
    const reset = (await worker.request('mapping.reset', { key: 'oc_a' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(reset.ok, true, reset.error)
    const rebound = (await worker.request('mapping.rebind', {
      key: 'oc_b',
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string; session?: { orcaChatId?: string; busy?: boolean } }
    assert.equal(rebound.ok, true, rebound.error)
    assert.equal(rebound.session?.orcaChatId, 'chat-target')
    assert.equal(rebound.session?.busy, false)
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_b!.orcaChatId, 'chat-target')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B1 mapping.sessions marks targets already occupied by another binding', async () => {
  const { worker } = await mappingWorker({
    mappings: {
      oc_dm: {
        orcaChatId: 'chat-open',
        updatedAt: 3,
        scope: { chatType: 'p2p', botName: 'TestBot' }
      },
      oc_other: {
        orcaChatId: 'chat-target',
        updatedAt: 2,
        scope: { chatType: 'group', botName: 'TestBot' }
      }
    }
  })
  try {
    const result = (await worker.request('mapping.sessions', { key: 'oc_dm' })) as {
      ok: boolean
      chats: Array<{ id: string; occupied?: boolean }>
    }
    assert.equal(result.ok, true)
    const byId = new Map(result.chats.map((chat) => [chat.id, chat]))
    assert.equal(byId.get('chat-target')?.occupied, true)
    assert.equal(byId.get('chat-open')?.occupied, undefined, 'the current binding is never occupied for itself')
    assert.equal(byId.get('chat-old')?.occupied, undefined)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('U1 a removed Bot or empty primary can still reset a mapping but cannot rebind it', async () => {
  const goneKey = 'oc_dm\u0000GoneBot'
  const { worker, host } = await mappingWorker({
    mappings: {
      [goneKey]: {
        orcaChatId: 'chat-open',
        updatedAt: 1,
        scope: { chatType: 'p2p', botName: 'GoneBot' }
      },
      oc_dm: {
        orcaChatId: 'chat-old',
        updatedAt: 2,
        scope: { chatType: 'p2p', botName: 'TestBot' }
      },
      oc_keep: {
        orcaChatId: 'chat-target',
        updatedAt: 3,
        scope: { chatType: 'p2p', botName: 'TestBot' }
      }
    }
  })
  try {
    const rebindGone = (await worker.request('mapping.rebind', {
      key: goneKey,
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string }
    assert.equal(rebindGone.ok, false)
    assert.match(rebindGone.error ?? '', /已不在当前应用配置中/)
    const resetGone = (await worker.request('mapping.reset', { key: goneKey })) as {
      ok: boolean
      error?: string
    }
    assert.equal(resetGone.ok, true, resetGone.error)
    const saved = (await worker.request('config.save', {
      appId: 'cli_mapping',
      botName: '',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, true, saved.error)
    const rebindEmpty = (await worker.request('mapping.rebind', {
      key: 'oc_keep',
      targetChatId: 'chat-old'
    })) as { ok: boolean; error?: string }
    assert.equal(rebindEmpty.ok, false)
    assert.match(rebindEmpty.error ?? '', /没有目标 Bot/)
    const resetPrimary = (await worker.request('mapping.reset', { key: 'oc_dm' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(resetPrimary.ok, true, resetPrimary.error)
    const resetKeep = (await worker.request('mapping.reset', { key: 'oc_keep' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(resetKeep.ok, true, resetKeep.error)
    const stored = host.data().storage.mappings as Record<string, unknown>
    assert.equal(stored[goneKey], undefined)
    assert.equal(stored.oc_dm, undefined)
    assert.equal(stored.oc_keep, undefined)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('S3 listMappings and rebindMapping sanitize ANSI, newline, control, bidi and long titles', async () => {
  const evilTitle = `\u001b[31mEvil\u0007\n‮Title\r ${'x'.repeat(120)}`
  const cli = mappingCli([
    { id: 'chat-bad', title: evilTitle, lastActivityAt: 3, closed: false },
    { id: 'chat-free', title: evilTitle, lastActivityAt: 4, closed: false },
    { id: 'chat-good', title: 'Good title', lastActivityAt: 2, closed: false }
  ])
  const { worker } = await mappingWorker(
    {
      mappings: {
        oc_a: {
          orcaChatId: 'chat-bad',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        },
        oc_b: {
          orcaChatId: 'chat-good',
          updatedAt: 2,
          scope: { chatType: 'group', botName: 'TestBot' }
        }
      }
    },
    cli
  )
  const assertSanitized = (title: string): void => {
    for (const forbidden of ['\u001b', '\u0007', '\n', '\r', '‮']) {
      assert.equal(title.includes(forbidden), false, `title must not contain ${JSON.stringify(forbidden)}`)
    }
    assert.ok(title.length <= 81, `title must be bounded, got ${title.length}`)
    assert.match(title, /^Evil/)
  }
  try {
    const listed = (await worker.request('mappings.list')) as {
      ok: boolean
      sessions: Array<{ key: string; orcaChatTitle?: string }>
    }
    assert.equal(listed.ok, true)
    const listedTitle = listed.sessions.find((row) => row.key === 'oc_a')?.orcaChatTitle
    assert.ok(listedTitle)
    assertSanitized(listedTitle!)

    const rebound = (await worker.request('mapping.rebind', {
      key: 'oc_b',
      targetChatId: 'chat-free'
    })) as { ok: boolean; error?: string; session?: { orcaChatTitle?: string } }
    assert.equal(rebound.ok, true, rebound.error)
    assert.ok(rebound.session?.orcaChatTitle)
    assertSanitized(rebound.session!.orcaChatTitle!)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('S2 reserved prototype keys are rejected by mapping RPCs without touching storage', async () => {
  const rawTable = JSON.parse(
    '{"__proto__":{"orcaChatId":"evil","updatedAt":1},"constructor":{"orcaChatId":"evil2","updatedAt":1},"oc_dm":{"orcaChatId":"chat-open","updatedAt":2,"scope":{"chatType":"p2p","botName":"TestBot"}}}'
  ) as Record<string, unknown>
  const { worker, host } = await mappingWorker({ mappings: rawTable })
  try {
    const listed = (await worker.request('mappings.list')) as {
      ok: boolean
      sessions: Array<{ key: string }>
    }
    assert.equal(listed.ok, true)
    assert.deepEqual(listed.sessions.map((row) => row.key), ['oc_dm'])
    for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const rebind = (await worker.request('mapping.rebind', {
        key,
        targetChatId: 'chat-target'
      })) as { ok: boolean; error?: string }
      assert.equal(rebind.ok, false)
      assert.equal(rebind.error, '会话映射无效。')
      const reset = (await worker.request('mapping.reset', { key })) as {
        ok: boolean
        error?: string
      }
      assert.equal(reset.ok, false)
      assert.equal(reset.error, '会话映射无效。')
      const candidates = (await worker.request('mapping.sessions', { key })) as {
        ok: boolean
        error?: string
        chats: unknown[]
      }
      assert.equal(candidates.ok, false)
      assert.equal(candidates.error, '会话映射无效。')
      assert.deepEqual(candidates.chats, [])
    }
    const stored = host.data().storage.mappings as Record<string, unknown>
    assert.equal(Object.hasOwn(stored, 'oc_dm'), true)
    assert.deepEqual(stored.oc_dm, {
      orcaChatId: 'chat-open',
      updatedAt: 2,
      scope: { chatType: 'p2p', botName: 'TestBot' }
    })
    assert.equal(Object.prototype.hasOwnProperty.call(Object.prototype, 'orcaChatId'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B3 a queued message is rejected when its actual re-keyed binding gate is already held', async () => {
  const firstHandoffEntered = deferred()
  const releaseFirstHandoff = deferred()
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const chats = [
    { id: 'chat-a', title: 'A', lastActivityAt: 1, closed: false },
    { id: 'chat-main', title: 'Main', lastActivityAt: 2, closed: false },
    { id: 'chat-route', title: 'Route', lastActivityAt: 3, closed: false },
    { id: 'chat-target', title: 'Target', lastActivityAt: 4, closed: false }
  ]
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return chats.map((chat) => ({ ...chat }))
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
      if (handoffs.length === 1) {
        firstHandoffEntered.resolve()
        await releaseFirstHandoff.promise
      }
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        'oc_dm_1\u0000BotA': {
          orcaChatId: 'chat-a',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'BotA' }
        },
        oc_dm_1: {
          orcaChatId: 'chat-main',
          updatedAt: 2,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        },
        'oc_dm_1\u0000RouteB': {
          orcaChatId: 'chat-route',
          updatedAt: 3,
          scope: { chatType: 'p2p', botName: 'RouteB' }
        }
      }
    },
    cli,
    channel,
    config: { routableBots: ['BotA', 'RouteB'] },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  let releaseFirst = releaseFirstHandoff.resolve
  let releaseWrite = (): void => {}
  try {
    channel.emit('message', {
      ...dmEvent('m-bota-block', 'oc_dm_1'),
      content: '/BotA block'
    })
    await firstHandoffEntered.promise
    const storage = takeoverStorage(host, 'mappings')
    releaseWrite = storage.releaseWrite
    const rebinding = rawRequest(host, 'mapping.rebind', {
      key: 'oc_dm_1',
      targetChatId: 'chat-target'
    })
    await storage.writeEntered
    channel.emit('message', {
      ...dmEvent('m-queued-gate', 'oc_dm_1'),
      content: '/RouteB queued'
    })
    const saved = (await rawRequest(host, 'config.save', {
      appId: 'cli_mapping_bridge',
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      routableBots: ['BotA'],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, true, saved.error)
    releaseFirst()
    const switchingText = (record: FakeChannelRecord): boolean =>
      String(record.input.text ?? record.input.markdown ?? '').includes('绑定正在切换')
    await flushUntil(() => channel.sent.some(switchingText))
    assert.ok(channel.sent.some(switchingText), 'the queued message must be rejected by the actual-key gate')
    assert.equal(handoffs.length, 1, 'the rejected message must not send a handoff')
    releaseWrite()
    const rebound = (await rebinding) as { ok: boolean; error?: string }
    assert.equal(rebound.ok, true, rebound.error)
    const final = storage.store.get('mappings') as Record<string, Record<string, unknown>>
    assert.equal(final.oc_dm_1!.orcaChatId, 'chat-target')
    assert.equal(final['oc_dm_1\u0000RouteB']!.orcaChatId, 'chat-route')
  } finally {
    releaseFirst()
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B3 /new queued before a hot bot removal cannot bypass the primary switch gate', async () => {
  const firstHandoffEntered = deferred()
  const releaseFirstHandoff = deferred()
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const chats = [
    { id: 'chat-a', title: 'A', lastActivityAt: 1, closed: false },
    { id: 'chat-open', title: 'Open', lastActivityAt: 2, closed: false },
    { id: 'chat-route', title: 'Route', lastActivityAt: 3, closed: false },
    { id: 'chat-target', title: 'Target', lastActivityAt: 4, closed: false }
  ]
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return chats.map((chat) => ({ ...chat }))
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
      if (handoffs.length === 1) {
        firstHandoffEntered.resolve()
        await releaseFirstHandoff.promise
      }
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        'oc_dm_1\u0000BotA': {
          orcaChatId: 'chat-a',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'BotA' }
        },
        oc_dm_1: {
          orcaChatId: 'chat-open',
          updatedAt: 2,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        },
        'oc_dm_1\u0000RouteB': {
          orcaChatId: 'chat-route',
          updatedAt: 3,
          scope: { chatType: 'p2p', botName: 'RouteB' }
        }
      }
    },
    cli,
    channel,
    config: { routableBots: ['BotA', 'RouteB'] },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  let releaseFirst = releaseFirstHandoff.resolve
  let releaseWrite = (): void => {}
  try {
    const storage = takeoverStorage(host, 'mappings')
    releaseWrite = storage.releaseWrite
    channel.emit('message', {
      ...dmEvent('m-bota-first', 'oc_dm_1'),
      content: '/BotA first'
    })
    await firstHandoffEntered.promise
    channel.emit('message', {
      ...dmEvent('m-new-queued', 'oc_dm_1'),
      content: '/new RouteB'
    })
    const saved = (await rawRequest(host, 'config.save', {
      appId: 'cli_mapping_bridge',
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      routableBots: ['BotA'],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, true, saved.error)
    const rebinding = rawRequest(host, 'mapping.rebind', {
      key: 'oc_dm_1',
      targetChatId: 'chat-target'
    })
    await storage.writeEntered
    releaseFirst()
    const switchingText = (record: FakeChannelRecord): boolean =>
      String(record.input.text ?? record.input.markdown ?? '').includes('绑定正在切换')
    await flushUntil(() => channel.sent.some(switchingText))
    assert.ok(channel.sent.some(switchingText), '/new must be rejected while the key is switching')
    releaseWrite()
    const rebound = (await rebinding) as { ok: boolean; error?: string }
    assert.equal(rebound.ok, true, rebound.error)
    const final = storage.store.get('mappings') as Record<string, Record<string, unknown>>
    assert.equal(final.oc_dm_1!.orcaChatId, 'chat-target', '/new must not delete the rebind result')
    assert.equal(final['oc_dm_1\u0000RouteB']!.orcaChatId, 'chat-route')
    assert.equal(handoffs.length, 1)
  } finally {
    releaseFirst()
    releaseWrite()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B3 a queued /RouteB message re-keys to the primary after a hot config removal and protects it', async () => {
  const firstHandoffEntered = deferred()
  const releaseFirstHandoff = deferred()
  const secondHandoffEntered = deferred()
  const releaseSecondHandoff = deferred()
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const chats = [
    { id: 'chat-main', title: 'Main', lastActivityAt: 1, closed: false },
    { id: 'chat-route', title: 'Route', lastActivityAt: 2, closed: false },
    { id: 'chat-a', title: 'A', lastActivityAt: 3, closed: false },
    { id: 'chat-target', title: 'Target', lastActivityAt: 4, closed: false }
  ]
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return chats.map((chat) => ({ ...chat }))
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
      if (handoffs.length === 1) {
        firstHandoffEntered.resolve()
        await releaseFirstHandoff.promise
      } else if (handoffs.length === 2) {
        secondHandoffEntered.resolve()
        await releaseSecondHandoff.promise
      }
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm_1: {
          orcaChatId: 'chat-main',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        },
        'oc_dm_1\u0000RouteB': {
          orcaChatId: 'chat-route',
          updatedAt: 2,
          scope: { chatType: 'p2p', botName: 'RouteB' }
        }
      }
    },
    cli,
    channel,
    config: { routableBots: ['RouteB'], asyncPushEnabled: false },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  let releaseFirst = releaseFirstHandoff.resolve
  let releaseSecond = releaseSecondHandoff.resolve
  try {
    channel.emit('message', dmEvent('m-first', 'oc_dm_1'))
    await firstHandoffEntered.promise
    channel.emit('message', {
      ...dmEvent('m-queued-route', 'oc_dm_1'),
      content: '/RouteB queued'
    })
    const saved = (await rawRequest(host, 'config.save', {
      appId: 'cli_mapping_bridge',
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      routableBots: [],
      asyncPushEnabled: false,
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, true, saved.error)
    releaseFirst()
    await secondHandoffEntered.promise
    assert.equal(handoffs.length, 2)
    assert.equal(handoffs[1]!.chat, 'chat-main', 're-keyed message must use the primary mapping')
    assert.equal(handoffs[1]!.body.includes('/RouteB queued'), true)

    const during = (await rawRequest(host, 'mappings.list')) as {
      sessions: Array<{ key: string; busy: boolean }>
    }
    assert.equal(during.sessions.find((row) => row.key === 'oc_dm_1')?.busy, true)
    assert.equal(during.sessions.find((row) => row.key === 'oc_dm_1\u0000RouteB')?.busy, false)
    const rebind = (await rawRequest(host, 'mapping.rebind', {
      key: 'oc_dm_1',
      targetChatId: 'chat-target'
    })) as { ok: boolean; error?: string }
    assert.equal(rebind.ok, false)
    assert.match(rebind.error ?? '', /暂不能切换绑定/)
    const reset = (await rawRequest(host, 'mapping.reset', { key: 'oc_dm_1' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(reset.ok, false)
    assert.match(reset.error ?? '', /暂不能切换绑定/)

    releaseSecond()
    let after: { sessions: Array<{ key: string; busy: boolean; orcaChatId: string }> } = {
      sessions: []
    }
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await flushAsyncWork()
      after = (await rawRequest(host, 'mappings.list')) as typeof after
      if (after.sessions.length > 0 && after.sessions.every((row) => row.busy === false)) break
    }
    assert.equal(after.sessions.every((row) => row.busy === false), true)
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_dm_1!.orcaChatId, 'chat-main')
    assert.equal(stored['oc_dm_1\u0000RouteB']!.orcaChatId, 'chat-route')
  } finally {
    releaseFirst()
    releaseSecond()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('B3 a queued group message re-keys to its topic after groupThreadMode is switched on', async () => {
  const firstHandoffEntered = deferred()
  const releaseFirstHandoff = deferred()
  const secondHandoffEntered = deferred()
  const releaseSecondHandoff = deferred()
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const chats = [
    { id: 'chat-group', title: 'Group', lastActivityAt: 1, closed: false },
    { id: 'chat-topic', title: 'Topic', lastActivityAt: 2, closed: false }
  ]
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return chats.map((chat) => ({ ...chat }))
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
      if (handoffs.length === 1) {
        firstHandoffEntered.resolve()
        await releaseFirstHandoff.promise
      } else if (handoffs.length === 2) {
        chats.push({
          id: 'chat-topic-created',
          title: input.subject,
          lastActivityAt: 3,
          closed: false
        })
        secondHandoffEntered.resolve()
        await releaseSecondHandoff.promise
      }
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_group: {
          orcaChatId: 'chat-group',
          updatedAt: 1,
          scope: { chatType: 'group', botName: 'TestBot' }
        },
        'oc_group\u0000thread:om_root_t': {
          orcaChatId: 'chat-topic',
          updatedAt: 2,
          scope: { chatType: 'group', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupThreadMode: false,
      asyncPushEnabled: false
    },
    bridgeOptions: { replyTimeoutMs: 0, newChatTimeoutMs: 100, newChatPollMs: 1 }
  })
  const groupEvent = (
    messageId: string,
    extra: Record<string, unknown> = {}
  ): Record<string, unknown> => ({
    messageId,
    chatId: 'oc_group',
    chatType: 'group',
    senderId: 'ou_user',
    senderName: 'Owner',
    senderType: 'user',
    rawContentType: 'text',
    content: 'hello group',
    mentionedBot: true,
    createTime: Date.now(),
    ...extra
  })
  let releaseFirst = releaseFirstHandoff.resolve
  let releaseSecond = releaseSecondHandoff.resolve
  try {
    channel.emit('message', groupEvent('g-first'))
    await firstHandoffEntered.promise
    channel.emit('message', groupEvent('g-second', { rootId: 'om_root_t', content: 'second topic' }))
    const saved = (await rawRequest(host, 'config.save', {
      appId: 'cli_mapping_bridge',
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupThreadMode: true,
      asyncPushEnabled: false,
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, true, saved.error)
    releaseFirst()
    await secondHandoffEntered.promise
    assert.equal(handoffs.length, 2)
    assert.equal(handoffs[1]!.chat, 'chat-topic', 're-keyed group turn must use its topic mapping')
    const topicKey = 'oc_group\u0000thread:om_root_t'
    const during = (await rawRequest(host, 'mappings.list')) as {
      sessions: Array<{ key: string; busy: boolean }>
    }
    assert.equal(during.sessions.find((row) => row.key === topicKey)?.busy, true)
    assert.equal(during.sessions.find((row) => row.key === 'oc_group')?.busy, false)
    const rebind = (await rawRequest(host, 'mapping.rebind', {
      key: topicKey,
      targetChatId: 'chat-topic-created'
    })) as { ok: boolean; error?: string }
    assert.equal(rebind.ok, false)
    assert.match(rebind.error ?? '', /暂不能切换绑定/)
    releaseSecond()
    let after: { sessions: Array<{ key: string; busy: boolean }> } = { sessions: [] }
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await flushAsyncWork()
      after = (await rawRequest(host, 'mappings.list')) as typeof after
      if (after.sessions.length > 0 && after.sessions.every((row) => row.busy === false)) break
    }
    assert.equal(after.sessions.every((row) => row.busy === false), true)
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_group!.orcaChatId, 'chat-group')
    assert.equal(stored[topicKey]!.orcaChatId, 'chat-topic')
  } finally {
    releaseFirst()
    releaseSecond()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('R4 ordinary discovery conflicting with production mapping.rebind fails cleanly without duplicate target', async () => {
  const discoveryEntered = deferred()
  const releaseDiscovery = deferred()
  const chats: Array<{ id: string; title: string; lastActivityAt: number; closed: boolean }> = [
    { id: 'chat-old', title: 'Old', lastActivityAt: 1, closed: false }
  ]
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  let listCalls = 0
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      listCalls += 1
      if (listCalls === 2) {
        discoveryEntered.resolve()
        await releaseDiscovery.promise
      }
      return chats.map((chat) => ({ ...chat }))
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
      if (input.chat === 'new') {
        chats.push({
          id: 'chat-new',
          title: `plugin:feishu-bridge: ${input.subject}`,
          lastActivityAt: 2,
          closed: false
        })
      }
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_b: {
          orcaChatId: 'chat-old',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: { asyncPushEnabled: false },
    bridgeOptions: { replyTimeoutMs: 0, newChatTimeoutMs: 100, newChatPollMs: 1 }
  })
  try {
    channel.emit('message', dmEvent('m-ordinary-conflict', 'oc_a'))
    await discoveryEntered.promise
    const rebound = (await rawRequest(host, 'mapping.rebind', {
      key: 'oc_b',
      targetChatId: 'chat-new'
    })) as { ok: boolean; error?: string; session?: { orcaChatId?: string } }
    assert.equal(rebound.ok, true, rebound.error)
    assert.equal(rebound.session?.orcaChatId, 'chat-new')

    releaseDiscovery.resolve()
    await flushUntil(() =>
      channel.sent.some((record) => {
        const text = String(record.input.text ?? record.input.markdown ?? '')
        return text.includes('未能在 Orca 中创建 Bot 会话')
      })
    )
    const stored = host.data().storage.mappings as Record<string, Record<string, unknown>>
    assert.equal(stored.oc_a, undefined, 'the conflicting discovery must not create a mapping')
    assert.equal(stored.oc_b!.orcaChatId, 'chat-new', 'the successful rebind must stay intact')
    assert.equal(
      Object.values(stored).filter((mapping) => mapping.orcaChatId === 'chat-new').length,
      1,
      'the target must have exactly one owner'
    )
    assert.equal(handoffs.length, 1)
    assert.ok(worker.logs.some((line) => line.includes('已放弃写入映射')))
  } finally {
    releaseDiscovery.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('recalled_v1 raw event drops the matching message and keeps other messages working', async () => {
  const handoffs: string[] = []
  const cli = {
    async listBots() {
      return []
    },
    async listChats() {
      return [{ id: 'chat-open', title: 'Open', lastActivityAt: 1, closed: false }]
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input.body)
    }
  }
  const channel = fakeChannel([])
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    bridgeOptions: { replyTimeoutMs: 0, pollIntervalMs: 1 }
  })
  try {
    channel.emitRaw('im.message.recalled_v1', {
      event: { message_id: 'm-recalled', chat_id: 'oc_dm' }
    })
    await flushAsyncWork()
    channel.emit('message', dmEvent('m-recalled', 'oc_dm'))
    channel.emit('message', dmEvent('m-normal', 'oc_dm'))
    await waitFor(() => handoffs.some((body) => body.includes('[ref: m-normal]')))
    await flushAsyncWork()
    assert.equal(handoffs.some((body) => body.includes('[ref: m-recalled]')), false)
    assert.equal(handoffs.length, 1)
    assert.ok(worker.logs.some((line) => line.includes('丢弃消息：recalled')))
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a recall from a replaced channel is ignored while the current channel recall still cancels', async () => {
  const handoffs: string[] = []
  const cli = {
    async listBots() {
      return []
    },
    async listChats() {
      return [{ id: 'chat-open', title: 'Open', lastActivityAt: 1, closed: false }]
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input.body)
    }
  }
  const oldChannel = fakeChannel([])
  const newChannel = fakeChannel([])
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel: oldChannel,
    bridgeOptions: { replyTimeoutMs: 0, pollIntervalMs: 1 }
  })
  try {
    main.setRuntimeOverrides({
      channelFactory: () => newChannel.channel,
      cli: () => cli,
      bridgeOptions: { replyTimeoutMs: 0, pollIntervalMs: 1 }
    })
    const reconnected = (await worker.request('bridge.connect', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(reconnected.ok, true, reconnected.error)

    // The replaced channel's event is stale and must not touch the new bridge.
    oldChannel.emitRaw('im.message.recalled_v1', {
      event: { message_id: 'm-old-channel', chat_id: 'oc_dm' }
    })
    // The current channel's event is accepted.
    newChannel.emitRaw('im.message.recalled_v1', {
      event: { message_id: 'm-new-channel', chat_id: 'oc_dm' }
    })
    await flushAsyncWork()

    oldChannel.emit('message', dmEvent('m-old-channel', 'oc_dm'))
    newChannel.emit('message', dmEvent('m-new-channel', 'oc_dm'))
    await waitFor(() => handoffs.some((body) => body.includes('[ref: m-old-channel]')))
    await flushAsyncWork()
    assert.equal(handoffs.some((body) => body.includes('[ref: m-new-channel]')), false)
    assert.ok(worker.logs.some((line) => line.includes('丢弃消息：recalled')))
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('bridge.connect wires channel.rawClient for linked cloud document reading', async () => {
  const calls: unknown[] = []
  const handoffs: string[] = []
  const cli = {
    async listBots() {
      return []
    },
    async listChats() {
      return [{ id: 'chat-open', title: 'Open', lastActivityAt: 1, closed: false }]
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input.body)
    }
  }
  const channel = fakeChannel([])
  channel.channel.rawClient = {
    docx: {
      v1: {
        document: {
          async rawContent(payload: unknown) {
            calls.push(payload)
            return { code: 0, data: { content: 'worker doc text' } }
          }
        }
      }
    }
  }
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    bridgeOptions: { replyTimeoutMs: 0, pollIntervalMs: 1 }
  })
  try {
    channel.emit('message', {
      ...dmEvent('m-doc', 'oc_dm'),
      content: '看 https://acme.feishu.cn/docx/DocTok?from=share'
    })
    await waitFor(() => handoffs.some((body) => body.includes('[ref: m-doc]')))
    assert.deepEqual(calls, [{ path: { document_id: 'DocTok' } }])
    const body = handoffs.find((item) => item.includes('[ref: m-doc]')) ?? ''
    assert.ok(body.includes('worker doc text'))
    assert.ok(
      body.includes('<<<FEISHU_DOC source="https://acme.feishu.cn/docx/DocTok" title="">')
    )
    assert.ok(body.includes('FEISHU_DOC>>>'))
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

// ---------------------------------------------------------------------------
// v0.7.0 Phase 1: avatar sync + observability
// ---------------------------------------------------------------------------

async function waitForStatus(
  worker: Awaited<ReturnType<typeof mountWorker>>,
  predicate: (status: {
    profiles: Array<Record<string, any>>
    systemCa?: { installed: boolean; system: number; total: number }
  }) => boolean,
  timeoutMs = 2000
): Promise<{ profiles: Array<Record<string, any>>; systemCa?: { installed: boolean; system: number; total: number } }> {
  const started = Date.now()
  for (;;) {
    const status = (await worker.request('status.get')) as {
      profiles: Array<Record<string, any>>
      systemCa?: { installed: boolean; system: number; total: number }
    }
    if (predicate(status)) return status
    if (Date.now() - started > timeoutMs) {
      throw new Error(`timed out waiting for status: ${JSON.stringify(status)}`)
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 5))
  }
}

async function avatarWorker(options: {
  avatar: Record<string, unknown>
  channel?: ReturnType<typeof fakeChannel>
  cli?: ReturnType<typeof fakeCli>['cli'] | Record<string, unknown>
  config?: Record<string, unknown>
  qr?: QrOverrides
}) {
  // Overrides are captured when the worker activates, so install them first.
  if (options.qr) main.setQrRuntimeOverrides(options.qr)
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const channel = options.channel ?? fakeChannel([])
  const cli =
    options.cli ??
    fakeCli({
      uid: 'u1',
      number: 7,
      owner: { name: 'TestBot' },
      title: 'Ship?',
      status: 'needs_you',
      chat: null,
      question: null,
      version: 1,
      lastEventId: 'evt',
      updatedAt: 0
    }).cli
  main.setRuntimeOverrides({
    channelFactory: () => channel.channel,
    cli: () => cli,
    avatar: options.avatar
  })
  await worker.request('config.save', {
    appId: 'cli_avatar_test',
    enabled: true,
    botName: 'TestBot',
    dmAllowlist: ['ou_user'],
    groupsEnabled: false,
    groupAllowlist: [],
    groupSenderAllowlist: [],
    showProgress: false,
    itemCardsEnabled: true,
    replyTimeoutMinutes: 2,
    skipReconnect: true,
    ...options.config
  })
  await worker.request('secret.set', { value: 'avatar-secret-value' })
  await worker.request('bridge.connect', { profileId: 'default' })
  return { worker, host, channel, cli }
}

test('connect syncs the bot avatar, persists it once, and exposes it in status', async () => {
  const firstUri = `data:image/png;base64,${Buffer.from('first-avatar-bytes').toString('base64')}`
  const secondUri = `data:image/png;base64,${Buffer.from('second-avatar-bytes').toString('base64')}`
  let downloads = 0
  const { worker, host } = await avatarWorker({
    avatar: {
      requestBotInfo: async () => ({
        ok: true,
        avatarUrl: 'https://a.feishucdn.com/obj/avatar.png',
        botDisplayName: 'Avatar Bot'
      }),
      download: async () => {
        downloads += 1
        return {
          ok: true,
          avatarDataUri: downloads === 1 ? firstUri : secondUri,
          mime: 'image/png',
          bytes: 10
        }
      }
    }
  })
  try {
    const status = await waitForStatus(
      worker,
      (view) => view.profiles[0]?.avatarDataUri === firstUri
    )
    const profile = status.profiles[0]!
    assert.equal(profile.botDisplayName, 'Avatar Bot')
    assert.deepEqual(profile.metrics, {
      messagesToday: 0,
      activeCount: 0,
      activeBindings: 0,
      refusedCount: 0
    })
    assert.deepEqual(profile.recentTasks, [])
    assert.equal(profile.pendingItemsCount, undefined)
    // System CA merge result is counts only and present after activation.
    assert.ok(status.systemCa)
    assert.equal(typeof status.systemCa!.installed, 'boolean')
    assert.equal(typeof status.systemCa!.system, 'number')
    assert.equal(typeof status.systemCa!.total, 'number')
    assert.equal('certificates' in (status.systemCa as unknown as Record<string, unknown>), false)

    const stored = host.data().storage.avatar as Record<string, unknown>
    assert.equal(stored.dataUri, firstUri)
    assert.equal(stored.mime, 'image/png')
    assert.equal(stored.botDisplayName, 'Avatar Bot')
    assert.equal(typeof stored.fetchedAt, 'number')
    assert.ok((stored.fetchedAt as number) > 0)
    assert.equal(JSON.stringify(stored).includes('https://'), false, 'the raw avatar URL is never persisted')

    // Manual refresh replaces the cached avatar and returns the bounded data URI.
    const refreshed = (await worker.request('avatar.refresh', { profileId: 'default' })) as {
      ok: boolean
      avatarDataUri?: string
      botDisplayName?: string
      error?: string
    }
    assert.equal(refreshed.ok, true, refreshed.error)
    assert.equal(refreshed.avatarDataUri, secondUri)
    assert.equal(refreshed.botDisplayName, 'Avatar Bot')
    assert.equal((host.data().storage.avatar as Record<string, unknown>).dataUri, secondUri)
    const updated = await waitForStatus(
      worker,
      (view) => view.profiles[0]?.avatarDataUri === secondUri
    )
    assert.equal(updated.profiles[0]!.avatarDataUri, secondUri)

    // Backup export never carries the avatar cache.
    const backup = (await worker.request('backup.export')) as { ok: boolean; json?: string }
    assert.equal(backup.ok, true)
    assert.equal((backup.json ?? '').includes(secondUri), false)
    assert.equal((backup.json ?? '').includes('"avatar"'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('avatar.refresh reports missing profiles and a disconnected channel', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const disconnected = (await worker.request('avatar.refresh', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.deepEqual(disconnected, { ok: false, error: '应用未连接。' })
    const missing = (await worker.request('avatar.refresh', { profileId: 'nope' })) as {
      ok: boolean
      error?: string
    }
    assert.deepEqual(missing, { ok: false, error: '目标应用不存在。' })
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})


test('a disconnect while bot info is in flight drops the avatar refresh', async () => {
  const infoEntered = deferred()
  const infoRelease = deferred()
  let downloads = 0
  const { worker, host } = await avatarWorker({
    avatar: {
      requestBotInfo: async () => {
        infoEntered.resolve()
        await infoRelease.promise
        return { ok: true, avatarUrl: 'https://a.feishucdn.com/a.png' }
      },
      download: async () => {
        downloads += 1
        return {
          ok: true,
          avatarDataUri: 'data:image/png;base64,AAAA',
          mime: 'image/png',
          bytes: 3
        }
      }
    }
  })
  try {
    await infoEntered.promise
    await worker.request('bridge.disconnect', { profileId: 'default' })
    infoRelease.resolve()
    await flushAsyncWork()
    assert.equal(downloads, 0, 'a stale bot-info answer must not start a download')
    assert.equal(host.data().storage.avatar, undefined)
    const status = (await worker.request('status.get')) as { profiles: Array<Record<string, any>> }
    assert.equal(status.profiles[0]!.avatarDataUri, undefined)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a disconnect while the avatar download is in flight drops the cache write', async () => {
  const downloadEntered = deferred()
  const downloadRelease = deferred()
  const { worker, host, channel } = await avatarWorker({
    avatar: {
      requestBotInfo: async () => ({
        ok: true,
        avatarUrl: 'https://a.feishucdn.com/a.png',
        botDisplayName: 'Late Bot'
      }),
      download: async () => {
        downloadEntered.resolve()
        await downloadRelease.promise
        return {
          ok: true,
          avatarDataUri: 'data:image/png;base64,AAAA',
          mime: 'image/png',
          bytes: 3
        }
      }
    }
  })
  try {
    await downloadEntered.promise
    await worker.request('bridge.disconnect', { profileId: 'default' })
    downloadRelease.resolve()
    await flushAsyncWork()
    assert.equal(host.data().storage.avatar, undefined)
    const status = (await worker.request('status.get')) as { profiles: Array<Record<string, any>> }
    assert.equal(status.profiles[0]!.avatarDataUri, undefined)
    assert.equal(status.profiles[0]!.botDisplayName, undefined)
    // A manual refresh on the disconnected channel is refused without writing.
    const refused = (await worker.request('avatar.refresh', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.deepEqual(refused, { ok: false, error: '应用未连接。' })
    assert.equal(channel.sent.length, 0)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a reconnected channel triggers a fresh avatar sync', async () => {
  const firstUri = 'data:image/png;base64,AAAA'
  const secondUri = 'data:image/png;base64,BBBB'
  let downloads = 0
  const { worker, channel } = await avatarWorker({
    avatar: {
      requestBotInfo: async () => ({
        ok: true,
        avatarUrl: 'https://a.feishucdn.com/a.png',
        botDisplayName: 'Reconnect Bot'
      }),
      download: async () => {
        downloads += 1
        return {
          ok: true,
          avatarDataUri: downloads === 1 ? firstUri : secondUri,
          mime: 'image/png',
          bytes: 3
        }
      }
    }
  })
  try {
    await waitForStatus(worker, (view) => view.profiles[0]?.avatarDataUri === firstUri)
    channel.emit('reconnected', undefined)
    const status = await waitForStatus(
      worker,
      (view) => view.profiles[0]?.avatarDataUri === secondUri
    )
    assert.equal(status.profiles[0]!.avatarDataUri, secondUri)
    assert.equal(downloads, 2)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('avatar failures log one sanitized warning and logs.list/clear operate per profile', async () => {
  const { worker } = await avatarWorker({
    avatar: {
      requestBotInfo: async () => ({
        ok: true,
        avatarUrl: 'https://a.feishucdn.com/secret-path/avatar.png'
      }),
      download: async () => ({ ok: false, reason: 'http_status' })
    }
  })
  try {
    // Poll until the failed connect refresh has written its ring entry.
    let logs = { ok: false, entries: [] as Array<Record<string, any>> }
    for (let i = 0; i < 100; i += 1) {
      logs = (await worker.request('logs.list', { profileId: 'default' })) as typeof logs
      if (logs.entries.some((entry) => entry.scope === 'avatar')) break
      await new Promise<void>((resolve) => setTimeout(resolve, 5))
    }
    const avatarEntry = logs.entries.find((entry) => entry.scope === 'avatar')
    assert.ok(avatarEntry, 'expected an avatar log entry')
    assert.equal(avatarEntry!.level, 'warn')
    assert.equal(avatarEntry!.message, '头像同步失败。')
    assert.equal(avatarEntry!.profileId, 'default')
    assert.equal(typeof avatarEntry!.id, 'string')
    assert.equal(JSON.stringify(logs).includes('secret-path'), false)
    assert.equal(JSON.stringify(logs).includes('https://'), false)
    assert.equal(JSON.stringify(logs).includes('avatar-secret-value'), false)

    const errors = (await worker.request('logs.list', { profileId: 'default', level: 'error' })) as {
      ok: boolean
      entries: unknown[]
    }
    assert.equal(errors.ok, true)
    assert.deepEqual(errors.entries, [])
    const infos = (await worker.request('logs.list', { profileId: 'default', level: 'info' })) as {
      ok: boolean
      entries: Array<Record<string, any>>
    }
    assert.equal(infos.entries.some((entry) => entry.scope === 'avatar'), false)

    const missing = (await worker.request('logs.list', { profileId: 'nope' })) as {
      ok: boolean
      entries: unknown[]
      error?: string
    }
    assert.equal(missing.ok, false)
    assert.deepEqual(missing.entries, [])

    const cleared = (await worker.request('logs.clear', { profileId: 'default' })) as { ok: boolean }
    assert.equal(cleared.ok, true)
    const afterClear = (await worker.request('logs.list', { profileId: 'default' })) as {
      ok: boolean
      entries: unknown[]
    }
    assert.deepEqual(afterClear.entries, [])
    const clearMissing = (await worker.request('logs.clear', { profileId: 'nope' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(clearMissing.ok, false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('profile.delete removes the cached avatar key', async () => {
  const uri = 'data:image/png;base64,AAAA'
  const { worker, host } = await avatarWorker({
    avatar: {
      requestBotInfo: async () => ({ ok: true, avatarUrl: 'https://a.feishucdn.com/a.png' }),
      download: async () => ({ ok: true, avatarDataUri: uri, mime: 'image/png', bytes: 3 })
    }
  })
  try {
    await waitForStatus(worker, (view) => view.profiles[0]?.avatarDataUri === uri)
    assert.equal((host.data().storage.avatar as Record<string, unknown>).dataUri, uri)
    const created = (await worker.request('profile.create', { name: 'Second' })) as {
      ok: boolean
      profile: { id: string }
    }
    assert.equal(created.ok, true)
    const deleted = (await worker.request('profile.delete', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(deleted.ok, true, deleted.error)
    assert.equal(host.data().storage.avatar, undefined)
    const deletes = host.callsOf('storage.delete') as Array<{ key?: string }>
    assert.equal(deletes.some((call) => call.key === 'avatar'), true)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('bridge turns update messagesToday, activeCount, recentTasks and activeBindings', async () => {
  const replyEntered = deferred()
  const replyRelease = deferred()
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-open', title: 'Open', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
    },
    async readReply() {
      replyEntered.resolve()
      await replyRelease.promise
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: { asyncPushEnabled: false },
    bridgeOptions: { replyTimeoutMs: 30, pollIntervalMs: 5 }
  })
  try {
    const seeded = await waitForStatus(
      worker,
      (view) => view.profiles[0]?.metrics?.activeBindings === 1
    )
    await waitFor(() =>
      worker.posts.some(
        (post) =>
          post.event === 'status.changed' &&
          (post.payload as { profiles?: Array<Record<string, any>> }).profiles?.[0]?.metrics
            ?.activeBindings === 1
      )
    )
    assert.equal(seeded.profiles[0]!.metrics.messagesToday, 0)
    assert.equal(seeded.profiles[0]!.metrics.activeCount, 0)

    channel.emit('message', dmEvent('om_metric_1', 'oc_dm'))
    const running = await waitForStatus(
      worker,
      (view) => view.profiles[0]?.metrics?.activeCount === 1
    )
    await waitFor(() =>
      worker.posts.some((post) => {
        const profile = (
          post.payload as { profiles?: Array<Record<string, any>> } | undefined
        )?.profiles?.[0]
        return (
          post.event === 'status.changed' &&
          profile?.metrics?.messagesToday === 1 &&
          profile?.metrics?.activeCount === 1 &&
          profile?.recentTasks?.[0]?.status === 'running'
        )
      })
    )
    const runningTask = running.profiles[0]!.recentTasks[0]!
    assert.equal(runningTask.id, 'om_metric_1')
    assert.equal(runningTask.scope, 'dm')
    assert.equal(runningTask.botName, 'TestBot')
    assert.equal(runningTask.commandKind, 'message')
    assert.equal(runningTask.status, 'running')
    assert.equal(typeof runningTask.durationMs, 'number')
    assert.equal(running.profiles[0]!.metrics.messagesToday, 1)

    replyRelease.resolve()
    const timedOut = await waitForStatus(
      worker,
      (view) => view.profiles[0]?.recentTasks?.[0]?.status === 'timeout'
    )
    await waitFor(() =>
      worker.posts.some((post) => {
        const profile = (
          post.payload as { profiles?: Array<Record<string, any>> } | undefined
        )?.profiles?.[0]
        return (
          post.event === 'status.changed' &&
          profile?.recentTasks?.[0]?.status === 'timeout' &&
          profile?.metrics?.activeCount === 0
        )
      })
    )
    assert.equal(timedOut.profiles[0]!.metrics.activeCount, 0)
    assert.equal(timedOut.profiles[0]!.metrics.messagesToday, 1)
    assert.equal(timedOut.profiles[0]!.metrics.activeBindings, 1)
    assert.equal(timedOut.profiles[0]!.recentTasks[0]!.durationMs >= 0, true)
    assert.equal(handoffs.length, 1)
    assert.equal(JSON.stringify(timedOut.profiles[0]!.recentTasks).includes('hello'), false)

    // A zero-token command is recorded as a finished command task and never
    // counts as an active foreground turn.
    const commandEvent = { ...dmEvent('om_metric_2', 'oc_group_help'), content: '/help' }
    channel.emit('message', commandEvent)
    const command = await waitForStatus(
      worker,
      (view) =>
        view.profiles[0]?.recentTasks?.[0]?.id === 'om_metric_2' &&
        view.profiles[0]?.recentTasks?.[0]?.status === 'done'
    )
    await waitFor(() =>
      worker.posts.some((post) => {
        const profile = (
          post.payload as { profiles?: Array<Record<string, any>> } | undefined
        )?.profiles?.[0]
        return (
          post.event === 'status.changed' &&
          profile?.recentTasks?.[0]?.id === 'om_metric_2' &&
          profile?.recentTasks?.[0]?.status === 'done' &&
          profile?.metrics?.messagesToday === 2
        )
      })
    )
    assert.equal(command.profiles[0]!.recentTasks[0]!.commandKind, '/help')
    assert.equal(command.profiles[0]!.recentTasks[0]!.status, 'done')
    assert.equal(command.profiles[0]!.metrics.messagesToday, 2)
    assert.equal(command.profiles[0]!.metrics.activeCount, 0)
    assert.equal(command.profiles[0]!.recentTasks[0]!.scope, 'dm')

    // Removing the binding refreshes the cached count and pushes status.
    const reset = (await worker.request('mapping.reset', {
      profileId: 'default',
      key: 'oc_dm'
    })) as { ok: boolean; error?: string }
    assert.equal(reset.ok, true, reset.error)
    await waitFor(() =>
      worker.posts.some(
        (post) =>
          post.event === 'status.changed' &&
          (post.payload as { profiles?: Array<Record<string, any>> }).profiles?.[0]?.metrics
            ?.activeBindings === 0
      )
    )
  } finally {
    replyRelease.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('item scans push pendingItemsCount and clear it when item cards are disabled or disconnected', async () => {
  const row = {
    uid: 'u1',
    number: 9,
    owner: { name: 'TestBot' },
    title: 'Ship?',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt-9',
    updatedAt: 1
  }
  const channel = fakeChannel([])
  const cli = fakeCli(row)
  const { worker } = await connectedWorker({ channel, cli })
  const baseConfig = {
    profileId: 'default',
    appId: 'cli_worker_test',
    enabled: true,
    botName: 'TestBot',
    dmAllowlist: ['ou_user'],
    groupsEnabled: false,
    groupAllowlist: [],
    groupSenderAllowlist: [],
    showProgress: false,
    replyTimeoutMinutes: 2,
    skipReconnect: true
  }
  try {
    await main.pollItemsOnceForTest()
    await waitFor(() =>
      worker.posts.some(
        (post) =>
          post.event === 'status.changed' &&
          (post.payload as { profiles?: Array<Record<string, any>> }).profiles?.[0]
            ?.pendingItemsCount === 1
      )
    )

    // Turning item cards off drops the stale count on the next scan.
    const disabled = (await worker.request('config.save', {
      ...baseConfig,
      itemCardsEnabled: false
    })) as { ok: boolean; error?: string }
    assert.equal(disabled.ok, true, disabled.error)
    await main.pollItemsOnceForTest()
    const afterDisable = (await worker.request('status.get')) as {
      profiles: Array<Record<string, any>>
    }
    assert.equal(afterDisable.profiles[0]!.pendingItemsCount, undefined)
    const lastDisabled = worker.posts
      .filter((post) => post.event === 'status.changed')
      .at(-1)!.payload as { profiles: Array<Record<string, any>> }
    assert.equal('pendingItemsCount' in lastDisabled.profiles[0]!, false)

    // Re-enabling publishes the count again; disconnecting clears it.
    const enabled = (await worker.request('config.save', {
      ...baseConfig,
      itemCardsEnabled: true
    })) as { ok: boolean; error?: string }
    assert.equal(enabled.ok, true, enabled.error)
    await main.pollItemsOnceForTest()
    const afterEnable = (await worker.request('status.get')) as {
      profiles: Array<Record<string, any>>
    }
    assert.equal(afterEnable.profiles[0]!.pendingItemsCount, 1)
    const disconnected = (await worker.request('bridge.disconnect', {
      profileId: 'default'
    })) as { ok: boolean; error?: string }
    assert.equal(disconnected.ok, true, disconnected.error)
    const afterDisconnect = (await worker.request('status.get')) as {
      profiles: Array<Record<string, any>>
    }
    assert.equal(afterDisconnect.profiles[0]!.pendingItemsCount, undefined)
    const lastDisconnected = worker.posts
      .filter((post) => post.event === 'status.changed')
      .at(-1)!.payload as { profiles: Array<Record<string, any>> }
    assert.equal('pendingItemsCount' in lastDisconnected.profiles[0]!, false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('rebinding appId or domain clears the cached avatar and bot display name', async () => {
  const uri = 'data:image/png;base64,AAAA'
  const { worker, host } = await avatarWorker({
    avatar: {
      requestBotInfo: async () => ({
        ok: true,
        avatarUrl: 'https://a.feishucdn.com/a.png',
        botDisplayName: 'Old Bot'
      }),
      download: async () => ({ ok: true, avatarDataUri: uri, mime: 'image/png', bytes: 3 })
    }
  })
  const baseConfig = {
    profileId: 'default',
    appId: 'cli_rebound',
    domain: 'feishu' as const,
    enabled: true,
    botName: 'TestBot',
    dmAllowlist: ['ou_user'],
    groupsEnabled: false,
    groupAllowlist: [],
    groupSenderAllowlist: [],
    showProgress: false,
    itemCardsEnabled: true,
    replyTimeoutMinutes: 2,
    skipReconnect: true
  }
  try {
    await waitForStatus(worker, (view) => view.profiles[0]?.avatarDataUri === uri)
    assert.equal((host.data().storage.avatar as Record<string, unknown>).dataUri, uri)

    const saved = (await worker.request('config.save', baseConfig)) as {
      ok: boolean
      error?: string
    }
    assert.equal(saved.ok, true, saved.error)
    const cleared = await waitForStatus(
      worker,
      (view) =>
        view.profiles[0]?.avatarDataUri === undefined &&
        view.profiles[0]?.botDisplayName === undefined
    )
    assert.equal(cleared.profiles[0]!.avatarDataUri, undefined)
    assert.equal(cleared.profiles[0]!.botDisplayName, undefined)
    assert.equal(host.data().storage.avatar, undefined)
    const deletes = host.callsOf('storage.delete') as Array<{ key?: string }>
    assert.equal(deletes.some((call) => call.key === 'avatar'), true)

    // A refresh under the new binding repopulates it; a domain change clears it
    // again just like an appId change.
    const refreshed = (await worker.request('avatar.refresh', {
      profileId: 'default'
    })) as { ok: boolean; error?: string }
    assert.equal(refreshed.ok, true, refreshed.error)
    assert.equal((host.data().storage.avatar as Record<string, unknown>).dataUri, uri)
    const savedDomain = (await worker.request('config.save', {
      ...baseConfig,
      domain: 'lark'
    })) as { ok: boolean; error?: string }
    assert.equal(savedDomain.ok, true, savedDomain.error)
    const clearedAgain = await waitForStatus(
      worker,
      (view) =>
        view.profiles[0]?.avatarDataUri === undefined &&
        view.profiles[0]?.botDisplayName === undefined
    )
    assert.equal(clearedAgain.profiles[0]!.avatarDataUri, undefined)
    assert.equal(clearedAgain.profiles[0]!.botDisplayName, undefined)
    assert.equal(host.data().storage.avatar, undefined)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('rebinding while an avatar download is in flight drops the stale result', async () => {
  const downloadEntered = deferred()
  const downloadRelease = deferred()
  const { worker, host } = await avatarWorker({
    avatar: {
      requestBotInfo: async () => ({
        ok: true,
        avatarUrl: 'https://a.feishucdn.com/a.png',
        botDisplayName: 'Late Bot'
      }),
      download: async () => {
        downloadEntered.resolve()
        await downloadRelease.promise
        return {
          ok: true,
          avatarDataUri: 'data:image/png;base64,BBBB',
          mime: 'image/png',
          bytes: 3
        }
      }
    }
  })
  try {
    await downloadEntered.promise
    const saved = (await worker.request('config.save', {
      profileId: 'default',
      appId: 'cli_rebound_inflight',
      domain: 'feishu',
      enabled: true,
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: true,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, true, saved.error)
    downloadRelease.resolve()
    await flushAsyncWork()
    assert.equal(host.data().storage.avatar, undefined)
    const status = (await worker.request('status.get')) as {
      profiles: Array<Record<string, any>>
    }
    assert.equal(status.profiles[0]!.avatarDataUri, undefined)
    assert.equal(status.profiles[0]!.botDisplayName, undefined)
  } finally {
    downloadRelease.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('QR re-authorization onto another app clears the previous avatar', async () => {
  const uri = 'data:image/png;base64,AAAA'
  const qrSecret = 'qr-rebound-secret-value'
  const { worker, host } = await avatarWorker({
    avatar: {
      requestBotInfo: async () => ({
        ok: true,
        avatarUrl: 'https://a.feishucdn.com/a.png',
        botDisplayName: 'Old Bot'
      }),
      download: async () => ({ ok: true, avatarDataUri: uri, mime: 'image/png', bytes: 3 })
    },
    qr: {
      register: async () => ({
        client_id: 'cli_qr_rebound',
        client_secret: qrSecret,
        user_info: { open_id: 'ou_scan', tenant_brand: 'feishu' }
      }),
      connect: async () => ({ ok: true })
    }
  })
  try {
    await waitForStatus(worker, (view) => view.profiles[0]?.avatarDataUri === uri)
    const started = (await worker.request('qr.start', {
      domain: 'feishu',
      profileId: 'default'
    })) as { ok: boolean; error?: string }
    assert.equal(started.ok, true, started.error)
    await waitFor(() => host.data().secrets.appSecret === qrSecret)
    const status = await waitForStatus(
      worker,
      (view) =>
        view.profiles[0]?.appId === 'cli_qr_rebound' &&
        view.profiles[0]?.avatarDataUri === undefined
    )
    assert.equal(status.profiles[0]!.avatarDataUri, undefined)
    assert.equal(status.profiles[0]!.botDisplayName, undefined)
    assert.equal(host.data().storage.avatar, undefined)
  } finally {
    main.resetRuntimeOverrides()
    main.resetQrRuntimeOverrides()
    await worker.deactivate()
  }
})

test('backup import rebinding a profile clears its cached avatar', async () => {
  const uri = 'data:image/png;base64,AAAA'
  const { worker, host } = await avatarWorker({
    avatar: {
      requestBotInfo: async () => ({
        ok: true,
        avatarUrl: 'https://a.feishucdn.com/a.png',
        botDisplayName: 'Old Bot'
      }),
      download: async () => ({ ok: true, avatarDataUri: uri, mime: 'image/png', bytes: 3 })
    }
  })
  try {
    await waitForStatus(worker, (view) => view.profiles[0]?.avatarDataUri === uri)
    const incoming = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      apps: [
        {
          id: 'default',
          name: 'Feishu App',
          enabled: false,
          appId: 'cli_import_rebound',
          domain: 'feishu',
          dmAllowlist: ['ou_user']
        }
      ]
    })
    const applied = (await worker.request('backup.import', { json: incoming })) as {
      ok: boolean
      error?: string
    }
    assert.equal(applied.ok, true, applied.error)
    const status = await waitForStatus(
      worker,
      (view) =>
        view.profiles[0]?.appId === 'cli_import_rebound' &&
        view.profiles[0]?.avatarDataUri === undefined
    )
    assert.equal(status.profiles[0]!.avatarDataUri, undefined)
    assert.equal(status.profiles[0]!.botDisplayName, undefined)
    assert.equal(host.data().storage.avatar, undefined)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('diagnostic logs stay isolated per profile and global logs never land in the first app ring', async () => {
  // Overrides are captured when the worker activates, so install them first.
  main.setQrRuntimeOverrides({
    register: async () => {
      throw { code: 'server_error', description: 'qr backend down' }
    }
  })
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const controlled = controlledChannel({ gateConnect: false, failDisconnect: true })
  const cli = fakeCli({
    uid: 'u1',
    number: 1,
    owner: { name: 'TestBot' },
    title: 'Q',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt',
    updatedAt: 0
  }).cli
  main.setRuntimeOverrides({
    channelFactory: () => controlled.channel,
    cli: () => cli
  })
  try {
    const baseConfig = {
      enabled: true,
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: true,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    }
    const savedFirst = (await worker.request('config.save', {
      ...baseConfig,
      appId: 'cli_app_one'
    })) as { ok: boolean; error?: string }
    assert.equal(savedFirst.ok, true, savedFirst.error)
    const created = (await worker.request('profile.create', { name: 'Second' })) as {
      ok: boolean
      profile: { id: string }
      error?: string
    }
    assert.equal(created.ok, true, created.error)
    const secondId = created.profile.id
    const savedSecond = (await worker.request('config.save', {
      ...baseConfig,
      profileId: secondId,
      appId: 'cli_app_two'
    })) as { ok: boolean; error?: string }
    assert.equal(savedSecond.ok, true, savedSecond.error)

    // Profile-less QR failure goes to the global ring only.
    const failed = (await worker.request('qr.start', { domain: 'feishu' })) as {
      ok: boolean
    }
    assert.equal(failed.ok, false)
    const globalLogs = (await worker.request('logs.list')) as {
      ok: boolean
      entries: Array<Record<string, any>>
    }
    assert.equal(globalLogs.ok, true)
    const qrEntry = globalLogs.entries.find((entry) => entry.scope === 'qr')
    assert.ok(qrEntry)
    assert.equal(qrEntry!.level, 'warn')
    assert.equal(qrEntry!.profileId, undefined)
    assert.match(qrEntry!.message, /二维码授权失败/)
    assert.equal(globalLogs.entries.some((entry) => entry.profileId !== undefined), false)
    const firstLogs = (await worker.request('logs.list', { profileId: 'default' })) as {
      ok: boolean
      entries: Array<Record<string, any>>
    }
    const secondLogsBefore = (await worker.request('logs.list', {
      profileId: secondId
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    assert.equal(firstLogs.entries.some((entry) => entry.scope === 'qr'), false)
    assert.equal(secondLogsBefore.entries.some((entry) => entry.scope === 'qr'), false)

    // A profile-specific failure on the second app is recorded as an error on
    // that app alone and never appears in the first app's ring or globally.
    await worker.request('secret.set', { profileId: secondId, value: 'second-secret-value' })
    const connected = (await worker.request('bridge.connect', { profileId: secondId })) as {
      ok: boolean
      error?: string
    }
    assert.equal(connected.ok, true, connected.error)
    const disconnected = (await worker.request('bridge.disconnect', {
      profileId: secondId
    })) as { ok: boolean }
    assert.equal(disconnected.ok, false)

    const secondErrors = (await worker.request('logs.list', {
      profileId: secondId,
      level: 'error'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    const bridgeError = secondErrors.entries.find((entry) => entry.scope === 'bridge')
    assert.ok(bridgeError, 'expected a bridge error in the second app ring')
    assert.equal(bridgeError!.profileId, secondId)
    assert.match(bridgeError!.message, /断开连接失败/)
    const secondWarns = (await worker.request('logs.list', {
      profileId: secondId,
      level: 'warn'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    assert.equal(secondWarns.entries.some((entry) => entry.scope === 'bridge'), false)
    const firstAfter = (await worker.request('logs.list', { profileId: 'default' })) as {
      ok: boolean
      entries: Array<Record<string, any>>
    }
    assert.equal(firstAfter.entries.some((entry) => entry.profileId === secondId), false)
    assert.equal(firstAfter.entries.some((entry) => entry.scope === 'bridge'), false)
    const globalAfter = (await worker.request('logs.list')) as {
      ok: boolean
      entries: Array<Record<string, any>>
    }
    assert.equal(globalAfter.entries.some((entry) => entry.profileId === secondId), false)
  } finally {
    main.resetRuntimeOverrides()
    main.resetQrRuntimeOverrides()
    await worker.deactivate()
  }
})

test('async watch delivery and TTL expiry push status.changed with activeCount zero', async () => {
  let noticeResolve!: () => void
  let noticePromise = new Promise<void>((resolve) => {
    noticeResolve = resolve
  })
  let handoffBody = ''
  let entries: Array<Record<string, unknown>> = []
  const state: string | null = 'done'
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffBody = input.body
    },
    async readReply() {
      return { text: null, state, entries, limited: false }
    }
  }
  const channel = fakeChannel([])
  const originalSend = channel.channel.send as (
    chatId: string,
    input: { text?: string; markdown?: string }
  ) => Promise<unknown>
  channel.channel.send = async (chatId: string, input: { text?: string; markdown?: string }) => {
    const text = input.text ?? input.markdown ?? ''
    if (text.includes('后台运行')) noticeResolve()
    return originalSend(chatId, input)
  }
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm_1: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: { asyncPushEnabled: true, replyCardMode: 'classic' },
    bridgeOptions: { replyTimeoutMs: 0, asyncPollIntervalMs: 600000, asyncTtlMs: 200 }
  })
  try {
    channel.emit('message', dmEvent('m-async-watch-1', 'oc_dm_1'))
    await noticePromise
    await waitForStatus(
      worker,
      (view) =>
        view.profiles[0]?.metrics?.activeCount === 1 &&
        view.profiles[0]?.recentTasks?.[0]?.status === 'timeout'
    )
    const beforeDelivery = worker.posts.length
    entries = [
      { kind: 'message', role: 'user', text: handoffBody },
      { kind: 'message', role: 'assistant', text: 'async late answer' }
    ]
    await main.pollAsyncOnceForTest()
    await waitFor(() =>
      worker.posts.slice(beforeDelivery).some((post) => {
        if (post.event !== 'status.changed') return false
        const profile = (post.payload as { profiles?: Array<Record<string, any>> } | undefined)
          ?.profiles?.[0]
        return profile?.metrics?.activeCount === 0
      })
    )
    assert.ok(channel.sent.some((record) => JSON.stringify(record.input).includes('async late answer')))

    // A watch that never receives a reply expires by TTL and still refreshes
    // status so the panel does not stay stuck at activeCount 1.
    noticePromise = new Promise<void>((resolve) => {
      noticeResolve = resolve
    })
    channel.emit('message', dmEvent('m-async-watch-2', 'oc_dm_1'))
    await noticePromise
    await waitForStatus(
      worker,
      (view) =>
        view.profiles[0]?.metrics?.activeCount === 1 &&
        view.profiles[0]?.recentTasks?.[0]?.status === 'timeout'
    )
    await new Promise((resolve) => setTimeout(resolve, 250))
    const beforeTtl = worker.posts.length
    await main.pollAsyncOnceForTest()
    await waitFor(() =>
      worker.posts.slice(beforeTtl).some((post) => {
        if (post.event !== 'status.changed') return false
        const profile = (post.payload as { profiles?: Array<Record<string, any>> } | undefined)
          ?.profiles?.[0]
        return profile?.metrics?.activeCount === 0
      })
    )
    const warns = (await worker.request('logs.list', {
      profileId: 'default',
      level: 'warn'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    const stopped = warns.entries.find(
      (entry) => entry.scope === 'bridge' && entry.message.includes('异步回推已停止')
    )
    assert.ok(stopped, 'TTL expiry must log a bridge warning')
    assert.equal(stopped!.level, 'warn')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('logs.list level filters bridge, media and item failure logs accurately', async () => {
  let failChats = false
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      if (failChats) throw new Error('chat list unavailable')
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff() {},
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    },
    async showItem() {
      throw new Error('item lookup unavailable')
    },
    async listItems() {
      return []
    }
  }
  const channel = fakeChannel([])
  channel.channel.downloadResourceToFile = async () => {
    throw new Error('media download unavailable')
  }
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm_1: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: {
      imageTransferEnabled: true,
      fileTransferEnabled: false,
      asyncPushEnabled: false,
      replyCardMode: 'classic'
    },
    bridgeOptions: { replyTimeoutMs: 0 }
  })
  try {
    // Media download degradation is a warning.
    channel.emit('message', {
      ...dmEvent('m-level-media', 'oc_dm_1'),
      rawContentType: 'image',
      content: '',
      resources: [{ type: 'image', fileKey: 'img_level' }]
    })
    await waitFor(() => worker.logs.join('\n').includes('下载图片失败'))

    // ItemAnswerService hard failure is an error.
    channel.emit('message', {
      ...dmEvent('m-level-items', 'oc_dm_1'),
      content: '/answer 1 yes'
    })
    await waitFor(() => worker.logs.join('\n').includes('读取事项 #1 失败'))

    // Bridge hard failure is an error.
    failChats = true
    channel.emit('message', dmEvent('m-level-bridge', 'oc_dm_1'))
    await waitFor(() => worker.logs.join('\n').includes('读取 Bot 会话失败'))

    const errors = (await worker.request('logs.list', {
      profileId: 'default',
      level: 'error'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    const warns = (await worker.request('logs.list', {
      profileId: 'default',
      level: 'warn'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    assert.equal(errors.ok, true)
    assert.equal(warns.ok, true)
    assert.ok(errors.entries.every((entry) => entry.level === 'error'))
    assert.ok(warns.entries.every((entry) => entry.level === 'warn'))
    assert.ok(
      errors.entries.some(
        (entry) => entry.scope === 'bridge' && entry.message.includes('读取 Bot 会话失败')
      )
    )
    assert.ok(
      errors.entries.some(
        (entry) => entry.scope === 'items' && entry.message.includes('读取事项 #1 失败')
      )
    )
    assert.equal(
      errors.entries.some((entry) => entry.scope === 'media'),
      false,
      'media degradation must not be classified as an error'
    )
    assert.ok(
      warns.entries.some(
        (entry) => entry.scope === 'media' && entry.message.includes('下载图片失败')
      )
    )
    assert.equal(
      warns.entries.some(
        (entry) => entry.scope === 'bridge' && entry.message.includes('读取 Bot 会话失败')
      ),
      false
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('pendingItemsCount keeps its last stable value when a multi-bot scan is partial', async () => {
  const row = {
    uid: 'u1',
    number: 9,
    owner: { name: 'TestBot' },
    title: 'Ship?',
    status: 'needs_you',
    chat: null,
    question: null,
    version: 1,
    lastEventId: 'evt-9',
    updatedAt: 1
  }
  let failPrimary = false
  const listCalls: string[] = []
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return []
    },
    async listItems(bot: string) {
      listCalls.push(bot)
      if (failPrimary && bot === 'TestBot') throw new Error('bot A down')
      if (bot === 'BotB') return []
      return [row]
    },
    async showItem() {
      return {
        item: row,
        ask: {
          askEventId: 'evt-1',
          context: 'A release decision',
          prompt: 'Ship it?',
          options: [{ label: 'Yes' }],
          recommended: 0
        }
      }
    },
    async sendHandoff() {},
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker } = await connectedMappingWorker({
    storage: { mappings: {} },
    cli,
    channel,
    config: {
      botName: 'TestBot',
      routableBots: ['BotB'],
      itemCardsEnabled: true,
      dmAllowlist: ['ou_user']
    }
  })
  try {
    await main.pollItemsOnceForTest()
    const first = (await worker.request('status.get')) as {
      profiles: Array<Record<string, any>>
    }
    assert.equal(first.profiles[0]!.pendingItemsCount, 1)
    assert.deepEqual(listCalls, ['TestBot', 'BotB'])

    // The primary bot's list now fails while BotB succeeds with zero rows: a
    // partial scan must not overwrite the last stable count with an undercount.
    failPrimary = true
    const postsBefore = worker.posts.length
    await main.pollItemsOnceForTest()
    const second = (await worker.request('status.get')) as {
      profiles: Array<Record<string, any>>
    }
    assert.equal(second.profiles[0]!.pendingItemsCount, 1)
    assert.equal(listCalls.at(-1), 'BotB')
    const newPosts = worker.posts.slice(postsBefore) as Array<{
      event?: string
      payload?: { profiles?: Array<Record<string, any>> }
    }>
    assert.equal(
      newPosts.some(
        (post) =>
          post.event === 'status.changed' &&
          post.payload?.profiles?.[0]?.pendingItemsCount === 0
      ),
      false,
      'a partial multi-bot scan must not publish a zero count'
    )
    const warns = (await worker.request('logs.list', {
      profileId: 'default',
      level: 'warn'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    assert.ok(
      warns.entries.some(
        (entry) =>
          entry.scope === 'items' && entry.message.includes('读取 TestBot 的待确认事项失败')
      )
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('recall cancels an active async watch and pushes status.changed with activeCount zero', async () => {
  let noticeResolve!: () => void
  const noticePromise = new Promise<void>((resolve) => {
    noticeResolve = resolve
  })
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff() {},
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const originalSend = channel.channel.send as (
    chatId: string,
    input: { text?: string; markdown?: string }
  ) => Promise<unknown>
  channel.channel.send = async (chatId: string, input: { text?: string; markdown?: string }) => {
    const text = input.text ?? input.markdown ?? ''
    if (text.includes('后台运行')) noticeResolve()
    return originalSend(chatId, input)
  }
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: { asyncPushEnabled: true, replyCardMode: 'classic' },
    bridgeOptions: { replyTimeoutMs: 0, asyncPollIntervalMs: 600000, asyncTtlMs: 60000 }
  })
  try {
    channel.emit('message', dmEvent('m-recall-watch', 'oc_dm'))
    await noticePromise
    await waitForStatus(worker, (view) => view.profiles[0]?.metrics?.activeCount === 1)
    const beforeRecall = worker.posts.length
    channel.emitRaw('im.message.recalled_v1', {
      event: { message_id: 'm-recall-watch', chat_id: 'oc_dm' }
    })
    await waitFor(() =>
      worker.posts.slice(beforeRecall).some((post) => {
        if (post.event !== 'status.changed') return false
        const profile = (
          post.payload as { profiles?: Array<Record<string, any>> } | undefined
        )?.profiles?.[0]
        return profile?.metrics?.activeCount === 0
      })
    )
    const after = await waitForStatus(
      worker,
      (view) => view.profiles[0]?.metrics?.activeCount === 0
    )
    assert.equal(after.profiles[0]!.metrics.activeCount, 0)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('recall cancels an in-flight foreground turn and records recentTasks status cancelled', async () => {
  const replyEntered = deferred()
  const replyRelease = deferred()
  const handoffs: Array<{ bot: string; chat: string; subject: string; body: string }> = []
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-open', title: 'Open', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input)
    },
    async readReply() {
      // The pre-handoff baseline read returns immediately; only the reply poll
      // after the handoff is held open so the recall lands while the turn runs.
      if (handoffs.length === 0) {
        return { text: null, state: 'working', entries: [], limited: false }
      }
      replyEntered.resolve()
      await replyRelease.promise
      return { text: null, state: 'done', entries: [], limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: { asyncPushEnabled: false, replyCardMode: 'classic' },
    bridgeOptions: { replyTimeoutMs: 30, pollIntervalMs: 5 }
  })
  try {
    channel.emit('message', dmEvent('m-recall-fg', 'oc_dm'))
    await replyEntered.promise
    await waitForStatus(
      worker,
      (view) =>
        view.profiles[0]?.metrics?.activeCount === 1 &&
        view.profiles[0]?.recentTasks?.[0]?.status === 'running'
    )
    const beforeRecall = worker.posts.length
    channel.emitRaw('im.message.recalled_v1', {
      event: { message_id: 'm-recall-fg', chat_id: 'oc_dm' }
    })
    await waitFor(() =>
      worker.logs.some((line) => line.includes('收到消息撤回事件，已取消对应处理。'))
    )
    replyRelease.resolve()
    const after = await waitForStatus(
      worker,
      (view) =>
        view.profiles[0]?.recentTasks?.[0]?.id === 'm-recall-fg' &&
        view.profiles[0]?.recentTasks?.[0]?.status === 'cancelled' &&
        view.profiles[0]?.metrics?.activeCount === 0
    )
    await waitFor(() =>
      worker.posts.slice(beforeRecall).some((post) => {
        if (post.event !== 'status.changed') return false
        const profile = (
          post.payload as { profiles?: Array<Record<string, any>> } | undefined
        )?.profiles?.[0]
        return (
          profile?.recentTasks?.[0]?.id === 'm-recall-fg' &&
          profile?.recentTasks?.[0]?.status === 'cancelled' &&
          profile?.metrics?.activeCount === 0
        )
      })
    )
    assert.equal(after.profiles[0]!.recentTasks[0]!.status, 'cancelled')
    assert.equal(after.profiles[0]!.metrics.activeCount, 0)
    assert.equal(handoffs.length, 1)
    const infos = (await worker.request('logs.list', {
      profileId: 'default',
      level: 'info'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    assert.ok(
      infos.entries.some(
        (entry) =>
          entry.scope === 'bridge' && entry.message === '收到消息撤回事件，已取消对应处理。'
      )
    )
    const warns = (await worker.request('logs.list', {
      profileId: 'default',
      level: 'warn'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    assert.equal(
      warns.entries.some((entry) => entry.message === '收到消息撤回事件，已取消对应处理。'),
      false,
      'the generic recall log must stay at info level'
    )
  } finally {
    replyRelease.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('doc reading failures emit warn logs retrievable by logs.list level filter', async () => {
  const handoffs: string[] = []
  const cli = {
    async listBots() {
      return []
    },
    async listChats() {
      return [{ id: 'chat-open', title: 'Open', lastActivityAt: 1, closed: false }]
    },
    async readReply() {
      return { text: null, state: 'done', entries: [], limited: false }
    },
    async sendHandoff(input: { bot: string; chat: string; subject: string; body: string }) {
      handoffs.push(input.body)
    }
  }
  const channel = fakeChannel([])
  channel.channel.rawClient = {
    docx: {
      v1: {
        document: {
          async rawContent() {
            return { code: 99991679, msg: 'raw error secret body' }
          }
        }
      }
    }
  }
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm: {
          orcaChatId: 'chat-open',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: { docReadingEnabled: true },
    bridgeOptions: { replyTimeoutMs: 0, pollIntervalMs: 1 }
  })
  try {
    channel.emit('message', {
      ...dmEvent('m-doc-warn', 'oc_dm'),
      content: '看 https://acme.feishu.cn/docx/DocDenied'
    })
    await waitFor(() => handoffs.some((body) => body.includes('[ref: m-doc-warn]')))
    const warns = (await worker.request('logs.list', {
      profileId: 'default',
      level: 'warn'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    assert.equal(warns.ok, true)
    assert.ok(warns.entries.every((entry) => entry.level === 'warn'))
    assert.ok(
      warns.entries.some(
        (entry) => entry.scope === 'bridge' && entry.message === '云文档直读失败，已降级。'
      )
    )
    assert.ok(
      warns.entries.some(
        (entry) => entry.scope === 'bridge' && entry.message === '直读失败 code=99991679'
      )
    )
    const infos = (await worker.request('logs.list', {
      profileId: 'default',
      level: 'info'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    assert.equal(
      infos.entries.some((entry) => entry.message === '云文档直读失败，已降级。'),
      false
    )
    const errors = (await worker.request('logs.list', {
      profileId: 'default',
      level: 'error'
    })) as { ok: boolean; entries: Array<Record<string, any>> }
    assert.equal(
      errors.entries.some(
        (entry) => entry.message.includes('云文档直读') || entry.message.includes('直读失败')
      ),
      false
    )
    assert.equal(JSON.stringify(warns).includes('raw error secret body'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('async wait notice and reply title settings save, normalize, clear and keep omitted values', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const base = {
      profileId: 'default',
      appId: 'cli_async_copy',
      botName: 'Async Bot',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    }

    const saved = (await worker.request('config.save', {
      ...base,
      asyncWaitNoticeDm: '  私聊\r\n第一行\r第二行  ',
      asyncWaitNoticeGroup: '群\u0007提醒\n请稍候',
      asyncReplyTitleMode: 'custom',
      asyncReplyTitleCustom: '  ✅   完成\t了 {bot}  '
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, true, saved.error)

    const view = appOf(await worker.request('config.get'))
    assert.equal(view.asyncWaitNoticeDm, '私聊\n第一行\n第二行')
    assert.equal(view.asyncWaitNoticeGroup, '群提醒\n请稍候')
    assert.equal(view.asyncReplyTitleMode, 'custom')
    assert.equal(view.asyncReplyTitleCustom, '✅ 完成 了 {bot}')

    const post = worker.posts.filter((entry) => entry.event === 'config.changed').at(-1)
    assert.ok(post, 'a saved config must post config.changed')
    const posted = appOf(post.payload)
    assert.equal(posted.asyncWaitNoticeDm, '私聊\n第一行\n第二行')
    assert.equal(posted.asyncWaitNoticeGroup, '群提醒\n请稍候')
    assert.equal(posted.asyncReplyTitleMode, 'custom')
    assert.equal(posted.asyncReplyTitleCustom, '✅ 完成 了 {bot}')

    const keptSave = (await worker.request('config.save', {
      ...base,
      botName: 'Renamed'
    })) as { ok: boolean; error?: string }
    assert.equal(keptSave.ok, true, keptSave.error)
    const kept = appOf(await worker.request('config.get'))
    assert.equal(kept.botName, 'Renamed')
    assert.equal(kept.asyncWaitNoticeDm, '私聊\n第一行\n第二行', 'omitted wait notice must persist')
    assert.equal(kept.asyncWaitNoticeGroup, '群提醒\n请稍候', 'omitted group notice must persist')
    assert.equal(kept.asyncReplyTitleMode, 'custom', 'omitted title mode must persist')
    assert.equal(kept.asyncReplyTitleCustom, '✅ 完成 了 {bot}', 'omitted custom title must persist')

    const clearedSave = (await rawRequest(host, 'config.save', {
      ...base,
      asyncWaitNoticeDm: '',
      asyncWaitNoticeGroup: '',
      asyncReplyTitleMode: 'bogus',
      asyncReplyTitleCustom: ''
    })) as { ok: boolean; error?: string }
    assert.equal(clearedSave.ok, true, clearedSave.error)
    const cleared = appOf(await worker.request('config.get'))
    assert.equal(cleared.asyncWaitNoticeDm, '', 'an explicit empty string must clear the DM notice')
    assert.equal(cleared.asyncWaitNoticeGroup, '', 'an explicit empty string must clear the group notice')
    assert.equal(cleared.asyncReplyTitleMode, 'default', 'an invalid title mode falls back to default')
    assert.equal(cleared.asyncReplyTitleCustom, '', 'an explicit empty string must clear the custom title')

    const boundedSave = (await worker.request('config.save', {
      ...base,
      asyncWaitNoticeDm: 'x'.repeat(350),
      asyncWaitNoticeGroup: 'a\u0000\u0007b\nc',
      asyncReplyTitleMode: 'custom',
      asyncReplyTitleCustom: `  ${'y'.repeat(200)}  `
    })) as { ok: boolean; error?: string }
    assert.equal(boundedSave.ok, true, boundedSave.error)
    const bounded = appOf(await worker.request('config.get'))
    assert.equal(bounded.asyncWaitNoticeDm, 'x'.repeat(300))
    assert.equal(bounded.asyncWaitNoticeGroup, 'ab\nc')
    assert.equal(bounded.asyncReplyTitleMode, 'custom')
    assert.equal(bounded.asyncReplyTitleCustom, 'y'.repeat(120))

    const hostileSave = (await rawRequest(host, 'config.save', {
      ...base,
      asyncWaitNoticeDm: 42,
      asyncWaitNoticeGroup: false,
      asyncReplyTitleMode: 7,
      asyncReplyTitleCustom: ['not', 'text']
    })) as { ok: boolean; error?: string }
    assert.equal(hostileSave.ok, true, hostileSave.error)
    const hostile = appOf(await worker.request('config.get'))
    assert.equal(hostile.asyncWaitNoticeDm, '')
    assert.equal(hostile.asyncWaitNoticeGroup, '')
    assert.equal(hostile.asyncReplyTitleMode, 'default')
    assert.equal(hostile.asyncReplyTitleCustom, '')
  } finally {
    await worker.deactivate()
  }
})

test('changing only the async notice and reply title settings never reconnects the app', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  const oldChannel = controlledChannel({ gateConnect: false })
  const newChannel = controlledChannel({ gateConnect: false })
  const channels = [oldChannel, newChannel]
  let factoryCalls = 0
  main.setRuntimeOverrides({
    channelFactory: () => {
      factoryCalls += 1
      const next = channels.shift()
      if (!next) throw new Error('unexpected extra channel')
      return next.channel
    },
    cli: () =>
      fakeCli({
        uid: 'u1',
        number: 1,
        owner: { name: 'TestBot' },
        title: 'Idle',
        status: 'needs_you',
        chat: null,
        question: null,
        version: 1,
        lastEventId: 'evt-idle',
        updatedAt: 0
      }).cli
  })
  try {
    const base = {
      profileId: 'default',
      appId: 'cli_async_reconnect',
      enabled: true,
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2
    }
    await saveKeepConfig(worker, { ...base, skipReconnect: true })
    await worker.request('secret.set', { value: 'worker-secret-value' })
    const connected = (await worker.request('bridge.connect', { profileId: 'default' })) as {
      ok: boolean
      error?: string
    }
    assert.equal(connected.ok, true, connected.error)
    assert.equal(oldChannel.state.connected, true)
    assert.equal(oldChannel.state.connects, 1)
    assert.equal(factoryCalls, 1)

    const saved = (await worker.request('config.save', {
      ...base,
      asyncWaitNoticeDm: '稍候',
      asyncWaitNoticeGroup: '群稍候',
      asyncReplyTitleMode: 'custom',
      asyncReplyTitleCustom: '完成 {bot}'
    })) as { ok: boolean; error?: string }
    assert.equal(saved.ok, true, saved.error)
    await flushAsyncWork()
    await flushAsyncWork()
    assert.equal(factoryCalls, 1, 'async text settings must not reconnect')
    assert.equal(oldChannel.state.connects, 1)
    assert.equal(oldChannel.state.disconnects, 0)
    assert.equal(oldChannel.state.connected, true)

    const domainSaved = (await worker.request('config.save', {
      ...base,
      domain: 'lark',
      asyncWaitNoticeDm: '稍候',
      asyncWaitNoticeGroup: '群稍候',
      asyncReplyTitleMode: 'custom',
      asyncReplyTitleCustom: '完成 {bot}'
    })) as { ok: boolean; error?: string }
    assert.equal(domainSaved.ok, true, domainSaved.error)
    await flushUntil(() => newChannel.state.connected, 100)
    assert.equal(factoryCalls, 2, 'a domain change still reconnects')
    assert.ok(oldChannel.state.disconnects >= 1, 'the old channel must be closed')
    assert.equal(oldChannel.state.connected, false)
    assert.equal(newChannel.state.connects, 1)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('M3 two queued saves of one profile merge all four async settings', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    await saveKeepConfig(worker, {
      appId: 'cli_base',
      botName: 'Base'
    })
    const before = (await rawRequest(host, 'config.get')) as {
      apps: Array<{ id: string; revision: number }>
    }
    const revision = before.apps.find((app) => app.id === 'default')!.revision
    assert.ok(revision > 0, 'the config view must expose a real revision')

    let writes = 0
    const firstEntered = deferred()
    const releaseFirst = deferred()
    host.respond('storage.set', async () => {
      writes += 1
      if (writes === 1) {
        firstEntered.resolve()
        await releaseFirst.promise
      }
      return { ok: true }
    })

    const first = rawRequest(host, 'config.save', {
      profileId: 'default',
      appId: 'cli_base',
      botName: 'Base',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true,
      asyncWaitNoticeDm: '稍候',
      asyncWaitNoticeGroup: '',
      asyncReplyTitleMode: 'default',
      asyncReplyTitleCustom: '完成 {bot}',
      baseRevision: revision,
      clientId: 'panel-async',
      clientSeq: 1,
      changedFields: ['asyncWaitNoticeDm', 'asyncReplyTitleCustom']
    })
    await firstEntered.promise
    const second = rawRequest(host, 'config.save', {
      profileId: 'default',
      appId: 'cli_base',
      botName: 'Base',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true,
      asyncWaitNoticeDm: '',
      asyncWaitNoticeGroup: '群稍候',
      asyncReplyTitleMode: 'custom',
      asyncReplyTitleCustom: '',
      baseRevision: revision,
      clientId: 'panel-async',
      clientSeq: 2,
      changedFields: ['asyncWaitNoticeGroup', 'asyncReplyTitleMode']
    })
    releaseFirst.resolve()
    const [a, b] = (await Promise.all([first, second])) as [
      { ok: boolean; error?: string },
      { ok: boolean; error?: string }
    ]
    assert.equal(a.ok, true, a.error)
    assert.equal(b.ok, true, b.error)

    const config = (await rawRequest(host, 'config.get')) as {
      apps: Array<{
        id: string
        asyncWaitNoticeDm: string
        asyncWaitNoticeGroup: string
        asyncReplyTitleMode: string
        asyncReplyTitleCustom: string
      }>
    }
    const app = config.apps.find((candidate) => candidate.id === 'default')!
    assert.equal(app.asyncWaitNoticeDm, '稍候', 'the first queued DM notice was reverted')
    assert.equal(app.asyncWaitNoticeGroup, '群稍候', 'the second queued group notice was lost')
    assert.equal(app.asyncReplyTitleMode, 'custom', 'the second queued title mode was lost')
    assert.equal(app.asyncReplyTitleCustom, '完成 {bot}', 'the first queued custom title was reverted')
  } finally {
    await worker.deactivate()
  }
})

// ---------------------------------------------------------------------------
// v0.8.0 Phase 2: update.check, group avatars/descriptions, session previews & mapping.send
// ---------------------------------------------------------------------------

test('update.check is strictly on-demand, caches 5 minutes, honours force and never leaks raw bodies', async () => {
  let calls = 0
  let clock = 5_000_000
  const releaseResponses = [
    {
      statusCode: 200,
      body: JSON.stringify({
        tag_name: 'v0.8.0',
        html_url: 'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
        published_at: '2026-12-19T12:00:00Z'
      })
    },
    {
      statusCode: 200,
      body: JSON.stringify({
        tag_name: 'v0.9.0',
        html_url: 'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.9.0'
      })
    },
    {
      statusCode: 502,
      body: 'UPSTREAM_RAW_SECRET_PAYLOAD_SHOULD_NOT_ESCAPE'
    }
  ]

  const mockHttpsRequest = (
    _options: Record<string, unknown>,
    callback: (res: {
      statusCode?: number
      headers?: Record<string, string>
      on: (event: string, listener: (...args: unknown[]) => void) => void
      destroy?: () => void
    }) => void
  ) => {
    const spec = releaseResponses[calls] ?? releaseResponses[releaseResponses.length - 1]!
    calls += 1
    return {
      on() {
        return this
      },
      end() {
        const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
        const res = {
          statusCode: spec.statusCode,
          headers: {},
          on(event: string, listener: (...args: unknown[]) => void) {
            const list = listeners.get(event) ?? []
            list.push(listener)
            listeners.set(event, list)
          },
          destroy() {}
        }
        callback(res)
        for (const fn of listeners.get('data') ?? []) fn(Buffer.from(spec.body, 'utf8'))
        for (const fn of listeners.get('end') ?? []) fn()
      },
      destroy() {}
    }
  }

  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  main.setRuntimeOverrides({
    updateChecker: {
      readCurrentVersion: () => '0.7.1',
      request: mockHttpsRequest,
      now: () => clock
    }
  })
  try {
    // Strictly on-demand: startup must never call GitHub.
    assert.equal(calls, 0)

    const first = (await worker.request('update.check')) as {
      ok: boolean
      currentVersion: string
      latestVersion?: string
      hasUpdate: boolean
      releaseUrl?: string
      cached?: boolean
    }
    assert.equal(first.ok, true)
    assert.equal(first.currentVersion, '0.7.1')
    assert.equal(first.latestVersion, '0.8.0')
    assert.equal(first.hasUpdate, true)
    assert.equal(
      first.releaseUrl,
      'https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0'
    )
    assert.equal(first.cached, false)
    assert.equal(calls, 1)

    // Cached within 5 minutes.
    clock += 60_000
    const cached = (await worker.request('update.check')) as {
      ok: boolean
      latestVersion?: string
      cached?: boolean
    }
    assert.equal(cached.ok, true)
    assert.equal(cached.latestVersion, '0.8.0')
    assert.equal(cached.cached, true)
    assert.equal(calls, 1)

    // force: true bypasses cache.
    const forced = (await worker.request('update.check', { force: true })) as {
      ok: boolean
      latestVersion?: string
      cached?: boolean
    }
    assert.equal(forced.ok, true)
    assert.equal(forced.latestVersion, '0.9.0')
    assert.equal(forced.cached, false)
    assert.equal(calls, 2)

    // Errors are sanitized and never leak raw upstream body.
    const failed = (await worker.request('update.check', { force: true })) as {
      ok: boolean
      error?: string
    }
    assert.equal(failed.ok, false)
    assert.ok(failed.error)
    assert.equal(JSON.stringify(failed).includes('UPSTREAM_RAW_SECRET_PAYLOAD_SHOULD_NOT_ESCAPE'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('chats.list reads rawClient pages, sanitizes descriptions, guards/caches avatars and clears on disconnect/delete', async () => {
  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
  ])
  const pngUri = `data:image/png;base64,${pngBytes.toString('base64')}`
  const downloads: string[] = []
  let clock = 2_000_000

  const pages: Array<{
    code: number
    data: {
      items: Array<{ chat_id: string; name: string; avatar?: string; description?: string }>
      has_more: boolean
      page_token?: string
    }
  }> = [
    {
      code: 0,
      data: {
        items: [
          {
            chat_id: 'oc_1',
            name: 'Alpha Group',
            avatar: 'https://sf3-cn.feishucdn.com/obj/alpha.png',
            description: `\u001b[31mLine1\nLine2\u202e ${'详'.repeat(100)}`
          },
          {
            chat_id: 'oc_ssrf',
            name: 'Beta SSRF',
            avatar: 'http://127.0.0.1/evil.png',
            description: 'Safe short desc'
          }
        ],
        has_more: true,
        page_token: 'tok_2'
      }
    },
    {
      code: 0,
      data: {
        items: [
          {
            chat_id: 'oc_2',
            name: 'Gamma Group',
            avatar: 'https://p3.byteimg.com/obj/gamma.png',
            description: '   '
          }
        ],
        has_more: false
      }
    }
  ]

  const makeRawChannel = () => {
    const base = fakeChannel([])
    ;(base.channel as unknown as Record<string, unknown>).rawClient = {
      im: {
        v1: {
          chat: {
            list: async (req?: { params?: { page_token?: string } }) =>
              req?.params?.page_token === 'tok_2' ? pages[1] : pages[0]
          }
        }
      }
    }
    return base
  }

  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  main.setRuntimeOverrides({
    channelFactory: () => makeRawChannel().channel,
    cli: () => mappingCli([]).cli,
    now: () => clock,
    avatar: {
      now: () => clock,
      download: async (url: string) => {
        downloads.push(url)
        return { ok: true, avatarDataUri: pngUri, mime: 'image/png', bytes: pngBytes.length }
      }
    }
  })

  try {
    await worker.request('config.save', {
      appId: 'cli_group_avatar',
      enabled: true,
      botName: 'TestBot',
      dmAllowlist: [],
      groupsEnabled: true,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    await worker.request('secret.set', { value: 'worker-secret-value' })
    await worker.request('bridge.connect', { profileId: 'default' })

    const first = (await worker.request('chats.list', { profileId: 'default' })) as {
      ok: boolean
      chats: Array<{ id: string; name?: string; description?: string; avatarDataUri?: string }>
    }
    assert.equal(first.ok, true)
    assert.equal(first.chats.length, 3)
    const alpha = first.chats.find((c) => c.id === 'oc_1')!
    const beta = first.chats.find((c) => c.id === 'oc_ssrf')!
    const gamma = first.chats.find((c) => c.id === 'oc_2')!

    assert.equal(alpha.avatarDataUri, pngUri)
    assert.ok(alpha.description && alpha.description.length <= 80)
    assert.equal(alpha.description.includes('\n'), false)
    assert.equal(alpha.description.includes('\u202e'), false)
    assert.equal(alpha.description.includes('\u001b'), false)

    // SSRF URL is rejected before download and never leaks to panel.
    assert.equal(beta.avatarDataUri, undefined)
    assert.equal(beta.description, 'Safe short desc')
    assert.equal(gamma.avatarDataUri, pngUri)
    assert.equal(gamma.description, undefined)
    assert.equal(JSON.stringify(first).includes('https://'), false)
    assert.equal(JSON.stringify(first).includes('http://'), false)
    assert.deepEqual(downloads.sort(), [
      'https://p3.byteimg.com/obj/gamma.png',
      'https://sf3-cn.feishucdn.com/obj/alpha.png'
    ])

    // Second call uses the per-app 30-minute memory cache (no new downloads).
    const second = (await worker.request('chats.list', { profileId: 'default' })) as typeof first
    assert.equal(second.ok, true)
    assert.equal(downloads.length, 2)

    // Disconnect clears the avatar cache, so reconnecting fetches fresh avatars.
    await worker.request('bridge.disconnect', { profileId: 'default' })
    await worker.request('bridge.connect', { profileId: 'default' })
    const afterReconnect = (await worker.request('chats.list', { profileId: 'default' })) as typeof first
    assert.equal(afterReconnect.ok, true)
    assert.equal(downloads.length, 4)

    // Deleting a second profile clears its cache too.
    const created = (await worker.request('profile.create', { name: 'Second' })) as {
      ok: boolean
      profile?: { id: string }
    }
    assert.equal(created.ok, true)
    const secondId = created.profile!.id
    await worker.request('config.save', {
      profileId: secondId,
      appId: 'cli_group_avatar_2',
      enabled: true,
      botName: 'TestBot',
      dmAllowlist: [],
      groupsEnabled: true,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    await worker.request('secret.set', { profileId: secondId, value: 'worker-secret-2' })
    await worker.request('bridge.connect', { profileId: secondId })
    await worker.request('chats.list', { profileId: secondId })
    assert.equal(downloads.length, 6)
    const del = (await worker.request('profile.delete', { profileId: secondId })) as { ok: boolean }
    assert.equal(del.ok, true)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mappings.list redacts/truncates lastAsked & lastSaid and backfills missing group/topic chatName from cache', async () => {
  const storage = {
    mappings: {
      oc_dm_prev: {
        orcaChatId: 'chat-dm',
        updatedAt: 100,
        scope: { chatType: 'p2p', botName: 'TestBot' }
      },
      oc_grp_missing: {
        orcaChatId: 'chat-grp',
        updatedAt: 200,
        scope: { chatType: 'group', botName: 'TestBot' }
      },
      'oc_grp_missing\u0000thread:om_root_9': {
        orcaChatId: 'chat-topic',
        updatedAt: 300,
        scope: { chatType: 'group', botName: 'TestBot', threadKey: 'om_root_9' }
      },
      oc_grp_named: {
        orcaChatId: 'chat-named',
        updatedAt: 400,
        scope: { chatType: 'group', chatName: 'Existing Name', botName: 'TestBot' }
      }
    }
  }

  const chats = [
    {
      id: 'chat-dm',
      title: 'DM Session',
      lastActivityAt: 100,
      lastAsked: `\u001b[32mAsk with worker-secret-value\n${'问'.repeat(200)}`,
      lastSaid: `Reply with worker-secret-value \u202e ${'答'.repeat(200)}`,
      closed: false
    },
    {
      id: 'chat-grp',
      title: 'Group Session',
      lastActivityAt: 200,
      lastAsked: 'short ask',
      lastSaid: 'short answer',
      closed: false
    },
    {
      id: 'chat-topic',
      title: 'Topic Session',
      lastActivityAt: 300,
      lastAsked: null,
      lastSaid: null,
      closed: false
    },
    {
      id: 'chat-named',
      title: 'Named Session',
      lastActivityAt: 400,
      lastAsked: '   ',
      lastSaid: '',
      closed: false
    }
  ]

  const channel = fakeChannel([
    { id: 'oc_grp_missing', name: 'Backfilled Group' },
    { id: 'oc_grp_named', name: 'Other Cached Name' },
    { id: 'oc_dm_prev', name: 'Should Not Apply To DM' }
  ])
  const cli = mappingCli(chats)
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } }, storage })
  const worker = await mountWorker(main, { host })
  main.setRuntimeOverrides({
    channelFactory: () => channel.channel,
    cli: () => cli.cli
  })

  try {
    await worker.request('config.save', {
      appId: 'cli_preview_test',
      enabled: true,
      botName: 'TestBot',
      dmAllowlist: [],
      groupsEnabled: true,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    await worker.request('secret.set', { value: 'worker-secret-value' })
    await worker.request('bridge.connect', { profileId: 'default' })

    // Warm this app's group name cache via chats.list.
    const chatList = (await worker.request('chats.list')) as { ok: boolean }
    assert.equal(chatList.ok, true)

    const listed = (await worker.request('mappings.list')) as {
      ok: boolean
      sessions: Array<{
        key: string
        scope: string
        chatName?: string
        lastAsked?: string
        lastSaid?: string
      }>
    }
    assert.equal(listed.ok, true)

    const dm = listed.sessions.find((s) => s.key === 'oc_dm_prev')!
    const grp = listed.sessions.find((s) => s.key === 'oc_grp_missing')!
    const topic = listed.sessions.find((s) => s.key === 'oc_grp_missing\u0000thread:om_root_9')!
    const named = listed.sessions.find((s) => s.key === 'oc_grp_named')!

    // Previews are redacted, sanitized, and <= 160 chars.
    assert.ok(dm.lastAsked && dm.lastAsked.length <= 160)
    assert.ok(dm.lastSaid && dm.lastSaid.length <= 160)
    assert.equal(dm.lastAsked.includes('worker-secret-value'), false)
    assert.equal(dm.lastSaid.includes('worker-secret-value'), false)
    assert.equal(dm.lastAsked.includes('[已隐藏]'), true)
    assert.equal(dm.lastSaid.includes('[已隐藏]'), true)
    assert.equal(dm.lastAsked.includes('\u001b'), false)
    assert.equal(dm.lastSaid.includes('\u202e'), false)

    assert.equal(grp.lastAsked, 'short ask')
    assert.equal(grp.lastSaid, 'short answer')
    assert.equal(topic.lastAsked, undefined)
    assert.equal(named.lastAsked, undefined)

    // Backfill applies only to group/topic missing chatName; never to DM or existing chatName.
    assert.equal(dm.chatName, undefined)
    assert.equal(grp.chatName, 'Backfilled Group')
    assert.equal(topic.chatName, 'Backfilled Group')
    assert.equal(named.chatName, 'Existing Name')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send renders a long report as ordered topic cards and never replays partial sends', async () => {
  const key = 'oc_report\u0000thread:om_root'
  const channel = fakeChannel([])
  const sends: Array<{ input: unknown; options: unknown }> = []
  let failSecond = false
  Object.assign(channel.channel, {
    async send(chatId: string, input: unknown, options: unknown) {
      assert.equal(chatId, 'oc_report')
      sends.push({ input, options })
      if (failSecond && sends.length === 2) throw new Error('timeout')
      return { messageId: 'om_sent_' + sends.length }
    }
  })
  const { worker } = await connectedMappingWorker({
    storage: { mappings: { [key]: {
      orcaChatId: 'chat-topic',
      updatedAt: 200,
      scope: { chatType: 'group', botName: 'TestBot', threadKey: 'om_root' }
    } } },
    channel,
    cli: mappingCli([]).cli,
    config: { groupsEnabled: true, replyCardMode: 'smart' }
  })
  try {
    const text = Array.from({ length: 5 }, (_, i) =>
      `## Section ${i}\n\n| Check | Result |\n|---|---|\n| case-${i} | ${'pass '.repeat(85)}|`
    ).join('\n\n')
    assert.ok(text.length > 2000)
    const send = (clientRequestId: string) =>
      worker.request('mapping.send', { key, text, clientRequestId }) as Promise<ActionResult>
    assert.equal((await send('complete')).ok, true)
    assert.equal((await send('complete')).ok, true)
    assert.equal(sends.length, 2)
    for (const call of sends) {
      assert.deepEqual(call.options, { replyTo: 'om_root', replyInThread: true })
      assert.equal((call.input as { card: { schema: string } }).card.schema, '2.0')
    }
    const cards = JSON.stringify(sends.map((call) => call.input))
    assert.match(cards, /collapsible_panel/)
    for (let i = 0; i < 5; i++) assert.equal(cards.split('case-' + i).length, 2)

    sends.length = 0
    failSecond = true
    const partial = await send('partial')
    assert.equal(partial.ok, false)
    assert.match(partial.error ?? '', /部分/)
    assert.deepEqual(await send('partial'), partial)
    assert.equal(sends.length, 2)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send honors classic mode and falls back only on explicit format rejection', async () => {
  for (const mode of ['classic', 'expanded'] as const) {
    const channel = fakeChannel([])
    const attempts: string[] = []
    const { worker } = await connectedMappingWorker({
      storage: { mappings: { oc_report: {
        orcaChatId: 'chat-dm', updatedAt: 100, scope: { chatType: 'p2p', botName: 'TestBot' }
      } } },
      channel, cli: mappingCli([]).cli, config: { replyCardMode: mode }
    })
    try {
      Object.assign(channel.channel, {
        async send(_chat: string, input: object) {
          attempts.push(...Object.keys(input))
          if (!('text' in input)) {
            const msg = 'invalid card content'
            throw Object.assign(new Error(msg), {
              code: 'format_error',
              cause: { response: { status: 400, data: { code: 230001, msg } } }
            })
          }
          return { messageId: 'om_plain' }
        }
      })
      const result = await worker.request('mapping.send', { key: 'oc_report', text: '**hello**' }) as ActionResult
      assert.equal(result.ok, true)
      assert.deepEqual(attempts, mode === 'classic' ? ['markdown', 'text'] : ['card', 'markdown', 'text'])
    } finally {
      main.resetRuntimeOverrides()
      await worker.deactivate()
    }
  }
})

test('mapping.send validates ownership/connection/text, deduplicates clientRequestId, supports topic fallback and never logs message body', async () => {
  const storage = {
    mappings: {
      oc_dm_send: {
        orcaChatId: 'chat-dm',
        updatedAt: 100,
        scope: { chatType: 'p2p', botName: 'TestBot' }
      },
      'oc_grp_send\u0000thread:om_root_7': {
        orcaChatId: 'chat-topic',
        updatedAt: 200,
        scope: { chatType: 'group', chatName: 'Topic Group', botName: 'TestBot', threadKey: 'om_root_7' }
      }
    }
  }

  let clock = 9_000_000
  const sentCalls: Array<{
    chatId: string
    input: unknown
    options?: { replyTo?: string; replyInThread?: boolean }
  }> = []
  let failThreadOnce = false
  let failNextSend: Error | null = null
  let sendDelayMs = 0

  const baseChannel = fakeChannel([])
  ;(baseChannel.channel as unknown as Record<string, unknown>).send = async (
    chatId: string,
    input: unknown,
    options?: { replyTo?: string; replyInThread?: boolean }
  ) => {
    if (sendDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, sendDelayMs))
    if (failNextSend) {
      const err = failNextSend
      failNextSend = null
      throw err
    }
    if (failThreadOnce && options?.replyInThread === true) {
      failThreadOnce = false
      throw new Error('replyInThread not supported')
    }
    sentCalls.push({ chatId, input, options })
    return { messageId: `om_sent_${sentCalls.length}` }
  }

  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } }, storage })
  const worker = await mountWorker(main, { host })
  main.setRuntimeOverrides({
    channelFactory: () => baseChannel.channel,
    cli: () => mappingCli([]).cli,
    now: () => clock
  })

  try {
    await worker.request('config.save', {
      appId: 'cli_send_test',
      enabled: true,
      botName: 'TestBot',
      dmAllowlist: [],
      groupsEnabled: true,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    await worker.request('secret.set', { value: 'worker-secret-value' })

    // 1. Disconnected app is rejected.
    const offline = (await worker.request('mapping.send', {
      key: 'oc_dm_send',
      text: 'hello'
    })) as { ok: boolean; error?: string }
    assert.equal(offline.ok, false)
    assert.match(offline.error ?? '', /尚未连接/)

    await worker.request('bridge.connect', { profileId: 'default' })

    // 2. Unbound chat_id and prototype keys are strictly rejected.
    for (const badKey of ['oc_unbound_stranger', '__proto__', 'constructor', '']) {
      const denied = (await worker.request('mapping.send', {
        key: badKey,
        text: 'hello'
      })) as { ok: boolean }
      assert.equal(denied.ok, false, `expected rejected key: ${badKey}`)
    }

    // 3. Empty/control-only and >4000 UTF-16 text are rejected.
    const emptyRes = (await worker.request('mapping.send', {
      key: 'oc_dm_send',
      text: ' \u0000\u202e\uD800 '
    })) as { ok: boolean }
    assert.equal(emptyRes.ok, false)
    const tooLongRes = (await worker.request('mapping.send', {
      key: 'oc_dm_send',
      text: 'a'.repeat(4001)
    })) as { ok: boolean }
    assert.equal(tooLongRes.ok, false)
    assert.equal(sentCalls.length, 0)

    // 4. Sanitizes controls/bidi/lone surrogates while preserving newlines, and never logs body.
    const secretBody = 'UNIQUE_PANEL_BODY_TOKEN_98765'
    const dmOk = (await worker.request('mapping.send', {
      key: 'oc_dm_send',
      text: `  ${secretBody}\r\nLine2\u0007\u202e\uD800  `,
      clientRequestId: 'req-1'
    })) as { ok: boolean }
    assert.equal(dmOk.ok, true)
    assert.equal(sentCalls.length, 1)
    assert.equal(sentCalls[0]!.chatId, 'oc_dm_send')
    const dm = sentCalls[0]!.input as { card: { body: { elements: unknown[] } } }
    assert.deepEqual(dm.card.body.elements, [{ tag: 'markdown', content: `${secretBody}\nLine2` }])
    assert.equal(sentCalls[0]!.options, undefined)

    // 5. Idempotency within 60 s window; expires after 60 s.
    const dup = (await worker.request('mapping.send', {
      key: 'oc_dm_send',
      text: 'different body same request id',
      clientRequestId: 'req-1'
    })) as { ok: boolean }
    assert.equal(dup.ok, true)
    assert.equal(sentCalls.length, 1)

    clock += 60_001
    const afterTtl = (await worker.request('mapping.send', {
      key: 'oc_dm_send',
      text: 'after ttl',
      clientRequestId: 'req-1'
    })) as { ok: boolean }
    assert.equal(afterTtl.ok, true)
    assert.equal(sentCalls.length, 2)

    // 6. Concurrent duplicate clientRequestId collapses to a single send.
    sendDelayMs = 20
    const [c1, c2] = (await Promise.all([
      worker.request('mapping.send', {
        key: 'oc_dm_send',
        text: 'concurrent msg',
        clientRequestId: 'req-concurrent'
      }),
      worker.request('mapping.send', {
        key: 'oc_dm_send',
        text: 'concurrent msg',
        clientRequestId: 'req-concurrent'
      })
    ])) as [{ ok: boolean }, { ok: boolean }]
    sendDelayMs = 0
    assert.equal(c1.ok, true)
    assert.equal(c2.ok, true)
    assert.equal(sentCalls.length, 3)

    // 7. Topic binding sends replyInThread: true + replyTo: threadKey, and falls back on thread rejection.
    const topicKey = 'oc_grp_send\u0000thread:om_root_7'
    const topicOk = (await worker.request('mapping.send', {
      key: topicKey,
      text: 'topic direct'
    })) as { ok: boolean }
    assert.equal(topicOk.ok, true)
    assert.equal(sentCalls[3]!.chatId, 'oc_grp_send')
    assert.deepEqual(sentCalls[3]!.options, { replyTo: 'om_root_7', replyInThread: true })

    failThreadOnce = true
    const topicFallback = (await worker.request('mapping.send', {
      key: topicKey,
      text: 'TOPIC_FALLBACK_SECRET_BODY_555'
    })) as { ok: boolean }
    assert.equal(topicFallback.ok, true)
    assert.equal(sentCalls[4]!.chatId, 'oc_grp_send')
    assert.deepEqual(sentCalls[4]!.options, { replyTo: 'om_root_7' })

    // 8. An explicit not-sent rejection is not cached (can retry with the same id)
    // and the error never leaks the body.
    failNextSend = Object.assign(
      new Error(`sdk echo: FAILED_BODY_TOKEN_444 worker-secret-value`),
      { code: 'permission_denied' }
    )
    const failed = (await worker.request('mapping.send', {
      key: 'oc_dm_send',
      text: 'FAILED_BODY_TOKEN_444',
      clientRequestId: 'req-retry'
    })) as { ok: boolean; error?: string }
    assert.equal(failed.ok, false)
    assert.equal((failed.error ?? '').includes('FAILED_BODY_TOKEN_444'), false)
    assert.equal((failed.error ?? '').includes('worker-secret-value'), false)

    const retried = (await worker.request('mapping.send', {
      key: 'oc_dm_send',
      text: 'FAILED_BODY_TOKEN_444',
      clientRequestId: 'req-retry'
    })) as { ok: boolean }
    assert.equal(retried.ok, true)

    // 9. Diagnostic logs record scope & length only — zero message body anywhere.
    const logs = (await worker.request('logs.list', { profileId: 'default' })) as {
      ok: boolean
      entries: Array<{ message: string }>
    }
    assert.equal(logs.ok, true)
    const allLogs = [...worker.logs, ...logs.entries.map((entry) => entry.message)].join('\n')
    assert.match(allLogs, /范围：dm/)
    assert.match(allLogs, /范围：topic/)
    assert.match(allLogs, /长度：/)
    assert.equal(allLogs.includes(secretBody), false)
    assert.equal(allLogs.includes('TOPIC_FALLBACK_SECRET_BODY_555'), false)
    assert.equal(allLogs.includes('FAILED_BODY_TOKEN_444'), false)

    // 10. Bounded 200-entry idempotency cache evicts the oldest clientRequestId.
    const beforeCap = sentCalls.length
    for (let i = 0; i < 205; i += 1) {
      const res = (await worker.request('mapping.send', {
        key: 'oc_dm_send',
        text: 'cap-check',
        clientRequestId: `cap-${i}`
      })) as { ok: boolean }
      assert.equal(res.ok, true)
    }
    assert.equal(sentCalls.length, beforeCap + 205)
    // cap-204 is still cached; cap-0 was evicted once size exceeded 200.
    await worker.request('mapping.send', {
      key: 'oc_dm_send',
      text: 'cap-check',
      clientRequestId: 'cap-204'
    })
    assert.equal(sentCalls.length, beforeCap + 205)
    await worker.request('mapping.send', {
      key: 'oc_dm_send',
      text: 'cap-check',
      clientRequestId: 'cap-0'
    })
    assert.equal(sentCalls.length, beforeCap + 206)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

// --- v0.9.0 Phase 1: worker restart recovery and status snapshot ------------

function workerOpenRun(
  overrides: Record<string, unknown> = {}
): Record<string, any> {
  const now = Date.now()
  return {
    key: 'oc_dm_1',
    bot: 'TestBot',
    orcaChatId: 'chat-1',
    messageId: 'm1',
    handoffRef: 'r1',
    chatId: 'oc_dm_1',
    chatType: 'p2p',
    senderId: 'ou_user',
    mentioned: false,
    baselineCount: 0,
    baselineEntryHash: hashTranscriptAnchor(emptyTranscriptSnapshot()),
    startedAt: now,
    turnStartedAt: now,
    ttlMs: 30 * 60_000,
    ...overrides
  }
}

test('worker startup recovers an unexpired open run, exposes recoveredRuns and pushes the late answer once', async () => {
  const channel = fakeChannel([])
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff() {},
    async readReply() {
      return {
        text: null,
        state: 'done',
        entries: [
          { kind: 'message', role: 'user', text: 'handoff [ref: r1]' },
          { kind: 'message', role: 'assistant', text: 'worker recovered answer' }
        ],
        limited: false
      }
    }
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm_1: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      },
      openRuns: [workerOpenRun()]
    },
    cli,
    channel,
    config: { asyncPushEnabled: true, replyCardMode: 'classic' }
  })
  try {
    const status = await waitForStatus(
      worker,
      (view) => view.profiles[0]?.recoveredRuns === 1
    )
    assert.equal((status as { recoveredRuns?: number }).recoveredRuns, 1)
    await main.pollAsyncOnceForTest()
    assert.ok(
      channel.sent.some((record) =>
        JSON.stringify(record.input).includes('worker recovered answer')
      )
    )
    const data = host.data().storage
    assert.deepEqual(data.openRuns, [])
    assert.equal(
      (data.deliveredRefs as Array<{ ref: string }>).some((entry) => entry.ref === 'r1'),
      true
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send dedup is scoped per session key within one profile', async () => {
  const storage = {
    mappings: {
      oc_dm_a: {
        orcaChatId: 'chat-a',
        updatedAt: 100,
        scope: { chatType: 'p2p', botName: 'TestBot' }
      },
      oc_dm_b: {
        orcaChatId: 'chat-b',
        updatedAt: 200,
        scope: { chatType: 'p2p', botName: 'TestBot' }
      }
    }
  }
  const baseChannel = fakeChannel([])
  const sentCalls: Array<{ chatId: string; input: unknown }> = []
  const deliveredContent = (input: unknown): string => {
    if (input && typeof input === 'object') {
      if ('markdown' in input) return String((input as { markdown: unknown }).markdown)
      if ('card' in input) return JSON.stringify((input as { card: unknown }).card)
      if ('text' in input) return String((input as { text: unknown }).text)
    }
    return ''
  }
  ;(baseChannel.channel as unknown as Record<string, unknown>).send = async (
    chatId: string,
    input: unknown
  ) => {
    sentCalls.push({ chatId, input })
    return { messageId: `om_sent_${sentCalls.length}` }
  }
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } }, storage })
  const worker = await mountWorker(main, { host })
  main.setRuntimeOverrides({
    channelFactory: () => baseChannel.channel,
    cli: () => mappingCli([]).cli
  })
  try {
    await worker.request('config.save', {
      appId: 'cli_dedup_session_test',
      enabled: true,
      botName: 'TestBot',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      itemCardsEnabled: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })
    await worker.request('secret.set', { value: 'worker-secret-value' })
    await worker.request('bridge.connect', { profileId: 'default' })

    // One profile: two different session keys sharing one clientRequestId.
    const first = (await worker.request('mapping.send', {
      key: 'oc_dm_a',
      text: 'session A',
      clientRequestId: 'req-shared'
    })) as { ok: boolean }
    const second = (await worker.request('mapping.send', {
      key: 'oc_dm_b',
      text: 'session B',
      clientRequestId: 'req-shared'
    })) as { ok: boolean }
    assert.equal(first.ok, true)
    assert.equal(second.ok, true)
    assert.deepEqual(
      sentCalls.map((call) => call.chatId),
      ['oc_dm_a', 'oc_dm_b']
    )
    const contentA = deliveredContent(sentCalls[0]!.input)
    const contentB = deliveredContent(sentCalls[1]!.input)
    assert.equal('card' in (sentCalls[0]!.input as object), true)
    assert.equal('card' in (sentCalls[1]!.input as object), true)
    assert.match(contentA, /session A/)
    assert.match(contentB, /session B/)
    assert.notEqual(contentA, contentB)

    // The same session key still dedupes its own repeated request id.
    const duplicate = (await worker.request('mapping.send', {
      key: 'oc_dm_a',
      text: 'session A repeated',
      clientRequestId: 'req-shared'
    })) as { ok: boolean }
    assert.equal(duplicate.ok, true)
    assert.equal(sentCalls.length, 2)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('worker startup recovery drops expired, disallowed and already-delivered open runs', async () => {
  const channel = fakeChannel([])
  const now = Date.now()
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [
        { id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false },
        { id: 'chat-2', title: 'Chat 2', lastActivityAt: 1, closed: false },
        { id: 'chat-3', title: 'Chat 3', lastActivityAt: 1, closed: false }
      ]
    },
    async sendHandoff() {},
    async readReply() {
      return {
        text: null,
        state: 'done',
        entries: [{ kind: 'message', role: 'assistant', text: 'must not push' }],
        limited: false
      }
    }
  }
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm_expired: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        },
        oc_dm_policy: {
          orcaChatId: 'chat-2',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        },
        oc_dm_delivered: {
          orcaChatId: 'chat-3',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      },
      openRuns: [
        workerOpenRun({
          key: 'oc_dm_expired',
          orcaChatId: 'chat-1',
          chatId: 'oc_dm_expired',
          messageId: 'm-exp',
          handoffRef: 'r-exp',
          startedAt: now - 600_000,
          ttlMs: 300_000
        }),
        workerOpenRun({
          key: 'oc_dm_policy',
          orcaChatId: 'chat-2',
          chatId: 'oc_dm_policy',
          messageId: 'm-pol',
          handoffRef: 'r-pol',
          senderId: 'ou_stranger'
        }),
        workerOpenRun({
          key: 'oc_dm_delivered',
          orcaChatId: 'chat-3',
          chatId: 'oc_dm_delivered',
          messageId: 'm-del',
          handoffRef: 'r-del'
        })
      ],
      deliveredRefs: [{ ref: 'r-del', messageId: 'm-del' }]
    },
    cli,
    channel,
    config: { asyncPushEnabled: true, replyCardMode: 'classic' }
  })
  try {
    const status = (await worker.request('status.get')) as {
      recoveredRuns?: number
      profiles: Array<{ recoveredRuns?: number }>
    }
    assert.equal(status.recoveredRuns, undefined)
    assert.equal(status.profiles[0]?.recoveredRuns, undefined)
    const data = host.data().storage
    assert.deepEqual(data.openRuns, [])
    await main.pollAsyncOnceForTest()
    assert.equal(channel.sent.length, 0)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('an SDK reconnected event keeps a pending watch recoverable and the late answer is pushed once', async () => {
  let handoffBody = ''
  let state = 'working'
  let entries: Array<Record<string, unknown>> = []
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff(input: { body: string }) {
      handoffBody = input.body
    },
    async readReply() {
      return { text: null, state, entries, limited: false }
    }
  }
  const channel = fakeChannel([])
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm_1: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: { asyncPushEnabled: true, replyCardMode: 'classic' },
    bridgeOptions: { replyTimeoutMs: 0, asyncPollIntervalMs: 600000, asyncTtlMs: 60_000 }
  })
  try {
    channel.emit('message', dmEvent('m-reconnected-1', 'oc_dm_1'))
    await waitFor(() => {
      const runs = host.data().storage.openRuns
      return Array.isArray(runs) && runs.length === 1
    })
    channel.emit('reconnected', {})
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
    assert.equal((host.data().storage.openRuns as unknown[]).length, 1)

    entries = [
      { kind: 'message', role: 'user', text: handoffBody },
      { kind: 'message', role: 'assistant', text: 'reconnected late answer' }
    ]
    state = 'done'
    await main.pollAsyncOnceForTest()
    const pushes = channel.sent.filter((record) =>
      JSON.stringify(record.input).includes('reconnected late answer')
    )
    assert.equal(pushes.length, 1)
    assert.deepEqual(host.data().storage.openRuns, [])
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('a reconnected event with no new recovered runs keeps the existing recoveredRuns count', async () => {
  const now = Date.now()
  const channel = fakeChannel([])
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff() {},
    async readReply() {
      return { text: null, state: 'working', entries: [], limited: false }
    }
  }
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm_1: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      },
      openRuns: [workerOpenRun({ startedAt: now, turnStartedAt: now })]
    },
    cli,
    channel,
    config: { asyncPushEnabled: true, replyCardMode: 'classic' }
  })
  try {
    const status = await waitForStatus(
      worker,
      (view) => view.profiles[0]?.recoveredRuns === 1
    )
    assert.equal((status as { recoveredRuns?: number }).recoveredRuns, 1)
    channel.emit('reconnected', {})
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
    const after = (await worker.request('status.get')) as {
      recoveredRuns?: number
      profiles: Array<{ recoveredRuns?: number }>
    }
    assert.equal(after.recoveredRuns, 1)
    assert.equal(after.profiles[0]?.recoveredRuns, 1)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

function workerRecoveryCli() {
  return {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [
        { id: 'chat-1', title: 'Chat 1', lastActivityAt: 2, closed: false },
        { id: 'chat-target', title: 'Target', lastActivityAt: 3, closed: false }
      ]
    },
    async sendHandoff() {},
    async readReply() {
      return { text: null, state: 'working', entries: [], limited: false }
    }
  }
}

function workerConfig(): ConfigInput {
  return {
    appId: 'cli_mapping_bridge',
    botName: 'TestBot',
    dmAllowlist: ['ou_user'],
    groupsEnabled: false,
    groupAllowlist: [],
    groupSenderAllowlist: [],
    showProgress: false,
    replyTimeoutMinutes: 2,
    skipReconnect: true,
    asyncPushEnabled: true,
    replyCardMode: 'classic'
  }
}

test('offline mapping.reset and mapping.rebind clear persisted open runs before reconnect', async () => {
  for (const mode of ['reset', 'rebind'] as const) {
    const now = Date.now()
    const channel = fakeChannel([])
    const cli = workerRecoveryCli()
    const host = mockHost({
      results: { 'secrets.protection': { status: 'os-keyring' } },
      storage: {
        mappings: {
          oc_dm_1: {
            orcaChatId: 'chat-1',
            updatedAt: 1,
            scope: { chatType: 'p2p', botName: 'TestBot' }
          }
        },
        openRuns: [
          workerOpenRun({
            key: 'oc_dm_1',
            chatId: 'oc_dm_1',
            orcaChatId: 'chat-1',
            messageId: 'm-offline-old',
            handoffRef: 'r-offline-old',
            startedAt: now,
            turnStartedAt: now
          })
        ]
      }
    })
    const worker = await mountWorker(main, { host })
    main.setRuntimeOverrides({ channelFactory: () => channel.channel, cli: () => cli })
    try {
      await worker.request('config.save', workerConfig())
      await worker.request('secret.set', { value: 'worker-secret-value' })
      const result = (mode === 'reset'
        ? await worker.request('mapping.reset', { key: 'oc_dm_1' })
        : await worker.request('mapping.rebind', {
            key: 'oc_dm_1',
            targetChatId: 'chat-target'
          })) as { ok: boolean; error?: string }
      assert.equal(result.ok, true, result.error)
      const stored = host.data().storage.openRuns
      assert.ok(Array.isArray(stored))
      assert.equal(stored.length, 0, `${mode} must clear persisted open runs while offline`)

      const connected = (await worker.request('bridge.connect', { profileId: 'default' })) as {
        ok: boolean
        error?: string
      }
      assert.equal(connected.ok, true, connected.error)
      channel.emit('reconnected', {})
      await new Promise<void>((resolve) => setTimeout(resolve, 20))
      await main.pollAsyncOnceForTest()
      const status = (await worker.request('status.get')) as {
        recoveredRuns?: number
        profiles: Array<{ recoveredRuns?: number }>
      }
      assert.equal(status.recoveredRuns, undefined)
      assert.equal(status.profiles[0]?.recoveredRuns, undefined)
      assert.equal(channel.sent.length, 0)
    } finally {
      main.resetRuntimeOverrides()
      await worker.deactivate()
    }
  }
})

test('online mapping.reset and mapping.rebind clear persisted open runs before reconnect', async () => {
  for (const mode of ['reset', 'rebind'] as const) {
    const now = Date.now()
    const channel = fakeChannel([])
    const cli = workerRecoveryCli()
    const host = mockHost({
      results: { 'secrets.protection': { status: 'os-keyring' } },
      storage: {
        mappings: {
          oc_dm_1: {
            orcaChatId: 'chat-1',
            updatedAt: 1,
            scope: { chatType: 'p2p', botName: 'TestBot' }
          }
        },
        openRuns: [
          workerOpenRun({
            key: 'oc_dm_1',
            chatId: 'oc_dm_1',
            orcaChatId: 'chat-1',
            messageId: 'm-online-old',
            handoffRef: 'r-online-old',
            startedAt: now,
            turnStartedAt: now
          })
        ]
      }
    })
    const takeover = takeoverStorage(host)
    let failOpenRunsOnce = true
    host.respond('storage.get', async (call: { key?: string }) => {
      if (call.key === 'openRuns' && failOpenRunsOnce) {
        failOpenRunsOnce = false
        throw hostError('storage_failed', 'transient openRuns read failed')
      }
      return {
        value: call.key && takeover.store.has(call.key) ? takeover.store.get(call.key) : null
      }
    })
    const worker = await mountWorker(main, { host })
    main.setRuntimeOverrides({ channelFactory: () => channel.channel, cli: () => cli })
    try {
      await worker.request('config.save', workerConfig())
      await worker.request('secret.set', { value: 'worker-secret-value' })
      const connected = (await worker.request('bridge.connect', { profileId: 'default' })) as {
        ok: boolean
        error?: string
      }
      assert.equal(connected.ok, true, connected.error)
      const retained = takeover.store.get('openRuns')
      assert.ok(Array.isArray(retained) && retained.length === 1)

      const result = (mode === 'reset'
        ? await worker.request('mapping.reset', { key: 'oc_dm_1' })
        : await worker.request('mapping.rebind', {
            key: 'oc_dm_1',
            targetChatId: 'chat-target'
          })) as { ok: boolean; error?: string }
      assert.equal(result.ok, true, result.error)
      assert.deepEqual(takeover.store.get('openRuns'), [], `${mode} must clear persisted open runs online`)

      channel.emit('reconnected', {})
      await new Promise<void>((resolve) => setTimeout(resolve, 20))
      await main.pollAsyncOnceForTest()
      const status = (await worker.request('status.get')) as {
        recoveredRuns?: number
        profiles: Array<{ recoveredRuns?: number }>
      }
      assert.equal(status.recoveredRuns, undefined)
      assert.equal(status.profiles[0]?.recoveredRuns, undefined)
      assert.equal(channel.sent.length, 0)
    } finally {
      main.resetRuntimeOverrides()
      await worker.deactivate()
    }
  }
})

async function parkedForegroundReconnectWorker(kind: 'reply' | 'error') {
  const waitEntered = deferred()
  const releaseWait = deferred()
  let handoffBody = ''
  const marker = kind === 'reply' ? 'worker foreground reply' : 'worker foreground failure'
  const cli = {
    async listBots() {
      return []
    },
    chatSubject(subject: string) {
      return subject
    },
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat 1', lastActivityAt: 1, closed: false }]
    },
    async sendHandoff(input: { body: string }) {
      handoffBody = input.body
    },
    async readReply() {
      if (!handoffBody) return { text: null, state: 'done', entries: [], limited: false }
      waitEntered.resolve()
      await releaseWait.promise
      const entries: Array<Record<string, unknown>> =
        kind === 'reply'
          ? [
              { kind: 'message', role: 'user', text: handoffBody },
              { kind: 'message', role: 'assistant', text: marker }
            ]
          : [
              { kind: 'message', role: 'user', text: handoffBody },
              { kind: 'error', text: marker }
            ]
      return {
        text: null,
        state: kind === 'reply' ? 'done' : 'error',
        entries,
        limited: false
      }
    }
  }
  const channel = fakeChannel([])
  const { worker, host } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_dm_1: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    cli,
    channel,
    config: { asyncPushEnabled: true, replyCardMode: 'classic' },
    bridgeOptions: { pollIntervalMs: 20, replyTimeoutMs: 60_000, asyncPollIntervalMs: 600000, asyncTtlMs: 60_000 }
  })
  return { worker, host, channel, marker, waitEntered: waitEntered.promise, release: releaseWait.resolve }
}

async function assertParkedForegroundReconnect(kind: 'reply' | 'error') {
  const scenario = await parkedForegroundReconnectWorker(kind)
  try {
    scenario.channel.emit('message', dmEvent(`m-worker-fg-${kind}`, 'oc_dm_1'))
    await scenario.waitEntered
    const stored = scenario.host.data().storage.openRuns
    assert.ok(Array.isArray(stored) && stored.length === 1)
    scenario.channel.emit('reconnected', {})

    await new Promise<void>((resolve) => setTimeout(resolve, 30))
    const status = (await scenario.worker.request('status.get')) as {
      recoveredRuns?: number
      profiles: Array<{ recoveredRuns?: number }>
    }
    assert.equal(status.recoveredRuns, undefined)
    assert.equal(status.profiles[0]?.recoveredRuns, undefined)

    scenario.release()
    const sends = () =>
      scenario.channel.sent.filter((record) =>
        JSON.stringify(record.input).includes(scenario.marker)
      )
    await waitFor(() => {
      const runs = scenario.host.data().storage.openRuns
      return (!Array.isArray(runs) || runs.length === 0) && sends().length > 0
    })
    assert.equal(sends().length, 1)
    await main.pollAsyncOnceForTest()
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
    assert.equal(sends().length, 1)
  } finally {
    scenario.release()
    main.resetRuntimeOverrides()
    await scenario.worker.deactivate()
  }
}

test('a reconnected event during a foreground wait sends one normal reply', async () => {
  await assertParkedForegroundReconnect('reply')
})

test('a reconnected event during a foreground wait sends one terminal failure notice', async () => {
  await assertParkedForegroundReconnect('error')
})

// ---------------------------------------------------------------------------
// v1.0.0 Phase 1: presence hold, optional in-app urgent, multi-select form,
// stop callback and memory-only /usage.
// ---------------------------------------------------------------------------

function needsYouRow(overrides: Record<string, unknown> = {}) {
  return {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Ship the release?',
    status: 'needs_you',
    chat: { id: 'chat-1', title: 'Home' },
    question: null,
    version: 4,
    lastEventId: 'evt-1',
    updatedAt: 1,
    ...overrides
  }
}

function urgentRawClient(handler: (payload: unknown) => Promise<unknown>) {
  const calls: unknown[] = []
  async function urgentApp(this: unknown, payload: unknown) {
    calls.push(payload)
    return handler(payload)
  }
  return {
    calls,
    rawClient: { im: { v1: { message: { urgentApp } } } }
  }
}

test('A1 no presence probe runs when there is no pending Needs you item', async () => {
  const channel = fakeChannel([])
  let probes = 0
  const cli = {
    cli: {
      async listBots() {
        return []
      },
      chatSubject(subject: string) {
        return subject
      },
      async listItems() {
        return []
      },
      async showItem() {
        return null
      },
      async sendHandoff() {},
      async readReply() {
        return { text: null, state: 'done', entries: [], limited: false }
      }
    }
  }
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouHoldWhenActive: true },
    overrides: {
      presencePlatform: () => 'win32',
      presenceRunner: async () => {
        probes += 1
        return 'idle_ms=0 locked=false'
      }
    }
  })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(probes, 0)
    assert.equal(channel.sent.filter((record) => record.input.card).length, 0)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A1 active presence holds, caches the probe for 15s, and sends at max hold', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const cli = fakeCli(row)
  let now = 1_000_000
  let probes = 0
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: {
      needsYouHoldWhenActive: true,
      needsYouIdleMinutes: 5,
      needsYouHoldMaxMinutes: 1
    },
    overrides: {
      presencePlatform: () => 'win32',
      presenceRunner: async () => {
        probes += 1
        return 'idle_ms=0 locked=false'
      },
      now: () => now
    }
  })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 0, 'active desktop holds')
    assert.equal(probes, 1)
    assert.equal(cli.calls.showItem, 1)

    now += 10_000
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 0)
    assert.equal(probes, 1, 'the 15s probe cache avoids a second sample')
    assert.equal(cli.calls.showItem, 2, 'a held item keeps being re-evaluated')

    now += 50_000
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 1, 'max hold expires')
    assert.equal(probes, 2)
    const card = JSON.stringify(channel.sent.find((record) => record.input.card)!.input.card)
    assert.match(card, /Needs you · #42/)
    assert.match(card, /"tag":"button"/)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A1 unknown presence sends immediately instead of blocking cards', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const cli = fakeCli(row)
  let probes = 0
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouHoldWhenActive: true },
    overrides: {
      presencePlatform: () => 'win32',
      presenceRunner: async () => {
        probes += 1
        throw new Error('probe unavailable')
      }
    }
  })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(probes, 1)
    assert.equal(channel.sent.filter((record) => record.input.card).length, 1)
    assert.equal(cli.calls.showItem, 1)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A1 deactivate flushes a still-held unchanged card and skips a closed one', async () => {
  for (const closeBeforeDeactivate of [false, true]) {
    const row = needsYouRow()
    const channel = fakeChannel([])
    const cli = fakeCli(row)
    const { worker } = await connectedWorker({
      channel,
      cli,
      config: { needsYouHoldWhenActive: true },
      overrides: {
        presencePlatform: () => 'win32',
        presenceRunner: async () => 'idle_ms=0 locked=false',
        now: () => 2_000_000
      }
    })
    try {
      await main.pollItemsOnceForTest()
      assert.equal(channel.sent.filter((record) => record.input.card).length, 0)
      if (closeBeforeDeactivate) row.status = 'done'
      await worker.deactivate()
      assert.equal(
        channel.sent.filter((record) => record.input.card).length,
        closeBeforeDeactivate ? 0 : 1
      )
      if (!closeBeforeDeactivate) {
        assert.ok(
          worker.logs.some((line) => line.includes('停用前已补发暂缓的 Needs you 决策卡。'))
        )
      }
    } finally {
      main.resetRuntimeOverrides()
      await worker.deactivate()
    }
  }
})

test('A1 flush skips a held card when the item is no longer owned by a configured bot', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const cli = fakeCli(row)
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouHoldWhenActive: true },
    overrides: {
      presencePlatform: () => 'win32',
      presenceRunner: async () => 'idle_ms=0 locked=false',
      now: () => 2_000_000
    }
  })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 0)
    row.owner = { name: 'Stranger' }
    await worker.deactivate()
    assert.equal(
      channel.sent.filter((record) => record.input.card).length,
      0,
      'an item now owned by an unconfigured bot is never pushed'
    )
    assert.equal(cli.calls.handoffs.length, 0)
    assert.equal(
      worker.logs.some((line) => line.includes('停用前已补发暂缓的 Needs you 决策卡。')),
      false
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A1 prune unseen holds releases an item no longer owned by a configured bot', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const baseCli = fakeCli(row)
  let listed = true
  let now = 1_000_000
  let probes = 0
  const cli = {
    calls: baseCli.calls,
    cli: {
      ...baseCli.cli,
      async listItems() {
        baseCli.calls.listItems += 1
        return listed ? [row] : []
      }
    }
  }
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: {
      needsYouHoldWhenActive: true,
      needsYouIdleMinutes: 5,
      needsYouHoldMaxMinutes: 1
    },
    overrides: {
      presencePlatform: () => 'win32',
      presenceRunner: async () => {
        probes += 1
        return 'idle_ms=0 locked=false'
      },
      now: () => now
    }
  })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 0)
    assert.equal(probes, 1)

    // The item leaves the pending list and is now reported under a stranger's
    // name. `showItem` still returns the same round; the unseen-hold prune must
    // verify ownership before keeping the hold.
    listed = false
    row.owner = { name: 'Stranger' }
    now += 30_000
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 0)

    // The item returns to the configured bot. If the stale hold survived the
    // prune, its original heldSince would already exceed the one-minute max
    // hold and would push immediately instead of waiting as a fresh hold.
    listed = true
    row.owner = { name: 'TestBot' }
    now += 40_000
    await main.pollItemsOnceForTest()
    assert.equal(
      channel.sent.filter((record) => record.input.card).length,
      0,
      'a released foreign-owner hold starts fresh when the configured bot owns it again'
    )
    assert.equal(probes, 2)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A1 flush skips a held card when the same round already has an answer attempt', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const cli = fakeCli(row)
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouHoldWhenActive: true },
    overrides: {
      presencePlatform: () => 'win32',
      presenceRunner: async () => 'idle_ms=0 locked=false',
      now: () => 2_000_000
    }
  })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 0)
    channel.emit('message', {
      messageId: 'm_answer_held',
      chatId: 'oc_dm_1',
      chatType: 'p2p',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'text',
      content: '/answer 42 Yes',
      mentionedBot: false,
      createTime: Date.now()
    })
    await waitFor(() => cli.calls.handoffs.length === 1)
    await waitFor(() =>
      channel.sent.some((record) => JSON.stringify(record.input).includes('已回复事项 #42'))
    )
    await worker.deactivate()
    assert.equal(
      channel.sent.filter((record) => record.input.card).length,
      0,
      'an answered round is never pushed as a decision card on flush'
    )
    assert.equal(
      worker.logs.some((line) => line.includes('停用前已补发暂缓的 Needs you 决策卡。')),
      false
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A1 flush skips a held card when the same round was already pushed meanwhile', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const baseCli = fakeCli(row)
  let presenceSample = 'idle_ms=0 locked=false'
  let clock = 2_000_000
  let triggerNestedScan = false
  const cli = {
    ...baseCli.cli,
    async showItem() {
      if (triggerNestedScan) {
        triggerNestedScan = false
        // Simulate a concurrent scan that sees an inactive desktop and pushes
        // the same round before the flush resumes after its own showItem.
        presenceSample = 'idle_ms=600000 locked=false'
        clock = 3_000_000
        await main.pollItemsOnceForTest()
      }
      return baseCli.cli.showItem()
    }
  }
  const { worker } = await connectedWorker({
    channel,
    cli: { cli },
    config: { needsYouHoldWhenActive: true },
    overrides: {
      presencePlatform: () => 'win32',
      presenceRunner: async () => presenceSample,
      now: () => clock
    }
  })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 0)
    triggerNestedScan = true
    const disconnected = (await worker.request('bridge.disconnect')) as { ok: boolean }
    assert.equal(disconnected.ok, true)
    assert.equal(
      channel.sent.filter((record) => record.input.card).length,
      1,
      'the flush owns the held card while it is in progress and sends it once'
    )
    assert.equal(
      worker.logs.some((line) => line.includes('停用前已补发暂缓的 Needs you 决策卡。')),
      true
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A2 urgent always makes one in-app urgent_app call per sent card and never retries', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const urgent = urgentRawClient(async () => ({ code: 0, data: {} }))
  channel.channel.rawClient = urgent.rawClient
  const cli = fakeCli(row)
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouUrgentMode: 'always' }
  })
  try {
    await main.pollItemsOnceForTest()
    const cardSend = channel.sent.find((record) => record.input.card)
    assert.ok(cardSend)
    assert.equal(urgent.calls.length, 1)
    assert.deepEqual(urgent.calls[0], {
      path: { message_id: cardSend.messageId },
      params: { user_id_type: 'open_id' },
      data: { user_id_list: ['ou_user'] }
    })
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 1)
    assert.equal(urgent.calls.length, 1, 'a sent card is attempted at most once')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A2 urgent off makes zero urgent calls', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const urgent = urgentRawClient(async () => ({ code: 0 }))
  channel.channel.rawClient = urgent.rawClient
  const cli = fakeCli(row)
  const { worker } = await connectedWorker({ channel, cli })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 1)
    assert.equal(urgent.calls.length, 0)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A2 missing urgent scope downgrades once per connection without blocking card sends', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  let urgentCalls = 0
  channel.channel.rawClient = {
    im: {
      v1: {
        message: {
          async urgentApp() {
            urgentCalls += 1
            throw Object.assign(new Error('missing scope im:message.urgent'), { code: 99991672 })
          }
        }
      }
    }
  }
  const cli = fakeCli(row)
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouUrgentMode: 'always' }
  })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 1)
    assert.equal(urgentCalls, 1)
    assert.equal(
      worker.logs.filter((line) => line.includes('缺少 im:message.urgent')).length,
      1
    )
    row.number = 43
    row.title = 'Second card'
    row.version = 5
    row.lastEventId = 'evt-2'
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 2)
    assert.equal(urgentCalls, 1, 'the connection stays downgraded')
    assert.equal(
      worker.logs.filter((line) => line.includes('缺少 im:message.urgent')).length,
      1,
      'the downgrade warning is logged only once'
    )
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A2 on-timeout urgent waits for the threshold and re-reads the same pending round', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const urgent = urgentRawClient(async () => ({ code: 0 }))
  channel.channel.rawClient = urgent.rawClient
  const cli = fakeCli(row)
  let now = 3_000_000
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouUrgentMode: 'on-timeout', needsYouUrgentAfterMinutes: 1 },
    overrides: { now: () => now }
  })
  try {
    await main.pollItemsOnceForTest()
    const cardSend = channel.sent.find((record) => record.input.card)
    assert.ok(cardSend)
    assert.equal(urgent.calls.length, 0)

    now += 30_000
    await main.pollItemsOnceForTest()
    assert.equal(urgent.calls.length, 0, 'below the threshold')

    now += 30_000
    await main.pollItemsOnceForTest()
    assert.equal(urgent.calls.length, 1)
    assert.deepEqual(urgent.calls[0], {
      path: { message_id: cardSend.messageId },
      params: { user_id_type: 'open_id' },
      data: { user_id_list: ['ou_user'] }
    })
    assert.equal(cli.calls.showItem, 2, 'on-timeout re-reads the item before urgent')

    now += 60_000
    await main.pollItemsOnceForTest()
    assert.equal(urgent.calls.length, 1, 'never retried')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A2 on-timeout skips a card when the item is no longer pending', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const urgent = urgentRawClient(async () => ({ code: 0 }))
  channel.channel.rawClient = urgent.rawClient
  const cli = fakeCli(row)
  let now = 4_000_000
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouUrgentMode: 'on-timeout', needsYouUrgentAfterMinutes: 1 },
    overrides: { now: () => now }
  })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 1)
    row.status = 'done'
    now += 60_000
    await main.pollItemsOnceForTest()
    assert.equal(urgent.calls.length, 0)
    // Reopening the same round later cannot resurrect the discarded attempt.
    row.status = 'needs_you'
    now += 60_000
    await main.pollItemsOnceForTest()
    assert.equal(urgent.calls.length, 0)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A2 on-timeout skips a card after an answer attempt in the same round', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const urgent = urgentRawClient(async () => ({ code: 0 }))
  channel.channel.rawClient = urgent.rawClient
  const cli = fakeCli(row)
  let now = 5_000_000
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouUrgentMode: 'on-timeout', needsYouUrgentAfterMinutes: 1 },
    overrides: { now: () => now }
  })
  try {
    await main.pollItemsOnceForTest()
    const cardSend = channel.sent.find((record) => record.input.card)
    assert.ok(cardSend)
    const response = (await main.dispatchCardActionForTest('default', {
      messageId: cardSend.messageId,
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 0,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    })) as { toast?: { type: string } } | undefined
    assert.equal(response?.toast?.type, 'success')
    const showItemBefore = cli.calls.showItem
    now += 60_000
    await main.pollItemsOnceForTest()
    assert.equal(urgent.calls.length, 0, 'an answer in the same round suppresses urgent')
    assert.equal(cli.calls.showItem, showItemBefore, 'no re-read once the round was answered')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A2 a relayed group round still gets its one on-timeout urgent reminder', async () => {
  const row = needsYouRow({
    owner: { name: 'TestBot', botId: 'owner-1' },
    chat: { id: 'bot-group-member-seat' }
  })
  const channel = fakeChannel([])
  const urgent = urgentRawClient(async () => ({ code: 0 }))
  channel.channel.rawClient = urgent.rawClient
  const cli = fakeCli(row)
  let now = 5_000_000
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouUrgentMode: 'on-timeout', needsYouUrgentAfterMinutes: 1 },
    overrides: { now: () => now }
  })
  try {
    await main.pollItemsOnceForTest()
    const cardSend = channel.sent.find((record) => record.input.card)
    assert.ok(cardSend)
    const response = (await main.dispatchCardActionForTest('default', {
      messageId: cardSend.messageId,
      operator: { openId: 'ou_user' },
      action: {
        value: {
          kind: 'orca_item_answer',
          optionIndex: 0,
          itemNumber: 42,
          askEventId: 'evt-1',
          profileId: 'default',
          botName: 'TestBot'
        }
      }
    })) as { toast?: { type: string } } | undefined
    assert.equal(response?.toast?.type, 'success')
    assert.equal(urgent.calls.length, 0)

    now += 60_000
    await main.pollItemsOnceForTest()
    assert.equal(urgent.calls.length, 1, 'a relay does not suppress the timeout reminder')
    assert.deepEqual(urgent.calls[0], {
      path: { message_id: cardSend.messageId },
      params: { user_id_type: 'open_id' },
      data: { user_id_list: ['ou_user'] }
    })

    now += 60_000
    await main.pollItemsOnceForTest()
    assert.equal(urgent.calls.length, 1, 'the reminder is never repeated')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A3 multi-select form callbacks validate, toast empty selections and return the green raw card', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const updates: Array<{ messageId: string; card: Record<string, unknown> }> = []
  channel.channel.updateCard = async (messageId: string, card: Record<string, unknown>) => {
    updates.push({ messageId, card })
  }
  const cli = fakeCli(row, { questionCount: 2, multiSelect: true })
  const { worker } = await connectedWorker({ channel, cli })
  try {
    await main.pollItemsOnceForTest()
    const cardSend = channel.sent.find((record) => record.input.card)
    assert.ok(cardSend)
    const rendered = JSON.stringify(cardSend.input.card)
    assert.match(rendered, /"tag":"form"/)
    assert.match(rendered, /fb_opt_0/)
    assert.match(rendered, /fb_ask_submit/)
    assert.equal(rendered.includes('"kind":"orca_item_answer"'), false)
    assert.match(rendered, /支持多选/)

    const submit = async (
      operatorOpenId: string,
      formValue: unknown,
      messageId = cardSend.messageId
    ) =>
      (await main.dispatchCardActionForTest('default', {
        messageId,
        operator: { openId: operatorOpenId },
        action: { name: 'fb_ask_submit', form_value: formValue }
      })) as { toast?: { type: string; content: string }; card?: { type: string; data: object } } | undefined

    const stranger = await submit('ou_stranger', { fb_opt_0: true })
    assert.equal(stranger?.toast?.type, 'error')
    assert.equal(stranger?.toast?.content, '无权答复此卡片。')

    const empty = await submit('ou_user', { fb_opt_0: false })
    assert.equal(empty?.toast?.type, 'info')
    assert.equal(empty?.toast?.content, '请至少选择一个选项')
    assert.equal(cli.calls.handoffs.length, 0)

    // SDK-raw callbacks may only carry action.name/form_value under event.raw.
    const rawFallback = (await main.dispatchCardActionForTest('default', {
      messageId: cardSend.messageId,
      operator: { openId: 'ou_user' },
      action: {},
      raw: { action: { name: 'fb_ask_submit', form_value: { fb_opt_0: false } } }
    })) as { toast?: { type: string; content: string } } | undefined
    assert.equal(rawFallback?.toast?.type, 'info')
    assert.equal(rawFallback?.toast?.content, '请至少选择一个选项')
    assert.equal(cli.calls.handoffs.length, 0)

    const missing = await submit('ou_user', { fb_opt_0: true }, 'om_missing_card')
    assert.equal(missing?.toast?.type, 'info')
    assert.match(missing?.toast?.content ?? '', /已处理或已过期/)
    assert.equal(cli.calls.handoffs.length, 0)

    const response = await submit('ou_user', { fb_opt_0: true, fb_opt_1: true })
    assert.equal(response?.toast?.type, 'success')
    assert.ok(response?.card)
    assert.equal(response.card.type, 'raw')
    const card = response.card.data as { header: { template: string } }
    assert.equal(card.header.template, 'green')
    assert.equal(cli.calls.handoffs.length, 1)
    assert.match(cli.calls.handoffs[0]!.body, /答复：Yes、No/)
    await flushAsyncWork()
    assert.equal(updates.length, 0, 'the clicked raw card replaces the serial update')

    const again = await submit('ou_user', { fb_opt_0: true })
    assert.ok(again?.toast)
    assert.match(again?.toast?.content ?? '', /已答复|已处理或已过期/)
    assert.equal(cli.calls.handoffs.length, 1, 'a second submit cannot answer twice')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A4 stop card callback enforces auth/profile and stops a running turn with a success toast', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const base = fakeCli(row)
  const handoffStarted = deferred()
  const releaseReply = deferred()
  let handoffSent = false
  const cli = {
    calls: base.calls,
    cli: {
      ...base.cli,
      async listChats() {
        if (!handoffSent) return []
        return [
          { id: 'chat-1', title: 'Feishu: Owner', lastActivityAt: 0, lastSaid: null, closed: false }
        ]
      },
      async sendHandoff(input: { bot: string; subject: string; body: string }) {
        base.calls.handoffs.push(input)
        handoffSent = true
        handoffStarted.resolve()
      },
      async readReply() {
        await releaseReply.promise
        return { text: null, state: 'done', entries: [], limited: false }
      }
    }
  }
  const { worker } = await connectedWorker({
    channel,
    cli,
    itemCards: false,
    overrides: { bridgeOptions: { pollIntervalMs: 5, replyTimeoutMs: 500 } }
  })
  try {
    channel.emit('message', {
      messageId: 'm_stop_main',
      chatId: 'oc_dm_stop',
      chatType: 'p2p',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'text',
      content: 'long task',
      mentionedBot: false,
      createTime: Date.now()
    })
    await handoffStarted.promise

    const dispatch = (operatorOpenId: string, profileId: string) =>
      main.dispatchCardActionForTest('default', {
        messageId: 'om_stop_card',
        operator: { openId: operatorOpenId },
        action: { value: { kind: 'orca_turn_stop', profileId, messageId: 'm_stop_main' } }
      }) as Promise<{ toast?: { type: string; content: string } } | undefined>

    const stranger = await dispatch('ou_stranger', 'default')
    assert.equal(stranger?.toast?.type, 'error')
    assert.equal(stranger?.toast?.content, '无权停止此任务')

    const wrongProfile = await dispatch('ou_user', 'other')
    assert.equal(wrongProfile?.toast?.type, 'error')
    assert.equal(wrongProfile?.toast?.content, '应用不匹配，已拒绝。')

    const stopped = await dispatch('ou_user', 'default')
    assert.equal(stopped?.toast?.type, 'success')
    assert.equal(stopped?.toast?.content, '已停止等待。')
    releaseReply.resolve()
    await flushAsyncWork()
    await flushAsyncWork()
    assert.equal(cli.calls.handoffs.length, 1)
    assert.equal(
      channel.sent.some((record) => JSON.stringify(record.input).includes('long task')),
      false,
      'a stopped turn sends no reply or timeout notice'
    )
  } finally {
    releaseReply.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A4 /stop and /usage work from messages and honor the read-only seam', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const cli = fakeCli(row)
  const { worker } = await connectedWorker({
    channel,
    cli,
    itemCards: false,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupReadOnlyAllowlist: ['oc_group=ou_ro']
    }
  })
  try {
    channel.emit('message', {
      messageId: 'm_stop_idle',
      chatId: 'oc_dm_cmd',
      chatType: 'p2p',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'text',
      content: '/stop',
      mentionedBot: false,
      createTime: Date.now()
    })
    await waitFor(() =>
      channel.sent.some((record) => JSON.stringify(record.input).includes('当前会话没有正在运行或排队的任务。'))
    )

    channel.emit('message', {
      messageId: 'm_usage_cmd',
      chatId: 'oc_dm_cmd',
      chatType: 'p2p',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'text',
      content: '/usage',
      mentionedBot: false,
      createTime: Date.now()
    })
    await waitFor(() =>
      channel.sent.some((record) => JSON.stringify(record.input).includes('仅本插件运行内存'))
    )
    assert.equal(
      JSON.stringify(channel.sent.map((record) => record.input)).includes('今日消息：'),
      true
    )
    assert.equal(cli.calls.handoffs.length, 0)

    // Read-only group members are refused `/stop` and `/usage` before any
    // task cancellation or counter read. The policy computes accessLevel from
    // the server-side read-only allowlist; raw event fields are never trusted.
    channel.emit('message', {
      messageId: 'm_stop_ro',
      chatId: 'oc_group',
      chatType: 'group',
      senderId: 'ou_ro',
      senderName: 'ReadOnly',
      senderType: 'user',
      rawContentType: 'text',
      content: '/stop',
      mentionedBot: true,
      createTime: Date.now()
    })
    await waitFor(() =>
      channel.sent.some((record) => JSON.stringify(record.input).includes('只读访客无权停止任务。'))
    )
    channel.emit('message', {
      messageId: 'm_usage_ro',
      chatId: 'oc_group',
      chatType: 'group',
      senderId: 'ou_ro',
      senderName: 'ReadOnly',
      senderType: 'user',
      rawContentType: 'text',
      content: '/usage',
      mentionedBot: true,
      createTime: Date.now()
    })
    await waitFor(() =>
      channel.sent.some((record) =>
        JSON.stringify(record.input).includes('该指令在只读群成员模式下不可用')
      )
    )
    assert.equal(cli.calls.handoffs.length, 0)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

// ---------------------------------------------------------------------------
// v1.0 Phase 1 PR B: B1–B5 worker RPC integration
// ---------------------------------------------------------------------------

const V1_ROW = {
  uid: 'u1',
  number: 1,
  owner: { name: 'TestBot' },
  title: 'v1 check',
  status: 'needs_you',
  chat: null,
  question: null,
  version: 1,
  lastEventId: 'v1-evt',
  updatedAt: 0
}

function selfCheckCallbackValue(card: object): Record<string, unknown> | undefined {
  const elements = (card as { body?: { elements?: Array<Record<string, unknown>> } }).body
    ?.elements
  for (const element of elements ?? []) {
    const behaviors = element.behaviors
    if (!Array.isArray(behaviors)) continue
    for (const behavior of behaviors) {
      const typed = behavior as { type?: unknown; value?: Record<string, unknown> }
      if (typed.type === 'callback' && typed.value) return typed.value
    }
  }
  return undefined
}

test('v1 B3 app.upgradeUrl builds all presets for a connected app and rejects invalid input', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli(V1_ROW)
  const { worker } = await connectedWorker({ channel, cli, itemCards: false })
  try {
    const results: Array<Record<string, unknown>> = []
    for (const preset of ['standard', 'group-history', 'urgent'] as const) {
      const result = (await worker.request('app.upgradeUrl', {
        profileId: 'default',
        preset
      })) as { ok: boolean; url?: string; preset?: string; domain?: string; error?: string }
      assert.equal(result.ok, true, `${preset} should build a link`)
      assert.equal(result.preset, preset)
      assert.equal(result.domain, 'feishu')
      assert.ok(
        result.url?.startsWith('https://open.feishu.cn/page/launcher?clientID=cli_worker_test&addons='),
        `unexpected url for ${preset}: ${result.url}`
      )
      results.push(result as unknown as Record<string, unknown>)
    }
    assert.equal(new Set(results.map((result) => result.url)).size, 3)

    const invalid = (await worker.request('app.upgradeUrl', {
      profileId: 'default',
      preset: 'not-a-preset' as never
    })) as { ok: boolean; error?: string; url?: string }
    assert.equal(invalid.ok, false)
    assert.match(invalid.error ?? '', /预设无效/)
    assert.equal(invalid.url, undefined)

    const missing = (await worker.request('app.upgradeUrl', {
      profileId: 'nope',
      preset: 'standard'
    })) as { ok: boolean; error?: string }
    assert.equal(missing.ok, false)
    assert.match(missing.error ?? '', /目标应用不存在/)

    await worker.request('bridge.disconnect', { profileId: 'default' })
    const disconnected = (await worker.request('app.upgradeUrl', {
      profileId: 'default',
      preset: 'standard'
    })) as { ok: boolean; error?: string; url?: string }
    assert.equal(disconnected.ok, false)
    assert.match(disconnected.error ?? '', /应用未连接/)
    assert.equal(disconnected.url, undefined)
    assert.equal(JSON.stringify(disconnected).includes('worker-secret-value'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('v1 B4 probe.send confirms in place for the owner and rejects other operators', async () => {
  let now = 2_000_000
  const channel = fakeChannel([])
  const cli = fakeCli(V1_ROW)
  const { worker } = await connectedWorker({
    channel,
    cli,
    itemCards: false,
    config: { dmAllowlist: ['not-an-open-id', 'ou_user', 'ou_second'] },
    overrides: { now: () => now }
  })
  try {
    const statusBefore = (await worker.request('status.get')) as {
      profiles: Array<{ selfCheck?: Record<string, unknown> }>
    }
    assert.equal(statusBefore.profiles[0]?.selfCheck, undefined)
    const statusPostsBefore = worker.posts.filter((post) => post.event === 'status.changed').length

    const sent = (await worker.request('probe.send', { profileId: 'default' })) as {
      ok: boolean
      status: string
      sentAt?: number
      error?: string
    }
    assert.equal(sent.ok, true)
    assert.equal(sent.status, 'pending')
    assert.equal(sent.sentAt, now)

    const probeSend = channel.sent.at(-1)
    assert.ok(probeSend)
    // First explicit ou_ in the DM allowlist, never the malformed entry.
    assert.equal(probeSend!.chatId, 'ou_user')
    const card = probeSend!.input.card as {
      schema?: string
      header?: { template: string; title: { content: string } }
      body?: { elements?: Array<Record<string, unknown>> }
    }
    assert.equal(card.schema, '2.0')
    assert.equal(card.header?.template, 'blue')
    assert.equal(card.header?.title.content, 'Feishu Bridge 往返自检')
    const value = selfCheckCallbackValue(card)
    assert.ok(value)
    assert.equal(value!.kind, 'orca_self_check')
    assert.equal(value!.profileId, 'default')
    assert.match(String(value!.probeId), /^sc_/)
    assert.deepEqual(Object.keys(value!), ['kind', 'probeId', 'profileId'])

    const statusPending = (await worker.request('status.get')) as {
      profiles: Array<{
        selfCheck?: { status: string; sentAt: number; confirmedAt?: number; latencyMs?: number }
      }>
    }
    assert.equal(statusPending.profiles[0]?.selfCheck?.status, 'pending')
    assert.equal(statusPending.profiles[0]?.selfCheck?.sentAt, now)
    assert.equal(
      worker.posts.filter((post) => post.event === 'status.changed').length > statusPostsBefore,
      true
    )

    const stranger = (await main.dispatchCardActionForTest('default', {
      messageId: probeSend!.messageId,
      operator: { openId: 'ou_stranger' },
      action: { value }
    })) as { toast?: { type: string; content: string } } | undefined
    assert.equal(stranger?.toast?.type, 'error')
    assert.match(stranger?.toast?.content ?? '', /仅 Owner 私聊白名单/)

    // An unauthorized caller with a mismatched callback profile still only
    // learns the authorization failure, never the profile mismatch.
    const strangerMismatch = (await main.dispatchCardActionForTest('default', {
      messageId: probeSend!.messageId,
      operator: { openId: 'ou_stranger' },
      action: { value: { ...value, profileId: 'other-profile' } }
    })) as { toast?: { type: string; content: string } } | undefined
    assert.equal(strangerMismatch?.toast?.type, 'error')
    assert.match(strangerMismatch?.toast?.content ?? '', /仅 Owner 私聊白名单/)
    assert.equal(
      (strangerMismatch?.toast?.content ?? '').includes('不匹配'),
      false,
      'unauthorized callers must not learn the profile mismatch'
    )

    const mismatch = (await main.dispatchCardActionForTest('default', {
      messageId: probeSend!.messageId,
      operator: { openId: 'ou_user' },
      action: { value: { ...value, profileId: 'other-profile' } }
    })) as { toast?: { type: string; content: string } } | undefined
    assert.equal(mismatch?.toast?.type, 'error')
    assert.match(mismatch?.toast?.content ?? '', /不匹配/)
    assert.equal((await worker.request('status.get') as any).profiles[0]?.selfCheck?.status, 'pending')

    now += 5_000
    const confirmed = (await main.dispatchCardActionForTest('default', {
      messageId: probeSend!.messageId,
      operator: { openId: 'ou_user' },
      action: { value }
    })) as
      | {
          toast?: { type: string; content: string }
          card?: {
            type: string
            data: {
              header: { template: string; title: { content: string } }
              body: { elements: Array<{ tag: string }> }
            }
          }
        }
      | undefined
    assert.equal(confirmed?.toast?.type, 'success')
    assert.ok(confirmed?.card)
    assert.equal(confirmed!.card!.type, 'raw')
    assert.equal(confirmed!.card!.data.header.template, 'green')
    assert.match(confirmed!.card!.data.header.title.content, /✅ 往返自检通过 · 用时 5\.0s/)
    assert.equal(confirmed!.card!.data.body.elements.some((el) => el.tag === 'button'), false)

    const statusPassed = (await worker.request('status.get')) as {
      profiles: Array<{
        selfCheck?: {
          status: string
          sentAt: number
          confirmedAt?: number
          latencyMs?: number
          error?: string
        }
      }>
    }
    assert.equal(statusPassed.profiles[0]?.selfCheck?.status, 'passed')
    assert.equal(statusPassed.profiles[0]?.selfCheck?.latencyMs, 5_000)
    assert.equal(statusPassed.profiles[0]?.selfCheck?.confirmedAt, now)
    assert.equal(statusPassed.profiles[0]?.selfCheck?.error, undefined)
    // The worker never creates an Orca task or extra card from the callback.
    assert.equal(cli.calls.handoffs.length, 0)
    assert.equal(channel.sent.length, 1)

    const again = (await main.dispatchCardActionForTest('default', {
      messageId: probeSend!.messageId,
      operator: { openId: 'ou_user' },
      action: { value }
    })) as { toast?: { type: string; content: string } } | undefined
    assert.equal(again?.toast?.type, 'error')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('v1 B4 probe.send rejects expired probes and reports the timeout status', async () => {
  let now = 3_000_000
  const channel = fakeChannel([])
  const cli = fakeCli(V1_ROW)
  const { worker } = await connectedWorker({
    channel,
    cli,
    itemCards: false,
    overrides: { now: () => now }
  })
  try {
    const sent = (await worker.request('probe.send', { profileId: 'default' })) as {
      ok: boolean
      status: string
    }
    assert.equal(sent.ok, true)
    const probeSend = channel.sent.at(-1)!
    const value = selfCheckCallbackValue(probeSend.input.card as object)
    assert.ok(value)

    now += 10 * 60 * 1000 + 1
    const expired = (await main.dispatchCardActionForTest('default', {
      messageId: probeSend.messageId,
      operator: { openId: 'ou_user' },
      action: { value }
    })) as { toast?: { type: string; content: string }; card?: unknown } | undefined
    assert.equal(expired?.toast?.type, 'error')
    assert.match(expired?.toast?.content ?? '', /过期/)
    assert.equal(expired?.card, undefined)

    const status = (await worker.request('status.get')) as {
      profiles: Array<{ selfCheck?: { status: string; error?: string } }>
    }
    assert.equal(status.profiles[0]?.selfCheck?.status, 'failed')
    assert.equal(status.profiles[0]?.selfCheck?.error, '自检超时未确认。')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('v1 B4 probe.send sanitizes send errors and refuses apps without an explicit ou_ DM target', async () => {
  const failing = fakeChannel([])
  failing.channel.send = async () => {
    throw new Error('send failed token=worker-secret-value')
  }
  const cli = fakeCli(V1_ROW)
  const failed = await connectedWorker({ channel: failing, cli, itemCards: false })
  try {
    const result = (await failed.worker.request('probe.send', { profileId: 'default' })) as {
      ok: boolean
      status: string
      error?: string
    }
    assert.equal(result.ok, false)
    assert.equal(result.status, 'failed')
    assert.ok((result.error ?? '').length > 0)
    assert.equal((result.error ?? '').includes('worker-secret-value'), false)
    const status = (await failed.worker.request('status.get')) as {
      profiles: Array<{ selfCheck?: { status: string; error?: string } }>
    }
    assert.equal(status.profiles[0]?.selfCheck?.status, 'failed')
    assert.ok((status.profiles[0]?.selfCheck?.error ?? '').length > 0)
    assert.equal((status.profiles[0]?.selfCheck?.error ?? '').includes('worker-secret-value'), false)
  } finally {
    main.resetRuntimeOverrides()
    await failed.worker.deactivate()
  }

  const noTargetChannel = fakeChannel([])
  const noTarget = await connectedWorker({
    channel: noTargetChannel,
    cli: fakeCli(V1_ROW),
    itemCards: false,
    config: { dmAllowlist: ['not-an-open-id'] }
  })
  try {
    const result = (await noTarget.worker.request('probe.send', { profileId: 'default' })) as {
      ok: boolean
      status: string
      error?: string
    }
    assert.equal(result.ok, false)
    assert.equal(result.status, 'failed')
    assert.match(result.error ?? '', /私聊允许名单中没有可用的 ou_ 接收人/)
    assert.equal(noTargetChannel.sent.length, 0)
    const missing = (await noTarget.worker.request('probe.send', { profileId: 'nope' })) as {
      ok: boolean
      status: string
      error?: string
    }
    assert.equal(missing.ok, false)
    assert.match(missing.error ?? '', /目标应用不存在/)
  } finally {
    main.resetRuntimeOverrides()
    await noTarget.worker.deactivate()
  }
})

test('v1 B4 disconnect and profile delete clear pending self-check state', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli(V1_ROW)
  const { worker } = await connectedWorker({ channel, cli, itemCards: false })
  try {
    const sent = (await worker.request('probe.send', { profileId: 'default' })) as { ok: boolean }
    assert.equal(sent.ok, true)
    assert.equal(
      ((await worker.request('status.get')) as any).profiles[0]?.selfCheck?.status,
      'pending'
    )
    const disconnected = (await worker.request('bridge.disconnect', { profileId: 'default' })) as {
      ok: boolean
    }
    assert.equal(disconnected.ok, true)
    const afterDisconnect = (await worker.request('status.get')) as {
      profiles: Array<{ selfCheck?: unknown }>
    }
    assert.equal(afterDisconnect.profiles[0]?.selfCheck, undefined)

    const offline = (await worker.request('probe.send', { profileId: 'default' })) as {
      ok: boolean
      status: string
      error?: string
    }
    assert.equal(offline.ok, false)
    assert.equal(offline.status, 'failed')
    assert.match(offline.error ?? '', /应用未连接/)
    assert.equal(
      ((await worker.request('status.get')) as any).profiles[0]?.selfCheck?.status,
      'failed'
    )

    const keep = (await worker.request('profile.create', { name: 'Keep' })) as {
      ok: boolean
      profile?: { id: string }
    }
    assert.equal(keep.ok, true)
    const deleted = (await worker.request('profile.delete', { profileId: 'default' })) as {
      ok: boolean
    }
    assert.equal(deleted.ok, true)
    const afterDelete = (await worker.request('status.get')) as {
      profiles: Array<{ selfCheck?: unknown }>
    }
    assert.equal(afterDelete.profiles.some((profile) => profile.selfCheck !== undefined), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('v1 B1/B2 worker saves the new fields and toggles SDK requireMention on sticky changes', async () => {
  const policyStates: Array<Record<string, unknown>> = []
  const channel = fakeChannel([])
  channel.channel.updatePolicy = (policy: unknown) => {
    policyStates.push(policy as Record<string, unknown>)
  }
  let connectPolicy: Record<string, unknown> | undefined
  const cli = fakeCli(V1_ROW)
  const { worker, host } = await connectedWorker({
    channel,
    cli,
    itemCards: false,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupThreadMode: true,
      groupThreadSticky: true,
      groupReadOnlyAllowlist: ['oc_group=ou_ro']
    },
    overrides: {
      channelFactory: (options: unknown) => {
        const typed = options as { policy?: Record<string, unknown> }
        connectPolicy = typed.policy
        return channel.channel
      }
    }
  })
  try {
    const view = appOf(await worker.request('config.get'))
    assert.deepEqual(view.groupReadOnlyAllowlist, ['oc_group=ou_ro'])
    assert.equal(view.groupThreadSticky, true)
    const stored = host.data().storage.config as { apps: Array<Record<string, unknown>> }
    assert.deepEqual(stored.apps[0]!.groupReadOnlyAllowlist, ['oc_group=ou_ro'])
    assert.equal(stored.apps[0]!.groupThreadSticky, true)
    assert.equal(connectPolicy?.requireMention, false)

    const base = {
      appId: 'cli_worker_test',
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    }
    // Omitting the new fields retains both stored values.
    const kept = (await worker.request('config.save', { ...base, groupThreadMode: true })) as {
      ok: boolean
    }
    assert.equal(kept.ok, true)
    const afterKept = appOf(await worker.request('config.get'))
    assert.deepEqual(afterKept.groupReadOnlyAllowlist, ['oc_group=ou_ro'])
    assert.equal(afterKept.groupThreadSticky, true)
    assert.deepEqual(policyStates.at(-1), { requireMention: false })

    const off = (await worker.request('config.save', {
      ...base,
      groupThreadMode: true,
      groupThreadSticky: false
    })) as { ok: boolean }
    assert.equal(off.ok, true)
    const afterOff = appOf(await worker.request('config.get'))
    assert.equal(afterOff.groupThreadSticky, false)
    assert.deepEqual(policyStates.at(-1), { requireMention: true })
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('v1 B5 worker records refused @-mentioned groups silently, dismisses and clears on allowlist save', async () => {
  let now = 4_000_000
  const channel = fakeChannel([])
  const cli = fakeCli(V1_ROW)
  const { worker, host } = await connectedWorker({
    channel,
    cli,
    itemCards: false,
    overrides: { now: () => now },
    config: { groupsEnabled: false, groupAllowlist: [], groupSenderAllowlist: ['ou_user'] }
  })
  const groupEvent = (messageId: string, chatId: string, extra: Record<string, unknown> = {}) => ({
    messageId,
    chatId,
    chatType: 'group',
    senderId: 'ou_user',
    senderName: 'Owner',
    senderType: 'user',
    rawContentType: 'text',
    content: 'secret body text for discovery',
    mentionedBot: true,
    createTime: Date.now(),
    ...extra
  })
  try {
    channel.emit('message', groupEvent('d1', 'oc_alpha'))
    await waitFor(() => {
      const raw = host.data().storage.discoveredGroups
      return Array.isArray(raw) && raw.length === 1
    })
    await flushAsyncWork()
    const storedRaw = JSON.stringify(host.data().storage.discoveredGroups)
    assert.equal(storedRaw.includes('secret body text'), false)
    const status = (await worker.request('status.get')) as {
      profiles: Array<{
        discoveredGroups?: Array<{
          chatId: string
          chatName?: string
          lastSeenAt: number
          count: number
        }>
      }>
    }
    const entries = status.profiles[0]?.discoveredGroups
    assert.equal(entries?.length, 1)
    assert.equal(entries![0]!.chatId, 'oc_alpha')
    assert.equal(entries![0]!.count, 1)
    assert.equal(entries![0]!.lastSeenAt, now)
    // Still no Feishu response and no log line with the body or group id.
    assert.equal(channel.sent.length, 0)
    const listed = (await worker.request('logs.list', { profileId: 'default' })) as {
      entries: Array<{ message: string }>
    }
    assert.equal(
      listed.entries.some(
        (entry) =>
          entry.message.includes('secret body text') || entry.message.includes('oc_alpha')
      ),
      false
    )

    // Unmentioned or sender-refused messages are not recorded.
    channel.emit('message', groupEvent('d2', 'oc_gamma', { mentionedBot: false }))
    await flushAsyncWork()
    const badChat = (await worker.request('groups.discovered.dismiss', {
      profileId: 'default',
      chatId: 'bad-chat-id'
    })) as { ok: boolean; error?: string; discoveredGroups?: unknown[] }
    assert.equal(badChat.ok, false)
    assert.match(badChat.error ?? '', /群 ID 格式无效/)
    assert.equal(badChat.discoveredGroups?.length, 1)
    const missingProfile = (await worker.request('groups.discovered.dismiss', {
      profileId: 'nope',
      chatId: 'oc_alpha'
    })) as { ok: boolean; error?: string }
    assert.equal(missingProfile.ok, false)
    assert.match(missingProfile.error ?? '', /目标应用不存在/)
    const dismissed = (await worker.request('groups.discovered.dismiss', {
      profileId: 'default',
      chatId: 'oc_alpha'
    })) as { ok: boolean; discoveredGroups?: unknown[] }
    assert.equal(dismissed.ok, true)
    assert.deepEqual(dismissed.discoveredGroups, [])
    assert.equal(
      ((await worker.request('status.get')) as any).profiles[0]?.discoveredGroups,
      undefined
    )

    // A later refused @-mentioned group is cleared as soon as it is allowlisted.
    now += 1_000
    channel.emit('message', groupEvent('d3', 'oc_beta'))
    await waitFor(() => {
      const raw = host.data().storage.discoveredGroups
      return Array.isArray(raw) && raw.some((row: any) => row?.chatId === 'oc_beta')
    })
    await flushAsyncWork()
    const saved = (await worker.request('config.save', {
      appId: 'cli_worker_test',
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: false,
      groupAllowlist: ['oc_beta'],
      groupSenderAllowlist: ['ou_user'],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    })) as { ok: boolean }
    assert.equal(saved.ok, true)
    assert.equal(
      ((await worker.request('status.get')) as any).profiles[0]?.discoveredGroups,
      undefined
    )
    assert.deepEqual(host.data().storage.discoveredGroups, [])
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('v1 B5/B2 backup import cleans discovered groups and syncs SDK requireMention', async () => {
  const policyStates: Array<Record<string, unknown>> = []
  const channel = fakeChannel([])
  channel.channel.updatePolicy = (policy: unknown) => {
    policyStates.push(policy as Record<string, unknown>)
  }
  const cli = fakeCli(V1_ROW)
  const { worker, host } = await connectedWorker({
    channel,
    cli,
    itemCards: false,
    config: { groupsEnabled: false, groupAllowlist: [], groupSenderAllowlist: ['ou_user'] }
  })
  try {
    channel.emit('message', {
      messageId: 'imp-d1',
      chatId: 'oc_imported_alpha',
      chatType: 'group',
      senderId: 'ou_user',
      senderName: 'Owner',
      senderType: 'user',
      rawContentType: 'text',
      content: 'secret body text for discovery',
      mentionedBot: true,
      createTime: Date.now()
    })
    await waitFor(() => {
      const raw = host.data().storage.discoveredGroups
      return Array.isArray(raw) && raw.length === 1
    })
    await flushAsyncWork()
    assert.equal(
      ((await worker.request('status.get')) as any).profiles[0]?.discoveredGroups?.[0]?.chatId,
      'oc_imported_alpha'
    )

    const incoming = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      apps: [
        {
          id: 'default',
          name: 'Feishu App',
          enabled: true,
          appId: 'cli_worker_test',
          domain: 'feishu',
          botName: 'TestBot',
          dmAllowlist: ['ou_user'],
          groupsEnabled: true,
          groupAllowlist: ['oc_imported_alpha'],
          groupSenderAllowlist: ['ou_user'],
          groupThreadMode: true,
          groupThreadSticky: true
        }
      ]
    })
    const applied = (await worker.request('backup.import', { json: incoming })) as {
      ok: boolean
      error?: string
    }
    assert.equal(applied.ok, true, applied.error)
    assert.equal(
      ((await worker.request('status.get')) as any).profiles[0]?.discoveredGroups,
      undefined
    )
    assert.deepEqual(host.data().storage.discoveredGroups, [])
    assert.deepEqual(policyStates.at(-1), { requireMention: false })
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('A1/P2-1 a concurrent flush and scan cannot send the same held card twice', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const baseCli = fakeCli(row)
  let showItemCalls = 0
  let blockFlushShow = false
  let sampleCalls = 0
  const sampleEntered = deferred()
  const releaseSample = deferred()
  const flushShowEntered = deferred()
  const releaseFlushShow = deferred()
  const cli = {
    calls: baseCli.calls,
    cli: {
      ...baseCli.cli,
      async showItem(_number: number) {
        showItemCalls += 1
        if (blockFlushShow && showItemCalls >= 3) {
          flushShowEntered.resolve()
          await releaseFlushShow.promise
        }
        return baseCli.cli.showItem()
      }
    }
  }
  let clock = 2_000_000
  const { worker } = await connectedWorker({
    channel,
    cli,
    config: { needsYouHoldWhenActive: true },
    overrides: {
      presencePlatform: () => 'win32',
      presenceRunner: async () => {
        sampleCalls += 1
        if (sampleCalls === 1) return 'idle_ms=0 locked=false'
        sampleEntered.resolve()
        blockFlushShow = true
        await releaseSample.promise
        return 'idle_ms=600000 locked=false'
      },
      now: () => clock
    }
  })
  try {
    await main.pollItemsOnceForTest()
    assert.equal(channel.sent.filter((record) => record.input.card).length, 0)
    // Expire the 15s probe cache so the second scan takes a fresh idle sample.
    clock += 20_000

    // The second scan reaches its presence await; while it is parked there a
    // disconnect flush claims the held card and pauses in its own showItem.
    const scanning = main.pollItemsOnceForTest()
    await sampleEntered.promise
    const disconnecting = worker.request('bridge.disconnect', { profileId: 'default' })
    await flushShowEntered.promise
    releaseSample.resolve()
    await scanning
    assert.equal(
      channel.sent.filter((record) => record.input.card).length,
      0,
      'the scan must yield while the flush owns the held card'
    )
    releaseFlushShow.resolve()
    const disconnected = (await disconnecting) as { ok: boolean }
    assert.equal(disconnected.ok, true)
    assert.equal(
      channel.sent.filter((record) => record.input.card).length,
      1,
      'the flush sends the held card exactly once'
    )
    assert.ok(worker.logs.some((line) => line.includes('停用前已补发暂缓的 Needs you 决策卡。')))
  } finally {
    releaseSample.resolve()
    releaseFlushShow.resolve()
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('v1 B2 panel mapping.reset forgets the sticky topic cache', async () => {
  const row = needsYouRow()
  const channel = fakeChannel([])
  const baseCli = fakeCli(row)
  const cli = {
    calls: baseCli.calls,
    cli: {
      ...baseCli.cli,
      async listChats() {
        return [{ id: 'chat-1', title: 'Group chat', lastActivityAt: 0, lastSaid: null, closed: false }]
      },
      async readReply() {
        if (baseCli.calls.handoffs.length === 0) {
          return { text: null, state: 'done', entries: [], limited: false }
        }
        const body = baseCli.calls.handoffs[0]!.body
        return {
          text: 'Done.',
          state: 'done',
          entries: [
            { kind: 'message', role: 'user', text: body },
            { kind: 'message', role: 'assistant', text: 'Done.' }
          ],
          limited: false
        }
      }
    }
  }
  const key = 'oc_group\u0000thread:m_root'
  const { worker, host } = await connectedWorker({
    channel,
    cli,
    itemCards: false,
    storage: {
      mappings: {
        [key]: {
          orcaChatId: 'chat-1',
          updatedAt: 1,
          scope: {
            chatType: 'group',
            chatName: 'Group',
            botName: 'TestBot',
            threadKey: 'm_root'
          }
        }
      }
    },
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      groupThreadMode: true,
      groupThreadSticky: true
    },
    overrides: { bridgeOptions: { pollIntervalMs: 5, replyTimeoutMs: 500 } }
  })
  const groupEvent = (messageId: string, content: string, mentionedBot: boolean) => ({
    messageId,
    chatId: 'oc_group',
    chatType: 'group',
    senderId: 'ou_user',
    senderName: 'Owner',
    senderType: 'user',
    rawContentType: 'text',
    content,
    mentionedBot,
    threadId: 'omt_a',
    rootId: 'm_root',
    createTime: Date.now()
  })
  try {
    channel.emit('message', groupEvent('m_start', 'start', true))
    await waitFor(() => baseCli.calls.handoffs.length === 1)
    let idle = false
    for (let attempt = 0; attempt < 60; attempt += 1) {
      await flushAsyncWork()
      const listed = (await worker.request('mappings.list')) as {
        sessions: Array<{ key: string; busy: boolean }>
      }
      if (listed.sessions.find((row) => row.key === key)?.busy === false) {
        idle = true
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(idle, true, 'the first turn must finish before reset')
    assert.ok((host.data().storage.mappings as Record<string, unknown>)[key])

    const reset = (await worker.request('mapping.reset', {
      profileId: 'default',
      key
    })) as { ok: boolean; error?: string }
    assert.equal(reset.ok, true, reset.error)
    assert.equal((host.data().storage.mappings as Record<string, unknown>)[key], undefined)

    const sentBefore = channel.sent.length
    channel.emit('message', groupEvent('m_follow', 'follow-up', false))
    await flushAsyncWork()
    await flushAsyncWork()
    assert.equal(
      baseCli.calls.handoffs.length,
      1,
      'the reset clears the sticky cache so the unmentioned message drops'
    )
    assert.equal(channel.sent.length, sentBefore)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('v10 config save and backup preserve all seven optional fields', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli(V1_ROW)
  const { worker } = await connectedWorker({
    channel,
    cli,
    itemCards: false,
    config: {
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      needsYouHoldWhenActive: true,
      needsYouIdleMinutes: 7,
      needsYouHoldMaxMinutes: 15,
      needsYouUrgentMode: 'on-timeout',
      needsYouUrgentAfterMinutes: 20,
      groupReadOnlyAllowlist: ['oc_group=ou_ro'],
      groupThreadSticky: true
    }
  })
  const optionalState = (view: unknown) => {
    const app = view as Record<string, unknown>
    return {
      needsYouHoldWhenActive: app.needsYouHoldWhenActive,
      needsYouIdleMinutes: app.needsYouIdleMinutes,
      needsYouHoldMaxMinutes: app.needsYouHoldMaxMinutes,
      needsYouUrgentMode: app.needsYouUrgentMode,
      needsYouUrgentAfterMinutes: app.needsYouUrgentAfterMinutes,
      groupReadOnlyAllowlist: app.groupReadOnlyAllowlist,
      groupThreadSticky: app.groupThreadSticky
    }
  }
  const original = {
    needsYouHoldWhenActive: true,
    needsYouIdleMinutes: 7,
    needsYouHoldMaxMinutes: 15,
    needsYouUrgentMode: 'on-timeout',
    needsYouUrgentAfterMinutes: 20,
    groupReadOnlyAllowlist: ['oc_group=ou_ro'],
    groupThreadSticky: true
  }
  try {
    assert.deepEqual(optionalState(appOf(await worker.request('config.get'))), original)
    const base = {
      appId: 'cli_worker_test',
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      groupsEnabled: true,
      groupAllowlist: ['oc_group'],
      groupSenderAllowlist: ['ou_user'],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    }
    // Omitting all seven fields retains the stored values.
    const kept = (await worker.request('config.save', base)) as { ok: boolean }
    assert.equal(kept.ok, true)
    assert.deepEqual(optionalState(appOf(await worker.request('config.get'))), original)

    const exported = (await worker.request('backup.export')) as { ok: boolean; json?: string }
    assert.equal(exported.ok, true)
    const apps = (JSON.parse(exported.json!) as { apps: Array<Record<string, unknown>> }).apps
    const exportedApp = apps.find((app) => app.appId === 'cli_worker_test') ?? apps[0]!
    assert.deepEqual(
      {
        needsYouHoldWhenActive: exportedApp.needsYouHoldWhenActive,
        needsYouIdleMinutes: exportedApp.needsYouIdleMinutes,
        needsYouHoldMaxMinutes: exportedApp.needsYouHoldMaxMinutes,
        needsYouUrgentMode: exportedApp.needsYouUrgentMode,
        needsYouUrgentAfterMinutes: exportedApp.needsYouUrgentAfterMinutes,
        groupReadOnlyAllowlist: exportedApp.groupReadOnlyAllowlist,
        groupThreadSticky: exportedApp.groupThreadSticky
      },
      original
    )

    const incoming = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-01-01T00:00:00.000Z',
      apps: [
        {
          id: 'default',
          name: 'Feishu App',
          appId: 'cli_worker_test',
          dmAllowlist: ['ou_user'],
          groupsEnabled: true,
          groupAllowlist: ['oc_group'],
          groupSenderAllowlist: ['ou_user'],
          needsYouHoldWhenActive: true,
          needsYouIdleMinutes: 8,
          needsYouHoldMaxMinutes: 25,
          needsYouUrgentMode: 'always',
          needsYouUrgentAfterMinutes: 30,
          groupReadOnlyAllowlist: ['oc_group=ou_ro2'],
          groupThreadSticky: true
        }
      ]
    })
    const applied = (await worker.request('backup.import', { json: incoming })) as {
      ok: boolean
      error?: string
    }
    assert.equal(applied.ok, true, applied.error)
    assert.deepEqual(optionalState(appOf(await worker.request('config.get'))), {
      needsYouHoldWhenActive: true,
      needsYouIdleMinutes: 8,
      needsYouHoldMaxMinutes: 25,
      needsYouUrgentMode: 'always',
      needsYouUrgentAfterMinutes: 30,
      groupReadOnlyAllowlist: ['oc_group=ou_ro2'],
      groupThreadSticky: true
    })
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('v10 card callbacks keep a fixed class order: self-check, stop, multi form, single answer', async () => {
  const channel = fakeChannel([])
  const cli = fakeCli(needsYouRow(), { questionCount: 2, multiSelect: true })
  const { worker } = await connectedWorker({ channel, cli })
  try {
    await main.pollItemsOnceForTest()
    const cardSend = channel.sent.find((record) => record.input.card)
    assert.ok(cardSend)
    const singleAnswer = {
      kind: 'orca_item_answer',
      profileId: 'default',
      botName: 'TestBot',
      itemNumber: 42,
      askEventId: 'evt-1',
      optionIndex: 0
    }
    const dispatch = async (
      operatorOpenId: string,
      action: Record<string, unknown>,
      messageId: string | null = 'om_any'
    ) =>
      (await main.dispatchCardActionForTest('default', {
        ...(messageId === null ? {} : { messageId }),
        operator: { openId: operatorOpenId },
        action
      })) as { toast?: { type: string; content: string }; card?: { type: string; data: object } } | undefined
    const singleAction = { value: singleAnswer }

    // 1. Self-check callbacks with a form action name are handled by the
    // self-check branch first, and authorization precedes profile comparison.
    const selfCheckStranger = await dispatch('ou_stranger', {
      name: 'fb_ask_submit',
      form_value: { fb_opt_0: true },
      value: { kind: 'orca_self_check', profileId: 'default', probeId: 'sc_probe' }
    })
    assert.equal(selfCheckStranger?.toast?.type, 'error')
    assert.match(selfCheckStranger?.toast?.content ?? '', /仅 Owner 私聊白名单/)
    const selfCheckWrongProfile = await dispatch('ou_user', {
      name: 'fb_ask_submit',
      form_value: { fb_opt_0: true },
      value: { kind: 'orca_self_check', profileId: 'other', probeId: 'sc_probe' }
    })
    assert.equal(selfCheckWrongProfile?.toast?.type, 'error')
    assert.equal(selfCheckWrongProfile?.toast?.content, '自检与当前应用不匹配。')

    // 2. Stop callbacks win over a simultaneous multi-select form payload.
    const stopStranger = await dispatch('ou_stranger', {
      name: 'fb_ask_submit',
      form_value: { fb_opt_0: true },
      value: { kind: 'orca_turn_stop', profileId: 'default', messageId: 'm_unknown' }
    })
    assert.equal(stopStranger?.toast?.type, 'error')
    assert.equal(stopStranger?.toast?.content, '无权停止此任务')
    const stopWrongProfile = await dispatch('ou_user', {
      name: 'fb_ask_submit',
      form_value: { fb_opt_0: true },
      value: { kind: 'orca_turn_stop', profileId: 'other', messageId: 'm_unknown' }
    })
    assert.equal(stopWrongProfile?.toast?.type, 'error')
    assert.equal(stopWrongProfile?.toast?.content, '应用不匹配，已拒绝。')

    // 3. `fb_ask_submit` callbacks route to the multi-select branch even when
    // they also carry an `orca_item_answer` value, and enforce auth first.
    const multiStranger = await dispatch('ou_stranger', {
      name: 'fb_ask_submit',
      form_value: { fb_opt_0: true },
      value: singleAnswer
    })
    assert.equal(multiStranger?.toast?.type, 'error')
    assert.equal(multiStranger?.toast?.content, '无权答复此卡片。')

    const multiMissing = await dispatch(
      'ou_user',
      { name: 'fb_ask_submit', form_value: { fb_opt_0: true }, value: singleAnswer },
      'om_missing_card'
    )
    assert.equal(multiMissing?.toast?.type, 'info')
    assert.match(multiMissing?.toast?.content ?? '', /已处理或已过期/)

    const multiEmpty = await dispatch('ou_user', {
      name: 'fb_ask_submit',
      form_value: { fb_opt_0: false },
      value: singleAnswer
    }, cardSend.messageId)
    assert.equal(multiEmpty?.toast?.type, 'info')
    assert.equal(multiEmpty?.toast?.content, '请至少选择一个选项')
    assert.equal(cli.calls.handoffs.length, 0)

    // 4. Callbacks without the form action name use the single-answer branch,
    // with auth checked before profile/bot validation and before any answer.
    const singleStranger = await dispatch('ou_stranger', singleAction)
    assert.equal(singleStranger?.toast?.type, 'error')
    assert.equal(singleStranger?.toast?.content, '无权答复此卡片。')
    const singleWrongProfile = await dispatch('ou_user', {
      value: { ...singleAnswer, profileId: 'other' }
    })
    assert.equal(singleWrongProfile?.toast?.type, 'error')
    assert.equal(singleWrongProfile?.toast?.content, '应用不匹配，已拒绝。')
    const singleWrongBot = await dispatch('ou_user', {
      value: { ...singleAnswer, botName: 'Stranger' }
    })
    assert.equal(singleWrongBot?.toast?.type, 'error')
    assert.equal(singleWrongBot?.toast?.content, 'Bot 未在本应用配置中。')
    const singleNoMessage = await dispatch('ou_user', singleAction, null)
    assert.equal(singleNoMessage?.toast?.type, 'error')
    assert.equal(singleNoMessage?.toast?.content, '卡片参数无效。')
    assert.equal(cli.calls.handoffs.length, 0)

    const singleAnswered = await dispatch('ou_user', singleAction, 'om_single_any')
    assert.equal(singleAnswered?.toast?.type, 'success')
    assert.equal(cli.calls.handoffs.length, 1)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send retries a topic format_error without replyInThread and logs only a reason code', async () => {
  const key = 'oc_topic_fmt\u0000thread:om_root'
  const draft = 'TOPIC_FORMAT_SECRET_BODY_777'
  const cases = [
    { code: 230071, msg: 'The message does not support reply in thread.' },
    { code: 230072, msg: '该消息不支持话题回复' }
  ]
  for (const { code, msg } of cases) {
    const channel = fakeChannel([])
    const attempts: Array<{ input: unknown; options: unknown }> = []
    Object.assign(channel.channel, {
      async send(
        _chat: string,
        input: unknown,
        options?: { replyTo?: string; replyInThread?: boolean }
      ) {
        attempts.push({ input, options })
        if (options?.replyInThread) {
          throw Object.assign(new Error(msg), {
            code: 'format_error',
            cause: { response: { status: 400, data: { code, msg } } }
          })
        }
        return { messageId: 'om_topic_plain' }
      }
    })
    const { worker } = await connectedMappingWorker({
      storage: {
        mappings: {
          [key]: {
            orcaChatId: 'chat-topic',
            updatedAt: 200,
            scope: { chatType: 'group', botName: 'TestBot', threadKey: 'om_root' }
          }
        }
      },
      channel,
      cli: mappingCli([]).cli,
      config: { groupsEnabled: true, replyCardMode: 'classic' }
    })
    try {
      const result = (await worker.request('mapping.send', {
        key,
        text: draft,
        clientRequestId: `fmt-${code}`
      })) as ActionResult
      assert.equal(result.ok, true, msg)
      assert.equal(attempts.length, 2, msg)
      assert.deepEqual(attempts[0]!.options, { replyTo: 'om_root', replyInThread: true }, msg)
      assert.deepEqual(attempts[1]!.options, { replyTo: 'om_root' }, msg)
      const logs = (await worker.request('logs.list', { profileId: 'default' })) as {
        entries: Array<{ message: string }>
      }
      const all = [...worker.logs, ...logs.entries.map((entry) => entry.message)].join('\n')
      assert.match(all, /话题回复失败，降级为普通回复（原因：format_error）/, msg)
      assert.equal(all.includes(draft), false, msg)
      assert.equal(all.includes(msg), false, msg)
      assert.equal(all.includes('reply in thread'), false, msg)
    } finally {
      main.resetRuntimeOverrides()
      await worker.deactivate()
    }
  }
})

test('mapping.send does not retry a 230019 missing-topic format_error without replyInThread', async () => {
  const key = 'oc_topic_missing\u0000thread:om_root'
  const channel = fakeChannel([])
  const attempts: Array<{ options?: { replyTo?: string; replyInThread?: boolean } }> = []
  Object.assign(channel.channel, {
    async send(
      _chat: string,
      _input: unknown,
      options?: { replyTo?: string; replyInThread?: boolean }
    ) {
      attempts.push({ options })
      throw Object.assign(new Error('话题不存在'), {
        code: 'format_error',
        cause: { response: { status: 400, data: { code: 230019, msg: '话题不存在' } } }
      })
    }
  })
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        [key]: {
          orcaChatId: 'chat-topic',
          updatedAt: 200,
          scope: { chatType: 'group', botName: 'TestBot', threadKey: 'om_root' }
        }
      }
    },
    channel,
    cli: mappingCli([]).cli,
    config: { groupsEnabled: true, replyCardMode: 'classic' }
  })
  try {
    const result = (await worker.request('mapping.send', {
      key,
      text: 'missing topic',
      clientRequestId: 'fmt-230019'
    })) as ActionResult
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /消息未发送/)
    assert.equal(attempts.length, 1, '230019 must not downgrade or retry without replyInThread')
    assert.deepEqual(attempts[0]!.options, { replyTo: 'om_root', replyInThread: true })
    assert.match(result.error ?? '', /format_error/)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send logs card and markdown fallbacks with reason codes only', async () => {
  for (const mode of ['smart', 'classic'] as const) {
    const channel = fakeChannel([])
    const draft = 'FALLBACK_SECRET_BODY_888'
    const attempts: string[] = []
    Object.assign(channel.channel, {
      async send(_chat: string, input: object) {
        attempts.push(...Object.keys(input))
        if ('card' in input) {
          throw Object.assign(new Error(`card rejected ${draft}`), { code: 'format_error' })
        }
        if (mode === 'classic' && 'markdown' in input) {
          throw Object.assign(new Error(`markdown rejected ${draft}`), { code: 'format_error' })
        }
        return { messageId: 'om_ok' }
      }
    })
    const { worker } = await connectedMappingWorker({
      storage: {
        mappings: {
          oc_fmt: {
            orcaChatId: 'chat-dm',
            updatedAt: 100,
            scope: { chatType: 'p2p', botName: 'TestBot' }
          }
        }
      },
      channel,
      cli: mappingCli([]).cli,
      config: { replyCardMode: mode }
    })
    try {
      const result = (await worker.request('mapping.send', {
        key: 'oc_fmt',
        text: draft
      })) as ActionResult
      assert.equal(result.ok, true)
      assert.deepEqual(attempts, mode === 'smart' ? ['card', 'markdown'] : ['markdown', 'text'])
      const logs = (await worker.request('logs.list', { profileId: 'default' })) as {
        entries: Array<{ message: string }>
      }
      const all = [...worker.logs, ...logs.entries.map((entry) => entry.message)].join('\n')
      if (mode === 'smart') {
        assert.match(all, /回复卡片发送失败，降级为原消息格式（原因：format_error）/)
      } else {
        assert.match(all, /markdown 发送失败，改用纯文本（原因：format_error）/)
      }
      assert.equal(all.includes(draft), false)
      assert.equal(all.includes('rejected'), false)
    } finally {
      main.resetRuntimeOverrides()
      await worker.deactivate()
    }
  }
})

test('mapping.send caches a partial failure by clientRequestId and sends fresh with a new id', async () => {
  const key = 'oc_partial'
  const channel = fakeChannel([])
  const sends: Array<{ input: unknown; options: unknown }> = []
  let failSecond = true
  Object.assign(channel.channel, {
    async send(_chat: string, input: unknown, options: unknown) {
      sends.push({ input, options })
      if (failSecond && sends.length === 2) {
        throw Object.assign(new Error('timeout'), { code: 'send_timeout' })
      }
      return { messageId: `om_${sends.length}` }
    }
  })
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        [key]: {
          orcaChatId: 'chat-dm',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    channel,
    cli: mappingCli([]).cli,
    config: { replyCardMode: 'smart' }
  })
  try {
    const longText = Array.from({ length: 5 }, (_, i) =>
      `## Section ${i}\n\n| Check | Result |\n|---|---|\n| case-${i} | ${'pass '.repeat(85)}|`
    ).join('\n\n')
    const first = (await worker.request('mapping.send', {
      key,
      text: longText,
      clientRequestId: 'partial-id'
    })) as ActionResult
    assert.equal(first.ok, false)
    assert.equal(first.partial, true)
    assert.match(first.error ?? '', /部分/)
    assert.equal(sends.length, 2)
    const retried = (await worker.request('mapping.send', {
      key,
      text: `  ${longText}\r\n`,
      clientRequestId: 'partial-id'
    })) as ActionResult
    assert.deepEqual(retried, first)
    assert.equal(sends.length, 2)
    const freshIdSameBody = (await worker.request('mapping.send', {
      key,
      text: longText,
      clientRequestId: 'partial-id-new'
    })) as ActionResult
    assert.equal(freshIdSameBody.ok, false)
    assert.equal(freshIdSameBody.partial, true)
    assert.match(freshIdSameBody.error ?? '', /部分/)
    assert.equal(sends.length, 2)
    failSecond = false
    const fresh = (await worker.request('mapping.send', {
      key,
      text: longText.replace('pass ', 'okay '),
      clientRequestId: 'partial-id-2'
    })) as ActionResult
    assert.equal(fresh.ok, true)
    assert.equal(sends.length, 4)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send tells the user to verify the chat after uncertain timeout or unknown failures', async () => {
  for (const error of [
    Object.assign(new Error('socket timeout'), { code: 'send_timeout' }),
    new Error('mystery failure')
  ]) {
    const channel = fakeChannel([])
    let calls = 0
    Object.assign(channel.channel, {
      async send() {
        calls += 1
        throw error
      }
    })
    const { worker } = await connectedMappingWorker({
      storage: {
        mappings: {
          oc_uncertain: {
            orcaChatId: 'chat-dm',
            updatedAt: 100,
            scope: { chatType: 'p2p', botName: 'TestBot' }
          }
        }
      },
      channel,
      cli: mappingCli([]).cli,
      config: { replyCardMode: 'classic' }
    })
    try {
      const result = (await worker.request('mapping.send', {
        key: 'oc_uncertain',
        text: 'hello'
      })) as ActionResult
      assert.equal(result.ok, false)
      assert.equal(result.uncertain, true)
      assert.match(result.error ?? '', /可能已发送，请先核对飞书会话/)
      assert.equal((result.error ?? '').includes('请稍后重试'), false)
      assert.equal(calls, 1)
    } finally {
      main.resetRuntimeOverrides()
      await worker.deactivate()
    }
  }
})

test('mapping.send blocks uncertain retries across request ids until the exact 60-second boundary', async () => {
  const errorCases: Array<[string, () => Error]> = [
    ['send_timeout', () => Object.assign(new Error('socket timeout'), { code: 'send_timeout' })],
    ['unknown', () => Object.assign(new Error('response lost'), { code: 'unknown' })],
    ['network reset', () => Object.assign(new Error('socket reset'), { code: 'ECONNRESET' })]
  ]
  for (const boundary of [60_000, 60_001]) {
    for (const [label, makeError] of errorCases) {
      const key = 'oc_uncertain_boundary\u0000thread:om_root'
      const channel = fakeChannel([])
      const calls: Array<{
        chatId: string
        input: unknown
        options?: { replyTo?: string; replyInThread?: boolean }
      }> = []
      let fail = true
      Object.assign(channel.channel, {
        async send(
          chatId: string,
          input: unknown,
          options?: { replyTo?: string; replyInThread?: boolean }
        ) {
          calls.push({ chatId, input, options })
          if (fail) {
            fail = false
            throw makeError()
          }
          return { messageId: 'om_after_boundary' }
        }
      })
      const cli = mappingCli([]).cli
      const { worker } = await connectedMappingWorker({
        storage: {
          mappings: {
            [key]: {
              orcaChatId: 'chat-topic',
              updatedAt: 100,
              scope: {
                chatType: 'group',
                botName: 'TestBot',
                threadKey: 'om_root'
              }
            }
          }
        },
        channel,
        cli,
        config: { groupsEnabled: true, replyCardMode: 'classic' }
      })
      let clock = 10_000_000
      main.setRuntimeOverrides({
        channelFactory: () => channel.channel,
        cli: () => cli,
        now: () => clock
      })
      try {
        const first = (await worker.request('mapping.send', {
          key,
          text: '  hello  ',
          clientRequestId: 'uncertain-1'
        })) as ActionResult
        assert.equal(first.ok, false, `${label} ${boundary}`)
        assert.equal(first.uncertain, true, `${label} ${boundary}`)
        assert.equal(first.partial, false, `${label} ${boundary}`)
        assert.match(first.error ?? '', /可能已发送，请先核对飞书会话/, `${label} ${boundary}`)
        assert.equal(calls.length, 1, `${label} ${boundary}`)

        const sameRequest = (await worker.request('mapping.send', {
          key,
          text: 'hello',
          clientRequestId: 'uncertain-1'
        })) as ActionResult
        assert.deepEqual(sameRequest, first, `${label} ${boundary}`)
        assert.equal(calls.length, 1, `${label} ${boundary}`)

        const freshRequest = (await worker.request('mapping.send', {
          key,
          text: '\r\nhello\n',
          clientRequestId: 'uncertain-2'
        })) as ActionResult
        assert.equal(freshRequest.ok, false, `${label} ${boundary}`)
        assert.equal(freshRequest.uncertain, true, `${label} ${boundary}`)
        assert.equal(calls.length, 1, `${label} ${boundary}`)

        clock += 59_999
        const beforeBoundary = (await worker.request('mapping.send', {
          key,
          text: 'hello',
          clientRequestId: 'uncertain-3'
        })) as ActionResult
        assert.equal(beforeBoundary.ok, false, `${label} ${boundary}`)
        assert.equal(calls.length, 1, `${label} ${boundary}`)

        clock += boundary - 59_999
        const afterBoundary = (await worker.request('mapping.send', {
          key,
          text: ' hello ',
          clientRequestId: 'uncertain-4'
        })) as ActionResult
        assert.equal(afterBoundary.ok, true, `${label} ${boundary}`)
        assert.equal(calls.length, 2, `${label} ${boundary}`)
        assert.deepEqual(calls[1], {
          chatId: 'oc_uncertain_boundary',
          input: { markdown: 'hello' },
          options: { replyTo: 'om_root', replyInThread: true }
        })
      } finally {
        main.resetRuntimeOverrides()
        await worker.deactivate()
      }
    }
  }
})

test('mapping.send keeps partial and uncertain guards per draft and releases them on success', async () => {
  const key = 'oc_drafts'
  const otherKey = 'oc_other_target'
  const channel = fakeChannel([])
  const calls: Array<{ chatId: string; input: unknown; options: unknown }> = []
  const failOnce = new Set(['draft A', 'draft B'])
  Object.assign(channel.channel, {
    async send(chatId: string, input: unknown, options: unknown) {
      calls.push({ chatId, input, options })
      const body = 'markdown' in (input as object) ? (input as { markdown: string }).markdown : ''
      if (failOnce.delete(body)) {
        throw Object.assign(new Error('network response lost'), { code: 'unknown' })
      }
      return { messageId: `om_${calls.length}` }
    }
  })
  const cli = mappingCli([]).cli
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        [key]: {
          orcaChatId: 'chat-a',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        },
        [otherKey]: {
          orcaChatId: 'chat-b',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    channel,
    cli,
    config: { replyCardMode: 'classic' }
  })
  let clock = 20_000_000
  main.setRuntimeOverrides({
    channelFactory: () => channel.channel,
    cli: () => cli,
    now: () => clock
  })
  try {
    const send = (target: string, text: string, clientRequestId: string) =>
      worker.request('mapping.send', { key: target, text, clientRequestId }) as Promise<ActionResult>

    const firstA = await send(key, 'draft A', 'a-1')
    assert.equal(firstA.ok, false)
    assert.equal(firstA.uncertain, true)
    const firstB = await send(key, 'draft B', 'b-1')
    assert.equal(firstB.ok, false)
    assert.equal(firstB.uncertain, true)
    assert.equal(calls.length, 2)

    const retryA = await send(key, '  draft A\r\n', 'a-2')
    assert.equal(retryA.ok, false)
    assert.equal(retryA.uncertain, true)
    const retryB = await send(key, 'draft B', 'b-2')
    assert.equal(retryB.ok, false)
    assert.equal(retryB.uncertain, true)
    assert.equal(calls.length, 2, 'draft B must not overwrite draft A protection')

    const otherTarget = await send(otherKey, 'draft A', 'other-1')
    assert.equal(otherTarget.ok, true)
    assert.equal(calls.length, 3)
    assert.deepEqual(calls[2], {
      chatId: 'oc_other_target',
      input: { markdown: 'draft A' },
      options: undefined
    })
    const retryAStill = await send(key, 'draft A', 'a-3')
    assert.equal(retryAStill.ok, false)
    assert.equal(calls.length, 3)

    clock += 60_000
    const resentA = await send(key, 'draft A', 'a-4')
    assert.equal(resentA.ok, true)
    assert.equal(calls.length, 4)
    assert.deepEqual(calls[3], {
      chatId: 'oc_drafts',
      input: { markdown: 'draft A' },
      options: undefined
    })
    const afterSuccess = await send(key, 'draft A', 'a-5')
    assert.equal(afterSuccess.ok, true)
    assert.equal(calls.length, 5, 'a successful send must release the content guard')
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send uncertain guards are isolated per profile', async () => {
  const defaultChannel = fakeChannel([])
  const secondChannel = fakeChannel([])
  let defaultCalls = 0
  let secondCalls = 0
  Object.assign(defaultChannel.channel, {
    async send() {
      defaultCalls += 1
      throw Object.assign(new Error('socket timeout'), { code: 'send_timeout' })
    }
  })
  Object.assign(secondChannel.channel, {
    async send() {
      secondCalls += 1
      return { messageId: 'om_second' }
    }
  })
  const host = mockHost({
    results: { 'secrets.protection': { status: 'os-keyring' } },
    storage: {
      mappings: {
        oc_same: {
          orcaChatId: 'chat-default',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    }
  })
  const worker = await mountWorker(main, { host })
  const cli = mappingCli([]).cli
  main.setRuntimeOverrides({
    channelFactory: (options: unknown) =>
      (options as { appId?: string }).appId === 'cli_second'
        ? secondChannel.channel
        : defaultChannel.channel,
    cli: () => cli
  })
  try {
    const base = {
      botName: 'TestBot',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 2,
      skipReconnect: true
    }
    await worker.request('config.save', {
      ...base,
      profileId: 'default',
      appId: 'cli_default'
    })
    await worker.request('secret.set', { profileId: 'default', value: 'default-secret' })
    const created = (await worker.request('profile.create', { name: 'Second' })) as {
      profile: { id: string }
    }
    const secondId = created.profile.id
    const secondConfig = (await worker.request('config.save', {
      ...base,
      profileId: secondId,
      appId: 'cli_second'
    })) as { ok: boolean; error?: string }
    assert.equal(secondConfig.ok, true, secondConfig.error)
    const secondSecret = (await worker.request('secret.set', {
      profileId: secondId,
      value: 'second-secret'
    })) as { ok: boolean; error?: string }
    assert.equal(secondSecret.ok, true, secondSecret.error)
    const firstConnect = (await worker.request('bridge.connect', {
      profileId: 'default'
    })) as { ok: boolean; error?: string }
    assert.equal(firstConnect.ok, true, firstConnect.error)
    const secondConnect = (await worker.request('bridge.connect', {
      profileId: secondId
    })) as { ok: boolean; error?: string }
    assert.equal(secondConnect.ok, true, secondConnect.error)
    host.respond('storage.get', async (call: { key?: string }) => ({
      value:
        call.key === `mappings.${secondId}`
          ? {
              oc_same: {
                orcaChatId: 'chat-second',
                updatedAt: 100,
                scope: { chatType: 'p2p', botName: 'TestBot' }
              }
            }
          : call.key
            ? (host.data().storage[call.key] ?? null)
            : null
    }))

    const first = (await worker.request('mapping.send', {
      profileId: 'default',
      key: 'oc_same',
      text: 'same body',
      clientRequestId: 'profile-1'
    })) as ActionResult
    assert.equal(first.ok, false)
    assert.equal(first.uncertain, true)
    assert.equal(defaultCalls, 1)

    const second = (await worker.request('mapping.send', {
      profileId: secondId,
      key: 'oc_same',
      text: 'same body',
      clientRequestId: 'profile-1'
    })) as ActionResult
    assert.deepEqual(second, { ok: true })
    assert.equal(secondCalls, 1)

    const retryDefault = (await worker.request('mapping.send', {
      profileId: 'default',
      key: 'oc_same',
      text: 'same body',
      clientRequestId: 'profile-2'
    })) as ActionResult
    assert.equal(retryDefault.ok, false)
    assert.equal(defaultCalls, 1)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send narrows format_error to content errors and preserves non-content HTTP 400 classifications', async () => {
  const nonContentCases = [
    { code: 230019, msg: 'topic does not exist' },
    { code: 99991672, msg: 'permission denied' },
    { code: 230002, msg: 'Bot is not in the group' }
  ]
  for (const { code, msg } of nonContentCases) {
    const channel = fakeChannel([])
    const attempts: string[] = []
    Object.assign(channel.channel, {
      async send(_chat: string, input: object) {
        attempts.push('markdown' in input ? 'markdown' : 'text' in input ? 'text' : 'other')
        throw Object.assign(new Error(msg), {
          code: 'format_error',
          cause: { response: { status: 400, data: { code, msg } } }
        })
      }
    })
    const { worker } = await connectedMappingWorker({
      storage: {
        mappings: {
          oc_http400: {
            orcaChatId: 'chat-dm',
            updatedAt: 100,
            scope: { chatType: 'p2p', botName: 'TestBot' }
          }
        }
      },
      channel,
      cli: mappingCli([]).cli,
      config: { replyCardMode: 'classic' }
    })
    try {
      const first = (await worker.request('mapping.send', {
        key: 'oc_http400',
        text: 'hello',
        clientRequestId: `http400-${code}-1`
      })) as ActionResult
      assert.equal(first.ok, false, msg)
      assert.equal(first.partial, false, msg)
      assert.equal(first.uncertain, undefined, msg)
      assert.match(first.error ?? '', /format_error/, msg)
      assert.equal((first.error ?? '').includes('可能已发送'), false, msg)
      assert.deepEqual(attempts, ['markdown'], msg)

      const retry = (await worker.request('mapping.send', {
        key: 'oc_http400',
        text: 'hello',
        clientRequestId: `http400-${code}-2`
      })) as ActionResult
      assert.equal(retry.ok, false, msg)
      assert.deepEqual(attempts, ['markdown', 'markdown'], msg)
    } finally {
      main.resetRuntimeOverrides()
      await worker.deactivate()
    }
  }

  const channel = fakeChannel([])
  const attempts: string[] = []
  const contentTargetKey = 'http400-content-target'
  Object.assign(channel.channel, {
    async send(_chat: string, input: object) {
      attempts.push('card' in input ? 'card' : 'markdown' in input ? 'markdown' : 'other')
      if ('card' in input) {
        const msg = 'invalid card content'
        throw Object.assign(new Error(msg), {
          code: 'format_error',
          cause: { response: { status: 400, data: { code: 230001, msg } } }
        })
      }
      return { messageId: 'om_markdown' }
    }
  })
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        [contentTargetKey]: {
          orcaChatId: 'chat-dm',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    channel,
    cli: mappingCli([]).cli
  })
  try {
    const result = (await worker.request('mapping.send', {
      key: contentTargetKey,
      text: '**hello**',
      clientRequestId: 'http400-content'
    })) as ActionResult
    assert.equal(result.ok, true)
    assert.deepEqual(attempts, ['card', 'markdown'])
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send does not guard a final rate-limit rejection that was not sent', async () => {
  const channel = fakeChannel([])
  let calls = 0
  Object.assign(channel.channel, {
    async send() {
      calls += 1
      if (calls <= 3) {
        throw Object.assign(new Error('too many requests'), { code: 'rate_limited' })
      }
      return { messageId: 'om_after_rate_limit' }
    }
  })
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_rate_limit: {
          orcaChatId: 'chat-dm',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    channel,
    cli: mappingCli([]).cli,
    config: { replyCardMode: 'classic' }
  })
  try {
    const first = (await worker.request('mapping.send', {
      key: 'oc_rate_limit',
      text: 'rate limited body',
      clientRequestId: 'rate-limit-1'
    })) as ActionResult
    assert.equal(first.ok, false)
    assert.equal(first.uncertain, undefined)
    assert.equal(first.partial, false)
    assert.match(first.error ?? '', /请求过于频繁/)
    assert.equal(calls, 3)

    const retry = (await worker.request('mapping.send', {
      key: 'oc_rate_limit',
      text: 'rate limited body',
      clientRequestId: 'rate-limit-2'
    })) as ActionResult
    assert.equal(retry.ok, true)
    assert.equal(calls, 4)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send accepts exactly 4000 characters at the direct-send boundary', async () => {
  const channel = fakeChannel([])
  const sends: Array<{ input: unknown; options: unknown }> = []
  Object.assign(channel.channel, {
    async send(_chat: string, input: unknown, options: unknown) {
      sends.push({ input, options })
      return { messageId: 'om_4000' }
    }
  })
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_limit: {
          orcaChatId: 'chat-dm',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    channel,
    cli: mappingCli([]).cli,
    config: { replyCardMode: 'classic' }
  })
  try {
    const text = 'a'.repeat(4000)
    const result = (await worker.request('mapping.send', {
      key: 'oc_limit',
      text,
      clientRequestId: 'limit-4000'
    })) as ActionResult
    assert.equal(result.ok, true)
    assert.equal(sends.length, 1)
    assert.deepEqual(sends[0]!.input, { markdown: text })
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send reports an explicit format rejection as not sent', async () => {
  const channel = fakeChannel([])
  let calls = 0
  Object.assign(channel.channel, {
    async send() {
      calls += 1
      const msg = 'The message does not support reply in thread.'
      throw Object.assign(new Error(msg), {
        code: 'format_error',
        cause: { response: { status: 400, data: { code: 230071, msg } } }
      })
    }
  })
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_reject_fmt: {
          orcaChatId: 'chat-dm',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    channel,
    cli: mappingCli([]).cli
  })
  try {
    const result = (await worker.request('mapping.send', {
      key: 'oc_reject_fmt',
      text: 'hello'
    })) as ActionResult
    assert.equal(result.ok, false)
    assert.ok(calls >= 1)
    assert.match(result.error ?? '', /消息未发送/)
    assert.match(result.error ?? '', /format_error/)
    assert.equal((result.error ?? '').includes('可能已发送'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send reports a target_revoked rejection as not sent', async () => {
  const channel = fakeChannel([])
  let calls = 0
  Object.assign(channel.channel, {
    async send() {
      calls += 1
      const msg = 'The message was withdrawn.'
      throw Object.assign(new Error(msg), {
        code: 'target_revoked',
        cause: { response: { status: 400, data: { code: 230011, msg } } }
      })
    }
  })
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_reject_revoked: {
          orcaChatId: 'chat-dm',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    channel,
    cli: mappingCli([]).cli
  })
  try {
    const result = (await worker.request('mapping.send', {
      key: 'oc_reject_revoked',
      text: 'hello'
    })) as ActionResult
    assert.equal(result.ok, false)
    assert.equal(calls, 1)
    assert.match(result.error ?? '', /消息未发送/)
    assert.match(result.error ?? '', /target_revoked/)
    assert.equal((result.error ?? '').includes('可能已发送'), false)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send accepts exactly 4000 characters in the default smart mode', async () => {
  const channel = fakeChannel([])
  const sends: Array<{ chatId: string; input: unknown; options: unknown }> = []
  Object.assign(channel.channel, {
    async send(chatId: string, input: unknown, options: unknown) {
      sends.push({ chatId, input, options })
      return { messageId: `om_${sends.length}` }
    }
  })
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        oc_limit_smart: {
          orcaChatId: 'chat-dm',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    channel,
    cli: mappingCli([]).cli
  })
  try {
    const text = 'a'.repeat(4000)
    const result = (await worker.request('mapping.send', {
      key: 'oc_limit_smart',
      text,
      clientRequestId: 'limit-smart-4000'
    })) as ActionResult
    assert.equal(result.ok, true)
    assert.equal(sends.length, 1, '4000 characters must fit one Card 2.0 message')
    assert.equal(sends[0]!.chatId, 'oc_limit_smart')
    assert.equal(sends[0]!.options, undefined)
    const card = (
      sends[0]!.input as {
        card?: { schema?: string; body?: { elements?: unknown[] } }
      }
    ).card
    assert.equal(card?.schema, '2.0')
    const markdown: string[] = []
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        for (const item of value) visit(item)
        return
      }
      if (!value || typeof value !== 'object') return
      const record = value as { tag?: unknown; content?: unknown; elements?: unknown }
      if (record.tag === 'markdown' && typeof record.content === 'string') {
        markdown.push(record.content)
      }
      if (Array.isArray(record.elements)) visit(record.elements)
    }
    visit(card?.body?.elements)
    assert.equal(markdown.join(''), text)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})

test('mapping.send lets the same clientRequestId resend after the 60-second partial cache expires', async () => {
  const key = 'oc_partial_ttl'
  const channel = fakeChannel([])
  const sends: Array<{ input: unknown; options: unknown }> = []
  let failSecond = true
  Object.assign(channel.channel, {
    async send(_chat: string, input: unknown, options: unknown) {
      sends.push({ input, options })
      if (failSecond && sends.length === 2) {
        throw Object.assign(new Error('timeout'), { code: 'send_timeout' })
      }
      return { messageId: `om_${sends.length}` }
    }
  })
  const cli = mappingCli([]).cli
  const { worker } = await connectedMappingWorker({
    storage: {
      mappings: {
        [key]: {
          orcaChatId: 'chat-dm',
          updatedAt: 100,
          scope: { chatType: 'p2p', botName: 'TestBot' }
        }
      }
    },
    channel,
    cli,
    config: { replyCardMode: 'smart' }
  })
  let clock = 5_000_000
  main.setRuntimeOverrides({
    channelFactory: () => channel.channel,
    cli: () => cli,
    now: () => clock
  })
  try {
    const report = Array.from({ length: 5 }, (_, i) =>
      `## Section ${i}\n\n| Check | Result |\n|---|---|\n| case-${i} | ${'pass '.repeat(85)}|`
    ).join('\n\n')
    const first = (await worker.request('mapping.send', {
      key,
      text: report,
      clientRequestId: 'ttl-id'
    })) as ActionResult
    assert.equal(first.ok, false)
    assert.equal(first.partial, true)
    assert.equal(sends.length, 2)
    clock += 30_000
    const cached = (await worker.request('mapping.send', {
      key,
      text: report,
      clientRequestId: 'ttl-id'
    })) as ActionResult
    assert.deepEqual(cached, first)
    assert.equal(sends.length, 2)
    failSecond = false
    clock += 30_001
    const resent = (await worker.request('mapping.send', {
      key,
      text: report,
      clientRequestId: 'ttl-id'
    })) as ActionResult
    assert.equal(resent.ok, true)
    assert.equal(sends.length, 4)
  } finally {
    main.resetRuntimeOverrides()
    await worker.deactivate()
  }
})
