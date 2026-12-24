// Zero-token built-in command helpers and the pre-reserved read-only seam.
import type { RecentTaskView } from './protocol'

/** Access classification reserved for future read-only visitors (PR B). */
export function isReadOnlyAccess(message: { accessLevel?: string } | null | undefined): boolean {
  return message?.accessLevel === 'read-only'
}

/** Memory-only counters assembled by the worker; never read from disk. */
export interface UsageCounters {
  messagesToday: number
  activeBindings: number
  foregroundInFlight: number
  asyncWatches: number
  recoveredRuns: number
  recentTasks: readonly Pick<RecentTaskView, 'status' | 'durationMs'>[]
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s'
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s`
  const minutes = Math.floor(seconds / 60)
  const rem = Math.round(seconds % 60)
  return rem > 0 ? `${minutes}m${rem}s` : `${minutes}m`
}

function recentUsage(tasks: readonly Pick<RecentTaskView, 'status' | 'durationMs'>[]): {
  done: number
  failed: number
  finished: number
  avgMs: number | null
  p50Ms: number | null
} {
  let done = 0
  let failed = 0
  const durations: number[] = []
  for (const task of tasks) {
    if (task.status === 'done') done += 1
    if (task.status === 'error') failed += 1
    if (
      (task.status === 'done' || task.status === 'error' || task.status === 'timeout') &&
      typeof task.durationMs === 'number' &&
      Number.isFinite(task.durationMs) &&
      task.durationMs >= 0
    ) {
      durations.push(task.durationMs)
    }
  }
  if (durations.length === 0) {
    return { done, failed, finished: done + failed, avgMs: null, p50Ms: null }
  }
  durations.sort((a, b) => a - b)
  const sum = durations.reduce((total, value) => total + value, 0)
  const mid = Math.floor(durations.length / 2)
  const p50 =
    durations.length % 2 === 0 ? Math.round((durations[mid - 1] + durations[mid]) / 2) : durations[mid]
  return {
    done,
    failed,
    finished: done + failed,
    avgMs: Math.round(sum / durations.length),
    p50Ms: Math.round(p50)
  }
}

/** Pure formatter for `/usage`; every number comes from in-memory counters only. */
export function formatUsageReport(counters: UsageCounters): string {
  const recent = recentUsage(counters.recentTasks)
  const avg = recent.avgMs === null ? '—' : formatDurationMs(recent.avgMs)
  const p50 = recent.p50Ms === null ? '—' : formatDurationMs(recent.p50Ms)
  return [
    '📊 用量统计（仅本插件运行内存）',
    `今日消息：${Math.max(0, Math.trunc(counters.messagesToday))}`,
    `活跃会话绑定：${Math.max(0, Math.trunc(counters.activeBindings))}`,
    `进行中：前台 ${Math.max(0, Math.trunc(counters.foregroundInFlight))} · 异步 ${Math.max(0, Math.trunc(counters.asyncWatches))} · 恢复 ${Math.max(0, Math.trunc(counters.recoveredRuns))}`,
    `近期任务：完成 ${recent.done} · 失败 ${recent.failed}`,
    `近期用时：平均 ${avg} · P50 ${p50}`
  ].join('\n')
}

/** Short confirmation for `/stop`. */
export function formatStopReport(stopped: number): string {
  if (stopped <= 0) return '当前会话没有正在运行或排队的任务。'
  return `已停止当前会话的 ${stopped} 个任务。`
}
