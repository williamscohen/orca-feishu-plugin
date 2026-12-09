// Runs the built worker entry (dist/main.mjs) against Orca's mock host, without
// Feishu: no credentials means it never opens a network connection. The Orca
// test loader only allows relative imports and "orca", so import the bundle:
// the sources import @larksuite/channel and cannot load there directly.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mockHost, mountWorker } from 'orca/testing'
import type { ActionResult } from '../src/protocol'
import type { QrRegisterOptions, QrRegisterResult } from '../src/qr'

/** The QR flow's side effects, replaced so tests never open a browser or a connection. */
interface QrOverrides {
  register?: (options: QrRegisterOptions) => Promise<QrRegisterResult>
  renderQr?: (url: string) => Promise<string>
  connect?: () => Promise<ActionResult>
}

// A variable keeps TypeScript from statically resolving the untyped bundle.
const bundlePath = '../dist/main.mjs'
const main = (await import(bundlePath)) as unknown as Parameters<typeof mountWorker>[0] & {
  setQrRuntimeOverrides: (overrides: QrOverrides) => void
  resetQrRuntimeOverrides: () => void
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

const EMPTY_CONFIG = {
  appId: '',
  domain: 'feishu',
  botName: '',
  dmAllowlist: [],
  groupsEnabled: false,
  groupAllowlist: [],
  groupSenderAllowlist: [],
  groupReplyMode: 'in-place',
  routableBots: [],
  onItReaction: true,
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

test('qr.start saves the secret, config and DM allowlist, then connects', async () => {
  let connects = 0
  main.setQrRuntimeOverrides({
    renderQr: async () => 'data:image/png;base64,ZmFrZS1xcg==',
    register: async (options) => {
      options.onQRCodeReady({ url: 'https://accounts.feishu.cn/qr/1', expireIn: 300 })
      return {
        client_id: 'cli_qr',
        client_secret: 'credential-under-test',
        user_info: { open_id: 'ou_scan', tenant_brand: 'feishu' }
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
    const start = (await worker.request('qr.start', { domain: 'feishu' })) as {
      ok: boolean
      sessionId?: string
      authUrl?: string
      qrDataUri?: string
    }
    assert.equal(start.ok, true)
    assert.ok(start.sessionId)
    assert.ok(start.authUrl)
    assert.equal(start.qrDataUri, 'data:image/png;base64,ZmFrZS1xcg==')

    await waitFor(() => host.data().secrets?.appSecret === 'credential-under-test')
    await waitFor(() => connects === 1)

    const view = (await worker.request('config.get')) as unknown as Record<string, unknown>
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
    assert.equal(JSON.stringify(worker.posts).includes('credential-under-test'), false)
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
    const view = (await worker.request('config.get')) as unknown as Record<string, unknown>
    assert.equal(view.appId, '')
    assert.equal(view.hasSecret, false)
    assert.deepEqual(view.dmAllowlist, [])
  } finally {
    await worker.deactivate()
    main.resetQrRuntimeOverrides()
  }
})

test('the status bar tooltip follows the live summary and feishu.status refreshes it', async () => {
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
    const updates = host.callsOf('statusBar.update') as Array<{ tooltip?: string }>
    const tooltip = updates.at(-1)?.tooltip ?? ''
    assert.match(tooltip, /Feishu Bridge/)
    assert.match(tooltip, /Bot：TestBot/)
    assert.match(tooltip, /未连接/)
    // The tooltip never carries the App Secret.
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
