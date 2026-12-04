import test from 'node:test'
import assert from 'node:assert/strict'
import { discoverNewChat } from '../src/discovery'
import type { BotChatView } from '../src/replies'

function chat(id: string, title: string | null, closed = false): BotChatView {
  return {
    id,
    title,
    lastActivityAt: 1,
    lastAsked: null,
    lastSaid: null,
    home: false,
    closed
  }
}

function clock() {
  let value = 0
  return {
    now: () => value,
    sleep: async (ms: number) => {
      value += ms
    }
  }
}

const SUBJECT = 'Feishu: user-1'

test('finds the new chat whose title matches the subject', async () => {
  const time = clock()
  const pages = [
    [chat('old', 'Other')],
    [chat('old', 'Other'), chat('new1', SUBJECT), chat('new2', 'Something else')]
  ]
  let index = 0
  const found = await discoverNewChat({
    listChats: async () => pages[Math.min(index++, pages.length - 1)],
    beforeIds: new Set(['old']),
    subject: SUBJECT,
    timeoutMs: 100,
    intervalMs: 10,
    now: time.now,
    sleep: time.sleep
  })
  assert.equal(found?.id, 'new1')
})

test('ignores closed chats and chats that existed before the send', async () => {
  const time = clock()
  const found = await discoverNewChat({
    listChats: async () => [chat('old', SUBJECT), chat('closed', SUBJECT, true)],
    beforeIds: new Set(['old']),
    subject: SUBJECT,
    timeoutMs: 25,
    intervalMs: 10,
    now: time.now,
    sleep: time.sleep
  })
  assert.equal(found, null)
})

test('never guesses between two new chats with the wrong title', async () => {
  const time = clock()
  const found = await discoverNewChat({
    listChats: async () => [chat('a', 'x'), chat('b', 'y')],
    beforeIds: new Set(),
    subject: SUBJECT,
    timeoutMs: 25,
    intervalMs: 10,
    now: time.now,
    sleep: time.sleep
  })
  assert.equal(found, null)
})

test('a single new chat with no title is not bound', async () => {
  const time = clock()
  const found = await discoverNewChat({
    listChats: async () => [chat('a', null)],
    beforeIds: new Set(),
    subject: SUBJECT,
    timeoutMs: 25,
    intervalMs: 10,
    now: time.now,
    sleep: time.sleep
  })
  assert.equal(found, null)
})

test('accepts the decorated title Orca actually creates ("plugin:feishu-bridge: ...")', async () => {
  const time = clock()
  const found = await discoverNewChat({
    listChats: async () => [
      chat('old', 'Other'),
      chat('new1', 'plugin:feishu-bridge: Feishu: user-1')
    ],
    beforeIds: new Set(['old']),
    subject: SUBJECT,
    timeoutMs: 25,
    intervalMs: 10,
    now: time.now,
    sleep: time.sleep
  })
  assert.equal(found?.id, 'new1')
})

test('a subject over the 58-unit budget cannot match Orca\'s clipped title', async () => {
  // Orca prefixes 22 units and clips the subject to the remaining 58; a
  // 59+-unit subject is therefore never contained in the stored title.
  const subject = `Feishu: ${'a'.repeat(51)}` // 59 units
  const time = clock()
  const found = await discoverNewChat({
    listChats: async () => [
      chat('old', 'Other'),
      chat('new1', `plugin:feishu-bridge: ${subject.slice(0, 57)}…`)
    ],
    beforeIds: new Set(['old']),
    subject,
    timeoutMs: 25,
    intervalMs: 10,
    now: time.now,
    sleep: time.sleep
  })
  assert.equal(found, null)
})

test('does not bind the only fresh chat when its title does not match', async () => {
  const time = clock()
  const found = await discoverNewChat({
    listChats: async () => [chat('old', 'Other'), chat('new1', 'Renamed by the user')],
    beforeIds: new Set(['old']),
    subject: SUBJECT,
    timeoutMs: 25,
    intervalMs: 10,
    now: time.now,
    sleep: time.sleep
  })
  assert.equal(found, null)
})

test('never guesses between two fresh chats that both contain the subject', async () => {
  const time = clock()
  const found = await discoverNewChat({
    listChats: async () => [
      chat('a', `plugin:feishu-bridge: ${SUBJECT}`),
      chat('b', `another: ${SUBJECT}`)
    ],
    beforeIds: new Set(),
    subject: SUBJECT,
    timeoutMs: 25,
    intervalMs: 10,
    now: time.now,
    sleep: time.sleep
  })
  assert.equal(found, null)
})
