import test from 'node:test'
import assert from 'node:assert/strict'
import { Bridge, type ChannelPort, type IncomingMessage } from '../src/bridge'
import { OrcaCli } from '../src/cli'
import { DEFAULT_CONFIG, type BridgeConfig } from '../src/config'
import { MappingStore } from '../src/mapping'
import type { LastRefused } from '../src/protocol'
import { createStateFile, fakeEnv, fakeOrcaScript, memoryStorage } from './helpers'

const FAST = {
  pollIntervalMs: 5,
  newChatTimeoutMs: 500,
  newChatPollMs: 5,
  replyTimeoutMs: 300
}

interface SentRecord {
  chatId: string
  input: { markdown: string } | { text: string }
  options?: { replyTo?: string }
}

function setup(
  state: Record<string, unknown>,
  overrides: {
    config?: Partial<BridgeConfig>
    failMarkdown?: boolean
    options?: Partial<typeof FAST>
    mappings?: Record<string, { orcaChatId: string; updatedAt: number }>
  } = {}
) {
  const stateFile = createStateFile(state)
  const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(stateFile.path) })
  const storage = memoryStorage(overrides.mappings ? { mappings: overrides.mappings } : {})
  const mappings = new MappingStore(storage)
  const sent: SentRecord[] = []
  const refused: LastRefused[] = []
  const channel: ChannelPort = {
    async send(chatId, input, options) {
      if (overrides.failMarkdown && 'markdown' in input) {
        throw new Error('markdown rejected')
      }
      sent.push({ chatId, input, options })
      return { messageId: 'out-1' }
    }
  }
  const config: BridgeConfig = {
    ...DEFAULT_CONFIG,
    botName: 'TestBot',
    dmAllowlist: ['ou_user'],
    groupsEnabled: true,
    groupAllowlist: ['oc_group'],
    ...overrides.config
  }
  const bridge = new Bridge({
    gateway: cli,
    channel,
    mappings,
    getConfig: () => config,
    log: () => {},
    onRefused: (value) => {
      refused.push(value)
    },
    options: { ...FAST, ...overrides.options }
  })
  return { bridge, sent, refused, stateFile, storage, mappings }
}

function dm(messageId: string, content = 'hello'): IncomingMessage {
  return {
    messageId,
    chatId: 'oc_dm_1',
    chatType: 'p2p',
    senderId: 'ou_user',
    senderName: 'user-1',
    content,
    rawContentType: 'text',
    mentionedBot: false,
    createTime: Date.now()
  }
}

async function settle(bridge: Bridge): Promise<void> {
  await Promise.race([
    bridge.whenIdle(),
    new Promise((_, reject) => setTimeout(() => reject(new Error('bridge did not settle')), 5000))
  ])
}

test('a DM creates a Bot chat, sends a handoff, and forwards the full reply', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'Reply **one**' })
  try {
    const decision = await ctx.bridge.handleMessage(dm('m1'))
    assert.deepEqual(decision, { allowed: true })
    await settle(ctx.bridge)

    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    assert.equal(after.sent[0].chat, 'new')
    assert.equal(after.sent[0].body, '[Feishu DM] user-1: hello')
    assert.equal(after.sent[0].subject, 'Feishu: user-1')

    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0].input, { markdown: 'Reply **one**' })
    assert.equal(ctx.sent[0].options?.replyTo, 'm1')
    const mapping = await ctx.mappings.get('oc_dm_1')
    assert.equal(mapping?.orcaChatId, 'chat-new-1')
    assert.equal(typeof mapping?.updatedAt, 'number')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('an existing chat uses lastSaid as the baseline before each send', async () => {
  const old = Date.now() - 60_000
  const ctx = setup(
    {
      bots: [],
      chats: [
        {
          id: 'chat-1',
          title: 'Feishu: user-1',
          lastActivityAt: old,
          lastAsked: 'earlier',
          lastSaid: 'old reply',
          closed: false
        }
      ],
      replies: { 'chat-1': 'new reply' },
      autoReply: 'new reply'
    },
    { mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0].input, { markdown: 'new reply' })
    const first = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(first.sent[0].chat, 'chat-1')

    // Next turn: the previous reply is the new baseline.
    const current = ctx.stateFile.read<Record<string, unknown>>()
    current.autoReply = 'third reply'
    ctx.stateFile.write(current)

    await ctx.bridge.handleMessage(dm('m2'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 2)
    assert.deepEqual(ctx.sent[1].input, { markdown: 'third reply' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('does not forward an assistant message while the agent is still working', async () => {
  const old = Date.now() - 60_000
  const ctx = setup(
    {
      bots: [],
      chats: [
        {
          id: 'chat-1',
          title: 'Feishu: user-1',
          lastActivityAt: old,
          lastAsked: 'earlier',
          lastSaid: 'old reply',
          closed: false
        }
      ],
      replies: { 'chat-1': 'partial reply' },
      autoReply: 'partial reply',
      state: 'working'
    },
    {
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      options: { replyTimeoutMs: 80 }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
    assert.ok('text' in ctx.sent[0].input)
    assert.match((ctx.sent[0].input as { text: string }).text, /超时/)
    assert.equal(
      ctx.sent.some((record) => 'markdown' in record.input && record.input.markdown === 'partial reply'),
      false
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('no reply within the timeout produces a timeout notice', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: null },
    { options: { replyTimeoutMs: 60 } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
    assert.ok('text' in ctx.sent[0].input)
    assert.match((ctx.sent[0].input as { text: string }).text, /超时/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a rejected markdown send falls back to plain text', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'plain reply' }, { failMarkdown: true })
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0].input, { text: 'plain reply' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a denied DM records the sender open_id and never calls the bot', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'x' }, { config: { dmAllowlist: [] } })
  try {
    const decision = await ctx.bridge.handleMessage(dm('m1'))
    assert.deepEqual(decision, { allowed: false, reason: 'dm_not_allowed' })
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 0)
    assert.equal(ctx.refused.length, 1)
    assert.equal(ctx.refused[0].kind, 'dm')
    assert.equal(ctx.refused[0].id, 'ou_user')
    assert.equal(ctx.stateFile.read<{ sent?: unknown[] }>().sent, undefined)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('group messages need a direct @-mention and are not recorded when they lack one', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'group reply' })
  try {
    const base: IncomingMessage = {
      ...dm('g1', 'hi group'),
      chatId: 'oc_group',
      chatType: 'group',
      chatName: 'group-1',
      mentionedBot: false
    }
    assert.deepEqual(await ctx.bridge.handleMessage(base), {
      allowed: false,
      reason: 'no_mention'
    })
    assert.equal(ctx.refused.length, 0)

    assert.deepEqual(await ctx.bridge.handleMessage({ ...base, messageId: 'g2', mentionedBot: true }), {
      allowed: true
    })
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0].input, { markdown: 'group reply' })
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent[0].body, '[Feishu group] group-1 / user-1: hi group')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('the same Feishu message id is handled once', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'once' })
  try {
    const first = await ctx.bridge.handleMessage(dm('same-id'))
    const second = await ctx.bridge.handleMessage(dm('same-id'))
    assert.deepEqual(first, { allowed: true })
    assert.deepEqual(second, { allowed: false, reason: 'duplicate' })
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
  } finally {
    ctx.stateFile.cleanup()
  }
})
