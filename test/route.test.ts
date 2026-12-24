import test from 'node:test'
import assert from 'node:assert/strict'
import { isBuiltInCommand, isPairControlText, isReservedBotName, isReservedObjectKey, mappingKey, parseMappingKey, resolveRoute, threadSessionKey } from '../src/route'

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

test('/new resets the primary mapping, optionally with a request that follows', () => {
  assert.deepEqual(resolveRoute('/NEW', 'Primary', ROUTABLE), {
    kind: 'new',
    bot: null,
    text: ''
  })
  assert.deepEqual(resolveRoute('/new  start over', 'Primary', ROUTABLE), {
    kind: 'new',
    bot: null,
    text: 'start over'
  })
})

test('/new <RoutableBot> resets that bot, with or without a new request', () => {
  assert.deepEqual(resolveRoute('/new Claude', 'Primary', ROUTABLE), {
    kind: 'new',
    bot: 'Claude',
    text: ''
  })
  assert.deepEqual(resolveRoute('/NEW codex-review tidy up', 'Primary', ROUTABLE), {
    kind: 'new',
    bot: 'codex-review',
    text: 'tidy up'
  })
  // A name outside the routing allowlist is not a bot target, so `/new` keeps
  // its primary meaning and the rest is an ordinary request.
  assert.deepEqual(resolveRoute('/new NotWhitelisted', 'Primary', ROUTABLE), {
    kind: 'new',
    bot: null,
    text: 'NotWhitelisted'
  })
})

test('/<RoutableBot> /new resets that bot without reaching its turn', () => {
  assert.deepEqual(resolveRoute('/Claude /new', 'Primary', ROUTABLE), {
    kind: 'new',
    bot: 'Claude',
    text: ''
  })
  assert.deepEqual(resolveRoute('/codex-REVIEW /NEW  fresh start', 'Primary', ROUTABLE), {
    kind: 'new',
    bot: 'codex-review',
    text: 'fresh start'
  })
  // An unknown bot's `/new` stays ordinary text and cannot reset anything.
  assert.deepEqual(resolveRoute('/Other /new', 'Primary', ROUTABLE), {
    kind: 'message',
    text: '/Other /new'
  })
  // A different slash command is still routed as normal text.
  assert.deepEqual(resolveRoute('/Claude /status', 'Primary', ROUTABLE), {
    kind: 'route',
    bot: 'Claude',
    text: '/status'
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

test('mappingKey namespaces every bot when no primary is configured', () => {
  // Without a primary there is no bot that may claim the bare chat id.
  assert.equal(mappingKey('oc_1', 'A', ''), 'oc_1\u0000A')
  assert.equal(mappingKey('oc_1', 'A', '   '), 'oc_1\u0000A')
  assert.equal(mappingKey('oc_1', ' B ', ''), 'oc_1\u0000B')
  // Two routed bots never share one mapping key for the same chat.
  assert.notEqual(mappingKey('oc_1', 'A', ''), mappingKey('oc_1', 'B', ''))
  assert.notEqual(mappingKey('oc_1', 'A', ''), 'oc_1')
})

test('zero-token built-ins match only the bare command', () => {
  assert.deepEqual(resolveRoute('/help', 'Primary', ROUTABLE), { kind: 'help' })
  assert.deepEqual(resolveRoute('/HELP', 'Primary', ROUTABLE), { kind: 'help' })
  assert.deepEqual(resolveRoute('/bots', 'Primary', ROUTABLE), { kind: 'bots' })
  // Backward compatibility: `/help me` is ordinary text for the primary bot.
  assert.deepEqual(resolveRoute('/help me', 'Primary', ROUTABLE), {
    kind: 'message',
    text: '/help me'
  })
  assert.deepEqual(resolveRoute('/bots now', 'Primary', ROUTABLE), {
    kind: 'message',
    text: '/bots now'
  })
})

test('/items optionally names a configured bot and /answer keeps its text', () => {
  assert.deepEqual(resolveRoute('/items', 'Primary', ROUTABLE), {
    kind: 'items',
    bot: null,
    requested: null
  })
  assert.deepEqual(resolveRoute('/items claude', 'Primary', ROUTABLE), {
    kind: 'items',
    bot: 'Claude',
    requested: 'claude'
  })
  // An unknown name is reported, never silently widened to every bot.
  assert.deepEqual(resolveRoute('/items Nope', 'Primary', ROUTABLE), {
    kind: 'items',
    bot: null,
    requested: 'Nope'
  })
  assert.deepEqual(resolveRoute('/answer 12 ship it', 'Primary', ROUTABLE), {
    kind: 'answer',
    text: '12 ship it'
  })
})

test('/pair is consumed as a built-in and never routed to a bot', () => {
  assert.deepEqual(resolveRoute('/pair 123456', 'Primary', ROUTABLE), {
    kind: 'pair',
    code: '123456'
  })
  assert.deepEqual(resolveRoute('/PAIR', 'Primary', ROUTABLE), { kind: 'pair', code: '' })
  // A bot literally named `pair` cannot shadow the built-in.
  assert.deepEqual(resolveRoute('/pair hello', 'Primary', ['pair']), {
    kind: 'pair',
    code: 'hello'
  })
  // `/pair` inside a larger request is ordinary text.
  assert.deepEqual(resolveRoute('please /pair 1', 'Primary', ROUTABLE), {
    kind: 'message',
    text: 'please /pair 1'
  })
})

test('nested /pair after a bot prefix or /new is still consumed', () => {
  const cases = [
    '/Claude /pair 123456',
    '/claude   /PAIR   123456',
    '/new /pair 123456',
    '/NEW   /PAIR   123456',
    '/Claude /new /pair 123456',
    '/codex-review /new /PAIR 123456',
    '/new Claude /pair 123456'
  ]
  for (const text of cases) {
    assert.deepEqual(
      resolveRoute(text, 'Primary', ROUTABLE),
      { kind: 'pair', code: '123456' },
      text
    )
  }
  // Only an exact command token is consumed; a longer word stays routed text.
  assert.deepEqual(resolveRoute('/Claude /pairing 123', 'Primary', ROUTABLE), {
    kind: 'route',
    bot: 'Claude',
    text: '/pairing 123'
  })
  assert.deepEqual(resolveRoute('/new /pairing 123', 'Primary', ROUTABLE), {
    kind: 'new',
    bot: null,
    text: '/pairing 123'
  })
})

test('isBuiltInCommand only accepts the bare built-ins', () => {
  assert.equal(isBuiltInCommand('/new'), true)
  assert.equal(isBuiltInCommand('/STATUS'), true)
  assert.equal(isBuiltInCommand('/help'), true)
  assert.equal(isBuiltInCommand('/bots'), true)
  assert.equal(isBuiltInCommand('/items'), true)
  assert.equal(isBuiltInCommand('/answer'), true)
  assert.equal(isBuiltInCommand('/pair'), true)
  assert.equal(isBuiltInCommand('/PAIR'), true)
  assert.equal(isBuiltInCommand('/pair 123456'), false)
  assert.equal(isBuiltInCommand('/new task'), false)
  assert.equal(isBuiltInCommand('/status Claude'), false)
  assert.equal(isBuiltInCommand('/help me'), false)
  assert.equal(isBuiltInCommand('/answer 1 yes'), false)
  assert.equal(isBuiltInCommand('/Claude hi'), false)
  assert.equal(isBuiltInCommand('hello'), false)
})

test('a thread key prioritizes root id, then message id, then topic id', () => {
  // Turn 1 has no root yet: its own message id anchors the conversation.
  assert.equal(threadSessionKey(undefined, 'om_1', undefined), 'om_1')
  // Turn 2 carries Turn 1's message id as root: same key.
  assert.equal(threadSessionKey('om_1', 'om_2', 'omt_1'), 'om_1')
  // A native topic root without a root id still resolves to its message id;
  // a reply carrying that root id converges on the same key.
  assert.equal(threadSessionKey('', 'om_root', 'omt_1'), 'om_root')
  // With neither root nor message id, the topic id is the last fallback.
  assert.equal(threadSessionKey('', '', 'omt_1'), 'omt_1')
  assert.equal(threadSessionKey('   ', '  om_root ', 'omt_1'), 'om_root')
  assert.equal(threadSessionKey(undefined, undefined, undefined), '')
})

test('object-prototype reserved names are never accepted as mapping keys', () => {
  for (const key of ['__proto__', 'prototype', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    assert.equal(isReservedObjectKey(key), true)
    assert.equal(parseMappingKey(key), null)
    assert.equal(parseMappingKey(`${key}\u0000Bot`), null)
    assert.equal(parseMappingKey(`oc_ok\u0000${key}`), null)
  }
  assert.equal(isReservedObjectKey('oc_ok'), false)
  assert.deepEqual(parseMappingKey('oc_ok'), { chatId: 'oc_ok', botName: '', threadKey: '' })
})

test('routed bot names that collide with topic or separator syntax are refused', () => {
  assert.equal(isReservedBotName('thread:root'), true)
  assert.equal(isReservedBotName(' THREAD:root '), true)
  assert.equal(isReservedBotName('Bot\u0000X'), true)
  assert.equal(isReservedBotName('Claude'), false)
  assert.equal(isReservedBotName(''), false)
  assert.equal(isReservedBotName(42), true)
  const route = resolveRoute('/thread:root hello', 'Primary', ['thread:root', 'Claude'])
  assert.equal(route.kind, 'message')
})

test('mappingKey adds a thread dimension only when one is supplied', () => {
  // No thread key: byte-identical to the legacy per-chat/per-bot keys.
  assert.equal(mappingKey('oc_1', 'Primary', 'Primary'), 'oc_1')
  assert.equal(mappingKey('oc_1', 'Other', 'Primary'), 'oc_1\u0000Other')
  // Threads isolate the primary bot and every routed bot independently.
  assert.equal(mappingKey('oc_1', 'Primary', 'Primary', 'omt_a'), 'oc_1\u0000thread:omt_a')
  assert.equal(mappingKey('oc_1', 'Primary', 'Primary', 'omt_b'), 'oc_1\u0000thread:omt_b')
  assert.equal(
    mappingKey('oc_1', 'Other', 'Primary', 'omt_a'),
    'oc_1\u0000Other\u0000thread:omt_a'
  )
  // An empty/blank key is treated as "not threaded".
  assert.equal(mappingKey('oc_1', 'Primary', 'Primary', ''), 'oc_1')
  assert.equal(mappingKey('oc_1', 'Primary', 'Primary', '  '), 'oc_1')
})


test('deeply nested /pair is consistently consumed by resolveRoute and isPairControlText', () => {
  const nested = [
    '/new Claude /new /pair 123456',
    '/new Bot /new /pair 123456',
    '/Claude /new /new /pair 123456',
    '/Bot /new /new /pair 123456',
    '/new Claude /new Claude /new /pair 123456',
    '/Claude /new /Claude /new /pair 123456',
    '/new NotWhitelisted /pair 123456',
    '/Unknown /new /pair 123456',
    '@Bot /new Claude /new /pair 123456',
    '/助手 /new /new /pair 123456'
  ]
  for (const text of nested) {
    assert.deepEqual(
      resolveRoute(text.replace(/^@Bot\s+/, ''), 'Primary', ROUTABLE),
      { kind: 'pair', code: '123456' },
      text
    )
    assert.equal(isPairControlText(text), true, text)
  }
  // Non-pair words and ordinary message text stay untouched.
  for (const text of [
    '/Claude /pairing 123456',
    '/new Claude /new /pairing 123456',
    '/Other /new',
    'please /pair 123456',
    '/new Prompt /pair 123456 trailing?'
  ]) {
    if (text === '/new Prompt /pair 123456 trailing?') {
      // `/new` attached to structured nested commands still consumes the code;
      // a bare multi-word request is the only exception when no token chain
      // can reach a `/pair` command slot.
      assert.equal(isPairControlText(text), true)
      assert.deepEqual(resolveRoute(text, 'Primary', ROUTABLE), { kind: 'pair', code: '123456 trailing?' })
      continue
    }
    assert.equal(isPairControlText(text), false, text)
    assert.notEqual(resolveRoute(text, 'Primary', ROUTABLE).kind, 'pair', text)
  }
  assert.equal(isPairControlText('please /pair 123456'), false)
  assert.equal(resolveRoute('please /pair 123456', 'Primary', ROUTABLE).kind, 'message')
})


test('/stop and /usage are bare built-ins only and never routed to a bot', () => {
  assert.deepEqual(resolveRoute('/stop', 'Primary', ROUTABLE), { kind: 'stop' })
  assert.deepEqual(resolveRoute('/STOP', 'Primary', ROUTABLE), { kind: 'stop' })
  assert.deepEqual(resolveRoute('/usage', 'Primary', ROUTABLE), { kind: 'usage' })
  assert.deepEqual(resolveRoute('/Usage', 'Primary', ROUTABLE), { kind: 'usage' })
  assert.deepEqual(resolveRoute('/stop now', 'Primary', ROUTABLE), {
    kind: 'message',
    text: '/stop now'
  })
  assert.deepEqual(resolveRoute('/usage today', 'Primary', ROUTABLE), {
    kind: 'message',
    text: '/usage today'
  })
  // A bot literally named stop cannot shadow the built-in.
  assert.deepEqual(resolveRoute('/stop', 'Primary', ['stop']), { kind: 'stop' })
  assert.deepEqual(resolveRoute('/usage', 'Primary', ['usage']), { kind: 'usage' })
  assert.equal(isBuiltInCommand('/stop'), true)
  assert.equal(isBuiltInCommand('/usage'), true)
})
