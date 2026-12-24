import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LOG_MESSAGE_MAX,
  LOG_RING_MAX,
  MAX_LOG_SCOPE_LENGTH,
  MAX_TASK_ID_LENGTH,
  ProfileMetrics,
  ProfileObservability,
  RECENT_TASKS_MAX,
  LogRing,
  commandKindOfRoute,
  localDayKey,
  normalizeLogMessage,
  normalizeLogScope,
  sanitizeTaskBotName,
  sanitizeTaskId,
  taskScopeOf,
  type BridgeObserver
} from '../src/panel-metrics'

test('localDayKey uses the local calendar day', () => {
  const local = new Date(2026, 0, 5, 23, 59, 59)
  assert.equal(localDayKey(local.getTime()), '2026-01-05')
  const next = new Date(2026, 0, 6, 0, 0, 0)
  assert.equal(localDayKey(next.getTime()), '2026-01-06')
  assert.equal(localDayKey(new Date(2026, 11, 31, 12).getTime()), '2026-12-31')
})

test('sanitizeTaskId keeps safe short ids and drops everything else', () => {
  assert.equal(sanitizeTaskId('om_abc-123.def'), 'om_abc-123.def')
  assert.equal(sanitizeTaskId('a b\nc\u0000d'), 'a_b_c_d')
  assert.equal(sanitizeTaskId('x'.repeat(200)), 'x'.repeat(MAX_TASK_ID_LENGTH))
  assert.equal(sanitizeTaskId(''), 'task')
  assert.equal(sanitizeTaskId('   '), '___')
  assert.equal(sanitizeTaskId(undefined), 'task')
  assert.equal(sanitizeTaskId(123), 'task')
})

test('sanitizeTaskBotName delegates to the app-name sanitizer', () => {
  assert.equal(sanitizeTaskBotName('  Bot\nName  '), 'Bot Name')
  assert.equal(sanitizeTaskBotName(undefined), '')
  assert.equal(sanitizeTaskBotName(42), '')
  assert.equal(sanitizeTaskBotName('x'.repeat(500)).length <= 80, true)
})

test('commandKindOfRoute maps every route kind and defaults to message', () => {
  assert.equal(commandKindOfRoute({ kind: 'help' }), '/help')
  assert.equal(commandKindOfRoute({ kind: 'bots' }), '/bots')
  assert.equal(commandKindOfRoute({ kind: 'items' }), '/items')
  assert.equal(commandKindOfRoute({ kind: 'answer' }), '/answer')
  assert.equal(commandKindOfRoute({ kind: 'pair' }), '/pair')
  assert.equal(commandKindOfRoute({ kind: 'new' }), '/new')
  assert.equal(commandKindOfRoute({ kind: 'status' }), '/status')
  assert.equal(commandKindOfRoute({ kind: 'message' }), 'message')
  assert.equal(commandKindOfRoute({ kind: 'route' }), 'message')
  assert.equal(commandKindOfRoute({ kind: 'unknown' as never }), 'message')
})

test('taskScopeOf distinguishes dm, group and topic turns', () => {
  assert.equal(taskScopeOf({ chatType: 'p2p' }, { groupThreadMode: true }), 'dm')
  assert.equal(taskScopeOf({ chatType: 'p2p', rootId: 'r' }, { groupThreadMode: true }), 'dm')
  assert.equal(taskScopeOf({ chatType: 'group', rootId: 'om_root' }, { groupThreadMode: true }), 'topic')
  assert.equal(taskScopeOf({ chatType: 'group', threadId: 'omt_1' }, { groupThreadMode: true }), 'topic')
  assert.equal(taskScopeOf({ chatType: 'group', rootId: '   ' }, { groupThreadMode: true }), 'group')
  assert.equal(taskScopeOf({ chatType: 'group', rootId: 'om_root' }, { groupThreadMode: false }), 'group')
  assert.equal(taskScopeOf({ chatType: 'group', rootId: 'om_root' }, {}), 'group')
  assert.equal(taskScopeOf({}, { groupThreadMode: true }), 'group')
})

test('normalizeLogMessage collapses controls and whitespace and bounds length', () => {
  assert.equal(normalizeLogMessage('a\r\nb\tc   d'), 'a b c d')
  assert.equal(normalizeLogMessage('  a\u0000\u0007b\u007f  '), 'a b')
  assert.equal(normalizeLogMessage('line1\nline2'), 'line1 line2')
  assert.equal(normalizeLogMessage('x'.repeat(1000)).length, LOG_MESSAGE_MAX)
  assert.equal(normalizeLogMessage('abcdef', 3), 'abc')
  assert.equal(normalizeLogMessage(undefined), '')
  assert.equal(normalizeLogMessage(null), '')
})

test('normalizeLogScope keeps a short safe slug', () => {
  assert.equal(normalizeLogScope('  Bridge '), 'bridge')
  assert.equal(normalizeLogScope('media/upload!'), 'mediaupload')
  assert.equal(normalizeLogScope('x'.repeat(100)).length, MAX_LOG_SCOPE_LENGTH)
  assert.equal(normalizeLogScope(''), 'worker')
  assert.equal(normalizeLogScope(undefined), 'worker')
  assert.equal(normalizeLogScope('!!!'), 'worker')
})

test('ProfileMetrics counts today, active foreground tasks, bindings and refusals', () => {
  let now = new Date(2026, 2, 10, 9, 0, 0).getTime()
  const metrics = new ProfileMetrics({ now: () => now })
  metrics.setActiveBindings(3)
  assert.equal(metrics.activeBindingsCount, 3)
  metrics.recordMessage()
  metrics.recordMessage()
  const turn = metrics.startTask({
    id: 'om_1',
    scope: 'dm',
    botName: 'Bot',
    commandKind: 'message',
    foreground: true
  })
  const command = metrics.startTask({
    id: 'om_2',
    scope: 'group',
    botName: 'Bot',
    commandKind: '/help',
    foreground: false
  })
  now += 1500
  let snap = metrics.snapshot({ asyncWatches: 2, refusedCount: 4 })
  assert.deepEqual(snap.metrics, {
    messagesToday: 2,
    activeCount: 3,
    activeBindings: 3,
    refusedCount: 4
  })
  assert.equal(snap.recentTasks.length, 2)
  assert.equal(snap.recentTasks[0]!.id, 'om_2')
  assert.equal(snap.recentTasks[0]!.commandKind, '/help')
  assert.equal(snap.recentTasks[1]!.id, 'om_1')
  assert.equal(snap.recentTasks[1]!.status, 'running')
  assert.equal(snap.recentTasks[1]!.durationMs, 1500)
  assert.equal(snap.recentTasks[1]!.botName, 'Bot')
  assert.equal(snap.recentTasks[1]!.scope, 'dm')
  assert.equal('foreground' in (snap.recentTasks[0] as unknown as Record<string, unknown>), false)

  turn.finish('timeout')
  // Idempotent finish: a later outcome never overwrites the first.
  turn.finish('done')
  command.finish('error')
  now += 500
  snap = metrics.snapshot({ asyncWatches: 0, refusedCount: 0 })
  assert.equal(snap.metrics.activeCount, 0)
  const finished = snap.recentTasks.find((task) => task.id === 'om_1')!
  assert.equal(finished.status, 'timeout')
  assert.equal(finished.durationMs, 1500)
  assert.equal(snap.recentTasks.find((task) => task.id === 'om_2')!.status, 'error')

  // Local midnight rolls the day counter back to zero.
  now = new Date(2026, 2, 11, 0, 0, 1).getTime()
  snap = metrics.snapshot({ asyncWatches: 0, refusedCount: 0 })
  assert.equal(snap.metrics.messagesToday, 0)
  metrics.recordMessage()
  assert.equal(metrics.snapshot({ asyncWatches: 0, refusedCount: 0 }).metrics.messagesToday, 1)
})

test('ProfileMetrics promoted foreground tasks count as active until finished', () => {
  let now = 1000
  const metrics = new ProfileMetrics({ now: () => now })
  const handle = metrics.startTask({
    id: 'om_a',
    scope: 'topic',
    botName: 'Bot',
    commandKind: 'message',
    foreground: false
  })
  assert.equal(metrics.snapshot({ asyncWatches: 0, refusedCount: 0 }).metrics.activeCount, 0)
  handle.setForeground?.(true)
  assert.equal(metrics.snapshot({ asyncWatches: 1, refusedCount: 0 }).metrics.activeCount, 2)
  handle.setForeground?.(false)
  assert.equal(metrics.snapshot({ asyncWatches: 0, refusedCount: 0 }).metrics.activeCount, 0)
  handle.setForeground?.(true)
  handle.finish('cancelled')
  assert.equal(metrics.snapshot({ asyncWatches: 0, refusedCount: 0 }).metrics.activeCount, 0)
  // A foreground flag cannot be set after finishing.
  handle.setForeground?.(true)
  assert.equal(metrics.snapshot({ asyncWatches: 0, refusedCount: 0 }).metrics.activeCount, 0)
})

test('ProfileMetrics keeps the newest 10 tasks and still finishes trimmed handles', () => {
  let now = 0
  const metrics = new ProfileMetrics({ now: () => now })
  const handles = []
  for (let i = 0; i < RECENT_TASKS_MAX + 5; i += 1) {
    now += 1
    handles.push(
      metrics.startTask({
        id: `task_${i}`,
        scope: 'group',
        botName: 'Bot',
        commandKind: 'message',
        foreground: true
      })
    )
  }
  const snap = metrics.snapshot({ asyncWatches: 0, refusedCount: 0 })
  assert.equal(snap.recentTasks.length, RECENT_TASKS_MAX)
  assert.equal(snap.recentTasks[0]!.id, `task_${RECENT_TASKS_MAX + 4}`)
  assert.equal(snap.recentTasks[RECENT_TASKS_MAX - 1]!.id, 'task_5')
  // Every foreground turn is still in flight, even those trimmed from the ring.
  assert.equal(snap.metrics.activeCount, RECENT_TASKS_MAX + 5)
  // Finish the oldest handle (already trimmed out of the ring): no throw.
  handles[0]!.finish('done')
  assert.equal(
    metrics.snapshot({ asyncWatches: 0, refusedCount: 0 }).metrics.activeCount,
    RECENT_TASKS_MAX + 4
  )
})

test('ProfileMetrics tolerates invalid inputs and defensive copies', () => {
  const metrics = new ProfileMetrics({ now: () => 42 })
  metrics.setActiveBindings(-1)
  metrics.setActiveBindings(Number.NaN)
  const snap = metrics.snapshot({ asyncWatches: -3, refusedCount: -9 })
  assert.deepEqual(snap.metrics, {
    messagesToday: 0,
    activeCount: 0,
    activeBindings: 0,
    refusedCount: 0
  })
  assert.deepEqual(snap.recentTasks, [])
  const bad = metrics.snapshot({ asyncWatches: Number.NaN, refusedCount: Number.POSITIVE_INFINITY })
  assert.equal(bad.metrics.activeCount, 0)
  assert.equal(bad.metrics.refusedCount, 0)
  // Scope falls back to group for unknown values.
  const handle = metrics.startTask({
    id: 'om_x',
    scope: 'weird' as never,
    botName: 'Bot',
    commandKind: 'message',
    foreground: true
  })
  handle.finish('done')
  assert.equal(metrics.snapshot({ asyncWatches: 0, refusedCount: 0 }).recentTasks[0]!.scope, 'group')
})

test('LogRing stores newest-first copies, filters by level and is bounded', () => {
  let now = 100
  const ring = new LogRing({ now: () => now })
  assert.equal(ring.size, 0)
  const first = ring.push('info', 'bridge', 'first', 'default')
  now += 1
  const second = ring.push('warn', 'media', 'second\nline\u0000', 'default')
  now += 1
  const third = ring.push('error', 'avatar', 'third', 'default')
  assert.equal(ring.size, 3)
  assert.equal(first.id === second.id || second.id === third.id, false)
  assert.equal(second.message, 'second line')
  assert.equal(second.profileId, 'default')
  const all = ring.list()
  assert.deepEqual(
    all.map((entry) => entry.message),
    ['third', 'second line', 'first']
  )
  assert.deepEqual(
    ring.list('warn').map((entry) => entry.message),
    ['second line']
  )
  assert.deepEqual(ring.list('info').map((entry) => entry.message), ['first'])
  // Returned entries are copies.
  all[0]!.message = 'mutated'
  assert.equal(ring.list()[0]!.message, 'third')
  ring.clear()
  assert.equal(ring.size, 0)
  assert.deepEqual(ring.list(), [])
})

test('LogRing defaults to 200 entries and supports a custom bound', () => {
  let now = 0
  const ring = new LogRing({ now: () => now })
  for (let i = 0; i < LOG_RING_MAX + 25; i += 1) {
    now += 1
    ring.push('info', 'worker', `line-${i}`)
  }
  assert.equal(ring.size, LOG_RING_MAX)
  assert.equal(ring.list()[0]!.message, `line-${LOG_RING_MAX + 24}`)
  assert.equal(ring.list()[LOG_RING_MAX - 1]!.message, 'line-25')
  const small = new LogRing({ max: 2, now: () => 1 })
  small.push('info', 'worker', 'a')
  small.push('info', 'worker', 'b')
  small.push('info', 'worker', 'c')
  assert.deepEqual(
    small.list().map((entry) => entry.message),
    ['c', 'b']
  )
  // Unknown levels fall back to info; missing profileId is omitted.
  const odd = small.push('debug' as never, '', '', undefined)
  assert.equal(odd.level, 'info')
  assert.equal(odd.scope, 'worker')
  assert.equal('profileId' in odd, false)
})

test('ProfileObservability composes metrics and logs', () => {
  const obs = new ProfileObservability({ now: () => 1000, maxTasks: 3, maxLogs: 4 })
  obs.metrics.recordMessage()
  obs.logs.push('info', 'worker', 'hello')
  const snap = obs.metrics.snapshot({ asyncWatches: 0, refusedCount: 1 })
  assert.equal(snap.metrics.messagesToday, 1)
  assert.equal(snap.metrics.refusedCount, 1)
  assert.equal(obs.logs.list()[0]!.message, 'hello')
})

test('BridgeObserver callbacks are optional and metadata-only', () => {
  const observer: BridgeObserver = {}
  assert.equal(observer.admitted, undefined)
  assert.equal(observer.taskStarted, undefined)
  assert.equal(observer.mappingChanged, undefined)
})


test('commandKindOfRoute maps /stop and /usage', () => {
  assert.equal(commandKindOfRoute({ kind: 'stop' }), '/stop')
  assert.equal(commandKindOfRoute({ kind: 'usage' }), '/usage')
})
