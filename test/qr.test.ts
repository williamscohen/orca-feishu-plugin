// The QR authorization flow, driven by fake `registerApp`/QR renderers. The
// real SDK call opens a browser login, so it is always injected here.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  describeQrError,
  QrAuthManager,
  type QrAuthResult,
  type QrRegisterOptions,
  type QrRegisterResult,
  type QrStatusChange
} from '../src/qr'
import type { QrUpdateEvent } from '../src/protocol'

const AUTH_URL = 'https://accounts.feishu.cn/open-apis/authen/v1/qr?code=1'
const QR_DATA_URI = 'data:image/png;base64,ZmFrZS1xcg=='

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function recorder(): {
  events: QrUpdateEvent[]
  successes: QrAuthResult[]
  statuses: QrStatusChange[]
  onUpdate: (event: QrUpdateEvent) => void
  onSuccess: (result: QrAuthResult) => void
  onStatusChange: (event: QrStatusChange) => void
} {
  const events: QrUpdateEvent[] = []
  const successes: QrAuthResult[] = []
  const statuses: QrStatusChange[] = []
  return {
    events,
    successes,
    statuses,
    onUpdate: (event) => events.push(event),
    onSuccess: (result) => {
      successes.push(result)
    },
    onStatusChange: (event) => statuses.push(event)
  }
}

test('a successful scan hands the secret to the caller but never to a panel event', async () => {
  const log = recorder()
  let options: QrRegisterOptions | undefined
  const manager = new QrAuthManager({
    createSessionId: () => 'session-1',
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    onSuccess: log.onSuccess,
    register: async (input) => {
      options = input
      input.onQRCodeReady({ url: AUTH_URL, expireIn: 300 })
      return {
        client_id: 'cli_1',
        client_secret: 'secret-value',
        user_info: { open_id: 'ou_scan', tenant_brand: 'feishu' }
      }
    }
  })

  const start = await manager.start({ domain: 'feishu' })
  assert.equal(start.ok, true)
  assert.equal(start.sessionId, 'session-1')
  assert.equal(start.authUrl, AUTH_URL)
  assert.equal(start.qrDataUri, QR_DATA_URI)
  assert.equal(start.expireIn, 300)

  await flush()
  assert.deepEqual(log.successes, [
    { appId: 'cli_1', appSecret: 'secret-value', userOpenId: 'ou_scan', domain: 'feishu' }
  ])
  assert.ok(log.events.some((event) => event.status === 'success'))
  assert.equal(JSON.stringify(log.events).includes('secret-value'), false)
  assert.equal(JSON.stringify(log.events).includes(QR_DATA_URI), false)
  // The start result is panel-visible: it carries the QR image and URL, never the secret.
  assert.equal(JSON.stringify(start).includes('{{SECRET_izpoau7g6}}'), false)

  // The options match what the SDK expects (domain is a host string here).
  assert.equal(options?.domain, 'accounts.feishu.cn')
  assert.equal(options?.larkDomain, 'accounts.larksuite.com')
  assert.equal(options?.source, 'feishu-bridge')
  assert.equal(options?.appPreset?.name, 'Feishu Bridge')
  // `preset: false` drops the platform's default scopes; only this minimal,
  // explicit list is requested.
  assert.equal(options?.addons?.preset, false)
  assert.deepEqual(options?.addons?.scopes?.tenant, [
    'im:message',
    'im:message:send_as_bot',
    'im:message.p2p_msg:readonly',
    'im:message.group_at_msg:readonly',
    'im:message.reactions:write_only',
    'im:chat:readonly',
    'im:chat.members:read',
    'im:resource',
    'cardkit:card:write'
  ])
  assert.deepEqual(options?.addons?.events?.items?.tenant, [
    'im.message.receive_v1',
    'im.message.recalled_v1'
  ])
  // Decision-card taps reach the worker through the callback subscription;
  // no extra OAuth scope or event is added for it.
  assert.deepEqual(options?.addons?.callbacks?.items, ['card.action.trigger'])
  assert.equal(options?.addons?.scopes?.tenant?.includes('im:message.group_msg'), false)
})

test('tenant_brand lark selects the international domain', async () => {
  const log = recorder()
  let options: QrRegisterOptions | undefined
  const manager = new QrAuthManager({
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    onSuccess: log.onSuccess,
    register: async (input) => {
      options = input
      input.onQRCodeReady({ url: AUTH_URL, expireIn: 60 })
      return {
        client_id: 'cli_lark',
        client_secret: 'secret-lark',
        user_info: { open_id: 'ou_lark', tenant_brand: 'lark' }
      }
    }
  })

  const start = await manager.start({ domain: 'lark' })
  assert.equal(start.ok, true)
  await flush()
  assert.equal(options?.domain, 'accounts.larksuite.com')
  assert.deepEqual(log.successes, [
    { appId: 'cli_lark', appSecret: 'secret-lark', userOpenId: 'ou_lark', domain: 'lark' }
  ])
})

test('access_denied maps to a cancellation message', async () => {
  const log = recorder()
  const manager = new QrAuthManager({
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    onSuccess: log.onSuccess,
    register: async () => {
      throw { code: 'access_denied', description: 'user denied' }
    }
  })

  const start = await manager.start({ domain: 'feishu' })
  assert.equal(start.ok, false)
  assert.match(start.error ?? '', /取消授权/)
  assert.deepEqual(log.events.map((event) => event.status), ['error'])
  assert.match(log.events[0]?.error ?? '', /取消授权/)
  assert.deepEqual(log.successes, [])
})

test('expired_token maps to an expiry message', async () => {
  const log = recorder()
  const manager = new QrAuthManager({
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    register: async () => {
      throw { code: 'expired_token', description: 'expired' }
    }
  })

  const start = await manager.start({ domain: 'feishu' })
  assert.equal(start.ok, false)
  assert.match(start.error ?? '', /过期/)
})

test('abort is silent: no error event is posted', async () => {
  const log = recorder()
  const manager = new QrAuthManager({
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    register: async () => {
      throw { code: 'abort', description: 'aborted' }
    }
  })

  const start = await manager.start({ domain: 'feishu' })
  assert.equal(start.ok, false)
  assert.deepEqual(log.events, [])
})

test('a QR code that never arrives times out, aborts and drops the session', async () => {
  const log = recorder()
  let signal: AbortSignal | undefined
  const manager = new QrAuthManager({
    qrTimeoutMs: 10,
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    register: (options) => {
      signal = options.signal
      return new Promise(() => {})
    }
  })

  const start = await manager.start({ domain: 'feishu' })
  assert.equal(start.ok, false)
  assert.match(start.error ?? '', /超时/)
  assert.equal(signal?.aborted, true)
  assert.deepEqual(log.events.map((event) => event.status), ['error'])

  // The session is gone: cancelling it again posts nothing.
  manager.cancelAll()
  assert.equal(log.events.length, 1)
})

test('a QR rendering failure degrades to the authorization URL and keeps the session', async () => {
  const log = recorder()
  let signal: AbortSignal | undefined
  const pending = deferred<QrRegisterResult>()
  const manager = new QrAuthManager({
    createSessionId: () => 'session-render',
    renderQr: async () => {
      throw new Error('render failed')
    },
    onUpdate: log.onUpdate,
    onSuccess: log.onSuccess,
    register: (options) => {
      signal = options.signal
      options.onQRCodeReady({ url: AUTH_URL, expireIn: 60 })
      return pending.promise
    }
  })

  const start = await manager.start({ domain: 'feishu' })
  // The link is still the authorization artifact: no error, no QR text.
  assert.equal(start.ok, true)
  assert.equal(start.authUrl, AUTH_URL)
  assert.equal(start.qrDataUri, undefined)
  assert.equal(signal?.aborted, false)

  pending.resolve({
    client_id: 'cli_render',
    client_secret: 'cred-render',
    user_info: { open_id: 'ou_render', tenant_brand: 'feishu' }
  })
  await flush()
  assert.ok(log.events.some((event) => event.status === 'success'))

  // The session is removed after success, so cancelAll is a no-op.
  manager.cancelAll()
  assert.equal(log.events.filter((event) => event.status === 'cancelled').length, 0)
})

test('cancel stops the in-flight session and reports cancelled once', async () => {
  const log = recorder()
  let signal: AbortSignal | undefined
  const manager = new QrAuthManager({
    createSessionId: () => 'session-cancel',
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    register: (options) => {
      signal = options.signal
      options.onQRCodeReady({ url: AUTH_URL, expireIn: 60 })
      return new Promise(() => {})
    }
  })

  const start = await manager.start({ domain: 'feishu' })
  assert.equal(start.ok, true)
  manager.cancel('session-cancel')
  assert.deepEqual(log.events.map((event) => event.status), ['polling', 'cancelled'])
  assert.equal(signal?.aborted, true)
  manager.cancel('session-cancel')
  assert.equal(log.events.filter((event) => event.status === 'cancelled').length, 1)
})

test('cancelAll stops every open session', async () => {
  const log = recorder()
  let next = 0
  const manager = new QrAuthManager({
    createSessionId: () => `session-${++next}`,
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    register: (options) => {
      options.onQRCodeReady({ url: AUTH_URL, expireIn: 60 })
      return new Promise(() => {})
    }
  })

  assert.equal((await manager.start({ domain: 'feishu' })).ok, true)
  assert.equal((await manager.start({ domain: 'lark' })).ok, true)
  manager.cancelAll()
  assert.deepEqual(
    log.events.filter((event) => event.status === 'cancelled').map((event) => event.sessionId),
    ['session-1', 'session-2']
  )
})

test('SDK status changes are forwarded with the session id', async () => {
  const log = recorder()
  const ready = deferred<void>()
  const manager = new QrAuthManager({
    createSessionId: () => 'session-status',
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    onStatusChange: log.onStatusChange,
    register: async (options) => {
      options.onStatusChange?.({ status: 'slow_down' })
      options.onStatusChange?.({ status: 'domain_switched' })
      ready.resolve()
      options.onQRCodeReady({ url: AUTH_URL, expireIn: 60 })
      return {
        client_id: 'cli_status',
        client_secret: 'secret-status',
        user_info: { open_id: 'ou_status', tenant_brand: 'feishu' }
      }
    }
  })

  await manager.start({ domain: 'feishu' })
  await ready.promise
  assert.deepEqual(log.statuses, [
    { sessionId: 'session-status', status: 'slow_down' },
    { sessionId: 'session-status', status: 'domain_switched' }
  ])
})

test('a persistence failure is reported as an error and never logs the secret', async () => {
  const log = recorder()
  const logs: string[] = []
  const manager = new QrAuthManager({
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    log: (message) => logs.push(message),
    onSuccess: () => {
      throw new Error('keyring unavailable')
    },
    register: async (options) => {
      options.onQRCodeReady({ url: AUTH_URL, expireIn: 60 })
      return {
        client_id: 'cli_fail',
        client_secret: 'secret-should-not-leak',
        user_info: { open_id: 'ou_fail', tenant_brand: 'feishu' }
      }
    }
  })

  await flush()
  const start = await manager.start({ domain: 'feishu' })
  assert.equal(start.ok, true)
  await flush()
  assert.ok(log.events.some((event) => event.status === 'error'))
  assert.equal(JSON.stringify(log.events).includes('secret-should-not-leak'), false)
  assert.equal(logs.join(' ').includes('secret-should-not-leak'), false)
})

test('TLS trust failures map to an actionable message within the panel limit', () => {
  const messages = [
    'self signed certificate in certificate chain',
    'unable to get local issuer certificate',
    'unable to verify the first certificate'
  ]
  for (const message of messages) {
    const mapped = describeQrError(new Error(message)) ?? ''
    assert.match(mapped, /证书链不受信任/)
    assert.match(mapped, /NODE_EXTRA_CA_CERTS/)
    assert.ok(mapped.length <= 300)
  }
  assert.match(
    describeQrError({ code: 'SELF_SIGNED_CERT_IN_CHAIN', description: 'x' }) ?? '',
    /证书链不受信任/
  )
})

test('a TLS failure keeps the raw SDK text in the log but not in the panel message', async () => {
  const log = recorder()
  const logs: string[] = []
  const raw = 'self signed certificate in certificate chain'
  const manager = new QrAuthManager({
    renderQr: async () => QR_DATA_URI,
    onUpdate: log.onUpdate,
    log: (message) => logs.push(message),
    register: async () => {
      throw new Error(raw)
    }
  })

  const start = await manager.start({ domain: 'feishu' })
  assert.equal(start.ok, false)
  assert.match(start.error ?? '', /证书链不受信任/)
  assert.equal((start.error ?? '').includes(raw), false)
  assert.match(logs.join(' '), new RegExp(raw))
  assert.deepEqual(log.events.map((event) => event.status), ['error'])
})
