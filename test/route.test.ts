import test from 'node:test'
import assert from 'node:assert/strict'
import { isBuiltInCommand, mappingKey, resolveRoute } from '../src/route'

const ROUTABLE = ['Claude', 'codex-review', 'Bot B']

test('a plain message goes to the primary bot unchanged', () => {
  assert.deepEqual(resolveRoute('  hello  ', 'Primary', ROUTABLE), {
    kind: 'message',
    text: 'hello'
  })
})

test('/BotName routes only names in the configured allowlist', () => {
  assert.deepEqual(resolveRoute('/Claude review this', 'Primary', ROUTABLE), {
    kind: 'route',
    bot: 'Claude',
    text: 'review this'
  })
  // Case-insensitive exact match, but the configured spelling is kept.
  assert.deepEqual(resolveRoute('/codex-REVIEW check', 'Primary', ROUTABLE), {
    kind: 'route',
    bot: 'codex-review',
    text: 'check'
  })
  // A name containing a space cannot be expressed by the one-token prefix, so
  // it is never matched; the message stays ordinary text for the primary.
  assert.deepEqual(resolveRoute('/Bot B do it', 'Primary', ROUTABLE), {
    kind: 'message',
    text: '/Bot B do it'
  })
})

test('a name outside the allowlist is never routed; it stays ordinary text', () => {
  assert.deepEqual(resolveRoute('/NotWhitelisted hello', 'Primary', ROUTABLE), {
    kind: 'message',
    text: '/NotWhitelisted hello'
  })
  assert.deepEqual(resolveRoute('/help me', 'Primary', ROUTABLE), {
    kind: 'message',
    text: '/help me'
  })
})

test('the primary bot can also be prefixed explicitly', () => {
  assert.deepEqual(resolveRoute('/Primary task', 'Primary', []), {
    kind: 'route',
    bot: 'Primary',
    text: 'task'
  })
})

test('/new resets the mapping, optionally with a request that follows', () => {
  assert.deepEqual(resolveRoute('/NEW', 'Primary', ROUTABLE), { kind: 'new', text: '' })
  assert.deepEqual(resolveRoute('/new  start over', 'Primary', ROUTABLE), {
    kind: 'new',
    text: 'start over'
  })
})

test('/status reports the primary or an explicitly named routable bot', () => {
  assert.deepEqual(resolveRoute('/status', 'Primary', ROUTABLE), {
    kind: 'status',
    bot: null
  })
  assert.deepEqual(resolveRoute('/STATUS claude', 'Primary', ROUTABLE), {
    kind: 'status',
    bot: 'Claude'
  })
  // A name that is not routable falls back to the primary, never to that bot.
  assert.deepEqual(resolveRoute('/status NotWhitelisted', 'Primary', ROUTABLE), {
    kind: 'status',
    bot: null
  })
})

test('a bare slash or a slash inside text is not a command', () => {
  assert.deepEqual(resolveRoute('/', 'Primary', ROUTABLE), { kind: 'message', text: '/' })
  assert.deepEqual(resolveRoute('please /Claude do it', 'Primary', ROUTABLE), {
    kind: 'message',
    text: 'please /Claude do it'
  })
})

test('mappingKey keeps the primary chat id and namespaces other bots', () => {
  assert.equal(mappingKey('oc_1', 'Primary', 'Primary'), 'oc_1')
  assert.equal(mappingKey('oc_1', 'primary', 'Primary'), 'oc_1')
  assert.equal(mappingKey('oc_1', 'Other', 'Primary'), 'oc_1\u0000Other')
  assert.notEqual(mappingKey('oc_1', 'A', 'Primary'), mappingKey('oc_1', 'B', 'Primary'))
})

test('isBuiltInCommand only accepts the bare built-ins', () => {
  assert.equal(isBuiltInCommand('/new'), true)
  assert.equal(isBuiltInCommand('/STATUS'), true)
  assert.equal(isBuiltInCommand('/new task'), false)
  assert.equal(isBuiltInCommand('/status Claude'), false)
  assert.equal(isBuiltInCommand('/Claude hi'), false)
  assert.equal(isBuiltInCommand('hello'), false)
})
