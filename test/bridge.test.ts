import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Bridge, type ChannelPort, type IncomingMessage } from '../src/bridge'
import { OrcaCli } from '../src/cli'
import { DEFAULT_CONFIG, type BridgeConfig } from '../src/config'
import { JournalProgressReader } from '../src/journal'
import { MappingStore } from '../src/mapping'
import type { LastRefused } from '../src/protocol'
import { createStateFile, fakeEnv, fakeOrcaScript, memoryStorage } from './helpers'

let DatabaseSync: any = null
try {
  DatabaseSync = createRequire(import.meta.url)('node:sqlite').DatabaseSync
} catch {
  DatabaseSync = null
}

const skipSqlite = DatabaseSync ? false : 'node:sqlite is unavailable'

const FAST = {
  pollIntervalMs: 5,
  newChatTimeoutMs: 500,
  newChatPollMs: 5,
  // Each poll spawns the fake CLI twice; Windows process startup is slow, so
  // leave enough wall clock for several polls of a scripted transcript.
  replyTimeoutMs: 2000
}

interface SentRecord {
  chatId: string
  input: { markdown: string } | { text: string } | { card: object }
  options?: { replyTo?: string }
}

interface CardUpdate {
  messageId: string
  card: object
}

interface SetupOverrides {
  config?: Partial<BridgeConfig>
  failMarkdown?: boolean
  /** Throws for a `{ text }` body containing this marker (to fail the fallback). */
  failTextMatching?: string
  failCardSend?: boolean
  failCardUpdate?: boolean
  /** Provides updateCard/recallMessage; without it no progress card can be posted. */
  progress?: boolean
  options?: Partial<typeof FAST>
  mappings?: Record<string, { orcaChatId: string; updatedAt: number }>
  journal?: JournalProgressReader
}

function setup(state: Record<string, unknown>, overrides: SetupOverrides = {}) {
  const stateFile = createStateFile(state)
  const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(stateFile.path) })
  const storage = memoryStorage(overrides.mappings ? { mappings: overrides.mappings } : {})
  const mappings = new MappingStore(storage)
  const sent: SentRecord[] = []
  const updates: CardUpdate[] = []
  const recalls: string[] = []
  const logs: string[] = []
  const refused: LastRefused[] = []
  let cardSeq = 0
  const channel: ChannelPort = {
    async send(chatId, input, options) {
      if (overrides.failMarkdown && 'markdown' in input) {
        throw new Error('markdown rejected')
      }
      if (overrides.failCardSend && 'card' in input) {
        throw new Error('card rejected')
      }
      if (
        overrides.failTextMatching &&
        'text' in input &&
        input.text.includes(overrides.failTextMatching)
      ) {
        throw new Error('text rejected')
      }
      sent.push({ chatId, input, options })
      return { messageId: 'card' in input ? `card-${(cardSeq += 1)}` : 'out-1' }
    }
  }
  if (overrides.progress) {
    channel.updateCard = async (messageId, card) => {
      if (overrides.failCardUpdate) throw new Error('update rejected')
      updates.push({ messageId, card })
    }
    channel.recallMessage = async (messageId) => {
      recalls.push(messageId)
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
  // Progress tests must not read this machine's real Orca journal: point the
  // reader at a path that cannot exist unless the test injects its own.
  const journal =
    overrides.journal ??
    (overrides.progress
      ? new JournalProgressReader({ dbPath: join(tmpdir(), `orca-feishu-missing-${process.pid}.db`) })
      : undefined)
  const bridge = new Bridge({
    gateway: cli,
    channel,
    mappings,
    getConfig: () => config,
    log: (message) => {
      logs.push(message)
    },
    onRefused: (value) => {
      refused.push(value)
    },
    options: { ...FAST, ...overrides.options },
    journal
  })
  return { bridge, sent, refused, stateFile, storage, mappings, updates, recalls, logs }
}

function cardHeader(card: object): { template: string; title: { content: string } } {
  return (card as { header: { template: string; title: { content: string } } }).header
}

function textOf(record: SentRecord): string | null {
  return 'text' in record.input ? record.input.text : null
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

/** The real `orca agent read` shape of a handoff: a mail envelope around the body. */
function handoffEntry(body: string, sender = 'user-1'): Record<string, string> {
  return {
    kind: 'message',
    role: 'user',
    text: [
      '──── From: PLUGIN:FEISHU-BRIDGE (plugin:feishu-bridge) (handoff) ────',
      `Subject: Feishu: ${sender}`,
      body,
      '[Payload: {"botRequest":{"from":"plugin:feishu-bridge","kind":"handoff"}}]',
      '[Reply: orca orchestration reply --id msg_1 --from orca_session_id:x --body "..."]',
      '────────────────────────────────────────────────────────────'
    ].join('\n')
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

test('an existing chat forwards only replies that appear after the send', async () => {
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
      readSequence: {
        'chat-1': [
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' }
            ]
          },
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello'),
              { kind: 'message', role: 'assistant', text: 'new reply' }
            ]
          },
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello'),
              { kind: 'message', role: 'assistant', text: 'new reply' }
            ]
          },
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello'),
              { kind: 'message', role: 'assistant', text: 'new reply' },
              handoffEntry('[Feishu DM] user-1: hello'),
              { kind: 'message', role: 'assistant', text: 'third reply' }
            ]
          }
        ]
      }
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

    // Next turn: the transcript at send time becomes the new baseline.
    await ctx.bridge.handleMessage(dm('m2'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 2)
    assert.deepEqual(ctx.sent[1].input, { markdown: 'third reply' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a chat whose lastSaid is null still forwards the transcript reply', async () => {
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
          lastSaid: null,
          closed: false
        }
      ],
      readSequence: {
        'chat-1': [
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' }
            ]
          },
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello'),
              { kind: 'message', role: 'assistant', text: 'reply despite null lastSaid' }
            ]
          }
        ]
      }
    },
    { mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0].input, { markdown: 'reply despite null lastSaid' })
    const after = ctx.stateFile.read<{ chats: Array<{ lastSaid: string | null }> }>()
    assert.equal(after.chats[0].lastSaid, null)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('an unchanged transcript after the send never forwards the previous reply', async () => {
  const old = Date.now() - 60_000
  const unchanged = {
    state: 'done',
    entries: [
      { kind: 'message', role: 'user', text: 'earlier' },
      { kind: 'message', role: 'assistant', text: 'previous reply' }
    ]
  }
  const ctx = setup(
    {
      bots: [],
      chats: [
        {
          id: 'chat-1',
          title: 'Feishu: user-1',
          lastActivityAt: old,
          lastAsked: 'earlier',
          lastSaid: 'previous reply',
          closed: false
        }
      ],
      readSequence: {
        'chat-1': [
          unchanged,
          unchanged,
          unchanged,
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'previous reply' },
              handoffEntry('[Feishu DM] user-1: hello'),
              { kind: 'message', role: 'assistant', text: 'fresh reply' }
            ]
          }
        ]
      }
    },
    { mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    const markdowns = ctx.sent
      .filter((record) => 'markdown' in record.input)
      .map((record) => (record.input as { markdown: string }).markdown)
    assert.deepEqual(markdowns, ['fresh reply'])
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a partial assistant message while working is not forwarded', async () => {
  const old = Date.now() - 60_000
  const partial = {
    state: 'working',
    entries: [
      { kind: 'message', role: 'user', text: 'earlier' },
      { kind: 'message', role: 'assistant', text: 'old reply' },
      handoffEntry('[Feishu DM] user-1: hello'),
      { kind: 'message', role: 'assistant', text: 'partial reply' }
    ]
  }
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
      readSequence: {
        'chat-1': [
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' }
            ]
          },
          partial,
          partial,
          partial,
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello'),
              { kind: 'message', role: 'assistant', text: 'final reply' }
            ]
          }
        ]
      }
    },
    { mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    const markdowns = ctx.sent
      .filter((record) => 'markdown' in record.input)
      .map((record) => (record.input as { markdown: string }).markdown)
    assert.deepEqual(markdowns, ['final reply'])
    assert.equal(markdowns.includes('partial reply'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('two identical replies in a row are both forwarded', async () => {
  const old = Date.now() - 60_000
  const rounds = (extra: Array<Record<string, unknown>>) => [
    { kind: 'message', role: 'user', text: 'earlier' },
    { kind: 'message', role: 'assistant', text: 'same reply' },
    ...extra
  ]
  const firstTurn = rounds([
    handoffEntry('[Feishu DM] user-1: hello'),
    { kind: 'message', role: 'assistant', text: 'same reply' }
  ])
  const secondTurn = rounds([
    handoffEntry('[Feishu DM] user-1: hello'),
    { kind: 'message', role: 'assistant', text: 'same reply' },
    handoffEntry('[Feishu DM] user-1: again'),
    { kind: 'message', role: 'assistant', text: 'same reply' }
  ])
  const ctx = setup(
    {
      bots: [],
      chats: [
        {
          id: 'chat-1',
          title: 'Feishu: user-1',
          lastActivityAt: old,
          lastAsked: 'earlier',
          lastSaid: 'same reply',
          closed: false
        }
      ],
      readSequence: {
        'chat-1': [
          { state: 'done', entries: rounds([]) },
          { state: 'done', entries: firstTurn },
          { state: 'done', entries: firstTurn },
          { state: 'done', entries: secondTurn }
        ]
      }
    },
    { mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    await ctx.bridge.handleMessage(dm('m2'))
    await settle(ctx.bridge)
    const markdowns = ctx.sent
      .filter((record) => 'markdown' in record.input)
      .map((record) => (record.input as { markdown: string }).markdown)
    assert.deepEqual(markdowns, ['same reply', 'same reply'])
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

test('a DM posts a progress card, updates it to done, and still forwards the reply', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'Reply **one**' }, { progress: true })
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)

    const cardSends = ctx.sent.filter((record) => 'card' in record.input)
    const replies = ctx.sent.filter((record) => 'markdown' in record.input)
    assert.equal(cardSends.length, 1)
    assert.equal(cardSends[0].options?.replyTo, 'm1')
    // The final reply is still a normal new message, not a card edit.
    assert.equal(replies.length, 1)
    assert.deepEqual(replies[0].input, { markdown: 'Reply **one**' })
    assert.equal(replies[0].options?.replyTo, 'm1')

    assert.ok(ctx.updates.length >= 1)
    assert.equal(ctx.updates[0].messageId, 'card-1')
    const last = cardHeader(ctx.updates.at(-1)!.card)
    assert.equal(last.template, 'green')
    assert.match(last.title.content, /已完成/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('showProgress:false posts no progress card but still forwards the reply', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'reply' },
    { progress: true, config: { showProgress: false } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.filter((record) => 'card' in record.input).length, 0)
    assert.equal(ctx.sent.filter((record) => 'markdown' in record.input).length, 1)
    assert.equal(ctx.updates.length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('without updateCard no progress card is posted', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'reply' })
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.filter((record) => 'card' in record.input).length, 0)
    assert.equal(ctx.sent.filter((record) => 'markdown' in record.input).length, 1)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a timeout updates the card instead of sending a second notice', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: null },
    { progress: true, options: { replyTimeoutMs: 60 } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(
      ctx.sent.some((record) => (textOf(record) ?? '').includes('超时')),
      false
    )
    const last = cardHeader(ctx.updates.at(-1)!.card)
    assert.equal(last.template, 'orange')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a failed progress card send still forwards the reply', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'reply' },
    { progress: true, failCardSend: true }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.filter((record) => 'markdown' in record.input).length, 1)
    assert.equal(ctx.updates.length, 0)
    assert.ok(ctx.logs.some((line) => line.includes('进度卡片发送失败')))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('the card shows only the current turn, plus pending approval and error text', async () => {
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
      replies: { 'chat-1': 'final reply' },
      autoReply: 'final reply',
      readSequence: {
        'chat-1': [
          {
            // Consumed as the pre-send baseline; must not reach the card.
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier question' },
              { kind: 'tool', name: 'OldTool', state: 'completed' },
              { kind: 'message', role: 'assistant', text: 'old reply' }
            ]
          },
          {
            state: 'working',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier question' },
              { kind: 'tool', name: 'OldTool', state: 'completed' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello'),
              { kind: 'tool', name: 'Bash', state: 'completed' },
              { kind: 'tool', name: 'Read', state: 'running' },
              { kind: 'approval', text: 'Allow Edit?', pending: true },
              { kind: 'error', text: 'boom' }
            ]
          },
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier question' },
              { kind: 'tool', name: 'OldTool', state: 'completed' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello'),
              { kind: 'tool', name: 'Bash', state: 'completed' },
              { kind: 'message', role: 'assistant', text: 'final reply' }
            ]
          }
        ]
      }
    },
    {
      progress: true,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)

    const first = JSON.stringify(ctx.updates[0]?.card ?? {})
    assert.match(first, /Bash/)
    assert.match(first, /Read/)
    assert.doesNotMatch(first, /OldTool/)
    assert.match(first, /等待确认：Allow Edit\?/)
    assert.match(first, /⚠️ boom/)

    const last = JSON.stringify(ctx.updates.at(-1)?.card ?? {})
    assert.match(last, /已完成/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a failed forward updates the card to failed without a second notice', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'reply' },
    { progress: true, failMarkdown: true, failTextMatching: 'reply' }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(
      ctx.sent.some((record) => (textOf(record) ?? '').includes('转发失败')),
      false
    )
    const last = cardHeader(ctx.updates.at(-1)!.card)
    assert.equal(last.template, 'red')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a failed forward without a card sends the failure notice', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'reply' },
    { failMarkdown: true, failTextMatching: 'reply' }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1)
    assert.match(notices[0], /转发失败/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('the progress card shows thinking and tool detail from the journal', { skip: skipSqlite }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-feishu-journal-test-'))
  const dbPath = join(dir, 'agent-session-domain.db')
  const db = new DatabaseSync(dbPath)
  db.exec(`CREATE TABLE journal_items (
    session_id TEXT, item_id TEXT, ordinal INTEGER, kind TEXT, message_role TEXT,
    root INTEGER, hidden INTEGER, subagent_row INTEGER, payload_json TEXT
  )`)
  const insert = db.prepare(
    `INSERT INTO journal_items
     (session_id, item_id, ordinal, kind, message_role, root, hidden, subagent_row, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const rows: Array<Record<string, unknown>> = [
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'old' }] },
    { kind: 'message', role: 'reasoning', blocks: [{ type: 'text', text: 'old thought' }] },
    {
      kind: 'tool-call',
      name: 'Bash',
      state: 'completed',
      input: { command: 'old cmd' },
      output: { head: 'old out' }
    },
    { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'hi' }] },
    { kind: 'message', role: 'reasoning', blocks: [{ type: 'text', text: '检查项目结构' }] },
    { kind: 'tool-call', name: 'Read', state: 'running', input: { file_path: 'src/a.ts' } },
    {
      kind: 'tool-call',
      name: 'Bash',
      state: 'completed',
      input: { command: 'npm test' },
      output: { head: 'PASS 12\nmore lines' }
    }
  ]
  rows.forEach((body, index) => {
    insert.run(
      'chat-1',
      `item-${index + 1}`,
      index + 1,
      String(body.kind ?? ''),
      String(body.role ?? ''),
      1,
      0,
      0,
      JSON.stringify({ itemId: `item-${index + 1}`, body })
    )
  })
  db.close()

  const old = Date.now() - 60_000
  const journal = new JournalProgressReader({ dbPath })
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
      readSequence: {
        'chat-1': [
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' }
            ]
          },
          {
            state: 'working',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello')
            ]
          },
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello'),
              { kind: 'message', role: 'assistant', text: 'final reply' }
            ]
          }
        ]
      }
    },
    {
      progress: true,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      journal
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    const cards = ctx.updates.map((update) => JSON.stringify(update.card))
    const rich = cards.find((card) => card.includes('💭'))
    assert.ok(rich, 'a card update should carry the thinking summary')
    assert.match(rich!, /💭 检查项目结构/)
    assert.match(rich!, /Read：src\/a\.ts/)
    assert.match(rich!, /Bash：npm test/)
    assert.match(rich!, /↳ PASS 12/)
    assert.doesNotMatch(rich!, /old thought/)
    assert.doesNotMatch(rich!, /old cmd/)
    assert.ok(ctx.sent.some((record) => 'markdown' in record.input && record.input.markdown === 'final reply'))
  } finally {
    ctx.bridge.stop()
    ctx.stateFile.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('without a progress card the local journal is never read', async () => {
  class SpyJournal extends JournalProgressReader {
    reads = 0
    override read(_sessionId: string) {
      this.reads += 1
      return null
    }
  }
  const spy = new SpyJournal({ dbPath: join(tmpdir(), `orca-feishu-unused-${process.pid}.db`) })
  const ctx = setup({ bots: [], chats: [], autoReply: 'plain reply' }, { journal: spy })
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(spy.reads, 0)
    assert.ok(ctx.sent.some((record) => 'markdown' in record.input && record.input.markdown === 'plain reply'))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a previous turn finishing after our send is not forwarded as this reply', async () => {
  const old = Date.now() - 60_000
  const previousHandoff = handoffEntry('[Feishu DM] user-1: first')
  const previousReply = { kind: 'message', role: 'assistant', text: 'reply to first' }
  const ourHandoff = handoffEntry('[Feishu DM] user-1: hello')
  const previousWorking = { state: 'working', entries: [previousHandoff] }
  const previousDone = { state: 'done', entries: [previousHandoff, previousReply] }
  const ctx = setup(
    {
      bots: [],
      chats: [
        {
          id: 'chat-1',
          title: 'Feishu: user-1',
          lastActivityAt: old,
          lastAsked: '[Feishu DM] user-1: first',
          lastSaid: null,
          closed: false
        }
      ],
      readSequence: {
        'chat-1': [
          previousWorking,
          previousWorking,
          previousDone,
          previousDone,
          { state: 'working', entries: [previousHandoff, previousReply, ourHandoff] },
          {
            state: 'done',
            entries: [
              previousHandoff,
              previousReply,
              ourHandoff,
              { kind: 'message', role: 'assistant', text: 'reply to hello' }
            ]
          }
        ]
      }
    },
    {
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      options: { replyTimeoutMs: 4000 }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    const markdowns = ctx.sent
      .filter((record) => 'markdown' in record.input)
      .map((record) => (record.input as { markdown: string }).markdown)
    assert.deepEqual(markdowns, ['reply to hello'])
    assert.equal(markdowns.includes('reply to first'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})
