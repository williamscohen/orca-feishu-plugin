import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluatePolicy, isAllowlistRefusal } from '../src/policy'
import { DEFAULT_CONFIG, type BridgeConfig } from '../src/config'

const NOW = 1_700_000_000_000
const OPTIONS = { now: NOW, staleMs: 5 * 60 * 1000 }

const config: BridgeConfig = {
  ...DEFAULT_CONFIG,
  dmAllowlist: ['ou_allowed'],
  groupsEnabled: true,
  groupAllowlist: ['oc_allowed'],
  // Group senders are strict now: the default fixture allows the ids the
  // helper uses so unrelated tests keep exercising the mention rules.
  groupSenderAllowlist: ['ou_stranger', 'ou_anyone', 'ou_trusted', 'ou_allowed']
}

function message(overrides: Record<string, unknown> = {}) {
  return {
    chatType: 'p2p' as const,
    chatId: 'oc_dm',
    senderId: 'ou_allowed',
    mentionedBot: false,
    mentionAll: false,
    senderType: 'user',
    rawContentType: 'text',
    content: 'hello',
    createTime: NOW - 1000,
    ...overrides
  }
}

test('a DM from an allowlisted open_id is allowed', () => {
  assert.deepEqual(evaluatePolicy(message(), config, OPTIONS), { allowed: true, accessLevel: 'full' })
})

test('a DM from anyone else is denied and is an allowlist refusal', () => {
  const decision = evaluatePolicy(message({ senderId: 'ou_stranger' }), config, OPTIONS)
  assert.deepEqual(decision, { allowed: false, reason: 'dm_not_allowed' })
  assert.equal(isAllowlistRefusal('dm_not_allowed'), true)
})

test('groups are denied while disabled', () => {
  const decision = evaluatePolicy(
    message({ chatType: 'group', chatId: 'oc_allowed', mentionedBot: true }),
    { ...config, groupsEnabled: false },
    OPTIONS
  )
  assert.deepEqual(decision, { allowed: false, reason: 'group_disabled' })
  assert.equal(isAllowlistRefusal('group_disabled'), true)
})

test('a group not in the allowlist is denied', () => {
  const decision = evaluatePolicy(
    message({ chatType: 'group', chatId: 'oc_other', mentionedBot: true }),
    config,
    OPTIONS
  )
  assert.deepEqual(decision, { allowed: false, reason: 'group_not_allowed' })
})

test('a group without an @-mention is denied but is not an allowlist refusal', () => {
  const decision = evaluatePolicy(
    message({ chatType: 'group', chatId: 'oc_allowed', mentionedBot: false }),
    config,
    OPTIONS
  )
  assert.deepEqual(decision, { allowed: false, reason: 'no_mention' })
  assert.equal(isAllowlistRefusal('no_mention'), false)
})

test('@all alone is refused as mention_all_only; @all plus the bot is allowed', () => {
  const allOnly = evaluatePolicy(
    message({ chatType: 'group', chatId: 'oc_allowed', mentionedBot: false, mentionAll: true }),
    config,
    OPTIONS
  )
  assert.deepEqual(allOnly, { allowed: false, reason: 'mention_all_only' })
  // A broadcast is not an allowlist problem, so the panel helper ignores it.
  assert.equal(isAllowlistRefusal('mention_all_only'), false)

  assert.deepEqual(
    evaluatePolicy(
      message({ chatType: 'group', chatId: 'oc_allowed', mentionedBot: true, mentionAll: true }),
      config,
      OPTIONS
    ),
    { allowed: true, accessLevel: 'full' }
  )
})

test('a missing or false mentionAll with no direct bot mention is no_mention', () => {
  for (const mentionAll of [undefined, false]) {
    assert.deepEqual(
      evaluatePolicy(
        message({ chatType: 'group', chatId: 'oc_allowed', mentionedBot: false, mentionAll }),
        config,
        OPTIONS
      ),
      { allowed: false, reason: 'no_mention' }
    )
  }
})

test('@all in a DM is ignored; the DM allowlist still decides', () => {
  assert.deepEqual(
    evaluatePolicy(message({ mentionAll: true, mentionedBot: false }), config, OPTIONS),
    { allowed: true, accessLevel: 'full' }
  )
  assert.deepEqual(
    evaluatePolicy(
      message({ senderId: 'ou_stranger', mentionAll: true, mentionedBot: false }),
      config,
      OPTIONS
    ),
    { allowed: false, reason: 'dm_not_allowed' }
  )
})

test('group and sender allowlists are checked before mention_all_only', () => {
  const allOnly = { chatType: 'group' as const, mentionedBot: false, mentionAll: true }
  assert.deepEqual(
    evaluatePolicy(
      message({ ...allOnly, chatId: 'oc_allowed' }),
      { ...config, groupsEnabled: false },
      OPTIONS
    ),
    { allowed: false, reason: 'group_disabled' }
  )
  assert.deepEqual(
    evaluatePolicy(message({ ...allOnly, chatId: 'oc_other' }), config, OPTIONS),
    { allowed: false, reason: 'group_not_allowed' }
  )
  assert.deepEqual(
    evaluatePolicy(
      message({ ...allOnly, chatId: 'oc_allowed', senderId: 'ou_stranger' }),
      { ...config, groupSenderAllowlist: ['ou_trusted'] },
      OPTIONS
    ),
    { allowed: false, reason: 'group_sender_not_allowed' }
  )
})

test('an empty group sender allowlist accepts nobody in a group', () => {
  assert.deepEqual(
    evaluatePolicy(
      message({ chatType: 'group', chatId: 'oc_allowed', senderId: 'ou_anyone', mentionedBot: true }),
      { ...config, groupSenderAllowlist: [] },
      OPTIONS
    ),
    { allowed: false, reason: 'group_sender_not_allowed' }
  )
})

test('a group sender in the configured allowlist is allowed with a direct mention', () => {
  const withSenders = { ...config, groupSenderAllowlist: ['ou_trusted', 'ou_other'] }
  assert.deepEqual(
    evaluatePolicy(
      message({ chatType: 'group', chatId: 'oc_allowed', senderId: 'ou_trusted', mentionedBot: true }),
      withSenders,
      OPTIONS
    ),
    { allowed: true, accessLevel: 'full' }
  )
  // The sender gate comes before the mention gate, so a trusted sender still
  // needs a direct @bot.
  assert.deepEqual(
    evaluatePolicy(
      message({ chatType: 'group', chatId: 'oc_allowed', senderId: 'ou_trusted', mentionedBot: false }),
      withSenders,
      OPTIONS
    ),
    { allowed: false, reason: 'no_mention' }
  )
})

test('a configured group sender allowlist rejects senders not in it', () => {
  const withSenders = { ...config, groupSenderAllowlist: ['ou_trusted'] }
  const decision = evaluatePolicy(
    message({ chatType: 'group', chatId: 'oc_allowed', senderId: 'ou_stranger', mentionedBot: true }),
    withSenders,
    OPTIONS
  )
  assert.deepEqual(decision, { allowed: false, reason: 'group_sender_not_allowed' })
  // The panel offers the refused sender's open_id for the strict group sender
  // allowlist, so this is an actionable allowlist denial.
  assert.equal(isAllowlistRefusal('group_sender_not_allowed'), true)
})

test('the group sender allowlist does not affect DMs', () => {
  const withSenders = { ...config, groupSenderAllowlist: ['ou_trusted'] }
  // An allowlisted DM sender who is absent from the group sender list still works.
  assert.deepEqual(evaluatePolicy(message({ senderId: 'ou_allowed' }), withSenders, OPTIONS), { allowed: true, accessLevel: 'full' })
  // And being in the group sender list alone does not grant DM access.
  assert.deepEqual(
    evaluatePolicy(message({ senderId: 'ou_trusted' }), withSenders, OPTIONS),
    { allowed: false, reason: 'dm_not_allowed' }
  )
})

test('bot senders, non-text messages and empty text are dropped', () => {
  assert.deepEqual(evaluatePolicy(message({ senderIsBot: true }), config, OPTIONS), {
    allowed: false,
    reason: 'bot_sender'
  })
  assert.deepEqual(evaluatePolicy(message({ rawContentType: 'image' }), config, OPTIONS), {
    allowed: false,
    reason: 'unsupported_type'
  })
  assert.deepEqual(evaluatePolicy(message({ content: '   ' }), config, OPTIONS), {
    allowed: false,
    reason: 'empty_text'
  })
})

test('a missing or unexpected sender_type fails closed', () => {
  for (const senderType of [undefined, '', 'system', 'anonymous', 'weird']) {
    const decision = evaluatePolicy(message({ senderType }), config, OPTIONS)
    assert.deepEqual(decision, { allowed: false, reason: 'unknown_sender_type' })
    // A malformed event is not an allowlist denial and must not reach the panel helper.
    assert.equal(isAllowlistRefusal('unknown_sender_type'), false)
  }
  // The existing bot refusal keeps its own reason and priority.
  assert.deepEqual(
    evaluatePolicy(message({ senderType: 'bot', senderIsBot: true }), config, OPTIONS),
    { allowed: false, reason: 'bot_sender' }
  )
  assert.deepEqual(
    evaluatePolicy(message({ senderType: 'bot' }), config, OPTIONS),
    { allowed: false, reason: 'bot_sender' }
  )
})

test('a missing or empty message_type fails closed; known non-text keeps unsupported_type', () => {
  for (const rawContentType of [undefined, '', '   ']) {
    const decision = evaluatePolicy(message({ rawContentType }), config, OPTIONS)
    assert.deepEqual(decision, { allowed: false, reason: 'unknown_message_type' })
    assert.equal(isAllowlistRefusal('unknown_message_type'), false)
  }
  assert.deepEqual(evaluatePolicy(message({ rawContentType: 'image' }), config, OPTIONS), {
    allowed: false,
    reason: 'unsupported_type'
  })
  assert.deepEqual(evaluatePolicy(message({ rawContentType: 'post' }), config, OPTIONS), {
    allowed: false,
    reason: 'unsupported_type'
  })
})

test('a forwarded chat record is admitted even without its own text', () => {
  // A merged forward carries the record itself, not a text body; the bridge
  // turns it into a read-only summary request.
  assert.deepEqual(
    evaluatePolicy(
      message({
        chatType: 'group',
        chatId: 'oc_allowed',
        rawContentType: 'merge_forward',
        content: '',
        mentionedBot: true
      }),
      config,
      OPTIONS
    ),
    { allowed: true, accessLevel: 'full' }
  )
  assert.deepEqual(
    evaluatePolicy(message({ rawContentType: 'merge_forward', content: '' }), config, OPTIONS),
    { allowed: true, accessLevel: 'full' }
  )
  // Empty text is still refused: only a record may be empty.
  assert.deepEqual(evaluatePolicy(message({ content: '' }), config, OPTIONS), {
    allowed: false,
    reason: 'empty_text'
  })
})

test('an image message or image-bearing post is admitted only with a usable image resource', () => {
  const resources = [{ type: 'image', fileKey: 'img_v2_1' }]
  assert.deepEqual(
    evaluatePolicy(
      message({ rawContentType: 'image', content: '![image](img_v2_1)', resources }),
      config,
      OPTIONS
    ),
    { allowed: true, accessLevel: 'full' }
  )
  assert.deepEqual(
    evaluatePolicy(
      message({ rawContentType: 'post', content: '看这个 ![image](img_v2_1)', resources }),
      config,
      OPTIONS
    ),
    { allowed: true, accessLevel: 'full' }
  )
  // A malformed event without a resource stays unsupported.
  assert.deepEqual(
    evaluatePolicy(message({ rawContentType: 'image', content: '' }), config, OPTIONS),
    { allowed: false, reason: 'unsupported_type' }
  )
  assert.deepEqual(
    evaluatePolicy(
      message({ rawContentType: 'post', content: 'hello', resources: [] }),
      config,
      OPTIONS
    ),
    { allowed: false, reason: 'unsupported_type' }
  )
  // A resource without a key is not usable.
  assert.deepEqual(
    evaluatePolicy(
      message({
        rawContentType: 'image',
        content: '',
        resources: [{ type: 'image', fileKey: '   ' }]
      }),
      config,
      OPTIONS
    ),
    { allowed: false, reason: 'unsupported_type' }
  )
})

test('a group image still needs both allowlists and a direct mention', () => {
  const resources = [{ type: 'image', fileKey: 'img_v2_2' }]
  const base = {
    chatType: 'group' as const,
    chatId: 'oc_allowed',
    senderId: 'ou_trusted',
    rawContentType: 'image',
    content: '',
    resources,
    mentionedBot: true,
    mentionAll: false,
    senderType: 'user',
    createTime: NOW - 1000
  }
  assert.deepEqual(evaluatePolicy(base, config, OPTIONS), { allowed: true, accessLevel: 'full' })
  assert.deepEqual(evaluatePolicy({ ...base, mentionedBot: false }, config, OPTIONS), {
    allowed: false,
    reason: 'no_mention'
  })
  assert.deepEqual(
    evaluatePolicy({ ...base, senderId: 'ou_intruder' }, config, OPTIONS),
    { allowed: false, reason: 'group_sender_not_allowed' }
  )
})

test('a file message is admitted only with a usable file resource', () => {
  const resources = [{ type: 'file', fileKey: 'file_v1_1', fileName: 'report.md' }]
  assert.deepEqual(
    evaluatePolicy(message({ rawContentType: 'file', content: '', resources }), config, OPTIONS),
    { allowed: true, accessLevel: 'full' }
  )
  // A pure file message has no text, but an empty body is fine with a resource.
  assert.deepEqual(
    evaluatePolicy(message({ rawContentType: 'file', content: '', resources: [] }), config, OPTIONS),
    { allowed: false, reason: 'unsupported_type' }
  )
  assert.deepEqual(
    evaluatePolicy(
      message({ rawContentType: 'file', content: '', resources: [{ type: 'file', fileKey: '  ' }] }),
      config,
      OPTIONS
    ),
    { allowed: false, reason: 'unsupported_type' }
  )
  // An image resource does not satisfy a file message.
  assert.deepEqual(
    evaluatePolicy(
      message({ rawContentType: 'file', content: '', resources: [{ type: 'image', fileKey: 'i' }] }),
      config,
      OPTIONS
    ),
    { allowed: false, reason: 'unsupported_type' }
  )
})

test('a post carrying only a file resource is admitted; an image message is not', () => {
  const file = { type: 'file', fileKey: 'file_v1_2' }
  assert.deepEqual(
    evaluatePolicy(
      message({ rawContentType: 'post', content: '看附件', resources: [file] }),
      config,
      OPTIONS
    ),
    { allowed: true, accessLevel: 'full' }
  )
  assert.deepEqual(
    evaluatePolicy(
      message({ rawContentType: 'image', content: '', resources: [file] }),
      config,
      OPTIONS
    ),
    { allowed: false, reason: 'unsupported_type' }
  )
})

test('a group file still needs both allowlists and a direct mention', () => {
  const base = {
    chatType: 'group' as const,
    chatId: 'oc_allowed',
    senderId: 'ou_trusted',
    rawContentType: 'file',
    content: '',
    resources: [{ type: 'file', fileKey: 'file_v1_3' }],
    mentionedBot: true,
    mentionAll: false,
    senderType: 'user',
    createTime: NOW - 1000
  }
  assert.deepEqual(evaluatePolicy(base, config, OPTIONS), { allowed: true, accessLevel: 'full' })
  assert.deepEqual(evaluatePolicy({ ...base, mentionedBot: false }, config, OPTIONS), {
    allowed: false,
    reason: 'no_mention'
  })
  assert.deepEqual(evaluatePolicy({ ...base, chatId: 'oc_other' }, config, OPTIONS), {
    allowed: false,
    reason: 'group_not_allowed'
  })
  assert.deepEqual(evaluatePolicy({ ...base, senderId: 'ou_intruder' }, config, OPTIONS), {
    allowed: false,
    reason: 'group_sender_not_allowed'
  })
})

test('stale events are dropped; a seconds-based createTime is tolerated', () => {
  assert.deepEqual(evaluatePolicy(message({ createTime: NOW - 6 * 60 * 1000 }), config, OPTIONS), {
    allowed: false,
    reason: 'stale'
  })
  assert.deepEqual(
    evaluatePolicy(message({ createTime: Math.floor((NOW - 1000) / 1000) }), config, OPTIONS),
    { allowed: true, accessLevel: 'full' }
  )
})
