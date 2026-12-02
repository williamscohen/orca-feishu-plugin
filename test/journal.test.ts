import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JournalProgressReader, firstLine, summarizeInput } from '../src/journal'

let DatabaseSync: any = null
try {
  DatabaseSync = createRequire(import.meta.url)('node:sqlite').DatabaseSync
} catch {
  DatabaseSync = null
}

const skipSqlite = DatabaseSync ? false : 'node:sqlite is unavailable'

interface JournalRow {
  sessionId?: string
  ordinal: number
  body: Record<string, unknown>
  raw?: string
}

function createDb(
  rows: JournalRow[],
  options: { table?: boolean; subagentColumn?: boolean } = {}
): {
  dir: string
  dbPath: string
  cleanup: () => void
} {
  const dir = mkdtempSync(join(tmpdir(), 'orca-journal-test-'))
  const dbPath = join(dir, 'agent-session-domain.db')
  const db = new DatabaseSync(dbPath)
  if (options.table !== false) {
    const withSubagent = options.subagentColumn !== false
    db.exec(`CREATE TABLE journal_items (
      session_id TEXT,
      item_id TEXT,
      ordinal INTEGER,
      kind TEXT,
      message_role TEXT,
      root INTEGER,
      hidden INTEGER,
      ${withSubagent ? 'subagent_row INTEGER,' : ''}
      payload_json TEXT
    )`)
    const insert = db.prepare(
      withSubagent
        ? `INSERT INTO journal_items
           (session_id, item_id, ordinal, kind, message_role, root, hidden, subagent_row, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        : `INSERT INTO journal_items
           (session_id, item_id, ordinal, kind, message_role, root, hidden, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    for (const row of rows) {
      const values = [
        row.sessionId ?? 's1',
        `item-${row.ordinal}`,
        row.ordinal,
        String(row.body.kind ?? ''),
        String(row.body.role ?? ''),
        1,
        0,
        row.raw ?? JSON.stringify({ itemId: `item-${row.ordinal}`, body: row.body })
      ]
      if (withSubagent) values.splice(7, 0, 0)
      insert.run(...values)
    }
  }
  db.close()
  return {
    dir,
    dbPath,
    cleanup: () => rmSync(dir, { recursive: true, force: true })
  }
}

const user = (text: string): Record<string, unknown> => ({
  kind: 'message',
  role: 'user',
  blocks: [{ type: 'text', text }]
})
const reasoning = (text: string): Record<string, unknown> => ({
  kind: 'message',
  role: 'reasoning',
  blocks: [{ type: 'text', text }]
})
const tool = (input: unknown, output?: string): Record<string, unknown> => ({
  kind: 'tool-call',
  name: 'Bash',
  state: 'completed',
  input,
  output: output ? { head: output } : undefined
})

test('summarizeInput prefers common tool keys and stays one line', () => {
  assert.equal(summarizeInput({ command: 'npm test\n--watch' }), 'npm test')
  assert.equal(summarizeInput({ file_path: 'src/a.ts' }), 'src/a.ts')
  assert.equal(summarizeInput({ pattern: '**/*.ts', glob: 'x' }), '**/*.ts')
  assert.equal(summarizeInput('plain string'), 'plain string')
  assert.match(summarizeInput({ something: 'odd' }) ?? '', /something/)
  assert.equal(summarizeInput(null), undefined)
})

test('firstLine strips ANSI and picks the first non-empty line', () => {
  assert.equal(firstLine('\u001b[31mfirst\u001b[0m\nsecond'), 'first')
  assert.equal(firstLine('\n\n   spaced   out  \nnext'), 'spaced out')
  assert.equal(firstLine('x'.repeat(300)).length, 121)
})

test('the reader keeps only the current turn with thinking, detail and one output', { skip: skipSqlite }, () => {
  const db = createDb([
    { ordinal: 1, body: user('earlier question') },
    { ordinal: 2, body: reasoning('old thinking') },
    { ordinal: 3, body: tool({ command: 'old command' }, 'old output') },
    { ordinal: 4, body: user('hi') },
    { ordinal: 5, body: reasoning('thinking now') },
    { ordinal: 6, body: { kind: 'tool-call', name: 'Read', state: 'completed', input: { file_path: 'src/a.ts' } } },
    { ordinal: 7, body: tool({ command: 'npm test\n--watch' }, 'PASS 12\nmore lines') }
  ])
  try {
    const reader = new JournalProgressReader({ dbPath: db.dbPath, maxSteps: 8 })
    const progress = reader.read('s1')
    reader.close()
    assert.deepEqual(progress, {
      thinking: 'thinking now',
      steps: [
        { name: 'Read', state: 'completed', detail: 'src/a.ts' },
        { name: 'Bash', state: 'completed', detail: 'npm test', output: 'PASS 12' }
      ]
    })
  } finally {
    db.cleanup()
  }
})

test('the newest step keeps its output, older steps drop it', { skip: skipSqlite }, () => {
  const db = createDb([
    { ordinal: 1, body: user('go') },
    { ordinal: 2, body: tool({ command: 'one' }, 'first output') },
    { ordinal: 3, body: tool({ command: 'two' }, 'second output') }
  ])
  try {
    const reader = new JournalProgressReader({ dbPath: db.dbPath })
    const progress = reader.read('s1')
    reader.close()
    assert.equal(progress?.steps.length, 2)
    assert.equal(progress?.steps[0].output, undefined)
    assert.equal(progress?.steps[1].output, 'second output')
  } finally {
    db.cleanup()
  }
})

test('maxSteps keeps only the newest steps', { skip: skipSqlite }, () => {
  const db = createDb([
    { ordinal: 1, body: user('go') },
    { ordinal: 2, body: tool({ command: 'one' }, 'first') },
    { ordinal: 3, body: tool({ command: 'two' }, 'second') },
    { ordinal: 4, body: tool({ command: 'three' }, 'third') }
  ])
  try {
    const reader = new JournalProgressReader({ dbPath: db.dbPath, maxSteps: 2 })
    const progress = reader.read('s1')
    reader.close()
    assert.equal(progress?.steps.length, 2)
    assert.deepEqual(
      progress?.steps.map((step) => step.detail),
      ['two', 'three']
    )
    assert.equal(progress?.steps[0].output, undefined)
    assert.equal(progress?.steps[1].output, 'third')
  } finally {
    db.cleanup()
  }
})

test('a journal without a subagent_row column still works', { skip: skipSqlite }, () => {
  const db = createDb(
    [
      { ordinal: 1, body: user('go') },
      { ordinal: 2, body: tool({ command: 'ls' }) }
    ],
    { subagentColumn: false }
  )
  try {
    const reader = new JournalProgressReader({ dbPath: db.dbPath })
    const progress = reader.read('s1')
    reader.close()
    assert.equal(progress?.steps.length, 1)
    assert.equal(progress?.steps[0].detail, 'ls')
  } finally {
    db.cleanup()
  }
})

test('a missing database, missing table and bad JSON degrade to null', { skip: skipSqlite }, () => {
  const empty = createDb([], { table: false })
  try {
    const missing = new JournalProgressReader({ dbPath: join(empty.dir, 'nope.db') })
    assert.equal(missing.read('s1'), null)

    const noTable = new JournalProgressReader({ dbPath: empty.dbPath })
    assert.equal(noTable.read('s1'), null)
    noTable.close()
  } finally {
    empty.cleanup()
  }

  const bad = createDb([
    { ordinal: 1, body: user('go') },
    { ordinal: 2, body: {}, raw: '{not json' },
    { ordinal: 3, body: tool({ command: 'ok' }) }
  ])
  try {
    const reader = new JournalProgressReader({ dbPath: bad.dbPath })
    const progress = reader.read('s1')
    reader.close()
    assert.equal(progress?.steps.length, 1)
    assert.equal(progress?.steps[0].detail, 'ok')
  } finally {
    bad.cleanup()
  }
})

test('reading opens the journal read-only and does not modify it', { skip: skipSqlite }, () => {
  const db = createDb([
    { ordinal: 1, body: user('go') },
    { ordinal: 2, body: tool({ command: 'ls' }) }
  ])
  try {
    const reader = new JournalProgressReader({ dbPath: db.dbPath })
    reader.read('s1')
    reader.close()

    const verify = new DatabaseSync(db.dbPath)
    const row = verify.prepare('SELECT COUNT(*) AS n FROM journal_items').get() as { n: number }
    verify.close()
    assert.equal(row.n, 2)
  } finally {
    db.cleanup()
  }
})
