// Thin wrapper around the local `orca` CLI. Orca plugins have no inbound HTTP and
// no direct access to Orca's internals, so the bridge drives bots through the CLI
// and reads their transcripts back.
//
// Resolution order: ORCA_CLI_COMMAND, the CLI bundled beside the running app,
// `where orca.exe` / `which orca`, then the Windows install path. An `orca.exe`
// found at an app root is mapped to its `resources\bin\orca.exe`: the desktop
// app inherited ELECTRON_RUN_AS_NODE from Orca and would otherwise treat `bot`
// as a script name. Commands run with an args array (no shell), a 20 s timeout
// and a 16 MiB output cap. Long handoff bodies go through `--body-file`.
//
// A `.cmd`/`.bat` launcher has to run through `cmd.exe /d /s /c`, which parses
// the whole line: `%VAR%` is expanded even inside double quotes. Every value
// interpolated into that line (the launcher path, bot name, chat id, subject
// and the temp body path) goes through `quoteCmdArgument` first. Message
// bodies never reach the command line because they use `--body-file`.
import { execFile, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BotChatView, TranscriptEntry } from './replies'
import { newestAssistantText } from './replies'
import { stripAnsiSequences, truncateUtf16 } from './chunk'
import { collapseInlineUnrenderable } from './text'
import {
  parseItemDetailResult,
  parseItemListResult,
  type OrcaItem,
  type OrcaItemDetail
} from './item-format'

export interface BotInfo {
  id: string
  name: string
  agent: string
  paused: boolean
}

export class OrcaCliError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'OrcaCliError'
  }
}

export type CommandKind = 'exe' | 'cmd' | 'js'

export interface ResolvedCommand {
  command: string
  kind: CommandKind
}

export interface ResolveOptions {
  env?: Record<string, string | undefined>
  platform?: NodeJS.Platform
  which?: (name: string) => string | null
  exists?: (path: string) => boolean
  /** The executable running this process; defaults to process.execPath. */
  execPath?: string
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase()
}

/** The CLI shipped beside a packaged Windows app: `<app>\resources\bin\orca.exe`. */
function bundledCliBesideApp(
  execPath: string,
  exists: (path: string) => boolean
): string | null {
  // Packaged Windows builds run as Orca.exe; a dev build runs as electron.exe/node.exe.
  if (basename(execPath).toLowerCase() !== 'orca.exe') return null
  const candidate = join(dirname(execPath), 'resources', 'bin', 'orca.exe')
  return exists(candidate) ? candidate : null
}

/**
 * Maps the desktop app executable to the real CLI when they share an app root.
 * A worker inherits ELECTRON_RUN_AS_NODE=1, so `Orca.exe bot list` would make
 * Electron treat `bot` as a script path instead of running the CLI.
 */
function cliFromWindowsCandidate(candidate: string, exists: (path: string) => boolean): string {
  if (basename(candidate).toLowerCase() !== 'orca.exe') return candidate
  if (normalizePath(candidate).endsWith('/resources/bin/orca.exe')) return candidate
  const bundled = join(dirname(candidate), 'resources', 'bin', 'orca.exe')
  return exists(bundled) ? bundled : candidate
}

function defaultWhich(name: string): string | null {
  const finder = process.platform === 'win32' ? 'where' : 'which'
  const result = spawnSync(finder, [name], {
    encoding: 'utf8',
    timeout: 3000,
    windowsHide: true
  })
  if (result.status !== 0 || !result.stdout) return null
  const first = result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
  return first ?? null
}

function describeCommand(command: string, platform: NodeJS.Platform): ResolvedCommand {
  const lower = command.toLowerCase()
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return { command, kind: 'js' }
  }
  if (platform === 'win32' && (lower.endsWith('.cmd') || lower.endsWith('.bat'))) {
    return { command, kind: 'cmd' }
  }
  return { command, kind: 'exe' }
}

export function resolveOrcaCommand(options: ResolveOptions = {}): ResolvedCommand {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const which = options.which ?? defaultWhich
  const exists = options.exists ?? existsSync
  const execPath = options.execPath ?? process.execPath

  const fromEnv = (env.ORCA_CLI_COMMAND ?? '').trim()
  if (fromEnv) return describeCommand(fromEnv, platform)

  if (platform === 'win32') {
    // Prefer the CLI that belongs to the app this worker runs inside.
    const bundled = bundledCliBesideApp(execPath, exists)
    if (bundled) return { command: bundled, kind: 'exe' }
  }

  // On Linux, `orca` can be the GNOME screen reader, not the Orca CLI. The
  // desktop CLI is installed as `orca-ide`, so try that first and only fall
  // back to the bare name.
  const names =
    platform === 'win32'
      ? ['orca.exe', 'orca.cmd', 'orca']
      : platform === 'linux'
        ? ['orca-ide', 'orca']
        : ['orca']
  for (const name of names) {
    const found = which(name)
    if (found) {
      const command = platform === 'win32' ? cliFromWindowsCandidate(found, exists) : found
      return describeCommand(command, platform)
    }
  }

  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA ?? ''
    const fallback = localAppData
      ? join(localAppData, 'Programs', 'orca', 'resources', 'bin', 'orca.exe')
      : ''
    if (fallback && exists(fallback)) return { command: fallback, kind: 'exe' }
  }

  throw new OrcaCliError(
    'cli_not_found',
    '找不到 orca 命令行。请把 orca 加入 PATH，或设置 ORCA_CLI_COMMAND。'
  )
}

/**
 * Removes ANSI codes and every unrenderable character (C0/C1 controls, lone
 * surrogates, Zl/Zp and non-joiner format characters), collapses whitespace to
 * one line, and caps the length shown in the panel/log.
 */
export function sanitizeCliText(input: unknown, maxLength = 300): string {
  const text = typeof input === 'string' ? input : input == null ? '' : String(input)
  const cleaned = collapseInlineUnrenderable(stripAnsiSequences(text)).trim()
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength)}…` : cleaned
}

/** A subject that stays meaningful but cannot be interpreted by cmd.exe. */
export const CMD_SAFE_SUBJECT = 'Feishu: message'

/**
 * Orca caps a title at 80 UTF-16 units and prefixes a plugin sender with
 * `plugin:feishu-bridge: ` (22 units), so `--subject` must stay within 58.
 * Then Orca's own `clipAtWord(subject, 58)` never truncates the title and
 * `discoverNewChat` can still match the new chat.
 */
const CMD_SUBJECT_MAX_LENGTH = 58

/**
 * `cmd.exe /c` expands `%VAR%` even inside double quotes, so any text derived
 * from a Feishu display name or group name must be reduced before it reaches a
 * `.cmd`/`.bat` launcher. Keep Unicode letters, digits, combining marks and a
 * short set of inert punctuation; drop CR/LF, control characters and every cmd
 * metacharacter (`% ! ^ & | < > ( ) "`).
 */
export function sanitizeCmdSubject(value: string): string {
  let cleaned = value.normalize('NFC')
  // Filtering can drop a separator between a base letter and its combining
  // mark, and composing them can produce a character outside the allowed class
  // (e.g. '=' + U+0338 becomes '≠', which the next pass would delete). Repeat
  // filter -> NFC until stable: sendHandoff sanitizes the already-sanitized
  // subject again, and discovery must use the string the title is built from.
  // Each round only removes characters or composes them, so 8 rounds is ample.
  for (let round = 0; round < 8; round += 1) {
    const next = cleaned
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/[^\p{L}\p{N}\p{M} _.,:;'+@#/[\]=~-]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .normalize('NFC')
    if (next === cleaned) break
    cleaned = next
  }
  const normalized = cleaned
  return truncateUtf16(normalized, CMD_SUBJECT_MAX_LENGTH).trimEnd() || CMD_SAFE_SUBJECT
}

interface Envelope {
  ok?: boolean
  result?: unknown
  error?: { code?: unknown; message?: unknown }
}

function parseEnvelope(stdout: string): Envelope | null {
  const text = stdout.replace(/^﻿/, '').trim()
  if (!text) return null
  for (const candidate of [text, text.slice(text.indexOf('{'))]) {
    if (!candidate.startsWith('{')) continue
    try {
      const parsed = JSON.parse(candidate)
      if (parsed && typeof parsed === 'object' && typeof parsed.ok === 'boolean') {
        return parsed as Envelope
      }
    } catch {
      // Try the next candidate.
    }
  }
  return null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asNullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function toBotChat(raw: unknown): BotChatView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const id = asString(value.id)
  if (!id) return null
  return {
    id,
    title: typeof value.title === 'string' ? value.title : null,
    lastActivityAt: asNullableNumber(value.lastActivityAt),
    lastAsked: typeof value.lastAsked === 'string' ? value.lastAsked : null,
    lastSaid: typeof value.lastSaid === 'string' ? value.lastSaid : null,
    home: value.home === true,
    closed: value.closed === true
  }
}

export interface ReadReplyResult {
  text: string | null
  state: string | null
  entries: TranscriptEntry[]
  /** `orca agent read` omitted some transcript content. */
  limited: boolean
}

export interface SendHandoffOptions {
  bot: string
  /** A chat id, or `new` to start a new chat. */
  chat: string
  subject: string
  body: string
}

export interface OrcaCliOptions {
  command?: string | ResolvedCommand
  env?: Record<string, string | undefined>
  platform?: NodeJS.Platform
  timeoutMs?: number
  maxBuffer?: number
}

interface ExecResult {
  stdout: string
  stderr: string
  code: number
}

export class OrcaCli {
  private readonly resolved: ResolvedCommand
  private readonly env: Record<string, string | undefined>
  private readonly platform: NodeJS.Platform
  private readonly timeoutMs: number
  private readonly maxBuffer: number

  constructor(options: OrcaCliOptions = {}) {
    this.platform = options.platform ?? process.platform
    this.resolved =
      typeof options.command === 'object'
        ? options.command
        : options.command
          ? describeCommand(options.command, this.platform)
          : resolveOrcaCommand({ env: options.env, platform: this.platform })
    this.env = options.env ?? process.env
    this.timeoutMs = options.timeoutMs ?? 20_000
    this.maxBuffer = options.maxBuffer ?? 16 * 1024 * 1024
  }

  get command(): ResolvedCommand {
    return this.resolved
  }

  /**
   * The subject as the CLI will turn it into a chat title on this invocation
   * path. Callers that discover the new chat by title must use this value so a
   * sanitized title still matches. The `.exe`/Node path is left untouched.
   */
  chatSubject(subject: string): string {
    return this.usesCmdShell() ? sanitizeCmdSubject(subject) : subject
  }

  private usesCmdShell(): boolean {
    return this.resolved.kind === 'cmd' && this.platform === 'win32'
  }

  async listBots(): Promise<BotInfo[]> {
    const result = await this.call(['bot', 'list', '--json'])
    const record = result && typeof result === 'object' ? (result as Record<string, unknown>) : {}
    return asArray(record.bots).flatMap((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
      const value = raw as Record<string, unknown>
      const name = asString(value.name)
      if (!name) return []
      return [
        {
          id: asString(value.id),
          name,
          agent: asString(value.agent),
          paused: value.paused === true
        }
      ]
    })
  }

  async listChats(bot: string): Promise<BotChatView[]> {
    if (!bot.trim()) throw new OrcaCliError('invalid_bot', '未选择 Orca Bot。')
    const result = await this.call(['bot', 'chats', '--bot', bot, '--json'])
    const record = result && typeof result === 'object' ? (result as Record<string, unknown>) : {}
    // A malformed response is a failed read, never an empty chat list: the
    // bridge uses this result as its discovery baseline, so accepting a partial
    // list would let a handoff bind a pre-existing same-title chat. An empty
    // array is still valid (a new account really has no chats).
    if (!Array.isArray(record.chats)) {
      throw new OrcaCliError('cli_bad_output', 'orca bot chats 返回的会话列表格式异常。')
    }
    return record.chats.map((raw) => {
      const chat = toBotChat(raw)
      if (!chat) {
        throw new OrcaCliError('cli_bad_output', 'orca bot chats 返回了格式异常的会话条目。')
      }
      return chat
    })
  }

  async readReply(chatId: string): Promise<ReadReplyResult> {
    if (!chatId.trim()) throw new OrcaCliError('invalid_chat', '会话 id 为空。')
    const result = await this.call([
      'agent',
      'read',
      `orca_session_id:${chatId}`,
      '--limit',
      '100',
      '--json'
    ])
    const record = result && typeof result === 'object' ? (result as Record<string, unknown>) : {}
    const entries = asArray(record.entries) as TranscriptEntry[]
    return {
      text: newestAssistantText(entries),
      state: typeof record.state === 'string' ? record.state : null,
      entries,
      limited: record.limited === true
    }
  }

  /**
   * Lists a bot's items. `status` is passed through verbatim (`needs-you`,
   * `in-progress`, or a comma list the CLI accepts); `limit` is bounded by the
   * CLI itself. A malformed result is an empty list, never a partial one.
   */
  async listItems(
    bot: string,
    options: { status?: string; limit?: number } = {}
  ): Promise<OrcaItem[]> {
    if (!bot.trim()) return []
    const args = ['bot', 'item', 'list', '--bot', bot]
    const status = typeof options.status === 'string' ? options.status.trim() : ''
    if (status) args.push('--status', status)
    const limit =
      typeof options.limit === 'number' && Number.isFinite(options.limit)
        ? Math.min(100, Math.max(1, Math.trunc(options.limit)))
        : 50
    args.push('--limit', String(limit), '--json')
    return parseItemListResult(await this.call(args))
  }

  /** One item plus its newest unanswered `ask`; null when it disappeared. */
  async showItem(itemNumber: number): Promise<OrcaItemDetail | null> {
    if (!Number.isInteger(itemNumber) || itemNumber <= 0) {
      throw new OrcaCliError('invalid_item', '事项编号无效。')
    }
    return parseItemDetailResult(
      await this.call(['bot', 'item', 'show', String(itemNumber), '--json'])
    )
  }

  async sendHandoff(options: SendHandoffOptions): Promise<void> {
    if (!options.bot.trim()) throw new OrcaCliError('invalid_bot', '未选择 Orca Bot。')
    const bodyFile = join(
      tmpdir(),
      `orca-feishu-bridge-${process.pid}-${randomUUID()}.txt`
    )
    await writeFile(bodyFile, options.body, { encoding: 'utf8', mode: 0o600 })
    try {
      await this.call([
        'orchestration',
        'send',
        '--to',
        `bot:${options.bot}`,
        '--chat',
        options.chat,
        '--type',
        'handoff',
        '--subject',
        this.chatSubject(options.subject),
        '--from',
        'plugin:feishu-bridge',
        '--body-file',
        bodyFile,
        '--json'
      ])
    } finally {
      await unlink(bodyFile).catch(() => {})
    }
  }

  private async call(args: string[]): Promise<unknown> {
    const result = await this.exec(args)
    const envelope = parseEnvelope(result.stdout)
    if (envelope?.ok === true) return envelope.result
    if (envelope?.ok === false) {
      const code = asString(envelope.error?.code) || 'cli_error'
      const message = sanitizeCliText(envelope.error?.message) || `orca 退出码 ${result.code}`
      throw new OrcaCliError(code, message)
    }
    if (result.code !== 0) {
      const detail =
        sanitizeCliText(result.stderr) || sanitizeCliText(result.stdout) || `orca 退出码 ${result.code}`
      throw new OrcaCliError('cli_failed', detail)
    }
    throw new OrcaCliError('cli_bad_output', 'orca 返回了无法解析的输出。')
  }

  private exec(args: string[]): Promise<ExecResult> {
    let file: string
    let finalArgs: string[]
    let windowsVerbatimArguments = false

    if (this.resolved.kind === 'js') {
      file = process.execPath
      finalArgs = [this.resolved.command, ...args]
    } else if (this.usesCmdShell()) {
      file = this.env.ComSpec || process.env.ComSpec || 'cmd.exe'
      finalArgs = ['/d', '/s', '/c', buildCmdCommandLine(this.resolved.command, args)]
      windowsVerbatimArguments = true
    } else {
      file = this.resolved.command
      finalArgs = args
    }

    return new Promise((resolve, reject) => {
      execFile(
        file,
        finalArgs,
        {
          encoding: 'utf8',
          timeout: this.timeoutMs,
          maxBuffer: this.maxBuffer,
          windowsHide: true,
          shell: false,
          windowsVerbatimArguments,
          env: this.env as NodeJS.ProcessEnv
        },
        (error, stdout, stderr) => {
          if (error) {
            const failure = error as NodeJS.ErrnoException & {
              killed?: boolean
              signal?: string
              code?: number | string
            }
            if (failure.code === 'ENOENT') {
              reject(
                new OrcaCliError(
                  'cli_not_found',
                  `无法启动 orca 命令行：${sanitizeCliText(this.resolved.command)}`
                )
              )
              return
            }
            if (failure.killed || failure.signal === 'SIGTERM') {
              reject(new OrcaCliError('cli_timeout', 'orca 命令行执行超时。'))
              return
            }
            if (typeof failure.code === 'string') {
              reject(
                new OrcaCliError('cli_failed', sanitizeCliText(stderr) || sanitizeCliText(failure.message))
              )
              return
            }
            resolve({
              stdout: String(stdout ?? ''),
              stderr: String(stderr ?? ''),
              code: typeof failure.code === 'number' ? failure.code : 1
            })
            return
          }
          resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), code: 0 })
        }
      )
    })
  }
}

/** Characters that force double quoting on a `cmd.exe /c` command line. */
const CMD_QUOTE_TRIGGER = /[\s"&|<>^]/

/**
 * Neutralizes and quotes one dynamic value for the `cmd.exe /d /s /c` line.
 *
 * NUL/CR/LF are dropped because cmd cannot carry them. A token that needs no
 * quoting (no whitespace, `"`, `&`, `|`, `<`, `>`, `^`) escapes every `%` as
 * `^%`: cmd consumes the caret, so the value arrives with its literal `%` and
 * nothing expands (`bot:100%` arrives as `bot:100%`). Inside double quotes `^`
 * is not an escape and `%VAR%` still expands, so a quoted token cannot keep a
 * `%` at all — every `%` is deleted there instead. `"` is doubled (cmd's
 * in-quote escape here), and a run of N trailing backslashes is written as 2N
 * before the closing quote so `"C:\dir with space\\"` does not swallow the
 * next argument.
 *
 * Remaining limitation: a backslash immediately followed by an embedded `"`
 * (e.g. `a\"b`) cannot round-trip under the `""` rule. No value the bridge
 * interpolates (bot name, chat id, subject, temp path) can produce that shape.
 */
export function quoteCmdArgument(value: string): string {
  const cleaned = value.replace(/[\u0000\r\n]/g, '')
  if (!CMD_QUOTE_TRIGGER.test(cleaned)) return cleaned.replace(/%/g, '^%')
  const escaped = cleaned.replace(/%/g, '').replace(/"/g, '""')
  const trailing = escaped.match(/\\+$/)?.[0].length ?? 0
  return `"${escaped}${'\\'.repeat(trailing)}"`
}

/**
 * Builds the single line passed to `cmd.exe /d /s /c` for a `.cmd`/`.bat`
 * launcher. Every token is sanitized and quoted by `quoteCmdArgument`, and the
 * whole line is wrapped in the outer pair that `/s` strips. Pure, so the
 * escaping is unit-testable.
 */
export function buildCmdCommandLine(command: string, args: readonly string[]): string {
  const line = [command, ...args].map(quoteCmdArgument).join(' ')
  return `"${line}"`
}

export function createOrcaCli(options: OrcaCliOptions = {}): OrcaCli {
  return new OrcaCli(options)
}

// Re-exported for callers that only need the executable name in an error message.
export function commandExtension(command: string): string {
  return extname(command)
}
