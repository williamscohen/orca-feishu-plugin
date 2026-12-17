// Best-effort reader for Orca's local chat journal SQLite database. The
// `orca agent read` transcript carries tool names and states but no thinking or
// tool arguments, so the progress card reads this local log for richer detail.
//
// Everything here is optional: the database is an internal Orca format, may not
// exist on another Orca version, and is opened read-only. Failures degrade to
// `null` and never throw into the bridge. `node:sqlite` is loaded lazily (old
// Electron/Node builds may not have it).
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { stripAnsi } from './chunk'
import { sanitizeCliText } from './cli'
import type { LogLevel } from './protocol'

export interface RichStep {
  name: string
  state?: string
  detail?: string
  output?: string
}

export interface JournalProgress {
  steps: RichStep[]
  thinking?: string
}

export interface JournalProgressOptions {
  log?: (message: string, level?: LogLevel) => void
  /** An explicit user-data directory to look in first. */
  userDataPath?: string
  /** An explicit database file; tests use this. */
  dbPath?: string
  maxRows?: number
  maxSteps?: number
}

interface SqliteStatement {
  all(...params: unknown[]): unknown[]
}

interface SqliteDatabase {
  prepare(sql: string): SqliteStatement
  close(): void
}

interface SqliteModule {
  DatabaseSync: new (path: string, options?: { readOnly?: boolean }) => SqliteDatabase
}

const DB_NAMES = ['agent-session-domain.db', 'agent-session-journal.db'] as const
const REQUIRED_COLUMNS = [
  'session_id',
  'ordinal',
  'kind',
  'message_role',
  'root',
  'hidden',
  'payload_json'
] as const

const DEFAULTS = {
  maxRows: 300,
  maxSteps: 8,
  detailLength: 90,
  outputLength: 120,
  thinkingLength: 200
} as const

const DETAIL_KEYS = [
  'command',
  'file_path',
  'path',
  'pattern',
  'glob',
  'query',
  'url',
  'description',
  'prompt'
] as const

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** The first non-empty line (ANSI stripped), truncated for the card. */
export function firstLine(value: unknown, maxLength: number = DEFAULTS.outputLength): string {
  const text = stripAnsi(typeof value === 'string' ? value : value == null ? '' : String(value))
  const line = text
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find(Boolean)
  return sanitizeCliText(line ?? '', maxLength)
}

/** A one-line summary of a tool's input object, or a compact JSON fallback. */
export function summarizeInput(input: unknown, maxLength: number = DEFAULTS.detailLength): string | undefined {
  if (typeof input === 'string') {
    const text = sanitizeCliText(input, maxLength)
    return text || undefined
  }
  const record = asRecord(input)
  if (!record) return undefined
  for (const key of DETAIL_KEYS) {
    const value = record[key]
    if (typeof value !== 'string' || !value.trim()) continue
    const text = key === 'command' ? firstLine(value, maxLength) : sanitizeCliText(value, maxLength)
    if (text) return text
  }
  try {
    const compact = JSON.stringify(record)
    const text = compact ? sanitizeCliText(compact, maxLength) : ''
    return text || undefined
  } catch {
    return undefined
  }
}

interface JournalBody {
  kind?: unknown
  role?: unknown
  name?: unknown
  state?: unknown
  input?: unknown
  output?: unknown
  blocks?: unknown
}

function parseBody(payload: unknown): JournalBody | null {
  let parsed: unknown = payload
  if (typeof payload === 'string') {
    if (!payload.trim()) return null
    try {
      parsed = JSON.parse(payload)
    } catch {
      return null
    }
  }
  const record = asRecord(parsed)
  if (!record) return null
  const body = asRecord(record.body)
  return (body ?? record) as JournalBody
}

function blockText(blocks: unknown): string {
  if (!Array.isArray(blocks)) return ''
  const parts: string[] = []
  for (const block of blocks) {
    const record = asRecord(block)
    if (!record || record.type !== 'text') continue
    const text = asString(record.text)
    if (text.trim()) parts.push(text)
  }
  return parts.join('\n')
}

function outputHead(output: unknown): string {
  if (typeof output === 'string') return output
  const record = asRecord(output)
  return record ? asString(record.head) : ''
}

export class JournalProgressReader {
  private readonly log?: (message: string, level?: LogLevel) => void
  private readonly explicitDbPath?: string
  private readonly userDataPath?: string
  private readonly maxRows: number
  private readonly maxSteps: number

  private sqlite: SqliteModule | null = null
  private sqliteFailed = false
  private db: SqliteDatabase | null = null
  private disabled = false
  private hasSubagentColumn = false
  private loggedMissing = false
  private loggedUnavailable = false

  constructor(options: JournalProgressOptions = {}) {
    this.log = options.log
    this.explicitDbPath = options.dbPath?.trim() || undefined
    this.userDataPath = options.userDataPath?.trim() || undefined
    this.maxRows = positiveInt(options.maxRows, DEFAULTS.maxRows)
    this.maxSteps = positiveInt(options.maxSteps, DEFAULTS.maxSteps)
  }

  /** The current turn's thinking and rich tool steps; null when unavailable. */
  read(sessionId: string): JournalProgress | null {
    if (this.disabled) return null
    const id = typeof sessionId === 'string' ? sessionId.trim() : ''
    if (!id) return null
    const db = this.open()
    if (!db) return null

    let rows: unknown[]
    try {
      rows = this.query(db, id)
    } catch {
      // The connection may have gone stale (WAL checkpoint, Orca restart): try
      // exactly once more with a fresh read-only connection.
      this.closeDatabase()
      const reopened = this.open()
      if (!reopened) {
        this.disable('读取聊天日志失败，进度卡片退回工具名。')
        return null
      }
      try {
        rows = this.query(reopened, id)
      } catch {
        this.disable('读取聊天日志失败，进度卡片退回工具名。')
        return null
      }
    }
    return this.mapRows(rows)
  }

  close(): void {
    this.closeDatabase()
  }

  private open(): SqliteDatabase | null {
    if (this.db) return this.db
    if (this.disabled) return null
    const path = this.resolveDbPath()
    if (!path) {
      if (!this.loggedMissing) {
        this.loggedMissing = true
        this.log?.('未找到 Orca 聊天日志库，进度卡片退回工具名与状态。')
      }
      return null
    }
    const sqlite = this.loadSqlite()
    if (!sqlite) return null
    try {
      const db = new sqlite.DatabaseSync(path, { readOnly: true })
      const columns = new Set(
        db
          .prepare('PRAGMA table_info(journal_items)')
          .all()
          .map((row) => asString(asRecord(row)?.name))
      )
      const missing = REQUIRED_COLUMNS.filter((column) => !columns.has(column))
      if (missing.length > 0) {
        db.close()
        this.disable('Orca 聊天日志库结构不兼容，进度卡片退回工具名与状态。')
        return null
      }
      this.hasSubagentColumn = columns.has('subagent_row')
      this.db = db
      return db
    } catch {
      this.disable('无法打开 Orca 聊天日志库，进度卡片退回工具名与状态。')
      return null
    }
  }

  private query(db: SqliteDatabase, sessionId: string): unknown[] {
    const subagent = this.hasSubagentColumn ? ' AND subagent_row = 0' : ''
    const sql = `SELECT ordinal, kind, message_role, payload_json
      FROM journal_items
      WHERE session_id = ? AND root = 1 AND hidden = 0${subagent}
      ORDER BY ordinal DESC LIMIT ?`
    const rows = db.prepare(sql).all(sessionId, this.maxRows)
    return Array.isArray(rows) ? rows.slice().reverse() : []
  }

  private mapRows(rows: unknown[]): JournalProgress | null {
    const bodies: JournalBody[] = []
    for (const row of rows) {
      const record = asRecord(row)
      const body = record ? parseBody(record.payload_json) : null
      bodies.push(body ?? {})
    }

    let start = 0
    for (let index = bodies.length - 1; index >= 0; index -= 1) {
      const body = bodies[index]
      if (body.kind === 'message' && body.role === 'user') {
        start = index + 1
        break
      }
    }

    const steps: RichStep[] = []
    let thinking: string | undefined
    for (let index = start; index < bodies.length; index += 1) {
      const body = bodies[index]
      if (!body) continue
      if (body.kind === 'tool-call') {
        const name = sanitizeCliText(asString(body.name), 60) || '工具'
        const state = asString(body.state) || undefined
        const detail = summarizeInput(body.input)
        const output = firstLine(outputHead(body.output))
        const step: RichStep = { name }
        if (state) step.state = state
        if (detail) step.detail = detail
        if (output) step.output = output
        steps.push(step)
      } else if (body.kind === 'message' && body.role === 'reasoning') {
        const text = sanitizeCliText(blockText(body.blocks), DEFAULTS.thinkingLength)
        if (text) thinking = text
      }
    }

    const trimmed = this.maxSteps > 0 ? steps.slice(-this.maxSteps) : []
    // Only the newest step keeps its output; older outputs would flood the card.
    for (let index = 0; index < trimmed.length - 1; index += 1) {
      delete trimmed[index].output
    }

    if (trimmed.length === 0 && !thinking) return null
    return thinking ? { steps: trimmed, thinking } : { steps: trimmed }
  }

  private resolveDbPath(): string | null {
    if (this.explicitDbPath) {
      return existsSync(this.explicitDbPath) ? this.explicitDbPath : null
    }
    for (const dir of this.candidateDirs()) {
      for (const name of DB_NAMES) {
        const candidate = join(dir, name)
        if (existsSync(candidate)) return candidate
      }
    }
    return null
  }

  private candidateDirs(): string[] {
    const dirs: string[] = []
    const push = (dir: string | undefined): void => {
      const value = typeof dir === 'string' ? dir.trim() : ''
      if (value && !dirs.includes(value)) dirs.push(value)
    }
    push(this.userDataPath)
    push(process.env.ORCA_USER_DATA_PATH)
    if (process.platform === 'win32') {
      push(process.env.APPDATA ? join(process.env.APPDATA, 'orca') : undefined)
    } else if (process.platform === 'darwin') {
      push(join(homedir(), 'Library', 'Application Support', 'orca'))
    } else {
      const configHome = process.env.XDG_CONFIG_HOME?.trim()
      push(join(configHome || join(homedir(), '.config'), 'orca'))
    }
    return dirs
  }

  private loadSqlite(): SqliteModule | null {
    if (this.sqlite) return this.sqlite
    if (this.sqliteFailed) return null
    try {
      const require = createRequire(import.meta.url)
      const loaded = require('node:sqlite') as SqliteModule
      if (!loaded || typeof loaded.DatabaseSync !== 'function') throw new Error('missing DatabaseSync')
      this.sqlite = loaded
      return loaded
    } catch {
      this.sqliteFailed = true
      this.disable('当前 Node 不支持 node:sqlite，进度卡片退回工具名与状态。')
      return null
    }
  }

  private closeDatabase(): void {
    const db = this.db
    this.db = null
    if (!db) return
    try {
      db.close()
    } catch {
      // Closing a broken handle is best-effort.
    }
  }

  private disable(message: string): void {
    this.disabled = true
    this.closeDatabase()
    if (!this.loggedUnavailable) {
      this.loggedUnavailable = true
      this.log?.(message, 'warn')
    }
  }
}

function positiveInt(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : fallback
}
