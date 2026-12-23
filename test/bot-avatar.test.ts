import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AVATAR_MAX_BYTES,
  AVATAR_MAX_DATA_URI_LENGTH,
  CHAT_AVATAR_CACHE_MAX_ENTRIES,
  CHAT_AVATAR_CACHE_TTL_MS,
  CHAT_AVATAR_CONCURRENCY,
  CHAT_AVATAR_MAX_BYTES,
  CHAT_AVATAR_MAX_UNCACHED_PER_LIST,
  CHAT_AVATAR_TIMEOUT_MS,
  ChatAvatarCache,
  avatarDataUriFor,
  avatarMimeForKind,
  detectAvatarImageKind,
  downloadAvatarImage,
  fetchBotAvatar,
  fetchChatAvatars,
  isAllowedAvatarHost,
  isLogLevel,
  isPublicUnicastAddress,
  normalizeAvatarHostname,
  normalizeCachedAvatar,
  parseBotInfoResponse,
  pinnedLookup,
  requestBotInfo,
  resolvePublicAvatarAddresses,
  validateAvatarUrl,
  type AvatarHttpRequestFn,
  type AvatarHttpResponse,
  type AvatarLookupFn
} from '../src/bot-avatar'

const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
])
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46])
const GIF87 = Buffer.from('GIF87a\x01\x00\x01\x00', 'binary')
const GIF89 = Buffer.from('GIF89a\x01\x00\x01\x00', 'binary')
const WEBP = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x10, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP', 'ascii'),
  Buffer.from('VP8 ', 'ascii')
])

const PUBLIC_V4 = '93.184.216.34'
const PUBLIC_V4_B = '1.1.1.1'
const PUBLIC_V6 = '2606:4700:4700::1111'

function lookupWith(addresses: string[]): AvatarLookupFn {
  return (_hostname, _options, callback) => {
    callback(
      null,
      addresses.map((address) => ({
        address,
        family: address.includes(':') ? (6 as const) : (4 as const)
      }))
    )
  }
}

interface MockResponseSpec {
  statusCode?: number
  headers?: Record<string, string>
  chunks?: Buffer[]
  emitEnd?: boolean
}

function makeResponse(spec: MockResponseSpec): {
  response: AvatarHttpResponse
  emit: (event: string, ...args: unknown[]) => void
  destroyed: () => boolean
} {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  let destroyed = false
  const response: AvatarHttpResponse = {
    statusCode: spec.statusCode,
    headers: spec.headers,
    on(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return response
    },
    destroy() {
      destroyed = true
    }
  }
  const emit = (event: string, ...args: unknown[]): void => {
    for (const listener of listeners.get(event) ?? []) listener(...args)
  }
  return { response, emit, destroyed: () => destroyed }
}

interface MockRequestOptions {
  specs: MockResponseSpec[]
  onOptions?: (options: Record<string, unknown>) => void
  throwOnRequest?: boolean
  requestError?: Error
}

function mockRequest(
  input: MockRequestOptions
): { request: AvatarHttpRequestFn; calls: Array<Record<string, unknown>>; destroyed: () => number } {
  const calls: Array<Record<string, unknown>> = []
  let destroyed = 0
  let index = 0
  const request: AvatarHttpRequestFn = (options, callback) => {
    calls.push(options)
    input.onOptions?.(options)
    if (input.throwOnRequest) throw new Error('request failed')
    const reqListeners = new Map<string, Array<(...args: unknown[]) => void>>()
    const req = {
      on(event: string, listener: (...args: unknown[]) => void) {
        const list = reqListeners.get(event) ?? []
        list.push(listener)
        reqListeners.set(event, list)
        return req
      },
      end() {
        if (input.requestError) {
          for (const listener of reqListeners.get('error') ?? []) listener(input.requestError)
          return
        }
        const spec = input.specs[index] ?? input.specs[input.specs.length - 1] ?? {}
        index += 1
        if (!spec) return
        const { response, emit } = makeResponse(spec)
        callback(response)
        if (spec.emitEnd === false) return
        for (const chunk of spec.chunks ?? []) emit('data', chunk)
        emit('end')
      },
      destroy() {
        destroyed += 1
      }
    }
    return req as unknown as ReturnType<AvatarHttpRequestFn>
  }
  return { request, calls, destroyed: () => destroyed }
}

// ---------------------------------------------------------------------------
// URL + hostname guards
// ---------------------------------------------------------------------------

test('validateAvatarUrl accepts only https default-port official subdomains', () => {
  const ok = [
    'https://sf3-cn.feishucdn.com/obj/avatar.png',
    'https://a.b.larksuitecdn.com/x/y?z=1',
    'https://p3.byteimg.com/obj/abc~tplv.webp',
    'https://www.feishu.cn/avatar.jpg',
    'https://open.larksuite.com/static/avatar.gif'
  ]
  for (const url of ok) {
    assert.ok(validateAvatarUrl(url), `expected allowed: ${url}`)
  }
  const rejected = [
    'http://sf3-cn.feishucdn.com/avatar.png',
    'https://sf3-cn.feishucdn.com:8443/avatar.png',
    'https://user:pass@sf3-cn.feishucdn.com/avatar.png',
    'https://user@sf3-cn.feishucdn.com/avatar.png',
    'https://127.0.0.1/avatar.png',
    'https://[::1]/avatar.png',
    'https://feishucdn.com/avatar.png',
    'https://evilfeishucdn.com/avatar.png',
    'https://a.feishucdn.com.evil.com/avatar.png',
    'https://a.feishucdn.com/avatar.png ',
    ' https://a.feishucdn.com/avatar.png',
    'https://a.feishucdn.com/avatar\n.png',
    'https://a.feishucdn.com/avatar\u0000.png',
    'ftp://a.feishucdn.com/avatar.png',
    'javascript:alert(1)',
    '',
    'not a url',
    `https://a.feishucdn.com/${'a'.repeat(3000)}`
  ]
  for (const url of rejected) {
    assert.equal(validateAvatarUrl(url), null, `expected rejected: ${url}`)
  }
  assert.equal(validateAvatarUrl(undefined), null)
  assert.equal(validateAvatarUrl(42), null)
})

test('normalizeAvatarHostname lowercases and strips trailing dots', () => {
  assert.equal(normalizeAvatarHostname('SF3-CN.FeishuCDN.com.'), 'sf3-cn.feishucdn.com')
  assert.equal(normalizeAvatarHostname('...'), null)
  assert.equal(normalizeAvatarHostname('a..b.com'), null)
  assert.equal(normalizeAvatarHostname('a.b.com:443'), null)
  assert.equal(normalizeAvatarHostname('.a.com'), null)
  assert.equal(normalizeAvatarHostname('a b.com'), null)
  assert.equal(normalizeAvatarHostname(''), null)
})

test('isAllowedAvatarHost requires a non-empty subdomain prefix', () => {
  assert.equal(isAllowedAvatarHost('sf3-cn.feishucdn.com'), true)
  assert.equal(isAllowedAvatarHost('SF3-CN.FEISHUCDN.COM.'), true)
  assert.equal(isAllowedAvatarHost('feishucdn.com'), false)
  assert.equal(isAllowedAvatarHost('.feishucdn.com'), false)
  assert.equal(isAllowedAvatarHost('notfeishucdn.com'), false)
  assert.equal(isAllowedAvatarHost('feishucdn.com.evil.test'), false)
})

test('isPublicUnicastAddress allows only public unicast literals', () => {
  const publicAddresses = [
    PUBLIC_V4,
    PUBLIC_V4_B,
    '8.8.8.8',
    '172.32.0.1',
    '192.169.0.1',
    PUBLIC_V6,
    '2001:4860:4860::8888',
    '2002:0808:0808::1'
  ]
  for (const address of publicAddresses) {
    assert.equal(isPublicUnicastAddress(address), true, `expected public: ${address}`)
  }
  const privateAddresses = [
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '100.127.255.255',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.0.0.1',
    '192.0.2.1',
    '192.168.1.1',
    '198.18.0.1',
    '198.19.255.255',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '::ffff:8.8.8.8',
    '::ffff:127.0.0.1',
    '2001:db8::1',
    '2002:7f00:0001::1',
    '64:ff9b::1',
    'not-an-ip',
    '127.0.0.1%eth0'
  ]
  for (const address of privateAddresses) {
    assert.equal(isPublicUnicastAddress(address), false, `expected refused: ${address}`)
  }
  assert.equal(isPublicUnicastAddress(undefined), false)
})

test('pinnedLookup never re-resolves and honours the all option', async () => {
  const lookup = pinnedLookup([{ address: PUBLIC_V4, family: 4 }])
  const single = await new Promise<{ address?: unknown; family?: unknown }>((resolve) => {
    lookup('anything.example', {}, (error, address, family) => {
      assert.equal(error, null)
      resolve({ address, family })
    })
  })
  assert.deepEqual(single, { address: PUBLIC_V4, family: 4 })
  const all = await new Promise<unknown>((resolve) => {
    lookup('anything.example', { all: true }, (error, addresses) => {
      assert.equal(error, null)
      resolve(addresses)
    })
  })
  assert.deepEqual(all, [{ address: PUBLIC_V4, family: 4 }])
  const empty = await new Promise<Error | null | undefined>((resolve) => {
    pinnedLookup([])('anything.example', {}, (error) => resolve(error))
  })
  assert.ok(empty instanceof Error)
})

test('resolvePublicAvatarAddresses rejects any non-public answer', async () => {
  const good = await resolvePublicAvatarAddresses('a.feishucdn.com', lookupWith([PUBLIC_V4, PUBLIC_V6]))
  assert.deepEqual(good, [
    { address: PUBLIC_V4, family: 4 },
    { address: PUBLIC_V6, family: 6 }
  ])
  const mixed = await resolvePublicAvatarAddresses(
    'a.feishucdn.com',
    lookupWith([PUBLIC_V4, '10.0.0.5'])
  )
  assert.equal(mixed, null)
  const none = await resolvePublicAvatarAddresses('a.feishucdn.com', lookupWith([]))
  assert.equal(none, null)
  const failing: AvatarLookupFn = (_host, _options, callback) => {
    callback(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }))
  }
  assert.equal(await resolvePublicAvatarAddresses('a.feishucdn.com', failing), null)
  const wrongFamily: AvatarLookupFn = (_host, _options, callback) => {
    callback(null, [{ address: PUBLIC_V4, family: 6 }])
  }
  assert.equal(await resolvePublicAvatarAddresses('a.feishucdn.com', wrongFamily), null)
  const throwing: AvatarLookupFn = () => {
    throw new Error('boom')
  }
  assert.equal(await resolvePublicAvatarAddresses('a.feishucdn.com', throwing), null)
})

// ---------------------------------------------------------------------------
// Magic bytes + data URI
// ---------------------------------------------------------------------------

test('detectAvatarImageKind uses magic bytes only', () => {
  assert.equal(detectAvatarImageKind(PNG), 'png')
  assert.equal(detectAvatarImageKind(JPEG), 'jpeg')
  assert.equal(detectAvatarImageKind(GIF87), 'gif')
  assert.equal(detectAvatarImageKind(GIF89), 'gif')
  assert.equal(detectAvatarImageKind(WEBP), 'webp')
  assert.equal(detectAvatarImageKind(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null)
  assert.equal(detectAvatarImageKind(Buffer.from('<!doctype html><html></html>')), null)
  assert.equal(detectAvatarImageKind(Buffer.from('GIF88a')), null)
  assert.equal(detectAvatarImageKind(Buffer.from('RIFFxxxxWAVE')), null)
  assert.equal(detectAvatarImageKind(Buffer.alloc(0)), null)
  assert.equal(detectAvatarImageKind(Buffer.from([0x89, 0x50, 0x4e, 0x47])), null)
})

test('avatar data URIs carry the magic-derived MIME type', () => {
  for (const [buffer, mime] of [
    [PNG, 'image/png'],
    [JPEG, 'image/jpeg'],
    [GIF89, 'image/gif'],
    [WEBP, 'image/webp']
  ] as const) {
    const kind = detectAvatarImageKind(buffer)
    assert.ok(kind)
    assert.equal(avatarMimeForKind(kind), mime)
    const uri = avatarDataUriFor(buffer, kind)
    assert.ok(uri.startsWith(`data:${mime};base64,`))
    assert.equal(Buffer.from(uri.slice(`data:${mime};base64,`.length), 'base64').equals(buffer), true)
  }
})

// ---------------------------------------------------------------------------
// Bot info
// ---------------------------------------------------------------------------

test('parseBotInfoResponse is defensive about codes, shapes and names', () => {
  assert.deepEqual(
    parseBotInfoResponse({ code: 0, bot: { avatar_url: 'https://a.feishucdn.com/x.png', app_name: ' 测试机器人 ' } }),
    { avatarUrl: 'https://a.feishucdn.com/x.png', botDisplayName: '测试机器人' }
  )
  assert.deepEqual(parseBotInfoResponse({ bot: { avatar_url: 'https://a.feishucdn.com/x.png' } }), {
    avatarUrl: 'https://a.feishucdn.com/x.png'
  })
  // Control characters and extra whitespace collapse through sanitizeAppName.
  const sanitized = parseBotInfoResponse({
    code: 0,
    bot: { avatar_url: 'https://a.feishucdn.com/x.png', app_name: 'A\n\tB   C' }
  })
  assert.ok(sanitized?.botDisplayName)
  assert.equal(/[\u0000-\u001f]/.test(sanitized.botDisplayName ?? ''), false)
  assert.equal(parseBotInfoResponse({ code: 99991663, bot: { avatar_url: 'https://a.feishucdn.com/x.png' } }), null)
  assert.equal(parseBotInfoResponse({ code: '0', bot: { avatar_url: 'https://a.feishucdn.com/x.png' } }), null)
  assert.equal(parseBotInfoResponse({ code: 0 }), null)
  assert.equal(parseBotInfoResponse({ code: 0, bot: {} }), null)
  assert.equal(parseBotInfoResponse({ code: 0, bot: { avatar_url: '   ' } }), null)
  assert.equal(parseBotInfoResponse({ code: 0, bot: { avatar_url: 123 } }), null)
  assert.equal(parseBotInfoResponse([]), null)
  assert.equal(parseBotInfoResponse(null), null)
  assert.equal(parseBotInfoResponse('x'), null)
})

test('requestBotInfo reads /open-apis/bot/v3/info through the live channel', async () => {
  const calls: Array<Record<string, unknown>> = []
  const channel = {
    rawClient: {
      async request(options: Record<string, unknown>) {
        calls.push(options)
        return { code: 0, bot: { avatar_url: 'https://a.feishucdn.com/x.png', app_name: 'Bot' } }
      }
    }
  }
  const result = await requestBotInfo(channel)
  assert.deepEqual(result, {
    ok: true,
    avatarUrl: 'https://a.feishucdn.com/x.png',
    botDisplayName: 'Bot'
  })
  assert.deepEqual(calls, [
    { method: 'GET', url: '/open-apis/bot/v3/info', timeout: 4000 }
  ])

  const failing = {
    rawClient: {
      async request() {
        throw new Error('network down')
      }
    }
  }
  assert.deepEqual(await requestBotInfo(failing), { ok: false })
  assert.deepEqual(await requestBotInfo({}), { ok: false })
  const nonZero = {
    rawClient: {
      async request() {
        return { code: 10003, bot: { avatar_url: 'https://a.feishucdn.com/x.png' } }
      }
    }
  }
  assert.deepEqual(await requestBotInfo(nonZero), { ok: false })
})

// ---------------------------------------------------------------------------
// Download guard chain
// ---------------------------------------------------------------------------

test('downloadAvatarImage returns a bounded data URI and uses pinned TLS lookup', async () => {
  const mock = mockRequest({
    specs: [{ statusCode: 200, headers: { 'content-type': 'image/png' }, chunks: [PNG] }]
  })
  const result = await downloadAvatarImage('https://sf3-cn.feishucdn.com/obj/a.png?x=1', {
    lookup: lookupWith([PUBLIC_V4]),
    request: mock.request
  })
  assert.equal(result.ok, true)
  if (result.ok) {
    assert.equal(result.mime, 'image/png')
    assert.equal(result.bytes, PNG.length)
    assert.equal(result.avatarDataUri, `data:image/png;base64,${PNG.toString('base64')}`)
  }
  assert.equal(mock.calls.length, 1)
  const options = mock.calls[0]!
  assert.equal(options.protocol, 'https:')
  assert.equal(options.hostname, 'sf3-cn.feishucdn.com')
  assert.equal(options.port, 443)
  assert.equal(options.path, '/obj/a.png?x=1')
  assert.equal(options.method, 'GET')
  assert.equal(options.minVersion, 'TLSv1.2')
  // TLS verification stays on: no custom CA and never rejectUnauthorized: false.
  assert.equal('ca' in options, false)
  assert.equal('rejectUnauthorized' in options, false)
  const lookup = options.lookup as AvatarLookupFn
  const pinned = await new Promise<unknown>((resolve) => {
    lookup('sf3-cn.feishucdn.com', { all: true }, (_error, address) => resolve(address))
  })
  assert.deepEqual(pinned, [{ address: PUBLIC_V4, family: 4 }])
})

test('downloadAvatarImage accepts all four allowed magic-byte types', async () => {
  for (const [buffer, mime] of [
    [PNG, 'image/png'],
    [JPEG, 'image/jpeg'],
    [GIF87, 'image/gif'],
    [GIF89, 'image/gif'],
    [WEBP, 'image/webp']
  ] as const) {
    const mock = mockRequest({ specs: [{ statusCode: 200, chunks: [buffer] }] })
    const result = await downloadAvatarImage('https://a.feishucdn.com/a', {
      lookup: lookupWith([PUBLIC_V4]),
      request: mock.request
    })
    assert.equal(result.ok, true)
    if (result.ok) {
      assert.equal(result.mime, mime)
      assert.ok(result.avatarDataUri.startsWith(`data:${mime};base64,`))
    }
  }
})

test('downloadAvatarImage rejects invalid URLs and private DNS before any request', async () => {
  const mock = mockRequest({ specs: [{ statusCode: 200, chunks: [PNG] }] })
  let lookups = 0
  const lookup: AvatarLookupFn = (host, options, callback) => {
    lookups += 1
    lookupWith([PUBLIC_V4])(host, options, callback)
  }
  const invalid = await downloadAvatarImage('http://a.feishucdn.com/a.png', {
    lookup,
    request: mock.request
  })
  assert.deepEqual(invalid, { ok: false, reason: 'invalid_url' })
  const literal = await downloadAvatarImage('https://127.0.0.1/a.png', {
    lookup,
    request: mock.request
  })
  assert.deepEqual(literal, { ok: false, reason: 'invalid_url' })
  const privateDns = await downloadAvatarImage('https://a.feishucdn.com/a.png', {
    lookup: lookupWith(['10.0.0.5']),
    request: mock.request
  })
  assert.deepEqual(privateDns, { ok: false, reason: 'dns' })
  const mixedDns = await downloadAvatarImage('https://a.feishucdn.com/a.png', {
    lookup: lookupWith([PUBLIC_V4, '127.0.0.1']),
    request: mock.request
  })
  assert.deepEqual(mixedDns, { ok: false, reason: 'dns' })
  assert.equal(lookups, 0)
  assert.equal(mock.calls.length, 0)
})

test('downloadAvatarImage enforces size caps from content-length and streaming', async () => {
  const declared = mockRequest({
    specs: [{ statusCode: 200, headers: { 'content-length': String(AVATAR_MAX_BYTES + 1) }, chunks: [PNG] }]
  })
  const tooLargeDeclared = await downloadAvatarImage('https://a.feishucdn.com/a.png', {
    lookup: lookupWith([PUBLIC_V4]),
    request: declared.request
  })
  assert.deepEqual(tooLargeDeclared, { ok: false, reason: 'too_large' })

  const chunk = Buffer.alloc(64 * 1024, 0x41)
  const streamed = mockRequest({
    specs: [{ statusCode: 200, chunks: [PNG, ...Array.from({ length: 9 }, () => chunk)] }]
  })
  const tooLargeStream = await downloadAvatarImage('https://a.feishucdn.com/a.png', {
    lookup: lookupWith([PUBLIC_V4]),
    request: streamed.request
  })
  assert.deepEqual(tooLargeStream, { ok: false, reason: 'too_large' })

  const tiny = mockRequest({ specs: [{ statusCode: 200, chunks: [PNG] }] })
  const customCap = await downloadAvatarImage('https://a.feishucdn.com/a.png', {
    lookup: lookupWith([PUBLIC_V4]),
    request: tiny.request,
    maxBytes: 4
  })
  assert.deepEqual(customCap, { ok: false, reason: 'too_large' })
})

test('downloadAvatarImage rejects non-200 statuses and non-image bodies', async () => {
  const notFound = mockRequest({ specs: [{ statusCode: 404, chunks: [PNG] }] })
  assert.deepEqual(
    await downloadAvatarImage('https://a.feishucdn.com/a.png', {
      lookup: lookupWith([PUBLIC_V4]),
      request: notFound.request
    }),
    { ok: false, reason: 'http_status' }
  )
  for (const body of [
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    Buffer.from('<!doctype html><html><script>alert(1)</script></html>'),
    Buffer.from('plain text')
  ]) {
    const mock = mockRequest({
      specs: [{ statusCode: 200, headers: { 'content-type': 'image/png' }, chunks: [body] }]
    })
    assert.deepEqual(
      await downloadAvatarImage('https://a.feishucdn.com/a.png', {
        lookup: lookupWith([PUBLIC_V4]),
        request: mock.request
      }),
      { ok: false, reason: 'unsupported_type' }
    )
  }
  const empty = mockRequest({ specs: [{ statusCode: 200, chunks: [] }] })
  assert.deepEqual(
    await downloadAvatarImage('https://a.feishucdn.com/a.png', {
      lookup: lookupWith([PUBLIC_V4]),
      request: empty.request
    }),
    { ok: false, reason: 'unsupported_type' }
  )
})

test('downloadAvatarImage follows bounded redirects and revalidates each hop', async () => {
  // Relative Location resolves against the current hop and re-runs the full URL check.
  const lookups: string[] = []
  const lookup: AvatarLookupFn = (host, _options, callback) => {
    lookups.push(host)
    lookupWith([PUBLIC_V4])(host, _options, callback)
  }
  const relative = mockRequest({
    specs: [
      { statusCode: 302, headers: { location: '/next/avatar.png' } },
      { statusCode: 200, chunks: [PNG] }
    ]
  })
  const ok = await downloadAvatarImage('https://a.feishucdn.com/start.png', {
    lookup,
    request: relative.request
  })
  assert.equal(ok.ok, true)
  assert.deepEqual(lookups, ['a.feishucdn.com', 'a.feishucdn.com'])
  assert.equal(relative.calls[1]!.path, '/next/avatar.png')
  // Cross-host redirect within the allowlist is re-resolved.
  const cross = mockRequest({
    specs: [
      { statusCode: 301, headers: { location: 'https://b.byteimg.com/real.png' } },
      { statusCode: 200, chunks: [WEBP] }
    ]
  })
  const crossResult = await downloadAvatarImage('https://a.feishucdn.com/start.png', {
    lookup,
    request: cross.request
  })
  assert.equal(crossResult.ok, true)
  assert.deepEqual(lookups, ['a.feishucdn.com', 'a.feishucdn.com', 'a.feishucdn.com', 'b.byteimg.com'])
  assert.equal(cross.calls[1]!.hostname, 'b.byteimg.com')

  // Redirect to a disallowed host or downgrade is refused without a second request.
  for (const location of ['https://evil.test/a.png', 'http://a.feishucdn.com/a.png', 'https://127.0.0.1/a.png']) {
    const mock = mockRequest({
      specs: [
        { statusCode: 302, headers: { location } },
        { statusCode: 200, chunks: [PNG] }
      ]
    })
    const rejected = await downloadAvatarImage('https://a.feishucdn.com/start.png', {
      lookup: lookupWith([PUBLIC_V4]),
      request: mock.request
    })
    assert.deepEqual(rejected, { ok: false, reason: 'invalid_url' }, location)
    assert.equal(mock.calls.length, 1)
  }

  // 3 redirects exceed the cap of 2.
  const tooMany = mockRequest({
    specs: [
      { statusCode: 302, headers: { location: '/1' } },
      { statusCode: 302, headers: { location: '/2' } },
      { statusCode: 302, headers: { location: '/3' } },
      { statusCode: 200, chunks: [PNG] }
    ]
  })
  const capped = await downloadAvatarImage('https://a.feishucdn.com/start.png', {
    lookup: lookupWith([PUBLIC_V4]),
    request: tooMany.request
  })
  assert.deepEqual(capped, { ok: false, reason: 'redirect' })
  assert.equal(tooMany.calls.length, 3)

  const missingLocation = mockRequest({ specs: [{ statusCode: 302, headers: {} }] })
  assert.deepEqual(
    await downloadAvatarImage('https://a.feishucdn.com/start.png', {
      lookup: lookupWith([PUBLIC_V4]),
      request: missingLocation.request
    }),
    { ok: false, reason: 'redirect' }
  )
})

test('downloadAvatarImage enforces an overall timeout and maps network failures', async () => {
  const stalled = mockRequest({ specs: [{ statusCode: 200, chunks: [PNG], emitEnd: false }] })
  const timedOut = await downloadAvatarImage('https://a.feishucdn.com/a.png', {
    lookup: lookupWith([PUBLIC_V4]),
    request: stalled.request,
    timeoutMs: 10
  })
  assert.deepEqual(timedOut, { ok: false, reason: 'timeout' })
  assert.ok(stalled.destroyed() >= 1)

  const errored = mockRequest({
    specs: [{ statusCode: 200 }],
    requestError: new Error('socket hang up')
  })
  assert.deepEqual(
    await downloadAvatarImage('https://a.feishucdn.com/a.png', {
      lookup: lookupWith([PUBLIC_V4]),
      request: errored.request
    }),
    { ok: false, reason: 'network' }
  )

  const throwing = mockRequest({ specs: [], throwOnRequest: true })
  assert.deepEqual(
    await downloadAvatarImage('https://a.feishucdn.com/a.png', {
      lookup: lookupWith([PUBLIC_V4]),
      request: throwing.request
    }),
    { ok: false, reason: 'network' }
  )
})

test('downloadAvatarImage result never carries the source URL', async () => {
  const mock = mockRequest({
    specs: [{ statusCode: 200, chunks: [PNG] }]
  })
  const result = await downloadAvatarImage('https://a.feishucdn.com/secret-token/avatar.png?token=abc', {
    lookup: lookupWith([PUBLIC_V4]),
    request: mock.request
  })
  assert.equal(result.ok, true)
  assert.equal(JSON.stringify(result).includes('secret-token'), false)
  assert.equal(JSON.stringify(result).includes('token=abc'), false)
})

// ---------------------------------------------------------------------------
// fetchBotAvatar orchestration
// ---------------------------------------------------------------------------

test('fetchBotAvatar validates the URL before downloading and surfaces the display name', async () => {
  const downloads: string[] = []
  const ok = await fetchBotAvatar(
    {},
    {
      requestBotInfo: async () => ({
        ok: true,
        avatarUrl: 'https://a.feishucdn.com/a.png',
        botDisplayName: 'Bot'
      }),
      download: async (url) => {
        downloads.push(url)
        return { ok: true, avatarDataUri: 'data:image/png;base64,AAAA', mime: 'image/png', bytes: 3 }
      }
    }
  )
  assert.deepEqual(ok, {
    ok: true,
    avatarDataUri: 'data:image/png;base64,AAAA',
    mime: 'image/png',
    botDisplayName: 'Bot'
  })
  assert.deepEqual(downloads, ['https://a.feishucdn.com/a.png'])

  const untrusted = await fetchBotAvatar(
    {},
    {
      requestBotInfo: async () => ({ ok: true, avatarUrl: 'https://evil.test/a.png' }),
      download: async (url) => {
        downloads.push(url)
        return { ok: true, avatarDataUri: 'data:image/png;base64,AAAA', mime: 'image/png', bytes: 3 }
      }
    }
  )
  assert.deepEqual(untrusted, { ok: false })
  assert.deepEqual(downloads, ['https://a.feishucdn.com/a.png'])

  assert.deepEqual(await fetchBotAvatar({}, { requestBotInfo: async () => ({ ok: false }) }), {
    ok: false
  })
  assert.deepEqual(
    await fetchBotAvatar(
      {},
      {
        requestBotInfo: async () => {
          throw new Error('boom')
        }
      }
    ),
    { ok: false }
  )
  assert.deepEqual(
    await fetchBotAvatar(
      {},
      {
        requestBotInfo: async () => ({ ok: true, avatarUrl: 'https://a.feishucdn.com/a.png' }),
        download: async () => {
          throw new Error('boom')
        }
      }
    ),
    { ok: false }
  )
})

// ---------------------------------------------------------------------------
// Cached shape
// ---------------------------------------------------------------------------

test('normalizeCachedAvatar validates the stored record defensively', () => {
  const valid = {
    dataUri: `data:image/png;base64,${PNG.toString('base64')}`,
    mime: 'image/png',
    fetchedAt: 1700000000000,
    botDisplayName: 'Bot'
  }
  assert.deepEqual(normalizeCachedAvatar(valid), valid)
  assert.deepEqual(
    normalizeCachedAvatar({ dataUri: valid.dataUri, mime: 'image/png' }),
    { dataUri: valid.dataUri, mime: 'image/png', fetchedAt: 0 }
  )
  assert.equal(normalizeCachedAvatar({ ...valid, dataUri: 'data:image/svg+xml;base64,AAAA' }), null)
  assert.equal(normalizeCachedAvatar({ ...valid, mime: 'image/svg+xml' }), null)
  assert.equal(normalizeCachedAvatar({ ...valid, dataUri: 'data:image/jpeg;base64,AAAA' }), null)
  assert.equal(normalizeCachedAvatar({ ...valid, dataUri: 'data:image/png;base64,' }), null)
  assert.equal(normalizeCachedAvatar({ ...valid, dataUri: 'data:image/png;base64,@@@' }), null)
  assert.equal(
    normalizeCachedAvatar({
      ...valid,
      dataUri: `data:image/png;base64,${'A'.repeat(AVATAR_MAX_DATA_URI_LENGTH)}`
    }),
    null
  )
  assert.equal(normalizeCachedAvatar(null), null)
  assert.equal(normalizeCachedAvatar([]), null)
  assert.equal(normalizeCachedAvatar('x'), null)
  const noName = normalizeCachedAvatar({ ...valid, botDisplayName: '   ' })
  assert.equal(noName && 'botDisplayName' in noName, false)
})

test('isLogLevel accepts only the three ring levels', () => {
  assert.equal(isLogLevel('info'), true)
  assert.equal(isLogLevel('warn'), true)
  assert.equal(isLogLevel('error'), true)
  assert.equal(isLogLevel('debug'), false)
  assert.equal(isLogLevel('INFO'), false)
  assert.equal(isLogLevel(undefined), false)
})

// ---------------------------------------------------------------------------
// Group picker avatar cache + bounded batch fetcher
// ---------------------------------------------------------------------------

test('ChatAvatarCache honours 30-minute TTL, URL change invalidation, 200-entry cap and clear', () => {
  const cache = new ChatAvatarCache()
  let now = 1_000_000
  const uri = avatarDataUriFor(PNG, 'png')

  cache.set('oc_1', 'https://a.feishucdn.com/1.png', uri, now)
  assert.equal(cache.get('oc_1', 'https://a.feishucdn.com/1.png', now + 1000), uri)
  // URL change invalidates stale entry.
  assert.equal(cache.get('oc_1', 'https://a.feishucdn.com/2.png', now + 1000), undefined)

  cache.set('oc_1', 'https://a.feishucdn.com/1.png', uri, now)
  assert.equal(
    cache.get('oc_1', 'https://a.feishucdn.com/1.png', now + CHAT_AVATAR_CACHE_TTL_MS - 1),
    uri
  )
  assert.equal(
    cache.get('oc_1', 'https://a.feishucdn.com/1.png', now + CHAT_AVATAR_CACHE_TTL_MS),
    undefined
  )

  // Bounded at 200 entries with LRU eviction.
  for (let i = 0; i < CHAT_AVATAR_CACHE_MAX_ENTRIES + 25; i += 1) {
    cache.set(`oc_${i}`, `https://a.feishucdn.com/${i}.png`, uri, now + i)
  }
  assert.equal(cache.size, CHAT_AVATAR_CACHE_MAX_ENTRIES)
  assert.equal(cache.get('oc_0', 'https://a.feishucdn.com/0.png', now + 500), undefined)
  assert.equal(
    cache.get(
      `oc_${CHAT_AVATAR_CACHE_MAX_ENTRIES + 24}`,
      `https://a.feishucdn.com/${CHAT_AVATAR_CACHE_MAX_ENTRIES + 24}.png`,
      now + 500
    ),
    uri
  )

  cache.clear()
  assert.equal(cache.size, 0)
})

test('fetchChatAvatars enforces SSRF guard, 128 KiB limit, 2.5 s timeout, <=4 concurrency and 40 uncached cap', async () => {
  // 1. SSRF and oversized images are rejected via downloadAvatarImage guard chain.
  const oversize = Buffer.concat([PNG, Buffer.alloc(CHAT_AVATAR_MAX_BYTES + 1, 0)])
  const { request, calls } = mockRequest({
    specs: [
      { statusCode: 200, chunks: [PNG] },
      { statusCode: 200, chunks: [oversize] }
    ]
  })
  const cache = new ChatAvatarCache()
  const guarded = await fetchChatAvatars(
    [
      { id: 'oc_ssrf', avatarUrl: 'https://169.254.169.254/latest/meta-data' },
      { id: 'oc_http', avatarUrl: 'http://a.feishucdn.com/a.png' },
      { id: 'oc_ok', avatarUrl: 'https://a.feishucdn.com/ok.png' },
      { id: 'oc_big', avatarUrl: 'https://a.feishucdn.com/big.png' }
    ],
    {
      cache,
      lookup: lookupWith([PUBLIC_V4]),
      request
    }
  )
  assert.equal(guarded.has('oc_ssrf'), false)
  assert.equal(guarded.has('oc_http'), false)
  assert.equal(guarded.get('oc_ok'), avatarDataUriFor(PNG, 'png'))
  assert.equal(guarded.has('oc_big'), false)
  assert.equal(calls.length, 2)
  assert.equal(calls[0]!.maxBytes, CHAT_AVATAR_MAX_BYTES)
  assert.equal(calls[0]!.timeout, CHAT_AVATAR_TIMEOUT_MS)

  // 2. Bounded concurrency (<= 4) and max 40 uncached fetches per list call.
  let active = 0
  let maxActive = 0
  let downloaded = 0
  const batchCache = new ChatAvatarCache()
  const items = Array.from({ length: 50 }, (_, index) => ({
    id: `oc_g_${index}`,
    avatarUrl: `https://a.feishucdn.com/g_${index}.png`
  }))
  const uri = avatarDataUriFor(PNG, 'png')
  const firstBatch = await fetchChatAvatars(items, {
    cache: batchCache,
    concurrency: 99, // clamped to CHAT_AVATAR_CONCURRENCY (4)
    maxUncached: 99, // clamped to CHAT_AVATAR_MAX_UNCACHED_PER_LIST (40)
    download: async () => {
      active += 1
      if (active > maxActive) maxActive = active
      downloaded += 1
      await new Promise((resolve) => setTimeout(resolve, 2))
      active -= 1
      return { ok: true, avatarDataUri: uri, mime: 'image/png', bytes: PNG.length }
    }
  })
  assert.equal(downloaded, CHAT_AVATAR_MAX_UNCACHED_PER_LIST)
  assert.ok(maxActive <= CHAT_AVATAR_CONCURRENCY)
  assert.equal(firstBatch.size, CHAT_AVATAR_MAX_UNCACHED_PER_LIST)
  assert.equal(firstBatch.has('oc_g_39'), true)
  assert.equal(firstBatch.has('oc_g_40'), false)

  // 3. Second call serves first 40 from cache and fetches the remaining 10.
  downloaded = 0
  const secondBatch = await fetchChatAvatars(items, {
    cache: batchCache,
    download: async () => {
      downloaded += 1
      return { ok: true, avatarDataUri: uri, mime: 'image/png', bytes: PNG.length }
    }
  })
  assert.equal(downloaded, 10)
  assert.equal(secondBatch.size, 50)
})

test('fetchChatAvatars respects cancellation and does not write into a cleared cache', async () => {
  const cache = new ChatAvatarCache()
  let cancelled = false
  const uri = avatarDataUriFor(PNG, 'png')
  const result = await fetchChatAvatars(
    [{ id: 'oc_c', avatarUrl: 'https://a.feishucdn.com/c.png' }],
    {
      cache,
      isCancelled: () => cancelled,
      download: async () => {
        cancelled = true
        return { ok: true, avatarDataUri: uri, mime: 'image/png', bytes: PNG.length }
      }
    }
  )
  assert.equal(result.size, 0)
  assert.equal(cache.size, 0)
})


test('ChatAvatarCache and fetchChatAvatars enforce strict four-MIME data URIs on cache hits and results', async () => {
  const cache = new ChatAvatarCache()
  const now = 2_000_000
  const valid: Array<[string, string]> = [
    ['image/png', 'data:image/png;base64,AAAA'],
    ['image/jpeg', 'data:image/jpeg;base64,AAAA'],
    ['image/gif', 'data:image/gif;base64,AAAA'],
    ['image/webp', 'data:image/webp;base64,AAAA']
  ]
  for (const [mime, uri] of valid) {
    const url = `https://a.feishucdn.com/${mime}.img`
    cache.set(`oc_${mime}`, url, uri, now)
    assert.equal(cache.get(`oc_${mime}`, url, now), uri, mime)
  }

  // Non-whitelisted, empty-payload, non-base64, non-data and oversized values
  // are refused before they can enter the cache.
  const badValues = [
    'data:image/svg+xml;base64,AAAA',
    'data:image/svg+xml,<svg></svg>',
    'data:image/jpg;base64,AAAA',
    'data:image/png;base64,',
    'data:image/png;base64,AA!A',
    'data:text/html;base64,AAAA',
    'https://a.feishucdn.com/a.png',
    `data:image/png;base64,${'A'.repeat(AVATAR_MAX_DATA_URI_LENGTH)}`
  ]
  for (const [index, bad] of badValues.entries()) {
    const url = `https://a.feishucdn.com/bad-${index}.png`
    cache.set(`oc_bad_${index}`, url, bad, now)
    assert.equal(cache.get(`oc_bad_${index}`, url, now), undefined, bad.slice(0, 60))
  }

  // A polluted internal entry is deleted on read rather than returned.
  const internals = cache as unknown as {
    entries: Map<string, { url: string; dataUri: string; expiresAt: number }>
  }
  internals.entries.set('oc_poison', {
    url: 'https://a.feishucdn.com/poison.png',
    dataUri: 'data:image/svg+xml;base64,AAAA',
    expiresAt: now + 60_000
  })
  assert.equal(cache.get('oc_poison', 'https://a.feishucdn.com/poison.png', now), undefined)
  assert.equal(internals.entries.has('oc_poison'), false)

  // Downloads returning a non-whitelisted MIME/prefixed value are dropped and
  // never cached or returned to the panel.
  for (const [index, bad] of badValues.entries()) {
    const downloadCache = new ChatAvatarCache()
    const result = await fetchChatAvatars(
      [{ id: `oc_dl_${index}`, avatarUrl: `https://a.feishucdn.com/dl-${index}.png` }],
      {
        cache: downloadCache,
        download: async () => ({
          ok: true,
          avatarDataUri: bad,
          mime: 'image/png',
          bytes: 3
        })
      }
    )
    assert.equal(result.size, 0, bad.slice(0, 60))
    assert.equal(downloadCache.size, 0)
  }

  // An injected cache hit with a bad URI is ignored, while each of the four
  // strict prefixes is served from cache without downloading again.
  let downloaded = 0
  const cached = await fetchChatAvatars(
    valid.map(([mime]) => ({
      id: `oc_${mime}`,
      avatarUrl: `https://a.feishucdn.com/${mime}.img`
    })),
    {
      cache,
      now: () => now,
      download: async () => {
        downloaded += 1
        return {
          ok: true,
          avatarDataUri: 'data:image/png;base64,AAAA',
          mime: 'image/png',
          bytes: 3
        }
      }
    }
  )
  assert.equal(cached.size, 4)
  assert.equal(downloaded, 0)
  for (const [, uri] of valid) {
    assert.equal([...cached.values()].includes(uri), true)
  }
})
