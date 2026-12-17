// Redacting logger for the Feishu/Lark SDK.
//
// The SDK logs the raw AxiosError of a failed `tenant_access_token` request.
// That error carries `config.data` (and `response.config.data`) with
// `{ app_id, app_secret }`. Node's `console.log` uses `util.inspect`, which
// ignores Axios' `toJSON` redaction, so the whole request body can end up in
// the plugin worker log.
//
// Everything below is deliberately structural: only the safe fields
// name/message/code/status/statusText are kept; config, request, response
// bodies, headers and arbitrary nested data are dropped without being read.

export type LarkLogLevel = 'error' | 'warn' | 'info' | 'debug' | 'trace'

export interface LarkLogger {
  error: (...msg: unknown[]) => void
  warn: (...msg: unknown[]) => void
  info: (...msg: unknown[]) => void
  debug: (...msg: unknown[]) => void
  trace: (...msg: unknown[]) => void
}

export type LoggerSink = Partial<Record<LarkLogLevel, (message: string) => void>>

export interface RedactionOptions {
  /** Exact secret values to scrub from retained strings (defence in depth). */
  secrets?: Iterable<string>
  /** Maximum length of a retained string. Defaults to 500. */
  maxLength?: number
}

const REDACTED = '[redacted]'
const DEFAULT_MAX_LENGTH = 500
const MAX_DEPTH = 4

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readField(value: object, key: string): unknown {
  try {
    return (value as Record<string, unknown>)[key]
  } catch {
    return undefined
  }
}

export function scrubSecrets(text: string, secrets: readonly string[]): string {
  let result = text
  for (const secret of secrets) {
    if (secret.length === 0) continue
    result = result.split(secret).join(REDACTED)
  }
  // A stringified body can still reach us as part of a message. Remove the
  // value of the usual credential keys even when we were not given the secret.
  return result
    .replace(
      /("?(?:app_secret|appSecret|tenant_access_token)"?\s*[:=]\s*)("[^"]*"|[^\s,;}]+)/gi,
      `$1${REDACTED}`
    )
    .replace(
      /("?authorization"?\s*[:=]\s*)("[^"]*"|(?:Bearer\s+)?[^\s,;}]+)/gi,
      `$1${REDACTED}`
    )
}

function sanitizeString(value: string, secrets: readonly string[], maxLength: number): string {
  const scrubbed = scrubSecrets(value, secrets)
  return scrubbed.length > maxLength ? `${scrubbed.slice(0, maxLength)}…` : scrubbed
}

function sanitizePrimitive(value: unknown, secrets: readonly string[], maxLength: number): unknown {
  if (typeof value === 'string') return sanitizeString(value, secrets, maxLength)
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
  if (typeof value === 'boolean') return value
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'symbol') return value.toString()
  if (value === null || value === undefined) return value
  return undefined
}

function safeFieldsOf(value: Record<string, unknown>, secrets: readonly string[], maxLength: number): Record<string, unknown> {
  const safe: Record<string, unknown> = {}

  const name = readField(value, 'name')
  if (typeof name === 'string') safe.name = sanitizeString(name, secrets, maxLength)

  const message = readField(value, 'message')
  if (typeof message === 'string') safe.message = sanitizeString(message, secrets, maxLength)

  const code = readField(value, 'code')
  if (typeof code === 'string') safe.code = sanitizeString(code, secrets, maxLength)
  else if (typeof code === 'number' && Number.isFinite(code)) safe.code = code

  const ownStatus = readField(value, 'status')
  if (typeof ownStatus === 'number' && Number.isFinite(ownStatus)) safe.status = ownStatus

  const ownStatusText = readField(value, 'statusText')
  if (typeof ownStatusText === 'string') safe.statusText = sanitizeString(ownStatusText, secrets, maxLength)

  // Axios puts the HTTP status on `response`; take those two fields only and
  // never walk into `response.data` or `response.config`.
  const response = readField(value, 'response')
  if (isObject(response)) {
    const status = readField(response, 'status')
    if (typeof status === 'number' && Number.isFinite(status)) safe.status = status
    const statusText = readField(response, 'statusText')
    if (typeof statusText === 'string') safe.statusText = sanitizeString(statusText, secrets, maxLength)
  }

  return safe
}

/**
 * Returns a log-safe copy of `value`: primitives pass through (strings are
 * scrubbed and truncated), arrays are walked, and objects keep only the safe
 * error fields. Buffers become a size placeholder, circular references become
 * `[circular]`, and unknown objects become `[object]`.
 */
export function redactLogValue(
  value: unknown,
  options: RedactionOptions = {},
  depth = 0,
  seen: WeakSet<object> = new WeakSet()
): unknown {
  const secrets = [...(options.secrets ?? [])].filter((secret) => typeof secret === 'string' && secret.length > 0)
  const maxLength = options.maxLength && options.maxLength > 0 ? options.maxLength : DEFAULT_MAX_LENGTH
  return redact(value, secrets, maxLength, depth, seen)
}

function redact(
  value: unknown,
  secrets: readonly string[],
  maxLength: number,
  depth: number,
  seen: WeakSet<object>
): unknown {
  const primitive = sanitizePrimitive(value, secrets, maxLength)
  if (primitive !== undefined || value === undefined || value === null) return primitive

  if (typeof value === 'function') return '[function]'
  if (!isObject(value)) return String(value)

  if (seen.has(value)) return '[circular]'
  if (depth >= MAX_DEPTH) return Array.isArray(value) ? '[array]' : '[object]'
  seen.add(value)
  try {
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
      return `[binary ${value.byteLength} bytes]`
    }
    if (Array.isArray(value)) {
      return value.map((item) => redact(item, secrets, maxLength, depth + 1, seen))
    }

    const fields = safeFieldsOf(value, secrets, maxLength)
    return Object.keys(fields).length > 0 ? fields : '[object]'
  } finally {
    seen.delete(value)
  }
}

function stringifySafe(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    const json = JSON.stringify(value)
    return json === undefined ? String(value) : json
  } catch {
    return '[unserializable]'
  }
}

/** Joins already-redacted log arguments into one line. */
export function redactLogArgs(args: readonly unknown[], options: RedactionOptions = {}): string {
  return args
    .map((arg) => stringifySafe(redactLogValue(arg, options)))
    .join(' ')
    .trim()
}

/**
 * Prepares one short diagnostic line for a bounded log ring: scrub every known
 * secret and credential pattern, collapse CR/LF/C0 controls (and other
 * whitespace runs) onto one line, then truncate to `maxLength` UTF-16 units.
 * Never returns more than `maxLength` characters.
 */
export function redactLogLine(
  text: unknown,
  secrets: Iterable<string> = [],
  maxLength = 500
): string {
  const secretList = [...secrets].filter(
    (secret): secret is string => typeof secret === 'string' && secret.length > 0
  )
  const source = typeof text === 'string' ? text : String(text ?? '')
  const scrubbed = scrubSecrets(source, secretList)
  const single = scrubbed
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const limit = typeof maxLength === 'number' && maxLength > 0 ? Math.trunc(maxLength) : DEFAULT_MAX_LENGTH
  return single.length > limit ? single.slice(0, limit) : single
}

/**
 * Builds a `Logger` for `@larksuite/channel`. The SDK passes the raw error to
 * `logger.error`, so every argument is redacted before it is written.
 */
export function createRedactingLogger(options: RedactionOptions & { sink?: LoggerSink } = {}): LarkLogger {
  const sink: LoggerSink = options.sink ?? console
  const redaction: RedactionOptions = { secrets: options.secrets, maxLength: options.maxLength }

  const emit = (level: LarkLogLevel, args: unknown[]): void => {
    try {
      const write = sink[level]
      if (typeof write === 'function') write.call(sink, `[${level}] ${redactLogArgs(args, redaction)}`)
    } catch {
      // Logging must never break the channel.
    }
  }

  return {
    error: (...msg) => emit('error', msg),
    warn: (...msg) => emit('warn', msg),
    info: (...msg) => emit('info', msg),
    debug: (...msg) => emit('debug', msg),
    trace: (...msg) => emit('trace', msg)
  }
}
