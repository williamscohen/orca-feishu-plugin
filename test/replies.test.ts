import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HANDOFF_STATIC_PREFIX,
  emptyTranscriptSnapshot,
  extractTurnFailureSummary,
  extractTurnOutcome,
  handoffEntryIndex,
  handoffEntryIndexByRef,
  handoffPrefix,
  handoffReplyText,
  handoffReplyTextByRef,
  hashTranscriptAnchor,
  newestAssistantText,
  progressView,
  transcriptChanged,
  transcriptSnapshot,
  turnReplyText
} from '../src/replies'

test('a snapshot counts entries and keeps the newest assistant text and entry', () => {
  const entries = [
    { kind: 'message', role: 'user', text: 'question' },
    { kind: 'tool', name: 'Bash', state: 'completed' },
    { kind: 'message', role: 'assistant', text: 'the answer' }
  ]
  assert.deepEqual(transcriptSnapshot(entries), {
    count: 3,
    newestAssistant: 'the answer',
    newestEntry: 'message|assistant||the answer'
  })
  assert.deepEqual(transcriptSnapshot(null), emptyTranscriptSnapshot())
  assert.deepEqual(transcriptSnapshot([]), { count: 0, newestAssistant: null, newestEntry: '' })
})

test('a changed count, assistant text or newest entry all count as a change', () => {
  const entries = [
    { kind: 'message', role: 'user', text: 'hi' },
    { kind: 'message', role: 'assistant', text: 'one' }
  ]
  const baseline = transcriptSnapshot(entries)

  assert.equal(transcriptChanged(baseline, entries), false)
  assert.equal(transcriptChanged(baseline, [...entries, { kind: 'tool', name: 'Read' }]), true)
  assert.equal(
    transcriptChanged(baseline, [
      { kind: 'message', role: 'user', text: 'hi' },
      { kind: 'message', role: 'assistant', text: 'two' }
    ]),
    true
  )
  assert.equal(
    transcriptChanged(baseline, [
      { kind: 'message', role: 'user', text: 'hi' },
      { kind: 'message', role: 'assistant', text: 'one' },
      { kind: 'message', role: 'user', text: 'more' }
    ]),
    true
  )
})

test('the same reply text twice in a row is still a transcript change', () => {
  const first = transcriptSnapshot([
    { kind: 'message', role: 'user', text: 'q1' },
    { kind: 'message', role: 'assistant', text: 'same' }
  ])
  const second = [
    { kind: 'message', role: 'user', text: 'q1' },
    { kind: 'message', role: 'assistant', text: 'same' },
    { kind: 'message', role: 'user', text: 'q2' },
    { kind: 'message', role: 'assistant', text: 'same' }
  ]
  assert.equal(transcriptChanged(first, second), true)
})

test('the turn reply is the newest assistant text after the last user message', () => {
  const entries = [
    { kind: 'message', role: 'user', text: 'old question' },
    { kind: 'message', role: 'assistant', text: 'old answer' },
    { kind: 'tool', name: 'Bash', state: 'completed' },
    { kind: 'message', role: 'user', text: 'new question' },
    { kind: 'tool', name: 'Read', state: 'completed' },
    { kind: 'message', role: 'assistant', text: 'new answer' }
  ]
  assert.equal(turnReplyText(entries), 'new answer')
})

test('without a user message in the window there is no turn reply', () => {
  assert.equal(turnReplyText([{ kind: 'tool', name: 'Bash' }]), null)
  assert.equal(turnReplyText([{ kind: 'message', role: 'assistant', text: 'old' }]), null)
  assert.equal(turnReplyText(null), null)
  assert.equal(turnReplyText([]), null)
})

test('an empty assistant after the last user message does not reuse an older reply', () => {
  assert.equal(
    turnReplyText([
      { kind: 'message', role: 'assistant', text: 'old answer' },
      { kind: 'message', role: 'user', text: 'new question' },
      { kind: 'message', role: 'assistant', text: '   ' }
    ]),
    null
  )
})

/** The real `orca agent read` shape for a handoff: a mail envelope around the body. */
function handoffEnvelope(body: string, sender = '用户'): string {
  return [
    '──── From: PLUGIN:FEISHU-BRIDGE (plugin:feishu-bridge) (handoff) ────',
    `Subject: Feishu: ${sender}`,
    body,
    '[Payload: {"botRequest":{"from":"plugin:feishu-bridge","kind":"handoff"}}]',
    '[Reply: orca orchestration reply --id msg_1 --from orca_session_id:x --body "..."]',
    '────────────────────────────────────────────────────────────',
    '',
    '[Agent mail. Status never wakes: put where your work stands on your item (bot) or task (worker).]'
  ].join('\n')
}

test('a handoff reply is anchored to the mail envelope carrying our body', () => {
  const entries = [
    { kind: 'message', role: 'user', text: 'unrelated question' },
    { kind: 'message', role: 'assistant', text: 'unrelated answer' },
    { kind: 'message', role: 'user', text: handoffEnvelope('[Feishu DM] 用户: 你好') },
    { kind: 'tool', name: 'Bash', state: 'completed' },
    { kind: 'message', role: 'assistant', text: '你好！有什么可以帮你？' }
  ]
  assert.equal(handoffReplyText(entries, '[Feishu DM] 用户: 你好'), '你好！有什么可以帮你？')
  assert.equal(handoffEntryIndex(entries, '[Feishu DM] 用户: 你好'), 2)
})

test('unrelated user entries never match the handoff body', () => {
  const entries = [
    { kind: 'message', role: 'user', text: handoffEnvelope('[Feishu DM] 用户: 别的消息') },
    { kind: 'message', role: 'assistant', text: '别的回答' },
    { kind: 'message', role: 'user', text: 'just a plain question' },
    { kind: 'message', role: 'assistant', text: 'plain answer' }
  ]
  assert.equal(handoffReplyText(entries, '[Feishu DM] 用户: 你好'), null)
  assert.equal(handoffEntryIndex(entries, '[Feishu DM] 用户: 你好'), -1)
})

test('the latest matching handoff wins when the same Feishu text repeats', () => {
  const entries = [
    { kind: 'message', role: 'user', text: handoffEnvelope('[Feishu DM] 用户: 你好') },
    { kind: 'message', role: 'assistant', text: 'first answer' },
    { kind: 'message', role: 'user', text: handoffEnvelope('[Feishu DM] 用户: 你好') },
    { kind: 'message', role: 'assistant', text: 'second answer' }
  ]
  assert.equal(handoffEntryIndex(entries, '[Feishu DM] 用户: 你好'), 2)
  assert.equal(handoffReplyText(entries, '[Feishu DM] 用户: 你好'), 'second answer')
})

test('a steer inside the same turn does not cut off the final answer', () => {
  const body = '[Feishu DM] 用户: 你好'
  const entries = [
    { kind: 'message', role: 'user', text: handoffEnvelope(body) },
    { kind: 'tool', name: 'Bash', state: 'completed' },
    { kind: 'message', role: 'assistant', text: 'on it' },
    { kind: 'message', role: 'user', text: 'owner steer: also check the tests' },
    { kind: 'message', role: 'assistant', text: 'final' }
  ]
  assert.equal(handoffReplyText(entries, body), 'final')
})

test('a usage-limit continuation inside the same turn keeps the final answer', () => {
  const body = '[Feishu DM] 用户: 你好'
  const entries = [
    { kind: 'message', role: 'user', text: handoffEnvelope(body) },
    { kind: 'tool', name: 'Bash', state: 'completed' },
    { kind: 'message', role: 'user', text: 'Continue where you left off.' },
    { kind: 'message', role: 'assistant', text: 'final' }
  ]
  assert.equal(handoffReplyText(entries, body), 'final')
})

test('repeated text with different refs returns each turn\'s own reply', () => {
  const firstBody = '[Feishu DM] 用户: 你好\n[ref: m1]'
  const secondBody = '[Feishu DM] 用户: 你好\n[ref: m2]'
  const entries = [
    { kind: 'message', role: 'user', text: handoffEnvelope(firstBody) },
    { kind: 'message', role: 'assistant', text: 'first answer' },
    { kind: 'message', role: 'user', text: handoffEnvelope(secondBody) },
    { kind: 'message', role: 'assistant', text: 'second answer' }
  ]
  // While the first handoff waits, the serialized queue means the second
  // handoff cannot exist yet: the window ends at this turn's own answer.
  assert.equal(handoffReplyText(entries.slice(0, 2), firstBody), 'first answer')
  // The ref still binds each handoff to its own entry.
  assert.equal(handoffEntryIndex(entries, firstBody), 0)
  assert.equal(handoffEntryIndex(entries, secondBody), 2)
  assert.equal(handoffReplyText(entries, secondBody), 'second answer')
})

test('a second handoff that has not appeared yet does not match the first', () => {
  const firstBody = '[Feishu DM] 用户: 你好\n[ref: m1]'
  const secondBody = '[Feishu DM] 用户: 你好\n[ref: m2]'
  const entries = [
    { kind: 'message', role: 'user', text: handoffEnvelope(firstBody) },
    { kind: 'message', role: 'assistant', text: 'first answer' }
  ]
  assert.equal(handoffEntryIndex(entries, secondBody), -1)
  assert.equal(handoffReplyText(entries, secondBody), null)
  // The first body still matches its own entry.
  assert.equal(handoffReplyText(entries, firstBody), 'first answer')
})

test('a late reply from a different handoff is never returned', () => {
  const entries = [
    { kind: 'message', role: 'user', text: handoffEnvelope('[Feishu DM] 用户: first') },
    { kind: 'message', role: 'assistant', text: 'reply to first' }
  ]
  assert.equal(handoffReplyText(entries, '[Feishu DM] 用户: 你好'), null)
  assert.equal(handoffEntryIndex(entries, '[Feishu DM] 用户: 你好'), -1)
})

test('a matching handoff with no assistant after it has no reply', () => {
  const entries = [
    { kind: 'message', role: 'assistant', text: 'old answer' },
    { kind: 'message', role: 'user', text: handoffEnvelope('[Feishu DM] 用户: 你好') },
    { kind: 'tool', name: 'Bash', state: 'running' }
  ]
  assert.equal(handoffReplyText(entries, '[Feishu DM] 用户: 你好'), null)
})

test('handoff matching trims the body, caps the prefix and tolerates missing input', () => {
  const entries = [
    { kind: 'message', role: 'user', text: handoffEnvelope('[Feishu DM] 用户: hi  tail') },
    { kind: 'message', role: 'assistant', text: 'hi' }
  ]
  assert.equal(handoffReplyText(entries, '  [Feishu DM] 用户: hi  '), 'hi')
  assert.equal(handoffReplyText(null, 'x'), null)
  assert.equal(handoffReplyText(entries, ''), null)
  assert.equal(handoffReplyText(entries, '   '), null)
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

test('the basic progress view omits pending approvals and errors', () => {
  const view = progressView(
    [
      { kind: 'message', role: 'user', text: 'go' },
      { kind: 'tool', name: 'Bash', state: 'completed' },
      { kind: 'approval', text: 'Allow Edit /secret?', pending: true },
      { kind: 'error', text: 'ENOENT /secret' }
    ],
    8,
    false
  )
  assert.equal(view.pending, undefined)
  assert.equal(view.error, undefined)
  assert.deepEqual(view, { steps: [{ name: 'Bash', state: 'completed' }] })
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

test('the static prefix is stripped so a ref-less body anchors on its own turn', () => {
  const first = `${HANDOFF_STATIC_PREFIX}[Feishu group] 发送者: 第一轮消息`
  const second = `${HANDOFF_STATIC_PREFIX}[Feishu group] 发送者: 第二轮消息`

  // The 120-char window now starts on the dynamic line, not on the shared
  // 169-char boilerplate.
  assert.equal(handoffPrefix(first), '[Feishu group] 发送者: 第一轮消息')
  assert.notEqual(handoffPrefix(first), handoffPrefix(second))

  const entries = [{ kind: 'message', role: 'user', text: first }]
  assert.equal(handoffEntryIndex(entries, first), 0)
  // No `[ref: …]`: the distinct dynamic prefix is the only discriminator.
  assert.equal(handoffEntryIndex(entries, second), -1)
})

test('ref-only anchoring finds the handoff entry and reply without the original body', () => {
  const entries = [
    { kind: 'message', role: 'user', text: `${HANDOFF_STATIC_PREFIX}[Feishu DM] a: same\n[ref: r-old]` },
    { kind: 'message', role: 'assistant', text: 'old reply' },
    { kind: 'message', role: 'user', text: `${HANDOFF_STATIC_PREFIX}[Feishu DM] a: same\n[ref: r-new]` },
    { kind: 'message', role: 'assistant', text: 'new reply' }
  ]
  assert.equal(handoffEntryIndexByRef(entries, 'r-new'), 2)
  assert.equal(handoffReplyTextByRef(entries, 'r-new'), 'new reply')
  assert.equal(handoffReplyTextByRef(entries, 'r-missing'), null)
  assert.equal(handoffEntryIndexByRef(entries, '   '), -1)
  assert.equal(
    handoffEntryIndexByRef([{ kind: 'message', role: 'assistant', text: '[ref: r-new]' }], 'r-new'),
    -1
  )
  assert.equal(handoffEntryIndexByRef(entries, 'r-new\n') , 2)
})

test('hashTranscriptAnchor is deterministic, 64-hex and changes with every snapshot component', () => {
  const base = { count: 2, newestAssistant: 'answer', newestEntry: 'message|assistant||answer' }
  const hash = hashTranscriptAnchor(base)
  assert.match(hash, /^[a-f0-9]{64}$/)
  assert.equal(hashTranscriptAnchor({ ...base }), hash)
  assert.notEqual(hashTranscriptAnchor({ ...base, count: 3 }), hash)
  assert.notEqual(hashTranscriptAnchor({ ...base, newestAssistant: 'other' }), hash)
  assert.notEqual(hashTranscriptAnchor({ ...base, newestEntry: 'different' }), hash)
  assert.notEqual(hashTranscriptAnchor({ ...base, newestAssistant: null }), hash)
  assert.equal(hash.includes('answer'), false)
})

test('extractTurnOutcome distinguishes completed, failed and pending anchored to the handoff', () => {
  const handoff = { kind: 'message', role: 'user', text: `${HANDOFF_STATIC_PREFIX}[Feishu DM] a: hi\n[ref: r1]` }
  const oldReply = [
    { kind: 'message', role: 'assistant', text: 'older answer' },
    handoff
  ]
  assert.equal(extractTurnOutcome(oldReply, 'error', 'r1'), 'failed')
  assert.equal(
    extractTurnOutcome(
      [handoff, { kind: 'message', role: 'assistant', text: 'done' }],
      'error',
      'r1'
    ),
    'completed'
  )
  assert.equal(extractTurnOutcome([handoff], 'done', 'r1'), 'pending')
  assert.equal(extractTurnOutcome([handoff], 'working', 'r1'), 'pending')
  assert.equal(extractTurnOutcome([handoff], 'error', 'r1'), 'failed')
  assert.equal(extractTurnOutcome([handoff], 'failed', 'r1'), 'failed')
  assert.equal(
    extractTurnOutcome([handoff, { kind: 'error', text: 'boom' }], 'done', 'r1'),
    'failed'
  )
  assert.equal(
    extractTurnOutcome([handoff, { kind: 'error', text: 'boom' }], 'working', 'r1'),
    'pending'
  )
  assert.equal(
    extractTurnOutcome(
      [{ kind: 'error', text: 'old' }, handoff, { kind: 'message', role: 'assistant', text: 'pending' }],
      'done',
      'r1'
    ),
    'completed'
  )
  // No handoff entry yet (or a different ref) is always pending, even on error.
  assert.equal(extractTurnOutcome([{ kind: 'error', text: 'boom' }], 'error', 'r1'), 'pending')
  assert.equal(extractTurnOutcome([handoff], 'error', 'r-other'), 'pending')
})

test('extractTurnFailureSummary returns only a sanitized error after this handoff', () => {
  const handoff = { kind: 'message', role: 'user', text: `${HANDOFF_STATIC_PREFIX}[Feishu DM] a: hi\n[ref: r1]` }
  const entries = [
    { kind: 'error', text: 'old error before handoff' },
    handoff,
    { kind: 'error', text: '  token=abc123 failure\n\x1b[31mred\x1b[0m  ' }
  ]
  const summary = extractTurnFailureSummary(entries, 'r1')
  assert.ok(summary.length > 0)
  assert.equal(summary.includes('\u001b'), false)
  assert.equal(extractTurnFailureSummary([handoff], 'r1'), '')
  assert.equal(extractTurnFailureSummary(entries, 'r-missing'), '')
})
