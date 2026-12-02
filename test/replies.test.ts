import test from 'node:test'
import assert from 'node:assert/strict'
import { newestAssistantText, replyDetected, type BotChatView } from '../src/replies'

const chat = (overrides: Partial<BotChatView> = {}): BotChatView => ({
  id: 'chat-1',
  title: 'Feishu: Alice',
  lastActivityAt: 2000,
  lastSaid: 'new reply',
  home: false,
  closed: false,
  ...overrides
})

test('a changed lastSaid at or after the send time is a reply', () => {
  assert.equal(replyDetected(chat(), 'old reply', 1500), true)
  assert.equal(replyDetected(chat(), null, 1500), true)
})

test('an unchanged baseline is not a reply', () => {
  assert.equal(replyDetected(chat(), 'new reply', 1500), false)
})

test('activity before the send is ignored', () => {
  assert.equal(replyDetected(chat({ lastActivityAt: 1000 }), 'old reply', 1500), false)
})

test('closed chats and null lastSaid are never replies', () => {
  assert.equal(replyDetected(chat({ closed: true }), 'old', 1500), false)
  assert.equal(replyDetected(chat({ lastSaid: null }), null, 1500), false)
  assert.equal(replyDetected(null, null, 1500), false)
})

test('the newest assistant message wins over tools and later user turns', () => {
  const entries = [
    { kind: 'message', role: 'user', text: 'question' },
    { kind: 'message', role: 'assistant', text: 'first answer' },
    { kind: 'tool', name: 'Bash', text: 'output' },
    { kind: 'message', role: 'assistant', text: 'full answer\nwith lines' },
    { kind: 'message', role: 'user', text: 'thanks' }
  ]
  assert.equal(newestAssistantText(entries), 'full answer\nwith lines')
})

test('no assistant message means null', () => {
  assert.equal(newestAssistantText([{ kind: 'tool', text: 'x' }]), null)
  assert.equal(newestAssistantText([{ kind: 'message', role: 'assistant', text: '   ' }]), null)
  assert.equal(newestAssistantText(null), null)
})
