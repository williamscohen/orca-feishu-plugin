import test from 'node:test'
import assert from 'node:assert/strict'
import {
  newestAssistantText,
  progressView,
  replyDetected,
  type BotChatView
} from '../src/replies'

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

test('the progress view keeps only tools after the last user message', () => {
  const view = progressView([
    { kind: 'message', role: 'user', text: 'earlier' },
    { kind: 'tool', name: 'Old', state: 'completed' },
    { kind: 'message', role: 'user', text: 'now' },
    { kind: 'tool', name: 'Bash', state: 'completed' },
    { kind: 'tool', name: 'Read', state: 'running' }
  ])
  assert.deepEqual(view.steps, [
    { name: 'Bash', state: 'completed' },
    { name: 'Read', state: 'running' }
  ])
})

test('the progress view caps at the newest maxSteps tools', () => {
  const view = progressView(
    [
      { kind: 'message', role: 'user', text: 'go' },
      { kind: 'tool', name: 'A', state: 'completed' },
      { kind: 'tool', name: 'B', state: 'completed' },
      { kind: 'tool', name: 'C', state: 'completed' }
    ],
    2
  )
  assert.deepEqual(view.steps, [
    { name: 'B', state: 'completed' },
    { name: 'C', state: 'completed' }
  ])
})

test('the progress view picks the newest pending approval/question and error', () => {
  const view = progressView([
    { kind: 'message', role: 'user', text: 'go' },
    { kind: 'approval', text: 'old approval', pending: true },
    { kind: 'approval', text: 'new approval', pending: true },
    { kind: 'question', text: 'resolved', pending: false },
    { kind: 'error', text: 'first error' },
    { kind: 'error', text: 'second error' }
  ])
  assert.equal(view.pending, 'new approval')
  assert.equal(view.error, 'second error')
})

test('the progress view tolerates missing states and empty input', () => {
  assert.deepEqual(progressView(null), { steps: [] })
  assert.deepEqual(progressView(undefined), { steps: [] })
  assert.deepEqual(progressView([]), { steps: [] })
  assert.deepEqual(progressView([{ kind: 'tool', name: 'Bash' }]), {
    steps: [{ name: 'Bash' }]
  })
})

test('the progress view sanitizes and truncates pending and error text', () => {
  const view = progressView([
    { kind: 'message', role: 'user', text: 'go' },
    { kind: 'approval', text: '\u001b[31mred\u001b[0m', pending: true },
    { kind: 'error', text: 'x'.repeat(500) }
  ])
  assert.equal(view.pending, 'red')
  assert.equal(view.error?.length, 201)
  assert.match(view.error ?? '', /…$/)
})
