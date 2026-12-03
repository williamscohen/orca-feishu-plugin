// Runs the built worker entry (dist/main.mjs) against Orca's mock host, without
// Feishu: no credentials means it never opens a network connection. The Orca
// test loader only allows relative imports and "orca", so import the bundle:
// the sources import @larksuite/channel and cannot load there directly.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mockHost, mountWorker } from 'orca/testing'

// A variable keeps TypeScript from statically resolving the untyped bundle.
const bundlePath = '../dist/main.mjs'
const main = (await import(bundlePath)) as unknown as Parameters<typeof mountWorker>[0]

const EMPTY_CONFIG = {
  appId: '',
  botName: '',
  dmAllowlist: [],
  groupsEnabled: false,
  groupAllowlist: [],
  groupSenderAllowlist: [],
  showProgress: false,
  replyTimeoutMinutes: 2,
  hasSecret: false
}

test('the worker starts disconnected and reads the default config', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    assert.deepEqual(await worker.request('config.get'), EMPTY_CONFIG)
    const status = (await worker.request('status.get')) as { state: string }
    assert.equal(status.state, 'disconnected')
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('config is saved to storage and the app secret never comes back', async () => {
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

    const afterConfig = (await worker.request('config.get')) as unknown as Record<string, unknown>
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

    const afterSecret = (await worker.request('config.get')) as unknown as Record<string, unknown>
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

    const view = (await worker.request('config.get')) as unknown as Record<string, unknown>
    assert.equal(view.appId, 'cli_example')
    assert.deepEqual(view.dmAllowlist, ['ou_a'])
    assert.equal(Object.hasOwn(view, 'skipReconnect'), false)

    const stored = host.data().storage.config as Record<string, unknown>
    assert.equal(stored.appId, 'cli_example')
    assert.equal(Object.hasOwn(stored, 'skipReconnect'), false)
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('the reply timeout is saved and returned; the secret still never comes back', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const saved = (await worker.request('config.save', {
      appId: 'cli_example',
      botName: 'TestBot',
      dmAllowlist: [],
      groupsEnabled: false,
      groupAllowlist: [],
      groupSenderAllowlist: [],
      showProgress: false,
      replyTimeoutMinutes: 10
    })) as { ok: boolean }
    assert.equal(saved.ok, true)

    const view = (await worker.request('config.get')) as unknown as Record<string, unknown>
    assert.equal(view.replyTimeoutMinutes, 10)
    assert.equal(view.hasSecret, false)
    assert.equal(JSON.stringify(view).includes('secret'), false)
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

test('connect without credentials reports an error and opens no connection', async () => {
  const host = mockHost({ results: { 'secrets.protection': { status: 'os-keyring' } } })
  const worker = await mountWorker(main, { host })
  try {
    const result = (await worker.request('bridge.connect')) as { ok: boolean; error?: string }
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /App ID/)
    const status = (await worker.request('status.get')) as { state: string; error: string | null }
    assert.equal(status.state, 'error')
    assert.ok(status.error)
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
