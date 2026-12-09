// A fake `orca` CLI for tests. It never touches Feishu or a real Orca.
// State lives in the JSON file named by FAKE_ORCA_STATE so separate processes
// (each CLI call) see the same chats and can mutate them.
import { readFileSync, writeFileSync } from 'node:fs'

const statePath = process.env.FAKE_ORCA_STATE
if (!statePath) {
  process.stderr.write('FAKE_ORCA_STATE is not set\n')
  process.exit(2)
}

// Orca caps a chat title at 80 UTF-16 units, prefixes a plugin sender's title
// with its address (22 units) and clips the subject at a word boundary to the
// remaining 58. Mirror that shape so tests catch a subject that would no
// longer be discoverable.
const TITLE_PREFIX = "plugin:feishu-bridge: "
const TITLE_SUBJECT_MAX = 58

function clipAtWord(value, max) {
  if (value.length <= max) return value
  // The ellipsis counts toward the cap.
  let cut = max - 1
  const code = value.charCodeAt(cut - 1)
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1
  const slice = value.slice(0, cut)
  const space = slice.lastIndexOf(' ')
  const clipped = space > 0 ? slice.slice(0, space) : slice
  return `${clipped.trimEnd()}…`
}

const args = process.argv.slice(2)
// `bot item list|show` are the only three-token commands; everything else is
// dispatched by its first two words.
const command =
  args[0] === 'bot' && args[1] === 'item' ? args.slice(0, 3).join(' ') : args.slice(0, 2).join(' ')
const state = JSON.parse(readFileSync(statePath, 'utf8'))
const save = () => writeFileSync(statePath, JSON.stringify(state))
const finish = (value, code = 0) => {
  process.stdout.write(JSON.stringify(value))
  process.exit(code)
}
const fail = (code, message) => finish({ ok: false, error: { code, message } }, 1)

if (state.sleepMs) await new Promise((resolve) => setTimeout(resolve, state.sleepMs))
if (state.malformed === command) {
  process.stdout.write('this is not json')
  process.exit(0)
}
if (state.error && state.error.command === command) {
  fail(state.error.code ?? 'fake_error', state.error.message ?? 'fake error')
}
if (state.crash && state.crash.command === command) {
  process.stderr.write(state.crash.stderr ?? 'fake crash\n')
  process.exit(state.crash.exitCode ?? 7)
}

const flag = (name) => {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

if (command === 'bot list') {
  finish({ ok: true, result: { bots: state.bots ?? [] } })
} else if (command === 'bot chats') {
  // `chatsRaw` lets a test return a malformed envelope result (e.g. no chats).
  const result =
    state.chatsRaw !== undefined
      ? state.chatsRaw
      : { bot: flag('--bot') ?? null, chats: state.chats ?? [] }
  finish({ ok: true, result })
} else if (command === 'bot item list') {
  const status = flag('--status')
  const limit = Number(flag('--limit') ?? 50)
  const all = status
    ? (state.items ?? []).filter((item) => status.split(',').includes(item.status))
    : (state.items ?? [])
  finish({
    ok: true,
    result: { botId: 'bot-1', botName: flag('--bot') ?? '', items: all.slice(0, limit) }
  })
} else if (command === 'bot item show') {
  const number = Number(args[3])
  const detail = (state.itemDetails ?? {})[String(number)]
  if (!detail) fail('item_not_found', `no such item: ${number}`)
  finish({ ok: true, result: detail })
} else if (command === 'agent read') {
  const raw = args[2] ?? ''
  const chatId = raw.replace(/^orca_session_id:/, '')
  const sequence = state.readSequence?.[chatId]
  if (Array.isArray(sequence) && sequence.length > 0) {
    // Per-chat polling script: each `agent read` advances one item; the last
    // item keeps repeating so a slow poller still sees a settled reply.
    state.readSeqIndex ??= {}
    const index = Math.min(state.readSeqIndex[chatId] ?? 0, sequence.length - 1)
    state.readSeqIndex[chatId] = index + 1
    const item = sequence[index] ?? {}
    save()
    finish({
      ok: true,
      result: {
        orcaSessionId: chatId,
        entries: item.entries ?? [],
        limited: item.limited ?? false,
        state: item.state ?? 'done'
      }
    })
  }
  const chat = (state.chats ?? []).find((candidate) => candidate.id === chatId)
  const reply = state.replies?.[chatId] ?? chat?.lastSaid ?? null
  const entries = []
  if (chat?.lastAsked) entries.push({ kind: 'message', role: 'user', text: chat.lastAsked })
  entries.push({ kind: 'tool', name: 'Bash', state: 'done' })
  if (reply) entries.push({ kind: 'message', role: 'assistant', text: reply })
  else entries.push({ kind: 'message', role: 'user', text: '(no reply yet)' })
  finish({ ok: true, result: { orcaSessionId: chatId, entries, limited: false, state: state.state ?? 'done' } })
} else if (command === 'orchestration send') {
  const bodyFile = flag('--body-file')
  const body = bodyFile ? readFileSync(bodyFile, 'utf8') : (flag('--body') ?? '')
  const subject = flag('--subject') ?? ''
  const to = (flag('--to') ?? '').replace(/^bot:/, '')
  const chatArg = flag('--chat') ?? 'new'
  state.chats ??= []
  state.replies ??= {}
  state.sent ??= []

  let chatId = chatArg
  if (chatArg === 'new') {
    state.newChatSeq = (state.newChatSeq ?? 0) + 1
    chatId = `chat-new-${state.newChatSeq}`
    state.chats.push({
      id: chatId,
      title: TITLE_PREFIX + clipAtWord(subject, TITLE_SUBJECT_MAX),
      lastActivityAt: Date.now(),
      lastAsked: body,
      lastSaid: state.autoReply ?? null,
      home: false,
      self: false,
      closed: false
    })
  } else {
    const chat = state.chats.find((candidate) => candidate.id === chatArg)
    if (!chat) fail('unknown_chat', 'no such chat')
    chat.lastAsked = body
    chat.lastActivityAt = Date.now()
    if (state.autoReply != null) chat.lastSaid = state.autoReply
  }

  if (state.autoReply != null) state.replies[chatId] = state.autoReply
  state.sent.push({ bot: to, chat: chatArg, subject, body, chatId })
  save()
  finish({ ok: true, result: { sent: true, chatId } })
} else {
  fail('unknown_command', `fake orca does not implement: ${command}`)
}
