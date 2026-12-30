import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { readdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LarkChannelError } from '@larksuite/channel'
import {
  Bridge,
  HANDOFF_STATIC_PREFIX,
  NOTIFY,
  buildSubject,
  formatReplyCardFooter,
  groupAppLink,
  resolveAsyncReplyHeader,
  resolveAsyncWaitNotice,
  sanitizeLabel,
  SUBJECT_LABEL_MAX,
  type BridgeGateway,
  type BridgeOptions,
  type ChannelPort,
  type IncomingMessage,
  type ItemsPort,
  type MediaPort,
  type OutboundFilePort,
  type OutboundImagePort,
  type ReferencePort
} from '../src/bridge'
import { OrcaCli, type ReadReplyResult } from '../src/cli'
import { DEFAULT_CONFIG, type BridgeConfig } from '../src/config'
import { READ_ONLY_GROUP_MEMBER_DECLARATION } from '../src/policy'
import { JournalProgressReader } from '../src/journal'
import { MappingStore } from '../src/mapping'
import { DeliveredRefStore, OpenRunStore } from '../src/open-runs'
import type { BridgeObserver } from '../src/panel-metrics'
import { SessionSwitchGate } from '../src/session-gate'
import { MediaStore } from '../src/media'
import {
  ReferenceExpander,
  REFERENCE_LIMITS,
  type RawReferenceItem
} from '../src/reference'
import type { GroupHistorySource } from '../src/group-context'
import type { LastRefused } from '../src/protocol'
import { DOC_ERROR_MESSAGES, DOC_UNTRUSTED_NOTICE, type DocReaderPort } from '../src/doc-reader'
import {
  emptyTranscriptSnapshot,
  hashTranscriptAnchor,
  type BotChatView,
  type TranscriptEntry
} from '../src/replies'
import { createStateFile, fakeEnv, fakeOrcaScript, memoryStorage, type MemoryStorage } from './helpers'
import { makePng } from './png-fixture'

let DatabaseSync: any = null
try {
  DatabaseSync = createRequire(import.meta.url)('node:sqlite').DatabaseSync
} catch {
  DatabaseSync = null
}

const skipSqlite = DatabaseSync ? false : 'node:sqlite is unavailable'

const FAST = {
  // These are units of *virtual* time (see the clock in `setup`), not wall
  // clock: a slow child process can never eat the wait budget, so the number
  // of polls is fixed by these values alone. 500 leaves room for the longest
  // scripted read sequence (4 polls) inside a 2000 ms deadline while keeping a
  // turn that must time out to a handful of polls instead of hundreds.
  pollIntervalMs: 500,
  newChatTimeoutMs: 500,
  newChatPollMs: 5,
  replyTimeoutMs: 2000
}

interface SentRecord {
  chatId: string
  input:
    | { markdown: string }
    | { text: string }
    | { card: object }
    | { cardId: string }
    | { image: { source: Buffer } }
    | { file: { source: Buffer; fileName: string } }
  options?: { replyTo?: string; replyInThread?: boolean }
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
  /** Throws for a card sent to this chat/user id only (e.g. a DM detail card). */
  failCardChat?: string
  failCardUpdate?: boolean
  /** Throws for an image send; a string supplies the platform error code. */
  failImage?: boolean | string
  /** Provides updateCard/recallMessage; without it no progress card can be posted. */
  progress?: boolean
  options?: Partial<BridgeOptions>
  mappings?: Record<string, { orcaChatId: string; updatedAt: number }>
  journal?: JournalProgressReader
  /** Replaces the fake CLI; used to hold a turn in flight deterministically. */
  gateway?: BridgeGateway
  /** Virtual clock seams for the reply-timeout tests. */
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /** Provides reaction methods; its calls are recorded. */
  reactions?: boolean
  /** Emoji types the fake channel rejects, to exercise the fallback chain. */
  failReactions?: string[]
  /** Replaces channel methods after the built-in fakes (to hold a call open). */
  channelOverrides?: Partial<ChannelPort>
  /** Runs after a fake send is recorded but before it resolves. */
  onSend?: (chatId: string, input: SentRecord['input']) => void | Promise<void>
  /** Provides quoted/forwarded reference expansion. */
  references?: ReferencePort
  /** Provides Orca item queries/answers (/items, /answer, quoted cards). */
  items?: ItemsPort
  /** Provides inbound image downloads. */
  media?: MediaPort
  /** Provides outbound local-image extraction. */
  outboundImages?: OutboundImagePort
  /** Provides outbound local-file extraction. */
  outboundFiles?: OutboundFilePort
  /** Optional group history seam for the opt-in recent-context feature. */
  groupHistory?: GroupHistorySource
  /** Redeems `/pair` attempts; the worker owns code verification. */
  onPair?: (message: IncomingMessage) => Promise<boolean>
  /** v1.0 B5: silently records refused @-mentioned groups. */
  onDiscoveredGroup?: (input: { chatId: string; chatName?: string }) => void | Promise<void>
  /** Owner-validity gate; returning false simulates a committed delete. */
  isActive?: () => boolean
  /** Optional cloud-document reader seam; absent disables doc reading. */
  docReader?: import('../src/doc-reader').DocReaderPort
  /** Shared session switch gate for switch-race tests. */
  switchGate?: SessionSwitchGate
  /** Observability observer capturing task outcomes. */
  observer?: BridgeObserver
  /** Shared storage (for restart-recovery tests that reuse the same store). */
  storage?: MemoryStorage
  /** Opt-in persisted recovery stores; absent keeps existing tests in-memory. */
  openRuns?: OpenRunStore
  deliveredRefs?: DeliveredRefStore
  /** Profile id used for stop-button identities and profile validation. */
  profileId?: string
  /** In-memory counters for `/usage` (never read from disk by the bridge). */
  usage?: () => import('../src/commands').UsageCounters
}

function formatRejected(msg: string): LarkChannelError {
  return new LarkChannelError('format_error', msg, {
    cause: { response: { status: 400, data: { code: 230001, msg } } }
  })
}

interface ReactionRecord {
  messageId: string
  emoji?: string
  reactionId?: string
}

function setup(state: Record<string, unknown>, overrides: SetupOverrides = {}) {
  const stateFile = createStateFile(state)
  const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(stateFile.path) })
  const storage =
    overrides.storage ??
    memoryStorage(overrides.mappings ? { mappings: overrides.mappings } : {})
  const mappings = new MappingStore(storage)
  const sent: SentRecord[] = []
  const updates: CardUpdate[] = []
  const recalls: string[] = []
  const logs: string[] = []
  const refused: LastRefused[] = []
  const discovered: Array<{ chatId: string; chatName?: string }> = []
  const reactionAdds: ReactionRecord[] = []
  const reactionRemoves: ReactionRecord[] = []
  let reactionSeq = 0
  let cardSeq = 0
  const channel: ChannelPort = {
    async send(chatId, input, options) {
      if (overrides.failMarkdown && 'markdown' in input) {
        throw formatRejected('invalid markdown content')
      }
      if (overrides.failCardSend && 'card' in input) {
        throw formatRejected('invalid card content')
      }
      if (overrides.failCardChat === chatId && 'card' in input) {
        throw formatRejected('invalid dm card content')
      }
      if (overrides.failImage && 'image' in input) {
        throw Object.assign(new Error('image rejected'), {
          code: typeof overrides.failImage === 'string' ? overrides.failImage : 'upload_failed'
        })
      }
      if (
        overrides.failTextMatching &&
        'text' in input &&
        input.text.includes(overrides.failTextMatching)
      ) {
        throw new Error('text rejected')
      }
      sent.push({ chatId, input, options })
      // Lets a test commit a stop/retire at the exact boundary where the
      // platform send has completed but its caller has not resumed yet.
      if (overrides.onSend) await overrides.onSend(chatId, input)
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
  if (overrides.reactions) {
    channel.addReaction = async (messageId, emoji) => {
      reactionSeq += 1
      if (overrides.failReactions?.includes(emoji)) throw new Error('reaction rejected')
      reactionAdds.push({ messageId, emoji })
      return `reaction-${reactionSeq}`
    }
    channel.removeReaction = async (messageId, reactionId) => {
      reactionRemoves.push({ messageId, reactionId })
    }
  }
  // Applied last so a test can replace `send`/`updateCard`/`addReaction` with
  // a deferred implementation while keeping the recorded arrays above.
  if (overrides.channelOverrides) Object.assign(channel, overrides.channelOverrides)
  const config: BridgeConfig = {
    ...DEFAULT_CONFIG,
    botName: 'TestBot',
    dmAllowlist: ['ou_user'],
    groupsEnabled: true,
    groupAllowlist: ['oc_group'],
    // The group sender gate is strict; this fixture allows the senders the
    // group tests use so those tests still exercise the mention and card
    // rules. Strict-mode behaviour has its own policy tests.
    groupSenderAllowlist: ['ou_user', 'ou_stranger', 'ou_trusted', 'u_group_user'],
    // Most tests assert the pre-0.5.0 chunked Markdown reply; Card 2.0 reply
    // rendering has its own tests that opt into a card mode.
    replyCardMode: 'classic',
    // Progress is off by default now; tests that provide updateCard opt in
    // unless they explicitly pass showProgress.
    ...(overrides.progress ? { showProgress: true } : {}),
    ...overrides.config
  }
  // Progress tests must not read this machine's real Orca journal: point the
  // reader at a path that cannot exist unless the test injects its own.
  const journal =
    overrides.journal ??
    (overrides.progress
      ? new JournalProgressReader({ dbPath: join(tmpdir(), `orca-feishu-missing-${process.pid}.db`) })
      : undefined)
  // Virtual clock: deadlines (reply wait, new-chat discovery, drop notices)
  // advance only when the bridge sleeps. A poll that spawns two child
  // processes can take hundreds of milliseconds of wall clock, but it costs
  // one `pollIntervalMs` of virtual time, so a slow machine can no longer
  // expire a deadline before the scripted transcript is read. Tests that need
  // to assert elapsed time pass their own `now`/`sleep` pair.
  let virtualNow = Date.now()
  const now = overrides.now ?? (() => virtualNow)
  const sleep =
    overrides.sleep ??
    (async (ms: number) => {
      virtualNow += ms
    })
  const bridge = new Bridge({
    gateway: overrides.gateway ?? cli,
    channel,
    mappings,
    getConfig: () => config,
    log: (message) => {
      logs.push(message)
    },
    onRefused: (value) => {
      refused.push(value)
    },
    onDiscoveredGroup: (value) => {
      discovered.push(value)
      return overrides.onDiscoveredGroup?.(value)
    },
    options: { ...FAST, ...overrides.options },
    journal,
    references: overrides.references,
    items: overrides.items,
    media: overrides.media,
    outboundImages: overrides.outboundImages,
    outboundFiles: overrides.outboundFiles,
    groupHistory: overrides.groupHistory,
    onPair: overrides.onPair,
    isActive: overrides.isActive,
    docReader: overrides.docReader,
    switchGate: overrides.switchGate,
    observer: overrides.observer,
    openRuns: overrides.openRuns,
    deliveredRefs: overrides.deliveredRefs,
    profileId: overrides.profileId,
    usage: overrides.usage,
    now,
    sleep
  })
  return {
    bridge,
    sent,
    refused,
    discovered,
    stateFile,
    storage,
    mappings,
    updates,
    recalls,
    logs,
    config,
    reactionAdds,
    reactionRemoves
  }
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
    senderType: 'user',
    rawContentType: 'text',
    mentionedBot: false,
    createTime: Date.now()
  }
}

/**
 * The real `orca agent read` shape of a handoff: a mail envelope around the
 * body. `ref` is the per-message marker the bridge appends; a test transcript
 * must carry the same id as the Feishu message it answers.
 */
function handoffEntry(body: string, sender = 'user-1', ref?: string): Record<string, string> {
  // Every handoff body starts with the stable instruction prefix; tests pass
  // only the dynamic part so their assertions stay readable.
  const full = `${HANDOFF_STATIC_PREFIX}${body}`
  const payload = ref ? `${full}\n[ref: ${ref}]` : full
  return {
    kind: 'message',
    role: 'user',
    text: [
      '──── From: PLUGIN:FEISHU-BRIDGE (plugin:feishu-bridge) (handoff) ────',
      `Subject: Feishu: ${sender}`,
      payload,
      '[Payload: {"botRequest":{"from":"plugin:feishu-bridge","kind":"handoff"}}]',
      '[Reply: orca orchestration reply --id msg_1 --from orca_session_id:x --body "..."]',
      '────────────────────────────────────────────────────────────'
    ].join('\n')
  }
}

// The title Orca actually writes for a plugin handoff: its address prefix plus
// the subject clipped at a word boundary to the remaining 58 units.
const TITLE_PREFIX = "plugin:feishu-bridge: "
const TITLE_SUBJECT_MAX = 58

function clipAtWord(value: string, max: number): string {
  if (value.length <= max) return value
  let cut = max - 1
  const code = value.charCodeAt(cut - 1)
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1
  const slice = value.slice(0, cut)
  const space = slice.lastIndexOf(' ')
  return `${(space > 0 ? slice.slice(0, space) : slice).trimEnd()}…`
}

function orcaTitle(subject: string): string {
  return TITLE_PREFIX + clipAtWord(subject, TITLE_SUBJECT_MAX)
}

/** True when `value` contains a high surrogate without its low half, or vice versa. */
function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true
      index += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true
    }
  }
  return false
}

function group(
  messageId: string,
  senderId = 'ou_stranger',
  content = 'hello group'
): IncomingMessage {
  return {
    messageId,
    chatId: 'oc_group',
    chatType: 'group',
    senderId,
    senderName: 'group-user',
    chatName: 'security-group',
    content,
    senderType: 'user',
    rawContentType: 'text',
    mentionedBot: true,
    createTime: Date.now()
  }
}

class ProgressSpyJournal extends JournalProgressReader {
  reads = 0
  constructor(private readonly result: { steps: any[]; thinking?: string } | null = null) {
    super({ dbPath: join(tmpdir(), `orca-feishu-spy-${process.pid}.db`) })
  }
  override read(_sessionId: string) {
    this.reads += 1
    return this.result
  }
}

/**
 * Waits for every queue to drain. This is event-driven: the bridge resolves
 * `whenIdle()` exactly when the last turn finishes, so a slow child process
 * only delays the test, it never fails it. The timer is a deadlock backstop
 * (a bridge bug that never settles), far above the wall-clock cost of the
 * bounded poll counts the virtual clock produces.
 */
const SETTLE_DEADLOCK_GUARD_MS = 60_000

async function settle(bridge: Bridge): Promise<void> {
  let guard: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      bridge.whenIdle(),
      new Promise<never>((_, reject) => {
        guard = setTimeout(
          () => reject(new Error('bridge did not settle (deadlock guard)')),
          SETTLE_DEADLOCK_GUARD_MS
        )
      })
    ])
  } finally {
    if (guard !== undefined) clearTimeout(guard)
  }
}

/**
 * An in-memory gateway that completes each turn as soon as its handoff is
 * sent. With `gateFirst`, the very first handoff stays pending until
 * `release()`, which keeps exactly one turn in flight for queue tests without
 * relying on timers or process startup.
 */
function scriptedGateway(options: { gateFirst?: boolean } = {}): {
  gateway: BridgeGateway
  release: () => void
  handoffs: string[]
} {
  const chats: BotChatView[] = []
  const transcripts = new Map<string, TranscriptEntry[]>()
  const handoffs: string[] = []
  const gates: Array<() => void> = []
  let chatSeq = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return chats.map((chat) => ({ ...chat }))
    },
    async readReply(chatId: string) {
      return {
        text: null,
        state: 'done',
        entries: (transcripts.get(chatId) ?? []).map((entry) => ({ ...entry })),
        limited: false
      }
    },
    async sendHandoff({ chat, subject, body }) {
      if (options.gateFirst && handoffs.length === 0) {
        await new Promise<void>((resolve) => gates.push(resolve))
      }
      let chatId = chat
      if (chat === 'new') {
        chatId = `chat-new-${(chatSeq += 1)}`
        chats.push({
          id: chatId,
          // Mirror Orca's real title so discovery sees a realistic value.
          title: orcaTitle(subject),
          lastActivityAt: 0,
          lastSaid: null,
          closed: false
        })
        transcripts.set(chatId, [])
      }
      const entries = transcripts.get(chatId) ?? []
      // Real transcripts start the handoff user entry with its body.
      entries.push({ kind: 'message', role: 'user', text: body })
      entries.push({
        kind: 'message',
        role: 'assistant',
        text: `reply ${handoffs.length + 1}`
      })
      transcripts.set(chatId, entries)
      handoffs.push(body)
    }
  }
  return { gateway, handoffs, release: () => gates.shift()?.() }
}

/** A chat that never answers: `readReply` always reports a busy turn. */
function idleGateway(): BridgeGateway {
  return {
    async listChats() {
      return [
        { id: 'chat-1', title: 'Feishu: user-1', lastActivityAt: 0, lastSaid: null, closed: false }
      ]
    },
    async readReply() {
      return { text: null, state: 'working', entries: [], limited: false }
    },
    async sendHandoff() {}
  }
}

test('a DM creates a Bot chat, sends a handoff, and forwards the full reply', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'Reply **one**' })
  try {
    const decision = await ctx.bridge.handleMessage(dm('m1'))
    assert.deepEqual(decision, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)

    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    assert.equal(after.sent[0].chat, 'new')
    assert.equal(
      after.sent[0].body,
      `${HANDOFF_STATIC_PREFIX}[Feishu DM] user-1: hello\n[ref: m1]`
    )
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

test('an image-only message puts the attachment block before the reference marker', async () => {
  const prepared: Array<{ messageId: string; keys: string[] }> = []
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    {
      media: {
        async prepare(messageId, resources) {
          prepared.push({
            messageId,
            keys: (resources ?? []).map((resource) => resource.fileKey ?? '')
          })
          return { text: '[Feishu 附件图片]\n- /tmp/pic.png' }
        }
      }
    }
  )
  try {
    const decision = await ctx.bridge.handleMessage({
      ...dm('m-img', ''),
      rawContentType: 'image',
      resources: [{ type: 'image', fileKey: 'img_v2_1' }]
    })
    assert.deepEqual(decision, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)

    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    assert.equal(
      after.sent[0]!.body,
      `${HANDOFF_STATIC_PREFIX}[Feishu DM] user-1: \n\n[Feishu 附件图片]\n- /tmp/pic.png\n[ref: m-img]`
    )
    assert.deepEqual(prepared, [{ messageId: 'm-img', keys: ['img_v2_1'] }])
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('outbound local images are uploaded after the text with the same reply target', async () => {
  const image = Buffer.from('89504e470d0a1a0a', 'hex')
  const collected: string[] = []
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'see ![pic](/tmp/pic.png)' },
    {
      outboundImages: {
        async collect(text) {
          collected.push(text)
          return { text: 'see', images: [{ source: image }] }
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)

    assert.deepEqual(collected, ['see ![pic](/tmp/pic.png)'])
    assert.equal(ctx.sent.length, 2)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'see' })
    assert.deepEqual(ctx.sent[1]!.input, { image: { source: image } })
    assert.equal(ctx.sent[1]!.options?.replyTo, 'm1')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('an image-only message with transfer off becomes a [图片] placeholder', async () => {
  let mediaCalls = 0
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    {
      config: { imageTransferEnabled: false },
      media: {
        async prepare() {
          mediaCalls += 1
          return { text: 'should not run' }
        }
      }
    }
  )
  try {
    const decision = await ctx.bridge.handleMessage({
      ...dm('m-img', ''),
      rawContentType: 'image',
      resources: [{ type: 'image', fileKey: 'img_v2_1' }]
    })
    assert.deepEqual(decision, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)

    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(
      after.sent[0]!.body,
      `${HANDOFF_STATIC_PREFIX}[Feishu DM] user-1: [图片]\n[ref: m-img]`
    )
    assert.equal(mediaCalls, 0)
    // The turn is a normal reply, not the "no bot" / empty-message notice.
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'ok' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a smart-mode reply is sent as Card 2.0', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: '## 结论\n\n已处理完成。' },
    { config: { replyCardMode: 'smart' } }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const card = ctx.sent.find((record) => 'card' in record.input)
    assert.ok(card)
    const value = card!.input as { card: { schema: string; body: { elements: Array<Record<string, unknown>> } } }
    assert.equal(value.card.schema, '2.0')
    assert.match(JSON.stringify(value.card), /结论/)
    assert.match(JSON.stringify(value.card), /已处理完成/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a rejected Card 2.0 reply falls back to markdown', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'Reply **one**' },
    { config: { replyCardMode: 'smart' }, failCardSend: true }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'Reply **one**' })
    assert.ok(ctx.logs.some((line) => line.includes('降级')))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a Card 2.0 fallback keeps the owner-dm group AppLink', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'Reply **one**' },
    {
      config: { groupReplyMode: 'owner-dm', replyCardMode: 'smart' },
      failCardSend: true
    }
  )
  try {
    await ctx.bridge.handleMessage(group('g1', 'ou_stranger'))
    await settle(ctx.bridge)
    const reply = ctx.sent.find((record) => 'markdown' in record.input)
    assert.ok(reply)
    assert.match(
      'markdown' in reply!.input ? reply!.input.markdown : '',
      /回到原群：https:\/\/applink\.feishu\.cn/
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a merge_forward never downloads its child images', async () => {
  let mediaCalls = 0
  const references: ReferencePort = {
    expand: async () => ({
      text: '<<<REFERENCE_CONTEXT\n- record\nREFERENCE_CONTEXT>>>',
      itemCount: 1,
      truncated: false,
      timedOut: false,
      failed: false
    })
  }
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    {
      references,
      media: {
        async prepare() {
          mediaCalls += 1
          return { text: '[Feishu 附件图片]' }
        }
      }
    }
  )
  try {
    const message: IncomingMessage = {
      ...dm('m1', ''),
      rawContentType: 'merge_forward',
      resources: [{ type: 'image', fileKey: 'img_merge' }]
    }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(mediaCalls, 0)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    // The forwarded record is summarized read-only; its child image is not
    // attached, and the empty request keeps a readable placeholder.
    assert.match(after.sent[0]!.body, /\[图片\]/)
    assert.doesNotMatch(after.sent[0]!.body, /\[Feishu 附件图片\]/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('an image-only message whose download fails still gets a [图片] placeholder', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    {
      media: {
        async prepare() {
          throw new Error('download failed')
        }
      }
    }
  )
  try {
    const message: IncomingMessage = {
      ...dm('m-img', ''),
      rawContentType: 'image',
      resources: [{ type: 'image', fileKey: 'img_v2_1' }]
    }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.match(after.sent[0]!.body, /\[图片\]/)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'ok' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('two timed-out turns in one chat each push their own image', async () => {
  let handoffBody = ''
  let entries: TranscriptEntry[] = []
  let state = 'working'
  const gateway: BridgeGateway = {
    async listChats() {
      return [
        { id: 'chat-1', title: 'Feishu: user-1', lastActivityAt: 0, lastSaid: null, closed: false }
      ]
    },
    async readReply() {
      return { text: null, state, entries, limited: false }
    },
    async sendHandoff(options) {
      handoffBody = options.body
      entries = []
      state = 'working'
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      options: { replyTimeoutMs: 30 },
      outboundImages: {
        async collect(text) {
          return {
            text,
            images: [{ source: Buffer.from(text.includes('late two') ? 'two' : 'one') }]
          }
        }
      }
    }
  )
  try {
    const runTurn = async (
      messageId: string,
      text: string,
      reply: string
    ): Promise<void> => {
      assert.deepEqual(await ctx.bridge.handleMessage(dm(messageId, text)), { allowed: true, accessLevel: 'full' })
      await settle(ctx.bridge)
      const dynamic = handoffBody
        .replace(HANDOFF_STATIC_PREFIX, '')
        .replace(new RegExp(`\\n\\[ref: ${messageId}\\]$`), '')
      entries = [
        handoffEntry(dynamic, 'user-1', messageId),
        { kind: 'message', role: 'assistant', text: reply }
      ]
      state = 'done'
      await ctx.bridge.asyncWatcher.pollOnce()
    }

    await runTurn('m1', 'first', 'late one')
    await runTurn('m2', 'second', 'late two')

    const images = ctx.sent.filter((record) => 'image' in record.input)
    assert.equal(images.length, 2)
    assert.deepEqual(images[0]!.input, { image: { source: Buffer.from('one') } })
    assert.deepEqual(images[1]!.input, { image: { source: Buffer.from('two') } })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('owner-dm pure-image replies still carry the AppLink back to the group', async () => {
  const image = Buffer.from('89504e470d0a1a0a', 'hex')
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ignored' },
    {
      config: { groupReplyMode: 'owner-dm' },
      outboundImages: {
        async collect() {
          return { text: '', images: [{ source: image }] }
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('g1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)

    const imageSend = ctx.sent.find((record) => 'image' in record.input)
    assert.ok(imageSend)
    assert.equal(imageSend.chatId, 'ou_stranger')
    const linkSend = ctx.sent.find(
      (record) =>
        'markdown' in record.input &&
        record.chatId === 'ou_stranger' &&
        record.input.markdown.includes('回到原群')
    )
    assert.ok(linkSend)
    assert.ok(
      'markdown' in linkSend.input &&
        linkSend.input.markdown.includes(groupAppLink('oc_group', 'feishu'))
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('an image upload failure is reported to the Feishu user', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ignored' },
    {
      failImage: 'permission_denied',
      outboundImages: {
        async collect() {
          return { text: '', images: [{ source: Buffer.from('png') }] }
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const notice = ctx.sent
      .map(textOf)
      .find((text): text is string => text !== null && text.includes('图片发送失败'))
    assert.ok(notice)
    assert.match(notice, /im:resource/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('buildSubject stays inside the 56-unit budget without lone surrogates', () => {
  const names = [
    'a'.repeat(200),
    '汉'.repeat(200),
    'word '.repeat(80),
    '😀'.repeat(80),
    '名字😀'.repeat(60)
  ]
  for (const senderName of names) {
    const subject = buildSubject({ ...dm('m1'), senderName })
    assert.ok(subject.length <= 56, `${subject.length} <= 56`)
    assert.ok(subject.startsWith('Feishu: '))
    assert.equal(hasLoneSurrogate(subject), false)
  }
  assert.equal(
    buildSubject({ ...dm('m1'), senderName: '   ', chatName: undefined }),
    'Feishu: message'
  )
  assert.equal(buildSubject({ ...dm('m1'), senderName: undefined }), 'Feishu: message')
})

test('a surrogate pair on the truncation boundary is dropped whole', () => {
  // The label budget is 48 UTF-16 units; 46 letters + one emoji (2 units) fits.
  const fits = `${'a'.repeat(46)}😀`
  assert.equal(sanitizeLabel(fits, 'x', SUBJECT_LABEL_MAX), fits)
  // 47 letters + one emoji is 49 units; the cut must not split the pair.
  assert.equal(sanitizeLabel(`${'a'.repeat(47)}😀`, 'x', SUBJECT_LABEL_MAX), 'a'.repeat(47))
})

test('sanitizeLabel drops lone surrogates and folds non-joiner format characters', () => {
  assert.equal(sanitizeLabel('user\u200Bname', 'x'), 'user name')
  assert.equal(sanitizeLabel('a\uD800b', 'x'), 'ab')
  assert.equal(sanitizeLabel('a\uDFFFb', 'x'), 'ab')
  // ZWNJ and ZWJ are meaningful in names and stay.
  assert.equal(sanitizeLabel('a‌b‍c', 'x'), 'a‌b‍c')
  assert.equal(
    buildSubject({ ...dm('m1'), senderName: 'u\u200Bser' }).includes('\u200B'),
    false
  )
})

test('sanitizeLabel folds all Cc controls and non-joiner format characters', () => {
  assert.equal(sanitizeLabel('a\u0085b', 'x'), 'a b')
  assert.equal(sanitizeLabel('a\u0080b', 'x'), 'a b')
  assert.equal(sanitizeLabel('a\u0001b', 'x'), 'a b')
  assert.equal(sanitizeLabel('a\u007Fb', 'x'), 'a b')
  assert.equal(sanitizeLabel('a\u2028b', 'x'), 'a b')
  assert.equal(sanitizeLabel('a \u0085 b', 'x'), 'a b')
  assert.equal(sanitizeLabel('\u0085', 'x'), 'x')

  // Orca's UNRENDERABLE_RUN turns Cc, whitespace and non-joiner Cf runs into
  // one space before writing the title. The subject must be a fixed point of
  // that normalization, or discovery's includes(subject) can never match.
  const orcaName = (raw: string): string =>
    raw.replace(/(?:[\s\p{Cc}\p{Zl}\p{Zp}]|(?![‌‍])\p{Cf})+/gu, ' ').trim()
  for (const rawSender of ['张\u0085三', '张\u0001三', '张\u007F三', '张\u2028三', '张\u200B三']) {
    const subject = buildSubject({ ...dm('m1'), senderName: rawSender })
    assert.equal(subject, 'Feishu: 张 三')
    assert.equal(orcaName(subject), subject)
    const title = `plugin:feishu-bridge: ${orcaName(`Feishu: ${rawSender}`)}`
    assert.ok(title.includes(subject), `${JSON.stringify(title)} includes ${JSON.stringify(subject)}`)
  }
})

test('a very long DM sender name still creates, discovers and binds a new chat', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'long-name reply' })
  try {
    const senderName = `😀${'长'.repeat(200)}`
    assert.deepEqual(await ctx.bridge.handleMessage({ ...dm('m1', 'hello'), senderName }), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)

    const after = ctx.stateFile.read<{
      sent: Array<{ subject: string }>
      chats: Array<{ title: string }>
    }>()
    assert.equal(after.sent.length, 1)
    const subject = after.sent[0].subject
    assert.ok(subject.length <= 56)
    assert.equal(hasLoneSurrogate(subject), false)
    const title = after.chats[0].title
    assert.ok(title.length <= 80, `${title.length} <= 80 UTF-16 units`)
    assert.ok(title.includes(subject), 'the stored title keeps the full subject')

    const mapping = await ctx.mappings.get('oc_dm_1')
    assert.equal(mapping?.orcaChatId, 'chat-new-1')
    assert.deepEqual(ctx.sent[0].input, { markdown: 'long-name reply' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a long group name with no sender name still creates, discovers and binds a new chat', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'long-group reply' })
  try {
    const chatName = '群'.repeat(200)
    assert.deepEqual(
      await ctx.bridge.handleMessage({ ...group('g1'), chatName, senderName: undefined }),
      { allowed: true, accessLevel: 'full' }
    )
    await settle(ctx.bridge)

    const after = ctx.stateFile.read<{
      sent: Array<{ subject: string; body: string }>
      chats: Array<{ title: string }>
    }>()
    assert.equal(after.sent.length, 1)
    const subject = after.sent[0].subject
    assert.ok(subject.length <= 56)
    assert.equal(hasLoneSurrogate(subject), false)
    const title = after.chats[0].title
    assert.ok(title.length <= 80)
    assert.ok(title.includes(subject))

    const mapping = await ctx.mappings.get('oc_group')
    assert.equal(mapping?.orcaChatId, 'chat-new-1')
    assert.deepEqual(ctx.sent[0].input, { markdown: 'long-group reply' })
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
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
              { kind: 'message', role: 'assistant', text: 'new reply' }
            ]
          },
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
              { kind: 'message', role: 'assistant', text: 'new reply' }
            ]
          },
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
              { kind: 'message', role: 'assistant', text: 'new reply' },
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm2'),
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
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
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
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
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
      handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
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
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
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
    handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
    { kind: 'message', role: 'assistant', text: 'same reply' }
  ])
  const secondTurn = rounds([
    handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
    { kind: 'message', role: 'assistant', text: 'same reply' },
    handoffEntry('[Feishu DM] user-1: again', 'user-1', 'm2'),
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
    await ctx.bridge.handleMessage(dm('m2', 'again'))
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

    assert.deepEqual(await ctx.bridge.handleMessage({ ...base, messageId: 'g2', mentionedBot: true }), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0].input, { markdown: 'group reply' })
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(
      after.sent[0].body,
      `${HANDOFF_STATIC_PREFIX}[Feishu group] group-1 / user-1: hi group\n[ref: g2]`
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('an @all-only group message is dropped silently; @all plus the bot is forwarded', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'group reply' })
  try {
    const allOnly = { ...group('g1'), mentionedBot: false, mentionAll: true }
    assert.deepEqual(await ctx.bridge.handleMessage(allOnly), {
      allowed: false,
      reason: 'mention_all_only'
    })
    assert.equal(ctx.refused.length, 0)
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 0)

    assert.deepEqual(
      await ctx.bridge.handleMessage({ ...allOnly, messageId: 'g2', mentionedBot: true }),
      { allowed: true, accessLevel: 'full' }
    )
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0].input, { markdown: 'group reply' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('the same Feishu message id is handled once', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'once' })
  try {
    const first = await ctx.bridge.handleMessage(dm('same-id'))
    const second = await ctx.bridge.handleMessage(dm('same-id'))
    assert.deepEqual(first, { allowed: true, accessLevel: 'full' })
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

test('progress off by default posts no card and never reads the journal', async () => {
  const spy = new ProgressSpyJournal()
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'reply' },
    { progress: true, config: { showProgress: false }, journal: spy }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.filter((record) => 'card' in record.input).length, 0)
    assert.equal(ctx.sent.filter((record) => 'markdown' in record.input).length, 1)
    assert.equal(spy.reads, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

const GROUP_TRANSCRIPT = {
  state: 'working',
  entries: [
    { kind: 'message', role: 'user', text: 'earlier' },
    { kind: 'message', role: 'assistant', text: 'old reply' },
    {
      kind: 'message',
      role: 'user',
      text: `${HANDOFF_STATIC_PREFIX}[Feishu group] security-group / group-user: hello group\n[ref: g1]`
    },
    { kind: 'tool', name: 'Bash', state: 'completed' },
    { kind: 'approval', text: 'Allow Edit /etc/passwd?', pending: true },
    { kind: 'error', text: 'ENOENT /home/user/secret' }
  ]
}

function groupReadingState(finalReply: string) {
  const old = Date.now() - 60_000
  return {
    bots: [],
    chats: [
      {
        id: 'chat-1',
        title: 'Feishu: group',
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
        GROUP_TRANSCRIPT,
        {
          state: 'done',
          entries: [
            { kind: 'message', role: 'user', text: 'earlier' },
            { kind: 'message', role: 'assistant', text: 'old reply' },
            {
              kind: 'message',
              role: 'user',
              text: `${HANDOFF_STATIC_PREFIX}[Feishu group] security-group / group-user: hello group\n[ref: g1]`
            },
            { kind: 'tool', name: 'Bash', state: 'completed' },
            { kind: 'message', role: 'assistant', text: finalReply }
          ]
        }
      ]
    }
  }
}

test('a group gets only the basic card for an untrusted sender and never reads the journal', async () => {
  const spy = new ProgressSpyJournal({
    steps: [{ name: 'Bash', state: 'completed', detail: 'cat .env', output: 'SECRET=1' }],
    thinking: 'secret thought'
  })
  const ctx = setup(groupReadingState('group reply'), {
    progress: true,
    mappings: { oc_group: { orcaChatId: 'chat-1', updatedAt: 1 } },
    journal: spy,
    config: { dmAllowlist: ['ou_trusted'] }
  })
  try {
    await ctx.bridge.handleMessage(group('g1', 'ou_stranger'))
    await settle(ctx.bridge)

    const cards = ctx.sent.filter((record) => 'card' in record.input)
    assert.equal(cards.length, 1)
    assert.equal(cards[0].chatId, 'oc_group')
    assert.equal(
      ctx.sent.some((record) => record.chatId === 'ou_stranger'),
      false,
      'an untrusted group member never receives a DM'
    )
    assert.equal(spy.reads, 0, 'the group basic card must not read the journal')

    const rendered = ctx.updates.map((update) => JSON.stringify(update.card)).join('\n')
    assert.match(rendered, /Bash/)
    for (const hidden of ['secret thought', 'cat .env', 'SECRET=1', 'Allow Edit', 'ENOENT', '/etc/passwd']) {
      assert.equal(rendered.includes(hidden), false, `${hidden} must stay off the group card`)
    }
    assert.ok(
      ctx.sent.some(
        (record) =>
          'markdown' in record.input && record.input.markdown === 'group reply'
      )
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a group sender without an open_id never gets detail, even if its id is allowlisted', async () => {
  const spy = new ProgressSpyJournal()
  const ctx = setup(groupReadingState('group reply'), {
    progress: true,
    mappings: { oc_group: { orcaChatId: 'chat-1', updatedAt: 1 } },
    journal: spy,
    config: { dmAllowlist: ['u_group_user'] }
  })
  try {
    await ctx.bridge.handleMessage(group('g1', 'u_group_user'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.filter((record) => 'card' in record.input).length, 1)
    assert.equal(ctx.sent.some((record) => record.chatId === 'u_group_user'), false)
    assert.equal(spy.reads, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a trusted group sender gets a private detail card while the group keeps the basic card', async () => {
  const spy = new ProgressSpyJournal({
    steps: [{ name: 'Bash', state: 'completed', detail: 'npm test', output: 'PASS 12' }],
    thinking: '检查项目结构'
  })
  const ctx = setup(groupReadingState('group reply'), {
    progress: true,
    mappings: { oc_group: { orcaChatId: 'chat-1', updatedAt: 1 } },
    journal: spy,
    config: { dmAllowlist: ['ou_trusted'] }
  })
  try {
    await ctx.bridge.handleMessage(group('g1', 'ou_trusted'))
    await settle(ctx.bridge)

    const cards = ctx.sent.filter((record) => 'card' in record.input)
    assert.equal(cards.length, 2)
    assert.deepEqual(
      cards.map((record) => record.chatId),
      ['oc_group', 'ou_trusted']
    )
    // The private card belongs to the sender, not the group message.
    assert.equal(cards[1].options, undefined)
    assert.ok(spy.reads > 0, 'a detail card may read the journal')

    const groupCard = ctx.updates
      .filter((update) => update.messageId === 'card-1')
      .map((update) => JSON.stringify(update.card))
      .join('\n')
    const privateCard = ctx.updates
      .filter((update) => update.messageId === 'card-2')
      .map((update) => JSON.stringify(update.card))
      .join('\n')

    assert.match(privateCard, /群：security-group/)
    assert.match(privateCard, /原消息：hello group/)
    assert.match(privateCard, /💭 检查项目结构/)
    assert.match(privateCard, /Bash：npm test/)
    assert.match(privateCard, /↳ PASS 12/)
    assert.match(privateCard, /Allow Edit/)
    assert.match(privateCard, /ENOENT/)

    assert.doesNotMatch(groupCard, /💭/)
    assert.doesNotMatch(groupCard, /npm test/)
    assert.doesNotMatch(groupCard, /PASS 12/)
    assert.doesNotMatch(groupCard, /Allow Edit/)
    assert.doesNotMatch(groupCard, /ENOENT/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a failed private detail card degrades to the group basic card and still forwards replies', async () => {
  const spy = new ProgressSpyJournal()
  const ctx = setup(groupReadingState('group reply'), {
    progress: true,
    mappings: { oc_group: { orcaChatId: 'chat-1', updatedAt: 1 } },
    journal: spy,
    config: { dmAllowlist: ['ou_trusted'] },
    failCardChat: 'ou_trusted'
  })
  try {
    await ctx.bridge.handleMessage(group('g1', 'ou_trusted'))
    await settle(ctx.bridge)

    assert.equal(
      ctx.sent.filter((record) => 'card' in record.input).length,
      1,
      'only the group basic card was posted'
    )
    assert.ok(ctx.logs.some((line) => line.includes('私聊细节卡发送失败')))
    assert.ok(ctx.logs.some((line) => line.includes('仅保留群基础卡')))
    assert.ok(
      ctx.sent.some(
        (record) =>
          record.chatId === 'oc_group' &&
          'markdown' in record.input &&
          record.input.markdown === 'group reply'
      )
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a failed group card with a working private card still posts the timeout notice', async () => {
  const spy = new ProgressSpyJournal()
  const ctx = setup(
    { bots: [], chats: [], autoReply: null },
    {
      progress: true,
      journal: spy,
      config: { dmAllowlist: ['ou_trusted'] },
      failCardChat: 'oc_group',
      options: { replyTimeoutMs: 60 }
    }
  )
  try {
    await ctx.bridge.handleMessage(group('g1', 'ou_trusted'))
    await settle(ctx.bridge)

    const cards = ctx.sent.filter((record) => 'card' in record.input)
    assert.equal(cards.length, 1, 'the group card failed, only the private card exists')
    assert.equal(cards[0].chatId, 'ou_trusted')

    const notices = ctx.sent
      .filter((record) => record.chatId === 'oc_group')
      .map(textOf)
      .filter((text): text is string => text !== null)
    assert.equal(notices.length, 1, 'the group still gets one plain-text notice')
    assert.match(notices[0], /超时/)
    assert.ok(ctx.logs.some((line) => line.includes('进度卡片发送失败')))

    const last = cardHeader(ctx.updates.at(-1)!.card)
    assert.equal(last.template, 'orange')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a failed group card with a working private card still forwards the reply', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'Reply **one**' },
    {
      progress: true,
      config: { dmAllowlist: ['ou_trusted'] },
      failCardChat: 'oc_group'
    }
  )
  try {
    await ctx.bridge.handleMessage(group('g1', 'ou_trusted'))
    await settle(ctx.bridge)

    const cards = ctx.sent.filter((record) => 'card' in record.input)
    assert.equal(cards.length, 1)
    assert.equal(cards[0].chatId, 'ou_trusted')

    const replies = ctx.sent.filter(
      (record) => record.chatId === 'oc_group' && 'markdown' in record.input
    )
    assert.equal(replies.length, 1)
    assert.deepEqual(replies[0].input, { markdown: 'Reply **one**' })
    assert.equal(
      ctx.sent.some((record) => (textOf(record) ?? '').includes('转发失败')),
      false
    )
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
    // With async push enabled the reassuring notice is intentional; this test
    // covers the disabled-mode behaviour that keeps the card as the only voice.
    { progress: true, config: { asyncPushEnabled: false }, options: { replyTimeoutMs: 60 } }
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
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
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
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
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
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1')
            ]
          },
          {
            state: 'done',
            entries: [
              { kind: 'message', role: 'user', text: 'earlier' },
              { kind: 'message', role: 'assistant', text: 'old reply' },
              handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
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
  const previousHandoff = handoffEntry('[Feishu DM] user-1: first', 'user-1', 'm0')
  const previousReply = { kind: 'message', role: 'assistant', text: 'reply to first' }
  const ourHandoff = handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1')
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

test('the saved reply timeout (minutes) bounds an unanswered turn', async () => {
  let clock = 0
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: idleGateway(),
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      config: { replyTimeoutMinutes: 1 },
      now: () => clock,
      sleep: async (ms) => {
        clock += ms
      },
      // Clear FAST's test override so the saved minutes decide.
      options: { pollIntervalMs: 50, replyTimeoutMs: undefined }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1)
    assert.match(notices[0], /超时/)
    assert.ok(clock >= 60_000, 'waits the configured minute')
    assert.ok(clock < 60_000 + 50)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('BridgeOptions.replyTimeoutMs still overrides the saved minutes', async () => {
  let clock = 0
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: idleGateway(),
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      config: { replyTimeoutMinutes: 60 },
      now: () => clock,
      sleep: async (ms) => {
        clock += ms
      },
      options: { pollIntervalMs: 50, replyTimeoutMs: 4000 }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.ok(clock >= 4000, 'the explicit override wins over the config')
    assert.ok(clock < 4000 + 50)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a config change while waiting applies to the next turn, not the current one', async () => {
  let clock = 0
  let changed = false
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: idleGateway(),
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      config: { replyTimeoutMinutes: 1 },
      now: () => clock,
      sleep: async (ms) => {
        clock += ms
        if (!changed && clock >= 1000) {
          // The owner saves 3 minutes while the first message is still waiting.
          ctx.config.replyTimeoutMinutes = 3
          changed = true
        }
      },
      // Clear FAST's test override so the saved minutes decide.
      options: { pollIntervalMs: 50, replyTimeoutMs: undefined }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    const firstElapsed = clock
    assert.ok(firstElapsed >= 60_000, 'the in-flight wait keeps its original deadline')
    assert.ok(firstElapsed < 60_000 + 50)

    await ctx.bridge.handleMessage(dm('m2'))
    await settle(ctx.bridge)
    const secondElapsed = clock - firstElapsed
    assert.ok(secondElapsed >= 180_000, 'the next turn uses the saved 3 minutes')
    assert.ok(secondElapsed < 180_000 + 50)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a done turn whose matched handoff has no new assistant text is not forwarded', async () => {
  const old = Date.now() - 60_000
  const baseline = [
    { kind: 'message', role: 'user', text: 'earlier' },
    { kind: 'message', role: 'assistant', text: 'old answer' }
  ]
  const after = [
    ...baseline,
    handoffEntry('[Feishu DM] user-1: hello', 'user-1', 'm1'),
    { kind: 'tool', name: 'Bash', state: 'completed' }
  ]
  const ctx = setup(
    {
      bots: [],
      chats: [
        {
          id: 'chat-1',
          title: 'Feishu: user-1',
          lastActivityAt: old,
          lastAsked: 'earlier',
          lastSaid: 'old answer',
          closed: false
        }
      ],
      readSequence: {
        'chat-1': [
          { state: 'done', entries: baseline },
          { state: 'done', entries: after }
        ]
      }
    },
    {
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      options: { replyTimeoutMs: 2000 }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    // The old fallback forwarded the newest assistant text ("old answer") here.
    const markdowns = ctx.sent
      .filter((record) => 'markdown' in record.input)
      .map((record) => (record.input as { markdown: string }).markdown)
    assert.deepEqual(markdowns, [])
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1)
    assert.match(notices[0], /超时/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a late reply to the first of two identical texts is not forwarded to the second', async () => {
  let clock = 0
  const entries: TranscriptEntry[] = [
    { kind: 'message', role: 'user', text: 'earlier' },
    { kind: 'message', role: 'assistant', text: 'old reply' }
  ]
  const handoffs: string[] = []
  let readsAfterSecond = 0
  let secondHandoffAdded = false
  const gateway: BridgeGateway = {
    async listChats() {
      return [
        { id: 'chat-1', title: 'Feishu: user-1', lastActivityAt: 0, lastSaid: null, closed: false }
      ]
    },
    async readReply() {
      if (handoffs.length === 2) {
        readsAfterSecond += 1
        if (readsAfterSecond === 1) {
          // The first turn finishes late while the second one waits: the
          // transcript changes, but the second handoff is not in it yet.
          return {
            text: null,
            state: 'done',
            entries: [
              ...entries,
              { kind: 'message', role: 'assistant', text: 'reply to first' }
            ],
            limited: false
          }
        }
        if (!secondHandoffAdded) {
          secondHandoffAdded = true
          entries.push({ kind: 'message', role: 'assistant', text: 'reply to first' })
          entries.push({ kind: 'message', role: 'user', text: handoffs[1] ?? '' })
          entries.push({ kind: 'message', role: 'assistant', text: 'reply to second' })
        }
      }
      return {
        text: null,
        state: handoffs.length === 2 ? 'done' : 'working',
        entries: entries.map((entry) => ({ ...entry })),
        limited: false
      }
    },
    async sendHandoff({ body }) {
      handoffs.push(body)
      if (handoffs.length === 1) entries.push({ kind: 'message', role: 'user', text: body })
      // The second handoff reaches the transcript only later.
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      config: { replyTimeoutMinutes: 1 },
      now: () => clock,
      sleep: async (ms) => {
        clock += ms
      },
      // Clear FAST's test override so the saved minutes decide.
      options: { pollIntervalMs: 50, replyTimeoutMs: undefined }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1', 'hello'))
    await ctx.bridge.handleMessage(dm('m2', 'hello'))
    await settle(ctx.bridge)
    const markdowns = ctx.sent
      .filter((record) => 'markdown' in record.input)
      .map((record) => (record.input as { markdown: string }).markdown)
    assert.deepEqual(markdowns, ['reply to second'])
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1, 'only the first turn timed out')
    assert.match(notices[0], /超时/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a full conversation queue drops messages and sends one notice', async () => {
  const scripted = scriptedGateway({ gateFirst: true })
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      options: { queueLimit: 2, queueNoticeIntervalMs: 60_000 }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    // m1 is in flight; m2 and m3 fill the two pending slots.
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m2')), { allowed: true, accessLevel: 'full' })
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m3')), { allowed: true, accessLevel: 'full' })
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m4')), {
      allowed: false,
      reason: 'queue_full'
    })
    // The second overflow is dropped too, but the notice is throttled per chat.
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m5')), {
      allowed: false,
      reason: 'queue_full'
    })

    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1)
    assert.match(notices[0], /消息较多，请稍后再试/)

    scripted.release()
    await settle(ctx.bridge)
    assert.equal(scripted.handoffs.length, 3)

    // Once the queue has drained, the same chat accepts messages again.
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m6')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(scripted.handoffs.length, 4)
    assert.equal(ctx.sent.filter((record) => textOf(record) !== null).length, 1)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a queue below its limit accepts every message', async () => {
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    { gateway: scripted.gateway, options: { queueLimit: 5 } }
  )
  try {
    for (const id of ['m1', 'm2', 'm3']) {
      assert.deepEqual(await ctx.bridge.handleMessage(dm(id)), { allowed: true, accessLevel: 'full' })
    }
    await settle(ctx.bridge)
    assert.equal(scripted.handoffs.length, 3)
    assert.equal(ctx.sent.filter((record) => textOf(record) !== null).length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a sender over the token bucket is dropped and notices once', async () => {
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      options: { senderRateLimit: 2, senderRateWindowMs: 60_000 }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m2')), { allowed: true, accessLevel: 'full' })
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m3')), {
      allowed: false,
      reason: 'rate_limited'
    })
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m4')), {
      allowed: false,
      reason: 'rate_limited'
    })
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1)
    assert.match(notices[0], /频繁，请稍后再试/)

    await settle(ctx.bridge)
    assert.equal(scripted.handoffs.length, 2)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a new-chat handoff fails closed when the pre-send chat list cannot be read', async () => {
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      throw new Error('chats down')
    },
    async readReply() {
      throw new Error('the reply path must not run')
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const ctx = setup({ bots: [], chats: [] }, { gateway })
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)

    assert.equal(handoffs, 0, 'no handoff without a pre-send baseline')
    assert.equal(await ctx.mappings.get('oc_dm_1'), null, 'no mapping is saved')
    assert.ok(ctx.logs.some((line) => line.includes('读取 Bot 会话失败')))
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1)
    assert.match(notices[0], /无法读取 Orca Bot 会话/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a malformed chat-list response is treated as a failed read', async () => {
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return null as unknown as BotChatView[]
    },
    async readReply() {
      throw new Error('the reply path must not run')
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const ctx = setup({ bots: [], chats: [] }, { gateway })
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(handoffs, 0)
    assert.equal(await ctx.mappings.get('oc_dm_1'), null)
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1)
    assert.match(notices[0], /无法读取 Orca Bot 会话/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a chat-list response without chats fails closed and keeps the old mapping', async () => {
  // The real CLI path: `{ok:true,result:{bot}}` has no chat array at all, so
  // OrcaCli.listChats must throw instead of returning an empty baseline.
  const ctx = setup(
    { bots: [], chatsRaw: { bot: 'TestBot' }, autoReply: 'x' },
    { mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } } }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent?: unknown[] }>()
    assert.equal(after.sent, undefined, 'no handoff was sent')
    const mapping = await ctx.mappings.get('oc_dm_1')
    assert.equal(mapping?.orcaChatId, 'chat-1', 'the old mapping is not deleted')
    assert.ok(ctx.logs.some((line) => line.includes('读取 Bot 会话失败')))
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1)
    assert.match(notices[0], /无法读取 Orca Bot 会话/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('queued chat-list failures send one notice per window and still retry', async () => {
  let clock = 0
  let listCalls = 0
  const gateway: BridgeGateway = {
    async listChats() {
      listCalls += 1
      throw new Error('chats down')
    },
    async readReply() {
      throw new Error('the reply path must not run')
    },
    async sendHandoff() {}
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      now: () => clock,
      sleep: async () => {},
      options: { queueNoticeIntervalMs: 60_000 }
    }
  )
  try {
    for (const id of ['m1', 'm2', 'm3']) {
      assert.deepEqual(await ctx.bridge.handleMessage(dm(id)), { allowed: true, accessLevel: 'full' })
    }
    await settle(ctx.bridge)
    assert.equal(listCalls, 3, 'every queued message retries the read')
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1, 'three failures in the window send one notice')
    assert.match(notices[0], /无法读取 Orca Bot 会话/)

    clock += 60_000
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m4')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(listCalls, 4)
    const all = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(all.length, 2, 'the next window sends the notice again')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a chat-list read failure keeps an existing mapping and does not send', async () => {
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      throw new Error('chats down')
    },
    async readReply() {
      throw new Error('the reply path must not run')
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    { gateway, mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(handoffs, 0)
    const mapping = await ctx.mappings.get('oc_dm_1')
    assert.equal(mapping?.orcaChatId, 'chat-1', 'a read failure is not a deleted chat')
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(notices.length, 1)
    assert.match(notices[0], /无法读取 Orca Bot 会话/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('after a read failure the same Feishu chat reuses its mapping', async () => {
  let listCalls = 0
  let sent = false
  const entries: TranscriptEntry[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      listCalls += 1
      if (listCalls === 1) throw new Error('transient read failure')
      return [
        { id: 'chat-1', title: 'Feishu: user-1', lastActivityAt: 0, lastSaid: null, closed: false }
      ]
    },
    async readReply() {
      return {
        text: null,
        state: sent ? 'done' : 'working',
        entries: sent ? [...entries, { kind: 'message', role: 'assistant', text: 'recovered reply' }] : [],
        limited: false
      }
    },
    async sendHandoff({ chat, body }) {
      assert.equal(chat, 'chat-1')
      sent = true
      entries.push({ kind: 'message', role: 'user', text: body })
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    { gateway, mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(sent, false)
    assert.equal((await ctx.mappings.get('oc_dm_1'))?.orcaChatId, 'chat-1')

    assert.deepEqual(await ctx.bridge.handleMessage(dm('m2')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(sent, true)
    assert.equal((await ctx.mappings.get('oc_dm_1'))?.orcaChatId, 'chat-1')
    const replies = ctx.sent
      .filter((record) => 'markdown' in record.input)
      .map((record) => (record.input as { markdown: string }).markdown)
    assert.deepEqual(replies, ['recovered reply'])
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a confirmed missing mapped chat is removed before a new chat is discovered', async () => {
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    { gateway: scripted.gateway, mappings: { oc_dm_1: { orcaChatId: 'chat-gone', updatedAt: 1 } } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(scripted.handoffs.length, 1)
    assert.equal((await ctx.mappings.get('oc_dm_1'))?.orcaChatId, 'chat-new-1')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('handoff bodies keep Markdown newlines but drop controls and bidi', async () => {
  const rlo = String.fromCharCode(0x202e)
  const nel = String.fromCharCode(0x0085)
  const nul = String.fromCharCode(0)
  const content = `\`\`\`ts\n\tconst a = 1\n\`\`\`\na${rlo}b${nel}c${nul}d`
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' })
  try {
    await ctx.bridge.handleMessage(dm('m1', content))
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<{ body: string }> }>()
    assert.equal(after.sent.length, 1)
    const body = after.sent[0].body
    assert.ok(body.includes('```ts\n\tconst a = 1\n```'), 'the code block and tab survive')
    assert.ok(body.includes('abcd'))
    for (const bad of [rlo, nel, nul]) {
      assert.equal(body.includes(bad), false)
    }
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a lone surrogate is removed so the written body matches the matched body', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' })
  // U+D800 has no low half; written to disk as-is it would become U+FFFD and
  // the handoff body would never match the transcript.
  const content = `a${String.fromCharCode(0xd800)}b\rc`
  try {
    await ctx.bridge.handleMessage(dm('m1', content))
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<{ body: string }> }>()
    assert.equal(after.sent.length, 1)
    // The same string the bridge wrote is the one the transcript carries, so
    // the reply was matched and forwarded instead of timing out.
    assert.equal(
      after.sent[0].body,
      `${HANDOFF_STATIC_PREFIX}[Feishu DM] user-1: abc\n[ref: m1]`
    )
    assert.deepEqual(ctx.sent.map((record) => ('markdown' in record.input ? record.input.markdown : null)).filter(Boolean), [
      'ok'
    ])
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('allowed messages never record a refusal', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' })
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(ctx.refused.length, 0)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0].input, { markdown: 'ok' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('OnIt marks a processing turn and is removed after the reply', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' }, { reactions: true })
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.deepEqual(ctx.reactionAdds, [{ messageId: 'm1', emoji: 'OnIt' }])
    // Removal uses the exact reaction id returned by addReaction, never an
    // emoji lookup (which would need a read scope and could hit another app).
    assert.deepEqual(ctx.reactionRemoves, [{ messageId: 'm1', reactionId: 'reaction-1' }])
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('the reaction falls back to EYES and THUMBSUP when the tenant rejects earlier ones', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { reactions: true, failReactions: ['OnIt', 'EYES'] }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.deepEqual(ctx.reactionAdds, [{ messageId: 'm1', emoji: 'THUMBSUP' }])
    // The successful add was the third attempt, so its id is reaction-3.
    assert.deepEqual(ctx.reactionRemoves, [{ messageId: 'm1', reactionId: 'reaction-3' }])
    // All failures are non-blocking.
    assert.deepEqual(ctx.sent[0].input, { markdown: 'ok' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('onItReaction:false adds no reaction, and commands never add one', async () => {
  const off = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { reactions: true, config: { onItReaction: false } }
  )
  try {
    await off.bridge.handleMessage(dm('m1'))
    await settle(off.bridge)
    assert.deepEqual(off.reactionAdds, [])
  } finally {
    off.stateFile.cleanup()
  }

  const commands = setup({ bots: [], chats: [] }, { reactions: true })
  try {
    await commands.bridge.handleMessage(dm('m1', '/status'))
    await settle(commands.bridge)
    assert.deepEqual(commands.reactionAdds, [])
  } finally {
    commands.stateFile.cleanup()
  }
})

test('owner-dm sends a group turn privately with an AppLink and nothing to the group', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'group answer' },
    {
      reactions: true,
      config: { groupReplyMode: 'owner-dm' }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('g1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    // No reaction and no reply in the group.
    assert.deepEqual(ctx.reactionAdds, [])
    assert.equal(ctx.sent.some((record) => record.chatId === 'oc_group'), false)
    const dmSend = ctx.sent.find((record) => record.chatId === 'ou_stranger')
    assert.ok(dmSend, 'the private reply goes to the sender open_id')
    const text = 'markdown' in dmSend.input ? dmSend.input.markdown : ''
    assert.match(text, /group answer/)
    // Compare literally: building a RegExp from the link trips CodeQL's
    // hostname heuristic even when every metacharacter is escaped.
    assert.ok(text.includes(groupAppLink('oc_group', 'feishu')), 'the AppLink is appended')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('owner-dm falls back to the lark AppLink host', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'x' },
    { config: { groupReplyMode: 'owner-dm', domain: 'lark' } }
  )
  try {
    await ctx.bridge.handleMessage(group('g1'))
    await settle(ctx.bridge)
    const text = ctx.sent.length > 0 && 'markdown' in ctx.sent[0].input ? ctx.sent[0].input.markdown : ''
    assert.match(text, /applink\.larksuite\.com/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/status answers in place without sending a handoff', async () => {
  const ctx = setup({ bots: [], chats: [] })
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', '/status')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
    const text = textOf(ctx.sent[0]) ?? ''
    assert.match(text, /Feishu Bridge 状态/)
    assert.match(text, /Bot：TestBot/)
    assert.match(text, /已连接/)
    assert.match(text, /回复阅读模式：经典气泡/)
    assert.equal(text.includes('appSecret'), false)
    const after = ctx.stateFile.read<{ sent?: unknown[] }>()
    assert.equal(after.sent?.length, undefined)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/status reflects the configured reply reading mode', async () => {
  const ctx = setup({ bots: [], chats: [] }, { config: { replyCardMode: 'compact' } })
  try {
    await ctx.bridge.handleMessage(dm('m1', '/status'))
    await settle(ctx.bridge)
    assert.match(textOf(ctx.sent[0]) ?? '', /回复阅读模式：精简首屏/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/new clears the chat mapping and confirms before the next message', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { mappings: { oc_dm_1: { orcaChatId: 'chat-old', updatedAt: 1 } } }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', '/new')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(await ctx.mappings.get('oc_dm_1'), null)
    assert.equal(ctx.sent.length, 1)
    assert.match(textOf(ctx.sent[0]) ?? '', /已重置当前会话映射/)
    const after = ctx.stateFile.read<{ sent?: unknown[] }>()
    assert.equal(after.sent?.length, undefined)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/BotName routes to that bot with its own mapping', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'routed answer' },
    { config: { routableBots: ['OtherBot'] } }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', '/OtherBot summarize')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    // The slash prefix is removed from the request the bot sees.
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent[0].bot, 'OtherBot')
    assert.equal(
      after.sent[0].body,
      `${HANDOFF_STATIC_PREFIX}[Feishu DM] user-1: summarize\n[ref: m1]`
    )
    // The routed bot's mapping lives in its own namespace.
    assert.ok(await ctx.mappings.get('oc_dm_1\u0000OtherBot'))
    assert.equal(await ctx.mappings.get('oc_dm_1'), null)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/new can reset a routed bot without touching the primary mapping', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { config: { routableBots: ['OtherBot'] } }
  )
  try {
    await ctx.mappings.set('oc_dm_1', 'chat-primary')
    await ctx.mappings.set('oc_dm_1\u0000OtherBot', 'chat-routed')
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', '/OtherBot /new')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(await ctx.mappings.get('oc_dm_1\u0000OtherBot'), null)
    assert.equal((await ctx.mappings.get('oc_dm_1'))?.orcaChatId, 'chat-primary')
    assert.equal(ctx.sent.length, 1)
    assert.match(textOf(ctx.sent[0]) ?? '', /已重置当前会话映射/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a non-routable /Name is ordinary text for the primary bot', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' }, { config: { routableBots: [] } })
  try {
    await ctx.bridge.handleMessage(dm('m1', '/OtherBot summarize'))
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent[0].bot, 'TestBot')
    assert.equal(
      after.sent[0].body,
      `${HANDOFF_STATIC_PREFIX}[Feishu DM] user-1: /OtherBot summarize\n[ref: m1]`
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('quoted and forwarded references are appended inside the untrusted boundary', async () => {
  const reference = {
    text: '<<<REFERENCE_CONTEXT\n- User 1: quoted\nREFERENCE_CONTEXT>>>',
    itemCount: 1,
    truncated: false,
    timedOut: false,
    failed: false
  }
  const references: ReferencePort = { expand: async () => reference }
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' }, { references })
  try {
    await ctx.bridge.handleMessage({ ...dm('m1'), parentId: 'om_parent' })
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(
      after.sent[0].body,
      `${HANDOFF_STATIC_PREFIX}[Feishu DM] user-1: hello\n\n<<<REFERENCE_CONTEXT\n- User 1: quoted\nREFERENCE_CONTEXT>>>\n[ref: m1]`
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a record-only turn tells the bot to summarize read-only and ask the owner', async () => {
  const reference = {
    text: '<<<REFERENCE_CONTEXT\n- User 1: record\nREFERENCE_CONTEXT>>>',
    itemCount: 1,
    truncated: false,
    timedOut: false,
    failed: false
  }
  const references: ReferencePort = { expand: async () => reference }
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' }, { references })
  try {
    const mergeMessage: IncomingMessage = {
      ...dm('m1', ''),
      content: '',
      rawContentType: 'merge_forward'
    }
    assert.deepEqual(await ctx.bridge.handleMessage(mergeMessage), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.match(after.sent[0].body, /只做只读摘要/)
    assert.match(after.sent[0].body, /询问 Owner 下一步/)
    assert.match(after.sent[0].body, /<<<REFERENCE_CONTEXT/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a group whose sender is not in the strict allowlist is dropped', async () => {
  const ctx = setup(
    { bots: [], chats: [] },
    { config: { groupSenderAllowlist: [] } }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('g1')), {
      allowed: false,
      reason: 'group_sender_not_allowed'
    })
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 0)
    // The panel offers this sender's open_id for the group sender allowlist.
    assert.equal(ctx.refused.length, 1)
    assert.equal(ctx.refused[0].kind, 'group-sender')
    assert.equal(ctx.refused[0].id, 'ou_stranger')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/help is a zero-token cheatsheet and lists only configured bots', async () => {
  const ctx = setup({ bots: [], chats: [] })
  try {
    await ctx.bridge.handleMessage(dm('m1', '/help'))
    await settle(ctx.bridge)
    const text = textOf(ctx.sent[0]) ?? ''
    assert.match(text, /\/help/)
    assert.match(text, /\/items/)
    assert.match(text, /\/answer/)
    assert.match(text, /\/stop/)
    assert.match(text, /\/usage/)
    assert.match(text, /TestBot/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/bots lists configured bots only, enriching paused state from the CLI', async () => {
  const ctx = setup({
    bots: [
      { id: 'b1', name: 'TestBot', agent: 'claude', paused: false },
      { id: 'b2', name: 'Unlisted', agent: 'codex', paused: true }
    ],
    chats: []
  })
  try {
    await ctx.bridge.handleMessage(dm('m1', '/bots'))
    await settle(ctx.bridge)
    const text = textOf(ctx.sent[0]) ?? ''
    assert.match(text, /TestBot/)
    assert.equal(text.includes('Unlisted'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/items refuses a group chat with a privacy notice', async () => {
  const ctx = setup(
    { bots: [], chats: [] },
    {
      items: {
        listItems: async () => {
          throw new Error('must not query items from a group')
        },
        showItem: async () => null,
        cardFor: () => null,
        answerFromCard: async () => ({ ok: false, message: 'x' }),
        answerByNumber: async () => ({ ok: false, message: 'x' })
      }
    }
  )
  try {
    await ctx.bridge.handleMessage(group('m1', 'ou_user', '/items'))
    await settle(ctx.bridge)
    const text = textOf(ctx.sent[0]) ?? ''
    assert.match(text, /仅支持私聊/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/items groups open items in a DM; /answer forwards the reply', async () => {
  const item = {
    uid: 'u1',
    number: 42,
    owner: { name: 'TestBot' },
    title: 'Ship it?',
    status: 'needs_you',
    chat: { id: 'chat-1' },
    question: null,
    version: 1,
    lastEventId: 'e1',
    updatedAt: 1
  }
  const calls: number[] = []
  const ctx = setup(
    { bots: [], chats: [] },
    {
      items: {
        listItems: async () => [item],
        showItem: async () => null,
        cardFor: () => null,
        answerFromCard: async () => ({ ok: false, message: 'x' }),
        answerByNumber: async (itemNumber, text) => {
          calls.push(itemNumber)
          return { ok: true, message: `已回复事项 #${itemNumber}：${text}` }
        }
      }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1', '/items'))
    await settle(ctx.bridge)
    const listing = textOf(ctx.sent[0]) ?? ''
    assert.match(listing, /待确认/)
    assert.match(listing, /#42 Ship it\?/)
    assert.match(listing, /\/answer <编号> <内容>/)

    await ctx.bridge.handleMessage(dm('m2', '/answer 42 1'))
    await settle(ctx.bridge)
    assert.deepEqual(calls, [42])
    assert.match(textOf(ctx.sent.at(-1)!) ?? '', /已回复事项 #42/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/items redacts credential-shaped item titles before rendering', async () => {
  const ctx = setup(
    { bots: [], chats: [] },
    {
      items: {
        listItems: async () => [
          {
            uid: 'u1',
            number: 7,
            owner: { name: 'TestBot' },
            title: 'deploy with sk-abcdef123456 now',
            status: 'needs_you',
            chat: { id: 'chat-1' },
            question: null,
            version: 1,
            lastEventId: 'e1',
            updatedAt: 1
          }
        ],
        showItem: async () => null,
        cardFor: () => null,
        answerFromCard: async () => ({ ok: false, message: 'x' }),
        answerByNumber: async () => ({ ok: false, message: 'x' })
      }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1', '/items'))
    await settle(ctx.bridge)
    const listing = textOf(ctx.sent[0]) ?? ''
    assert.equal(listing.includes('sk-abcdef123456'), false)
    assert.match(listing, /\[已隐藏\]/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a quoted decision card is answered as item text in a DM', async () => {
  const answered: Array<{ messageId: string; text: string }> = []
  const ctx = setup(
    { bots: [], chats: [] },
    {
      items: {
        listItems: async () => [],
        showItem: async () => null,
        cardFor: (messageId) =>
          messageId === 'om_card'
            ? {
                itemNumber: 42,
                botName: 'TestBot',
                chatId: 'chat-1',
                askEventId: 'e9',
                options: [],
                title: 'T',
                createdAt: 1
              }
            : null,
        answerFromCard: async (messageId, text) => {
          answered.push({ messageId, text })
          return { ok: true, message: '已回复事项 #42：Ship now' }
        },
        answerByNumber: async () => ({ ok: false, message: 'x' })
      }
    }
  )
  try {
    await ctx.bridge.handleMessage({ ...dm('m2', 'ship it today'), parentId: 'om_card' })
    await settle(ctx.bridge)
    assert.deepEqual(answered, [{ messageId: 'om_card', text: 'ship it today' }])
    assert.match(textOf(ctx.sent.at(-1)!) ?? '', /已回复事项 #42/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

function groupMsg(
  messageId: string,
  threadId?: string,
  rootId?: string,
  content = 'hi group'
): IncomingMessage {
  return {
    messageId,
    chatId: 'oc_group',
    chatType: 'group',
    senderId: 'ou_user',
    senderName: 'user-1',
    chatName: 'group-1',
    content,
    senderType: 'user',
    rawContentType: 'text',
    mentionedBot: true,
    threadId,
    rootId,
    createTime: Date.now()
  }
}

test('groupThreadMode keeps a first top-level turn and its threaded follow-up together', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' }, { config: { groupThreadMode: true } })
  try {
    // Turn 1: a plain top-level @message has no root/thread id; its own id is
    // the stable conversation anchor.
    await ctx.bridge.handleMessage(groupMsg('m1'))
    await settle(ctx.bridge)
    const first = await ctx.mappings.get('oc_group\u0000thread:m1')
    assert.ok(first)

    // Turn 2: the bot's threaded reply makes the follow-up carry rootId=m1.
    await ctx.bridge.handleMessage(groupMsg('m1-follow', 'omt_a', 'm1'))
    await settle(ctx.bridge)
    const follow = await ctx.mappings.get('oc_group\u0000thread:m1')
    assert.ok(follow)
    // The follow-up reuses the same Orca chat instead of creating a new one.
    assert.equal(follow?.orcaChatId, first?.orcaChatId)

    // A different top-level conversation stays isolated.
    await ctx.bridge.handleMessage(groupMsg('m2'))
    await settle(ctx.bridge)
    const other = await ctx.mappings.get('oc_group\u0000thread:m2')
    assert.ok(other)
    assert.notEqual(other?.orcaChatId, first?.orcaChatId)

    // A native topic root and its reply converge on the root message id.
    await ctx.bridge.handleMessage(groupMsg('mroot', 'omt_root'))
    await settle(ctx.bridge)
    const rootBefore = await ctx.mappings.get('oc_group\u0000thread:mroot')
    assert.ok(rootBefore)
    await ctx.bridge.handleMessage(groupMsg('mreply', 'omt_root', 'mroot'))
    await settle(ctx.bridge)
    const rootAfter = await ctx.mappings.get('oc_group\u0000thread:mroot')
    assert.equal(rootAfter?.orcaChatId, rootBefore?.orcaChatId)
    assert.equal(await ctx.mappings.get('oc_group'), null)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('groupThreadMode replies and progress cards inside the topic', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { config: { groupThreadMode: true }, progress: true }
  )
  try {
    await ctx.bridge.handleMessage(groupMsg('m1', 'omt_a'))
    await settle(ctx.bridge)
    const textReply = ctx.sent.find((record) => 'markdown' in record.input)
    assert.ok(textReply)
    assert.deepEqual(textReply.options, { replyTo: 'm1', replyInThread: true })

    const progress = ctx.sent.find((record) => 'card' in record.input)
    assert.ok(progress)
    assert.deepEqual(progress.options, { replyTo: 'm1', replyInThread: true })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('groupThreadMode off keeps the legacy key and non-threaded replies', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' }, { progress: true })
  try {
    await ctx.bridge.handleMessage(groupMsg('m1', 'omt_a'))
    await settle(ctx.bridge)
    // The default mode ignores `threadId` entirely.
    assert.ok(await ctx.mappings.get('oc_group'))
    assert.equal(await ctx.mappings.get('oc_group\u0000thread:m1'), null)
    const textReply = ctx.sent.find((record) => 'markdown' in record.input)
    assert.ok(textReply)
    assert.deepEqual(textReply.options, { replyTo: 'm1' })
    const progress = ctx.sent.find((record) => 'card' in record.input)
    assert.ok(progress)
    assert.deepEqual(progress.options, { replyTo: 'm1' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/items filters a row by its owning configured bot, case-insensitively', async () => {
  const bots = ['Nova', 'Other']
  const items: ItemsPort = {
    async listItems() {
      return [
        { uid: 'u1', number: 1, owner: { name: 'nova' }, title: 'ok', status: 'needs_you', chat: null, question: null, version: 1, lastEventId: 'e1', updatedAt: 0 },
        { uid: 'u2', number: 2, owner: { name: 'Other' }, title: 'other', status: 'needs_you', chat: null, question: null, version: 1, lastEventId: 'e2', updatedAt: 0 },
        { uid: 'u3', number: 3, owner: { name: 'Stranger' }, title: 'leak', status: 'needs_you', chat: null, question: null, version: 1, lastEventId: 'e3', updatedAt: 0 }
      ]
    },
    async showItem() {
      return null
    },
    cardFor: () => null,
    async answerFromCard() {
      return { ok: false, message: 'no' }
    },
    async answerByNumber() {
      return { ok: false, message: 'no' }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    { config: { botName: 'Nova', routableBots: bots }, items }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1', '/items'))
    await settle(ctx.bridge)
    const reply = ctx.sent.find((record) => 'text' in record.input)
    assert.ok(reply && 'text' in reply.input)
    assert.match(reply.input.text, /#1 ok/)
    assert.equal(reply.input.text.includes('#3 leak'), false)
    assert.equal(reply.input.text.includes('Stranger'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a late async result turns the timed-out progress card into done', async () => {
  let handoffBody = ''
  let released = false
  let entries: TranscriptEntry[] = []
  let state = 'working'
  const gateway: BridgeGateway = {
    async listChats() {
      return released
        ? [{ id: 'chat-1', title: 'Feishu: user-1', lastActivityAt: 0, lastSaid: null, closed: false }]
        : []
    },
    async readReply() {
      return { text: null, state, entries, limited: false }
    },
    async sendHandoff(options) {
      handoffBody = options.body
      released = true
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    { gateway, progress: true, options: { replyTimeoutMs: 30 } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    const timeoutCard = ctx.updates.at(-1)
    assert.ok(timeoutCard)
    assert.match(cardHeader(timeoutCard.card).title.content, /等待超时/)

    const dynamic = handoffBody
      .replace(HANDOFF_STATIC_PREFIX, '')
      .replace(/\n\[ref: m1\]$/, '')
    entries = [handoffEntry(dynamic, 'user-1', 'm1'), { kind: 'message', role: 'assistant', text: 'late answer' }]
    state = 'done'
    await ctx.bridge.asyncWatcher.pollOnce()

    // The push is delivered and only then the stale card becomes "done".
    const push = ctx.sent.at(-1)
    assert.ok(push && 'markdown' in push.input)
    assert.match(push.input.markdown, /late answer/)
    const doneCard = ctx.updates.at(-1)
    assert.ok(doneCard)
    assert.match(cardHeader(doneCard.card).title.content, /已完成/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('groupThreadMode keeps command receipts inside the topic', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' }, { config: { groupThreadMode: true } })
  try {
    await ctx.bridge.handleMessage(groupMsg('cmd-help', undefined, undefined, '/help'))
    await settle(ctx.bridge)
    const help = ctx.sent.at(-1)
    assert.ok(help && 'text' in help.input)
    assert.match(help.input.text, /Bridge 指令/)
    assert.deepEqual(help.options, { replyTo: 'cmd-help', replyInThread: true })

    await ctx.bridge.handleMessage(groupMsg('cmd-new', undefined, undefined, '/new'))
    await settle(ctx.bridge)
    const reset = ctx.sent.at(-1)
    assert.ok(reset && 'text' in reset.input)
    assert.match(reset.input.text, /已重置当前会话映射/)
    // A command asked not to quote the trigger, but a thread receipt still must
    // carry replyTo or it would fall into the group's main timeline.
    assert.deepEqual(reset.options, { replyTo: 'cmd-new', replyInThread: true })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('outbound local file links are uploaded after the text', async () => {
  const source = Buffer.from('# report')
  const collected: string[] = []
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'see [report](/tmp/report.md)' },
    {
      outboundFiles: {
        async collect(text) {
          collected.push(text)
          return { text: 'see', files: [{ source, fileName: 'report.md' }] }
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-file')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.deepEqual(collected, ['see [report](/tmp/report.md)'])
    assert.equal(ctx.sent.length, 2)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'see' })
    assert.deepEqual(ctx.sent[1]!.input, { file: { source, fileName: 'report.md' } })
    assert.equal(ctx.sent[1]!.options?.replyTo, 'm-file')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('file transfer off never extracts or sends local files', async () => {
  let called = 0
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'see [report](/tmp/report.md)' },
    {
      config: { fileTransferEnabled: false },
      outboundFiles: {
        async collect() {
          called += 1
          return { text: 'see', files: [{ source: Buffer.from('x'), fileName: 'x.md' }] }
        }
      }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m-file-off'))
    await settle(ctx.bridge)
    assert.equal(called, 0)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'see [report](/tmp/report.md)' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a failing outbound file collector keeps the text reply', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'see [report](/tmp/report.md)' },
    {
      outboundFiles: {
        async collect() {
          throw new Error('read failed')
        }
      }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m-file-fail'))
    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'see [report](/tmp/report.md)' })
    assert.ok(ctx.logs.some((line) => line.includes('本地文件') && line.includes('降级')))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a /pair DM from a non-allowlisted sender redeems through the worker port', async () => {
  const attempts: string[] = []
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'should not run' },
    {
      onPair: async (message) => {
        attempts.push(message.senderId)
        return true
      }
    }
  )
  try {
    const decision = await ctx.bridge.handleMessage({
      ...dm('m-pair', '/pair 123456'),
      senderId: 'ou_new'
    })
    assert.deepEqual(decision, { allowed: false, reason: 'dm_not_allowed' })
    await settle(ctx.bridge)
    assert.deepEqual(attempts, ['ou_new'])
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0]!.input, { text: NOTIFY.pairSuccess })
    assert.equal(ctx.sent[0]!.options?.replyTo, 'm-pair')
    // A pairing attempt is not an allowlist refusal to advertise.
    assert.deepEqual(ctx.refused, [])
    // The code never reaches a log line.
    assert.equal(ctx.logs.join('\n').includes('123456'), false)
    // And no bot turn ran.
    assert.equal((ctx.stateFile.read<{ sent?: unknown[] }>().sent ?? []).length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a wrong /pair code gets the one generic failure text', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'should not run' },
    { onPair: async () => false }
  )
  try {
    await ctx.bridge.handleMessage({ ...dm('m-pair-bad', '/pair 000000'), senderId: 'ou_new' })
    await settle(ctx.bridge)
    assert.deepEqual(ctx.sent[0]!.input, { text: NOTIFY.pairFailed })
    assert.equal(ctx.logs.join('\n').includes('000000'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a throwing pair port fails closed with the generic text and a redacted log', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'should not run' },
    {
      onPair: async () => {
        throw new Error('boom')
      }
    }
  )
  try {
    await ctx.bridge.handleMessage({ ...dm('m-pair-err', '/pair 111111'), senderId: 'ou_new' })
    await settle(ctx.bridge)
    assert.deepEqual(ctx.sent[0]!.input, { text: NOTIFY.pairFailed })
    assert.ok(ctx.logs.some((line) => line.includes('配对处理失败')))
    assert.equal(ctx.logs.join('\n').includes('111111'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a replayed /pair message is deduplicated before spending an attempt', async () => {
  let calls = 0
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'should not run' },
    {
      onPair: async () => {
        calls += 1
        return false
      }
    }
  )
  try {
    const message = { ...dm('m-pair-dup', '/pair 222222'), senderId: 'ou_new' }
    assert.deepEqual(await ctx.bridge.handleMessage(message), {
      allowed: false,
      reason: 'dm_not_allowed'
    })
    assert.deepEqual(await ctx.bridge.handleMessage(message), {
      allowed: false,
      reason: 'duplicate'
    })
    await settle(ctx.bridge)
    assert.equal(calls, 1)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('an already-authorized DM /pair is answered without probing a code', async () => {
  let calls = 0
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'should not run' },
    {
      onPair: async () => {
        calls += 1
        return true
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-pair-ok', '/pair 333333')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(calls, 0)
    assert.deepEqual(ctx.sent[0]!.input, { text: NOTIFY.pairAlreadyAllowed })
    assert.equal((ctx.stateFile.read<{ sent?: unknown[] }>().sent ?? []).length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a group /pair only learns the command is DM-only', async () => {
  let calls = 0
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'should not run' },
    {
      onPair: async () => {
        calls += 1
        return true
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('m-pair-group', 'ou_stranger', '/pair 444444')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(calls, 0)
    assert.deepEqual(ctx.sent[0]!.input, { text: NOTIFY.privacyDmOnly })
    assert.equal(ctx.logs.join('\n').includes('444444'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

// --- Stop/delete revoke of a turn already in flight (P2-1) -------------------
//
// Every case below interleaves a real deferred promise with a synchronous
// `stop()` (or an owner retire via `isActive`) and then flushes the event loop.
// Nothing sleeps and nothing waits on `host.idle`; the bridge queue is drained
// only by resolving the exact promise the turn is parked on.

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** Drains all pending promise continuations; no timer, no arbitrary delay. */
function flushEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => setImmediate(resolve))
}

/**
 * Yields to the event loop until `done` holds. Like `settle`, this waits on
 * real promise continuations only (no timers), but it stays usable after
 * `Bridge.stop()` clears the queues: the stopped turn's cleanup still runs on
 * its own microtasks. The attempt bound turns a missing cleanup into a normal
 * assertion failure instead of a hang.
 */
async function drainUntil(done: () => Promise<boolean>, attempts = 1000): Promise<void> {
  for (let i = 0; i < attempts; i += 1) {
    if (await done()) return
    await flushEventLoop()
  }
}

function openChat(id: string): BotChatView {
  return { id, title: `Feishu: ${id}`, lastActivityAt: 0, lastSaid: null, closed: false }
}

function emptyRead(state: string | null = 'done'): {
  text: string | null
  state: string | null
  entries: TranscriptEntry[]
  limited: boolean
} {
  return { text: null, state, entries: [], limited: false }
}

test('a stop after the mapping read prevents the handoff', async () => {
  const listed = deferred()
  const releaseList = deferred()
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      listed.resolve()
      await releaseList.promise
      return [openChat('chat-1')]
    },
    async readReply() {
      return emptyRead()
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const ctx = setup(
    { bots: [] },
    { gateway, mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } } }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-stop-before-handoff')), { allowed: true, accessLevel: 'full' })
    await listed.promise
    // The turn now holds the old mapping and is parked inside listChats.
    ctx.bridge.stop()
    releaseList.resolve(undefined)
    await flushEventLoop()
    assert.equal(handoffs, 0, 'no handoff may start after the stop commit')
    assert.equal(ctx.sent.length, 0)
    assert.equal(ctx.updates.length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a stop while waiting for the reply sends no timeout notice or card finish', async () => {
  const polling = deferred()
  const releasePoll = deferred()
  let readCalls = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      readCalls += 1
      // First read is the pre-send baseline; the first poll is held open so
      // the stop lands exactly between the read and its result handling.
      if (readCalls === 1) return emptyRead()
      polling.resolve()
      await releasePoll.promise
      return emptyRead('working')
    },
    async sendHandoff() {}
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      progress: true,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-stop-during-wait')), { allowed: true, accessLevel: 'full' })
    await polling.promise
    const sentAtStop = ctx.sent.length
    const updatesAtStop = ctx.updates.length
    ctx.bridge.stop()
    releasePoll.resolve(undefined)
    await flushEventLoop()
    assert.equal(ctx.updates.length, updatesAtStop, 'no card finish/update after stop')
    assert.equal(ctx.sent.length, sentAtStop, 'no timeout/queued notice after stop')
    const notices = ctx.sent
      .map((record) => textOf(record))
      .filter((text): text is string => text !== null)
    assert.ok(!notices.includes(NOTIFY.timedOut))
    assert.ok(!notices.includes(NOTIFY.asyncQueued))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a stop while the handoff is in flight prevents the progress card', async () => {
  const handoffStarted = deferred()
  const releaseHandoff = deferred()
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      return emptyRead()
    },
    async sendHandoff() {
      handoffs += 1
      handoffStarted.resolve()
      await releaseHandoff.promise
    }
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      progress: true,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-stop-before-card')), { allowed: true, accessLevel: 'full' })
    await handoffStarted.promise
    assert.equal(handoffs, 1)
    ctx.bridge.stop()
    releaseHandoff.resolve(undefined)
    await flushEventLoop()
    assert.equal(ctx.sent.length, 0, 'no progress card may be posted after stop')
    assert.equal(ctx.updates.length, 0)
    // The pre-fix path still entered startProgressCard and logged its delivery
    // failure; the gate now skips the attempt entirely.
    assert.ok(!ctx.logs.some((line) => line.includes('进度卡片发送失败')))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a retired owner stops new handoffs without a stop() call', async () => {
  let current = true
  const listed = deferred()
  const releaseList = deferred()
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      listed.resolve()
      await releaseList.promise
      return [openChat('chat-1')]
    },
    async readReply() {
      return emptyRead()
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      isActive: () => current
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-retired-turn')), { allowed: true, accessLevel: 'full' })
    await listed.promise
    // The delete commit retires the owner; no Bridge.stop() is involved.
    current = false
    releaseList.resolve(undefined)
    await flushEventLoop()
    assert.equal(handoffs, 0, 'a retired instance must not start a handoff')
    assert.equal(ctx.sent.length, 0)
    assert.equal(ctx.updates.length, 0)
    // The stale instance also refuses any new admission.
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-retired-later')), {
      allowed: false,
      reason: 'stale'
    })
    await flushEventLoop()
    assert.equal(handoffs, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a stop between reaction fallbacks prevents the next addReaction', async () => {
  const firstStarted = deferred()
  const releaseFirst = deferred()
  const calls: string[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return []
    },
    async readReply() {
      return emptyRead()
    },
    async sendHandoff() {}
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      channelOverrides: {
        async addReaction(_messageId: string, emoji: string) {
          calls.push(emoji)
          if (emoji === 'OnIt') {
            firstStarted.resolve()
            await releaseFirst.promise
            throw new Error('first reaction rejected')
          }
          return 'reaction-after-stop'
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-reaction-stop')), { allowed: true, accessLevel: 'full' })
    await firstStarted.promise
    // The first fallback failed on the platform; the loop is about to try the
    // next emoji. The stop commits exactly between the two calls.
    ctx.bridge.stop()
    releaseFirst.resolve(undefined)
    await flushEventLoop()
    assert.deepEqual(calls, ['OnIt'], 'no fallback reaction may start after stop')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a stop after the async push send prevents the completed card update', async () => {
  let handoffBody = ''
  let entries: TranscriptEntry[] = []
  let state = 'working'
  let pushSent = false
  let stopNow: (() => void) | null = null
  const pushCompleted = deferred()
  const resumeSend = deferred()
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      return { text: null, state, entries, limited: false }
    },
    async sendHandoff(options) {
      handoffBody = options.body
    }
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      progress: true,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      options: { replyTimeoutMs: 30 },
      async onSend(_chatId, input) {
        // The platform send has completed and been recorded. Hold its promise
        // open so the stop commits before deliverAsyncReply resumes and can
        // reach completeProgress; the release is an explicit deferred.
        if ('markdown' in input && input.markdown.includes('late answer')) {
          pushSent = true
          pushCompleted.resolve()
          stopNow?.()
          await resumeSend.promise
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-async-stop')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const updatesAfterTimeout = ctx.updates.length
    assert.match(
      cardHeader(ctx.updates.at(-1)!.card).title.content,
      /等待超时/
    )

    const dynamic = handoffBody
      .replace(HANDOFF_STATIC_PREFIX, '')
      .replace(/\n\[ref: m-async-stop\]$/, '')
    entries = [
      handoffEntry(dynamic, 'user-1', 'm-async-stop'),
      { kind: 'message', role: 'assistant', text: 'late answer' }
    ]
    state = 'done'
    stopNow = () => ctx.bridge.stop()
    const poll = ctx.bridge.asyncWatcher.pollOnce()
    // Wait until the push send has completed and the stop has been committed,
    // then let deliverAsyncReply resume into the completeProgress window.
    await pushCompleted.promise
    assert.equal(pushSent, true, 'the async push itself must be delivered')
    resumeSend.resolve(undefined)
    await poll

    assert.equal(
      ctx.updates.length,
      updatesAfterTimeout,
      'no completed card update may start after stop'
    )
    assert.ok(
      !ctx.updates.some((update) =>
        cardHeader(update.card).title.content.includes('已完成')
      )
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a queued progress update applies nothing after a stop', async () => {
  const firstUpdateStarted = deferred()
  const releaseFirst = deferred()
  const parked = deferred()
  const parkedStarted = deferred()
  const repaints: object[] = []
  let readCalls = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      readCalls += 1
      if (readCalls === 1) return emptyRead()
      if (readCalls === 2) {
        return {
          text: null,
          state: 'working',
          entries: [{ kind: 'tool', name: 'Read', state: 'running' }],
          limited: false
        }
      }
      if (readCalls === 3) {
        return {
          text: null,
          state: 'working',
          entries: [
            { kind: 'tool', name: 'Read', state: 'running' },
            { kind: 'tool', name: 'Bash', state: 'running' }
          ],
          limited: false
        }
      }
      // Park the turn after the second progress summary has been enqueued.
      parkedStarted.resolve()
      await parked.promise
      return emptyRead('working')
    },
    async sendHandoff() {}
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      progress: true,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      channelOverrides: {
        async updateCard(_messageId: string, card: object) {
          repaints.push(card)
          if (repaints.length === 1) {
            firstUpdateStarted.resolve()
            await releaseFirst.promise
          }
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-queued-update')), { allowed: true, accessLevel: 'full' })
    await firstUpdateStarted.promise
    await parkedStarted.promise
    assert.equal(repaints.length, 1, 'the first update is in flight')
    // A second update is already queued behind the held one.
    ctx.bridge.stop()
    releaseFirst.resolve(undefined)
    parked.resolve(undefined)
    await flushEventLoop()
    assert.equal(repaints.length, 1, 'the queued apply must not call updateCard')
    // No timeout notice either: the only send is the initial progress card.
    assert.equal(ctx.sent.length, 1)
    assert.ok('card' in ctx.sent[0]!.input)
  } finally {
    ctx.stateFile.cleanup()
  }
})

/** A raw Feishu history item shaped like `im.v1.message.list` returns one. */
function historyItem(
  id: string,
  senderId: string,
  text: string,
  at: number,
  extra: Record<string, unknown> = {}
) {
  return {
    message_id: id,
    msg_type: 'text',
    body: { content: JSON.stringify({ text }) },
    sender: { id: senderId, sender_type: 'user' },
    create_time: String(at),
    ...extra
  }
}

function historySpy(items: ReturnType<typeof historyItem>[]) {
  const calls: Array<{ chatId: string; limit: number }> = []
  const source: GroupHistorySource = {
    async fetchRecent(chatId, limit) {
      calls.push({ chatId, limit })
      return items
    }
  }
  return { calls, source }
}

test('recent group context is off by default and never calls the history API', async () => {
  const { calls, source } = historySpy([historyItem('g0', 'ou_alice', 'old note', 1)])
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    { gateway: scripted.gateway, groupHistory: source }
  )
  try {
    await ctx.bridge.handleMessage(group('g1'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 0)
    assert.equal(scripted.handoffs[0]!.includes('GROUP_CONTEXT'), false)
    assert.ok(ctx.sent.some((record) => 'markdown' in record.input))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('an explicit cap adds an anonymized GROUP_CONTEXT block to the handoff only', async () => {
  const { calls, source } = historySpy([
    historyItem('g0', 'ou_alice', 'alice note', 1),
    historyItem('g1', 'ou_stranger', 'hello group', 2),
    historyItem('g2', 'ou_bob', 'bob note', 3)
  ])
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      groupHistory: source,
      config: { groupRecentContextMessages: 2 }
    }
  )
  try {
    await ctx.bridge.handleMessage(group('g1'))
    await settle(ctx.bridge)
    // The request asks for one extra so the triggering message cannot consume
    // the owner's budget, and it is bounded by the hard cap.
    assert.deepEqual(calls, [{ chatId: 'oc_group', limit: 3 }])
    const body = scripted.handoffs[0]!
    assert.match(body, /<<<GROUP_CONTEXT\n/)
    assert.match(body, /GROUP_CONTEXT>>>/)
    assert.match(body, /bob note/)
    assert.match(body, /alice note/)
    // The newest two messages besides the trigger are kept; the trigger text
    // appears once, in the request line, never again inside the context block.
    assert.equal(body.split('hello group').length - 1, 1)
    assert.match(body, /\[ref: g1\]$/)
    for (const hidden of ['ou_alice', 'ou_bob', 'ou_stranger']) {
      assert.equal(body.includes(hidden), false, `${hidden} must not leak into the handoff`)
    }
    // The context is only prompt data; the Feishu reply is unchanged.
    assert.ok(
      ctx.sent.some((record) => 'markdown' in record.input && record.input.markdown === 'reply 1')
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a per-group override of 0 turns context off for that group despite a global cap', async () => {
  const { calls, source } = historySpy([historyItem('g0', 'ou_alice', 'note', 1)])
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      groupHistory: source,
      config: {
        groupRecentContextMessages: 5,
        groupRecentContextOverrides: ['oc_group=0']
      }
    }
  )
  try {
    await ctx.bridge.handleMessage(group('g1'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 0)
    assert.equal(scripted.handoffs[0]!.includes('GROUP_CONTEXT'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a per-group override lowers the fetch limit while the global cap stays the ceiling', async () => {
  const { calls, source } = historySpy([historyItem('g0', 'ou_alice', 'note', 1)])
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      groupHistory: source,
      config: {
        groupRecentContextMessages: 10,
        groupRecentContextOverrides: ['oc_group=3']
      }
    }
  )
  try {
    await ctx.bridge.handleMessage(group('g1'))
    await settle(ctx.bridge)
    assert.deepEqual(calls, [{ chatId: 'oc_group', limit: 4 }])
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a history API failure degrades to a normal reply without context', async () => {
  const calls: string[] = []
  const source: GroupHistorySource = {
    async fetchRecent(chatId) {
      calls.push(chatId)
      throw new Error('missing im:message.group_msg')
    }
  }
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      groupHistory: source,
      config: { groupRecentContextMessages: 5 }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('g1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.deepEqual(calls, ['oc_group'])
    assert.equal(scripted.handoffs.length, 1, 'the turn still reaches the bot')
    assert.equal(scripted.handoffs[0]!.includes('GROUP_CONTEXT'), false)
    assert.ok(
      ctx.sent.some((record) => 'markdown' in record.input && record.input.markdown === 'reply 1'),
      'the user still gets an answer'
    )
    assert.ok(ctx.logs.some((line) => line.includes('群聊近期上下文读取失败')))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a DM never reads group history even when the feature is enabled', async () => {
  const { calls, source } = historySpy([historyItem('g0', 'ou_alice', 'note', 1)])
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      groupHistory: source,
      config: { groupRecentContextMessages: 5 }
    }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 0)
    assert.equal(scripted.handoffs[0]!.includes('GROUP_CONTEXT'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('window mode fetches group context per turn and never caches or persists it', async () => {
  const { calls, source } = historySpy([historyItem('g0', 'ou_alice', 'old note', 1)])
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      groupHistory: source,
      config: { groupRecentContextMessages: 5, groupContextMode: 'window' }
    }
  )
  try {
    await ctx.bridge.handleMessage(group('g1'))
    await settle(ctx.bridge)
    await ctx.bridge.handleMessage(group('g2'))
    await settle(ctx.bridge)
    assert.deepEqual(calls, [
      { chatId: 'oc_group', limit: 6 },
      { chatId: 'oc_group', limit: 6 }
    ])
    assert.equal(scripted.handoffs.length, 2)
    for (const body of scripted.handoffs) {
      assert.match(body, /<<<GROUP_CONTEXT\n/)
      assert.match(body, /old note/)
    }
    // Only the mapping table is stored; no history text is ever written.
    assert.deepEqual([...ctx.storage.data.keys()], ['mappings'])
    assert.equal(JSON.stringify([...ctx.storage.data.values()]).includes('old note'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('incremental group context fetches once per turn, injects only newer messages, and resets on /new or panel reset', async () => {
  let items = [
    historyItem('g-old', 'ou_alice', 'old note', 10),
    historyItem('g-second', 'ou_bob', 'second note', 20)
  ]
  const calls: Array<{ chatId: string; limit: number }> = []
  const source: GroupHistorySource = {
    async fetchRecent(chatId, limit) {
      calls.push({ chatId, limit })
      return items
    }
  }
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      groupHistory: source,
      config: { groupRecentContextMessages: 5 }
    }
  )
  const bodyAt = (index: number): string => scripted.handoffs[index] ?? ''
  try {
    // First turn in this session reads the recent window.
    await ctx.bridge.handleMessage(group('g-turn-1'))
    await settle(ctx.bridge)
    assert.deepEqual(calls, [{ chatId: 'oc_group', limit: 6 }])
    assert.match(bodyAt(0), /<<<GROUP_CONTEXT\n/)
    assert.match(bodyAt(0), /old note/)
    assert.match(bodyAt(0), /second note/)

    // Same page, no newer messages: still exactly one bounded list call, but no block.
    await ctx.bridge.handleMessage(group('g-turn-2'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 2)
    assert.match(bodyAt(1), /\[ref: g-turn-2\]/)
    assert.equal(bodyAt(1).includes('GROUP_CONTEXT'), false)

    // A new id at the cursor's last millisecond is kept; older/same-ms seen rows are filtered.
    items = [
      historyItem('g-old', 'ou_alice', 'old note', 10),
      historyItem('g-second', 'ou_bob', 'second note', 20),
      historyItem('g-same-new', 'ou_carol', 'same millisecond new note', 20)
    ]
    await ctx.bridge.handleMessage(group('g-turn-3'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 3)
    assert.match(bodyAt(2), /<<<GROUP_CONTEXT\n/)
    assert.match(bodyAt(2), /same millisecond new note/)
    assert.equal(bodyAt(2).includes('old note'), false)
    assert.equal(bodyAt(2).includes('second note'), false)

    // A newer timestamp keeps only messages after the cursor.
    items = [
      ...items,
      historyItem('g-newer', 'ou_carol', 'brand new note', 30)
    ]
    await ctx.bridge.handleMessage(group('g-turn-4'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 4)
    assert.match(bodyAt(3), /brand new note/)
    assert.equal(bodyAt(3).includes('same millisecond new note'), false)

    // `/new` clears the cursor so the next turn reads a full window again.
    await ctx.bridge.handleMessage(group('g-new', 'ou_stranger', '/new'))
    await settle(ctx.bridge)
    await ctx.bridge.handleMessage(group('g-turn-5'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 5)
    assert.match(bodyAt(4), /<<<GROUP_CONTEXT\n/)
    assert.match(bodyAt(4), /old note/)
    assert.match(bodyAt(4), /brand new note/)

    // A panel-side session reset clears the same in-memory cursor.
    await ctx.bridge.handleMessage(group('g-turn-6'))
    await settle(ctx.bridge)
    assert.equal(bodyAt(5).includes('GROUP_CONTEXT'), false)
    ctx.bridge.resetGroupContextCursor('oc_group', 'TestBot')
    await ctx.bridge.handleMessage(group('g-turn-7'))
    await settle(ctx.bridge)
    assert.match(bodyAt(6), /<<<GROUP_CONTEXT\n/)
    assert.match(bodyAt(6), /old note/)
    assert.equal(calls.length, 7)
    for (const call of calls) assert.deepEqual(call, { chatId: 'oc_group', limit: 6 })
    // Nothing about the history (or cursor) is persisted in plugin storage.
    assert.equal(JSON.stringify([...ctx.storage.data.values()]).includes('old note'), false)
    assert.equal(JSON.stringify([...ctx.storage.data.values()]).includes('lastCreateTime'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a recalled or failed handoff does not advance the incremental group-context cursor', async () => {
  const { calls, source } = historySpy([historyItem('g-old', 'ou_alice', 'old note', 10)])
  let mode: 'hold' | 'fail' | 'ok' = 'hold'
  const attempts: string[] = []
  const entered = deferred()
  const release = deferred()
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      return emptyRead()
    },
    async sendHandoff({ body }) {
      attempts.push(body)
      if (mode === 'hold') {
        entered.resolve(undefined)
        await release.promise
      }
      if (mode === 'fail') throw new Error('handoff down')
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: { oc_group: { orcaChatId: 'chat-1', updatedAt: 1 } },
      groupHistory: source,
      config: { groupRecentContextMessages: 5 }
    }
  )
  try {
    // Turn 1: handoff starts, then the triggering message is recalled before
    // the send resolves. The fetched page must not become the cursor yet.
    await ctx.bridge.handleMessage(group('g-recall', 'ou_stranger', 'recall me'))
    await entered.promise
    await ctx.bridge.handleRecall('g-recall', 'oc_group')
    release.resolve(undefined)
    await settle(ctx.bridge)
    assert.equal(calls.length, 1)
    assert.equal(attempts.length, 1)
    assert.match(attempts[0]!, /old note/)

    // Turn 2: the handoff fails. The previous batch is still injected and the
    // failed turn leaves the cursor unmoved too.
    mode = 'fail'
    await ctx.bridge.handleMessage(group('g-fail', 'ou_stranger', 'fail me'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 2)
    assert.equal(attempts.length, 2)
    assert.match(attempts[1]!, /<<<GROUP_CONTEXT\n/)
    assert.match(attempts[1]!, /old note/)

    // Turn 3 finally succeeds: the same batch is still present, then commits.
    mode = 'ok'
    await ctx.bridge.handleMessage(group('g-ok', 'ou_stranger', 'ok'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 3)
    assert.equal(attempts.length, 3)
    assert.match(attempts[2]!, /<<<GROUP_CONTEXT\n/)
    assert.match(attempts[2]!, /old note/)

    // Turn 4 has no new messages, so the cursor committed by turn 3 applies.
    await ctx.bridge.handleMessage(group('g-after', 'ou_stranger', 'after'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 4)
    assert.equal(attempts[3]!.includes('GROUP_CONTEXT'), false)
  } finally {
    release.resolve(undefined)
    ctx.stateFile.cleanup()
  }
})

test('groupThreadMode skips whole-group history and never leaks another topic text', async () => {
  const { calls, source } = historySpy([
    historyItem('g0', 'ou_other', 'other-topic-secret', 1)
  ])
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      groupHistory: source,
      config: { groupThreadMode: true, groupRecentContextMessages: 5 }
    }
  )
  try {
    await ctx.bridge.handleMessage(groupMsg('m-topic-a', 'omt_a', 'root_a'))
    await settle(ctx.bridge)
    await ctx.bridge.handleMessage(groupMsg('m-topic-b', 'omt_b', 'root_b'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 0, 'topic-isolated turns must not request whole-group history')
    assert.equal(scripted.handoffs.length, 2)
    assert.ok(await ctx.mappings.get('oc_group\u0000thread:root_a'))
    assert.ok(await ctx.mappings.get('oc_group\u0000thread:root_b'))
    for (const body of scripted.handoffs) {
      assert.equal(body.includes('GROUP_CONTEXT'), false)
      assert.equal(body.includes('other-topic-secret'), false)
    }
    assert.equal(
      ctx.logs.some((line) => line.includes('群话题模式已跳过整群近期上下文')),
      true
    )
    assert.equal(ctx.logs.some((line) => line.includes('other-topic-secret')), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a stop during reference expansion prevents any group history request or handoff', async () => {
  const expandEntered = deferred()
  const releaseExpand = deferred()
  const references: ReferencePort = {
    async expand() {
      expandEntered.resolve(undefined)
      await releaseExpand.promise
      return {
        text: '<<<REFERENCE_CONTEXT\n- User 1: quoted\nREFERENCE_CONTEXT>>>',
        itemCount: 1,
        truncated: false,
        timedOut: false,
        failed: false
      }
    }
  }
  const { calls, source } = historySpy([historyItem('g0', 'ou_alice', 'history-secret', 1)])
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      return emptyRead()
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      mappings: { oc_group: { orcaChatId: 'chat-1', updatedAt: 1 } },
      groupHistory: source,
      references,
      config: { groupRecentContextMessages: 5 }
    }
  )
  try {
    const message = { ...group('g-stop-ref'), parentId: 'om_parent' }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await expandEntered.promise
    ctx.bridge.stop()
    releaseExpand.resolve(undefined)
    await flushEventLoop()
    assert.equal(calls.length, 0, 'stopped turn must not issue a group history request')
    assert.equal(handoffs, 0)
    assert.equal(ctx.sent.length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a stop during media download prevents any group history request or handoff', async () => {
  const mediaEntered = deferred()
  const releaseMedia = deferred()
  const { calls, source } = historySpy([historyItem('g0', 'ou_alice', 'history-secret', 1)])
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      return emptyRead()
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      mappings: { oc_group: { orcaChatId: 'chat-1', updatedAt: 1 } },
      groupHistory: source,
      config: { groupRecentContextMessages: 5, imageTransferEnabled: true },
      media: {
        async prepare() {
          mediaEntered.resolve(undefined)
          await releaseMedia.promise
          return { text: '[Feishu 附件图片]\n- /tmp/pic.png' }
        }
      }
    }
  )
  try {
    const message: IncomingMessage = {
      ...group('g-stop-media', 'ou_user', ''),
      content: '',
      rawContentType: 'image',
      resources: [{ type: 'image', fileKey: 'img_v2_1' }]
    }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await mediaEntered.promise
    ctx.bridge.stop()
    releaseMedia.resolve(undefined)
    await flushEventLoop()
    assert.equal(calls.length, 0, 'stopped turn must not issue a group history request')
    assert.equal(handoffs, 0)
    assert.equal(ctx.sent.length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a stop while the group history read is pending prevents the handoff', async () => {
  const historyEntered = deferred()
  const releaseHistory = deferred()
  const source: GroupHistorySource = {
    async fetchRecent() {
      historyEntered.resolve(undefined)
      await releaseHistory.promise
      return [historyItem('g0', 'ou_alice', 'late history', 1)]
    }
  }
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      return emptyRead()
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      mappings: { oc_group: { orcaChatId: 'chat-1', updatedAt: 1 } },
      groupHistory: source,
      config: { groupRecentContextMessages: 5 }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('g-stop-history')), { allowed: true, accessLevel: 'full' })
    await historyEntered.promise
    ctx.bridge.stop()
    releaseHistory.resolve(undefined)
    await flushEventLoop()
    assert.equal(handoffs, 0, 'a late history response must not join a stopped turn')
    assert.equal(ctx.sent.length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('ordinary discovery parked before mapping write yields to a conditionalRebind without duplicating the target', async () => {
  const discoveryEntered = deferred()
  const releaseDiscovery = deferred()
  const chats: BotChatView[] = [openChat('chat-old')]
  let listCalls = 0
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      listCalls += 1
      if (listCalls === 2) {
        discoveryEntered.resolve(undefined)
        await releaseDiscovery.promise
      }
      return chats.map((chat) => ({ ...chat }))
    },
    async readReply() {
      return emptyRead()
    },
    async sendHandoff({ chat, subject }) {
      handoffs += 1
      if (chat === 'new') {
        chats.push({
          id: 'chat-new',
          title: orcaTitle(subject),
          lastActivityAt: 0,
          lastSaid: null,
          closed: false
        })
      }
    }
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      mappings: { oc_b: { orcaChatId: 'chat-old', updatedAt: 1 } }
    }
  )
  try {
    const message: IncomingMessage = { ...dm('m-discovery-conflict', 'hello'), chatId: 'oc_a' }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await discoveryEntered.promise
    assert.equal(listCalls, 2, 'the second listChats call is the parked discovery read')

    // While oc_a is parked in discovery, oc_b atomically claims the freshly
    // discovered chat through the same MappingStore FIFO.
    const snapshot = (await ctx.mappings.get('oc_b'))!
    const rebound = await ctx.mappings.conditionalRebind({
      key: 'oc_b',
      expected: snapshot,
      expectedBot: 'TestBot',
      targetChatId: 'chat-new',
      now: 2,
      botOf: () => 'TestBot',
      isBotConfigured: () => true
    })
    assert.equal(rebound.ok, true)

    releaseDiscovery.resolve(undefined)
    await settle(ctx.bridge)

    const all = await ctx.mappings.load()
    assert.equal(all.oc_a, undefined, 'the conflicting ordinary discovery must not write a mapping')
    assert.equal(all.oc_b?.orcaChatId, 'chat-new')
    assert.equal(
      Object.values(all).filter((mapping) => mapping.orcaChatId === 'chat-new').length,
      1,
      'the target must have exactly one owner'
    )
    assert.equal(handoffs, 1)
    assert.equal(ctx.sent.length, 1)
    const notice = ctx.sent[0]!.input
    assert.ok('text' in notice)
    assert.ok(notice.text.includes(NOTIFY.createFailed))
    assert.ok(ctx.logs.some((line) => line.includes('已放弃写入映射')))
  } finally {
    releaseDiscovery.resolve(undefined)
    ctx.stateFile.cleanup()
  }
})

test('a stop or retire during reference expansion halts media, handoff and late failure logs', async () => {
  for (const mode of ['stop', 'retire'] as const) {
    for (const outcome of ['resolve', 'reject'] as const) {
      const expandEntered = deferred()
      const releaseExpand = deferred()
      let active = true
      let imageCalls = 0
      let fileCalls = 0
      let handoffs = 0
      const references: ReferencePort = {
        async expand() {
          expandEntered.resolve(undefined)
          await releaseExpand.promise
          if (outcome === 'reject') throw new Error('late reference failure')
          return {
            text: '<<<REFERENCE_CONTEXT\n- User 1: quoted\nREFERENCE_CONTEXT>>>',
            itemCount: 1,
            truncated: false,
            timedOut: false,
            failed: false
          }
        }
      }
      const gateway: BridgeGateway = {
        async listChats() {
          return [openChat('chat-1')]
        },
        async readReply() {
          return emptyRead()
        },
        async sendHandoff() {
          handoffs += 1
        }
      }
      const ctx = setup(
        { bots: [] },
        {
          gateway,
          mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
          references,
          isActive: () => active,
          media: {
            async prepare() {
              imageCalls += 1
              return { text: '[Feishu 附件图片]\n- /tmp/pic.png' }
            },
            async prepareFiles() {
              fileCalls += 1
              return { text: '[Feishu 附件文件]\n- /tmp/note.txt' }
            }
          },
          config: { imageTransferEnabled: true, fileTransferEnabled: true }
        }
      )
      try {
        const message: IncomingMessage = {
          ...dm(`m-stop-ref-${mode}-${outcome}`, 'hello'),
          rawContentType: 'post',
          resources: [
            { type: 'image', fileKey: 'img_v2_1' },
            { type: 'file', fileKey: 'file_v2_1', fileName: 'note.txt' }
          ]
        }
        assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
        await expandEntered.promise
        const logsAtStop = ctx.logs.length
        if (mode === 'stop') ctx.bridge.stop()
        else active = false
        releaseExpand.resolve(undefined)
        await flushEventLoop()
        await flushEventLoop()

        assert.equal(imageCalls, 0, `${mode}/${outcome}: image download must not start`)
        assert.equal(fileCalls, 0, `${mode}/${outcome}: file download must not start`)
        assert.equal(handoffs, 0, `${mode}/${outcome}: handoff must not start`)
        assert.equal(ctx.sent.length, 0)
        assert.equal(ctx.logs.length, logsAtStop, `${mode}/${outcome}: no late failure log`)
      } finally {
        releaseExpand.resolve(undefined)
        ctx.stateFile.cleanup()
      }
    }
  }
})

test('a stop or retire during image download halts file download, outbound sends and late failure logs', async () => {
  for (const mode of ['stop', 'retire'] as const) {
    for (const outcome of ['resolve', 'reject'] as const) {
      const mediaEntered = deferred()
      const releaseMedia = deferred()
      let active = true
      let imageCalls = 0
      let fileCalls = 0
      let handoffs = 0
      const gateway: BridgeGateway = {
        async listChats() {
          return [openChat('chat-1')]
        },
        async readReply() {
          return emptyRead()
        },
        async sendHandoff() {
          handoffs += 1
        }
      }
      const ctx = setup(
        { bots: [] },
        {
          gateway,
          mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
          isActive: () => active,
          media: {
            async prepare() {
              imageCalls += 1
              mediaEntered.resolve(undefined)
              await releaseMedia.promise
              if (outcome === 'reject') throw new Error('late image failure')
              return { text: '[Feishu 附件图片]\n- /tmp/pic.png' }
            },
            async prepareFiles() {
              fileCalls += 1
              return { text: '[Feishu 附件文件]\n- /tmp/note.txt' }
            }
          },
          config: { imageTransferEnabled: true, fileTransferEnabled: true }
        }
      )
      try {
        const message: IncomingMessage = {
          ...dm(`m-stop-media-${mode}-${outcome}`, 'hello'),
          rawContentType: 'post',
          resources: [
            { type: 'image', fileKey: 'img_v2_1' },
            { type: 'file', fileKey: 'file_v2_1', fileName: 'note.txt' }
          ]
        }
        assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
        await mediaEntered.promise
        const logsAtStop = ctx.logs.length
        if (mode === 'stop') ctx.bridge.stop()
        else active = false
        releaseMedia.resolve(undefined)
        await flushEventLoop()
        await flushEventLoop()

        assert.equal(imageCalls, 1)
        assert.equal(fileCalls, 0, `${mode}/${outcome}: file download must not start after stop`)
        assert.equal(handoffs, 0)
        assert.equal(ctx.sent.length, 0, `${mode}/${outcome}: no later outbound side effect`)
        assert.equal(ctx.logs.length, logsAtStop, `${mode}/${outcome}: no late failure log`)
      } finally {
        releaseMedia.resolve(undefined)
        ctx.stateFile.cleanup()
      }
    }
  }
})

test('a real Bridge.stop during a parked forwarded-record read never issues the parent read', async () => {
  for (const outcome of ['resolve', 'reject'] as const) {
    const entered = deferred()
    let releaseRef!: (items: RawReferenceItem[]) => void
    let rejectRef!: (error: Error) => void
    const gate = new Promise<RawReferenceItem[]>((resolve, reject) => {
      releaseRef = resolve
      rejectRef = reject
    })
    const calls: string[] = []
    const expander = new ReferenceExpander(
      {
        async fetchRawMessage(messageId: string) {
          calls.push(messageId)
          entered.resolve()
          return gate
        }
      },
      { ...REFERENCE_LIMITS, timeoutMs: 1000 }
      // The owner callback below always returns true. Only the real
      // ctx.bridge.stop() -> expander.invalidate() may end this expansion.
    )
    let handoffs = 0
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async readReply() {
        return emptyRead()
      },
      async sendHandoff() {
        handoffs += 1
      }
    }
    const ctx = setup(
      { bots: [] },
      {
        gateway,
        mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
        references: expander,
        // Deliberately true even after stop, so this test proves the expander
        // invalidation bit alone stops the second read.
        isActive: () => true
      }
    )
    try {
      const message: IncomingMessage = {
        ...dm(`m-stop-expander-${outcome}`, 'hello'),
        parentId: 'om_parent',
        rawContentType: 'merge_forward'
      }
      assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
      await entered.promise
      const logsAtStop = ctx.logs.length
      // The real stop, not a test flag.
      ctx.bridge.stop()
      if (outcome === 'reject') rejectRef(new Error('late source failure'))
      else {
        releaseRef([
          {
            message_id: 'om_root',
            msg_type: 'merge_forward',
            sender: { id: 'ou_user', sender_type: 'user' }
          },
          {
            message_id: 'om_child',
            upper_message_id: 'om_root',
            msg_type: 'text',
            body: { content: JSON.stringify({ text: 'quoted child' }) },
            sender: { id: 'ou_user', sender_type: 'user' }
          }
        ])
      }
      await flushEventLoop()
      await flushEventLoop()

      assert.deepEqual(
        calls,
        [`m-stop-expander-${outcome}`],
        `${outcome}: the parent read must not start after the real stop`
      )
      assert.equal(calls.includes('om_parent'), false)
      assert.equal(handoffs, 0)
      assert.equal(ctx.sent.length, 0)
      assert.equal(ctx.logs.length, logsAtStop, `${outcome}: no late failure log`)
    } finally {
      releaseRef([])
      ctx.stateFile.cleanup()
    }
  }
})

test('a stop during the reply poll listChats read never starts a transcript read', async () => {
  const listed = deferred()
  const releaseList = deferred()
  let listCalls = 0
  let replyCalls = 0
  let handoffs = 0
  const gateway: BridgeGateway = {
    async listChats() {
      listCalls += 1
      // The first read is the pre-handoff baseline; the second is the reply
      // poll whose late resolution is the probe.
      if (listCalls === 2) {
        listed.resolve()
        await releaseList.promise
      }
      return [openChat('chat-1')]
    },
    async readReply() {
      replyCalls += 1
      return emptyRead('working')
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const ctx = setup(
    { bots: [] },
    { gateway, mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } } }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-stop-listchats', 'hello')), { allowed: true, accessLevel: 'full' })
    await listed.promise
    const repliesBefore = replyCalls
    const logsAtStop = ctx.logs.length
    ctx.bridge.stop()
    releaseList.resolve()
    await flushEventLoop()
    await flushEventLoop()

    assert.equal(listCalls, 2)
    assert.equal(replyCalls, repliesBefore, 'a stopped poll must not read the transcript again')
    assert.equal(handoffs, 1, 'the handoff had already been sent')
    assert.equal(ctx.sent.length, 0)
    assert.equal(ctx.logs.length, logsAtStop)
  } finally {
    releaseList.resolve()
    ctx.stateFile.cleanup()
  }
})

test('a disconnect during a parked image download suppresses the late log and later downloads', async () => {
  for (const outcome of ['resolve', 'reject'] as const) {
    const root = mkdtempSync(join(tmpdir(), 'orca-bridge-media-'))
    const entered = deferred()
    const release = deferred()
    const downloadCalls: string[] = []
    const mediaLogs: string[] = []
    let handoffs = 0
    const store = new MediaStore({
      profileId: `late-image-${outcome}`,
      rootDir: root,
      log: (message) => mediaLogs.push(message),
      download: {
        async downloadResourceToFile(_messageId, _fileKey, type, destPath) {
          downloadCalls.push(type)
          if (downloadCalls.length === 1) {
            entered.resolve()
            await release.promise
            if (outcome === 'reject') throw new Error('late image failure')
          }
          const png = makePng({ width: 10, height: 10, colorType: 6 })
          await writeFile(destPath, png)
          return { bytesWritten: png.length }
        }
      }
    })
    // Resolve when the bridge's media call really returns. The baseline keeps
    // working through several fs awaits after the download; awaiting this
    // event is deterministic, unlike a fixed number of event-loop turns.
    const settled = deferred()
    const invalidate = (
      store as unknown as { invalidateActivity?: () => void }
    ).invalidateActivity?.bind(store)
    const media: MediaPort = {
      async prepare(messageId, resources) {
        try {
          return await store.prepare(messageId, resources)
        } finally {
          settled.resolve()
        }
      },
      async prepareFiles(messageId, resources) {
        try {
          return await store.prepareFiles!(messageId, resources)
        } finally {
          settled.resolve()
        }
      },
      ...(invalidate ? { invalidateActivity: invalidate } : {})
    }
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async readReply() {
        return emptyRead()
      },
      async sendHandoff() {
        handoffs += 1
      }
    }
    const ctx = setup(
      { bots: [] },
      {
        gateway,
        mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
        media,
        config: { imageTransferEnabled: true, fileTransferEnabled: true }
      }
    )
    try {
      const message: IncomingMessage = {
        ...dm(`m-late-image-${outcome}`, 'hello'),
        rawContentType: 'post',
        resources: [
          { type: 'image', fileKey: 'img_first' },
          { type: 'image', fileKey: 'img_second' },
          { type: 'file', fileKey: 'file_v2_1', fileName: 'note.txt' }
        ]
      }
      assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
      await entered.promise
      const logsAtStop = mediaLogs.length
      const bridgeLogsAtStop = ctx.logs.length
      ctx.bridge.stop()
      release.resolve()
      await settled.promise
      await flushEventLoop()

      assert.deepEqual(downloadCalls, ['image'], `${outcome}: only the parked download ran`)
      assert.equal(mediaLogs.length, logsAtStop, `${outcome}: no late failure log`)
      assert.equal(ctx.logs.length, bridgeLogsAtStop)
      assert.equal(handoffs, 0)
      assert.equal(ctx.sent.length, 0)
    } finally {
      release.resolve()
      rmSync(root, { recursive: true, force: true })
      ctx.stateFile.cleanup()
    }
  }
})

test('a disconnect during a parked file download stops before rename or log', async () => {
  for (const outcome of ['resolve', 'reject'] as const) {
    const root = mkdtempSync(join(tmpdir(), 'orca-bridge-media-'))
    const entered = deferred()
    const release = deferred()
    const downloadCalls: string[] = []
    const mediaLogs: string[] = []
    let handoffs = 0
    const store = new MediaStore({
      profileId: `late-file-${outcome}`,
      rootDir: root,
      log: (message) => mediaLogs.push(message),
      download: {
        async downloadResourceToFile(_messageId, _fileKey, type, destPath) {
          downloadCalls.push(type)
          entered.resolve()
          await release.promise
          if (outcome === 'reject') throw new Error('late file failure')
          await writeFile(destPath, 'plain text attachment')
          return { bytesWritten: 21 }
        }
      }
    })
    const settled = deferred()
    const invalidate = (
      store as unknown as { invalidateActivity?: () => void }
    ).invalidateActivity?.bind(store)
    const media: MediaPort = {
      async prepare(messageId, resources) {
        try {
          return await store.prepare(messageId, resources)
        } finally {
          settled.resolve()
        }
      },
      async prepareFiles(messageId, resources) {
        try {
          return await store.prepareFiles!(messageId, resources)
        } finally {
          settled.resolve()
        }
      },
      ...(invalidate ? { invalidateActivity: invalidate } : {})
    }
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async readReply() {
        return emptyRead()
      },
      async sendHandoff() {
        handoffs += 1
      }
    }
    const ctx = setup(
      { bots: [] },
      {
        gateway,
        mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
        media,
        config: { imageTransferEnabled: false, fileTransferEnabled: true }
      }
    )
    try {
      const message: IncomingMessage = {
        ...dm(`m-late-file-${outcome}`, 'hello'),
        rawContentType: 'text',
        resources: [{ type: 'file', fileKey: 'file_v2_1', fileName: 'note.txt' }]
      }
      assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
      await entered.promise
      const logsAtStop = mediaLogs.length
      const bridgeLogsAtStop = ctx.logs.length
      ctx.bridge.stop()
      release.resolve()
      await settled.promise
      await flushEventLoop()

      assert.deepEqual(downloadCalls, ['file'])
      assert.equal(mediaLogs.length, logsAtStop, `${outcome}: no late failure log`)
      assert.equal(ctx.logs.length, bridgeLogsAtStop)
      assert.equal(handoffs, 0)
      assert.equal(ctx.sent.length, 0)
      const names = await readdir(join(root, `late-file-${outcome}`))
      assert.equal(
        names.some((name) => name.endsWith('.txt')),
        false,
        `${outcome}: a stopped prepare must not rename the file into the cache`
      )
    } finally {
      release.resolve()
      rmSync(root, { recursive: true, force: true })
      ctx.stateFile.cleanup()
    }
  }
})

test('a normal turn keeps image and file attachments with the media activity token', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-bridge-media-'))
  const mediaLogs: string[] = []
  const media = new MediaStore({
    profileId: 'normal-media',
    rootDir: root,
    log: (message) => mediaLogs.push(message),
    download: {
      async downloadResourceToFile(_messageId, fileKey, _type, destPath) {
        if (fileKey === 'img_ok') {
          const png = makePng({ width: 10, height: 10, colorType: 6 })
          await writeFile(destPath, png)
          return { bytesWritten: png.length }
        }
        await writeFile(destPath, 'plain text attachment')
        return { bytesWritten: 21 }
      }
    }
  })
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    {
      media,
      config: { imageTransferEnabled: true, fileTransferEnabled: true }
    }
  )
  try {
    const message: IncomingMessage = {
      ...dm('m-normal-real-media', 'hello'),
      rawContentType: 'post',
      resources: [
        { type: 'image', fileKey: 'img_ok' },
        { type: 'file', fileKey: 'file_ok', fileName: 'note.txt' }
      ]
    }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)

    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    const body = after.sent[0]!.body
    assert.match(body, /\[Feishu 附件图片\]/)
    assert.match(body, /\.png/)
    assert.match(body, /\[Feishu 附件文件\]/)
    assert.match(body, /note\.txt/)
    assert.ok(body.indexOf('[Feishu 附件图片]') < body.indexOf('[Feishu 附件文件]'))
    assert.deepEqual(mediaLogs, [])
    // A successful handoff keeps every prepared attachment on disk and the
    // body references those exact absolute paths.
    const dir = join(root, 'normal-media')
    const names = await readdir(dir)
    assert.equal(names.some((name) => name.endsWith('.png')), true)
    assert.equal(names.some((name) => name.endsWith('.txt')), true)
    for (const name of names) {
      assert.equal(body.includes(join(dir, name)), true, `handoff body must reference ${name}`)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
    ctx.stateFile.cleanup()
  }
})

test('a stop during the pre-handoff transcript read discards a completed image prepare', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-bridge-media-'))
  const readEntered = deferred()
  const readRelease = deferred()
  const mediaLogs: string[] = []
  let handoffs = 0
  const store = new MediaStore({
    profileId: 'readsnapshot-stop',
    rootDir: root,
    log: (message) => mediaLogs.push(message),
    download: {
      async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
        const png = makePng({ width: 10, height: 10, colorType: 6 })
        await writeFile(destPath, png)
        return { bytesWritten: png.length }
      }
    }
  })
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      readEntered.resolve()
      await readRelease.promise
      return emptyRead()
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      media: store,
      config: { imageTransferEnabled: true, fileTransferEnabled: false }
    }
  )
  try {
    const message: IncomingMessage = {
      ...dm('readsnapshot-stop', 'hello'),
      rawContentType: 'post',
      resources: [{ type: 'image', fileKey: 'img_ok' }]
    }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await readEntered.promise
    const dir = join(root, 'readsnapshot-stop')
    // The prepare has already returned successfully and written its image.
    const stopNames = await readdir(dir)
    assert.equal(stopNames.length, 1)
    assert.match(stopNames[0]!, /^readsnapshot-stop-[0-9a-f]{8}-1\.png$/)
    const logsAtStop = ctx.logs.length
    ctx.bridge.stop()
    readRelease.resolve()
    // `stop()` clears the queues, so `settle()` would return before the
    // stopped turn reaches its cleanup; drain its own continuations instead.
    await drainUntil(async () => (await readdir(dir)).length === 0)

    assert.equal(handoffs, 0)
    assert.equal(ctx.sent.length, 0)
    assert.equal(ctx.logs.length, logsAtStop)
    assert.deepEqual(mediaLogs, [])
    assert.deepEqual(await readdir(dir), [], 'the prepared image belongs to no delivered handoff')
  } finally {
    readRelease.resolve()
    rmSync(root, { recursive: true, force: true })
    ctx.stateFile.cleanup()
  }
})

test('a stop during the following file prepare discards the completed image and the file', async () => {
  for (const outcome of ['resolve', 'reject'] as const) {
    const root = mkdtempSync(join(tmpdir(), 'orca-bridge-media-'))
    const fileEntered = deferred()
    const fileRelease = deferred()
    const mediaLogs: string[] = []
    let handoffs = 0
    const store = new MediaStore({
      profileId: `inter-media-${outcome}`,
      rootDir: root,
      log: (message) => mediaLogs.push(message),
      download: {
        async downloadResourceToFile(_messageId, _fileKey, type, destPath) {
          if (type === 'image') {
            const png = makePng({ width: 10, height: 10, colorType: 6 })
            await writeFile(destPath, png)
            return { bytesWritten: png.length }
          }
          fileEntered.resolve()
          await fileRelease.promise
          if (outcome === 'reject') throw new Error('late file failure')
          await writeFile(destPath, 'plain text attachment')
          return { bytesWritten: 21 }
        }
      }
    })
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async readReply() {
        return emptyRead()
      },
      async sendHandoff() {
        handoffs += 1
      }
    }
    const ctx = setup(
      { bots: [] },
      {
        gateway,
        mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
        media: store,
        config: { imageTransferEnabled: true, fileTransferEnabled: true }
      }
    )
    try {
      const message: IncomingMessage = {
        ...dm(`inter-media-${outcome}`, 'hello'),
        rawContentType: 'post',
        resources: [
          { type: 'image', fileKey: 'img_ok' },
          { type: 'file', fileKey: 'file_ok', fileName: 'note.txt' }
        ]
      }
      assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
      await fileEntered.promise
      const dir = join(root, `inter-media-${outcome}`)
      const interNames = await readdir(dir)
      assert.equal(interNames.length, 1)
      assert.match(interNames[0]!, new RegExp(`^inter-media-${outcome}-[0-9a-f]{8}-1\\.png$`))
      ctx.bridge.stop()
      fileRelease.resolve()
      await drainUntil(async () => (await readdir(dir)).length === 0)

      assert.equal(handoffs, 0)
      assert.equal(ctx.sent.length, 0)
      assert.deepEqual(mediaLogs, [])
      assert.deepEqual(
        await readdir(dir),
        [],
        `${outcome}: neither the earlier image nor the file may remain`
      )
    } finally {
      fileRelease.resolve()
      rmSync(root, { recursive: true, force: true })
      ctx.stateFile.cleanup()
    }
  }
})

test('a stop during the group history read discards media prepared earlier in the turn', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-bridge-media-'))
  const historyEntered = deferred()
  const historyRelease = deferred()
  const mediaLogs: string[] = []
  let handoffs = 0
  const store = new MediaStore({
    profileId: 'group-history-stop',
    rootDir: root,
    log: (message) => mediaLogs.push(message),
    download: {
      async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
        const png = makePng({ width: 10, height: 10, colorType: 6 })
        await writeFile(destPath, png)
        return { bytesWritten: png.length }
      }
    }
  })
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      return emptyRead()
    },
    async sendHandoff() {
      handoffs += 1
    }
  }
  const groupHistory: GroupHistorySource = {
    async fetchRecent() {
      historyEntered.resolve()
      await historyRelease.promise
      return []
    }
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      mappings: {},
      media: store,
      groupHistory,
      config: {
        imageTransferEnabled: true,
        fileTransferEnabled: false,
        groupRecentContextMessages: 2
      }
    }
  )
  try {
    const message: IncomingMessage = {
      ...group('group-history-stop'),
      rawContentType: 'post',
      resources: [{ type: 'image', fileKey: 'img_ok' }]
    }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await historyEntered.promise
    const dir = join(root, 'group-history-stop')
    const historyNames = await readdir(dir)
    assert.equal(historyNames.length, 1)
    assert.match(historyNames[0]!, /^group-history-stop-[0-9a-f]{8}-1\.png$/)
    ctx.bridge.stop()
    historyRelease.resolve()
    await drainUntil(async () => (await readdir(dir)).length === 0)

    assert.equal(handoffs, 0)
    assert.equal(ctx.sent.length, 0)
    assert.deepEqual(mediaLogs, [])
    assert.deepEqual(await readdir(dir), [], 'media prepared before the stopped history read must go')
  } finally {
    historyRelease.resolve()
    rmSync(root, { recursive: true, force: true })
    ctx.stateFile.cleanup()
  }
})

test('a stop after the handoff started keeps the attachment paths the body references', async () => {
  const root = mkdtempSync(join(tmpdir(), 'orca-bridge-media-'))
  const pollEntered = deferred()
  const pollRelease = deferred()
  const mediaLogs: string[] = []
  const handoffBodies: string[] = []
  let listCalls = 0
  const store = new MediaStore({
    profileId: 'after-handoff-stop',
    rootDir: root,
    log: (message) => mediaLogs.push(message),
    download: {
      async downloadResourceToFile(_messageId, _fileKey, _type, destPath) {
        const png = makePng({ width: 10, height: 10, colorType: 6 })
        await writeFile(destPath, png)
        return { bytesWritten: png.length }
      }
    }
  })
  // Deterministic keep check: the bridge records its discard decision before
  // awaiting the real removal, so this spy observes a wrong discard without
  // depending on how long `fs.rm` takes to land on disk.
  const discardCalls: string[][] = []
  const realDiscard = store.discard.bind(store)
  store.discard = async (paths) => {
    discardCalls.push([...paths])
    await realDiscard(paths)
  }
  const gateway: BridgeGateway = {
    async listChats() {
      listCalls += 1
      if (listCalls === 2) {
        pollEntered.resolve()
        await pollRelease.promise
      }
      return [openChat('chat-1')]
    },
    async readReply() {
      return emptyRead('working')
    },
    async sendHandoff(input) {
      handoffBodies.push(input.body)
    }
  }
  const ctx = setup(
    { bots: [] },
    {
      gateway,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      media: store,
      config: { imageTransferEnabled: true, fileTransferEnabled: false }
    }
  )
  try {
    const message: IncomingMessage = {
      ...dm('after-handoff-stop', 'hello'),
      rawContentType: 'post',
      resources: [{ type: 'image', fileKey: 'img_ok' }]
    }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await pollEntered.promise
    assert.equal(handoffBodies.length, 1)
    const dir = join(root, 'after-handoff-stop')
    const names = await readdir(dir)
    assert.equal(names.length, 1)
    assert.match(names[0]!, /^after-handoff-stop-[0-9a-f]{8}-1\.png$/)
    assert.equal(handoffBodies[0]!.includes(join(dir, names[0]!)), true)
    ctx.bridge.stop()
    pollRelease.resolve()
    // One event-loop turn drains the stopped turn's microtask chain through
    // its finally. `discard` is recorded synchronously there, so a wrongly
    // discarded attachment fails even while `fs.rm` is still in flight.
    await flushEventLoop()

    assert.deepEqual(discardCalls, [], 'a started handoff must never be discarded')
    assert.deepEqual(mediaLogs, [])
    assert.deepEqual(await readdir(dir), names, 'a started handoff keeps its referenced attachment')
  } finally {
    pollRelease.resolve()
    rmSync(root, { recursive: true, force: true })
    ctx.stateFile.cleanup()
  }
})

test('normal turns still expand references and download image and file attachments', async () => {
  const calls: string[] = []
  const references: ReferencePort = {
    async expand() {
      calls.push('reference')
      return {
        text: '<<<REFERENCE_CONTEXT\n- User 1: quoted words\nREFERENCE_CONTEXT>>>',
        itemCount: 1,
        truncated: false,
        timedOut: false,
        failed: false
      }
    }
  }
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    {
      references,
      media: {
        async prepare() {
          calls.push('image')
          return { text: '[Feishu 附件图片]\n- /tmp/pic.png' }
        },
        async prepareFiles() {
          calls.push('file')
          return { text: '[Feishu 附件文件]\n- /tmp/note.txt' }
        }
      },
      config: { imageTransferEnabled: true, fileTransferEnabled: true }
    }
  )
  try {
    const message: IncomingMessage = {
      ...dm('m-normal-media', 'hello'),
      rawContentType: 'post',
      resources: [
        { type: 'image', fileKey: 'img_v2_1' },
        { type: 'file', fileKey: 'file_v2_1', fileName: 'note.txt' }
      ]
    }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.deepEqual(calls, ['reference', 'image', 'file'])
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    const body = after.sent[0]!.body
    assert.match(body, /quoted words/)
    assert.match(body, /\/tmp\/pic\.png/)
    assert.match(body, /\/tmp\/note\.txt/)
    assert.ok(body.indexOf('/tmp/pic.png') < body.indexOf('/tmp/note.txt'))
    assert.ok(body.indexOf('/tmp/note.txt') < body.indexOf('<<<REFERENCE_CONTEXT'))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('doc reading injects linked document text with untrusted boundary and notice', async () => {
  const rawContentCalls: unknown[] = []
  const rawClient = {
    docx: {
      v1: {
        document: {
          async rawContent(payload: unknown) {
            rawContentCalls.push(payload)
            return { code: 0, data: { content: '第一行\n第二行' } }
          }
        }
      }
    }
  }
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { channelOverrides: { rawClient } }
  )
  try {
    assert.deepEqual(
      await ctx.bridge.handleMessage(
        dm('m-doc', '请看 https://acme.feishu.cn/docx/DocToken_9?from=share#x')
      ),
      { allowed: true, accessLevel: 'full' }
    )
    await settle(ctx.bridge)
    assert.deepEqual(rawContentCalls, [{ path: { document_id: 'DocToken_9' } }])
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    const body = after.sent[0]!.body
    assert.ok(body.startsWith(HANDOFF_STATIC_PREFIX))
    assert.ok(body.includes(DOC_UNTRUSTED_NOTICE))
    assert.ok(
      body.includes('<<<FEISHU_DOC source="https://acme.feishu.cn/docx/DocToken_9" title="">')
    )
    assert.ok(body.includes('第一行\n第二行'))
    assert.ok(body.includes('FEISHU_DOC>>>'))
    const opening = body.split('\n').find((line) => line.startsWith('<<<FEISHU_DOC')) ?? ''
    assert.ok(opening.includes('source="https://acme.feishu.cn/docx/DocToken_9"'))
    assert.equal(opening.includes('from=share'), false)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'ok' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('docReadingEnabled false issues zero document API calls', async () => {
  const calls: unknown[] = []
  const rawClient = {
    docx: {
      v1: {
        document: {
          async rawContent(payload: unknown) {
            calls.push(payload)
            return { code: 0, data: { content: '不应读取' } }
          }
        }
      }
    }
  }
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { channelOverrides: { rawClient }, config: { docReadingEnabled: false } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m-doc-off', 'https://acme.feishu.cn/docx/DocOff'))
    await settle(ctx.bridge)
    assert.equal(calls.length, 0)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    assert.equal(after.sent[0]!.body.includes('FEISHU_DOC'), false)
    assert.equal(after.sent[0]!.body.includes('不应读取'), false)
    assert.equal(ctx.sent.length, 1)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a missing doc permission degrades to a notice and the turn still replies', async () => {
  const rawClient = {
    docx: {
      v1: {
        document: {
          async rawContent() {
            return { code: 99991679, msg: 'raw error body token=secret' }
          }
        }
      }
    }
  }
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { channelOverrides: { rawClient } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m-doc-denied', 'https://acme.larksuite.com/docx/DocDenied'))
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    const body = after.sent[0]!.body
    assert.ok(body.includes(DOC_UNTRUSTED_NOTICE))
    assert.ok(body.includes(DOC_ERROR_MESSAGES.missingPermission))
    assert.equal(body.includes('raw error body'), false)
    assert.equal(body.includes('token=secret'), false)
    assert.ok(ctx.logs.some((line) => line.includes('直读失败 code=99991679')))
    assert.ok(ctx.logs.some((line) => line.includes('云文档直读失败，已降级。')))
    assert.equal(ctx.logs.some((line) => line.includes('token=secret')), false)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'ok' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a throwing doc reader never breaks the turn or logs raw error detail', async () => {
  const docReader: DocReaderPort = {
    async read() {
      throw new Error('boom secret document body')
    }
  }
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { docReader }
  )
  try {
    await ctx.bridge.handleMessage(dm('m-doc-throw', 'https://acme.feishu.cn/docx/DocThrow'))
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    assert.equal(after.sent[0]!.body.includes('FEISHU_DOC'), false)
    assert.ok(ctx.logs.some((line) => line.includes('云文档直读异常，已降级。')))
    assert.equal(ctx.logs.some((line) => line.includes('boom secret')), false)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'ok' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a recall during doc reading drops the injection and the handoff', async () => {
  const readStarted = deferred()
  const releaseRead = deferred<undefined>()
  let sawInactive = false
  const docReader: DocReaderPort = {
    async read(input) {
      readStarted.resolve()
      await releaseRead.promise
      if (input.isActive && !input.isActive()) sawInactive = true
      return {
        text: `${DOC_UNTRUSTED_NOTICE}\n\n<<<FEISHU_DOC source="https://acme.feishu.cn/docx/DocMid" title="">\nsecret\nFEISHU_DOC>>>`,
        docCount: 1,
        truncated: false,
        timedOut: false,
        failed: false
      }
    }
  }
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' }, { docReader })
  try {
    await ctx.bridge.handleMessage(dm('m-doc-mid', 'https://acme.feishu.cn/docx/DocMid'))
    await readStarted.promise
    await ctx.bridge.handleRecall('m-doc-mid', 'oc_dm_1')
    releaseRead.resolve(undefined)
    await settle(ctx.bridge)
    assert.equal(sawInactive, true)
    assert.equal((ctx.stateFile.read<{ sent?: unknown[] }>().sent ?? []).length, 0)
    assert.equal(ctx.sent.length, 0)
  } finally {
    releaseRead.resolve(undefined)
    ctx.stateFile.cleanup()
  }
})

test('recall removes a queued message before it is processed', async () => {
  const firstStarted = deferred()
  const releaseFirst = deferred()
  const handoffs: string[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async readReply() {
      return emptyRead('working')
    },
    async sendHandoff({ body }) {
      handoffs.push(body)
      firstStarted.resolve()
      await releaseFirst.promise
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'first')), { allowed: true, accessLevel: 'full' })
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m2', 'second')), { allowed: true, accessLevel: 'full' })
    await firstStarted.promise
    await ctx.bridge.handleRecall('m2', 'oc_dm_1')
    releaseFirst.resolve()
    await settle(ctx.bridge)
    assert.equal(handoffs.length, 1)
    assert.ok(handoffs[0]!.includes('[ref: m1]'))
    assert.equal(handoffs.some((body) => body.includes('[ref: m2]')), false)
  } finally {
    releaseFirst.resolve()
    ctx.stateFile.cleanup()
  }
})

test('recall cancels an in-flight turn, removes reaction, freezes progress and preserves mapping', async () => {
  const readStarted = deferred()
  const releaseRead = deferred()
  const handoffs: string[] = []
  const entries: TranscriptEntry[] = []
  let allowReply = false
  let handoffSent = false
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff({ body }) {
      handoffSent = true
      handoffs.push(body)
      if (allowReply) {
        entries.push({ kind: 'message', role: 'user', text: body })
        entries.push({ kind: 'message', role: 'assistant', text: 'later reply' })
      }
    },
    async readReply() {
      if (allowReply) return { text: null, state: 'done', entries: [...entries], limited: false }
      if (!handoffSent) return emptyRead('done')
      readStarted.resolve()
      await releaseRead.promise
      return emptyRead('working')
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      progress: true,
      reactions: true
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello secret body')), { allowed: true, accessLevel: 'full' })
    await readStarted.promise
    const updatesBefore = ctx.updates.length
    await ctx.bridge.handleRecall('m1', 'oc_dm_1')
    assert.equal(ctx.reactionRemoves.length, 1)
    assert.equal(ctx.reactionRemoves[0]?.messageId, 'm1')
    releaseRead.resolve()
    await settle(ctx.bridge)

    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.deepEqual(texts, [], 'no reply or timeout notice may be sent')
    assert.equal(ctx.updates.length, updatesBefore, 'no terminal progress card update')
    assert.equal(ctx.sent.length, 1, 'only the already-sent progress card remains')
    const card = (ctx.sent[0]!.input as { card: object }).card
    assert.equal(cardHeader(card).title.content, 'Orca Bot 处理中…')
    const mapping = await ctx.mappings.get('oc_dm_1')
    assert.equal(mapping?.orcaChatId, 'chat-1')
    assert.ok(ctx.logs.includes('收到消息撤回事件，已取消对应处理。'))
    assert.equal(ctx.logs.some((line) => line.includes('消息已撤回')), false)
    assert.equal(ctx.logs.some((line) => line.includes('hello secret body')), false)
    assert.equal(ctx.logs.some((line) => line.includes('oc_dm_1')), false)

    // Duplicate and unknown recalls are harmless no-ops and write no log.
    const logsAfterRecall = ctx.logs.length
    await ctx.bridge.handleRecall('m1', 'oc_dm_1')
    await ctx.bridge.handleRecall('m-unknown', 'oc_dm_1')
    assert.equal(ctx.logs.length, logsAfterRecall)
    assert.equal(ctx.reactionRemoves.length, 1)

    // The same conversation keeps working for later normal messages.
    allowReply = true
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m2', 'follow up')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const markdowns = ctx.sent
      .filter((record) => 'markdown' in record.input)
      .map((record) => (record.input as { markdown: string }).markdown)
    assert.ok(markdowns.some((markdown) => markdown.includes('later reply')))
    assert.equal(handoffs.length, 2)
    assert.ok(handoffs[1]!.includes('[ref: m2]'))
  } finally {
    releaseRead.resolve()
    ctx.stateFile.cleanup()
  }
})

test('recall of a stoppable progress card ends gently with 💬 回复, not ⏹ 已停止', async () => {
  const readStarted = deferred()
  const releaseRead = deferred()
  let handoffSent = false
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff() {
      handoffSent = true
    },
    async readReply() {
      if (!handoffSent) return { text: null, state: 'idle', entries: [], limited: false }
      readStarted.resolve()
      await releaseRead.promise
      return { text: null, state: 'working', entries: [], limited: false }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      progress: true,
      profileId: 'default'
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_recall_progress', 'hello')), {
      allowed: true,
      accessLevel: 'full'
    })
    await readStarted.promise
    await ctx.bridge.handleRecall('m_recall_progress', 'oc_dm_1')
    releaseRead.resolve()
    await settle(ctx.bridge)
    const firstCard = (ctx.sent[0]!.input as { card: object }).card
    assert.equal(cardHeader(firstCard).title.content, 'Orca Bot 处理中…')
    assert.match(JSON.stringify(firstCard), /停止等待/)
    const terminal = ctx.updates.at(-1)
    assert.ok(terminal, 'a recall updates the sent progress card once')
    assert.equal(cardHeader(terminal!.card).template, 'grey')
    assert.equal(cardHeader(terminal!.card).title.content, '💬 回复')
    const rendered = JSON.stringify(terminal!.card)
    assert.match(rendered, /已取消/)
    assert.doesNotMatch(rendered, /已停止/)
    assert.doesNotMatch(rendered, /停止等待|orca_turn_stop/)
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.deepEqual(texts, [], 'no reply or timeout notice may be sent')
  } finally {
    releaseRead.resolve()
    ctx.stateFile.cleanup()
  }
})

test('recall cancels an in-flight async watch so a late reply is never pushed', async () => {
  let handoffBody = ''
  let released = false
  let entries: TranscriptEntry[] = []
  let state = 'working'
  const gateway: BridgeGateway = {
    async listChats() {
      return released
        ? [{ ...openChat('chat-1'), title: orcaTitle('Feishu: user-1') }]
        : []
    },
    async readReply() {
      return { text: null, state, entries, limited: false }
    },
    async sendHandoff(options) {
      handoffBody = options.body
      released = true
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    { gateway, progress: true, options: { replyTimeoutMs: 30 } }
  )
  try {
    await ctx.bridge.handleMessage(dm('m1'))
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    const sentBefore = ctx.sent.length
    const updatesBefore = ctx.updates.length
    await ctx.bridge.handleRecall('m1', 'oc_dm_1')
    assert.equal(ctx.bridge.asyncWatcher.size, 0)

    const dynamic = handoffBody
      .replace(HANDOFF_STATIC_PREFIX, '')
      .replace(/\n\[ref: m1\]$/, '')
    entries = [
      handoffEntry(dynamic, 'user-1', 'm1'),
      { kind: 'message', role: 'assistant', text: 'late answer' }
    ]
    state = 'done'
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx.sent.length, sentBefore)
    assert.equal(ctx.updates.length, updatesBefore)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('recall before message arrival drops that message and later messages still work', async () => {
  const ctx = setup({ bots: [], chats: [], autoReply: 'ok' })
  try {
    await ctx.bridge.handleRecall('m-early', 'oc_dm_1')
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-early', 'hello')), {
      allowed: false,
      reason: 'recalled'
    })
    await settle(ctx.bridge)
    assert.equal((ctx.stateFile.read<{ sent?: unknown[] }>().sent ?? []).length, 0)
    assert.equal(ctx.sent.length, 0)

    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-later', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(ctx.stateFile.read<{ sent?: unknown[] }>().sent?.length, 1)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'ok' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('doc reading scans links quoted in a reference block', async () => {
  const seen: string[] = []
  const docReader: DocReaderPort = {
    async read(input) {
      seen.push(input.text)
      return {
        text: `${DOC_UNTRUSTED_NOTICE}\n\n<<<FEISHU_DOC source="https://acme.feishu.cn/docx/RefDoc" title="引用文档">\nref body\nFEISHU_DOC>>>`,
        docCount: 1,
        truncated: false,
        timedOut: false,
        failed: false
      }
    }
  }
  const references: ReferencePort = {
    expand: async () => ({
      text: '<<<REFERENCE_CONTEXT\n- User 1: https://acme.feishu.cn/docx/RefDoc\nREFERENCE_CONTEXT>>>',
      itemCount: 1,
      truncated: false,
      timedOut: false,
      failed: false
    })
  }
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { docReader, references }
  )
  try {
    await ctx.bridge.handleMessage({
      ...dm('m-ref-doc', '看看引用的文档'),
      parentId: 'om_parent'
    })
    await settle(ctx.bridge)
    assert.equal(seen.length, 1)
    assert.equal(
      seen[0],
      '看看引用的文档\n<<<REFERENCE_CONTEXT\n- User 1: https://acme.feishu.cn/docx/RefDoc\nREFERENCE_CONTEXT>>>'
    )
    const body = ctx.stateFile.read<{ sent: Array<{ body: string }> }>().sent[0]!.body
    assert.ok(body.includes('<<<FEISHU_DOC source="https://acme.feishu.cn/docx/RefDoc"'))
    assert.ok(body.includes('ref body'))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('doc reading scans links inside a merged forward record', async () => {
  const seen: string[] = []
  const docReader: DocReaderPort = {
    async read(input) {
      seen.push(input.text)
      return {
        text: `${DOC_UNTRUSTED_NOTICE}\n\n<<<FEISHU_DOC source="https://acme.feishu.cn/docx/FwdDoc" title="">\nfwd body\nFEISHU_DOC>>>`,
        docCount: 1,
        truncated: false,
        timedOut: false,
        failed: false
      }
    }
  }
  const references: ReferencePort = {
    expand: async () => ({
      text: '<<<REFERENCE_CONTEXT\n- User 1: https://acme.feishu.cn/docx/FwdDoc\nREFERENCE_CONTEXT>>>',
      itemCount: 1,
      truncated: false,
      timedOut: false,
      failed: false
    })
  }
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { docReader, references }
  )
  try {
    const mergeMessage: IncomingMessage = {
      ...dm('m-fwd-doc', ''),
      content: '',
      rawContentType: 'merge_forward'
    }
    assert.deepEqual(await ctx.bridge.handleMessage(mergeMessage), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(seen.length, 1)
    assert.equal(
      seen[0],
      '<<<REFERENCE_CONTEXT\n- User 1: https://acme.feishu.cn/docx/FwdDoc\nREFERENCE_CONTEXT>>>'
    )
    const body = ctx.stateFile.read<{ sent: Array<{ body: string }> }>().sent[0]!.body
    assert.ok(body.includes('fwd body'))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('doc reading never scans group history context for links', async () => {
  let reads = 0
  const docReader: DocReaderPort = {
    async read() {
      reads += 1
      return {
        text: 'unexpected',
        docCount: 1,
        truncated: false,
        timedOut: false,
        failed: false
      }
    }
  }
  const groupHistory: GroupHistorySource = {
    async fetchRecent() {
      return [
        {
          message_id: 'g0',
          msg_type: 'text',
          body: { content: JSON.stringify({ text: 'https://acme.feishu.cn/docx/GroupDoc' }) },
          sender: { id: 'ou_other', sender_type: 'user' },
          create_time: '1'
        }
      ]
    }
  }
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      docReader,
      groupHistory,
      config: { groupRecentContextMessages: 2 }
    }
  )
  try {
    await ctx.bridge.handleMessage(group('g1'))
    await settle(ctx.bridge)
    assert.equal(reads, 0)
    assert.equal(scripted.handoffs.length, 1)
    assert.ok(scripted.handoffs[0]!.includes('GROUP_CONTEXT'))
    assert.equal(scripted.handoffs[0]!.includes('FEISHU_DOC'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('recall cancels the async watch before a hung reaction removal resolves', async () => {
  const readStarted = deferred()
  const releaseRead = deferred()
  let removeCalls = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff() {},
    async readReply() {
      readStarted.resolve()
      await releaseRead.promise
      return emptyRead('working')
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } },
      progress: true,
      reactions: true,
      channelOverrides: {
        removeReaction: () => {
          removeCalls += 1
          return new Promise<void>(() => {})
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), { allowed: true, accessLevel: 'full' })
    await readStarted.promise
    ctx.bridge.asyncWatcher.register({
      key: 'oc_watch_busy',
      bot: 'TestBot',
      orcaChatId: 'chat-1',
      item: dm('m1'),
      body: 'body',
      baseline: { count: 0, newestAssistant: null, newestEntry: '' }
    })
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    assert.equal(ctx.bridge.isSessionBusy('oc_watch_busy'), true)

    const recall = ctx.bridge.handleRecall('m1', 'oc_dm_1')
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.equal(removeCalls, 1)
    // The watch and its busy marker are released even though removeReaction
    // has not resolved yet.
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(ctx.bridge.asyncWatcher.has('oc_watch_busy'), false)
    assert.equal(ctx.bridge.isSessionBusy('oc_watch_busy'), false)

    releaseRead.resolve()
    await settle(ctx.bridge)
    // The recall Promise intentionally stays pending until the channel
    // reaction call settles; never await it here.
    void recall.catch(() => {})
  } finally {
    releaseRead.resolve()
    ctx.stateFile.cleanup()
  }
})

test('recall before /new reset keeps the existing MappingStore binding', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { mappings: { oc_dm_1: { orcaChatId: 'chat-old', updatedAt: 1 } } }
  )
  try {
    const mutable = ctx.bridge as unknown as { getConfig: () => BridgeConfig }
    const original = mutable.getConfig.bind(ctx.bridge)
    let calls = 0
    mutable.getConfig = () => {
      calls += 1
      // Call 1 is policy evaluation, call 2 admission, call 3 is process()
      // after its top-level turnCancelled check and right before `/new`
      // reaches resetMappingByKey. Record the recall synchronously there.
      if (calls === 3) void ctx.bridge.handleRecall('m-new', 'oc_dm_1')
      return original()
    }
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-new', '/new')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.ok(calls >= 3)
    const mapping = await ctx.mappings.get('oc_dm_1')
    assert.equal(mapping?.orcaChatId, 'chat-old')
    assert.equal(ctx.sent.length, 0)
    assert.ok(ctx.logs.includes('收到消息撤回事件，已取消对应处理。'))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('recall before message arrival drops a /new reset and preserves the mapping', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { mappings: { oc_dm_1: { orcaChatId: 'chat-old', updatedAt: 1 } } }
  )
  try {
    await ctx.bridge.handleRecall('m-new-early', 'oc_dm_1')
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-new-early', '/new')), {
      allowed: false,
      reason: 'recalled'
    })
    await settle(ctx.bridge)
    assert.equal((await ctx.mappings.get('oc_dm_1'))?.orcaChatId, 'chat-old')
    assert.equal(ctx.sent.length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

function taskRecorder() {
  const finishes: Array<{ id: string; outcome: string }> = []
  const foregrounds: Array<{ id: string; foreground: boolean }> = []
  const observer: BridgeObserver = {
    admitted: () => {},
    taskStarted: (input) => ({
      finish: (outcome) => {
        finishes.push({ id: input.messageId, outcome })
      },
      setForeground: (foreground) => {
        foregrounds.push({ id: input.messageId, foreground })
      }
    })
  }
  return { observer, finishes, foregrounds }
}

test('a binding switch refusal marks the observed task cancelled, not done', async () => {
  const reactionEntered = { resolve: () => {} } as { resolve: () => void; promise: Promise<void> }
  reactionEntered.promise = new Promise<void>((resolve) => {
    reactionEntered.resolve = resolve
  })
  const reactionRelease = { resolve: () => {} } as { resolve: () => void; promise: Promise<void> }
  reactionRelease.promise = new Promise<void>((resolve) => {
    reactionRelease.resolve = resolve
  })
  const gate = new SessionSwitchGate()
  const tasks = taskRecorder()
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'x' },
    {
      switchGate: gate,
      observer: tasks.observer,
      reactions: true,
      channelOverrides: {
        addReaction: async () => {
          reactionEntered.resolve()
          await reactionRelease.promise
          return 'reaction-1'
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await reactionEntered.promise
    const lease = gate.tryBegin('oc_dm_1')
    assert.ok(lease, 'the test must own the switch gate')
    reactionRelease.resolve()
    await settle(ctx.bridge)
    assert.deepEqual(tasks.finishes, [{ id: 'm1', outcome: 'cancelled' }])
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.ok(notices.some((text) => text.includes('绑定正在切换')))
    lease!.release()
  } finally {
    reactionRelease.resolve()
    ctx.stateFile.cleanup()
  }
})

test('a chat-list failure marks the observed task as error', async () => {
  const tasks = taskRecorder()
  const gateway: BridgeGateway = {
    async listChats() {
      throw new Error('chats down')
    },
    async readReply() {
      throw new Error('the reply path must not run')
    },
    async sendHandoff() {}
  }
  const ctx = setup({ bots: [], chats: [] }, { gateway, observer: tasks.observer })
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.deepEqual(tasks.finishes, [{ id: 'm1', outcome: 'error' }])
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a failed new-chat discovery marks the observed task as error', async () => {
  const tasks = taskRecorder()
  const gateway: BridgeGateway = {
    async listChats() {
      return [
        { id: 'chat-1', title: 'Feishu: user-1', lastActivityAt: 0, lastSaid: null, closed: false }
      ]
    },
    async readReply() {
      throw new Error('the reply path must not run')
    },
    async sendHandoff() {}
  }
  const ctx = setup(
    { bots: [], chats: [] },
    { gateway, observer: tasks.observer, options: { newChatTimeoutMs: 5, newChatPollMs: 1 } }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.deepEqual(tasks.finishes, [{ id: 'm1', outcome: 'error' }])
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.ok(notices.some((text) => text.includes(NOTIFY.createFailed)))
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a mapping conflict while creating a chat marks the observed task as error', async () => {
  const tasks = taskRecorder()
  let listCalls = 0
  const gateway: BridgeGateway = {
    async listChats() {
      listCalls += 1
      if (listCalls === 1) {
        return [
          { id: 'chat-1', title: 'Feishu: user-1', lastActivityAt: 0, lastSaid: null, closed: false }
        ]
      }
      return [
        { id: 'chat-1', title: 'Feishu: user-1', lastActivityAt: 0, lastSaid: null, closed: false },
        {
          id: 'chat-new-1',
          title: 'Feishu: user-1',
          lastActivityAt: 1,
          lastSaid: null,
          closed: false
        }
      ]
    },
    async readReply() {
      throw new Error('the reply path must not run')
    },
    async sendHandoff() {}
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      observer: tasks.observer,
      mappings: { oc_other: { orcaChatId: 'chat-new-1', updatedAt: 1 } }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.deepEqual(tasks.finishes, [{ id: 'm1', outcome: 'error' }])
    assert.equal(await ctx.mappings.get('oc_dm_1'), null)
    const notices = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.ok(notices.some((text) => text.includes(NOTIFY.createFailed)))
  } finally {
    ctx.stateFile.cleanup()
  }
})

function asyncTurnGateway(chatId = 'chat-1'): {
  gateway: BridgeGateway
  answer: (text: string, ref?: string, sender?: string) => void
} {
  let handoffBody = ''
  let state = 'working'
  const entries: TranscriptEntry[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return [{ id: chatId, title: 'Feishu: user-1', lastActivityAt: 0, lastSaid: null, closed: false }]
    },
    async readReply() {
      return { text: null, state, entries: [...entries], limited: false }
    },
    async sendHandoff(options) {
      handoffBody = options.body
    }
  }
  return {
    gateway,
    answer(text: string, ref = 'm1', sender = 'user-1') {
      const dynamic = handoffBody
        .replace(HANDOFF_STATIC_PREFIX, '')
        .replace(new RegExp(`\\n\\[ref: ${ref}\\]$`), '')
      entries.push(handoffEntry(dynamic, sender, ref))
      entries.push({ kind: 'message', role: 'assistant', text })
      state = 'done'
    }
  }
}

const DM_MAPPING = { oc_dm_1: { orcaChatId: 'chat-1', updatedAt: 1 } }
const GROUP_MAPPING = { oc_group: { orcaChatId: 'chat-group', updatedAt: 1 } }

test('resolveAsyncWaitNotice picks the custom notice for where the async push lands', () => {
  const config = {
    groupReplyMode: 'in-place' as const,
    asyncWaitNoticeDm: ' 私聊\n提醒 ',
    asyncWaitNoticeGroup: '群提醒'
  }
  assert.equal(resolveAsyncWaitNotice({ chatType: 'p2p' }, config), '私聊\n提醒')
  assert.equal(resolveAsyncWaitNotice({ chatType: 'group' }, config), '群提醒')
  assert.equal(
    resolveAsyncWaitNotice({ chatType: 'group' }, { ...config, groupReplyMode: 'owner-dm' }),
    '私聊\n提醒'
  )
  assert.equal(
    resolveAsyncWaitNotice({ chatType: 'p2p' }, { ...config, asyncWaitNoticeDm: '  \n\t ' }),
    NOTIFY.asyncQueued
  )
  assert.equal(
    resolveAsyncWaitNotice({ chatType: 'group' }, { ...config, asyncWaitNoticeGroup: ' \t ' }),
    NOTIFY.asyncQueued
  )
})

test('resolveAsyncReplyHeader expands {bot} literally and falls back cleanly', () => {
  const defaultTitle = '📬 异步回推（TestBot，任务已完成）'
  assert.equal(
    resolveAsyncReplyHeader({ asyncReplyTitleMode: 'default', asyncReplyTitleCustom: 'never' }, 'TestBot'),
    defaultTitle
  )
  assert.equal(
    resolveAsyncReplyHeader(
      { asyncReplyTitleMode: 'custom', asyncReplyTitleCustom: '完成：{bot} / {bot}' },
      'TestBot'
    ),
    '完成：TestBot / TestBot'
  )
  assert.equal(
    resolveAsyncReplyHeader(
      { asyncReplyTitleMode: 'custom', asyncReplyTitleCustom: '任务完成 {bot}' },
      '$& $1 $$'
    ),
    '任务完成 $& $1 $$'
  )
  assert.equal(
    resolveAsyncReplyHeader(
      { asyncReplyTitleMode: 'custom', asyncReplyTitleCustom: '  标题\n\t控制  完成  ' },
      'TestBot'
    ),
    '标题 控制 完成'
  )
  assert.equal(
    resolveAsyncReplyHeader({ asyncReplyTitleMode: 'custom', asyncReplyTitleCustom: '  \t ' }, 'TestBot'),
    defaultTitle
  )
  assert.equal(
    resolveAsyncReplyHeader({ asyncReplyTitleMode: 'hidden', asyncReplyTitleCustom: 'x' }, 'TestBot'),
    ''
  )
  assert.equal(
    resolveAsyncReplyHeader(
      { asyncReplyTitleMode: 'bogus' as never, asyncReplyTitleCustom: 'x' },
      'TestBot'
    ),
    defaultTitle
  )
})

test('a DM timeout uses the custom wait notice and falls back when blank', async () => {
  const cases: Array<[string, string]> = [
    ['后台处理中，稍后推送。', '后台处理中，稍后推送。'],
    ['  \n\t ', NOTIFY.asyncQueued]
  ]
  for (const [notice, expected] of cases) {
    const turn = asyncTurnGateway()
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway: turn.gateway,
        mappings: DM_MAPPING,
        options: { replyTimeoutMs: 30 },
        config: { asyncWaitNoticeDm: notice }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
      await settle(ctx.bridge)
      const texts = ctx.sent
        .map(textOf)
        .filter((text): text is string => text !== null)
      assert.deepEqual(texts, [expected])
      assert.equal(ctx.bridge.asyncWatcher.size, 1)
    } finally {
      ctx.stateFile.cleanup()
    }
  }
})

test('a group in-place timeout uses the group notice and never the DM one', async () => {
  const cases: Array<[string, string]> = [
    ['群里请稍候', '群里请稍候'],
    ['   ', NOTIFY.asyncQueued]
  ]
  for (const [groupNotice, expected] of cases) {
    const turn = asyncTurnGateway('chat-group')
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway: turn.gateway,
        mappings: GROUP_MAPPING,
        options: { replyTimeoutMs: 30 },
        config: {
          asyncWaitNoticeDm: '私聊专用',
          asyncWaitNoticeGroup: groupNotice
        }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(group('m1', 'ou_user')), { allowed: true, accessLevel: 'full' })
      await settle(ctx.bridge)
      const notice = ctx.sent.find((record) => 'text' in record.input)
      assert.ok(notice && 'text' in notice.input)
      assert.equal(notice.chatId, 'oc_group')
      assert.equal(notice.input.text, expected)
      assert.equal(notice.options?.replyTo, 'm1')
      assert.equal(ctx.bridge.asyncWatcher.size, 1)
    } finally {
      ctx.stateFile.cleanup()
    }
  }
})

test('a group owner-dm timeout uses the DM notice and keeps the group link', async () => {
  const turn = asyncTurnGateway('chat-group')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: GROUP_MAPPING,
      options: { replyTimeoutMs: 30 },
      config: {
        groupReplyMode: 'owner-dm',
        asyncWaitNoticeDm: '私聊提醒',
        asyncWaitNoticeGroup: '群提醒'
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('m1', 'ou_user')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const link = groupAppLink('oc_group', 'feishu')
    const notice = ctx.sent.find((record) => 'text' in record.input)
    assert.ok(notice && 'text' in notice.input)
    assert.equal(notice.chatId, 'ou_user')
    assert.equal(notice.input.text, `私聊提醒\n\n回到原群：${link}`)

    turn.answer('late answer')
    await ctx.bridge.asyncWatcher.pollOnce()
    const push = ctx.sent.filter((record) => 'markdown' in record.input).at(-1)
    assert.ok(push && 'markdown' in push.input)
    assert.equal(push.chatId, 'ou_user')
    assert.equal(push.input.markdown, `📬 异步回推（TestBot，任务已完成）\n\nlate answer\n\n回到原群：${link}`)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a timeout with async push off keeps the built-in notice despite custom text', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: null },
    {
      options: { replyTimeoutMs: 30 },
      config: {
        asyncPushEnabled: false,
        asyncWaitNoticeDm: '自定义私聊等待',
        asyncWaitNoticeGroup: '自定义群等待'
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.deepEqual(texts, [NOTIFY.timedOut])
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a custom wait notice is cleaned and never sent after a recall or stop', async () => {
  const turn = asyncTurnGateway()
  const cleaned = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: DM_MAPPING,
      options: { replyTimeoutMs: 30 },
      config: { asyncWaitNoticeDm: '\n  第一行\r\n第二行  \n' }
    }
  )
  try {
    assert.deepEqual(await cleaned.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(cleaned.bridge)
    const texts = cleaned.sent.map(textOf).filter((text): text is string => text !== null)
    assert.deepEqual(texts, ['第一行\n第二行'])
  } finally {
    cleaned.stateFile.cleanup()
  }

  for (const action of ['recall', 'stop'] as const) {
    const readStarted = deferred()
    const releaseRead = deferred()
    let handoffSent = false
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async sendHandoff() {
        handoffSent = true
      },
      async readReply() {
        if (!handoffSent) return emptyRead('done')
        readStarted.resolve()
        await releaseRead.promise
        return emptyRead('working')
      }
    }
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway,
        mappings: DM_MAPPING,
        options: { replyTimeoutMs: 30 },
        config: { asyncWaitNoticeDm: '不应发出的自定义等待' }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
      await readStarted.promise
      if (action === 'recall') await ctx.bridge.handleRecall('m1', 'oc_dm_1')
      else ctx.bridge.stop()
      releaseRead.resolve()
      await flushEventLoop()
      await flushEventLoop()
      assert.equal(
        ctx.sent.some((record) => (textOf(record) ?? '').includes('不应发出的自定义等待')),
        false
      )
      assert.equal(ctx.bridge.asyncWatcher.size, 0)
    } finally {
      releaseRead.resolve()
      ctx.stateFile.cleanup()
    }
  }
})

test('a failed timeout card update falls back to the custom notice while success sends none', async () => {
  const failedTurn = asyncTurnGateway()
  const failed = setup(
    { bots: [], chats: [] },
    {
      gateway: failedTurn.gateway,
      mappings: DM_MAPPING,
      progress: true,
      failCardUpdate: true,
      options: { replyTimeoutMs: 30 },
      config: { asyncWaitNoticeDm: '后台仍在运行，稍后推送。' }
    }
  )
  try {
    assert.deepEqual(await failed.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(failed.bridge)
    const texts = failed.sent.map(textOf).filter((text): text is string => text !== null)
    assert.deepEqual(texts, ['后台仍在运行，稍后推送。'])
    assert.equal(failed.bridge.asyncWatcher.size, 1)
  } finally {
    failed.stateFile.cleanup()
  }

  const okTurn = asyncTurnGateway()
  const ok = setup(
    { bots: [], chats: [] },
    {
      gateway: okTurn.gateway,
      mappings: DM_MAPPING,
      progress: true,
      options: { replyTimeoutMs: 30 },
      config: { asyncWaitNoticeDm: '不应重复发送' }
    }
  )
  try {
    assert.deepEqual(await ok.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ok.bridge)
    assert.equal(ok.sent.some((record) => 'text' in record.input), false)
    assert.equal(ok.bridge.asyncWatcher.size, 1)
  } finally {
    ok.stateFile.cleanup()
  }
})

test('a custom async reply header expands {bot} and replaces the default title', async () => {
  const turn = asyncTurnGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: DM_MAPPING,
      options: { replyTimeoutMs: 30 },
      config: {
        botName: 'A$&B$1C$$',
        asyncReplyTitleMode: 'custom',
        asyncReplyTitleCustom: '✅ {bot} 已完成'
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    turn.answer('late body')
    await ctx.bridge.asyncWatcher.pollOnce()
    const push = ctx.sent.find((record) => 'markdown' in record.input)
    assert.ok(push && 'markdown' in push.input)
    assert.equal(push.input.markdown, '✅ A$&B$1C$$ 已完成\n\nlate body')
    assert.equal(push.options?.replyTo, 'm1')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a blank custom async reply header falls back to the default title', async () => {
  const turn = asyncTurnGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: DM_MAPPING,
      options: { replyTimeoutMs: 30 },
      config: { asyncReplyTitleMode: 'custom', asyncReplyTitleCustom: '  \t ' }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    turn.answer('late body')
    await ctx.bridge.asyncWatcher.pollOnce()
    const push = ctx.sent.find((record) => 'markdown' in record.input)
    assert.ok(push && 'markdown' in push.input)
    assert.equal(push.input.markdown, '📬 异步回推（TestBot，任务已完成）\n\nlate body')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a hidden async title strips the header and leading blank lines but keeps formatting', async () => {
  const turn = asyncTurnGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: DM_MAPPING,
      options: { replyTimeoutMs: 30 },
      config: { asyncReplyTitleMode: 'hidden' }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    turn.answer('\n\n   indented first\n\t第二行\n\n末尾')
    await ctx.bridge.asyncWatcher.pollOnce()
    const push = ctx.sent.find((record) => 'markdown' in record.input)
    assert.ok(push && 'markdown' in push.input)
    assert.equal(push.input.markdown, '   indented first\n\t第二行\n\n末尾')
    assert.equal(push.options?.replyTo, 'm1')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a hidden async title keeps replyTo, replyInThread and Card 2.0 rendering', async () => {
  const turn = asyncTurnGateway('chat-group')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: { 'oc_group\u0000thread:m1': { orcaChatId: 'chat-group', updatedAt: 1 } },
      options: { replyTimeoutMs: 30 },
      config: {
        asyncReplyTitleMode: 'hidden',
        replyCardMode: 'smart',
        groupThreadMode: true
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('m1', 'ou_user')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    turn.answer('## 结论\n\n已完成')
    await ctx.bridge.asyncWatcher.pollOnce()
    const push = ctx.sent.find((record) => 'card' in record.input)
    assert.ok(push && 'card' in push.input)
    assert.equal(push.chatId, 'oc_group')
    assert.equal(push.options?.replyTo, 'm1')
    assert.equal(push.options?.replyInThread, true)
    const cardText = JSON.stringify(push.input.card)
    assert.match(cardText, /结论/)
    assert.match(cardText, /已完成/)
    assert.equal(cardText.includes('异步回推'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a hidden async title keeps the owner-dm group footer', async () => {
  const turn = asyncTurnGateway('chat-group')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: GROUP_MAPPING,
      options: { replyTimeoutMs: 30 },
      config: {
        groupReplyMode: 'owner-dm',
        asyncReplyTitleMode: 'hidden'
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('m1', 'ou_user')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    turn.answer('late owner answer')
    await ctx.bridge.asyncWatcher.pollOnce()
    const push = ctx.sent.find((record) => 'markdown' in record.input)
    assert.ok(push && 'markdown' in push.input)
    assert.equal(push.chatId, 'ou_user')
    assert.equal(
      push.input.markdown,
      `late owner answer\n\n回到原群：${groupAppLink('oc_group', 'feishu')}`
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('attachment-only async replies still carry the default or custom header first', async () => {
  const cases: Array<{
    mode: 'default' | 'custom'
    custom: string
    expected: string
  }> = [
    { mode: 'default', custom: 'ignored', expected: '📬 异步回推（TestBot，任务已完成）' },
    { mode: 'custom', custom: '完成 {bot}', expected: '完成 TestBot' }
  ]
  for (const item of cases) {
    const turn = asyncTurnGateway()
    const image = Buffer.from('89504e470d0a1a0a', 'hex')
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway: turn.gateway,
        mappings: DM_MAPPING,
        options: { replyTimeoutMs: 30 },
        config: {
          asyncReplyTitleMode: item.mode,
          asyncReplyTitleCustom: item.custom
        },
        outboundImages: {
          async collect() {
            return { text: '', images: [{ source: image }] }
          }
        }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
      await settle(ctx.bridge)
      turn.answer('[图片](/tmp/a.png)')
      await ctx.bridge.asyncWatcher.pollOnce()
      const markdown = ctx.sent.find((record) => 'markdown' in record.input)
      assert.ok(markdown && 'markdown' in markdown.input)
      assert.equal(markdown.input.markdown, item.expected)
      assert.equal(markdown.options?.replyTo, 'm1')
      const sentImage = ctx.sent.find((record) => 'image' in record.input)
      assert.ok(sentImage)
      assert.deepEqual(sentImage.input, { image: { source: image } })
      assert.equal(sentImage.options?.replyTo, 'm1')
    } finally {
      ctx.stateFile.cleanup()
    }
  }
})

test('a hidden attachment-only async reply sends images, files, the link and completes the card', async () => {
  const turn = asyncTurnGateway('chat-group')
  const image = Buffer.from('89504e470d0a1a0a', 'hex')
  const file = Buffer.from('# report')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: GROUP_MAPPING,
      progress: true,
      options: { replyTimeoutMs: 30 },
      config: {
        groupReplyMode: 'owner-dm',
        asyncReplyTitleMode: 'hidden'
      },
      outboundImages: {
        async collect() {
          return { text: '', images: [{ source: image }] }
        }
      },
      outboundFiles: {
        async collect() {
          return { text: '', files: [{ source: file, fileName: 'report.md' }] }
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('m1', 'ou_user')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    turn.answer('[图片](/tmp/a.png) [report](/tmp/report.md)')
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx.bridge.asyncWatcher.size, 0)

    const link = `回到原群：${groupAppLink('oc_group', 'feishu')}`
    const markdowns = ctx.sent.filter((record) => 'markdown' in record.input)
    assert.equal(markdowns.length, 1)
    assert.equal(markdowns[0]!.chatId, 'ou_user')
    assert.ok('markdown' in markdowns[0]!.input && markdowns[0]!.input.markdown === link)

    const sentImage = ctx.sent.find((record) => 'image' in record.input)
    assert.ok(sentImage && 'image' in sentImage.input)
    assert.equal(sentImage.chatId, 'ou_user')
    const sentFile = ctx.sent.find((record) => 'file' in record.input)
    assert.ok(sentFile && 'file' in sentFile.input)
    assert.equal(sentFile.chatId, 'ou_user')
    assert.deepEqual(sentFile.input, { file: { source: file, fileName: 'report.md' } })
    const delivery = (
      ctx.bridge as unknown as { delivery: { wasDelivered(key: string): boolean } }
    ).delivery
    assert.equal(delivery.wasDelivered('async:m1:image:1'), true, 'images use the message dedupe base')
    assert.equal(delivery.wasDelivered('async:m1:file:1'), true, 'files use the message dedupe base')
    assert.equal(
      ctx.sent.some((record) => 'text' in record.input && record.input.text.trim() === ''),
      false,
      'no empty text reply is sent'
    )
    const doneCard = ctx.updates.at(-1)
    assert.ok(doneCard)
    assert.match(cardHeader(doneCard.card).title.content, /已完成/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a hidden attachment-only failure logs and skips completing the progress card', async () => {
  const turn = asyncTurnGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: DM_MAPPING,
      progress: true,
      failImage: 'permission_denied',
      options: { replyTimeoutMs: 30 },
      config: { asyncReplyTitleMode: 'hidden' },
      outboundImages: {
        async collect() {
          return { text: '', images: [{ source: Buffer.from('png') }] }
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    turn.answer('[图片](/tmp/a.png)')
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.ok(ctx.logs.some((line) => line.includes('异步回推发送失败。')))
    const last = ctx.updates.at(-1)
    assert.ok(last)
    assert.match(cardHeader(last.card).title.content, /等待超时/)
    assert.equal(
      ctx.updates.some((update) => cardHeader(update.card).title.content.includes('已完成')),
      false
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('hidden async pushes still obey recall, stop, async push off and policy gates', async () => {
  for (const action of ['recall', 'stop', 'asyncOff', 'policy'] as const) {
    const turn = asyncTurnGateway()
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway: turn.gateway,
        mappings: DM_MAPPING,
        options: { replyTimeoutMs: 30 },
        config: { asyncReplyTitleMode: 'hidden' }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m1')), { allowed: true, accessLevel: 'full' })
      await settle(ctx.bridge)
      assert.equal(ctx.bridge.asyncWatcher.size, 1)
      if (action === 'recall') await ctx.bridge.handleRecall('m1', 'oc_dm_1')
      else if (action === 'stop') ctx.bridge.stop()
      else if (action === 'asyncOff') ctx.config.asyncPushEnabled = false
      else ctx.config.dmAllowlist = []
      turn.answer('must not leak')
      await ctx.bridge.asyncWatcher.pollOnce()
      assert.equal(
        ctx.sent.some(
          (record) =>
            ('markdown' in record.input && record.input.markdown.includes('must not leak')) ||
            ('text' in record.input && record.input.text.includes('must not leak'))
        ),
        false
      )
      assert.equal(ctx.bridge.asyncWatcher.size, 0)
      if (action === 'policy') {
        assert.ok(ctx.logs.some((line) => line.includes('访问策略已变更')))
      }
    } finally {
      ctx.stateFile.cleanup()
    }
  }
})

function mockCardKitRawClient(options: { failCreateError?: Error } = {}) {
  const calls: Array<{
    op: 'create' | 'content' | 'settings' | 'update'
    cardId?: string
    elementId?: string
    content?: string
    settings?: Record<string, unknown>
    card?: Record<string, unknown>
    sequence?: number
  }> = []
  let seqId = 0
  const rawClient = {
    cardkit: {
      v1: {
        card: {
          async create(req: { data: { data: string } }) {
            calls.push({ op: 'create', card: JSON.parse(req.data.data) })
            if (options.failCreateError) throw options.failCreateError
            seqId += 1
            return { code: 0, data: { card_id: `ck_${seqId}` } }
          },
          async settings(req: { path: { card_id: string }; data: { settings: string; sequence: number } }) {
            calls.push({
              op: 'settings',
              cardId: req.path.card_id,
              settings: JSON.parse(req.data.settings),
              sequence: req.data.sequence
            })
            return { code: 0 }
          },
          async update(req: { path: { card_id: string }; data: { card: { data: string }; sequence: number } }) {
            calls.push({
              op: 'update',
              cardId: req.path.card_id,
              card: JSON.parse(req.data.card.data),
              sequence: req.data.sequence
            })
            return { code: 0 }
          }
        },
        cardElement: {
          async content(req: {
            path: { card_id: string; element_id: string }
            data: { content: string; sequence: number }
          }) {
            calls.push({
              op: 'content',
              cardId: req.path.card_id,
              elementId: req.path.element_id,
              content: req.data.content,
              sequence: req.data.sequence
            })
            return { code: 0 }
          }
        }
      }
    }
  }
  return { rawClient, calls }
}

test('Bridge streams incremental anchored deltas via CardKit 2.0 and upgrades in place with meta + owner-dm footer', async () => {
  const kit = mockCardKitRawClient()
  let lastBody = ''
  let poll = 0
  const outcomes: string[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat', lastActivityAt: 1, lastSaid: null, closed: false }]
    },
    async sendHandoff(input) {
      lastBody = input.body
    },
    async readReply() {
      poll += 1
      // Baseline read before handoff contains an older turn's reply.
      if (poll === 1) {
        return {
          text: 'older reply',
          state: 'idle',
          entries: [
            { kind: 'message', role: 'user', text: 'old turn' },
            { kind: 'message', role: 'assistant', text: 'OLD_TURN_MUST_NOT_LEAK' }
          ],
          limited: false
        }
      }
      // Poll 2: working, handoff not echoed yet -> must NOT leak OLD_TURN_MUST_NOT_LEAK.
      if (poll === 2) {
        return {
          text: 'older reply',
          state: 'working',
          entries: [
            { kind: 'message', role: 'user', text: 'old turn' },
            { kind: 'message', role: 'assistant', text: 'OLD_TURN_MUST_NOT_LEAK' },
            { kind: 'tool', name: 'read_file', state: 'running' }
          ],
          limited: false
        }
      }
      // Poll 3: working, first delta anchored to this handoff.
      if (poll === 3) {
        return {
          text: '第一段',
          state: 'working',
          entries: [
            { kind: 'message', role: 'user', text: 'old turn' },
            { kind: 'message', role: 'assistant', text: 'OLD_TURN_MUST_NOT_LEAK' },
            { kind: 'message', role: 'user', text: `Envelope\n${lastBody}` },
            { kind: 'message', role: 'assistant', text: '第一段' }
          ],
          limited: false
        }
      }
      // Poll 4: working, second delta.
      if (poll === 4) {
        return {
          text: '第一段\n第二段',
          state: 'working',
          entries: [
            { kind: 'message', role: 'user', text: `Envelope\n${lastBody}` },
            { kind: 'message', role: 'assistant', text: '第一段\n第二段' }
          ],
          limited: false
        }
      }
      // Poll 5: settled final reply.
      return {
        text: '第一段\n第二段\n最终结论',
        state: 'idle',
        entries: [
          { kind: 'message', role: 'user', text: `Envelope\n${lastBody}` },
          { kind: 'message', role: 'assistant', text: '第一段\n第二段\n最终结论' }
        ],
        limited: false
      }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: { oc_group: { orcaChatId: 'chat-1', updatedAt: 1 } },
      channelOverrides: { rawClient: kit.rawClient },
      config: {
        replyCardMode: 'smart',
        streamingReplyEnabled: true,
        replyCardMetaFooter: true,
        groupReplyMode: 'owner-dm'
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 5000 },
      observer: {
        taskStarted: () => ({
          finish: (status) => outcomes.push(status)
        })
      }
    }
  )
  try {
    assert.deepEqual(
      await ctx.bridge.handleMessage(group('m_stream_1', 'ou_user')),
      { allowed: true, accessLevel: 'full' }
    )
    await settle(ctx.bridge)

    // Never leaked the previous turn's text.
    assert.equal(JSON.stringify(kit.calls).includes('OLD_TURN_MUST_NOT_LEAK'), false)
    // Sent exactly one Feishu message (`{ cardId }`), no duplicate standard card.
    assert.equal(ctx.sent.length, 1)
    assert.equal(ctx.sent[0]!.chatId, 'ou_user')
    assert.deepEqual(ctx.sent[0]!.input, { cardId: 'ck_1' })

    // Verify lifecycle order & strict sequence: create -> content(1) -> settings(2) -> update(3).
    assert.deepEqual(
      kit.calls.map((c) => ({ op: c.op, seq: c.sequence })),
      [
        { op: 'create', seq: undefined },
        { op: 'content', seq: 1 },
        { op: 'settings', seq: 2 },
        { op: 'update', seq: 3 }
      ]
    )
    const updatedCard = JSON.stringify(kit.calls.at(-1)?.card)
    assert.match(updatedCard, /最终结论/)
    assert.match(updatedCard, /TestBot · 用时 \d+s/)
    assert.match(updatedCard, /回到原群：https:\/\/applink\.feishu\.cn\/client\/chat\/open\?openChatId=oc_group/)
    assert.deepEqual(outcomes, ['done'])
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('Bridge caches cardkitUnsupported on permission error, degrades cleanly without double send, and skips CardKit on next turn', async () => {
  const permErr = Object.assign(new Error('permission denied: cardkit:card:write'), { code: 99991672 })
  const kit = mockCardKitRawClient({ failCreateError: permErr })
  let lastBody = ''
  let turnNumber = 0
  let turnPoll = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat', lastActivityAt: 1, lastSaid: null, closed: false }]
    },
    async sendHandoff(input) {
      lastBody = input.body
      turnNumber += 1
      turnPoll = 0
    },
    async readReply() {
      if (!lastBody) return { text: null, state: 'idle', entries: [], limited: false }
      turnPoll += 1
      if (turnPoll === 1) {
        return {
          text: `部分内容 ${turnNumber}`,
          state: 'working',
          entries: [
            { kind: 'message', role: 'user', text: lastBody },
            { kind: 'message', role: 'assistant', text: `部分内容 ${turnNumber}` }
          ],
          limited: false
        }
      }
      return {
        text: `完整回复 ${turnNumber}`,
        state: 'idle',
        entries: [
          { kind: 'message', role: 'user', text: lastBody },
          { kind: 'message', role: 'assistant', text: `完整回复 ${turnNumber}` }
        ],
        limited: false
      }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: DM_MAPPING,
      channelOverrides: { rawClient: kit.rawClient },
      config: { replyCardMode: 'smart', streamingReplyEnabled: true },
      options: { pollIntervalMs: 500, replyTimeoutMs: 5000 }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_perm_1', 'first')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(kit.calls.length, 1, 'first turn tries CardKit once')
    assert.equal(ctx.sent.length, 1, 'falls back to single Card 2.0 reply with no duplicate')
    assert.ok('card' in ctx.sent[0]!.input)
    assert.match(JSON.stringify(ctx.sent[0]!.input), /完整回复/)

    // Second turn on the same Bridge skips CardKit entirely thanks to cached cardkitUnsupported.
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_perm_2', 'second')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(kit.calls.length, 1, 'second turn must not hit CardKit again')
    assert.equal(ctx.sent.length, 2)
    assert.ok('card' in ctx.sent[1]!.input)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('Bridge recall stops streaming updates immediately and best-effort closes streaming_mode', async () => {
  const kit = mockCardKitRawClient()
  let lastBody = ''
  let releaseSecondPoll: () => void = () => {}
  let firstDeltaSent: () => void = () => {}
  const waitFirstDelta = new Promise<void>((resolve) => {
    firstDeltaSent = resolve
  })
  let poll = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat', lastActivityAt: 1, lastSaid: null, closed: false }]
    },
    async sendHandoff(input) {
      lastBody = input.body
    },
    async readReply() {
      if (!lastBody) return { text: null, state: 'idle', entries: [], limited: false }
      poll += 1
      if (poll === 1) {
        return {
          text: '开始输出',
          state: 'working',
          entries: [
            { kind: 'message', role: 'user', text: lastBody },
            { kind: 'message', role: 'assistant', text: '开始输出' }
          ],
          limited: false
        }
      }
      firstDeltaSent?.()
      await new Promise<void>((resolve) => {
        releaseSecondPoll = resolve
      })
      return {
        text: '撤回后完成的回复',
        state: 'idle',
        entries: [
          { kind: 'message', role: 'user', text: lastBody },
          { kind: 'message', role: 'assistant', text: '撤回后完成的回复' }
        ],
        limited: false
      }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: DM_MAPPING,
      channelOverrides: { rawClient: kit.rawClient },
      config: { replyCardMode: 'smart', streamingReplyEnabled: true },
      options: { pollIntervalMs: 500, replyTimeoutMs: 5000 }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_recall_stream')), { allowed: true, accessLevel: 'full' })
    await waitFirstDelta
    await ctx.bridge.handleRecall('m_recall_stream', 'oc_dm_1')
    releaseSecondPoll()
    await settle(ctx.bridge)

    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0]!.input, { cardId: 'ck_1' })
    assert.deepEqual(
      kit.calls.map((c) => c.op),
      ['create', 'settings']
    )
    assert.deepEqual(kit.calls[1]!.settings, { config: { streaming_mode: false } })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('Bridge streaming timeout to async keeps the partial body and removes the stop button without 已停止', async () => {
  const kit = mockCardKitRawClient()
  let lastBody = ''
  const gateway: BridgeGateway = {
    async listChats() {
      return [{ id: 'chat-1', title: 'Chat', lastActivityAt: 1, lastSaid: null, closed: false }]
    },
    async sendHandoff(input) {
      lastBody = input.body
    },
    async readReply() {
      if (!lastBody) return { text: null, state: 'idle', entries: [], limited: false }
      return {
        text: '部分输出内容',
        state: 'working',
        entries: [
          { kind: 'message', role: 'user', text: lastBody },
          { kind: 'message', role: 'assistant', text: '部分输出内容' }
        ],
        limited: false
      }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: DM_MAPPING,
      profileId: 'default',
      channelOverrides: { rawClient: kit.rawClient },
      config: { replyCardMode: 'smart', streamingReplyEnabled: true, asyncPushEnabled: true },
      options: { pollIntervalMs: 500, replyTimeoutMs: 1000 }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_stream_timeout')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)

    const created = kit.calls.find((call) => call.op === 'create')
    assert.ok(created, 'a streaming card is created before the timeout')
    assert.match(JSON.stringify(created!.card), /停止等待/)
    assert.match(JSON.stringify(created!.card), /orca_turn_stop/)

    const updates = kit.calls.filter((call) => call.op === 'update')
    assert.equal(updates.length, 1, 'timeout rewrites the sent card once')
    const rendered = JSON.stringify(updates[0]!.card)
    assert.match(rendered, /部分输出内容/)
    assert.doesNotMatch(rendered, /停止等待/)
    assert.doesNotMatch(rendered, /orca_turn_stop/)
    assert.doesNotMatch(rendered, /已停止/)
    assert.equal(ctx.bridge.asyncWatcher.size, 1, 'the timed-out turn keeps watching in the background')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('Bridge does not create an empty streaming card for a pure-image reply or when disabled/classic', async () => {
  const png = makePng({ width: 4, height: 4, colorType: 6 })
  for (const scenario of ['pureImage', 'disabled', 'classic'] as const) {
    const kit = mockCardKitRawClient()
    let lastBody = ''
    let poll = 0
    const gateway: BridgeGateway = {
      async listChats() {
        return [{ id: 'chat-1', title: 'Chat', lastActivityAt: 1, lastSaid: null, closed: false }]
      },
      async sendHandoff(input) {
        lastBody = input.body
      },
      async readReply() {
        if (!lastBody) return { text: null, state: 'idle', entries: [], limited: false }
        poll += 1
        const text = scenario === 'pureImage' ? '![图](/tmp/out.png)' : '普通文字'
        return {
          text,
          state: poll === 1 ? 'working' : 'idle',
          entries: [
            { kind: 'message', role: 'user', text: lastBody },
            { kind: 'message', role: 'assistant', text }
          ],
          limited: false
        }
      }
    }
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway,
        mappings: DM_MAPPING,
        channelOverrides: { rawClient: kit.rawClient },
        outboundImages: {
          async collect(text) {
            if (text.includes('/tmp/out.png')) return { text: '', images: [{ source: png }] }
            return { text, images: [] }
          }
        },
        config: {
          replyCardMode: scenario === 'classic' ? 'classic' : 'smart',
          streamingReplyEnabled: scenario !== 'disabled'
        },
        options: { pollIntervalMs: 500, replyTimeoutMs: 5000 }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm(`m_${scenario}`)), { allowed: true, accessLevel: 'full' })
      await settle(ctx.bridge)
      assert.equal(kit.calls.length, 0, `${scenario} must not create a streaming card`)
      assert.equal(ctx.sent.length, 1)
    } finally {
      ctx.stateFile.cleanup()
    }
  }
})

test('formatReplyCardFooter combines Bot meta and owner-dm link cleanly without overwriting either', () => {
  assert.equal(formatReplyCardFooter({}), undefined)
  assert.equal(
    formatReplyCardFooter({ appendLink: 'https://applink.feishu.cn/client/chat/open?openChatId=oc_1' }),
    '回到原群：https://applink.feishu.cn/client/chat/open?openChatId=oc_1'
  )
  assert.equal(
    formatReplyCardFooter({ meta: { enabled: true, botName: 'Helper', elapsedMs: 3600 } }),
    'Helper · 用时 4s'
  )
  assert.equal(
    formatReplyCardFooter({
      appendLink: 'https://applink.feishu.cn/client/chat/open?openChatId=oc_1',
      meta: { enabled: true, botName: 'Helper', elapsedMs: 2100 }
    }),
    'Helper · 用时 2s\n回到原群：https://applink.feishu.cn/client/chat/open?openChatId=oc_1'
  )
})

test('bound session auto-reset logs a clear info diagnostic when the mapped chat is closed or missing', async () => {
  for (const kind of ['closed', 'missing'] as const) {
    const logEntries: Array<{ level: string; message: string }> = []
    let created = false
    const gateway: BridgeGateway = {
      async listChats() {
        const list: BotChatView[] = []
        if (kind === 'closed') {
          list.push({ id: 'chat-stale', title: 'Old', lastActivityAt: 1, lastSaid: null, closed: true })
        }
        if (created) {
          list.push({ id: 'chat-fresh', title: 'Feishu: user-1', lastActivityAt: 2, lastSaid: null, closed: false })
        }
        return list
      },
      async sendHandoff(input) {
        if (input.chat === 'new') created = true
      },
      async readReply() {
        return {
          text: 'hi',
          state: 'idle',
          entries: [
            { kind: 'message', role: 'user', text: '[Feishu DM] user-1: hello\n[ref: m_heal]' },
            { kind: 'message', role: 'assistant', text: 'hi' }
          ],
          limited: false
        }
      }
    }
    const storage = memoryStorage({
      mappings: { oc_dm_1: { orcaChatId: 'chat-stale', updatedAt: 1 } }
    })
    const mappings = new MappingStore(storage)
    const bridge = new Bridge({
      gateway,
      channel: { async send() { return { messageId: 'out-1' } } },
      mappings,
      getConfig: () => ({
        ...DEFAULT_CONFIG,
        botName: 'TestBot',
        dmAllowlist: ['ou_user'],
        replyCardMode: 'classic'
      }),
      log: (message, level = 'info') => logEntries.push({ level, message }),
      options: FAST
    })
    assert.deepEqual(await bridge.handleMessage(dm('m_heal', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(bridge)
    const expectedText = kind === 'closed' ? '原绑定会话已关闭' : '原绑定会话已不存在'
    assert.ok(
      logEntries.some((entry) => entry.level === 'info' && entry.message.includes(expectedText)),
      `expected info diagnostic mentioning "${expectedText}", got: ${JSON.stringify(logEntries)}`
    )
    assert.equal((await mappings.get('oc_dm_1'))?.orcaChatId, 'chat-fresh')
  }
})

test('hidden async reply strips leading blank lines with CR, NBSP and full-width spaces while preserving indentation', async () => {
  const turn = asyncTurnGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: DM_MAPPING,
      options: { replyTimeoutMs: 30 },
      config: { asyncReplyTitleMode: 'hidden', replyCardMode: 'classic' }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_nbsp')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    turn.answer('\u00A0 \u3000\r\n\t\r  indented first line\nsecond line')
    await ctx.bridge.asyncWatcher.pollOnce()
    const reply = ctx.sent.find((r) => 'markdown' in r.input && r.input.markdown.includes('indented first line'))
    assert.ok(reply && 'markdown' in reply.input)
    assert.equal(reply.input.markdown, '  indented first line\nsecond line')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('hidden pure-attachment async reply checks owner-dm back-link send result and does not mark progress done on failure', async () => {
  const turn = asyncTurnGateway()
  const png = makePng({ width: 2, height: 2, colorType: 6 })
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: { oc_group: { orcaChatId: 'chat-1', updatedAt: 1 } },
      progress: true,
      failMarkdown: true,
      failTextMatching: '回到原群：',
      options: { replyTimeoutMs: 30 },
      config: {
        asyncReplyTitleMode: 'hidden',
        groupReplyMode: 'owner-dm',
        showProgress: true,
        replyCardMode: 'classic'
      },
      outboundImages: {
        async collect() {
          return { text: '', images: [{ source: png }] }
        }
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('m_link_fail', 'ou_user')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    turn.answer('![img](/tmp/a.png)')
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.ok(ctx.logs.some((line) => line.includes('异步回推回群链接发送失败')))
    assert.equal(
      ctx.updates.some((update) => cardHeader(update.card).title.content.includes('已完成')),
      false,
      'timed-out progress card must not be marked completed when back-link fails'
    )
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('Bridge prefers rawClient CardKit over LarkChannel createCard/updateCardById to catch 2xx business errors', async () => {
  // Scenario A: card.create returns HTTP 2xx { code: 99991672 } -> caches cardkitUnsupported and skips on turn 2.
  {
    let rawCreateCalls = 0
    let channelCreateCalls = 0
    let lastBody = ''
    let turnNumber = 0
    let turnPoll = 0
    const gateway: BridgeGateway = {
      async listChats() {
        return [{ id: 'chat-1', title: 'Chat', lastActivityAt: 1, lastSaid: null, closed: false }]
      },
      async sendHandoff(input) {
        lastBody = input.body
        turnNumber += 1
        turnPoll = 0
      },
      async readReply() {
        if (!lastBody) return { text: null, state: 'idle', entries: [], limited: false }
        turnPoll += 1
        const text = turnPoll === 1 ? `部分 ${turnNumber}` : `完整 ${turnNumber}`
        return {
          text,
          state: turnPoll === 1 ? 'working' : 'idle',
          entries: [
            { kind: 'message', role: 'user', text: lastBody },
            { kind: 'message', role: 'assistant', text }
          ],
          limited: false
        }
      }
    }
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway,
        mappings: DM_MAPPING,
        channelOverrides: {
          async createCard() {
            channelCreateCalls += 1
            return { cardId: 'should_not_be_called' }
          },
          async updateCardById() {},
          rawClient: {
            cardkit: {
              v1: {
                card: {
                  async create() {
                    rawCreateCalls += 1
                    return { code: 99991672, msg: 'no permission' }
                  },
                  async settings() {
                    return { code: 0 }
                  },
                  async update() {
                    return { code: 0 }
                  }
                },
                cardElement: {
                  async content() {
                    return { code: 0 }
                  }
                }
              }
            }
          }
        },
        config: { replyCardMode: 'smart', streamingReplyEnabled: true },
        options: { pollIntervalMs: 500, replyTimeoutMs: 5000 }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m_2xx_1', 'first')), { allowed: true, accessLevel: 'full' })
      await settle(ctx.bridge)
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m_2xx_2', 'second')), { allowed: true, accessLevel: 'full' })
      await settle(ctx.bridge)
      assert.equal(channelCreateCalls, 0)
      assert.equal(rawCreateCalls, 1, '2xx 99991672 must cache cardkitUnsupported and skip turn 2')
      assert.equal(ctx.sent.length, 2)
      assert.ok('card' in ctx.sent[0]!.input)
      assert.ok('card' in ctx.sent[1]!.input)
    } finally {
      ctx.stateFile.cleanup()
    }
  }

  // Scenario B: card.update returns HTTP 2xx { code: 230099 } -> finalize reports delivered: false (not silent success).
  {
    let channelUpdateCalls = 0
    const outcomes: string[] = []
    let lastBody = ''
    let turnPoll = 0
    const gateway: BridgeGateway = {
      async listChats() {
        return [{ id: 'chat-1', title: 'Chat', lastActivityAt: 1, lastSaid: null, closed: false }]
      },
      async sendHandoff(input) {
        lastBody = input.body
        turnPoll = 0
      },
      async readReply() {
        if (!lastBody) return { text: null, state: 'idle', entries: [], limited: false }
        turnPoll += 1
        return {
          text: turnPoll === 1 ? '流式部分' : '最终正文',
          state: turnPoll === 1 ? 'working' : 'idle',
          entries: [
            { kind: 'message', role: 'user', text: lastBody },
            { kind: 'message', role: 'assistant', text: turnPoll === 1 ? '流式部分' : '最终正文' }
          ],
          limited: false
        }
      }
    }
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway,
        mappings: DM_MAPPING,
        channelOverrides: {
          async createCard() {
            return { cardId: 'unused' }
          },
          async updateCardById() {
            channelUpdateCalls += 1
          },
          rawClient: {
            cardkit: {
              v1: {
                card: {
                  async create() {
                    return { code: 0, data: { card_id: 'ck_2xx_upd' } }
                  },
                  async settings() {
                    return { code: 0 }
                  },
                  async update() {
                    return { code: 230099, msg: 'rejected' }
                  }
                },
                cardElement: {
                  async content() {
                    return { code: 0 }
                  }
                }
              }
            }
          }
        },
        config: { replyCardMode: 'smart', streamingReplyEnabled: true },
        options: { pollIntervalMs: 500, replyTimeoutMs: 5000 },
        observer: {
          taskStarted: () => ({
            finish: (status) => outcomes.push(status)
          })
        }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m_2xx_upd', 'go')), { allowed: true, accessLevel: 'full' })
      await settle(ctx.bridge)
      assert.equal(channelUpdateCalls, 0)
      assert.deepEqual(outcomes, ['error'])
      assert.ok(
        ctx.sent.some((r) => 'text' in r.input && r.input.text === NOTIFY.forwardFailed),
        '2xx card.update failure must report forwardFailed instead of silent success'
      )
    } finally {
      ctx.stateFile.cleanup()
    }
  }
})

test('async replyCardMetaFooter uses total elapsed time from turnStartedAt while TTL uses persisted watch startedAt', async () => {
  // Part 1: 120s foreground wait + 30s async wait -> footer shows `用时 150s` and the watch stays alive within its 180s TTL.
  let clock = 1_000_000
  const turn = asyncTurnGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      mappings: DM_MAPPING,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms
      },
      options: {
        pollIntervalMs: 60_000,
        replyTimeoutMs: 120_000,
        asyncTtlMs: 180_000
      },
      config: {
        replyCardMode: 'smart',
        replyCardMetaFooter: true,
        asyncReplyTitleMode: 'default'
      }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_async_meta_1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    // Foreground timed out after 120s; watch registered at clock = 1_120_000.
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    assert.equal(clock, 1_120_000)

    // Advance 30s since registration (< 60s remaining TTL, total turn elapsed = 150s).
    clock += 30_000
    turn.answer('异步完成的正文')
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    const cardSend = ctx.sent.find((r) => 'card' in r.input)
    assert.ok(cardSend && 'card' in cardSend.input, 'async reply must be sent as Card 2.0')
    assert.match(JSON.stringify(cardSend.input.card), /TestBot · 用时 150s/)
  } finally {
    ctx.stateFile.cleanup()
  }

  // Part 2: watch TTL is measured from the persisted startedAt (turn start), not
  // from the later timeout registration. With a 30s foreground wait and 60s TTL,
  // the watch expires at turn start + 60s (30s after registration).
  let clock2 = 2_000_000
  const turn2 = asyncTurnGateway()
  const ctx2 = setup(
    { bots: [], chats: [] },
    {
      gateway: turn2.gateway,
      mappings: DM_MAPPING,
      now: () => clock2,
      sleep: async (ms) => {
        clock2 += ms
      },
      options: {
        pollIntervalMs: 10_000,
        replyTimeoutMs: 30_000,
        asyncTtlMs: 60_000
      },
      config: {
        replyCardMode: 'smart',
        replyCardMetaFooter: true
      }
    }
  )
  try {
    assert.deepEqual(await ctx2.bridge.handleMessage(dm('m_async_ttl_1')), { allowed: true, accessLevel: 'full' })
    await settle(ctx2.bridge)
    assert.equal(ctx2.bridge.asyncWatcher.size, 1)
    // At +29s since registration (59s since turn start), watch is still alive.
    clock2 += 29_000
    await ctx2.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx2.bridge.asyncWatcher.size, 1)
    // At +30s since registration (exactly 60s since turn start), TTL expires.
    clock2 += 1_000
    await ctx2.bridge.asyncWatcher.pollOnce()
    assert.equal(ctx2.bridge.asyncWatcher.size, 0)
  } finally {
    ctx2.stateFile.cleanup()
  }
})

test('bound session auto-reset does not log self-heal info when mappings.remove fails', async () => {
  const logEntries: Array<{ level: string; message: string }> = []
  let created = false
  const gateway: BridgeGateway = {
    async listChats() {
      return created
        ? [{ id: 'chat-fresh', title: 'Feishu: user-1', lastActivityAt: 2, lastSaid: null, closed: false }]
        : [{ id: 'chat-stale', title: 'Old', lastActivityAt: 1, lastSaid: null, closed: true }]
    },
    async sendHandoff(input) {
      if (input.chat === 'new') created = true
    },
    async readReply() {
      return {
        text: 'ok',
        state: 'idle',
        entries: [
          { kind: 'message', role: 'user', text: '[Feishu DM] user-1: hello\n[ref: m_rm_fail]' },
          { kind: 'message', role: 'assistant', text: 'ok' }
        ],
        limited: false
      }
    }
  }
  const storage = memoryStorage({
    mappings: { oc_dm_1: { orcaChatId: 'chat-stale', updatedAt: 1 } }
  })
  const mappings = new MappingStore(storage)
  mappings.remove = async () => {
    throw new Error('disk full')
  }
  const bridge = new Bridge({
    gateway,
    channel: { async send() { return { messageId: 'out-1' } } },
    mappings,
    getConfig: () => ({
      ...DEFAULT_CONFIG,
      botName: 'TestBot',
      dmAllowlist: ['ou_user'],
      replyCardMode: 'classic'
    }),
    log: (message, level = 'info') => logEntries.push({ level, message }),
    options: FAST
  })
  assert.deepEqual(await bridge.handleMessage(dm('m_rm_fail', 'hello')), { allowed: true, accessLevel: 'full' })
  await settle(bridge)
  assert.equal(
    logEntries.some((entry) => entry.message.includes('已自动重置并新建')),
    false,
    'info self-heal log must not fire when remove() failed'
  )
  assert.ok(logEntries.some((entry) => entry.level === 'error' && entry.message.includes('删除失效会话映射失败')))
})

// --- v0.9.0 Phase 1: restart recovery, open runs and terminal outcomes ------

function recoveryRecord(
  overrides: Partial<import('../src/open-runs').OpenRunRecord> = {}
): import('../src/open-runs').OpenRunRecord {
  return {
    key: 'oc_dm_1',
    bot: 'TestBot',
    orcaChatId: 'chat-1',
    messageId: 'm1',
    handoffRef: 'm1',
    chatId: 'oc_dm_1',
    chatType: 'p2p',
    senderId: 'ou_user',
    mentioned: false,
    baselineCount: 0,
    baselineEntryHash: hashTranscriptAnchor(emptyTranscriptSnapshot()),
    startedAt: 1_000_000,
    turnStartedAt: 1_000_000,
    ttlMs: 30 * 60_000,
    ...overrides
  }
}

test('a sent handoff persists only minimal metadata across stop and a restart recovers and delivers once', async () => {
  const clock = { now: 1_000_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const readEntered = deferred()
  const releaseRead = deferred()
  let handoffBody = ''
  let readCalls = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff(options) {
      handoffBody = options.body
    },
    async readReply() {
      readCalls += 1
      // First read is the pre-send snapshot; the foreground wait parks next.
      if (readCalls === 1) return { text: null, state: 'done', entries: [], limited: false }
      readEntered.resolve()
      await releaseRead.promise
      return { text: null, state: 'working', entries: [], limited: false }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(
      await ctx.bridge.handleMessage({ ...dm('m1', 'TOP-SECRET-PROMPT'), senderName: 'Alice' }),
      { allowed: true, accessLevel: 'full' }
    )
    await readEntered.promise
    const stored = openRuns.entries()
    assert.equal(stored.length, 1)
    assert.equal(stored[0]!.messageId, 'm1')
    assert.equal(stored[0]!.handoffRef, 'm1')
    assert.equal(stored[0]!.orcaChatId, 'chat-1')
    assert.deepEqual(Object.keys(stored[0]!).sort(), [
      'baselineCount',
      'baselineEntryHash',
      'bot',
      'chatId',
      'chatType',
      'handoffRef',
      'key',
      'mentioned',
      'messageId',
      'orcaChatId',
      'senderId',
      'startedAt',
      'ttlMs',
      'turnStartedAt'
    ])
    const raw = JSON.stringify(storage.data.get('openRuns'))
    for (const secret of ['TOP-SECRET-PROMPT', 'Alice', 'user-1']) {
      assert.equal(raw.includes(secret), false, `openRuns leaked ${secret}`)
    }

    // stop() only ends timers/in-flight work; the persisted open run survives.
    ctx.bridge.stop()
    releaseRead.resolve()
    await drainUntil(async () => false, 5)
    assert.equal(openRuns.entries().length, 1)
    const persistedRaw = JSON.stringify(storage.data.get('openRuns'))
    assert.equal(persistedRaw.includes('TOP-SECRET-PROMPT'), false)

    // Restart: a new store instance reads the same storage, passes the gates,
    // registers one ref-only watch and delivers the late answer once.
    const dynamic = handoffBody
      .replace(HANDOFF_STATIC_PREFIX, '')
      .replace(/\n\[ref: m1\]$/, '')
    const recoveredAnswer: TranscriptEntry[] = [
      handoffEntry(dynamic, 'user-1', 'm1'),
      { kind: 'message', role: 'assistant', text: 'recovered late answer' }
    ]
    const gateway2: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async sendHandoff() {},
      async readReply() {
        return { text: null, state: 'done', entries: recoveredAnswer, limited: false }
      }
    }
    const openRuns2 = new OpenRunStore(storage, 'default', { now: () => clock.now })
    const deliveredRefs2 = new DeliveredRefStore(storage, 'default')
    const ctx2 = setup(
      { bots: [], chats: [] },
      {
        gateway: gateway2,
        storage,
        openRuns: openRuns2,
        deliveredRefs: deliveredRefs2,
        now: () => clock.now,
        sleep: async (ms) => {
          clock.now += ms
        },
        options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
        config: { asyncPushEnabled: true }
      }
    )
    try {
      assert.equal(await ctx2.bridge.recoverOpenRuns(), 1)
      assert.equal(ctx2.bridge.asyncWatcher.size, 1)
      await ctx2.bridge.asyncWatcher.pollOnce()
      assert.equal(
        ctx2.sent.some((record) => JSON.stringify(record.input).includes('recovered late answer')),
        true
      )
      assert.equal(openRuns2.entries().length, 0)
      assert.equal(deliveredRefs2.has('m1'), true)

      // A second recovery over the same storage must not re-register or push
      // the already delivered run again.
      const openRuns3 = new OpenRunStore(storage, 'default', { now: () => clock.now })
      const deliveredRefs3 = new DeliveredRefStore(storage, 'default')
      const ctx3 = setup(
        { bots: [], chats: [] },
        {
          gateway: gateway2,
          storage,
          openRuns: openRuns3,
          deliveredRefs: deliveredRefs3,
          now: () => clock.now,
          sleep: async (ms) => {
            clock.now += ms
          }
        }
      )
      try {
        assert.equal(await ctx3.bridge.recoverOpenRuns(), 0)
        assert.equal(ctx3.bridge.asyncWatcher.size, 0)
      } finally {
        ctx3.stateFile.cleanup()
      }
    } finally {
      ctx2.stateFile.cleanup()
    }
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('foreground timeout persists an open run; recall, /new and TTL expiry clear it', async () => {
  const clock = { now: 2_000_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const turn = asyncTurnGateway('chat-1')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 30, asyncTtlMs: 1_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'first')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    assert.equal(openRuns.entries().length, 1)

    await ctx.bridge.handleRecall('m1', 'oc_dm_1')
    await drainUntil(async () => openRuns.entries().length === 0)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)

    // A second timed-out turn is cleared when its watch expires by TTL.
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m2', 'second')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(openRuns.entries().length, 1)
    clock.now += 1_001
    await ctx.bridge.asyncWatcher.pollOnce()
    await drainUntil(async () => openRuns.entries().length === 0)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)

    // A third timed-out turn is cleared by `/new`.
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m3', 'third')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(openRuns.entries().length, 1)
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m4', '/new')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    await drainUntil(async () => openRuns.entries().length === 0)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a blocked or waiting async watch expires without pushing progress and clears recovery', async () => {
  for (const state of ['blocked', 'waiting'] as const) {
    const clock = { now: 11_000_000 }
    const storage = memoryStorage({ mappings: DM_MAPPING })
    const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
    const deliveredRefs = new DeliveredRefStore(storage, 'default')
    let handoffBody = ''
    let reads = 0
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async sendHandoff(options) {
        handoffBody = options.body
      },
      async readReply() {
        if (!handoffBody) return transcriptReply('done', [])
        reads += 1
        const dynamic = handoffBody
          .replace(HANDOFF_STATIC_PREFIX, '')
          .replace(/\n\[ref: m1\]$/, '')
        return transcriptReply(state, [
          handoffEntry(dynamic, 'user-1', 'm1'),
          { kind: 'message', role: 'assistant', text: `progress ${reads}` }
        ])
      }
    }
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway,
        storage,
        openRuns,
        deliveredRefs,
        now: () => clock.now,
        sleep: async (ms) => {
          clock.now += ms
        },
        options: {
          pollIntervalMs: 500,
          replyTimeoutMs: 30,
          asyncTtlMs: 5_000,
          asyncAutoStart: false
        },
        config: { asyncPushEnabled: true }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), {
        allowed: true,
        accessLevel: 'full'
      })
      await settle(ctx.bridge)
      assert.equal(ctx.bridge.asyncWatcher.size, 1, state)
      assert.equal(openRuns.entries().length, 1, state)
      assert.deepEqual(
        ctx.sent.map((record) => record.input),
        [{ text: NOTIFY.asyncQueued }],
        state
      )

      // The turn stays blocked/waiting while its progress text changes:
      // neither the watch nor the recovery row may be consumed early.
      clock.now += 4_000
      await ctx.bridge.asyncWatcher.pollOnce()
      await ctx.bridge.asyncWatcher.pollOnce()
      assert.equal(ctx.bridge.asyncWatcher.size, 1, state)
      assert.equal(openRuns.entries().length, 1, state)
      assert.deepEqual(
        ctx.sent.map((record) => record.input),
        [{ text: NOTIFY.asyncQueued }],
        state
      )

      // The TTL is measured from turn start (the timeout registered after the
      // 500 ms poll sleep), so this poll crosses the 5 s expiry boundary.
      clock.now += 1_500
      await ctx.bridge.asyncWatcher.pollOnce()
      assert.equal(ctx.bridge.asyncWatcher.size, 0, state)
      await drainUntil(async () => openRuns.entries().length === 0)
      assert.equal(openRuns.entries().length, 0, state)
      assert.equal(
        ctx.sent.some((record) => JSON.stringify(record.input).includes('progress ')),
        false,
        state
      )
      assert.ok(
        ctx.logs.some((message) => message.includes('异步回推已停止')),
        state
      )
    } finally {
      ctx.bridge.stop()
      ctx.stateFile.cleanup()
    }
  }
})

test('startup recovery applies TTL, async switch, policy and delivered gates in order', async () => {
  const clock = { now: 1_000_000 }
  const storage = memoryStorage({
    mappings: {
      ...DM_MAPPING,
      oc_dm_expired: { orcaChatId: 'chat-1', updatedAt: 1 },
      oc_dm_policy: { orcaChatId: 'chat-1', updatedAt: 1 },
      oc_dm_delivered: { orcaChatId: 'chat-1', updatedAt: 1 }
    }
  })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  await openRuns.put(recoveryRecord({ key: 'oc_dm_1', messageId: 'm-valid', handoffRef: 'r-valid' }))
  await openRuns.put(
    recoveryRecord({
      key: 'oc_dm_expired',
      chatId: 'oc_dm_expired',
      messageId: 'm-expired',
      handoffRef: 'r-expired',
      startedAt: clock.now - 200_000,
      ttlMs: 100_000
    })
  )
  await openRuns.put(
    recoveryRecord({
      key: 'oc_dm_policy',
      chatId: 'oc_dm_policy',
      messageId: 'm-policy',
      handoffRef: 'r-policy',
      senderId: 'ou_stranger'
    })
  )
  await openRuns.put(
    recoveryRecord({
      key: 'oc_dm_delivered',
      chatId: 'oc_dm_delivered',
      messageId: 'm-delivered',
      handoffRef: 'r-delivered'
    })
  )
  await deliveredRefs.remember('r-delivered', 'm-delivered')

  const answerEntries: TranscriptEntry[] = [
    { kind: 'message', role: 'user', text: 'handoff [ref: r-valid]' },
    { kind: 'message', role: 'assistant', text: 'recovered after gates' }
  ]
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff() {},
    async readReply() {
      return { text: null, state: 'done', entries: answerEntries, limited: false }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.equal(await ctx.bridge.recoverOpenRuns(), 1)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    const kept = openRuns.entries()
    assert.deepEqual(kept.map((run) => run.handoffRef), ['r-valid'])
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(
      ctx.sent.some((record) => JSON.stringify(record.input).includes('recovered after gates')),
      true
    )
    assert.equal(openRuns.entries().length, 0)
    assert.equal(deliveredRefs.has('r-valid'), true)
  } finally {
    ctx.stateFile.cleanup()
  }

  // Gate 2: async push disabled drops every pending run instead of watching.
  const storage2 = memoryStorage({ mappings: DM_MAPPING })
  const openRuns2 = new OpenRunStore(storage2, 'default', { now: () => clock.now })
  const deliveredRefs2 = new DeliveredRefStore(storage2, 'default')
  await openRuns2.put(recoveryRecord({ key: 'oc_dm_1', messageId: 'm-off', handoffRef: 'r-off' }))
  const ctx2 = setup(
    { bots: [], chats: [] },
    {
      gateway,
      storage: storage2,
      openRuns: openRuns2,
      deliveredRefs: deliveredRefs2,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      config: { asyncPushEnabled: false }
    }
  )
  try {
    assert.equal(await ctx2.bridge.recoverOpenRuns(), 0)
    assert.equal(ctx2.bridge.asyncWatcher.size, 0)
    assert.equal(openRuns2.entries().length, 0)
  } finally {
    ctx2.stateFile.cleanup()
  }
})

function failingForegroundGateway(options: {
  chatClosed?: boolean
  errorText?: string
  chatId?: string
  state?: string | null
}): BridgeGateway {
  let handoffSent = false
  return {
    async listChats() {
      if (handoffSent && options.chatClosed) return []
      return [openChat(options.chatId ?? 'chat-1')]
    },
    async sendHandoff() {
      handoffSent = true
    },
    async readReply() {
      if (!handoffSent) return { text: null, state: 'done', entries: [], limited: false }
      return {
        text: null,
        state:
          'state' in options
            ? (options.state as string | null)
            : options.chatClosed
              ? 'working'
              : 'error',
        entries: [
          { kind: 'message', role: 'user', text: 'handoff [ref: m1]' },
          ...(options.chatClosed
            ? []
            : [{ kind: 'error', text: options.errorText ?? 'failed' }])
        ],
        limited: false
      }
    }
  }
}

function transcriptReply(
  state: string | null | undefined,
  entries: TranscriptEntry[]
): ReadReplyResult {
  if (state === undefined) {
    // Orca 1.4.326 can omit the `state` field entirely on some turns.
    return { text: null, entries, limited: false } as unknown as ReadReplyResult
  }
  return { text: null, state, entries, limited: false }
}

const BAD_TOKEN = 'fake-api-key'
test('a foreground failed turn stops waiting early with a sanitized DM notice and clears recovery', async () => {
  const clock = { now: 3_000_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: failingForegroundGateway({
        errorText: `token=${BAD_TOKEN} failed at /tmp/private/stack.txt`
      }),
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(texts.length, 1)
    assert.ok(texts[0]!.startsWith(NOTIFY.asyncFailed))
    assert.equal(texts[0]!.includes(NOTIFY.timedOut), false)
    assert.equal(texts[0]!.includes(BAD_TOKEN), false)
    assert.equal(openRuns.entries().length, 0)
    assert.equal(deliveredRefs.has('m1'), false)
    // Early stop: the 60s virtual wait budget was never consumed.
    assert.equal(clock.now, 3_000_000)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a foreground failed turn with a missing host state stops waiting early with a sanitized DM notice', async () => {
  const clock = { now: 3_500_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      // Orca 1.4.326 omits `state` on failed or interrupted turns.
      gateway: failingForegroundGateway({
        state: undefined,
        errorText: `token=${BAD_TOKEN} failed at /tmp/private/stack.txt`
      }),
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(texts.length, 1)
    assert.ok(texts[0]!.startsWith(NOTIFY.asyncFailed))
    assert.equal(texts[0]!.includes(NOTIFY.asyncQueued), false)
    assert.equal(texts[0]!.includes(NOTIFY.timedOut), false)
    assert.equal(texts[0]!.includes(BAD_TOKEN), false)
    assert.equal(openRuns.entries().length, 0)
    assert.equal(deliveredRefs.has('m1'), false)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    // Early stop: the 60s virtual wait budget was never consumed.
    assert.equal(clock.now, 3_500_000)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a foreground turn with identical entries finalizes when only the state becomes done', async () => {
  const clock = { now: 7_000_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  let handoffBody = ''
  let handoffSent = false
  let state: string | null | undefined = 'blocked'
  let reads = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff(options) {
      handoffSent = true
      handoffBody = options.body
    },
    async readReply() {
      if (!handoffSent) return { text: null, state: 'done', entries: [], limited: false }
      reads += 1
      const dynamic = handoffBody
        .replace(HANDOFF_STATIC_PREFIX, '')
        .replace(/\n\[ref: m1\]$/, '')
      return {
        text: null,
        state: state as string | null,
        entries: [
          handoffEntry(dynamic, 'user-1', 'm1'),
          { kind: 'message', role: 'assistant', text: 'final answer' }
        ],
        limited: false
      }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
        // The entries stay byte-identical; only the host state settles.
        if (reads >= 1) state = 'done'
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const payloads = ctx.sent.map((record) => JSON.stringify(record.input))
    assert.equal(payloads.length, 1)
    assert.ok(payloads[0]!.includes('final answer'))
    assert.equal(payloads[0]!.includes(NOTIFY.asyncQueued), false)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(reads, 2)
    assert.equal(clock.now, 7_000_000 + 500)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a foreground blocked, waiting or missing-state turn ignores changing progress until it settles', async () => {
  for (const state of ['blocked', 'waiting', undefined] as const) {
    const label = String(state)
    const clock = { now: 8_000_000 }
    const storage = memoryStorage({ mappings: DM_MAPPING })
    const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
    const deliveredRefs = new DeliveredRefStore(storage, 'default')
    let handoffBody = ''
    let handoffSent = false
    let reads = 0
    let currentState: string | null | undefined = state
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async sendHandoff(options) {
        handoffSent = true
        handoffBody = options.body
      },
      async readReply() {
        if (!handoffSent) return transcriptReply('done', [])
        reads += 1
        const dynamic = handoffBody
          .replace(HANDOFF_STATIC_PREFIX, '')
          .replace(/\n\[ref: m1\]$/, '')
        const entries: TranscriptEntry[] = [
          { kind: 'message', role: 'user', text: 'earlier' },
          { kind: 'message', role: 'assistant', text: 'previous reply' },
          handoffEntry(dynamic, 'user-1', 'm1'),
          { kind: 'message', role: 'assistant', text: `intermediate progress ${reads}` }
        ]
        if (currentState === 'done') {
          entries.push({ kind: 'message', role: 'assistant', text: 'final answer' })
        }
        return transcriptReply(currentState, entries)
      }
    }
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway,
        storage,
        openRuns,
        deliveredRefs,
        now: () => clock.now,
        sleep: async (ms) => {
          clock.now += ms
          // Keep the turn unfinished through three changing progress polls.
          if (reads >= 3) currentState = 'done'
        },
        options: { pollIntervalMs: 500, replyTimeoutMs: 60_000, asyncAutoStart: false },
        config: { asyncPushEnabled: true }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), {
        allowed: true,
        accessLevel: 'full'
      })
      await settle(ctx.bridge)
      assert.equal(ctx.sent.length, 1, label)
      assert.deepEqual(ctx.sent[0]!.input, { markdown: 'final answer' }, label)
      assert.equal(ctx.sent[0]!.options?.replyTo, 'm1', label)
      assert.equal(ctx.bridge.asyncWatcher.size, 0, label)
      assert.equal(openRuns.entries().length, 0, label)
      assert.equal(reads, 4, label)
      assert.equal(clock.now, 8_000_000 + 3 * 500, label)
    } finally {
      ctx.bridge.stop()
      ctx.stateFile.cleanup()
    }
  }
})

test('a foreground blocked, waiting or missing-state turn times out into an async handoff without forwarding progress', async () => {
  for (const state of ['blocked', 'waiting', undefined] as const) {
    const label = String(state)
    const clock = { now: 9_000_000 }
    const storage = memoryStorage({ mappings: DM_MAPPING })
    const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
    const deliveredRefs = new DeliveredRefStore(storage, 'default')
    let handoffBody = ''
    let handoffSent = false
    let reads = 0
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async sendHandoff(options) {
        handoffSent = true
        handoffBody = options.body
      },
      async readReply() {
        if (!handoffSent) return transcriptReply('done', [])
        reads += 1
        const dynamic = handoffBody
          .replace(HANDOFF_STATIC_PREFIX, '')
          .replace(/\n\[ref: m1\]$/, '')
        return transcriptReply(state, [
          handoffEntry(dynamic, 'user-1', 'm1'),
          { kind: 'message', role: 'assistant', text: `still working ${reads}` }
        ])
      }
    }
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway,
        storage,
        openRuns,
        deliveredRefs,
        now: () => clock.now,
        sleep: async (ms) => {
          clock.now += ms
        },
        options: {
          pollIntervalMs: 500,
          replyTimeoutMs: 1_500,
          asyncAutoStart: false
        },
        config: { asyncPushEnabled: true }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), {
        allowed: true,
        accessLevel: 'full'
      })
      await settle(ctx.bridge)
      assert.equal(ctx.sent.length, 1, label)
      assert.deepEqual(ctx.sent[0]!.input, { text: NOTIFY.asyncQueued }, label)
      assert.equal(ctx.sent[0]!.options?.replyTo, 'm1', label)
      assert.equal(ctx.bridge.asyncWatcher.size, 1, label)
      assert.equal(openRuns.entries().length, 1, label)
      assert.equal(reads, 3, label)
      assert.equal(clock.now, 9_000_000 + 1_500, label)
    } finally {
      ctx.bridge.stop()
      ctx.stateFile.cleanup()
    }
  }
})

test('a foreground reply settles for legacy idle and completed host states', async () => {
  for (const state of ['idle', 'completed'] as const) {
    const label = state
    const clock = { now: 10_000_000 }
    const storage = memoryStorage({ mappings: DM_MAPPING })
    const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
    const deliveredRefs = new DeliveredRefStore(storage, 'default')
    let handoffBody = ''
    let handoffSent = false
    let reads = 0
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async sendHandoff(options) {
        handoffSent = true
        handoffBody = options.body
      },
      async readReply() {
        if (!handoffSent) return transcriptReply('done', [])
        reads += 1
        const dynamic = handoffBody
          .replace(HANDOFF_STATIC_PREFIX, '')
          .replace(/\n\[ref: m1\]$/, '')
        return transcriptReply(state, [
          { kind: 'message', role: 'user', text: 'earlier' },
          { kind: 'message', role: 'assistant', text: 'previous reply' },
          handoffEntry(dynamic, 'user-1', 'm1'),
          { kind: 'message', role: 'assistant', text: `answer for ${state}` }
        ])
      }
    }
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway,
        storage,
        openRuns,
        deliveredRefs,
        now: () => clock.now,
        sleep: async (ms) => {
          clock.now += ms
        },
        options: { pollIntervalMs: 500, replyTimeoutMs: 60_000, asyncAutoStart: false },
        config: { asyncPushEnabled: true }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), {
        allowed: true,
        accessLevel: 'full'
      })
      await settle(ctx.bridge)
      assert.equal(ctx.sent.length, 1, label)
      assert.deepEqual(ctx.sent[0]!.input, { markdown: `answer for ${state}` }, label)
      assert.equal(ctx.sent[0]!.options?.replyTo, 'm1', label)
      assert.equal(ctx.bridge.asyncWatcher.size, 0, label)
      assert.equal(openRuns.entries().length, 0, label)
      assert.equal(reads, 1, label)
      assert.equal(clock.now, 10_000_000, label)
    } finally {
      ctx.bridge.stop()
      ctx.stateFile.cleanup()
    }
  }
})

test('a foreground failure in a group sends only the generic notice without error details', async () => {
  const clock = { now: 4_000_000 }
  const storage = memoryStorage({ mappings: GROUP_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: failingForegroundGateway({
        chatId: 'chat-group',
        errorText: `token=${BAD_TOKEN} failed at /tmp/private/stack.txt`
      }),
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(group('m1', 'ou_user', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(texts.length, 1)
    assert.equal(texts[0], NOTIFY.asyncFailed)
    assert.equal(texts[0]!.includes(BAD_TOKEN), false)
    assert.equal(texts[0]!.includes('/tmp'), false)
    assert.equal(openRuns.entries().length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a foreground chat_closed ends the wait early with the generic closed notice', async () => {
  const clock = { now: 5_000_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: failingForegroundGateway({ chatClosed: true }),
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.equal(texts.length, 1)
    assert.ok(texts[0]!.startsWith(NOTIFY.asyncChatClosed))
    assert.equal(openRuns.entries().length, 0)
    assert.equal(clock.now, 5_000_000)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a background watch that later fails sends one sanitized notice and removes its open run', async () => {
  const clock = { now: 6_000_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  let handoffBody = ''
  let state = 'working'
  const entries: TranscriptEntry[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff(options) {
      handoffBody = options.body
    },
    async readReply() {
      return { text: null, state, entries: [...entries], limited: false }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 30, asyncTtlMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    assert.equal(openRuns.entries().length, 1)
    assert.ok(handoffBody.includes('[ref: m1]'))
    entries.push(
      { kind: 'message', role: 'user', text: handoffBody },
      { kind: 'error', text: `runner crashed: token=${BAD_TOKEN}` }
    )
    state = 'error'
    await ctx.bridge.asyncWatcher.pollOnce()
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    const failure = texts.find((text) => text.includes(NOTIFY.asyncFailed))
    assert.ok(failure)
    assert.equal(failure!.includes(BAD_TOKEN), false)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    await drainUntil(async () => openRuns.entries().length === 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('recall during sendHandoff never persists a resurrected open run', async () => {
  const clock = { now: 8_000_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const handoffEntered = deferred()
  const releaseHandoff = deferred()
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff() {
      handoffEntered.resolve()
      await releaseHandoff.promise
    },
    async readReply() {
      return { text: null, state: 'working', entries: [], limited: false }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), { allowed: true, accessLevel: 'full' })
    await handoffEntered.promise
    await ctx.bridge.handleRecall('m1', 'oc_dm_1')
    releaseHandoff.resolve()
    await settle(ctx.bridge)
    assert.equal(openRuns.entries().length, 0)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    const reloaded = new OpenRunStore(storage, 'default', { now: () => clock.now })
    await reloaded.load()
    assert.equal(reloaded.entries().length, 0)
  } finally {
    releaseHandoff.resolve()
    ctx.stateFile.cleanup()
  }
})

test('recall during the new-chat mapping write never persists an open run', async () => {
  const clock = { now: 8_500_000 }
  const storage = memoryStorage()
  const baseSet = storage.set.bind(storage)
  const mappingEntered = deferred()
  const releaseMapping = deferred()
  let pausedMapping = false
  storage.set = async (key, value) => {
    if (key === 'mappings' && !pausedMapping) {
      pausedMapping = true
      mappingEntered.resolve()
      await releaseMapping.promise
    }
    return baseSet(key, value)
  }
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const chats: BotChatView[] = [openChat('chat-old')]
  const gateway: BridgeGateway = {
    async listChats() {
      return chats.map((chat) => ({ ...chat }))
    },
    async sendHandoff({ chat, subject }) {
      if (chat === 'new') {
        chats.push({
          id: 'chat-new',
          title: orcaTitle(subject),
          lastActivityAt: 0,
          lastSaid: null,
          closed: false
        })
      }
    },
    async readReply() {
      return { text: null, state: 'working', entries: [], limited: false }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, newChatTimeoutMs: 500, newChatPollMs: 5, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    const message: IncomingMessage = { ...dm('m-new', 'hello'), chatId: 'oc_new_chat' }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await mappingEntered.promise
    await ctx.bridge.handleRecall('m-new', 'oc_new_chat')
    releaseMapping.resolve()
    await settle(ctx.bridge)
    assert.equal(openRuns.entries().length, 0)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    const reloaded = new OpenRunStore(storage, 'default', { now: () => clock.now })
    await reloaded.load()
    assert.equal(reloaded.entries().length, 0)
  } finally {
    releaseMapping.resolve()
    ctx.stateFile.cleanup()
  }
})

test('restart recovery preserves threadId, rootId and multi-bot/thread mapping keys', async () => {
  const clock = { now: 9_000_000 }
  const storage = memoryStorage({
    mappings: {
      'oc_group\u0000thread:om_root': { orcaChatId: 'chat-group', updatedAt: 1 },
      'oc_helper\u0000Helper': { orcaChatId: 'chat-helper', updatedAt: 1 },
      'oc_group\u0000Helper\u0000thread:om_root': { orcaChatId: 'chat-group', updatedAt: 1 }
    }
  })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const baselineHash = hashTranscriptAnchor(emptyTranscriptSnapshot())
  const base = {
    bot: 'TestBot',
    chatType: 'group' as const,
    chatId: 'oc_group',
    senderId: 'ou_user',
    mentioned: true,
    baselineCount: 0,
    baselineEntryHash: baselineHash,
    startedAt: clock.now,
    turnStartedAt: clock.now,
    ttlMs: 30 * 60_000
  }
  await openRuns.put(
    recoveryRecord({
      ...base,
      key: 'oc_group\u0000thread:om_root',
      orcaChatId: 'chat-group',
      messageId: 'm-thread',
      handoffRef: 'r-thread',
      threadId: 'omt_thread',
      rootId: 'om_root'
    })
  )
  await openRuns.put(
    recoveryRecord({
      ...base,
      key: 'oc_helper\u0000Helper',
      bot: 'Helper',
      chatType: 'p2p',
      chatId: 'oc_helper',
      orcaChatId: 'chat-helper',
      messageId: 'm-helper',
      handoffRef: 'r-helper'
    })
  )
  await openRuns.put(
    recoveryRecord({
      ...base,
      key: 'oc_group\u0000Helper\u0000thread:om_root',
      bot: 'Helper',
      orcaChatId: 'chat-group',
      messageId: 'm-helper-thread',
      handoffRef: 'r-helper-thread',
      threadId: 'omt_thread',
      rootId: 'om_root'
    })
  )
  const ctx = setup(
    { bots: [], chats: [] },
    {
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.equal(await ctx.bridge.recoverOpenRuns(), 3)
    for (const key of [
      'oc_group\u0000thread:om_root',
      'oc_helper\u0000Helper',
      'oc_group\u0000Helper\u0000thread:om_root'
    ]) {
      assert.equal(ctx.bridge.asyncWatcher.has(key), true, `missing recovered watch ${key}`)
    }
    const watches = (
      ctx.bridge.asyncWatcher as unknown as {
        watches: Map<string, { item: { threadId?: string; rootId?: string } }>
      }
    ).watches
    const threaded = watches.get('oc_group\u0000thread:om_root')!.item
    assert.equal(threaded.threadId, 'omt_thread')
    assert.equal(threaded.rootId, 'om_root')
    const helperThread = watches.get('oc_group\u0000Helper\u0000thread:om_root')!.item
    assert.equal(helperThread.threadId, 'omt_thread')
    assert.equal(helperThread.rootId, 'om_root')
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a stop after async text succeeds records deliveredRefs and prevents text resend after restart', async () => {
  const clock = { now: 9_500_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const turn = asyncTurnGateway('chat-1')
  const image = Buffer.from('89504e470d0a1a0a', 'hex')
  let bridgeRef: { stop(): void } | null = null
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 30, asyncTtlMs: 60_000 },
      config: { asyncPushEnabled: true },
      outboundImages: {
        async collect() {
          return { text: 'late text', images: [{ source: image }] }
        }
      },
      onSend: async (_chatId, input) => {
        if ('image' in input) bridgeRef?.stop()
      }
    }
  )
  bridgeRef = ctx.bridge
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m1', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    assert.equal(openRuns.entries().length, 1)
    turn.answer('late text ![pic](/tmp/a.png)')
    await ctx.bridge.asyncWatcher.pollOnce()
    await drainUntil(async () => openRuns.entries().length === 0)
    assert.equal(openRuns.entries().length, 0)
    assert.equal(deliveredRefs.has('m1'), true)
    const textSends = ctx.sent.filter((record) =>
      JSON.stringify(record.input).includes('late text')
    )
    assert.equal(textSends.length, 1)
    assert.equal(ctx.sent.some((record) => 'image' in record.input), true)

    const openRuns2 = new OpenRunStore(storage, 'default', { now: () => clock.now })
    const deliveredRefs2 = new DeliveredRefStore(storage, 'default')
    const ctx2 = setup(
      { bots: [], chats: [] },
      {
        gateway: turn.gateway,
        storage,
        openRuns: openRuns2,
        deliveredRefs: deliveredRefs2,
        now: () => clock.now,
        sleep: async (ms) => {
          clock.now += ms
        },
        config: { asyncPushEnabled: true }
      }
    )
    try {
      assert.equal(await ctx2.bridge.recoverOpenRuns(), 0)
      assert.equal(ctx2.bridge.asyncWatcher.size, 0)
      await ctx2.bridge.asyncWatcher.pollOnce()
      const resent = ctx2.sent.filter((record) =>
        JSON.stringify(record.input).includes('late text')
      )
      assert.equal(resent.length, 0)
      assert.equal(openRuns2.entries().length, 0)
    } finally {
      ctx2.stateFile.cleanup()
    }
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('recall during new-chat discovery never writes a mapping or open run', async () => {
  const clock = { now: 8_750_000 }
  const storage = memoryStorage()
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const discoveryEntered = deferred()
  const releaseDiscovery = deferred()
  const chats: BotChatView[] = [openChat('chat-old')]
  let listCalls = 0
  const gateway: BridgeGateway = {
    async listChats() {
      listCalls += 1
      if (listCalls === 2) {
        discoveryEntered.resolve()
        await releaseDiscovery.promise
      }
      return chats.map((chat) => ({ ...chat }))
    },
    async sendHandoff({ chat, subject }) {
      if (chat === 'new') {
        chats.push({
          id: 'chat-new',
          title: orcaTitle(subject),
          lastActivityAt: 0,
          lastSaid: null,
          closed: false
        })
      }
    },
    async readReply() {
      return { text: null, state: 'working', entries: [], limited: false }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, newChatTimeoutMs: 500, newChatPollMs: 5, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    const message: IncomingMessage = { ...dm('m-discovery-recall', 'hello'), chatId: 'oc_discovery' }
    assert.deepEqual(await ctx.bridge.handleMessage(message), { allowed: true, accessLevel: 'full' })
    await discoveryEntered.promise
    await ctx.bridge.handleRecall('m-discovery-recall', 'oc_discovery')
    releaseDiscovery.resolve()
    await settle(ctx.bridge)
    assert.equal(openRuns.entries().length, 0)
    assert.equal(await ctx.mappings.get('oc_discovery'), null)
  } finally {
    releaseDiscovery.resolve()
    ctx.stateFile.cleanup()
  }
})

function parkedForegroundGateway(
  messageId: string,
  outcome: { kind: 'reply'; text: string } | { kind: 'error'; text: string },
  chatId = 'chat-1'
): { gateway: BridgeGateway; waitEntered: Promise<void>; release: () => void } {
  let handoffBody = ''
  let handoffSent = false
  const entered = deferred()
  const released = deferred()
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat(chatId)]
    },
    async sendHandoff(options) {
      handoffSent = true
      handoffBody = options.body
    },
    async readReply() {
      if (!handoffSent) return { text: null, state: 'done', entries: [], limited: false }
      entered.resolve()
      await released.promise
      const dynamic = handoffBody
        .replace(HANDOFF_STATIC_PREFIX, '')
        .replace(new RegExp(`\\n\\[ref: ${messageId}\\]$`), '')
      if (outcome.kind === 'reply') {
        return {
          text: null,
          state: 'done',
          entries: [
            handoffEntry(dynamic, 'user-1', messageId),
            { kind: 'message', role: 'assistant', text: outcome.text }
          ],
          limited: false
        }
      }
      return {
        text: null,
        state: 'error',
        entries: [
          handoffEntry(dynamic, 'user-1', messageId),
          { kind: 'error', text: outcome.text }
        ],
        limited: false
      }
    }
  }
  return { gateway, waitEntered: entered.promise, release: released.resolve }
}

test('recovery during a parked foreground wait skips the active session and sends one normal reply', async () => {
  const clock = { now: 10_000_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const parked = parkedForegroundGateway('m-fg', {
    kind: 'reply',
    text: 'foreground reply'
  })
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: parked.gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-fg', 'hello')), { allowed: true, accessLevel: 'full' })
    await parked.waitEntered
    assert.equal(openRuns.entries().length, 1)
    assert.equal(await ctx.bridge.recoverOpenRuns(), 0)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(
      openRuns.entries().length,
      1,
      'an active foreground run must keep its persisted record'
    )
    parked.release()
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(openRuns.entries().length, 0)
    assert.equal(deliveredRefs.has('m-fg'), true)
    const replies = ctx.sent.filter((record) =>
      JSON.stringify(record.input).includes('foreground reply')
    )
    assert.equal(replies.length, 1)
  } finally {
    parked.release()
    ctx.stateFile.cleanup()
  }
})

test('recovery during a parked foreground wait skips the active session and sends one failure notice', async () => {
  const clock = { now: 10_500_000 }
  const storage = memoryStorage({ mappings: DM_MAPPING })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const parked = parkedForegroundGateway('m-fail-fg', {
    kind: 'error',
    text: 'foreground failed boom'
  })
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: parked.gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-fail-fg', 'hello')), { allowed: true, accessLevel: 'full' })
    await parked.waitEntered
    assert.equal(openRuns.entries().length, 1)
    assert.equal(await ctx.bridge.recoverOpenRuns(), 0)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(openRuns.entries().length, 1)
    parked.release()
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(openRuns.entries().length, 0)
    assert.equal(deliveredRefs.has('m-fail-fg'), false)
    const notices = ctx.sent
      .map(textOf)
      .filter((text): text is string => text !== null && text.startsWith(NOTIFY.asyncFailed))
    assert.equal(notices.length, 1)
    assert.equal(
      ctx.sent.some((record) => JSON.stringify(record.input).includes(NOTIFY.timedOut)),
      false
    )
  } finally {
    parked.release()
    ctx.stateFile.cleanup()
  }
})

test('recovery removes persisted rows whose mapping is missing or points at another Orca chat', async () => {
  const clock = { now: 11_000_000 }
  const storage = memoryStorage({
    mappings: {
      oc_dm_bound: { orcaChatId: 'chat-new', updatedAt: 2 },
      oc_dm_ok: { orcaChatId: 'chat-1', updatedAt: 1 }
    }
  })
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const base = {
    startedAt: clock.now,
    turnStartedAt: clock.now,
    ttlMs: 30 * 60_000
  }
  await openRuns.put(
    recoveryRecord({
      ...base,
      key: 'oc_dm_bound',
      chatId: 'oc_dm_bound',
      orcaChatId: 'chat-old',
      messageId: 'm-bound',
      handoffRef: 'r-bound'
    })
  )
  await openRuns.put(
    recoveryRecord({
      ...base,
      key: 'oc_dm_missing',
      chatId: 'oc_dm_missing',
      orcaChatId: 'chat-old',
      messageId: 'm-missing',
      handoffRef: 'r-missing'
    })
  )
  await openRuns.put(
    recoveryRecord({
      ...base,
      key: 'oc_dm_ok',
      chatId: 'oc_dm_ok',
      orcaChatId: 'chat-1',
      messageId: 'm-ok',
      handoffRef: 'r-ok'
    })
  )
  const ctx = setup(
    { bots: [], chats: [] },
    {
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.equal(await ctx.bridge.recoverOpenRuns(), 1)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    assert.equal(ctx.bridge.asyncWatcher.has('oc_dm_ok'), true)
    assert.deepEqual(openRuns.entries().map((run) => run.key), ['oc_dm_ok'])
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('recovery fails closed when delivered refs cannot be read and retries once readable', async () => {
  const clock = { now: 12_000_000 }
  const base = memoryStorage({
    mappings: DM_MAPPING,
    deliveredRefs: [{ ref: 'old-ref', messageId: 'm-old' }]
  })
  let failDeliveredRead = true
  const storage = {
    ...base,
    async get(key: string) {
      if (failDeliveredRead && key.startsWith('deliveredRefs')) throw new Error('read failed')
      return base.get(key)
    }
  }
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  await openRuns.put(
    recoveryRecord({
      key: 'oc_dm_1',
      chatId: 'oc_dm_1',
      orcaChatId: 'chat-1',
      messageId: 'm-retry',
      handoffRef: 'r-retry',
      startedAt: clock.now,
      turnStartedAt: clock.now
    })
  )
  const answerEntries: TranscriptEntry[] = [
    { kind: 'message', role: 'user', text: 'handoff [ref: r-retry]' },
    { kind: 'message', role: 'assistant', text: 'after read retry' }
  ]
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff() {},
    async readReply() {
      return { text: null, state: 'done', entries: answerEntries, limited: false }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.equal(await ctx.bridge.recoverOpenRuns(), 0)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(openRuns.entries().length, 1)
    assert.equal(ctx.sent.length, 0)
    failDeliveredRead = false
    assert.equal(await ctx.bridge.recoverOpenRuns(), 1)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(
      ctx.sent.some((record) => JSON.stringify(record.input).includes('after read retry')),
      true
    )
    assert.equal(openRuns.entries().length, 0)
    assert.equal(deliveredRefs.has('r-retry'), true)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a first openRuns read failure still loads delivered refs and blocks duplicate foreground delivery', async () => {
  const clock = { now: 12_500_000 }
  const base = memoryStorage({ mappings: DM_MAPPING })
  await new DeliveredRefStore(base, 'default').remember('m-fg-dup', 'm-fg-dup')
  let openReadFailures = 0
  let deliveredReads = 0
  const storage: MemoryStorage = {
    data: base.data,
    async get(key) {
      if (key.startsWith('openRuns') && openReadFailures === 0) {
        openReadFailures += 1
        throw new Error('openRuns read failed')
      }
      if (key.startsWith('deliveredRefs')) deliveredReads += 1
      return base.get(key)
    },
    async set(key, value) {
      return base.set(key, value)
    },
    async delete(key) {
      base.data.delete(key)
    }
  }
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  let handoffBody = ''
  let handoffSent = false
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff({ body }) {
      handoffBody = body
      handoffSent = true
    },
    async readReply() {
      if (!handoffSent) return { text: null, state: 'done', entries: [], limited: false }
      const dynamic = handoffBody
        .replace(HANDOFF_STATIC_PREFIX, '')
        .replace(/\n\[ref: m-fg-dup\]$/, '')
      return {
        text: null,
        state: 'done',
        entries: [
          handoffEntry(dynamic, 'user-1', 'm-fg-dup'),
          { kind: 'message', role: 'assistant', text: 'duplicate foreground reply' }
        ],
        limited: false
      }
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.equal(await ctx.bridge.recoverOpenRuns(), 0)
    assert.equal(openReadFailures, 1)
    assert.equal(deliveredReads, 1, 'delivered refs must still load when openRuns fails')
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-fg-dup', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(
      ctx.sent.some((record) => JSON.stringify(record.input).includes('duplicate foreground reply')),
      false
    )
    assert.equal(deliveredReads, 1, 'a loaded delivered-ref ring must not re-read storage')
    assert.equal(openRuns.entries().length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('a first openRuns read failure still loads delivered refs and blocks duplicate background delivery', async () => {
  const clock = { now: 13_500_000 }
  const base = memoryStorage({ mappings: DM_MAPPING })
  await new DeliveredRefStore(base, 'default').remember('m-bg-dup', 'm-bg-dup')
  let openReadFailures = 0
  let deliveredReads = 0
  const storage: MemoryStorage = {
    data: base.data,
    async get(key) {
      if (key.startsWith('openRuns') && openReadFailures === 0) {
        openReadFailures += 1
        throw new Error('openRuns read failed')
      }
      if (key.startsWith('deliveredRefs')) deliveredReads += 1
      return base.get(key)
    },
    async set(key, value) {
      return base.set(key, value)
    },
    async delete(key) {
      base.data.delete(key)
    }
  }
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const turn = asyncTurnGateway('chat-1')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 30, asyncTtlMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.equal(await ctx.bridge.recoverOpenRuns(), 0)
    assert.equal(openReadFailures, 1)
    assert.equal(deliveredReads, 1, 'delivered refs must still load when openRuns fails')
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-bg-dup', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    turn.answer('duplicate background reply', 'm-bg-dup', 'user-1')
    await ctx.bridge.asyncWatcher.pollOnce()
    assert.equal(
      ctx.sent.some((record) => JSON.stringify(record.input).includes('duplicate background reply')),
      false
    )
    assert.equal(deliveredReads, 1, 'a loaded delivered-ref ring must not re-read storage')
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(openRuns.entries().length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('background delivery gates suppress duplicate replies and terminal notices already delivered', async () => {
  const clock = { now: 13_000_000 }
  for (const kind of ['reply', 'error'] as const) {
    const storage = memoryStorage({ mappings: DM_MAPPING })
    const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
    const deliveredRefs = new DeliveredRefStore(storage, 'default')
    await openRuns.put(
      recoveryRecord({
        key: 'oc_dm_1',
        chatId: 'oc_dm_1',
        orcaChatId: 'chat-1',
        messageId: `m-dup-${kind}`,
        handoffRef: 'r-dup',
        startedAt: clock.now,
        turnStartedAt: clock.now
      })
    )
    const entries: TranscriptEntry[] =
      kind === 'reply'
        ? [
            { kind: 'message', role: 'user', text: 'handoff [ref: r-dup]' },
            { kind: 'message', role: 'assistant', text: 'duplicate background answer' }
          ]
        : [
            { kind: 'message', role: 'user', text: 'handoff [ref: r-dup]' },
            { kind: 'error', text: 'duplicate background failure' }
          ]
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async sendHandoff() {},
      async readReply() {
        return {
          text: null,
          state: kind === 'reply' ? 'done' : 'error',
          entries,
          limited: false
        }
      }
    }
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway,
        storage,
        openRuns,
        deliveredRefs,
        now: () => clock.now,
        sleep: async (ms) => {
          clock.now += ms
        },
        options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
        config: { asyncPushEnabled: true }
      }
    )
    try {
      assert.equal(await ctx.bridge.recoverOpenRuns(), 1)
      assert.equal(ctx.bridge.asyncWatcher.size, 1)
      await deliveredRefs.remember('r-dup', `m-dup-${kind}`)
      await ctx.bridge.asyncWatcher.pollOnce()
      assert.equal(ctx.bridge.asyncWatcher.size, 0)
      assert.equal(openRuns.entries().length, 0)
      assert.equal(ctx.sent.length, 0)
    } finally {
      ctx.stateFile.cleanup()
    }
  }
})

test('foreground reply and failure gates suppress duplicates already in deliveredRefs', async () => {
  const clock = { now: 14_000_000 }
  for (const kind of ['reply', 'error'] as const) {
    const messageId = `m-dup-fg-${kind}`
    const storage = memoryStorage({ mappings: DM_MAPPING })
    const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
    const deliveredRefs = new DeliveredRefStore(storage, 'default')
    await deliveredRefs.remember(messageId, messageId)
    let handoffSent = false
    const gateway: BridgeGateway = {
      async listChats() {
        return [openChat('chat-1')]
      },
      async sendHandoff() {
        handoffSent = true
      },
      async readReply() {
        if (!handoffSent) return { text: null, state: 'done', entries: [], limited: false }
        const entries: TranscriptEntry[] = [
          { kind: 'message', role: 'user', text: `handoff [ref: ${messageId}]` },
          kind === 'reply'
            ? { kind: 'message', role: 'assistant', text: 'duplicate foreground answer' }
            : { kind: 'error', text: 'duplicate foreground failure' }
        ]
        return {
          text: null,
          state: kind === 'reply' ? 'done' : 'error',
          entries,
          limited: false
        }
      }
    }
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway,
        storage,
        openRuns,
        deliveredRefs,
        now: () => clock.now,
        sleep: async (ms) => {
          clock.now += ms
        },
        options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
        config: { asyncPushEnabled: true }
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm(messageId, 'hello')), { allowed: true, accessLevel: 'full' })
      await settle(ctx.bridge)
      assert.equal(ctx.bridge.asyncWatcher.size, 0)
      assert.equal(openRuns.entries().length, 0)
      assert.equal(ctx.sent.length, 0)
    } finally {
      ctx.stateFile.cleanup()
    }
  }
})

test('a transient delivered-ref read failure in a foreground forward sends nothing and retries once readable', async () => {
  const clock = { now: 15_000_000 }
  const base = memoryStorage({ mappings: DM_MAPPING })
  let failDeliveredRead = true
  let deliveredWrites = 0
  const storage: MemoryStorage = {
    data: base.data,
    async get(key) {
      if (failDeliveredRead && key.startsWith('deliveredRefs')) throw new Error('read failed')
      return base.get(key)
    },
    async set(key, value) {
      if (key.startsWith('deliveredRefs')) deliveredWrites += 1
      return base.set(key, value)
    },
    async delete(key) {
      base.data.delete(key)
    }
  }
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const parked = parkedForegroundGateway('m-fg-transient', {
    kind: 'reply',
    text: 'foreground retry answer'
  })
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: parked.gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-fg-transient', 'hello')), { allowed: true, accessLevel: 'full' })
    await parked.waitEntered
    parked.release()
    await settle(ctx.bridge)
    // Unknown delivered state: fail closed. No reply, no failure notice, no
    // delivered-ref write, and the open run stays for a later retry.
    assert.equal(ctx.sent.length, 0, 'nothing may be sent while delivered state is unknown')
    assert.equal(deliveredWrites, 0, 'deliveredRefs must not be polluted')
    assert.equal(deliveredRefs.has('m-fg-transient'), false)
    assert.equal(openRuns.entries().length, 1)
    assert.equal(ctx.bridge.asyncWatcher.size, 1, 'a retry watch keeps the reply eligible')

    failDeliveredRead = false
    await ctx.bridge.asyncWatcher.pollOnce()
    await drainUntil(async () => openRuns.entries().length === 0)
    const replies = ctx.sent.filter((record) =>
      JSON.stringify(record.input).includes('foreground retry answer')
    )
    assert.equal(replies.length, 1, 'the recovered poll delivers exactly once')
    assert.equal(deliveredRefs.has('m-fg-transient'), true)
    assert.equal(deliveredRefs.entries().length, 1)
    assert.ok(deliveredWrites >= 1)
    assert.equal(openRuns.entries().length, 0)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
  } finally {
    parked.release()
    ctx.stateFile.cleanup()
  }
})

test('a foreground unknown delivered-ref read with async push disabled ends failed and error, not timeout', async () => {
  for (const withProgress of [false, true]) {
    const clock = { now: 17_000_000 }
    const base = memoryStorage({ mappings: DM_MAPPING })
    let deliveredWrites = 0
    const storage: MemoryStorage = {
      data: base.data,
      async get(key) {
        if (key.startsWith('deliveredRefs')) throw new Error('read failed')
        return base.get(key)
      },
      async set(key, value) {
        if (key.startsWith('deliveredRefs')) deliveredWrites += 1
        return base.set(key, value)
      },
      async delete(key) {
        base.data.delete(key)
      }
    }
    const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
    const deliveredRefs = new DeliveredRefStore(storage, 'default')
    const parked = parkedForegroundGateway('m-fg-unknown-off', {
      kind: 'reply',
      text: 'must not send'
    })
    const tasks = taskRecorder()
    const ctx = setup(
      { bots: [], chats: [] },
      {
        gateway: parked.gateway,
        storage,
        openRuns,
        deliveredRefs,
        observer: tasks.observer,
        now: () => clock.now,
        sleep: async (ms) => {
          clock.now += ms
        },
        options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
        config: { asyncPushEnabled: false },
        ...(withProgress ? { progress: true } : {})
      }
    )
    try {
      assert.deepEqual(await ctx.bridge.handleMessage(dm('m-fg-unknown-off', 'hello')), { allowed: true, accessLevel: 'full' })
      await parked.waitEntered
      parked.release()
      await settle(ctx.bridge)
      // Fail closed with async retry unavailable: no reply, no failure notice,
      // no delivered-ref write, and the open run stays for reconnect recovery.
      assert.equal(
        ctx.sent.some((record) => JSON.stringify(record.input).includes('must not send')),
        false
      )
      assert.equal(ctx.sent.some((record) => textOf(record) !== null), false)
      if (!withProgress) assert.equal(ctx.sent.length, 0)
      assert.equal(deliveredWrites, 0, 'deliveredRefs must not be polluted')
      assert.equal(deliveredRefs.has('m-fg-unknown-off'), false)
      assert.equal(deliveredRefs.entries().length, 0)
      assert.equal(openRuns.entries().length, 1)
      assert.equal(ctx.bridge.asyncWatcher.size, 0)
      assert.deepEqual(
        tasks.finishes,
        [{ id: 'm-fg-unknown-off', outcome: 'error' }],
        'without an async retry the task is error, never timeout'
      )
      if (withProgress) {
        const last = cardHeader(ctx.updates.at(-1)!.card)
        assert.equal(last.template, 'red')
        assert.equal(last.title.content, '❌ 回复转发失败')
        assert.equal(
          JSON.stringify(ctx.updates.at(-1)!.card).includes('等待超时'),
          false,
          'the progress card must not stay in timeout state'
        )
      }
    } finally {
      parked.release()
      ctx.stateFile.cleanup()
    }
  }
})

test('a recall during the unknown delivered-ref progress finish registers no watch and no timeout finish', async () => {
  const clock = { now: 18_000_000 }
  const base = memoryStorage({ mappings: DM_MAPPING })
  const storage: MemoryStorage = {
    data: base.data,
    async get(key) {
      if (key.startsWith('deliveredRefs')) throw new Error('read failed')
      return base.get(key)
    },
    async set(key, value) {
      return base.set(key, value)
    },
    async delete(key) {
      base.data.delete(key)
    }
  }
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const parked = parkedForegroundGateway('m-fg-unknown-recall', {
    kind: 'reply',
    text: 'must not send'
  })
  const tasks = taskRecorder()
  const finishUpdateEntered = deferred()
  const releaseFinishUpdate = deferred()
  let heldFinishUpdate = false
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: parked.gateway,
      storage,
      openRuns,
      deliveredRefs,
      observer: tasks.observer,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 60_000 },
      config: { asyncPushEnabled: true },
      progress: true,
      channelOverrides: {
        async updateCard(_messageId, card) {
          if (JSON.stringify(card).includes('等待超时')) {
            heldFinishUpdate = true
            finishUpdateEntered.resolve()
            await releaseFinishUpdate.promise
          }
        }
      }
    }
  )
  try {
    const handling = ctx.bridge.handleMessage(dm('m-fg-unknown-recall', 'hello'))
    await parked.waitEntered
    parked.release()
    await finishUpdateEntered.promise
    assert.equal(heldFinishUpdate, true)
    await ctx.bridge.handleRecall('m-fg-unknown-recall', 'oc_dm_1')
    releaseFinishUpdate.resolve()
    assert.deepEqual(await handling, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
    assert.equal(
      tasks.finishes.some((finish) => finish.outcome === 'timeout'),
      false,
      'a recalled turn must not be marked timeout after the unknown progress finish'
    )
  } finally {
    releaseFinishUpdate.resolve()
    parked.release()
    ctx.stateFile.cleanup()
  }
})

test('a transient delivered-ref read failure in an async reply keeps the watch and retries once readable', async () => {
  const clock = { now: 16_000_000 }
  const base = memoryStorage({ mappings: DM_MAPPING })
  let failDeliveredRead = true
  let deliveredWrites = 0
  const storage: MemoryStorage = {
    data: base.data,
    async get(key) {
      if (failDeliveredRead && key.startsWith('deliveredRefs')) throw new Error('read failed')
      return base.get(key)
    },
    async set(key, value) {
      if (key.startsWith('deliveredRefs')) deliveredWrites += 1
      return base.set(key, value)
    },
    async delete(key) {
      base.data.delete(key)
    }
  }
  const openRuns = new OpenRunStore(storage, 'default', { now: () => clock.now })
  const deliveredRefs = new DeliveredRefStore(storage, 'default')
  const turn = asyncTurnGateway('chat-1')
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: turn.gateway,
      storage,
      openRuns,
      deliveredRefs,
      now: () => clock.now,
      sleep: async (ms) => {
        clock.now += ms
      },
      options: { pollIntervalMs: 500, replyTimeoutMs: 30, asyncTtlMs: 60_000 },
      config: { asyncPushEnabled: true }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m-bg-transient', 'hello')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)
    assert.equal(openRuns.entries().length, 1)
    const sentBefore = ctx.sent.length

    turn.answer('async retry answer', 'm-bg-transient', 'user-1')
    await ctx.bridge.asyncWatcher.pollOnce()
    // Unknown delivered state: no send, no remember, no settleDone, and the
    // watch is re-registered so the next poll can deliver.
    assert.equal(ctx.sent.length, sentBefore, 'no async push may go out while unknown')
    assert.equal(deliveredWrites, 0, 'deliveredRefs must not be polluted')
    assert.equal(deliveredRefs.has('m-bg-transient'), false)
    assert.equal(openRuns.entries().length, 1)
    assert.equal(ctx.bridge.asyncWatcher.size, 1)

    failDeliveredRead = false
    await ctx.bridge.asyncWatcher.pollOnce()
    await drainUntil(async () => openRuns.entries().length === 0)
    const pushes = ctx.sent.filter((record) =>
      JSON.stringify(record.input).includes('async retry answer')
    )
    assert.equal(pushes.length, 1, 'the recovered poll delivers exactly once')
    assert.equal(deliveredRefs.has('m-bg-transient'), true)
    assert.equal(deliveredRefs.entries().length, 1)
    assert.ok(deliveredWrites >= 1)
    assert.equal(openRuns.entries().length, 0)
    assert.equal(ctx.bridge.asyncWatcher.size, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('stop button on a progress card authorizes the sender, rewrites stopped and removes it', async () => {
  const readStarted = deferred()
  const release = deferred()
  const handoffs: string[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff({ body }) {
      handoffs.push(body)
    },
    async readReply() {
      if (handoffs.length === 0) return emptyRead('done')
      readStarted.resolve()
      await release.promise
      return emptyRead('working')
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: DM_MAPPING,
      progress: true,
      profileId: 'default',
      config: { dmAllowlist: ['ou_user', 'ou_trusted'] }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_stop_progress', 'long task')), {
      allowed: true,
      accessLevel: 'full'
    })
    await readStarted.promise
    assert.equal(ctx.sent.length, 1)
    const working = JSON.stringify(ctx.sent[0]!.input)
    assert.match(working, /停止等待/)
    assert.match(working, /orca_turn_stop/)
    assert.match(working, /m_stop_progress/)
    assert.match(working, /"profileId":"default"/)

    // A non-allowlisted stranger is refused before anything is cancelled.
    assert.deepEqual(
      await ctx.bridge.stopTurnByMessage({
        messageId: 'm_stop_progress',
        profileId: 'default',
        operatorOpenId: 'ou_stranger'
      }),
      { ok: false, reason: 'forbidden' }
    )
    // A wrong profile id is refused even for an otherwise allowed operator.
    assert.deepEqual(
      await ctx.bridge.stopTurnByMessage({
        messageId: 'm_stop_progress',
        profileId: 'other',
        operatorOpenId: 'ou_trusted'
      }),
      { ok: false, reason: 'forbidden' }
    )
    // An explicitly allowlisted DM owner who is not the trigger sender may stop.
    assert.deepEqual(
      await ctx.bridge.stopTurnByMessage({
        messageId: 'm_stop_progress',
        profileId: 'default',
        operatorOpenId: 'ou_trusted'
      }),
      { ok: true }
    )
    release.resolve()
    await settle(ctx.bridge)

    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.deepEqual(texts, [], 'a stopped turn must not send a reply or timeout notice')
    assert.equal(ctx.updates.length, 1)
    const stopped = ctx.updates[0]!.card as { header: { template: string; title: { content: string } } }
    assert.equal(stopped.header.template, 'grey')
    assert.equal(stopped.header.title.content, '⏹ 已停止')
    const rendered = JSON.stringify(ctx.updates[0]!.card)
    assert.doesNotMatch(rendered, /停止等待/)
    assert.doesNotMatch(rendered, /orca_turn_stop/)

    // Once the turn is stopped it is gone even for the original sender.
    assert.deepEqual(
      await ctx.bridge.stopTurnByMessage({
        messageId: 'm_stop_progress',
        profileId: 'default',
        operatorOpenId: 'ou_user'
      }),
      { ok: false, reason: 'not_found' }
    )
  } finally {
    release.resolve()
    ctx.stateFile.cleanup()
  }
})

test('stop button accepts the original trigger sender and refuses unknown turns', async () => {
  const readStarted = deferred()
  const release = deferred()
  let handoffSent = false
  const handoffs: string[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff({ body }) {
      handoffs.push(body)
      handoffSent = true
    },
    async readReply() {
      if (!handoffSent) return emptyRead('done')
      readStarted.resolve()
      await release.promise
      return emptyRead('working')
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    { gateway, mappings: DM_MAPPING, profileId: 'default' }
  )
  try {
    assert.deepEqual(
      await ctx.bridge.stopTurnByMessage({
        messageId: 'm_unknown_turn',
        profileId: 'default',
        operatorOpenId: 'ou_stranger'
      }),
      { ok: false, reason: 'forbidden' }
    )
    const unknown = await ctx.bridge.stopTurnByMessage({
      messageId: 'm_unknown_turn',
      profileId: 'default',
      operatorOpenId: 'ou_user'
    })
    assert.deepEqual(unknown, { ok: false, reason: 'not_found' })

    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_sender_stop', 'work')), { allowed: true, accessLevel: 'full' })
    await readStarted.promise
    assert.deepEqual(
      await ctx.bridge.stopTurnByMessage({
        messageId: 'm_sender_stop',
        profileId: 'default',
        operatorOpenId: 'ou_user'
      }),
      { ok: true }
    )
    release.resolve()
    await settle(ctx.bridge)
    assert.equal(handoffs.length, 1)
  } finally {
    release.resolve()
    ctx.stateFile.cleanup()
  }
})

test('/stop preempts the queue, cancels the running turn and queued messages, and replies once', async () => {
  const readStarted = deferred()
  const release = deferred()
  const handoffs: string[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff({ body }) {
      handoffs.push(body)
    },
    async readReply() {
      if (handoffs.length === 0) return emptyRead('done')
      readStarted.resolve()
      await release.promise
      return emptyRead('working')
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    { gateway, mappings: DM_MAPPING, options: { replyTimeoutMs: 60_000 } }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_run', 'first long task')), {
      allowed: true,
      accessLevel: 'full'
    })
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_queue', 'queued task')), {
      allowed: true,
      accessLevel: 'full'
    })
    await readStarted.promise
    // `/stop` must not wait behind the running turn it has to cancel.
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_stop_cmd', '/stop')), { allowed: true, accessLevel: 'full' })
    release.resolve()
    await settle(ctx.bridge)

    assert.equal(handoffs.length, 1, 'the queued task never reaches the agent')
    assert.match(handoffs[0]!, /first long task/)
    assert.equal(handoffs.some((body) => body.includes('queued task')), false)
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.deepEqual(texts, ['已停止当前会话的 2 个任务。'])
    assert.ok(ctx.logs.includes('已通过 /stop 停止 2 个任务。'))
  } finally {
    release.resolve()
    ctx.stateFile.cleanup()
  }
})

test('/stop cancels routed-bot running, queued and async tasks in the same DM chat', async () => {
  const readStarted = deferred()
  const release = deferred()
  const handoffs: string[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff({ body }) {
      handoffs.push(body)
    },
    async readReply() {
      if (handoffs.length === 0) return emptyRead('done')
      readStarted.resolve()
      await release.promise
      return emptyRead('working')
    }
  }
  const routedKey = 'oc_dm_1\u0000OtherBot'
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: {
        ...DM_MAPPING,
        [routedKey]: { orcaChatId: 'chat-1', updatedAt: 1 }
      },
      config: { routableBots: ['OtherBot'] },
      options: { replyTimeoutMs: 60_000 }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_run', '/OtherBot long routed task')), {
      allowed: true,
      accessLevel: 'full'
    })
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_queue', '/OtherBot queued routed task')), {
      allowed: true,
      accessLevel: 'full'
    })
    await readStarted.promise
    ctx.bridge.asyncWatcher.register({
      key: routedKey,
      bot: 'OtherBot',
      orcaChatId: 'chat-1',
      item: dm('m_async', '/OtherBot async routed task'),
      body: 'body',
      baseline: { count: 0, newestAssistant: null, newestEntry: '' }
    })
    assert.equal(ctx.bridge.asyncWatcher.size, 1)

    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_stop_cmd', '/stop')), { allowed: true, accessLevel: 'full' })
    release.resolve()
    await settle(ctx.bridge)

    assert.equal(handoffs.length, 1, 'only the already-running routed task reached the bot')
    assert.match(handoffs[0]!, /long routed task/)
    assert.equal(
      handoffs.some((body) => body.includes('queued routed task')),
      false,
      'the queued routed task is cancelled'
    )
    assert.equal(
      handoffs.some((body) => body.includes('async routed task')),
      false
    )
    assert.equal(ctx.bridge.asyncWatcher.size, 0, 'the routed async watch is cancelled')
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.ok(
      texts.includes('已停止当前会话的 3 个任务。'),
      'running, queued and async tasks are all counted'
    )
  } finally {
    release.resolve()
    ctx.stateFile.cleanup()
  }
})

test('/stop in one group topic cancels routed-bot tasks only in that topic', async () => {
  const readStarted = deferred()
  const release = deferred()
  const handoffs: Array<{ chat: string; body: string }> = []
  let chatAHandedOff = false
  let chatBBody = ''
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-a'), openChat('chat-b')]
    },
    async sendHandoff({ chat, body }) {
      handoffs.push({ chat, body })
      if (chat === 'chat-a') chatAHandedOff = true
      if (chat === 'chat-b') chatBBody = body
    },
    async readReply(chatId) {
      if (chatId === 'chat-a') {
        if (!chatAHandedOff) return emptyRead('done')
        readStarted.resolve()
        await release.promise
        return emptyRead('working')
      }
      if (!chatBBody) return emptyRead('done')
      return {
        text: 'topic B finished',
        state: 'done',
        entries: [
          { kind: 'message', role: 'user', text: chatBBody },
          { kind: 'message', role: 'assistant', text: 'topic B finished' }
        ],
        limited: false
      }
    }
  }
  const keyA = 'oc_group\u0000Helper\u0000thread:root_a'
  const keyB = 'oc_group\u0000Helper\u0000thread:root_b'
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: {
        [keyA]: { orcaChatId: 'chat-a', updatedAt: 1 },
        [keyB]: { orcaChatId: 'chat-b', updatedAt: 1 }
      },
      config: { groupThreadMode: true, routableBots: ['Helper'] },
      options: { replyTimeoutMs: 60_000 }
    }
  )
  try {
    assert.deepEqual(
      await ctx.bridge.handleMessage(groupMsg('mA', 'omt_a', 'root_a', '/Helper topic A task')),
      { allowed: true, accessLevel: 'full' }
    )
    await readStarted.promise
    assert.deepEqual(
      await ctx.bridge.handleMessage(groupMsg('mA2', 'omt_a', 'root_a', '/Helper topic A queued')),
      { allowed: true, accessLevel: 'full' }
    )
    assert.deepEqual(
      await ctx.bridge.handleMessage(groupMsg('mB', 'omt_b', 'root_b', '/Helper topic B task')),
      { allowed: true, accessLevel: 'full' }
    )

    assert.deepEqual(
      await ctx.bridge.handleMessage(groupMsg('mStop', 'omt_a', 'root_a', '/stop')),
      { allowed: true, accessLevel: 'full' }
    )
    release.resolve()
    await settle(ctx.bridge)

    assert.deepEqual(
      handoffs.map((entry) => entry.chat),
      ['chat-a', 'chat-b'],
      'topic A running is cancelled, queued A is dropped, topic B still runs'
    )
    assert.match(handoffs[0]!.body, /topic A task/)
    assert.match(handoffs[1]!.body, /topic B task/)
    assert.equal(
      handoffs.some((entry) => entry.body.includes('topic A queued')),
      false
    )
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.ok(texts.includes('已停止当前会话的 2 个任务。'))
    assert.ok(
      ctx.sent.some(
        (record) => 'markdown' in record.input && record.input.markdown === 'topic B finished'
      ),
      'the other topic reply still lands'
    )
  } finally {
    release.resolve()
    ctx.stateFile.cleanup()
  }
})

test('/stop without an explicit topic cancels routed-bot tasks across topics in that group', async () => {
  const readStarted = deferred()
  const release = deferred()
  const handoffs: Array<{ chat: string; body: string }> = []
  let chatAHandedOff = false
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-a'), openChat('chat-b')]
    },
    async sendHandoff({ chat, body }) {
      handoffs.push({ chat, body })
      if (chat === 'chat-a') chatAHandedOff = true
    },
    async readReply(chatId) {
      if (chatId === 'chat-a') {
        if (!chatAHandedOff) return emptyRead('done')
        readStarted.resolve()
        await release.promise
        return emptyRead('working')
      }
      return emptyRead('done')
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: {
        'oc_group\u0000Helper\u0000thread:root_a': { orcaChatId: 'chat-a', updatedAt: 1 },
        'oc_group\u0000Helper\u0000thread:root_b': { orcaChatId: 'chat-b', updatedAt: 1 }
      },
      config: { groupThreadMode: true, routableBots: ['Helper'] },
      options: { replyTimeoutMs: 60_000 }
    }
  )
  try {
    assert.deepEqual(
      await ctx.bridge.handleMessage(groupMsg('mA', 'omt_a', 'root_a', '/Helper topic A task')),
      { allowed: true, accessLevel: 'full' }
    )
    await readStarted.promise
    assert.deepEqual(
      await ctx.bridge.handleMessage(groupMsg('mB', 'omt_b', 'root_b', '/Helper topic B queued')),
      { allowed: true, accessLevel: 'full' }
    )
    assert.deepEqual(
      await ctx.bridge.handleMessage(groupMsg('mStopBroadcast', undefined, undefined, '/stop')),
      { allowed: true, accessLevel: 'full' }
    )
    release.resolve()
    await settle(ctx.bridge)

    assert.equal(handoffs.length, 1, 'the queued task in the other topic is also cancelled')
    assert.match(handoffs[0]!.body, /topic A task/)
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.ok(texts.includes('已停止当前会话的 2 个任务。'))
  } finally {
    release.resolve()
    ctx.stateFile.cleanup()
  }
})

test('/stop and /usage honor the read-only seam without cancelling or reading counters', async () => {
  let usageCalls = 0
  const ctx = setup(
    { bots: [], chats: [] },
    {
      config: {
        groupReadOnlyAllowlist: ['oc_group=ou_readonly']
      },
      usage: () => {
        usageCalls += 1
        return {
          messagesToday: 3,
          activeBindings: 1,
          foregroundInFlight: 0,
          asyncWatches: 0,
          recoveredRuns: 0,
          recentTasks: []
        }
      }
    }
  )
  try {
    const denied = await ctx.bridge.handleMessage(
      group('m_ro_stop', 'ou_readonly', '/stop')
    )
    assert.deepEqual(denied, { allowed: true, accessLevel: 'read-only' })
    await settle(ctx.bridge)
    assert.equal(ctx.sent.map(textOf).at(-1), '只读访客无权停止任务。')
    const deniedUsage = await ctx.bridge.handleMessage(
      group('m_ro_usage', 'ou_readonly', '/usage')
    )
    assert.deepEqual(deniedUsage, { allowed: true, accessLevel: 'read-only' })
    await settle(ctx.bridge)
    const usageNotice = ctx.sent.map(textOf).at(-1)
    assert.ok(usageNotice)
    assert.match(usageNotice!, /该指令在只读群成员模式下不可用/)
    assert.equal(usageCalls, 0, 'read-only denial happens before reading any counter')
    assert.equal(ctx.sent.some((record) => 'card' in record.input), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('/usage formats only the supplied in-memory counters and never hands off', async () => {
  const handoffs: string[] = []
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff({ body }) {
      handoffs.push(body)
    },
    async readReply() {
      return emptyRead('done')
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: DM_MAPPING,
      usage: () => ({
        messagesToday: 5,
        activeBindings: 2,
        foregroundInFlight: 1,
        asyncWatches: 1,
        recoveredRuns: 3,
        recentTasks: [
          { status: 'done', durationMs: 2000 },
          { status: 'error', durationMs: 4000 }
        ]
      })
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_usage', '/usage')), { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(handoffs.length, 0)
    const text = ctx.sent.map(textOf).filter((value): value is string => value !== null).join('\n')
    assert.match(text, /仅本插件运行内存/)
    assert.match(text, /今日消息：5/)
    assert.match(text, /活跃会话绑定：2/)
    assert.match(text, /进行中：前台 1 · 异步 1 · 恢复 3/)
    assert.match(text, /近期任务：完成 1 · 失败 1/)
    assert.match(text, /近期用时：平均 3\.0s · P50 3\.0s/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 B1 read-only member runs an isolated pure-text turn without side effects', async () => {
  let referenceCalls = 0
  let mediaCalls = 0
  let historyCalls = 0
  let docCalls = 0
  let imageCollectCalls = 0
  let fileCollectCalls = 0
  const ctx = setup(
    {
      bots: [],
      chats: [],
      autoReply: 'answer ![pic](/tmp/pic.png) [report](/tmp/report.md)'
    },
    {
      config: {
        groupReadOnlyAllowlist: ['oc_group=ou_readonly'],
        groupRecentContextMessages: 5,
        showProgress: true
      },
      progress: true,
      reactions: true,
      media: {
        async prepare() {
          mediaCalls += 1
          return { text: '[Feishu 附件图片]' }
        },
        async prepareFiles() {
          mediaCalls += 1
          return { text: '[Feishu 附件文件]' }
        }
      },
      references: {
        async expand() {
          referenceCalls += 1
          return {
            text: '<<<REFERENCE_CONTEXT\n- User 1: quoted\nREFERENCE_CONTEXT>>>',
            itemCount: 1,
            truncated: false,
            timedOut: false,
            failed: false
          }
        }
      },
      groupHistory: {
        async fetchRecent() {
          historyCalls += 1
          return []
        }
      },
      docReader: {
        async read() {
          docCalls += 1
          return { text: 'doc text', docCount: 1, truncated: false, timedOut: false, failed: false }
        }
      },
      outboundImages: {
        async collect(text) {
          imageCollectCalls += 1
          return { text, images: [{ source: Buffer.from('png') }] }
        }
      },
      outboundFiles: {
        async collect(text) {
          fileCollectCalls += 1
          return { text, files: [{ source: Buffer.from('file'), fileName: 'report.md' }] }
        }
      }
    }
  )
  try {
    const message = {
      ...group('m-ro', 'ou_readonly', 'https://acme.feishu.cn/docx/DocReadOnlyToken please summarize'),
      parentId: 'om_parent',
      rawContentType: 'post',
      resources: [
        { type: 'image', fileKey: 'img_v2_1' },
        { type: 'file', fileKey: 'file_v2_1' }
      ]
    }
    const decision = await ctx.bridge.handleMessage(message)
    assert.deepEqual(decision, { allowed: true, accessLevel: 'read-only' })
    await settle(ctx.bridge)

    // Isolated read-only namespace; the owner namespace stays untouched.
    const ro = await ctx.mappings.get('oc_group\u0000ro')
    assert.ok(ro)
    assert.equal(await ctx.mappings.get('oc_group'), null)

    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    assert.equal(after.sent[0]!.bot, 'TestBot')
    assert.ok(
      after.sent[0]!.body.startsWith(
        `${HANDOFF_STATIC_PREFIX}${READ_ONLY_GROUP_MEMBER_DECLARATION}\n\n[Feishu group] security-group / group-user:`
      )
    )
    assert.match(after.sent[0]!.body, /please summarize/)
    assert.equal(after.sent[0]!.body.includes('REFERENCE_CONTEXT'), false)
    assert.equal(after.sent[0]!.body.includes('Feishu 附件'), false)
    assert.equal(referenceCalls, 0)
    assert.equal(mediaCalls, 0)
    assert.equal(historyCalls, 0)
    assert.equal(docCalls, 0)
    assert.equal(imageCollectCalls, 0)
    assert.equal(fileCollectCalls, 0)

    // No reaction, no progress/detail card, and no outbound local resources;
    // only the plain in-place text reply with markers stripped.
    assert.equal(ctx.reactionAdds.length, 0)
    assert.equal(ctx.sent.filter((record) => 'card' in record.input).length, 0)
    assert.equal(ctx.sent.length, 1)
    assert.deepEqual(ctx.sent[0]!.input, { markdown: 'answer' })
    assert.deepEqual(ctx.sent[0]!.options, { replyTo: 'm-ro' })
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 B1 read-only member never gets a streaming card even when CardKit is available', async () => {
  const kit = mockCardKitRawClient()
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'answer ![pic](/tmp/pic.png)' },
    {
      config: {
        groupReadOnlyAllowlist: ['oc_group=ou_readonly'],
        replyCardMode: 'smart',
        streamingReplyEnabled: true,
        showProgress: true
      },
      progress: true,
      channelOverrides: { rawClient: kit.rawClient }
    }
  )
  try {
    const decision = await ctx.bridge.handleMessage(
      group('m-ro-stream', 'ou_readonly', 'hello')
    )
    assert.deepEqual(decision, { allowed: true, accessLevel: 'read-only' })
    await settle(ctx.bridge)
    // CardKit streaming would create/update a card and expose a stop button;
    // none of those raw calls may happen for a read-only member.
    assert.equal(kit.calls.length, 0, 'read-only turns must not create a streaming card')
    const cards = ctx.sent.filter((record) => 'card' in record.input)
    assert.equal(cards.length, 1)
    const cardJson = JSON.stringify(cards[0]!.input)
    assert.match(cardJson, /answer/)
    assert.equal(cardJson.includes('/tmp/pic.png'), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 B1 read-only members cannot run control commands or switch bots', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'routed answer' },
    {
      config: {
        groupReadOnlyAllowlist: ['oc_group=ou_readonly'],
        routableBots: ['OtherBot']
      }
    }
  )
  try {
    const forbidden = await ctx.bridge.handleMessage(
      group('m-ro-status', 'ou_readonly', '/status')
    )
    assert.deepEqual(forbidden, { allowed: true, accessLevel: 'read-only' })
    await settle(ctx.bridge)
    const notice = ctx.sent.at(-1)
    assert.ok(notice && 'text' in notice.input)
    assert.match(notice.input.text, /该指令在只读群成员模式下不可用/)
    assert.equal(ctx.sent.some((record) => 'card' in record.input), false)

    // `/BotName` never switches bots for a read-only member: the known bot
    // prefix is stripped and the request falls back to the primary bot.
    const routed = await ctx.bridge.handleMessage(
      group('m-ro-bot', 'ou_readonly', '/OtherBot explain this')
    )
    assert.deepEqual(routed, { allowed: true, accessLevel: 'read-only' })
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    assert.equal(after.sent[0]!.bot, 'TestBot')
    assert.match(after.sent[0]!.body, /\[Feishu group\] security-group \/ group-user: explain this/)
    assert.equal(await ctx.mappings.get('oc_group\u0000OtherBot'), null)
    assert.ok(await ctx.mappings.get('oc_group\u0000ro'))

    // Unknown slash commands are refused uniformly, including nested ones.
    const unknown = await ctx.bridge.handleMessage(
      group('m-ro-unknown', 'ou_readonly', '/futurism')
    )
    assert.deepEqual(unknown, { allowed: true, accessLevel: 'read-only' })
    await settle(ctx.bridge)
    const last = ctx.sent.at(-1)
    assert.ok(last && 'text' in last.input)
    assert.match(last.input.text, /该指令在只读群成员模式下不可用/)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 B1 read-only is refused under owner-dm and a full sender keeps full access', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    {
      config: {
        groupReadOnlyAllowlist: ['oc_group=ou_readonly', 'oc_group=ou_user'],
        groupReplyMode: 'owner-dm'
      }
    }
  )
  try {
    const readOnly = await ctx.bridge.handleMessage(
      group('m-ro-dm', 'ou_readonly', 'hello')
    )
    assert.equal(readOnly.allowed, false)

    const full = await ctx.bridge.handleMessage(
      group('m-full-dm', 'ou_user', 'hello')
    )
    assert.deepEqual(full, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    assert.equal(after.sent[0]!.body.includes('FEISHU_READ_ONLY_GROUP_MEMBER'), false)
    assert.ok(await ctx.mappings.get('oc_group'))
    assert.equal(await ctx.mappings.get('oc_group\u0000ro'), null)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 B2 sticky topics continue an established topic without a mention', async () => {
  const scripted = scriptedGateway()
  const bots: string[] = []
  const gateway: BridgeGateway = {
    ...scripted.gateway,
    async sendHandoff(input) {
      bots.push(input.bot)
      await scripted.gateway.sendHandoff(input)
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      config: {
        groupThreadMode: true,
        groupThreadSticky: true,
        routableBots: ['OtherBot']
      }
    }
  )
  try {
    // First turn binds the topic to OtherBot through an explicit route.
    const first = await ctx.bridge.handleMessage(
      groupMsg('m1', 'omt_a', 'm1', '/OtherBot kickoff')
    )
    assert.deepEqual(first, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const bound = await ctx.mappings.get('oc_group\u0000OtherBot\u0000thread:m1')
    assert.ok(bound)

    // Follow-up without @mention in the same topic routes to the bound bot and
    // reuses the same mapping and Orca chat.
    const follow = await ctx.bridge.handleMessage({
      ...groupMsg('m2', 'omt_a', 'm1', 'continue please'),
      mentionedBot: false
    })
    assert.deepEqual(follow, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.equal(scripted.handoffs.length, 2)
    assert.deepEqual(bots, ['OtherBot', 'OtherBot'])
    assert.match(scripted.handoffs[1]!, /\[Feishu group\] group-1 \/ user-1: continue please/)
    const afterBound = await ctx.mappings.get('oc_group\u0000OtherBot\u0000thread:m1')
    assert.equal(afterBound?.orcaChatId, bound?.orcaChatId)
    assert.equal(ctx.sent.filter((record) => 'text' in record.input).length, 0)
    assert.equal(ctx.sent.filter((record) => 'markdown' in record.input).length, 2)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 B2 sticky topics drop unbound topics, main timeline and read-only non-mentions silently', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    {
      config: {
        groupThreadMode: true,
        groupThreadSticky: true,
        groupReadOnlyAllowlist: ['oc_group=ou_readonly']
      }
    }
  )
  try {
    const unbound = await ctx.bridge.handleMessage({
      ...groupMsg('m-unbound', 'omt_new', 'm-unbound-root', 'hello'),
      mentionedBot: false
    })
    assert.deepEqual(unbound, { allowed: false, reason: 'no_mention' })

    const timeline = await ctx.bridge.handleMessage({
      ...groupMsg('m-timeline', undefined, undefined, 'hello'),
      mentionedBot: false
    })
    assert.deepEqual(timeline, { allowed: false, reason: 'no_mention' })

    // Even with a binding for an owner-created topic, a read-only member must
    // mention the bot again and never inherit the owner namespace.
    const owner = await ctx.bridge.handleMessage(groupMsg('m-owner', 'omt_x', 'm-root', 'start'))
    assert.deepEqual(owner, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const ownerSends = ctx.sent.length
    const readOnly = await ctx.bridge.handleMessage({
      ...groupMsg('m-ro-noat', 'omt_x', 'm-root', 'peek'),
      senderId: 'ou_readonly',
      mentionedBot: false
    })
    assert.deepEqual(readOnly, { allowed: false, reason: 'no_mention' })

    await settle(ctx.bridge)
    assert.equal(ctx.sent.length, ownerSends)
    assert.equal(ctx.logs.some((line) => line.includes('m-unbound')), false)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 B2 sticky topics require the switches and use an existing topic mapping after restart', async () => {
  let referenceCalls = 0
  // No in-memory table entry: the existing mapping alone proves the binding.
  const ctx = setup(
    {
      bots: [],
      chats: [
        {
          id: 'chat-existing',
          title: 'plugin:feishu-bridge: Feishu: user-1',
          lastActivityAt: 0,
          lastSaid: null,
          closed: false
        }
      ],
      autoReply: 'ok'
    },
    {
      mappings: {
        'oc_group\u0000OtherBot\u0000thread:m-root': {
          orcaChatId: 'chat-existing',
          updatedAt: 10
        },
        'oc_group\u0000ro\u0000thread:m-root': {
          orcaChatId: 'chat-readonly',
          updatedAt: 20
        }
      },
      config: {
        groupThreadMode: true,
        groupThreadSticky: true,
        routableBots: ['OtherBot']
      },
      references: {
        async expand() {
          referenceCalls += 1
          return {
            text: 'ref',
            itemCount: 0,
            truncated: false,
            timedOut: false,
            failed: false
          }
        }
      }
    }
  )
  try {
    const follow = await ctx.bridge.handleMessage({
      ...groupMsg('m-restart', 'omt_a', 'm-root', 'keep going'),
      mentionedBot: false
    })
    assert.deepEqual(follow, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const after = ctx.stateFile.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    assert.equal(after.sent[0]!.bot, 'OtherBot')
    assert.equal(after.sent[0]!.chat, 'chat-existing')
    assert.equal(await ctx.mappings.get('oc_group\u0000ro\u0000thread:m-root') !== null, true)

    // Turning the switch off restores the strict mention requirement.
    ctx.config.groupThreadSticky = false
    const refused = await ctx.bridge.handleMessage({
      ...groupMsg('m-sticky-off', 'omt_a', 'm-root', 'no mention'),
      mentionedBot: false
    })
    assert.deepEqual(refused, { allowed: false, reason: 'no_mention' })
    await settle(ctx.bridge)
    assert.equal(ctx.stateFile.read<{ sent?: unknown[] }>().sent?.length, 1)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 B2 sticky routing does not use the bound topic key for an explicit routed bot', async () => {
  const scripted = scriptedGateway()
  const bots: string[] = []
  const gateway: BridgeGateway = {
    ...scripted.gateway,
    async sendHandoff(input) {
      bots.push(input.bot)
      await scripted.gateway.sendHandoff(input)
    }
  }
  const gate = new SessionSwitchGate()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      switchGate: gate,
      mappings: {
        'oc_group\u0000thread:m1': { orcaChatId: 'chat-primary', updatedAt: 10 }
      },
      config: {
        groupThreadMode: true,
        groupThreadSticky: true,
        routableBots: ['OtherBot']
      }
    }
  )
  const primaryKey = 'oc_group\u0000thread:m1'
  const lease = gate.tryBegin(primaryKey)
  try {
    assert.ok(lease, 'the test must own the primary topic switch gate')
    const decision = await ctx.bridge.handleMessage({
      ...groupMsg('m-route', 'omt_a', 'm1', '/OtherBot explicit route'),
      mentionedBot: false
    })
    // The explicit route must use OtherBot's key and must not hit the primary
    // topic key that is currently switching.
    assert.deepEqual(decision, { allowed: true, accessLevel: 'full' })
    lease!.release()
    await settle(ctx.bridge)
    assert.deepEqual(bots, ['OtherBot'])
    assert.ok(await ctx.mappings.get('oc_group\u0000OtherBot\u0000thread:m1'))
    const primary = await ctx.mappings.get('oc_group\u0000thread:m1')
    assert.equal(primary?.orcaChatId, 'chat-primary')
  } finally {
    lease?.release()
    ctx.stateFile.cleanup()
  }
})

test('v1 B2 sticky /status and /new without an explicit bot keep the bound bot and key', async () => {
  const scripted = scriptedGateway()
  const bots: string[] = []
  const gateway: BridgeGateway = {
    ...scripted.gateway,
    async sendHandoff(input) {
      bots.push(input.bot)
      await scripted.gateway.sendHandoff(input)
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: {
        'oc_group\u0000OtherBot\u0000thread:m-root': {
          orcaChatId: 'chat-existing',
          updatedAt: 10
        }
      },
      config: {
        groupThreadMode: true,
        groupThreadSticky: true,
        routableBots: ['OtherBot']
      }
    }
  )
  try {
    const status = await ctx.bridge.handleMessage({
      ...groupMsg('m-status', 'omt_a', 'm-root', '/status'),
      mentionedBot: false
    })
    assert.deepEqual(status, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    const statusText = ctx.sent.map(textOf).find((text): text is string => text !== null)
    assert.ok(statusText)
    assert.match(statusText!, /Bot：OtherBot/)
    assert.match(statusText!, /会话：已绑定/)

    const reset = await ctx.bridge.handleMessage({
      ...groupMsg('m-new', 'omt_a', 'm-root', '/new continue'),
      mentionedBot: false
    })
    assert.deepEqual(reset, { allowed: true, accessLevel: 'full' })
    await settle(ctx.bridge)
    assert.deepEqual(bots, ['OtherBot'])
    assert.equal(scripted.handoffs.length, 1)
    assert.match(scripted.handoffs[0]!, /continue/)
    const routed = await ctx.mappings.get('oc_group\u0000OtherBot\u0000thread:m-root')
    assert.ok(routed)
    assert.notEqual(routed?.orcaChatId, 'chat-existing')
    assert.equal(await ctx.mappings.get('oc_group\u0000thread:m-root'), null)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 B5 refused @-mentioned disabled or unlisted groups are recorded without a response', async () => {
  const ctx = setup(
    { bots: [], chats: [], autoReply: 'ok' },
    { config: { groupsEnabled: false, groupAllowlist: [] } }
  )
  try {
    const disabled = await ctx.bridge.handleMessage(
      group('m-disabled', 'ou_stranger', 'hello body text')
    )
    assert.deepEqual(disabled, { allowed: false, reason: 'group_disabled' })
    assert.deepEqual(ctx.discovered, [
      { chatId: 'oc_group', chatName: 'security-group' }
    ])
    assert.equal(ctx.sent.length, 0)
    assert.equal(ctx.logs.some((line) => line.includes('hello body text')), false)

    // Missing @mention, or a sender refused in an allowed group, is not a
    // discovered group signal.
    ctx.config.groupsEnabled = true
    ctx.config.groupAllowlist = ['oc_other']
    const unlistedNoMention = await ctx.bridge.handleMessage({
      ...group('m-unlisted-noat', 'ou_stranger', 'x'),
      mentionedBot: false
    })
    assert.deepEqual(unlistedNoMention, { allowed: false, reason: 'group_not_allowed' })
    assert.equal(ctx.discovered.length, 1)

    ctx.config.groupAllowlist = ['oc_group']
    const senderRefused = await ctx.bridge.handleMessage(
      group('m-sender', 'ou_nobody', 'x')
    )
    assert.deepEqual(senderRefused, { allowed: false, reason: 'group_sender_not_allowed' })
    assert.equal(ctx.discovered.length, 1)

    // An unlisted but mentioned group is recorded.
    ctx.config.groupAllowlist = ['oc_other']
    const unlisted = await ctx.bridge.handleMessage(
      group('m-unlisted', 'ou_stranger', 'secret body')
    )
    assert.deepEqual(unlisted, { allowed: false, reason: 'group_not_allowed' })
    assert.equal(ctx.discovered.length, 2)
    assert.deepEqual(ctx.discovered[1], {
      chatId: 'oc_group',
      chatName: 'security-group'
    })
    assert.equal(ctx.logs.some((line) => line.includes('secret body')), false)
    assert.equal(ctx.sent.length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 /stop sender auth isolates group and read-only tasks and DM owner may stop any', async () => {
  const handoffs: string[] = []
  let entered = deferred()
  let release = deferred()
  let usageCalls = 0
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-1')]
    },
    async sendHandoff({ body }) {
      handoffs.push(body)
      entered.resolve()
    },
    async readReply() {
      if (handoffs.length === 0) return emptyRead('done')
      await release.promise
      return emptyRead('done')
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      config: {
        dmAllowlist: ['ou_owner'],
        groupSenderAllowlist: ['ou_owner', 'ou_user', 'ou_trusted'],
        groupReadOnlyAllowlist: ['oc_group=ou_ro']
      },
      usage: () => {
        usageCalls += 1
        return {
          messagesToday: 0,
          activeBindings: 0,
          foregroundInFlight: 0,
          asyncWatches: 0,
          recoveredRuns: 0,
          recentTasks: []
        }
      },
      options: { replyTimeoutMs: 60_000 }
    }
  )
  try {
    // A read-only member's running task is not cancelled by an ordinary group
    // member's `/stop`; only that member's own queued task is stopped.
    assert.deepEqual(await ctx.bridge.handleMessage(group('m_ro_task', 'ou_ro', 'readonly task')), {
      allowed: true,
      accessLevel: 'read-only'
    })
    await entered.promise
    assert.equal(handoffs.length, 1)
    assert.deepEqual(
      await ctx.bridge.handleMessage(group('m_trusted_q', 'ou_trusted', 'queued task')),
      { allowed: true, accessLevel: 'full' }
    )
    assert.deepEqual(
      await ctx.bridge.handleMessage(group('m_stop_trusted', 'ou_trusted', '/stop')),
      { allowed: true, accessLevel: 'full' }
    )
    assert.equal(
      ctx.sent.map(textOf).filter((text): text is string => text !== null).at(-1),
      '已停止当前会话的 1 个任务。'
    )
    release.resolve()
    await settle(ctx.bridge)
    assert.equal(handoffs.length, 1, 'the queued task was stopped and the read-only task kept running')

    // Group member A cannot cancel group member B's running task.
    entered = deferred()
    release = deferred()
    assert.deepEqual(
      await ctx.bridge.handleMessage(group('m_trusted_run', 'ou_trusted', 'trusted long task')),
      { allowed: true, accessLevel: 'full' }
    )
    await entered.promise
    assert.equal(handoffs.length, 2)
    assert.deepEqual(
      await ctx.bridge.handleMessage(group('m_stop_other', 'ou_user', '/stop')),
      { allowed: true, accessLevel: 'full' }
    )
    assert.equal(
      ctx.sent.map(textOf).filter((text): text is string => text !== null).at(-1),
      '当前会话没有正在运行或排队的任务。'
    )
    assert.equal(handoffs.length, 2)
    release.resolve()
    await settle(ctx.bridge)

    // An explicit DM allowlist owner in the group may cancel another member's task.
    entered = deferred()
    release = deferred()
    assert.deepEqual(
      await ctx.bridge.handleMessage(group('m_owner_run', 'ou_trusted', 'owner stop target')),
      { allowed: true, accessLevel: 'full' }
    )
    await entered.promise
    assert.equal(handoffs.length, 3)
    assert.deepEqual(
      await ctx.bridge.handleMessage(group('m_stop_owner', 'ou_owner', '/stop')),
      { allowed: true, accessLevel: 'full' }
    )
    assert.equal(
      ctx.sent.map(textOf).filter((text): text is string => text !== null).at(-1),
      '已停止当前会话的 1 个任务。'
    )
    release.resolve()
    await settle(ctx.bridge)
    assert.equal(handoffs.length, 3)

    // A read-only member's `/stop` and `/usage` are refused without touching a
    // full-access task or reading any usage counter.
    entered = deferred()
    release = deferred()
    assert.deepEqual(
      await ctx.bridge.handleMessage(group('m_full_run', 'ou_user', 'full task')),
      { allowed: true, accessLevel: 'full' }
    )
    await entered.promise
    assert.equal(handoffs.length, 4)
    assert.deepEqual(
      await ctx.bridge.handleMessage(group('m_stop_ro', 'ou_ro', '/stop')),
      { allowed: true, accessLevel: 'read-only' }
    )
    assert.ok(
      ctx.sent.map(textOf).filter((text): text is string => text !== null).includes('只读访客无权停止任务。')
    )
    release.resolve()
    await settle(ctx.bridge)
    assert.equal(handoffs.length, 4, 'the read-only stop did not cancel the full-access task')

    assert.deepEqual(
      await ctx.bridge.handleMessage(group('m_usage_ro', 'ou_ro', '/usage')),
      { allowed: true, accessLevel: 'read-only' }
    )
    await settle(ctx.bridge)
    assert.equal(ctx.sent.map(textOf).filter((text): text is string => text !== null).at(-1), NOTIFY.readOnlyForbidden)
    assert.equal(usageCalls, 0)
  } finally {
    release.resolve()
    ctx.stateFile.cleanup()
  }
})

test('v1 /stop consumes the sender rate token and drops over-limit without replying twice', async () => {
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      options: { senderRateLimit: 1, senderRateWindowMs: 60_000 }
    }
  )
  try {
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_stop_one', '/stop')), {
      allowed: true,
      accessLevel: 'full'
    })
    await settle(ctx.bridge)
    assert.deepEqual(
      ctx.sent.map(textOf).filter((text): text is string => text !== null),
      ['当前会话没有正在运行或排队的任务。']
    )
    assert.deepEqual(await ctx.bridge.handleMessage(dm('m_stop_two', '/stop')), {
      allowed: false,
      reason: 'rate_limited'
    })
    await settle(ctx.bridge)
    assert.equal(
      ctx.sent.map(textOf).filter((text): text is string => text !== null).at(-1),
      NOTIFY.senderRateLimited
    )
    assert.equal(scripted.handoffs.length, 0)
  } finally {
    ctx.stateFile.cleanup()
  }
})

test('v1 /stop honors sticky topic routing for unbound and bound topics', async () => {
  const handoffs: string[] = []
  const entered = deferred()
  const release = deferred()
  const gateway: BridgeGateway = {
    async listChats() {
      return [openChat('chat-existing')]
    },
    async sendHandoff({ body }) {
      handoffs.push(body)
      entered.resolve()
    },
    async readReply() {
      if (handoffs.length === 0) return emptyRead('done')
      await release.promise
      return emptyRead('working')
    }
  }
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway,
      mappings: {
        'oc_group\u0000OtherBot\u0000thread:m_root': {
          orcaChatId: 'chat-existing',
          updatedAt: 10
        }
      },
      config: {
        groupThreadMode: true,
        groupThreadSticky: true,
        routableBots: ['OtherBot']
      },
      options: { replyTimeoutMs: 60_000 }
    }
  )
  try {
    // An unmentioned `/stop` in an unbound topic silently drops before any
    // stop handling or reply.
    const before = ctx.sent.length
    const miss = await ctx.bridge.handleMessage({
      ...groupMsg('m_stop_miss', 'omt_b', 'm_unbound', '/stop'),
      mentionedBot: false
    })
    assert.deepEqual(miss, { allowed: false, reason: 'no_mention' })
    assert.equal(ctx.sent.length, before)

    assert.deepEqual(
      await ctx.bridge.handleMessage(groupMsg('m_topic_task', 'omt_a', 'm_root', '/OtherBot long task')),
      { allowed: true, accessLevel: 'full' }
    )
    await entered.promise
    assert.equal(handoffs.length, 1)

    // The same topic's sticky binding lets an @-less `/stop` cancel its task.
    const hit = await ctx.bridge.handleMessage({
      ...groupMsg('m_stop_hit', 'omt_a', 'm_root', '/stop'),
      mentionedBot: false
    })
    assert.deepEqual(hit, { allowed: true, accessLevel: 'full' })
    release.resolve()
    await settle(ctx.bridge)
    assert.equal(handoffs.length, 1)
    const texts = ctx.sent.map(textOf).filter((text): text is string => text !== null)
    assert.ok(texts.includes('已停止当前会话的 1 个任务。'))
    assert.equal(texts.some((text) => text.includes('当前会话没有正在运行或排队的任务。')), false)
  } finally {
    release.resolve()
    ctx.stateFile.cleanup()
  }
})

test('forgetStickyKey drops a cached topic binding after a panel mapping delete', async () => {
  const scripted = scriptedGateway()
  const ctx = setup(
    { bots: [], chats: [] },
    {
      gateway: scripted.gateway,
      config: {
        groupThreadMode: true,
        groupThreadSticky: true,
        routableBots: ['OtherBot']
      }
    }
  )
  try {
    const key = 'oc_group\u0000OtherBot\u0000thread:m_root'
    assert.deepEqual(
      await ctx.bridge.handleMessage(groupMsg('m_first', 'omt_a', 'm_root', '/OtherBot kickoff')),
      { allowed: true, accessLevel: 'full' }
    )
    await settle(ctx.bridge)
    assert.ok(await ctx.mappings.get(key))
    assert.equal(scripted.handoffs.length, 1)

    // The in-memory sticky cache carries the topic without a mention.
    assert.deepEqual(
      await ctx.bridge.handleMessage({
        ...groupMsg('m_follow', 'omt_a', 'm_root', 'continue'),
        mentionedBot: false
      }),
      { allowed: true, accessLevel: 'full' }
    )
    await settle(ctx.bridge)
    assert.equal(scripted.handoffs.length, 2)

    await ctx.mappings.remove(key)
    ctx.bridge.forgetStickyKey(key)
    assert.deepEqual(
      await ctx.bridge.handleMessage({
        ...groupMsg('m_after_reset', 'omt_a', 'm_root', 'after reset'),
        mentionedBot: false
      }),
      { allowed: false, reason: 'no_mention' }
    )
    assert.equal(scripted.handoffs.length, 2)
  } finally {
    ctx.stateFile.cleanup()
  }
})
