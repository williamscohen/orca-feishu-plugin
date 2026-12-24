import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  UPDATE_ACCEPT_HEADER,
  UPDATE_ALLOWED_API_HOST,
  UPDATE_CACHE_TTL_MS,
  UPDATE_MAX_BYTES,
  UPDATE_RELEASE_TAG_PREFIX,
  UPDATE_USER_AGENT,
  UpdateChecker,
  compareSemver,
  fetchLatestRelease,
  isNewerSemver,
  parseLatestReleasePayload,
  parseStableSemver,
  readInstalledPluginVersion,
  validateReleaseUrl,
  validateUpdateApiUrl,
  type UpdateHttpRequestFn,
  type UpdateHttpResponse
} from '../src/update-checker'
import { INSTALLED_PLUGIN_VERSION } from '../src/panel/state'

interface MockResponseSpec {
  statusCode?: number
  headers?: Record<string, string>
  chunks?: Array<Buffer | string>
  emitEnd?: boolean
  delayMs?: number
}

function makeResponse(spec: MockResponseSpec): {
  response: UpdateHttpResponse
  emit: (event: string, ...args: unknown[]) => void
  destroyed: () => boolean
} {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  let destroyed = false
  const response: UpdateHttpResponse = {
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

function mockRequest(input: {
  specs: MockResponseSpec[]
  requestError?: Error
  throwOnRequest?: boolean
}): {
  request: UpdateHttpRequestFn
  calls: Array<Record<string, unknown>>
  destroyed: () => number
} {
  const calls: Array<Record<string, unknown>> = []
  let destroyed = 0
  let index = 0
  const request: UpdateHttpRequestFn = (options, callback) => {
    calls.push(options)
    if (input.throwOnRequest) throw new Error('request failed')
    const reqListeners = new Map<string, Array<(...args: unknown[]) => void>>()
    let reqDestroyed = false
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
        const spec = input.specs[index] ?? input.specs[input.specs.length - 1]
        index += 1
        if (!spec) return
        const deliver = (): void => {
          if (reqDestroyed) return
          const { response, emit } = makeResponse(spec)
          callback(response)
          if (spec.emitEnd === false) return
          for (const chunk of spec.chunks ?? []) {
            if (reqDestroyed) return
            emit('data', Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'))
          }
          if (!reqDestroyed) emit('end')
        }
        if (spec.delayMs && spec.delayMs > 0) {
          const timer = setTimeout(deliver, spec.delayMs)
          ;(timer as { unref?: () => void }).unref?.()
        } else {
          deliver()
        }
      },
      destroy() {
        reqDestroyed = true
        destroyed += 1
      }
    }
    return req as unknown as ReturnType<UpdateHttpRequestFn>
  }
  return { request, calls, destroyed: () => destroyed }
}

function releaseJson(overrides: Record<string, unknown> = {}): Buffer {
  return Buffer.from(
    JSON.stringify({
      tag_name: 'v0.8.0',
      html_url: `${UPDATE_RELEASE_TAG_PREFIX}0.8.0`,
      draft: false,
      prerelease: false,
      published_at: '2026-12-19T10:00:00Z',
      ...overrides
    }),
    'utf8'
  )
}

test('parseStableSemver accepts strict v?X.Y.Z and rejects prereleases and malformed strings', () => {
  assert.deepEqual(parseStableSemver('0.7.1'), { major: 0, minor: 7, patch: 1, canonical: '0.7.1' })
  assert.deepEqual(parseStableSemver('v0.8.0'), { major: 0, minor: 8, patch: 0, canonical: '0.8.0' })
  assert.deepEqual(parseStableSemver('v12.34.56'), {
    major: 12,
    minor: 34,
    patch: 56,
    canonical: '12.34.56'
  })

  const rejected: unknown[] = [
    '',
    ' ',
    '0.8',
    '0.8.0.1',
    'v0.8.0-rc.1',
    '0.8.0-beta.2',
    '0.8.0-alpha',
    '0.8.0+build.1',
    'v0.8.0+meta',
    'V0.8.0',
    'vv0.8.0',
    '01.0.0',
    '0.01.0',
    '0.7.01',
    ' 0.8.0',
    '0.8.0 ',
    '0.8.0\n',
    'latest',
    null,
    undefined,
    123
  ]
  for (const raw of rejected) {
    assert.equal(parseStableSemver(raw), null, `expected rejected: ${String(raw)}`)
  }
})

test('compareSemver and isNewerSemver order versions accurately', () => {
  const v071 = parseStableSemver('0.7.1')!
  const v072 = parseStableSemver('0.7.2')!
  const v080 = parseStableSemver('v0.8.0')!
  const v0100 = parseStableSemver('0.10.0')!
  const v100 = parseStableSemver('1.0.0')!

  assert.equal(compareSemver(v071, v071), 0)
  assert.equal(compareSemver(v071, v072), -1)
  assert.equal(compareSemver(v080, v072), 1)
  assert.equal(compareSemver(v080, v0100), -1)
  assert.equal(compareSemver(v100, v0100), 1)

  assert.equal(isNewerSemver(v080, v071), true)
  assert.equal(isNewerSemver(v071, v071), false)
  assert.equal(isNewerSemver(v071, v080), false)
})

test('validateUpdateApiUrl allows only HTTPS default-port api.github.com', () => {
  assert.ok(
    validateUpdateApiUrl('https://api.github.com/repos/williamscohen/orca-feishu-plugin/releases/latest')
  )
  assert.ok(validateUpdateApiUrl('https://api.github.com/repositories/12345/releases/latest'))

  const rejected = [
    'http://api.github.com/repos/williamscohen/orca-feishu-plugin/releases/latest',
    'https://api.github.com:8443/repos/williamscohen/orca-feishu-plugin/releases/latest',
    'https://user:pass@api.github.com/repos/williamscohen/orca-feishu-plugin/releases/latest',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/latest',
    'https://sub.api.github.com/repos/williamscohen/orca-feishu-plugin/releases/latest',
    'https://api.github.com.evil.test/releases/latest',
    'https://127.0.0.1/releases/latest',
    'https://[::1]/releases/latest',
    ' https://api.github.com/releases/latest',
    'https://api.github.com/releases\n/latest'
  ]
  for (const url of rejected) {
    assert.equal(validateUpdateApiUrl(url), null, `expected rejected: ${url}`)
  }
})

test('validateReleaseUrl strictly allows only this repo tag URL with stable semver', () => {
  assert.equal(
    validateReleaseUrl(`${UPDATE_RELEASE_TAG_PREFIX}0.8.0`, '0.8.0'),
    `${UPDATE_RELEASE_TAG_PREFIX}0.8.0`
  )
  const rejected = [
    `${UPDATE_RELEASE_TAG_PREFIX}0.8.0-rc.1`,
    `${UPDATE_RELEASE_TAG_PREFIX}v0.8.0`,
    `${UPDATE_RELEASE_TAG_PREFIX}0.8.0?ref=evil`,
    `${UPDATE_RELEASE_TAG_PREFIX}0.8.0#frag`,
    `${UPDATE_RELEASE_TAG_PREFIX}0.8.0/extra`,
    'http://github.com/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://github.com/other/orca-feishu-plugin/releases/tag/v0.8.0',
    'https://evil.test/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0',
    'javascript:alert(1)'
  ]
  for (const url of rejected) {
    assert.equal(validateReleaseUrl(url), null, `expected rejected: ${url}`)
  }
  assert.equal(validateReleaseUrl(`${UPDATE_RELEASE_TAG_PREFIX}0.8.0`, '0.9.0'), null)
})

test('parseLatestReleasePayload rejects draft, prerelease, mismatched html_url and invalid JSON', () => {
  const valid = parseLatestReleasePayload(releaseJson())
  assert.ok(valid)
  assert.equal(valid.version.canonical, '0.8.0')
  assert.equal(valid.releaseUrl, `${UPDATE_RELEASE_TAG_PREFIX}0.8.0`)
  assert.equal(valid.publishedAt, '2026-12-19T10:00:00Z')

  assert.equal(parseLatestReleasePayload(releaseJson({ prerelease: true })), null)
  assert.equal(parseLatestReleasePayload(releaseJson({ draft: true })), null)
  assert.equal(parseLatestReleasePayload(releaseJson({ tag_name: 'v0.8.0-rc.1' })), null)
  assert.equal(
    parseLatestReleasePayload(
      releaseJson({ html_url: 'https://evil.example/williamscohen/orca-feishu-plugin/releases/tag/v0.8.0' })
    ),
    null
  )
  assert.equal(
    parseLatestReleasePayload(
      releaseJson({ html_url: `${UPDATE_RELEASE_TAG_PREFIX}0.9.0` })
    ),
    null
  )
  assert.equal(parseLatestReleasePayload(Buffer.from('not-json', 'utf8')), null)
  assert.equal(parseLatestReleasePayload(Buffer.from('[]', 'utf8')), null)
})

test('readInstalledPluginVersion reads manifest version and handles invalid manifests safely', () => {
  assert.equal(readInstalledPluginVersion(), '1.0.0')
  assert.equal(INSTALLED_PLUGIN_VERSION, readInstalledPluginVersion())

  const dir = mkdtempSync(join(tmpdir(), 'feishu-update-manifest-'))
  try {
    const validPath = join(dir, 'valid.json')
    writeFileSync(validPath, JSON.stringify({ version: '1.2.3' }), 'utf8')
    assert.equal(readInstalledPluginVersion(validPath), '1.2.3')

    const prereleasePath = join(dir, 'pre.json')
    writeFileSync(prereleasePath, JSON.stringify({ version: '1.2.3-rc.1' }), 'utf8')
    assert.equal(readInstalledPluginVersion(prereleasePath), null)

    assert.equal(readInstalledPluginVersion(join(dir, 'missing.json')), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('fetchLatestRelease sends only fixed zero-telemetry headers to api.github.com', async () => {
  const { request, calls } = mockRequest({
    specs: [{ statusCode: 200, chunks: [releaseJson()] }]
  })
  const result = await fetchLatestRelease({ request })
  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0]!.protocol, 'https:')
  assert.equal(calls[0]!.hostname, UPDATE_ALLOWED_API_HOST)
  assert.equal(calls[0]!.port, 443)
  assert.equal(calls[0]!.method, 'GET')
  assert.equal(calls[0]!.minVersion, 'TLSv1.2')
  assert.deepEqual(calls[0]!.headers, {
    'User-Agent': UPDATE_USER_AGENT,
    Accept: UPDATE_ACCEPT_HEADER
  })
})

test('fetchLatestRelease follows redirects only within api.github.com and rejects foreign redirects', async () => {
  const allowed = mockRequest({
    specs: [
      {
        statusCode: 301,
        headers: { location: 'https://api.github.com/repositories/999/releases/latest' }
      },
      { statusCode: 200, chunks: [releaseJson()] }
    ]
  })
  const okRes = await fetchLatestRelease({ request: allowed.request })
  assert.equal(okRes.ok, true)
  assert.equal(allowed.calls.length, 2)
  assert.equal(allowed.calls[1]!.path, '/repositories/999/releases/latest')

  for (const target of [
    'https://evil.example/releases/latest',
    'https://github.com/williamscohen/orca-feishu-plugin/releases/latest',
    'http://api.github.com/repositories/999/releases/latest',
    'https://api.github.com:8443/repositories/999/releases/latest'
  ]) {
    const blocked = mockRequest({
      specs: [
        { statusCode: 302, headers: { location: target } },
        { statusCode: 200, chunks: [releaseJson()] }
      ]
    })
    const res = await fetchLatestRelease({ request: blocked.request })
    assert.equal(res.ok, false, `expected blocked redirect: ${target}`)
    if (!res.ok) assert.equal(res.reason, 'redirect')
    assert.equal(blocked.calls.length, 1, `must not follow redirect to ${target}`)
  }
})

test('fetchLatestRelease enforces 256 KiB cap on both content-length and streamed chunks', async () => {
  const overHeader = mockRequest({
    specs: [
      {
        statusCode: 200,
        headers: { 'content-length': String(UPDATE_MAX_BYTES + 1) },
        chunks: [releaseJson()]
      }
    ]
  })
  const headerRes = await fetchLatestRelease({ request: overHeader.request })
  assert.deepEqual(headerRes, { ok: false, reason: 'too_large' })

  const bigChunk = Buffer.alloc(UPDATE_MAX_BYTES + 64, 'a')
  const overStream = mockRequest({
    specs: [{ statusCode: 200, chunks: [bigChunk] }]
  })
  const streamRes = await fetchLatestRelease({ request: overStream.request })
  assert.deepEqual(streamRes, { ok: false, reason: 'too_large' })
  assert.ok(overStream.destroyed() >= 1)
})

test('fetchLatestRelease enforces timeout and destroys active request', async () => {
  const slow = mockRequest({
    specs: [{ statusCode: 200, delayMs: 200, chunks: [releaseJson()] }]
  })
  const res = await fetchLatestRelease({ request: slow.request, timeoutMs: 25 })
  assert.deepEqual(res, { ok: false, reason: 'timeout' })
  assert.ok(slow.destroyed() >= 1)
})

test('UpdateChecker caches for 5 minutes, bypasses cache on force, and returns sanitized errors', async () => {
  let clock = 1_000_000
  const { request, calls } = mockRequest({
    specs: [
      { statusCode: 200, chunks: [releaseJson({ tag_name: 'v0.8.0' })] },
      {
        statusCode: 200,
        chunks: [releaseJson({ tag_name: 'v0.9.0', html_url: `${UPDATE_RELEASE_TAG_PREFIX}0.9.0` })]
      },
      {
        statusCode: 500,
        chunks: [Buffer.from('RAW_SENSITIVE_UPSTREAM_BODY_DO_NOT_LEAK', 'utf8')]
      }
    ]
  })
  const checker = new UpdateChecker({
    readCurrentVersion: () => '0.7.1',
    request,
    now: () => clock
  })

  const first = await checker.check()
  assert.equal(first.ok, true)
  assert.equal(first.currentVersion, '0.7.1')
  assert.equal(first.latestVersion, '0.8.0')
  assert.equal(first.hasUpdate, true)
  assert.equal(first.releaseUrl, `${UPDATE_RELEASE_TAG_PREFIX}0.8.0`)
  assert.equal(first.cached, false)
  assert.equal(calls.length, 1)

  // Within 5 minutes: served from cache without hitting the network.
  clock += UPDATE_CACHE_TTL_MS - 1_000
  const second = await checker.check()
  assert.equal(second.ok, true)
  assert.equal(second.latestVersion, '0.8.0')
  assert.equal(second.cached, true)
  assert.equal(calls.length, 1)

  // force: true bypasses the 5-minute cache.
  const forced = await checker.check({ force: true })
  assert.equal(forced.ok, true)
  assert.equal(forced.latestVersion, '0.9.0')
  assert.equal(forced.cached, false)
  assert.equal(calls.length, 2)

  // After TTL expires, fetches again; error never exposes upstream body.
  clock += UPDATE_CACHE_TTL_MS + 1
  const failed = await checker.check()
  assert.equal(failed.ok, false)
  assert.equal(failed.hasUpdate, false)
  assert.equal(failed.currentVersion, '0.7.1')
  assert.ok(failed.error && failed.error.length > 0)
  assert.equal((failed.error ?? '').includes('RAW_SENSITIVE_UPSTREAM_BODY_DO_NOT_LEAK'), false)
  assert.equal(JSON.stringify(failed).includes('RAW_SENSITIVE_UPSTREAM_BODY_DO_NOT_LEAK'), false)
})
