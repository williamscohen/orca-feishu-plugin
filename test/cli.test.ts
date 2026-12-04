import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  buildCmdCommandLine,
  CMD_SAFE_SUBJECT,
  OrcaCli,
  OrcaCliError,
  quoteCmdArgument,
  resolveOrcaCommand,
  sanitizeCliText,
  sanitizeCmdSubject
} from '../src/cli'
import {
  createStateFile,
  echoArgsCmd,
  echoArgsScript,
  fakeEnv,
  fakeOrcaCmd,
  fakeOrcaScript
} from './helpers'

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

test('quoteCmdArgument escapes percent outside quotes and drops it inside', () => {
  assert.equal(quoteCmdArgument('orca'), 'orca')
  assert.equal(
    quoteCmdArgument('C:\\Program Files\\orca\\orca.cmd'),
    '"C:\\Program Files\\orca\\orca.cmd"'
  )
  assert.equal(quoteCmdArgument('a&calc'), '"a&calc"')
  assert.equal(quoteCmdArgument('a"b'), '"a""b"')
  // No quoting needed: `^%` keeps the literal percent without expanding.
  assert.equal(quoteCmdArgument('bot:100%'), 'bot:100^%')
  assert.equal(quoteCmdArgument('a%PATH%b'), 'a^%PATH^%b')
  // Quoting needed: cmd expands `%VAR%` inside quotes, so `%` must be deleted.
  assert.equal(quoteCmdArgument('a %PATH% b'), '"a PATH b"')
  // NUL/CR/LF are always dropped.
  assert.equal(quoteCmdArgument('a\r\nb\u0000c'), 'abc')
  assert.doesNotMatch(quoteCmdArgument('a\u0000b'), /[\u0000\r\n]/)
  // A run of trailing backslashes is doubled before the closing quote.
  assert.equal(quoteCmdArgument('C:\\dir with space\\'), '"C:\\dir with space\\\\"')
})

/** Reverses quoteCmdArgument for a single token (percent-preserving cases). */
function decodeCmdToken(token: string): string {
  if (token.length >= 2 && token.startsWith('"') && token.endsWith('"')) {
    let value = token.slice(1, -1)
    const trailing = value.match(/\\+$/)?.[0].length ?? 0
    if (trailing > 0) value = value.slice(0, value.length - trailing / 2)
    return value.replace(/""/g, '"')
  }
  return token.replace(/\^%/g, '%')
}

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
  // Percent is never doubled (`%%` does not fold outside a batch file).
  assert.doesNotMatch(line, /%%/)
  assert.ok(line.includes('C:/a^%b/orca.cmd'), 'the launcher path is escaped too')
  assert.ok(line.includes('bot:na^%PATH^%me'))
  assert.ok(line.includes('"Feishu: a""bc"'))
  assert.ok(line.includes('"^&|<>"'))
})

test('quoted cmd arguments keep their decoded value', () => {
  for (const value of ['TestBot', 'oc_123', '产品-讨论 2', "O'Brien", 'a"b', 'a%PATH%b', 'bot:100%']) {
    const token = quoteCmdArgument(value)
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

test('listChats rejects a response without a chat array', async () => {
  const state = createStateFile({ chatsRaw: { bot: 'TestBot' } })
  try {
    const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(state.path) })
    await assert.rejects(
      () => cli.listChats('TestBot'),
      (error: unknown) => error instanceof OrcaCliError && error.code === 'cli_bad_output'
    )
  } finally {
    state.cleanup()
  }
})

test('listChats rejects an array with a malformed entry', async () => {
  const state = createStateFile({ chats: [{ title: 'no id here' }] })
  try {
    const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(state.path) })
    await assert.rejects(
      () => cli.listChats('TestBot'),
      (error: unknown) => error instanceof OrcaCliError && error.code === 'cli_bad_output'
    )
  } finally {
    state.cleanup()
  }
})

test('listChats accepts an empty array for a new account', async () => {
  const state = createStateFile({ chats: [] })
  try {
    const cli = new OrcaCli({ command: fakeOrcaScript, env: fakeEnv(state.path) })
    assert.deepEqual(await cli.listChats('TestBot'), [])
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

/**
 * Runs a `.cmd` launcher exactly like `OrcaCli.exec` does: cmd.exe with
 * `/d /s /c`, the line `buildCmdCommandLine` produces, and
 * `windowsVerbatimArguments`. Returns the arguments the receiver saw.
 */
function runCmdLine(args: readonly string[], env: Record<string, string> = {}): string[] {
  const line = buildCmdCommandLine(echoArgsCmd, args)
  const result = spawnSync('cmd.exe', ['/d', '/s', '/c', line], {
    encoding: 'utf8',
    windowsVerbatimArguments: true,
    windowsHide: true,
    env: { ...process.env, FAKE_NODE: process.execPath, FAKE_ECHO_SCRIPT: echoArgsScript, ...env }
  })
  assert.equal(result.status, 0, `cmd failed: ${result.stderr}`)
  return JSON.parse(result.stdout) as string[]
}

const winOnly = { skip: process.platform !== 'win32' }

test('cmd.exe delivers literal percents and never expands a variable', winOnly, () => {
  // `%PATH%` exists and `%HOSTILE%` is set; neither may expand.
  assert.deepEqual(runCmdLine(['bot:100%', 'a%PATH%b', 'bot%HOSTILE%'], { HOSTILE: 'PWNED' }), [
    'bot:100%',
    'a%PATH%b',
    'bot%HOSTILE%'
  ])
})

test('cmd.exe delivers spaces, Chinese, quotes and trailing backslashes intact', winOnly, () => {
  const values = ['产品 讨论', "O'Brien", 'a"b', 'C:\\dir with space\\']
  assert.deepEqual(runCmdLine(values), values)
  // The trailing backslash must not swallow the next argument.
  assert.deepEqual(runCmdLine(['C:\\dir with space\\', 'next']), [
    'C:\\dir with space\\',
    'next'
  ])
})

test('a quoted value containing " and & cannot inject a command', winOnly, () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-cmd-inject-'))
  const marker = join(dir, 'pwned.txt')
  try {
    const payload = `a" & echo PWNED > "${marker}" & rem "`
    const args = runCmdLine([payload, 'tail'])
    assert.equal(existsSync(marker), false, 'no injected command ran')
    assert.equal(args.length, 2, 'the payload stayed one argument')
    assert.equal(args[1], 'tail')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an unexpanded %VAR% cannot turn a hostile env value into a command', winOnly, () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-cmd-init-'))
  const marker = join(dir, 'pwned.txt')
  try {
    const hostile = `" & echo PWNED > "${marker}" & rem "`
    // No whitespace/metacharacters in the token itself, so it stays unquoted
    // and `%VAR%` becomes `^%VAR^%`: cmd eats the caret, never the variable.
    const args = runCmdLine(['bot%HOSTILE%'], { HOSTILE: hostile })
    assert.equal(existsSync(marker), false, 'no injected command ran')
    assert.deepEqual(args, ['bot%HOSTILE%'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
