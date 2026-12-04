import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCmdCommandLine,
  CMD_SAFE_SUBJECT,
  OrcaCli,
  OrcaCliError,
  quoteForCmd,
  resolveOrcaCommand,
  sanitizeCliText,
  sanitizeCmdArgument,
  sanitizeCmdSubject
} from '../src/cli'
import { createStateFile, fakeEnv, fakeOrcaCmd, fakeOrcaScript } from './helpers'

const BOT = { id: 'bot-1', name: 'TestBot', agent: 'claude', paused: false }

test('ORCA_CLI_COMMAND wins over PATH lookup', () => {
  const resolved = resolveOrcaCommand({
    env: { ORCA_CLI_COMMAND: 'C:/custom/orca.exe' },
    platform: 'win32',
    which: () => 'C:/ignored/orca.exe'
  })
  assert.deepEqual(resolved, { command: 'C:/custom/orca.exe', kind: 'exe' })
})

test('the CLI bundled beside the packaged app wins over PATH', () => {
  const cli = 'C:/Apps/Orca/resources/bin/orca.exe'
  const normalize = (path: string) => path.replace(/\\/g, '/').toLowerCase()
  const resolved = resolveOrcaCommand({
    env: {},
    platform: 'win32',
    execPath: 'C:/Apps/Orca/Orca.exe',
    which: () => 'C:/ignored/orca.exe',
    exists: (path) => normalize(path) === normalize(cli)
  })
  assert.equal(normalize(resolved.command), normalize(cli))
  assert.equal(resolved.kind, 'exe')
})

test('a desktop app orca.exe found on PATH maps to its bundled CLI', () => {
  const app = 'C:/Apps/Orca/Orca.exe'
  const cli = 'C:/Apps/Orca/resources/bin/orca.exe'
  const normalize = (path: string) => path.replace(/\\/g, '/').toLowerCase()
  const resolved = resolveOrcaCommand({
    env: {},
    platform: 'win32',
    execPath: 'C:/node/node.exe',
    which: (name) => (name === 'orca.exe' ? app : null),
    exists: (path) => normalize(path) === normalize(cli)
  })
  assert.equal(normalize(resolved.command), normalize(cli))
  assert.equal(resolved.kind, 'exe')
})

test('on Windows, orca.exe is preferred over orca.cmd and orca', () => {
  const which = (name: string) =>
    name === 'orca.exe' ? 'C:/bin/orca.exe' : name === 'orca.cmd' ? 'C:/bin/orca.cmd' : null
  assert.deepEqual(resolveOrcaCommand({ env: {}, platform: 'win32', which }), {
    command: 'C:/bin/orca.exe',
    kind: 'exe'
  })
})

test('a .cmd launcher is recognised on Windows', () => {
  assert.deepEqual(
    resolveOrcaCommand({ env: {}, platform: 'win32', which: () => 'C:/bin/orca.cmd' }),
    { command: 'C:/bin/orca.cmd', kind: 'cmd' }
  )
})

test('falls back to the Windows install path', () => {
  const resolved = resolveOrcaCommand({
    env: { LOCALAPPDATA: 'C:/Users/testuser/AppData/Local' },
    platform: 'win32',
    which: () => null,
    exists: () => true
  })
  assert.equal(resolved.kind, 'exe')
  assert.match(resolved.command.replace(/\\/g, '/'), /Programs\/orca\/resources\/bin\/orca\.exe$/)
})

test('a missing CLI is cli_not_found', () => {
  assert.throws(
    () => resolveOrcaCommand({ env: {}, platform: 'linux', which: () => null }),
    (error: unknown) => error instanceof OrcaCliError && error.code === 'cli_not_found'
  )
})

test('quoteForCmd quotes whitespace and cmd metacharacters', () => {
  assert.equal(quoteForCmd('orca'), 'orca')
  assert.equal(quoteForCmd('C:\\Program Files\\orca\\orca.cmd'), '"C:\\Program Files\\orca\\orca.cmd"')
  assert.equal(quoteForCmd('a&calc'), '"a&calc"')
  assert.equal(quoteForCmd('a"b'), '"a""b"')
})

/** Reverses buildCmdCommandLine's quoting/escaping for a single token. */
function decodeCmdToken(token: string): string {
  let value = token
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1).replace(/""/g, '"')
  }
  return value.replace(/%%/g, '%')
}

test('sanitizeCmdArgument doubles percent and drops CR/LF/NUL', () => {
  assert.equal(sanitizeCmdArgument('a%PATH%b'), 'a%%PATH%%b')
  assert.equal(sanitizeCmdArgument('a\r\nb\u0000c'), 'abc')
  assert.doesNotMatch(sanitizeCmdArgument('a\u0000b'), /[\u0000\r\n]/)
})

test('buildCmdCommandLine sanitizes every interpolated value', () => {
  const line = buildCmdCommandLine('C:/a%b/orca.cmd', [
    'orchestration',
    'send',
    '--to',
    'bot:na%PATH%me',
    '--chat',
    'oc_1',
    '--subject',
    'Feishu: a"b\r\nc',
    '--note',
    '^&|<>'
  ])
  assert.doesNotMatch(line, /[\r\n\u0000]/)
  // Every percent belongs to a doubled pair: no bare `%VAR%` survives.
  assert.doesNotMatch(line, /(?<!%)%(?!%)/)
  assert.ok(line.includes('C:/a%%b/orca.cmd'), 'the launcher path is escaped too')
  assert.ok(line.includes('bot:na%%PATH%%me'))
  assert.ok(line.includes('"Feishu: a""bc"'))
  assert.ok(line.includes('"^&|<>"'))
})

test('quoted cmd arguments keep their decoded value', () => {
  for (const value of ['TestBot', 'oc_123', '产品-讨论 2', "O'Brien", 'a"b', 'a%PATH%b']) {
    const token = quoteForCmd(sanitizeCmdArgument(value))
    assert.equal(decodeCmdToken(token), value, `${JSON.stringify(value)} round-trips`)
  }
})

test('sanitizeCmdSubject removes cmd metacharacters and newlines', () => {
  const samples = [
    'a%PATH%b',
    'a!x!b',
    'a&calc',
    'a|calc',
    'a"b',
    'a<b>c',
    'a(b)c',
    'a^b',
    'line1\r\nline2',
    'a\x00b'
  ]
  for (const sample of samples) {
    const output = sanitizeCmdSubject(`Feishu: ${sample}`)
    assert.doesNotMatch(output, /[%!^&|<>()"\r\n\u0000-\u001F]/)
  }
  assert.equal(sanitizeCmdSubject('Feishu: a%PATH%b'), 'Feishu: aPATHb')
  assert.equal(sanitizeCmdSubject('Feishu: a!x!b'), 'Feishu: axb')
  assert.equal(sanitizeCmdSubject('Feishu: a&calc'), 'Feishu: acalc')
  assert.equal(sanitizeCmdSubject('Feishu: a"b'), 'Feishu: ab')
  assert.equal(sanitizeCmdSubject('Feishu: line1\r\nline2'), 'Feishu: line1 line2')
})

test('sanitizeCmdSubject keeps ordinary Chinese and English names', () => {
  assert.equal(sanitizeCmdSubject('Feishu: 张三'), 'Feishu: 张三')
  assert.equal(sanitizeCmdSubject('Feishu: 产品-讨论 2'), 'Feishu: 产品-讨论 2')
  assert.equal(sanitizeCmdSubject('Feishu: 王小明'), 'Feishu: 王小明')
  assert.equal(sanitizeCmdSubject("Feishu: O'Brien"), "Feishu: O'Brien")
})

test('sanitizeCmdSubject falls back when nothing safe remains and caps length', () => {
  assert.equal(sanitizeCmdSubject('&&&'), CMD_SAFE_SUBJECT)
  assert.equal(sanitizeCmdSubject(''), CMD_SAFE_SUBJECT)
  // Orca reserves 22 units for "plugin:feishu-bridge: " out of an 80-unit title.
  assert.equal(sanitizeCmdSubject('a'.repeat(200)).length, 58)
  // A CJK Extension B letter is astral (two UTF-16 units) and is allowed.
  const astralAtCut = sanitizeCmdSubject(`${'a'.repeat(57)}\u{20000}`)
  assert.equal(astralAtCut.length, 57, 'never leaves a lone high surrogate')
})

test('sanitizeCmdSubject is idempotent after removing a separator before a combining mark', () => {
  const cases: Array<[string, string]> = [
    ['Feishu: a%\u0301', 'Feishu: á'],
    ['Feishu: a\u200C\u0301', 'Feishu: á'],
    // '=' + U+0338 composes to '≠' (Sm), which the next pass must delete.
    ['Feishu: =%\u0338', 'Feishu:'],
    ['Feishu: =%\u200C\u0338', 'Feishu:']
  ]
  for (const [sample, expected] of cases) {
    const once = sanitizeCmdSubject(sample)
    // '%' and ZWNJ are removed before truncation, so the base letter and the
    // combining mark must be composed again; otherwise a second pass through
    // sendHandoff would produce a different subject than discovery searched for.
    assert.equal(once, expected)
    assert.equal(sanitizeCmdSubject(once), once)
  }
})

test('chatSubject sanitizes only on the Windows .cmd path', () => {
  const cmd = new OrcaCli({
    command: { command: 'C:/bin/orca.cmd', kind: 'cmd' },
    platform: 'win32',
    env: {}
  })
  assert.equal(cmd.chatSubject('Feishu: a&B'), 'Feishu: aB')
  const exe = new OrcaCli({
    command: { command: 'C:/bin/orca.exe', kind: 'exe' },
    platform: 'win32',
    env: {}
  })
  assert.equal(exe.chatSubject('Feishu: a&B'), 'Feishu: a&B')
})

test('error text is stripped of ANSI and capped', () => {
  assert.equal(sanitizeCliText('\u001b[31mboom\u001b[0m\nsecond', 20), 'boom second')
  assert.equal(sanitizeCliText('x'.repeat(400)).length, 301)
})

test('listBots, listChats and readReply parse the CLI envelope', async () => {
  const state = createStateFile({
    bots: [BOT],
    chats: [
      {
        id: 'chat-1',
        title: 'Feishu: user-1',
        lastActivityAt: 5,
        lastAsked: 'question',
        lastSaid: 'answer',
        closed: false
      }
    ],
    replies: { 'chat-1': 'the full answer' }
  })
  try {
    const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(state.path) })
    assert.deepEqual(await cli.listBots(), [BOT])
    const chats = await cli.listChats('TestBot')
    assert.equal(chats.length, 1)
    assert.equal(chats[0].lastSaid, 'answer')
    assert.equal(chats[0].closed, false)
    const reply = await cli.readReply('chat-1')
    assert.equal(reply.text, 'the full answer')
    assert.equal(reply.state, 'done')
    assert.equal(reply.limited, false)
    assert.ok(reply.entries.some((entry) => entry.kind === 'tool' && entry.name === 'Bash'))
  } finally {
    state.cleanup()
  }
})

test('sendHandoff uses handoff, the plugin sender, and a body file', async () => {
  const state = createStateFile({ bots: [BOT], chats: [], autoReply: 'hi' })
  try {
    const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(state.path) })
    await cli.sendHandoff({
      bot: 'TestBot',
      chat: 'new',
      subject: 'Feishu: user-1',
      body: '[Feishu DM] user-1: hello'
    })
    const after = state.read<{ sent: Array<Record<string, string>> }>()
    assert.equal(after.sent.length, 1)
    assert.equal(after.sent[0].bot, 'TestBot')
    assert.equal(after.sent[0].chat, 'new')
    assert.equal(after.sent[0].subject, 'Feishu: user-1')
    assert.equal(after.sent[0].body, '[Feishu DM] user-1: hello')
  } finally {
    state.cleanup()
  }
})

test('an error envelope becomes an OrcaCliError with its code', async () => {
  const state = createStateFile({
    error: { command: 'bot chats', code: 'invalid_argument', message: 'No bot named X' }
  })
  try {
    const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(state.path) })
    await assert.rejects(
      () => cli.listChats('X'),
      (error: unknown) =>
        error instanceof OrcaCliError &&
        error.code === 'invalid_argument' &&
        !error.message.includes('\u001b')
    )
  } finally {
    state.cleanup()
  }
})

test('a nonzero exit without an envelope is cli_failed with sanitized stderr', async () => {
  const state = createStateFile({
    crash: { command: 'bot list', stderr: '\u001b[31mexploded\u001b[0m', exitCode: 7 }
  })
  try {
    const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(state.path) })
    await assert.rejects(
      () => cli.listBots(),
      (error: unknown) =>
        error instanceof OrcaCliError && error.code === 'cli_failed' && error.message === 'exploded'
    )
  } finally {
    state.cleanup()
  }
})

test('malformed output is cli_bad_output', async () => {
  const state = createStateFile({ malformed: 'bot list' })
  try {
    const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(state.path) })
    await assert.rejects(
      () => cli.listBots(),
      (error: unknown) => error instanceof OrcaCliError && error.code === 'cli_bad_output'
    )
  } finally {
    state.cleanup()
  }
})

test('a slow CLI call times out', async () => {
  const state = createStateFile({ bots: [BOT], sleepMs: 2000 })
  try {
    const cli = new OrcaCli({
      command: fakeOrcaScript,
      env: fakeEnv(state.path),
      timeoutMs: 100
    })
    await assert.rejects(
      () => cli.listBots(),
      (error: unknown) => error instanceof OrcaCliError && error.code === 'cli_timeout'
    )
  } finally {
    state.cleanup()
  }
})

test('a .cmd launcher runs through cmd.exe on Windows', { skip: process.platform !== 'win32' }, async () => {
  const state = createStateFile({ bots: [BOT] })
  try {
    const cli = new OrcaCli({
      command: fakeOrcaCmd,
      env: {
        ...fakeEnv(state.path),
        FAKE_NODE: process.execPath,
        FAKE_SCRIPT: fakeOrcaScript
      }
    })
    assert.deepEqual(await cli.listBots(), [BOT])
  } finally {
    state.cleanup()
  }
})

test(
  'a .cmd launcher never hands a raw subject to cmd.exe',
  { skip: process.platform !== 'win32' },
  async () => {
    const state = createStateFile({ bots: [BOT], chats: [], autoReply: 'hi' })
    try {
      const cli = new OrcaCli({
        command: fakeOrcaCmd,
        env: {
          ...fakeEnv(state.path),
          FAKE_NODE: process.execPath,
          FAKE_SCRIPT: fakeOrcaScript
        }
      })
      await cli.sendHandoff({
        bot: 'TestBot',
        chat: 'new',
        // %FAKE_ORCA_STATE% would expand inside quotes; & and ! would be parsed.
        subject: 'Feishu: a%FAKE_ORCA_STATE%b!x!&calc',
        body: 'hello'
      })
      const after = state.read<{ sent: Array<Record<string, string>> }>()
      assert.equal(after.sent.length, 1)
      assert.equal(after.sent[0].subject, 'Feishu: aFAKE_ORCA_STATEbxcalc')
      assert.doesNotMatch(after.sent[0].subject, /[%!^&|<>()"\r\n]/)
      assert.equal(after.sent[0].body, 'hello')
      assert.ok(!after.sent[0].subject.includes(state.path))
    } finally {
      state.cleanup()
    }
  }
)
