// Bounded, memory-only observability for one worker run.
//
// Nothing here is persisted: counters, recent-task metadata and the redacted
// diagnostic log ring all disappear on restart. Every record is metadata only:
// no message text, sender id, group title, pairing code, avatar URL or secret
// may be written here (callers redact first; this module also enforces single
// line, control-free, bounded strings as defence in depth).
import { sanitizeAppName } from './config'
import type { RouteCommand } from './route'
import type {
  LogEntryView,
  LogLevel,
  ProfileMetricsView,
  RecentTaskView,
  TaskCommandKind,
  TaskScope,
  TaskStatus
} from './protocol'

/** Most recent task summaries kept per profile. */
export const RECENT_TASKS_MAX = 10
/** Longest retained task id. */
export const MAX_TASK_ID_LENGTH = 64
/** Most diagnostic log entries kept per profile. */
export const LOG_RING_MAX = 200
/** Longest retained log message. */
export const LOG_MESSAGE_MAX = 500
/** Longest retained log scope label. */
export const MAX_LOG_SCOPE_LENGTH = 32

/** Outcomes a finished task can report. */
export type TaskOutcome = Exclude<TaskStatus, 'running'>

export interface TaskStartInput {
  /** Sanitized short message id; never message content. */
  id: string
  scope: TaskScope
  botName: string
  commandKind: TaskCommandKind
  /** True for a real foreground turn; commands do not count as active turns. */
  foreground?: boolean
}

export interface TaskHandle {
  /** Idempotent: later calls (for example a cancelled stop then a finally) are ignored. */
  finish(outcome: TaskOutcome): void
  /**
   * Marks whether this running task is a real foreground turn (counts toward
   * `activeCount`) or a command/refusal path (does not).
   */
  setForeground?(foreground: boolean): void
}

/** One profile's live observability view inputs. */
export interface ProfileSnapshotInput {
  /** Number of in-flight background async reply watches for this profile. */
  asyncWatches: number
  /** Sum of refused-history counts for this profile. */
  refusedCount: number
}

export interface ProfileSnapshot {
  metrics: ProfileMetricsView
  recentTasks: RecentTaskView[]
}

interface TaskRecord {
  id: string
  at: number
  scope: TaskScope
  botName: string
  commandKind: TaskCommandKind
  status: TaskStatus
  /** Set once finished. */
  durationMs?: number
  /** Bumped after finish; unused but keeps the record shape explicit. */
  finished: boolean
  foreground: boolean
}

/** Local calendar day key (`YYYY-MM-DD`) for "today" counters. */
export function localDayKey(now: number): string {
  const date = new Date(now)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** Drops controls/whitespace, keeps a safe short id, and falls back to `task`. */
export function sanitizeTaskId(raw: unknown): string {
  if (typeof raw !== 'string') return 'task'
  const cleaned = raw
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .slice(0, MAX_TASK_ID_LENGTH)
  return cleaned || 'task'
}

/** One-line bounded bot display name for task metadata. */
export function sanitizeTaskBotName(raw: unknown): string {
  return sanitizeAppName(raw)
}

/** Maps a `resolveRoute` outcome onto the protocol's command kind. */
export function commandKindOfRoute(route: Pick<RouteCommand, 'kind'>): TaskCommandKind {
  switch (route.kind) {
    case 'help':
      return '/help'
    case 'bots':
      return '/bots'
    case 'items':
      return '/items'
    case 'answer':
      return '/answer'
    case 'pair':
      return '/pair'
    case 'new':
      return '/new'
    case 'status':
      return '/status'
    case 'stop':
      return '/stop'
    case 'usage':
      return '/usage'
    default:
      return 'message'
  }
}

/** Structural subset of an incoming message needed for its scope. */
export interface TaskScopeInput {
  chatType?: string
  rootId?: string
  threadId?: string
}

/**
 * Task scope using the same inputs as the session key: DMs are `dm`, group
 * turns isolated by `groupThreadMode` inside an existing topic (`rootId` or
 * `threadId`) are `topic`, and every other group message is `group`.
 */
export function taskScopeOf(
  item: TaskScopeInput,
  config: { groupThreadMode?: boolean }
): TaskScope {
  if (item.chatType === 'p2p') return 'dm'
  const root = typeof item.rootId === 'string' ? item.rootId.trim() : ''
  const thread = typeof item.threadId === 'string' ? item.threadId.trim() : ''
  if (config.groupThreadMode === true && (root !== '' || thread !== '')) return 'topic'
  return 'group'
}

/** Single-line, control-free, bounded diagnostic text. */
export function normalizeLogMessage(value: unknown, maxLength = LOG_MESSAGE_MAX): string {
  const source = typeof value === 'string' ? value : String(value ?? '')
  const single = source
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const limit = typeof maxLength === 'number' && maxLength > 0 ? Math.trunc(maxLength) : LOG_MESSAGE_MAX
  return single.length > limit ? single.slice(0, limit) : single
}

/** Short, safe scope label for a log entry. */
export function normalizeLogScope(value: unknown): string {
  const source = typeof value === 'string' ? value.trim().toLowerCase() : ''
  const cleaned = source.replace(/[^a-z0-9_.-]/g, '').slice(0, MAX_LOG_SCOPE_LENGTH)
  return cleaned || 'worker'
}

/**
 * One profile's counters and recent-task ring. All methods are synchronous
 * and defensive: they never throw and never await, so `statusView()` can read
 * them on the synchronous status path.
 */
export class ProfileMetrics {
  private readonly now: () => number
  private readonly maxTasks: number
  private dayKey: string
  private messagesToday = 0
  private activeBindings = 0
  /** Unfinished tasks, keyed by the record object so a trimmed ring entry still finishes. */
  private readonly active = new Set<TaskRecord>()
  /** Newest-first bounded ring of started tasks. */
  private tasks: TaskRecord[] = []

  constructor(options: { now?: () => number; maxTasks?: number } = {}) {
    this.now = options.now ?? Date.now
    this.maxTasks =
      typeof options.maxTasks === 'number' && options.maxTasks > 0
        ? Math.trunc(options.maxTasks)
        : RECENT_TASKS_MAX
    this.dayKey = localDayKey(this.now())
  }

  /** Counts one admitted message; rolls the local day over at local midnight. */
  recordMessage(): void {
    try {
      const now = this.now()
      const key = localDayKey(now)
      if (key !== this.dayKey) {
        this.dayKey = key
        this.messagesToday = 0
      }
      this.messagesToday += 1
    } catch {
      // Observability must never affect message handling.
    }
  }

  /** Cached active binding count, refreshed by the worker from `MappingStore`. */
  setActiveBindings(count: number): void {
    if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
      this.activeBindings = Math.trunc(count)
    }
  }

  /** Last cached active binding count (lets the worker skip unchanged status posts). */
  get activeBindingsCount(): number {
    return this.activeBindings
  }

  /** Records a started task and returns its completion handle. */
  startTask(input: TaskStartInput): TaskHandle {
    const at = this.now()
    const record: TaskRecord = {
      id: sanitizeTaskId(input.id),
      at,
      scope: input.scope === 'dm' || input.scope === 'topic' ? input.scope : 'group',
      botName: sanitizeTaskBotName(input.botName),
      commandKind: input.commandKind,
      status: 'running',
      finished: false,
      foreground: input.foreground === true
    }
    this.tasks.unshift(record)
    if (this.tasks.length > this.maxTasks) this.tasks.length = this.maxTasks
    if (record.foreground) this.active.add(record)
    const handle: TaskHandle = {
      finish: (outcome: TaskOutcome): void => {
        if (record.finished) return
        record.finished = true
        this.active.delete(record)
        record.status = outcome
        record.durationMs = Math.max(0, Math.round(this.now() - record.at))
      },
      setForeground: (foreground: boolean): void => {
        if (record.finished) return
        record.foreground = foreground
        if (foreground) this.active.add(record)
        else this.active.delete(record)
      }
    }
    return handle
  }

  /** A defensive snapshot for `status.get` / `status.changed`. */
  snapshot(input: ProfileSnapshotInput): ProfileSnapshot {
    let now = this.now()
    if (!Number.isFinite(now)) now = 0
    const dayKey = localDayKey(now)
    const messagesToday = dayKey === this.dayKey ? this.messagesToday : 0
    let foregroundActive = 0
    for (const task of this.active) if (task.foreground) foregroundActive += 1
    const asyncWatches =
      typeof input.asyncWatches === 'number' && Number.isFinite(input.asyncWatches)
        ? Math.max(0, Math.trunc(input.asyncWatches))
        : 0
    const refusedCount =
      typeof input.refusedCount === 'number' && Number.isFinite(input.refusedCount)
        ? Math.max(0, Math.trunc(input.refusedCount))
        : 0
    const recentTasks: RecentTaskView[] = this.tasks.map((task) => ({
      id: task.id,
      at: task.at,
      scope: task.scope,
      botName: task.botName,
      status: task.status,
      durationMs:
        task.status === 'running'
          ? Math.max(0, Math.round(now - task.at))
          : (task.durationMs ?? 0),
      commandKind: task.commandKind
    }))
    return {
      metrics: {
        messagesToday,
        activeCount: foregroundActive + asyncWatches,
        activeBindings: this.activeBindings,
        refusedCount
      },
      recentTasks
    }
  }
}

/** Bounded, profile-scoped ring of already-sanitized diagnostic entries. */
export class LogRing {
  private readonly max: number
  private readonly now: () => number
  private entries: LogEntryView[] = []
  private seq = 0

  constructor(options: { max?: number; now?: () => number } = {}) {
    this.max =
      typeof options.max === 'number' && options.max > 0
        ? Math.trunc(options.max)
        : LOG_RING_MAX
    this.now = options.now ?? Date.now
  }

  get size(): number {
    return this.entries.length
  }

  /** Prepends one entry; returns the stored redacted copy. */
  push(level: LogLevel, scope: string, message: string, profileId?: string): LogEntryView {
    const safeLevel: LogLevel =
      level === 'error' || level === 'warn' ? level : 'info'
    this.seq += 1
    const at = this.now()
    const entry: LogEntryView = {
      id: `log-${at}-${this.seq}`,
      at,
      level: safeLevel,
      scope: normalizeLogScope(scope),
      message: normalizeLogMessage(message),
      ...(profileId ? { profileId } : {})
    }
    this.entries.unshift(entry)
    if (this.entries.length > this.max) this.entries.length = this.max
    return entry
  }

  /** Newest-first entries, optionally filtered by level. */
  list(level?: LogLevel): LogEntryView[] {
    const source =
      level === 'info' || level === 'warn' || level === 'error'
        ? this.entries.filter((entry) => entry.level === level)
        : this.entries
    return source.map((entry) => ({ ...entry }))
  }

  clear(): void {
    this.entries = []
  }
}

/** One profile's observability state: rolling metrics + diagnostic log ring. */
export class ProfileObservability {
  readonly metrics: ProfileMetrics
  readonly logs: LogRing

  constructor(options: { now?: () => number; maxTasks?: number; maxLogs?: number } = {}) {
    this.metrics = new ProfileMetrics({ now: options.now, maxTasks: options.maxTasks })
    this.logs = new LogRing({ now: options.now, max: options.maxLogs })
  }
}

/**
 * Bridge-facing observability port. Every method is optional and the Bridge
 * invokes it inside try/catch, so a broken observer can never affect a turn.
 */
export interface BridgeTaskStart {
  messageId: string
  scope: TaskScope
  botName: string
  commandKind: TaskCommandKind
  /** True when the message runs a real foreground turn. */
  foreground: boolean
}

export interface BridgeObserver {
  /** One policy-admitted message was enqueued for processing. */
  admitted?(): void
  /** A task started processing; returns a handle to report its outcome. */
  taskStarted?(input: BridgeTaskStart): TaskHandle | null | undefined
  /** A session mapping was created or removed during a turn. */
  mappingChanged?(): void
  /** An async-reply watch was registered, cancelled, stopped or expired. */
  asyncWatchChanged?(): void
}
