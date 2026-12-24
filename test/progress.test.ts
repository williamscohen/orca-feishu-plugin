import test from 'node:test'
import assert from 'node:assert/strict'
import { ProgressCard, ProgressCards, buildProgressCard, redactSecrets, stepIcon } from '../src/progress'

const BASE = { botName: 'TestBot', startedAt: 0, now: 0, view: { steps: [] } }

function header(card: object): { template: string; title: { content: string } } {
  return (card as { header: { template: string; title: { content: string } } }).header
}

test('each status has its own title and template', () => {
  assert.equal(header(buildProgressCard({ ...BASE, status: 'working' })).template, 'blue')
  assert.match(header(buildProgressCard({ ...BASE, status: 'working' })).title.content, /处理中/)

  assert.equal(header(buildProgressCard({ ...BASE, status: 'done' })).template, 'green')
  assert.match(header(buildProgressCard({ ...BASE, status: 'done' })).title.content, /已完成/)

  assert.equal(header(buildProgressCard({ ...BASE, status: 'timeout' })).template, 'orange')
  assert.match(header(buildProgressCard({ ...BASE, status: 'timeout' })).title.content, /等待超时/)

  assert.equal(header(buildProgressCard({ ...BASE, status: 'failed' })).template, 'red')
  assert.match(header(buildProgressCard({ ...BASE, status: 'failed' })).title.content, /转发失败/)
})

test('the elapsed time and bot name are rendered as plain text', () => {
  const card = buildProgressCard({ ...BASE, status: 'working', now: 5000 })
  const text = JSON.stringify(card)
  assert.match(text, /Bot：TestBot/)
  assert.match(text, /已用：5s/)
  assert.doesNotMatch(text, /lark_md/)
  assert.match(text, /plain_text/)
})

test('steps get an icon per state and a bullet without one', () => {
  assert.equal(stepIcon('completed'), '✅')
  assert.equal(stepIcon('failed'), '❌')
  assert.equal(stepIcon('running'), '🔄')
  assert.equal(stepIcon(undefined), '•')
  assert.equal(stepIcon('weird'), '•')

  const card = buildProgressCard({
    ...BASE,
    status: 'working',
    view: {
      steps: [
        { name: 'Bash', state: 'completed' },
        { name: 'Read', state: 'running' },
        { name: 'Edit', state: 'failed' },
        { name: 'Mystery' }
      ]
    }
  })
  const text = JSON.stringify(card)
  assert.match(text, /✅ Bash/)
  assert.match(text, /🔄 Read/)
  assert.match(text, /❌ Edit/)
  assert.match(text, /• Mystery/)
})

test('steps beyond maxSteps collapse into an overflow line', () => {
  const card = buildProgressCard({
    ...BASE,
    status: 'working',
    maxSteps: 2,
    view: { steps: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] }
  })
  const text = JSON.stringify(card)
  assert.match(text, /• A/)
  assert.match(text, /• B/)
  assert.doesNotMatch(text, /• C/)
  assert.match(text, /…还有 1 步/)
})

test('thinking, tool detail and the newest output are rendered as plain text', () => {
  const card = buildProgressCard({
    ...BASE,
    status: 'working',
    view: {
      thinking: '先看看目录结构',
      steps: [
        { name: 'Bash', state: 'completed', detail: 'npm test', output: 'PASS 12' },
        { name: 'Read', state: 'running', detail: 'src/a.ts' }
      ]
    }
  })
  const text = JSON.stringify(card)
  assert.match(text, /💭 先看看目录结构/)
  assert.match(text, /✅ Bash：npm test/)
  assert.match(text, /↳ PASS 12/)
  assert.match(text, /🔄 Read：src\/a\.ts/)
  assert.match(text, /含思考摘要、工具命令与输出摘要/)
  assert.doesNotMatch(text, /lark_md/)
})

test('a step without detail or output renders just its name', () => {
  const card = buildProgressCard({
    ...BASE,
    status: 'working',
    view: { steps: [{ name: 'Bash', state: 'completed' }] }
  })
  const text = JSON.stringify(card)
  assert.match(text, /✅ Bash/)
  assert.doesNotMatch(text, /Bash：/)
  assert.doesNotMatch(text, /↳/)
})

test('the update summary includes detail, output and thinking', async () => {
  let now = 0
  const cards: object[] = []
  const card = new ProgressCard(
    {
      updateCard: async (_messageId, value) => {
        cards.push(value)
      }
    },
    'msg-1',
    () => {},
    { now: () => now, startedAt: 0, minIntervalMs: 0 }
  )

  const base = { name: 'Bash', state: 'completed' }
  await card.update({ steps: [base] })
  assert.equal(cards.length, 1)

  await card.update({ steps: [base] })
  assert.equal(cards.length, 1, 'identical summary is skipped')

  await card.update({ steps: [{ ...base, detail: 'ls' }] })
  assert.equal(cards.length, 2, 'a new detail forces a write')

  await card.update({ steps: [{ ...base, detail: 'ls', output: 'a.txt' }] })
  assert.equal(cards.length, 3, 'a new output forces a write')

  await card.update({ steps: [base], thinking: 'weighing options' })
  assert.equal(cards.length, 4, 'new thinking forces a write')
})

test('the basic card shows only status, tool names/states and elapsed time', () => {
  const card = buildProgressCard({
    ...BASE,
    status: 'working',
    detail: false,
    context: '群：secret-group',
    now: 3000,
    view: {
      thinking: 'secret thought',
      steps: [
        { name: 'Bash', state: 'completed', detail: 'cat .env', output: 'TOKEN=abc' },
        { name: 'Read', state: 'running', detail: '.env' }
      ],
      pending: 'Allow Edit /etc/passwd?',
      error: 'ENOENT /home/user/secret'
    }
  })
  const text = JSON.stringify(card)
  assert.match(text, /状态：处理中/)
  assert.match(text, /已用：3s/)
  assert.match(text, /✅ Bash/)
  assert.match(text, /🔄 Read/)
  assert.match(text, /仅显示状态与工具进度/)
  for (const hidden of [
    'secret thought',
    'cat .env',
    'TOKEN=abc',
    '.env',
    'Allow Edit',
    '/etc/passwd',
    'ENOENT',
    '/home/user/secret',
    'secret-group'
  ]) {
    assert.equal(text.includes(hidden), false, `${hidden} must not render on the basic card`)
  }
})

test('credential-like text is redacted before rendering', () => {
  const card = buildProgressCard({
    ...BASE,
    status: 'working',
    view: {
      thinking: 'use sk-abcdefghijklmnop for the call',
      steps: [
        {
          name: 'Bash',
          state: 'completed',
          detail: 'curl -H "Authorization: Bearer fakefakefake" https://x?token=tok_abcdefghijklmnop',
          output: 'AWS_ACCESS_KEY_ID=AKIAFAKEFAKEFAKE ghp_abcdefghijklmnop app_secret=hunter2'
        }
      ]
    }
  })
  const text = JSON.stringify(card)
  assert.doesNotMatch(text, /sk-abcdefghijklmnop/)
  assert.doesNotMatch(text, /Bearer fakefakefake/)
  assert.doesNotMatch(text, /tok_abcdefghijklmnop/)
  assert.doesNotMatch(text, /AKIAFAKEFAKEFAKE/)
  assert.doesNotMatch(text, /ghp_abcdefghijklmnop/)
  assert.doesNotMatch(text, /hunter2/)
  assert.match(text, /\[已隐藏\]/)
  assert.match(text, /Bearer \[已隐藏\]/)
})

test('redactSecrets covers common token shapes but leaves prose alone', () => {
  assert.equal(redactSecrets('key sk-abcdefghijklmnop'), 'key [已隐藏]')
  assert.equal(redactSecrets('ghp_1234567890abcdef'), '[已隐藏]')
  assert.equal(redactSecrets('AKIAFAKEFAKEFAKE'), '[已隐藏]')
  assert.equal(redactSecrets('Bearer fakefakefake'), 'Bearer [已隐藏]')
  assert.equal(redactSecrets('app_secret: abc123'), 'app_secret: [已隐藏]')
  assert.equal(redactSecrets('"access_token": "abc123"'), '"access_token": "[已隐藏]"')
  assert.equal(redactSecrets('GET https://x?token=abc123&a=1'), 'GET https://x?token=[已隐藏]&a=1')
  // Ordinary text stays readable.
  assert.equal(redactSecrets('the bearer of good news'), 'the bearer of good news')
  assert.equal(redactSecrets('risk-assessment notes'), 'risk-assessment notes')
  assert.equal(redactSecrets('token bucket'), 'token bucket')
})

test('pending approval and error get their own sections', () => {
  const card = buildProgressCard({
    ...BASE,
    status: 'working',
    view: { steps: [], pending: 'Allow Edit?', error: 'boom' }
  })
  const text = JSON.stringify(card)
  assert.match(text, /⏳ 等待确认：Allow Edit\?/)
  assert.match(text, /⚠️ boom/)
  // A pending/error view is not the "waiting to start" state.
  assert.doesNotMatch(text, /等待 Bot 开始/)
})

test('a working card with nothing yet says it is waiting for the bot', () => {
  assert.match(JSON.stringify(buildProgressCard({ ...BASE, status: 'working' })), /等待 Bot 开始…/)
  assert.doesNotMatch(
    JSON.stringify(buildProgressCard({ ...BASE, status: 'done' })),
    /等待 Bot 开始/
  )
})

test('update is throttled and skips an unchanged summary', async () => {
  let now = 0
  const cards: object[] = []
  const card = new ProgressCard(
    {
      updateCard: async (_messageId, value) => {
        cards.push(value)
      }
    },
    'msg-1',
    () => {},
    { now: () => now, startedAt: 0, minIntervalMs: 1500 }
  )

  const first = { steps: [{ name: 'Bash', state: 'completed' }] }
  await card.update(first)
  assert.equal(cards.length, 1)

  now = 500
  await card.update({ steps: [{ name: 'Read', state: 'running' }] })
  assert.equal(cards.length, 1, 'throttled inside the window')

  now = 2000
  await card.update({ steps: [{ name: 'Read', state: 'running' }] })
  assert.equal(cards.length, 2)

  now = 2001
  await card.update({ steps: [{ name: 'Read', state: 'running' }] })
  assert.equal(cards.length, 2, 'unchanged summary is skipped')
})

test('finish forces a terminal update and then goes quiet', async () => {
  let now = 0
  const cards: object[] = []
  const card = new ProgressCard(
    {
      updateCard: async (_messageId, value) => {
        cards.push(value)
      }
    },
    'msg-1',
    () => {},
    { now: () => now, startedAt: 0, minIntervalMs: 10_000 }
  )

  await card.update({ steps: [{ name: 'Bash', state: 'completed' }] })
  assert.equal(cards.length, 1)

  now = 5
  assert.equal(await card.finish('done', { steps: [{ name: 'Bash', state: 'completed' }] }), true)
  assert.equal(cards.length, 2, 'finish is not throttled')
  assert.equal(header(cards[1]).template, 'green')

  now = 20_000
  await card.update({ steps: [{ name: 'Read', state: 'running' }] })
  assert.equal(cards.length, 2, 'no updates after finish')
})

test('repeated update failures log once, recall once, then stop', async () => {
  let now = 0
  let attempts = 0
  const logs: string[] = []
  const recalls: string[] = []
  const card = new ProgressCard(
    {
      updateCard: async () => {
        attempts += 1
        throw new Error('patch rejected')
      },
      recallMessage: async (messageId) => {
        recalls.push(messageId)
      }
    },
    'msg-1',
    (message) => logs.push(message),
    { now: () => now, startedAt: 0, minIntervalMs: 0, maxFailures: 3 }
  )

  await card.update({ steps: [{ name: 'A' }] })
  now = 10
  await card.update({ steps: [{ name: 'B' }] })
  now = 20
  await card.update({ steps: [{ name: 'C' }] })

  assert.equal(attempts, 3)
  assert.equal(logs.length, 1)
  assert.match(logs[0], /进度卡片更新失败/)
  assert.deepEqual(recalls, ['msg-1'])

  now = 30
  await card.update({ steps: [{ name: 'D' }] })
  assert.equal(attempts, 3, 'stops after the failure cap')
  assert.equal(await card.finish('timeout', { steps: [] }), false)
  assert.deepEqual(recalls, ['msg-1'], 'recalls at most once')
})

test('complete bypasses the stopped gate left by finish(timeout)', async () => {
  let now = 0
  const cards: object[] = []
  const card = new ProgressCard(
    {
      updateCard: async (_messageId, value) => {
        cards.push(value)
      }
    },
    'msg-1',
    () => {},
    { now: () => now, startedAt: 0, minIntervalMs: 10_000 }
  )
  assert.equal(await card.finish('timeout', { steps: [] }), true)
  assert.equal(cards.length, 1)

  now = 5
  assert.equal(await card.complete({ steps: [{ name: 'Bash', state: 'completed' }] }), true)
  assert.equal(cards.length, 2, 'complete is not blocked by stopped')
  assert.equal(header(cards[1]).template, 'green')
  assert.match(header(cards[1]).title.content, /已完成/)

  now = 20_000
  await card.update({ steps: [{ name: 'Read' }] })
  assert.equal(cards.length, 2, 'complete also closes the card')
})

test('complete respects a recalled card and writes nothing', async () => {
  let attempts = 0
  const recalls: string[] = []
  const card = new ProgressCard(
    {
      updateCard: async () => {
        attempts += 1
        throw new Error('patch rejected')
      },
      recallMessage: async (messageId) => {
        recalls.push(messageId)
      }
    },
    'msg-1',
    () => {},
    { minIntervalMs: 0, maxFailures: 1 }
  )
  await card.update({ steps: [] })
  assert.deepEqual(recalls, ['msg-1'])
  assert.equal(await card.complete({ steps: [] }), false)
  assert.equal(attempts, 1, 'a recalled card is never updated again')
})

test('complete bypasses dispose as well, matching the late-async contract', async () => {
  const cards: object[] = []
  const card = new ProgressCard(
    {
      updateCard: async (_messageId, value) => {
        cards.push(value)
      }
    },
    'msg-1',
    () => {}
  )
  card.dispose()
  assert.equal(await card.complete({ steps: [] }), true)
  assert.equal(cards.length, 1)
})

test('a channel without updateCard never writes and reports failure', async () => {
  const card = new ProgressCard({}, 'msg-1', () => {})
  await card.update({ steps: [{ name: 'Bash' }] })
  assert.equal(await card.finish('done', { steps: [] }), false)
  card.dispose()
})


test('progress cards render a stopped status and only working cards carry the stop button', () => {
  const stopped = buildProgressCard({ ...BASE, status: 'stopped' })
  assert.equal(header(stopped).template, 'grey')
  assert.equal(header(stopped).title.content, '⏹ 已停止')
  assert.doesNotMatch(JSON.stringify(stopped), /停止等待/)

  const stop = { profileId: 'default', messageId: 'om_trigger' }
  const working = buildProgressCard({ ...BASE, status: 'working', stop })
  const rendered = JSON.stringify(working)
  assert.match(rendered, /停止等待/)
  assert.match(rendered, /"kind":"orca_turn_stop","profileId":"default","messageId":"om_trigger"/)
  for (const status of ['done', 'timeout', 'failed', 'stopped', 'cancelled'] as const) {
    const terminal = buildProgressCard({ ...BASE, status, stop })
    assert.doesNotMatch(JSON.stringify(terminal), /orca_turn_stop/, status)
  }
  // Without an identity there is no button even on a working card.
  assert.doesNotMatch(JSON.stringify(buildProgressCard({ ...BASE, status: 'working' })), /停止等待/)
})

test('markStopped rewrites the card grey, removes the button and stops later updates', async () => {
  const cards: object[] = []
  let writes = 0
  const card = new ProgressCard(
    {
      updateCard: async (_messageId, value) => {
        writes += 1
        cards.push(value)
      }
    },
    'om_progress',
    () => {},
    { stop: { profileId: 'default', messageId: 'om_trigger' } }
  )
  await card.update({ steps: [{ name: 'Bash', state: 'running' }] })
  assert.match(JSON.stringify(cards[0]), /停止等待/)

  const written = await card.markStopped({ steps: [{ name: 'Bash', state: 'running' }] })
  assert.equal(written, true)
  assert.equal(header(cards[1]!).template, 'grey')
  assert.equal(header(cards[1]!).title.content, '⏹ 已停止')
  assert.doesNotMatch(JSON.stringify(cards[1]), /停止等待/)
  assert.equal(await card.markStopped({ steps: [] }), false, 'idempotent')
  assert.equal(await card.finish('done', { steps: [] }), false, 'a stopped card never becomes done')
  await card.update({ steps: [{ name: 'Late' }] })
  assert.equal(writes, 2)
})

test('markCancelled mirrors the gentle streaming ending without 已停止 or a stop button', async () => {
  const cards: object[] = []
  let writes = 0
  const card = new ProgressCard(
    {
      updateCard: async (_messageId, value) => {
        writes += 1
        cards.push(value)
      }
    },
    'om_progress',
    () => {},
    { stop: { profileId: 'default', messageId: 'om_trigger' } }
  )
  await card.update({ steps: [{ name: 'Bash', state: 'running' }] })
  assert.match(JSON.stringify(cards[0]), /停止等待/)
  const written = await card.markCancelled({ steps: [{ name: 'Bash', state: 'running' }] })
  assert.equal(written, true)
  assert.equal(header(cards[1]!).template, 'grey')
  assert.equal(header(cards[1]!).title.content, '💬 回复')
  assert.match(JSON.stringify(cards[1]), /已取消/)
  assert.match(JSON.stringify(cards[1]), /Bash/)
  assert.doesNotMatch(JSON.stringify(cards[1]), /已停止/)
  assert.doesNotMatch(JSON.stringify(cards[1]), /停止等待/)
  assert.doesNotMatch(JSON.stringify(cards[1]), /orca_turn_stop/)
  assert.equal(await card.markCancelled({ steps: [] }), false, 'idempotent')
  assert.equal(await card.markStopped({ steps: [] }), false, 'cannot flip to user stop later')
  assert.equal(await card.finish('done', { steps: [] }), false, 'cancelled card never becomes done')
  await card.update({ steps: [{ name: 'Late' }] })
  assert.equal(writes, 2)
})

test('ProgressCards.cancel marks both cards gently and respects the owner-active gate', async () => {
  const updates: Array<{ id: string; card: object }> = []
  const make = (id: string) =>
    new ProgressCard(
      {
        updateCard: async (messageId, value) => {
          updates.push({ id: messageId, card: value })
        }
      },
      id,
      () => {},
      { stop: { profileId: 'default', messageId: 'om_trigger' } }
    )
  const cards = new ProgressCards([
    { card: make('om_basic'), level: 'basic', primary: true },
    { card: make('om_detail'), level: 'detail' }
  ])
  const written = await cards.cancel({ steps: [] }, { steps: [] })
  assert.equal(written, true)
  assert.deepEqual(updates.map((entry) => entry.id).sort(), ['om_basic', 'om_detail'])
  for (const update of updates) {
    assert.equal(header(update.card).title.content, '💬 回复')
    assert.doesNotMatch(JSON.stringify(update.card), /已停止/)
    assert.doesNotMatch(JSON.stringify(update.card), /停止等待/)
  }
  let retiredWrites = 0
  const retiredCard = new ProgressCard(
    {
      updateCard: async () => {
        retiredWrites += 1
      }
    },
    'om_retired',
    () => {},
    {
      stop: { profileId: 'default', messageId: 'om_trigger' },
      isOwnerActive: () => false
    }
  )
  assert.equal(await retiredCard.markCancelled({ steps: [] }), false)
  assert.equal(retiredWrites, 0, 'a retired instance never writes')
})

test('ProgressCards.stop marks both cards stopped through the owner-active gate', async () => {
  const updates: Array<{ id: string; card: object }> = []
  let ownerActive = true
  const make = (id: string) =>
    new ProgressCard(
      {
        updateCard: async (messageId, value) => {
          updates.push({ id: messageId, card: value })
        }
      },
      id,
      () => {},
      {
        stop: { profileId: 'default', messageId: 'om_trigger' },
        isOwnerActive: () => ownerActive
      }
    )
  const cards = new ProgressCards([
    { card: make('om_basic'), level: 'basic', primary: true },
    { card: make('om_detail'), level: 'detail' }
  ])
  const written = await cards.stop({ steps: [] }, { steps: [] })
  assert.equal(written, true)
  assert.deepEqual(updates.map((entry) => entry.id).sort(), ['om_basic', 'om_detail'])
  for (const update of updates) {
    assert.equal(header(update.card).template, 'grey')
    assert.doesNotMatch(JSON.stringify(update.card), /停止等待/)
  }

  let retiredWrites = 0
  const retiredCard = new ProgressCard(
    {
      updateCard: async () => {
        retiredWrites += 1
      }
    },
    'om_retired',
    () => {},
    {
      stop: { profileId: 'default', messageId: 'om_trigger' },
      isOwnerActive: () => false
    }
  )
  assert.equal(await retiredCard.markStopped({ steps: [] }), false)
  assert.equal(retiredWrites, 0, 'a retired instance never writes')
  assert.equal(ownerActive, true)
})
