import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRedactingLogger,
  redactLogArgs,
  redactLogLine,
  redactLogValue,
  scrubSecrets,
  type LarkLogLevel
} from '../src/logger'

const APP_ID = 'cli_a1b2c3d4e5f6'
const APP_SECRET = 'SUPER_SECRET_VALUE_do_not_log_0123456789'
const TOKEN_BODY = JSON.stringify({ app_id: APP_ID, app_secret: APP_SECRET })

/** Mimics the shape the Lark SDK hands to `logger.error` on a token failure. */
function tokenFailure(): Error & Record<string, unknown> {
  const error = new Error('Request failed with status code 400') as Error & Record<string, unknown>
  error.name = 'AxiosError'
  error.code = 'ERR_BAD_REQUEST'
  error.config = {
    method: 'post',
    url: 'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',
    headers: {
      Authorization: `Bearer ${APP_SECRET}`,
      'Content-Type': 'application/json; charset=utf-8'
    },
    data: TOKEN_BODY
  }
  error.request = { protocol: 'https:', host: 'open.feishu.cn', path: '/open-apis/auth/v3' }
  error.response = {
    status: 400,
    statusText: 'Bad Request',
    headers: { 'x-request-id': 'req-1' },
    // Axios keeps the request config on the response too.
    config: { data: TOKEN_BODY, headers: { Authorization: `Bearer ${APP_SECRET}` } },
    data: { code: 10003, msg: 'invalid param', app_secret: APP_SECRET }
  }
  error.isAxiosError = true
  return error
}

function render(value: unknown, options?: Parameters<typeof redactLogValue>[1]): string {
  return JSON.stringify(redactLogValue(value, options))
}

test('redacts an AxiosError token failure down to safe fields', () => {
  const rendered = render(tokenFailure(), { secrets: [APP_SECRET] })

  assert.ok(!rendered.includes(APP_SECRET), 'secret value must not survive')
  assert.ok(!rendered.includes('app_secret'), 'request body keys must not survive')
  assert.ok(!rendered.includes(TOKEN_BODY), 'the request body must not be logged')
  assert.ok(!rendered.includes('Authorization'))
  assert.ok(!rendered.includes('headers'))
  assert.ok(!rendered.includes('config'))

  assert.match(rendered, /AxiosError/)
  assert.match(rendered, /Request failed with status code 400/)
  assert.match(rendered, /ERR_BAD_REQUEST/)
  assert.match(rendered, /400/)
  assert.match(rendered, /Bad Request/)
})

test('redacts the filtered array shape produced by the SDK', () => {
  // formatErrors() builds [ { message, config, request, response }, response.data ]
  const filtered = [
    {
      message: 'Request failed with status code 400',
      config: { data: TOKEN_BODY, url: '/open-apis/auth/v3/tenant_access_token/internal', method: 'post' },
      request: { protocol: 'https:', host: 'open.feishu.cn', path: '/open-apis/auth' },
      response: { data: { code: 10003, msg: 'invalid param' }, status: 400, statusText: 'Bad Request' }
    },
    { code: 10003, msg: 'invalid param', app_secret: APP_SECRET }
  ]

  const rendered = render(filtered)

  assert.ok(!rendered.includes(APP_SECRET))
  assert.ok(!rendered.includes(TOKEN_BODY))
  assert.ok(!rendered.includes('app_secret'))
  assert.match(rendered, /10003/)
  assert.match(rendered, /Bad Request/)
})

test('handles arrays, buffers and circular references safely', () => {
  const circular: unknown[] = []
  circular.push(circular)
  const value = [
    Buffer.from(TOKEN_BODY, 'utf8'),
    circular,
    new Uint8Array([1, 2, 3]),
    { nested: { data: TOKEN_BODY } }
  ]

  const rendered = render(value, { secrets: [APP_SECRET] })

  assert.ok(!rendered.includes(APP_SECRET))
  assert.ok(!rendered.includes('app_secret'))
  assert.equal(rendered.match(/\[binary \d+ bytes\]/g)?.length, 2)
  assert.match(rendered, /\[circular\]/)
  assert.match(rendered, /\[object\]/)
})

test('scrubs secrets that leak into a retained message string', () => {
  const error = new Error(`token request failed: app_secret=${APP_SECRET}`)
  const rendered = render(error, { secrets: [APP_SECRET] })

  assert.ok(!rendered.includes(APP_SECRET))
  assert.match(rendered, /\[redacted\]/)
})

test('scrubs credential values even without an explicit secret list', () => {
  const rendered = render({ message: `upstream said ${TOKEN_BODY}` })

  assert.ok(!rendered.includes(APP_SECRET))
  assert.match(rendered, /\[redacted\]/)
})

test('scrubs a Bearer header echoed in a message', () => {
  const rendered = render({ message: `request failed; Authorization: Bearer ${APP_SECRET}` })

  assert.ok(!rendered.includes(APP_SECRET))
  assert.match(rendered, /\[redacted\]/)
})

test('caps retained strings', () => {
  const rendered = redactLogArgs(['x'.repeat(5000)], { maxLength: 32 })
  assert.equal(rendered.length, 33) // 32 chars plus the ellipsis
  assert.ok(rendered.endsWith('…'))
})

test('logger writes only redacted arguments and never throws', () => {
  const lines: Array<{ level: LarkLogLevel; message: string }> = []
  const push = (level: LarkLogLevel) => (message: string) => lines.push({ level, message })
  const logger = createRedactingLogger({
    secrets: [APP_SECRET],
    sink: {
      error: push('error'),
      warn: push('warn'),
      info: push('info'),
      debug: push('debug'),
      trace: push('trace')
    }
  })

  // LoggerProxy in the SDK calls logger.error(msgArray): one array argument.
  logger.error([tokenFailure()])
  logger.warn('plain warning')

  assert.equal(lines.length, 2)
  assert.equal(lines[0].level, 'error')
  assert.ok(lines[0].message.startsWith('[error] '))
  assert.ok(!lines[0].message.includes(APP_SECRET))
  assert.ok(!lines[0].message.includes('app_secret'))
  assert.ok(!lines[0].message.includes(TOKEN_BODY))
  assert.match(lines[0].message, /AxiosError/)

  assert.ok(!lines[1].message.includes(APP_SECRET))
})

test('logger swallows a hostile value that throws on property access', () => {
  const hostile = new Proxy(
    {},
    {
      get() {
        throw new Error('boom')
      },
      ownKeys() {
        throw new Error('boom')
      }
    }
  )
  const lines: string[] = []
  const logger = createRedactingLogger({ sink: { error: (message) => lines.push(message) } })

  assert.doesNotThrow(() => logger.error(hostile))
  assert.equal(lines.length, 1)
})

test('logger swallows a broken sink', () => {
  const logger = createRedactingLogger({
    sink: {
      error: () => {
        throw new Error('sink down')
      }
    }
  })

  assert.doesNotThrow(() => logger.error('anything'))
})


test('scrubSecrets removes exact secrets and credential-shaped assignments', () => {
  const scrubbed = scrubSecrets(
    `token ${APP_SECRET} body {"app_secret":"abc123","tenant_access_token":"t-1"} Authorization: Bearer raw-bearer`,
    [APP_SECRET]
  )
  assert.equal(scrubbed.includes(APP_SECRET), false)
  assert.equal(scrubbed.includes('abc123'), false)
  assert.equal(scrubbed.includes('t-1'), false)
  assert.equal(scrubbed.includes('raw-bearer'), false)
  assert.match(scrubbed, /\[redacted\]/)
  // Empty secrets are ignored instead of matching everywhere.
  assert.equal(scrubSecrets('plain text', ['', 'plain']), '[redacted] text')
})

test('redactLogLine collapses CR/LF/C0 controls onto one bounded line', () => {
  const line = redactLogLine(`first\r\nsecond\tthird\u0000fourth ${APP_SECRET}`, [APP_SECRET], 20)
  assert.equal(/[\u0000-\u001f\u007f]/.test(line), false)
  assert.equal(line.includes(APP_SECRET), false)
  assert.ok(line.length <= 20)
  assert.equal(line, 'first second third f')
  const long = redactLogLine('x'.repeat(900))
  assert.equal(long.length, 500)
  assert.equal(redactLogLine(undefined), '')
  assert.equal(redactLogLine(null), '')
  assert.equal(redactLogLine(42), '42')
  assert.equal(redactLogLine('a   b', [], 0), 'a b')
})
