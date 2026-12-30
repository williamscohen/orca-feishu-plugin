import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ASYNC_POLL_INTERVAL_MS,
  ASYNC_WATCH_TTL_MS,
  AsyncWatchRegistry,
  MAX_ASYNC_WATCHES,
  asyncPushStillAllowed,
  resolveTerminalOutcome,
  type AsyncWatch,
  type AsyncWatchRegistration
} from '../src/async-watch'
import { Bridge, HANDOFF_STATIC_PREFIX, type BridgeGateway, type ChannelPort } from '../src/bridge'
import { DEFAULT_CONFIG, type BridgeConfig } from '../src/config'
import { MappingStore } from '../src/mapping'
import type { BridgeObserver } from '../src/panel-metrics'
import type { LogLevel } from '../src/protocol'
import {
  hashTranscriptAnchor,
  transcriptSnapshot,
  type TranscriptEntry
} from '../src/replies'
import { memoryStorage } from './helpers'

function body(sender = 'user-1', text = 'hello', ref = 'm1'): string {
  return `${HANDOFF_STATIC_PREFIX}[Feishu DM] ${sender}: ${text}\n[ref: ${ref}]`
}

function handoffEntry(
  sender = 'user-1',
  text = 'hello',
  ref = 'm1',
  headline = body(sender, text, ref)
): TranscriptEntry {
  return {
    kind: 'message',
    role: 'user',
    text: [
      '──── From: PLUGIN:FEISHU-BRIDGE (plugin:feishu-bridge) (handoff) ────',
      `Subject: Feishu: ${sender}`,
      `${headline}`,
      '[Payload: {"botRequest":{"from":"plugin:feishu-bridge","kind":"handoff"}}]',
      '────────────────────────────────────────────────────────────'
    ].join('\n')
  }
}

const OLD: TranscriptEntry[] = [
  { kind: 'message', role: 'user', text: 'earlier' },
  { kind: 'message', role: 'assistant', text: 'old reply' }
]

function watchRegistration(key: string): AsyncWatchRegistration {
  return {
    key,
    bot: 'TestBot',
    orcaChatId: 'chat-1',
    item: {
      messageId: 'm1',
      chatType: 'p2p',
      chatId: 'oc_dm_1',
      senderId: 'ou_user',
      mentionedBot: false,
      senderType: 'user',
      rawContentType: 'text',
      content: 'hello'
    },
    body: body(),
    baseline: { count: 0, newestAssistant: null, newestEntry: '' }
  }
}

test('the registry dedupes by key, evicts the oldest and stops cleanly', () => {
  let now = 1000
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries: [] }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => now,
    log: () => {},
    onReply: async () => {},
    autoStart: false
  })
  registry.register(watchRegistration('k1'))
  now += 10
  registry.register(watchRegistration('k2'))
  assert.equal(registry.size, 2)
  // Re-registering the same conversation+bot replaces, never duplicates.
  registry.register(watchRegistration('k1'))
  assert.equal(registry.size, 2)
  assert.equal(registry.has('k2'), true)

  registry.stop()
  assert.equal(registry.size, 0)
  // A stopped registry ignores new registrations.
  registry.register(watchRegistration('k3'))
  assert.equal(registry.size, 0)
})

test('cancelling a watch while its transcript read is in flight suppresses delivery', async () => {
  const entered = deferred()
  const release = deferred()
  let calls = 0
  const delivered: string[] = []
  const registry = new AsyncWatchRegistry({
    readReply: async () => {
      calls += 1
      entered.resolve()
      await release.promise
      return {
        state: 'done',
        entries: [...OLD, handoffEntry(), { kind: 'message', role: 'assistant', text: 'late' }]
      }
    },
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1000,
    log: () => {},
    onReply: async (_watch, text) => {
      delivered.push(text)
    },
    autoStart: false
  })
  registry.register(watchRegistration('k-cancel'))
  const polling = registry.pollOnce()
  await entered.promise
  assert.equal(calls, 1)
  registry.cancel('k-cancel')
  release.resolve()
  await polling
  assert.equal(delivered.length, 0)
  assert.equal(registry.size, 0)
})

test('replacing a watch during its read keeps the new watch and does not deliver for the old one', async () => {
  const entered = deferred()
  const release = deferred()
  let calls = 0
  const delivered: string[] = []
  const registry = new AsyncWatchRegistry({
    readReply: async () => {
      calls += 1
      if (calls === 1) {
        entered.resolve()
        await release.promise
      }
      return {
        state: 'done',
        entries: [...OLD, handoffEntry(), { kind: 'message', role: 'assistant', text: `answer-${calls}` }]
      }
    },
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1000,
    log: () => {},
    onReply: async (_watch, text) => {
      delivered.push(text)
    },
    autoStart: false
  })
  registry.register(watchRegistration('k-replace'))
  const firstPoll = registry.pollOnce()
  await entered.promise
  registry.register(watchRegistration('k-replace'))
  assert.equal(registry.size, 1)
  release.resolve()
  await firstPoll
  assert.equal(delivered.length, 0, 'the stale snapshot must not deliver')
  assert.equal(registry.has('k-replace'), true, 'the replacement watch must be retained')
  await registry.pollOnce()
  assert.equal(delivered.length, 1)
  assert.equal(delivered[0].includes('answer-2'), true)
  assert.equal(registry.has('k-replace'), false)
})

test('the registry caps watches and drops the oldest', () => {
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries: [] }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => 0,
    log: () => {},
    onReply: async () => {},
    autoStart: false,
    maxWatches: 3
  })
  registry.register(watchRegistration('a'))
  registry.register(watchRegistration('b'))
  registry.register(watchRegistration('c'))
  registry.register(watchRegistration('d'))
  assert.equal(registry.size, 3)
  assert.equal(registry.has('a'), false)
  assert.equal(registry.has('d'), true)
  assert.equal(MAX_ASYNC_WATCHES, 20)
  assert.equal(ASYNC_WATCH_TTL_MS, 30 * 60_000)
  assert.equal(ASYNC_POLL_INTERVAL_MS, 10_000)
})

test('the delayed authorization check follows the current allowlists', () => {
  const item = {
    chatType: 'p2p' as const,
    chatId: 'oc_dm_1',
    senderId: 'ou_user',
    mentionedBot: false,
    senderType: 'user' as const,
    rawContentType: 'text',
    content: 'hello'
  }
  const config: BridgeConfig = { ...DEFAULT_CONFIG, dmAllowlist: ['ou_user'] }
  assert.equal(asyncPushStillAllowed(item, config, 10), true)
  assert.equal(asyncPushStillAllowed(item, { ...config, dmAllowlist: [] }, 10), false)
})

test('the delayed authorization check refuses a full task downgraded to read-only', () => {
  const item = {
    chatType: 'group' as const,
    chatId: 'oc_group',
    senderId: 'ou_user',
    mentionedBot: true,
    senderType: 'user' as const,
    rawContentType: 'text',
    content: 'hello',
    accessLevel: 'full' as const
  }
  const config: BridgeConfig = {
    ...DEFAULT_CONFIG,
    groupsEnabled: true,
    groupAllowlist: ['oc_group'],
    groupSenderAllowlist: ['ou_user'],
    groupReadOnlyAllowlist: [],
    groupReplyMode: 'in-place'
  }
  assert.equal(asyncPushStillAllowed(item, config, 10), true)
  const downgraded = {
    ...config,
    groupSenderAllowlist: [],
    groupReadOnlyAllowlist: ['oc_group=ou_user']
  }
  assert.equal(asyncPushStillAllowed(item, downgraded, 10), false)
  // An originally read-only task keeps its allowed decision and its narrowed
  // outbound path rather than being treated like a downgraded full task.
  assert.equal(asyncPushStillAllowed({ ...item, accessLevel: 'read-only' }, downgraded, 10), true)
})

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function setupBridge(
  overrides: {
    config?: Partial<BridgeConfig>
    channelOverrides?: Partial<ChannelPort>
    observer?: BridgeObserver
    onLog?: (message: string, level?: LogLevel) => void
  } = {}
) {
  const config: BridgeConfig = {
    ...DEFAULT_CONFIG,
    botName: 'TestBot',
    dmAllowlist: ['ou_user'],
    groupsEnabled: true,
    groupAllowlist: ['oc_group'],
    groupSenderAllowlist: ['ou_user'],
    asyncPushEnabled: true,
    // These tests assert the pre-0.5.0 Markdown push payload.
    replyCardMode: 'classic',
    ...overrides.config
  }
  let now = 1_000_000
  let entries: TranscriptEntry[] = [...OLD]
  let state: string | null = 'working'
  const sent: Array<{ chatId: string; input: { markdown: string } | { text: string } }> = []
  const logs: string[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return [
        { id: 'chat-1', title: null, lastActivityAt: null, lastSaid: null, closed: false },
        { id: 'chat-group', title: null, lastActivityAt: null, lastSaid: null, closed: false }
      ]
    },
    async readReply() {
      return { text: null, state, entries, limited: false }
    },
    async sendHandoff() {}
  }
  const channel: ChannelPort = {
    async send(chatId, input) {
      sent.push({ chatId, input: input as { markdown: string } | { text: string } })
      return { messageId: 'out-1' }
    }
  }
  if (overrides.channelOverrides) Object.assign(channel, overrides.channelOverrides)
  const bridge = new Bridge({
    gateway,
    channel,
    mappings: new MappingStore(
      memoryStorage({
        mappings: {
          oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 },
          oc_group: { orcaChatId: 'chat-group', updatedAt: 1 },
          'oc_group\u0000thread:m1': { orcaChatId: 'chat-group', updatedAt: 1 }
        }
      })
    ),
    getConfig: () => config,
    log: (message, level) => {
      logs.push(message)
      overrides.onLog?.(message, level)
    },
    observer: overrides.observer,
    options: {
      pollIntervalMs: 100,
      replyTimeoutMs: 100,
      newChatTimeoutMs: 100,
      newChatPollMs: 5,
      asyncAutoStart: false,
      asyncPollIntervalMs: 1000,
      asyncTtlMs: 30 * 60_000
    },
    now: () => now,
    sleep: async (ms) => {
      now += ms
    }
  })
  return {
    bridge,
    config,
    sent,
    logs,
    setReply(next: { entries: TranscriptEntry[]; state?: string | null }) {
      entries = next.entries
      state = next.state === undefined ? 'done' : next.state
    },
    advance(ms: number) {
      now += ms
    }
  }
}

function dm(messageId: string, content = 'hello', extra: Record<string, unknown> = {}) {
  return {
    messageId,
    chatId: 'oc_dm_1',
    chatType: 'p2p' as const,
    senderId: 'ou_user',
    senderName: 'user-1',
    content,
    senderType: 'user',
    rawContentType: 'text',
    mentionedBot: false,
    createTime: Date.now(),
    ...extra
  }
}

async function settle(bridge: Bridge): Promise<void> {
  await bridge.whenIdle()
  await new Promise((resolve) => setImmediate(resolve))
}

test('a timeout registers a background watch and sends the reassuring notice', async () => {
  const ctx = setupBridge()
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    const notice = ctx.sent.find((record) => 'text' in record.input)
    assert.ok(notice && 'text' in notice.input)
    assert.match(notice.input.text, /后台运行/)
    assert.match(notice.input.text, /自动异步回推/)
  } finally {
    ctx.bridge.stop()
  }
})

test('the background watch pushes a late answer with the async prefix', async () => {
  const ctx = setupBridge()
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)

    ctx.setReply({
      entries: [...OLD, handoffEntry(), { kind: 'message', role: 'assistant', text: 'late answer' }]
    })
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx.bridge.asyncWatcher.size, 0)

    const push = ctx.sent.find((record) => 'markdown' in record.input)
    assert.ok(push && 'markdown' in push.input)
    assert.match(push.input.markdown, /^📬 异步回推（TestBot，任务已完成）/)
    assert.match(push.input.markdown, /late answer$/)
  } finally {
    ctx.bridge.stop()
  }
})

test('turning async push off while a task runs drops the pending push', async () => {
  const ctx = setupBridge()
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)

    // The operator turns "auto async push" off after the turn timed out.
    ctx.config.asyncPushEnabled = false
    ctx.setReply({
      entries: [...OLD, handoffEntry(), { kind: 'message', role: 'assistant', text: 'must not arrive' }]
    })
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(
      ctx.sent.some((record) => 'markdown' in record.input && record.input.markdown.includes('must not arrive')),
      false
    )
  } finally {
    ctx.bridge.stop()
  }
})

test('a policy change while waiting drops the async push silently', async () => {
  const ctx = setupBridge()
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    ctx.config.dmAllowlist = []

    ctx.setReply({
      entries: [...OLD, handoffEntry(), { kind: 'message', role: 'assistant', text: 'must not leak' }]
    })
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(
      ctx.sent.some((record) => 'markdown' in record.input && record.input.markdown.includes('must not leak')),
      false
    )
    assert.ok(ctx.logs.some((line) => line.includes('访问策略已变更')))
  } finally {
    ctx.bridge.stop()
  }
})

test('/new cancels the background watch for that conversation', async () => {
  const ctx = setupBridge()
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)

    await ctx.bridge.handleMessage(dm('m2', '/new'))
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)

    ctx.setReply({
      entries: [...OLD, handoffEntry(), { kind: 'message', role: 'assistant', text: 'stale answer' }]
    })
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(
      ctx.sent.some((record) => 'markdown' in record.input && record.input.markdown.includes('stale answer')),
      false
    )
  } finally {
    ctx.bridge.stop()
  }
})

test('an expired watch never pushes; stop() clears every timer and watch', async () => {
  const ctx = setupBridge()
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)

    ctx.advance(30 * 60_000 + 1)
    ctx.setReply({
      entries: [...OLD, handoffEntry(), { kind: 'message', role: 'assistant', text: 'too late' }]
    })
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(
      ctx.sent.some((record) => 'markdown' in record.input && record.input.markdown.includes('too late')),
      false
    )

    await ctx.bridge.handleMessage(dm('m2', 'again'))
    await settle(ctx.bridge)
    ctx.bridge.stop()
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
  } finally {
    ctx.bridge.stop()
  }
})

test('a timed-out group turn ignores repeated progress and sends only the final reply in its thread', async () => {
  const deliveries: Array<Parameters<ChannelPort['send']>> = []
  const ctx = setupBridge({
    config: { groupThreadMode: true, groupReplyMode: 'in-place' },
    channelOverrides: {
      async send(...args) {
        deliveries.push(args)
        return { messageId: 'out-1' }
      }
    }
  })
  try {
    await ctx.bridge.handleMessage({
      ...dm('m1'), chatType: 'group', chatId: 'oc_group', mentionedBot: true
    })
    await settle(ctx.bridge)
    assert.equal(deliveries.length, 1, 'only the timeout notice')
    const entries = [
      ...OLD,
      handoffEntry('user-1', 'hello', 'm1', `${HANDOFF_STATIC_PREFIX}[Feishu group] 群聊 / user-1: hello\n[ref: m1]`),
      { kind: 'message', role: 'assistant', text: 'still reviewing' }
    ]
    ctx.setReply({ entries, state: 'working' })
    for (let poll = 0; poll < 3; poll++) {
      ctx.advance(ASYNC_POLL_INTERVAL_MS)
      await ctx.bridge.asyncWatcher.pollOnce()
      assert.equal(deliveries.length, 1, 'progress must not consume the delivery')
      assert.equal(ctx.bridge.asyncWatcher.size, 1)
    }

    ctx.advance(15 * 60_000)
    ctx.setReply({
      state: 'done',
      entries: [...entries, { kind: 'message', role: 'assistant', text: 'final report' }]
    })
    await ctx.bridge.asyncWatcher.pollOnce()
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(deliveries.length, 2)
    const [target, input, options] = deliveries[1]!
    assert.equal(target, 'oc_group')
    assert.deepEqual(options, { replyTo: 'm1', replyInThread: true })
    assert.ok('markdown' in input)
    assert.match(input.markdown, /final report$/)
    assert.doesNotMatch(input.markdown, /still reviewing/)
  } finally {
    ctx.bridge.stop()
  }
})

test('owner-dm async push goes to the sender and appends the group link', async () => {
  const ctx = setupBridge({ config: { groupReplyMode: 'owner-dm' } })
  try {
    await ctx.bridge.handleMessage({
      messageId: 'm1',
      chatId: 'oc_group',
      chatType: 'group',
      senderId: 'ou_user',
      senderName: 'user-1',
      content: 'hello',
      senderType: 'user',
      rawContentType: 'text',
      mentionedBot: true,
      createTime: Date.now()
    })
    await settle(ctx.bridge)
    // The group's own chat never hears the timeout notice in owner-dm mode.
    assert.equal(ctx.sent.length, 1)
    assert.equal(ctx.sent[0].chatId, 'ou_user')

    ctx.setReply({
      entries: [
        ...OLD,
        handoffEntry(
          'user-1',
          'hello',
          'm1',
          `${HANDOFF_STATIC_PREFIX}[Feishu group] 群聊 / user-1: hello\n[ref: m1]`
        ),
        { kind: 'message', role: 'assistant', text: 'group answer' }
      ]
    })
    await ctx.bridge.asyncWatcher.pollOnce()
    const push = ctx.sent.at(-1)
    assert.ok(push && 'markdown' in push.input)
    assert.equal(push.chatId, 'ou_user')
    assert.match(push.input.markdown, /回到原群：https:\/\/applink\.feishu\.cn/)
  } finally {
    ctx.bridge.stop()
  }
})

test('a full-access group async task downgraded to read-only pushes nothing', async () => {
  const ctx = setupBridge()
  try {
    await ctx.bridge.handleMessage({
      messageId: 'm1',
      chatId: 'oc_group',
      chatType: 'group',
      senderId: 'ou_user',
      senderName: 'user-1',
      content: 'hello',
      senderType: 'user',
      rawContentType: 'text',
      mentionedBot: true,
      createTime: Date.now()
    })
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    const sentBefore = ctx.sent.length

    // While the task runs, the owner removes full trust but adds the same
    // sender to the read-only tier. The late push must be cancelled entirely.
    ctx.config.groupSenderAllowlist = []
    ctx.config.groupReadOnlyAllowlist = ['oc_group=ou_user']
    ctx.setReply({
      entries: [
        ...OLD,
        handoffEntry(
          'user-1',
          'hello',
          'm1',
          `${HANDOFF_STATIC_PREFIX}[Feishu group] 群聊 / user-1: hello\n[ref: m1]`
        ),
        {
          kind: 'message',
          role: 'assistant',
          text: 'late answer ![pic](/tmp/pic.png) [report](/tmp/report.txt)'
        }
      ]
    })
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(ctx.sent.length, sentBefore, 'no text, image or file may be pushed')
    assert.equal(
      ctx.sent.some((record) => JSON.stringify(record.input).includes('late answer')),
      false
    )
  } finally {
    ctx.bridge.stop()
  }
})

test('the registry keeps an in-flight onReply marked until it succeeds or fails', async () => {
  const entries = [
    handoffEntry(),
    { kind: 'message' as const, role: 'assistant' as const, text: 'late answer' }
  ]
  for (const fail of [false, true]) {
    const entered = deferred()
    const release = deferred()
    const logs: string[] = []
    const registry = new AsyncWatchRegistry({
      readReply: async () => ({ state: 'done', entries }),
      getConfig: () => DEFAULT_CONFIG,
      now: () => 1000,
      log: (message) => logs.push(message),
      onReply: async () => {
        entered.resolve()
        await release.promise
        if (fail) throw new Error('push failed')
      },
      autoStart: false
    })
    registry.register(watchRegistration(fail ? 'k-fail' : 'k-ok'))
    const polling = registry.pollOnce()
    await entered.promise
    // The watch is removed for one-delivery dedupe, but the in-flight marker
    // stays true until the onReply promise settles.
    assert.equal(registry.has(fail ? 'k-fail' : 'k-ok'), false)
    assert.equal(registry.isDelivering(fail ? 'k-fail' : 'k-ok'), true)
    release.resolve()
    await polling
    assert.equal(registry.isDelivering(fail ? 'k-fail' : 'k-ok'), false)
    if (fail) assert.ok(logs.some((line) => line.includes('异步回推失败')))
    else assert.equal(logs.length, 0)
  }
})

test('cancel(key) during an in-flight onReply retry never revives the cancelled watch', async () => {
  const entered = deferred()
  const release = deferred()
  const entries = [
    handoffEntry(),
    { kind: 'message' as const, role: 'assistant' as const, text: 'late answer' }
  ]
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1000,
    log: () => {},
    onReply: async () => {
      entered.resolve()
      await release.promise
      return 'retry'
    },
    autoStart: false
  })
  registry.register(watchRegistration('k-cancel-retry'))
  const polling = registry.pollOnce()
  await entered.promise
  assert.equal(registry.has('k-cancel-retry'), false)
  assert.equal(registry.isDelivering('k-cancel-retry'), true)
  registry.cancel('k-cancel-retry')
  release.resolve()
  await polling
  assert.equal(registry.has('k-cancel-retry'), false)
  assert.equal(registry.size, 0)
  assert.equal(registry.isDelivering('k-cancel-retry'), false)
})

test('cancelMessage during an in-flight onReply retry cancels the active delivery', async () => {
  const entered = deferred()
  const release = deferred()
  const entries = [
    handoffEntry(),
    { kind: 'message' as const, role: 'assistant' as const, text: 'late answer' }
  ]
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1000,
    log: () => {},
    onReply: async () => {
      entered.resolve()
      await release.promise
      return 'retry'
    },
    autoStart: false
  })
  registry.register(watchRegistration('k-recall-retry'))
  const polling = registry.pollOnce()
  await entered.promise
  assert.equal(registry.has('k-recall-retry'), false)
  assert.equal(registry.cancelMessage('m1'), true)
  assert.equal(registry.cancelMessage('other-message'), false)
  release.resolve()
  await polling
  assert.equal(registry.has('k-recall-retry'), false)
  assert.equal(registry.size, 0)
})

test('registering a replacement during an in-flight onReply retry keeps only the new watch', async () => {
  const entered = deferred()
  const release = deferred()
  const entries = [
    handoffEntry(),
    { kind: 'message' as const, role: 'assistant' as const, text: 'late answer' }
  ]
  const seen: string[] = []
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1000,
    log: () => {},
    onReply: async (watch) => {
      seen.push(watch.item.messageId)
      entered.resolve()
      await release.promise
      return 'retry'
    },
    autoStart: false
  })
  registry.register(watchRegistration('k-replace-retry'))
  const polling = registry.pollOnce()
  await entered.promise
  registry.register({
    ...watchRegistration('k-replace-retry'),
    item: { ...watchRegistration('k-replace-retry').item, messageId: 'm2' }
  })
  release.resolve()
  await polling
  assert.deepEqual(seen, ['m1'])
  assert.equal(registry.has('k-replace-retry'), true)
  assert.equal(registry.size, 1)
  // Only the replacement is polled again; the cancelled in-flight watch is not.
  await registry.pollOnce()
  assert.deepEqual(seen, ['m1', 'm2'])
  assert.equal(registry.has('k-replace-retry'), true)
  assert.equal(registry.size, 1)
})

test('cancelling a same-key replacement during an in-flight retry never revives the old watch', async () => {
  const entries = [
    handoffEntry(),
    { kind: 'message' as const, role: 'assistant' as const, text: 'late answer' }
  ]
  for (const cancellation of ['cancel-key', 'recall-replacement'] as const) {
    const entered = deferred()
    const release = deferred()
    const registry = new AsyncWatchRegistry({
      readReply: async () => ({ state: 'done', entries }),
      getConfig: () => DEFAULT_CONFIG,
      now: () => 1000,
      log: () => {},
      onReply: async () => {
        entered.resolve()
        await release.promise
        return 'retry'
      },
      autoStart: false
    })
    registry.register(watchRegistration('k-replace-cancel-retry'))
    const polling = registry.pollOnce()
    await entered.promise
    registry.register({
      ...watchRegistration('k-replace-cancel-retry'),
      item: { ...watchRegistration('k-replace-cancel-retry').item, messageId: 'm2' }
    })
    assert.equal(registry.has('k-replace-cancel-retry'), true)
    if (cancellation === 'cancel-key') {
      registry.cancel('k-replace-cancel-retry')
    } else {
      // Recalling only the replacement leaves its messageId distinct from the
      // in-flight W1, so W1 is blocked solely by register()'s cancellation
      // mark; without that mark W1 would be revived here.
      assert.equal(registry.cancelMessage('m2'), true)
    }
    assert.equal(registry.has('k-replace-cancel-retry'), false)
    assert.equal(registry.size, 0)
    release.resolve()
    await polling
    assert.equal(registry.has('k-replace-cancel-retry'), false)
    assert.equal(registry.size, 0)
  }
})

test('a normal onReply retry re-adds the same watch and the next poll delivers once', async () => {
  const entries = [
    handoffEntry(),
    { kind: 'message' as const, role: 'assistant' as const, text: 'late answer' }
  ]
  let calls = 0
  const watches: AsyncWatch[] = []
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1000,
    log: () => {},
    onReply: async (watch) => {
      watches.push(watch)
      calls += 1
      return calls === 1 ? 'retry' : 'settled'
    },
    autoStart: false
  })
  registry.register(watchRegistration('k-normal-retry'))
  await registry.pollOnce()
  assert.equal(calls, 1)
  assert.equal(registry.has('k-normal-retry'), true)
  assert.equal(registry.size, 1)
  await registry.pollOnce()
  assert.equal(calls, 2)
  assert.equal(watches.length, 2)
  assert.equal(watches[0], watches[1], 'the same watch object must be re-added in place')
  assert.equal(registry.has('k-normal-retry'), false)
  assert.equal(registry.size, 0)
})

test('Bridge.isSessionBusy is true while the async push send is pending', async () => {
  const entered = deferred()
  const release = deferred()
  let hold = false
  const ctx = setupBridge({
    channelOverrides: {
      async send(chatId, input) {
        if (hold && 'markdown' in input && input.markdown.includes('late answer')) {
          entered.resolve()
          await release.promise
        }
        ctx.sent.push({ chatId, input: input as { markdown: string } | { text: string } })
        return { messageId: 'out-hold' }
      }
    }
  })
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.has('oc_dm_1'), true)
    ctx.setReply({
      entries: [...OLD, handoffEntry(), { kind: 'message', role: 'assistant', text: 'late answer' }]
    })
    hold = true
    const polling = ctx.bridge.asyncWatcher.pollOnce()
    await entered.promise
    assert.equal(ctx.bridge.asyncWatcher.has('oc_dm_1'), false)
    assert.equal(ctx.bridge.asyncWatcher.isDelivering('oc_dm_1'), true)
    assert.equal(ctx.bridge.isSessionBusy('oc_dm_1'), true)
    release.resolve()
    await polling
    assert.equal(ctx.bridge.asyncWatcher.isDelivering('oc_dm_1'), false)
    assert.equal(ctx.bridge.isSessionBusy('oc_dm_1'), false)
  } finally {
    release.resolve()
    ctx.bridge.stop()
  }
})


test('onChange fires on register, cancel, stop, TTL expiry and delivery but not on no-op cancel', () => {
  let now = 1_000_000
  let changes = 0
  const entries = [
    handoffEntry(),
    { kind: 'message' as const, role: 'assistant' as const, text: 'late answer' }
  ]
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => now,
    log: () => {},
    onChange: () => {
      changes += 1
    },
    onReply: async () => {},
    autoStart: false,
    ttlMs: 60_000
  })
  // Cancelling a key that was never registered is a no-op and must not notify.
  registry.cancel('missing')
  assert.equal(changes, 0)
  registry.register(watchRegistration('k1'))
  assert.equal(changes, 1)
  registry.cancel('missing')
  assert.equal(changes, 1)
  registry.cancel('k1')
  assert.equal(changes, 2)
  // TTL expiry deletes the watch and notifies.
  registry.register(watchRegistration('k2'))
  now += 60_000
  return registry
    .pollOnce()
    .then(() => {
      assert.equal(registry.has('k2'), false)
      assert.equal(changes, 4)
      // A successful delivery deletes the watch and notifies before onReply.
      registry.register(watchRegistration('k3'))
      assert.equal(changes, 5)
      return registry.pollOnce()
    })
    .then(() => {
      assert.equal(registry.has('k3'), false)
      assert.equal(changes, 6)
      // stop() only notifies when it actually dropped watches.
      const empty = new AsyncWatchRegistry({
        readReply: async () => ({ state: 'done', entries: [] }),
        getConfig: () => DEFAULT_CONFIG,
        now: () => now,
        log: () => {},
        onChange: () => {
          changes += 1
        },
        onReply: async () => {},
        autoStart: false
      })
      empty.stop()
      assert.equal(changes, 6, 'stopping an empty registry must not notify')
      const populated = new AsyncWatchRegistry({
        readReply: async () => ({ state: 'done', entries: [] }),
        getConfig: () => DEFAULT_CONFIG,
        now: () => now,
        log: () => {},
        onChange: () => {
          changes += 1
        },
        onReply: async () => {},
        autoStart: false
      })
      populated.register(watchRegistration('k4'))
      assert.equal(changes, 7)
      populated.stop()
      assert.equal(changes, 8)
    })
})

test('a throwing onChange observer never disrupts the watch path', async () => {
  const entries = [
    handoffEntry(),
    { kind: 'message' as const, role: 'assistant' as const, text: 'late answer' }
  ]
  let deliveries = 0
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1_000_000,
    log: () => {},
    onChange: () => {
      throw new Error('observer exploded')
    },
    onReply: async () => {
      deliveries += 1
    },
    autoStart: false
  })
  assert.doesNotThrow(() => registry.register(watchRegistration('k1')))
  await registry.pollOnce()
  assert.equal(deliveries, 1)
  assert.equal(registry.size, 0)
})

test('async watch logs classify TTL stop as warn and delivery failure as error', async () => {
  const entries = [
    handoffEntry(),
    { kind: 'message' as const, role: 'assistant' as const, text: 'late answer' }
  ]
  const logs: Array<{ message: string; level?: LogLevel }> = []
  let now = 1_000_000
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => now,
    log: (message, level) => logs.push({ message, level }),
    onReply: async () => {
      throw new Error('push failed')
    },
    autoStart: false,
    ttlMs: 10_000
  })
  registry.register(watchRegistration('k-expire'))
  now += 10_000
  await registry.pollOnce()
  registry.register(watchRegistration('k-fail'))
  await registry.pollOnce()
  const ttl = logs.find((entry) => entry.message.includes('异步回推已停止'))
  const failed = logs.find((entry) => entry.message.includes('异步回推失败'))
  assert.ok(ttl)
  assert.equal(ttl!.level, 'warn')
  assert.ok(failed)
  assert.equal(failed!.level, 'error')
})

test('Bridge reports async watch changes to the observer', async () => {
  let changes = 0
  const ctx = setupBridge({
    observer: {
      asyncWatchChanged: () => {
        changes += 1
      }
    }
  })
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.has('oc_dm_1'), true)
    assert.ok(changes >= 1)
    const beforeDelivery = changes
    ctx.setReply({
      entries: [...OLD, handoffEntry(), { kind: 'message', role: 'assistant', text: 'late answer' }]
    })
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx.bridge.asyncWatcher.has('oc_dm_1'), false)
    assert.ok(changes > beforeDelivery)
  } finally {
    ctx.bridge.stop()
  }
})

test('cancelMessage notifies onChange when it removes watches and ignores unknown ids', () => {
  let changes = 0
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries: [] }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1_000_000,
    log: () => {},
    onChange: () => {
      changes += 1
    },
    onReply: async () => {},
    autoStart: false
  })
  registry.register(watchRegistration('k1'))
  registry.register(watchRegistration('k2'))
  assert.equal(changes, 2)
  assert.equal(registry.cancelMessage('missing'), false)
  assert.equal(changes, 2)
  assert.equal(registry.cancelMessage('m1'), true)
  assert.equal(changes, 3, 'removing the recalled watch must notify exactly once')
  assert.equal(registry.size, 0)
  registry.register(watchRegistration('k3'))
  assert.equal(changes, 4)
  assert.equal(registry.cancelMessage('other'), false)
  assert.equal(changes, 4)
  assert.equal(registry.cancelMessage('m1'), true)
  assert.equal(changes, 5)
  assert.equal(registry.size, 0)
})

test('ttlMs exposes the default window and per-watch startedAt/ttlMs overrides are honored', async () => {
  let now = 10_000
  const expired: string[] = []
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'working', entries: [] }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => now,
    log: () => {},
    onReply: async () => {},
    onExpired: (watch) => {
      expired.push(watch.key)
    },
    ttlMs: 60_000,
    autoStart: false
  })
  assert.equal(registry.ttlMs, 60_000)
  const registration = watchRegistration('k-recovered')
  registry.register({
    ...registration,
    body: undefined,
    handoffRef: 'm1',
    startedAt: 5_000,
    ttlMs: 10_000
  })
  // TTL is measured from the persisted startedAt, not registration time.
  now = 14_999
  await registry.pollOnce()
  assert.equal(registry.size, 1)
  assert.deepEqual(expired, [])
  now = 15_000
  await registry.pollOnce()
  assert.equal(registry.size, 0)
  assert.deepEqual(expired, ['k-recovered'])
})

test('a recovered ref-only watch detects a changed transcript hash and delivers', async () => {
  const baselineEntries: TranscriptEntry[] = [
    { kind: 'message', role: 'user', text: 'old' },
    { kind: 'message', role: 'assistant', text: 'old answer' }
  ]
  const entries: TranscriptEntry[] = [
    ...baselineEntries,
    handoffEntry('user-1', 'hello', 'recovered-ref'),
    { kind: 'message', role: 'assistant', text: 'recovered reply' }
  ]
  const delivered: Array<[string, string]> = []
  let state = 'running'
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state, entries }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1_000,
    log: () => {},
    onReply: async (watch, text) => {
      delivered.push([watch.key, text])
    },
    autoStart: false
  })
  registry.register({
    ...watchRegistration('k-ref'),
    body: undefined,
    handoffRef: 'recovered-ref',
    baseline: undefined,
    baselineCount: baselineEntries.length,
    baselineEntryHash: hashTranscriptAnchor(transcriptSnapshot(baselineEntries))
  })
  await registry.pollOnce()
  await registry.pollOnce()
  assert.deepEqual(delivered, [])
  assert.equal(registry.size, 1)
  // Finalization can be a state-only change with identical text.
  state = 'done'
  await registry.pollOnce()
  assert.deepEqual(delivered, [['k-ref', 'recovered reply']])

  // A hash matching the polled transcript suppresses delivery (no change yet).
  const unchanged: string[] = []
  const registry2 = new AsyncWatchRegistry({
    readReply: async () => ({ state: 'done', entries }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1_000,
    log: () => {},
    onReply: async (_watch, text) => {
      unchanged.push(text)
    },
    autoStart: false
  })
  registry2.register({
    ...watchRegistration('k-same'),
    body: undefined,
    handoffRef: 'recovered-ref',
    baseline: undefined,
    baselineEntryHash: hashTranscriptAnchor(transcriptSnapshot(entries))
  })
  await registry2.pollOnce()
  assert.deepEqual(unchanged, [])
  assert.equal(registry2.size, 1)
})

test('a closed Orca chat ends the watch with a chat_closed terminal notice and never delivers', async () => {
  const delivered: string[] = []
  const terminals: Array<[string, string, string]> = []
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({
      state: 'working',
      entries: [handoffEntry()]
    }),
    isChatClosed: async () => true,
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1_000,
    log: () => {},
    onReply: async (_watch, text) => {
      delivered.push(text)
    },
    onTerminal: async (watch, outcome, summary) => {
      terminals.push([watch.key, outcome, summary])
    },
    autoStart: false
  })
  registry.register(watchRegistration('k-closed'))
  await registry.pollOnce()
  assert.deepEqual(delivered, [])
  assert.deepEqual(terminals, [['k-closed', 'chat_closed', '']])
  assert.equal(registry.size, 0)
})

test('a completed reply still wins over a chat that just closed', async () => {
  const delivered: string[] = []
  const terminals: string[] = []
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({
      state: 'done',
      entries: [
        handoffEntry(),
        { kind: 'message', role: 'assistant', text: 'answer before close' }
      ]
    }),
    isChatClosed: async () => true,
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1_000,
    log: () => {},
    onReply: async (_watch, text) => {
      delivered.push(text)
    },
    onTerminal: async (_watch, outcome) => {
      terminals.push(outcome)
    },
    autoStart: false
  })
  registry.register(watchRegistration('k-closed-complete'))
  await registry.pollOnce()
  assert.deepEqual(delivered, ['answer before close'])
  assert.deepEqual(terminals, [])
  assert.equal(registry.size, 0)
})

test('a failed turn ends the watch early and reports a sanitized summary', async () => {
  const delivered: string[] = []
  const terminals: Array<[string, string, string]> = []
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({
      state: 'error',
      entries: [
        handoffEntry(),
        { kind: 'error', text: 'command failed\n\x1b[31mboom\x1b[0m' }
      ]
    }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => 1_000,
    log: () => {},
    onReply: async (_watch, text) => {
      delivered.push(text)
    },
    onTerminal: async (watch, outcome, summary) => {
      terminals.push([watch.key, outcome, summary])
    },
    autoStart: false
  })
  registry.register(watchRegistration('k-failed'))
  await registry.pollOnce()
  assert.deepEqual(delivered, [])
  assert.equal(terminals.length, 1)
  assert.equal(terminals[0]![0], 'k-failed')
  assert.equal(terminals[0]![1], 'failed')
  assert.match(terminals[0]![2], /boom/)
  assert.equal(terminals[0]![2].includes('\u001b'), false)
  assert.equal(registry.size, 0)
})

test('a failed turn with a missing host state ends the watch early with onTerminal and no push', async () => {
  for (const state of [undefined, null]) {
    const delivered: string[] = []
    const terminals: Array<[string, string, string]> = []
    const registry = new AsyncWatchRegistry({
      readReply: async () => ({
        state: state as unknown as string | null,
        entries: [
          handoffEntry(),
          { kind: 'error', text: 'command failed\n\x1b[31mboom\x1b[0m' }
        ]
      }),
      getConfig: () => DEFAULT_CONFIG,
      now: () => 1_000,
      log: () => {},
      onReply: async (_watch, text) => {
        delivered.push(text)
      },
      onTerminal: async (watch, outcome, summary) => {
        terminals.push([watch.key, outcome, summary])
      },
      autoStart: false
    })
    const key = `k-failed-${String(state)}`
    registry.register(watchRegistration(key))
    await registry.pollOnce()
    assert.deepEqual(delivered, [], String(state))
    assert.equal(terminals.length, 1, String(state))
    assert.equal(terminals[0]![0], key)
    assert.equal(terminals[0]![1], 'failed')
    assert.match(terminals[0]![2], /boom/)
    assert.equal(terminals[0]![2].includes('\u001b'), false)
    assert.equal(registry.size, 0)
  }
})

test('repeated polls stay pending for unfinished or unknown states until the turn settles', async () => {
  for (const state of ['working', 'running', 'blocked', 'waiting', undefined]) {
    const delivered: string[] = []
    let current = state as unknown as string | null
    const entries = [
      handoffEntry(),
      { kind: 'message', role: 'assistant', text: 'still reviewing' }
    ]
    const registry = new AsyncWatchRegistry({
      readReply: async () => ({ state: current, entries }),
      getConfig: () => DEFAULT_CONFIG,
      now: () => 1_000,
      log: () => {},
      onReply: async (_watch, text) => {
        delivered.push(text)
      },
      autoStart: false
    })
    registry.register(watchRegistration(`k-wait-${String(state)}`))
    for (let poll = 0; poll < 3; poll++) {
      await registry.pollOnce()
      assert.deepEqual(delivered, [], String(state))
      assert.equal(registry.size, 1, String(state))
    }
    // Same entries, only the state changes to done: now the reply is pushed.
    current = 'done'
    await registry.pollOnce()
    assert.deepEqual(delivered, ['still reviewing'], String(state))
    assert.equal(registry.size, 0, String(state))
  }
})

test('blocked and waiting async watches ignore changing progress until the turn settles', async () => {
  for (const state of ['blocked', 'waiting'] as const) {
    const delivered: string[] = []
    const terminals: string[] = []
    let reads = 0
    let currentState: string | null = state
    const registry = new AsyncWatchRegistry({
      readReply: async () => {
        reads += 1
        const entries: TranscriptEntry[] = [
          ...OLD,
          handoffEntry(),
          { kind: 'message', role: 'assistant', text: `progress ${reads}` }
        ]
        if (currentState === 'done') {
          entries.push({ kind: 'message', role: 'assistant', text: 'final async answer' })
        }
        return { state: currentState, entries }
      },
      getConfig: () => DEFAULT_CONFIG,
      now: () => 1_000,
      log: () => {},
      onReply: async (_watch, text) => {
        delivered.push(text)
      },
      onTerminal: async (_watch, outcome) => {
        terminals.push(outcome)
      },
      autoStart: false
    })
    registry.register(watchRegistration(`k-${state}`))
    for (let poll = 0; poll < 3; poll++) {
      await registry.pollOnce()
      assert.deepEqual(delivered, [], `${state} poll ${poll}`)
      assert.deepEqual(terminals, [], `${state} poll ${poll}`)
      assert.equal(registry.size, 1, `${state} poll ${poll}`)
    }
    assert.equal(reads, 3, state)

    currentState = 'done'
    await registry.pollOnce()
    assert.deepEqual(delivered, ['final async answer'], state)
    assert.deepEqual(terminals, [], state)
    assert.equal(registry.size, 0, state)
  }
})

test('blocked and waiting async watches expire at the TTL without pushing changing progress', async () => {
  for (const state of ['blocked', 'waiting'] as const) {
    const key = `k-ttl-${state}`
    let now = 1_000_000
    let reads = 0
    const delivered: string[] = []
    const terminals: string[] = []
    const expired: string[] = []
    const logs: Array<{ message: string; level?: LogLevel }> = []
    let changes = 0
    const registry = new AsyncWatchRegistry({
      readReply: async () => {
        reads += 1
        return {
          state,
          entries: [
            ...OLD,
            handoffEntry(),
            { kind: 'message', role: 'assistant', text: `progress ${reads}` }
          ]
        }
      },
      getConfig: () => DEFAULT_CONFIG,
      now: () => now,
      log: (message, level) => logs.push({ message, level }),
      onChange: () => {
        changes += 1
      },
      onReply: async (_watch, text) => {
        delivered.push(text)
      },
      onTerminal: async (_watch, outcome) => {
        terminals.push(outcome)
      },
      onExpired: (watch) => {
        expired.push(watch.key)
      },
      ttlMs: 60_000,
      autoStart: false
    })
    registry.register(watchRegistration(key))
    assert.equal(changes, 1, state)

    now = 1_030_000
    await registry.pollOnce()
    await registry.pollOnce()
    assert.equal(reads, 2, state)
    assert.deepEqual(delivered, [], state)
    assert.deepEqual(terminals, [], state)
    assert.deepEqual(expired, [], state)
    assert.equal(registry.size, 1, state)
    assert.equal(changes, 1, state)

    now = 1_060_000
    await registry.pollOnce()
    assert.equal(reads, 2, `${state} expiry must not read the transcript`)
    assert.deepEqual(delivered, [], state)
    assert.deepEqual(terminals, [], state)
    assert.deepEqual(expired, [key], state)
    assert.equal(registry.size, 0, state)
    assert.equal(changes, 2, state)
    const stop = logs.find((entry) => entry.message.includes('异步回推已停止'))
    assert.ok(stop, state)
    assert.equal(stop!.level, 'warn', state)
    assert.match(stop!.message, /超过 1 分钟未见回复/, state)

    // The expired watch is gone: further polls neither read nor notify again.
    await registry.pollOnce()
    assert.equal(reads, 2, state)
    assert.deepEqual(expired, [key], state)
    assert.equal(changes, 2, state)
  }
})

test('legacy idle and completed async watches deliver the anchored reply', async () => {
  for (const state of ['idle', 'completed'] as const) {
    const delivered: string[] = []
    const terminals: string[] = []
    const registry = new AsyncWatchRegistry({
      readReply: async () => ({
        state,
        entries: [
          ...OLD,
          handoffEntry(),
          { kind: 'message', role: 'assistant', text: `answer for ${state}` }
        ]
      }),
      getConfig: () => DEFAULT_CONFIG,
      now: () => 1_000,
      log: () => {},
      onReply: async (_watch, text) => {
        delivered.push(text)
      },
      onTerminal: async (_watch, outcome) => {
        terminals.push(outcome)
      },
      autoStart: false
    })
    registry.register(watchRegistration(`k-${state}`))
    await registry.pollOnce()
    assert.deepEqual(delivered, [`answer for ${state}`], state)
    assert.deepEqual(terminals, [], state)
    assert.equal(registry.size, 0, state)
  }
})

test('an unknown state without an error entry waits for the TTL and only reports onExpired', async () => {
  let now = 1_000
  const delivered: string[] = []
  const terminals: string[] = []
  const expired: string[] = []
  const entries = [
    handoffEntry(),
    { kind: 'message', role: 'assistant', text: 'progress only' }
  ]
  const registry = new AsyncWatchRegistry({
    readReply: async () => ({ state: undefined as unknown as string | null, entries }),
    getConfig: () => DEFAULT_CONFIG,
    now: () => now,
    log: () => {},
    onReply: async (_watch, text) => {
      delivered.push(text)
    },
    onTerminal: async (_watch, outcome) => {
      terminals.push(outcome)
    },
    onExpired: (watch) => {
      expired.push(watch.key)
    },
    ttlMs: 60_000,
    autoStart: false
  })
  registry.register(watchRegistration('k-unknown-ttl'))
  now = 30_000
  await registry.pollOnce()
  await registry.pollOnce()
  assert.deepEqual(delivered, [])
  assert.deepEqual(terminals, [])
  assert.deepEqual(expired, [])
  assert.equal(registry.size, 1)
  now = 61_000
  await registry.pollOnce()
  assert.deepEqual(delivered, [])
  assert.deepEqual(terminals, [])
  assert.deepEqual(expired, ['k-unknown-ttl'])
  assert.equal(registry.size, 0)
})

test('a missing-state turn with assistant text and an error entry ends failed without pushing', async () => {
  for (const state of [undefined, null]) {
    const delivered: string[] = []
    const terminals: Array<[string, string, string]> = []
    const registry = new AsyncWatchRegistry({
      readReply: async () => ({
        state: state as unknown as string | null,
        entries: [
          handoffEntry(),
          { kind: 'message', role: 'assistant', text: 'partial answer' },
          { kind: 'error', text: 'runner failed' }
        ]
      }),
      getConfig: () => DEFAULT_CONFIG,
      now: () => 1_000,
      log: () => {},
      onReply: async (_watch, text) => {
        delivered.push(text)
      },
      onTerminal: async (watch, outcome, summary) => {
        terminals.push([watch.key, outcome, summary])
      },
      autoStart: false
    })
    const key = `k-missing-with-text-${String(state)}`
    registry.register(watchRegistration(key))
    await registry.pollOnce()
    assert.deepEqual(delivered, [], String(state))
    assert.deepEqual(terminals, [[key, 'failed', 'runner failed']], String(state))
    assert.equal(registry.size, 0)
  }
})

test('an unknown state with no error entry ends as chat_closed when the Orca chat is closed', async () => {
  const entrySets: TranscriptEntry[][] = [
    [handoffEntry()],
    [handoffEntry(), { kind: 'message', role: 'assistant', text: 'progress text' }]
  ]
  for (const state of [undefined, null]) {
    for (const entries of entrySets) {
      const delivered: string[] = []
      const terminals: Array<[string, string, string]> = []
      const registry = new AsyncWatchRegistry({
        readReply: async () => ({ state: state as unknown as string | null, entries }),
        isChatClosed: async () => true,
        getConfig: () => DEFAULT_CONFIG,
        now: () => 1_000,
        log: () => {},
        onReply: async (_watch, text) => {
          delivered.push(text)
        },
        onTerminal: async (watch, outcome, summary) => {
          terminals.push([watch.key, outcome, summary])
        },
        autoStart: false
      })
      const key = `k-closed-unknown-${String(state)}-${entries.length}`
      registry.register(watchRegistration(key))
      await registry.pollOnce()
      assert.deepEqual(delivered, [], key)
      assert.deepEqual(terminals, [[key, 'chat_closed', '']], key)
      assert.equal(registry.size, 0, key)
    }
  }
})

test('resolveTerminalOutcome accepts completed and idle turn states with a reply', () => {
  const entries: TranscriptEntry[] = [
    handoffEntry(),
    { kind: 'message', role: 'assistant', text: 'done' }
  ]
  for (const state of ['done', 'idle', 'completed']) {
    assert.equal(
      resolveTerminalOutcome({ entries, state, anchor: 'm1', chatClosed: true, expired: true }),
      'completed',
      state
    )
  }
})

test('resolveTerminalOutcome orders completed over failed over chat_closed over expired', () => {
  const entries: TranscriptEntry[] = [
    handoffEntry(),
    { kind: 'message', role: 'assistant', text: 'done' }
  ]
  assert.equal(
    resolveTerminalOutcome({
      entries,
      state: 'error',
      anchor: 'm1',
      chatClosed: true,
      expired: true
    }),
    'completed'
  )
  assert.equal(
    resolveTerminalOutcome({
      entries: [handoffEntry()],
      state: 'error',
      anchor: 'm1',
      chatClosed: true,
      expired: true
    }),
    'failed'
  )
  assert.equal(
    resolveTerminalOutcome({
      entries: [handoffEntry()],
      state: 'done',
      anchor: 'm1',
      chatClosed: true,
      expired: true
    }),
    'chat_closed'
  )
  assert.equal(
    resolveTerminalOutcome({
      entries: [handoffEntry()],
      state: 'done',
      anchor: 'm1',
      expired: true
    }),
    'expired'
  )
  assert.equal(
    resolveTerminalOutcome({
      entries: [handoffEntry()],
      state: 'working',
      anchor: 'm1'
    }),
    'pending'
  )
})
