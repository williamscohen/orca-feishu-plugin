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

test('a single new chat with no title is accepted', async () => {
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
  assert.equal(found?.id, 'a')
})

test('accepts the decorated title Orca actually creates ("your owner\'s agent: ...")', async () => {
  const time = clock()
  const found = await discoverNewChat({
    listChats: async () => [
      chat('old', 'Other'),
      chat('new1', "your owner's agent: Feishu: user-1")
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

test('accepts exactly one fresh chat even when its title does not match', async () => {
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
  assert.equal(found?.id, 'new1')
})

test('never guesses between two fresh chats that both contain the subject', async () => {
  const time = clock()
  const found = await discoverNewChat({
    listChats: async () => [
      chat('a', `your owner's agent: ${SUBJECT}`),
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
