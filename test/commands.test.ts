import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatDurationMs,
  formatStopReport,
  formatUsageReport,
  isReadOnlyAccess
} from '../src/commands'

test('only the reserved read-only access level denies write commands', () => {
  assert.equal(isReadOnlyAccess({ accessLevel: 'read-only' }), true)
  assert.equal(isReadOnlyAccess({ accessLevel: 'owner' }), false)
  assert.equal(isReadOnlyAccess({}), false)
  assert.equal(isReadOnlyAccess(null), false)
  assert.equal(isReadOnlyAccess(undefined), false)
})

test('usage durations use compact seconds and minute formatting', () => {
  assert.equal(formatDurationMs(0), '0s')
  assert.equal(formatDurationMs(-5), '0s')
  assert.equal(formatDurationMs(Number.NaN), '0s')
  assert.equal(formatDurationMs(1500), '1.5s')
  assert.equal(formatDurationMs(9500), '9.5s')
  assert.equal(formatDurationMs(10_400), '10s')
  assert.equal(formatDurationMs(60_000), '1m')
  assert.equal(formatDurationMs(125_000), '2m5s')
})

test('/usage is memory-only and reports counts, recent outcomes and timing', () => {
  const report = formatUsageReport({
    messagesToday: 12,
    activeBindings: 3,
    foregroundInFlight: 1,
    asyncWatches: 2,
    recoveredRuns: 4,
    recentTasks: [
      { status: 'done', durationMs: 1000 },
      { status: 'done', durationMs: 3000 },
      { status: 'error', durationMs: 5000 },
      { status: 'timeout', durationMs: 7000 },
      { status: 'cancelled', durationMs: 9000 }
    ]
  })
  assert.match(report, /仅本插件运行内存/)
  assert.match(report, /今日消息：12/)
  assert.match(report, /活跃会话绑定：3/)
  assert.match(report, /进行中：前台 1 · 异步 2 · 恢复 4/)
  assert.match(report, /近期任务：完成 2 · 失败 1/)
  // Durations of done/error/timeout only: 1s, 3s, 5s, 7s => avg 4s, p50 4s.
  assert.match(report, /近期用时：平均 4\.0s · P50 4\.0s/)
})

test('/usage handles empty and single-element task histories', () => {
  const empty = formatUsageReport({
    messagesToday: 0,
    activeBindings: 0,
    foregroundInFlight: 0,
    asyncWatches: 0,
    recoveredRuns: 0,
    recentTasks: []
  })
  assert.match(empty, /近期任务：完成 0 · 失败 0/)
  assert.match(empty, /近期用时：平均 — · P50 —/)

  const single = formatUsageReport({
    messagesToday: 1,
    activeBindings: 0,
    foregroundInFlight: 0,
    asyncWatches: 0,
    recoveredRuns: 0,
    recentTasks: [{ status: 'done', durationMs: 2500 }]
  })
  assert.match(single, /近期用时：平均 2\.5s · P50 2\.5s/)
})

test('/stop confirms whether anything was cancelled', () => {
  assert.equal(formatStopReport(0), '当前会话没有正在运行或排队的任务。')
  assert.equal(formatStopReport(-1), '当前会话没有正在运行或排队的任务。')
  assert.equal(formatStopReport(1), '已停止当前会话的 1 个任务。')
  assert.equal(formatStopReport(3), '已停止当前会话的 3 个任务。')
})
