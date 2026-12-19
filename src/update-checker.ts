// On-demand, zero-telemetry update checker for Feishu Bridge (worker-only).
//
// Never runs automatically in the background and never sends user, tenant or
// machine identifiers. Queries only the pinned GitHub Releases endpoint for
// this repository with two fixed headers (`User-Agent` and `Accept`), rejects
// any redirect off `api.github.com` or non-HTTPS/non-default port, caps the
// response at 256 KiB with an 8 s overall timeout, parses only stable semver
// (`v?X.Y.Z`), and validates `html_url` against the repository's exact release
// tag URL prefix. TLS verification always remains enabled with Node's default
// (system-merged) CA store.
import { readFileSync } from 'node:fs'
import * as https from 'node:https'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { UpdateCheckResult } from './protocol'

export const UPDATE_REPO_OWNER = 'williamscohen'
export const UPDATE_REPO_NAME = 'orca-feishu-plugin'
export const UPDATE_ALLOWED_API_HOST = 'api.github.com'
export const UPDATE_RELEASE_API_URL = `https://${UPDATE_ALLOWED_API_HOST}/repos/${UPDATE_REPO_OWNER}/${UPDATE_REPO_NAME}/releases/latest`
export const UPDATE_RELEASE_TAG_PREFIX = `https://github.com/${UPDATE_REPO_OWNER}/${UPDATE_REPO_NAME}/releases/tag/v`

export const UPDATE_USER_AGENT = 'orca-feishu-bridge'
export const UPDATE_ACCEPT_HEADER = 'application/vnd.github+json'

export const UPDATE_TIMEOUT_MS = 8_000
export const UPDATE_MAX_BYTES = 256 * 1024
export const UPDATE_MAX_REDIRECTS = 2
export const UPDATE_CACHE_TTL_MS = 5 * 60 * 1000
export const UPDATE_MAX_URL_LENGTH = 2048

const STABLE_SEMVER_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const ISO_UTC_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/

export interface StableSemver {
  major: number
  minor: number
  patch: number
  /** Canonical `X.Y.Z` without leading `v`. */
  canonical: string
}

/**
 * Parses a strict stable semver (`v?X.Y.Z`). Rejects prereleases, build
 * metadata, leading zeros, whitespace, non-ASCII digits and malformed strings.
 */
export function parseStableSemver(raw: unknown): StableSemver | null {
  if (typeof raw !== 'string') return null
  if (raw.length === 0 || raw.length > 32) return null
  const match = STABLE_SEMVER_RE.exec(raw)
  if (!match) return null
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null
  }
  return {
    major,
    minor,
    patch,
    canonical: `${major}.${minor}.${patch}`
  }
}

/** Compares two parsed stable semvers: -1 if left < right, 0 if equal, 1 if left > right. */
export function compareSemver(left: StableSemver, right: StableSemver): -1 | 0 | 1 {
  if (left.major !== right.major) return left.major < right.major ? -1 : 1
  if (left.minor !== right.minor) return left.minor < right.minor ? -1 : 1
  if (left.patch !== right.patch) return left.patch < right.patch ? -1 : 1
  return 0
}

/** True only when `latest` is strictly newer than `current`. */
export function isNewerSemver(latest: StableSemver, current: StableSemver): boolean {
  return compareSemver(latest, current) > 0
}

function normalizeHost(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const host = raw.trim().toLowerCase().replace(/\.+$/, '')
  if (!host || host.startsWith('[') || host.endsWith(']') || host.includes(':') || host.includes('%')) {
    return null
  }
  return host
}

/**
 * Validates that an update API URL (or redirect Location) is strictly HTTPS on
 * the default port, credential-free, control-free and on `api.github.com`.
 */
export function validateUpdateApiUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (text === '' || text.length > UPDATE_MAX_URL_LENGTH) return null
  if (text !== raw) return null
  if (/[\s\u0000-\u001f\u007f]/.test(text)) return null
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (url.username !== '' || url.password !== '') return null
  if (url.port !== '') return null
  const host = normalizeHost(url.hostname)
  if (host !== UPDATE_ALLOWED_API_HOST) return null
  return url
}

/**
 * Validates that a release page URL matches exactly
 * `https://github.com/williamscohen/orca-feishu-plugin/releases/tag/v<semver>`
 * (and matches `expectedSemver` when supplied).
 */
export function validateReleaseUrl(raw: unknown, expectedSemver?: string): string | null {
  if (typeof raw !== 'string') return null
  if (raw.length === 0 || raw.length > UPDATE_MAX_URL_LENGTH) return null
  if (/[\s\u0000-\u001f\u007f]/.test(raw)) return null
  if (!raw.startsWith(UPDATE_RELEASE_TAG_PREFIX)) return null
  const versionPart = raw.slice(UPDATE_RELEASE_TAG_PREFIX.length)
  if (versionPart.startsWith('v')) return null
  const parsed = parseStableSemver(versionPart)
  if (!parsed) return null
  if (expectedSemver !== undefined && parsed.canonical !== expectedSemver) return null
  const exact = `${UPDATE_RELEASE_TAG_PREFIX}${parsed.canonical}`
  if (raw !== exact) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'github.com' ||
    url.port !== '' ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    return null
  }
  return exact
}

function defaultManifestPath(): string {
  // Both `src/update-checker.ts` (tests) and `dist/main.mjs` (bundled worker)
  // sit one level below the installed plugin root containing `orca-plugin.json`.
  return join(dirname(dirname(fileURLToPath(import.meta.url))), 'orca-plugin.json')
}

/** Reads and validates the installed plugin version from `orca-plugin.json`. */
export function readInstalledPluginVersion(manifestPath: string = defaultManifestPath()): string | null {
  try {
    const raw = readFileSync(manifestPath, 'utf8')
    const parsed = JSON.parse(raw) as { version?: unknown } | null
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const semver = parseStableSemver(parsed.version)
    return semver ? semver.canonical : null
  } catch {
    return null
  }
}

export interface UpdateHttpResponse {
  statusCode?: number
  headers?: Record<string, string | string[] | undefined> | undefined
  on(event: string, listener: (...args: unknown[]) => void): unknown
  destroy?(error?: Error): void
}

export interface UpdateHttpRequest {
  on(event: string, listener: (...args: unknown[]) => void): unknown
  end(): void
  destroy(error?: Error): void
}

export type UpdateHttpRequestFn = (
  options: Record<string, unknown>,
  callback: (response: UpdateHttpResponse) => void
) => UpdateHttpRequest

export type UpdateFailureReason =
  | 'invalid_url'
  | 'redirect'
  | 'timeout'
  | 'too_large'
  | 'rate_limited'
  | 'not_found'
  | 'http_status'
  | 'network'
  | 'invalid_payload'

class UpdateFailure extends Error {
  constructor(readonly reason: UpdateFailureReason) {
    super(reason)
  }
}

function headerValue(
  headers: UpdateHttpResponse['headers'],
  name: string
): string | undefined {
  if (!headers) return undefined
  const wanted = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== wanted) continue
    if (typeof value === 'string') return value
    if (Array.isArray(value) && typeof value[0] === 'string') return value[0]
  }
  return undefined
}

const productionRequest: UpdateHttpRequestFn = (options, callback) =>
  https.request(options as https.RequestOptions, (response) => {
    callback(response as unknown as UpdateHttpResponse)
  }) as unknown as UpdateHttpRequest

interface HopBody {
  kind: 'body'
  body: Buffer
}

interface HopRedirect {
  kind: 'redirect'
  location: string
}

function fetchHop(
  options: Record<string, unknown>,
  maxBytes: number,
  requestFn: UpdateHttpRequestFn
): Promise<HopBody | HopRedirect> {
  return new Promise((resolve, reject) => {
    let settled = false
    let req: UpdateHttpRequest | null = null
    const fail = (error: unknown): void => {
      if (settled) return
      settled = true
      reject(error)
    }
    const ok = (value: HopBody | HopRedirect): void => {
      if (settled) return
      settled = true
      resolve(value)
    }
    try {
      req = requestFn(options, (response) => {
        try {
          const statusCode = response.statusCode
          if (typeof statusCode === 'number' && statusCode >= 300 && statusCode < 400) {
            const location = headerValue(response.headers, 'location')
            try {
              response.destroy?.()
            } catch {
              // best effort
            }
            if (!location || location.trim() === '') {
              fail(new UpdateFailure('redirect'))
              return
            }
            ok({ kind: 'redirect', location })
            return
          }
          if (statusCode === 403 || statusCode === 429) {
            try {
              response.destroy?.()
            } catch {
              // best effort
            }
            fail(new UpdateFailure('rate_limited'))
            return
          }
          if (statusCode === 404) {
            try {
              response.destroy?.()
            } catch {
              // best effort
            }
            fail(new UpdateFailure('not_found'))
            return
          }
          if (statusCode !== 200) {
            try {
              response.destroy?.()
            } catch {
              // best effort
            }
            fail(new UpdateFailure('http_status'))
            return
          }
          const declared = headerValue(response.headers, 'content-length')
          if (declared !== undefined && /^\d+$/.test(declared.trim())) {
            if (Number(declared.trim()) > maxBytes) {
              fail(new UpdateFailure('too_large'))
              try {
                response.destroy?.()
                req?.destroy()
              } catch {
                // best effort
              }
              return
            }
          }
          const chunks: Buffer[] = []
          let total = 0
          let ended = false
          response.on('data', (chunk: unknown) => {
            if (settled) return
            const buffer = Buffer.isBuffer(chunk)
              ? chunk
              : typeof chunk === 'string'
                ? Buffer.from(chunk, 'utf8')
                : null
            if (!buffer) {
              fail(new UpdateFailure('invalid_payload'))
              return
            }
            total += buffer.length
            if (total > maxBytes) {
              fail(new UpdateFailure('too_large'))
              try {
                response.destroy?.()
                req?.destroy()
              } catch {
                // best effort
              }
              return
            }
            chunks.push(buffer)
          })
          response.on('end', () => {
            ended = true
            ok({ kind: 'body', body: Buffer.concat(chunks, total) })
          })
          response.on('error', () => {
            if (!ended) fail(new UpdateFailure('network'))
          })
          response.on('aborted', () => {
            if (!ended) fail(new UpdateFailure('network'))
          })
          response.on('close', () => {
            if (!ended && !settled) fail(new UpdateFailure('network'))
          })
        } catch (error) {
          fail(error instanceof UpdateFailure ? error : new UpdateFailure('network'))
        }
      })
      req.on?.('error', () => {
        fail(new UpdateFailure('network'))
      })
      req.on?.('timeout', () => {
        try {
          req?.destroy()
        } catch {
          // best effort
        }
        fail(new UpdateFailure('timeout'))
      })
      req.end()
    } catch (error) {
      fail(error instanceof UpdateFailure ? error : new UpdateFailure('network'))
    }
  })
}

export interface ParsedReleaseInfo {
  version: StableSemver
  releaseUrl: string
  publishedAt?: string
}

/** Parses and strictly validates the GitHub Releases `/latest` JSON response. */
export function parseLatestReleasePayload(body: Buffer): ParsedReleaseInfo | null {
  if (!Buffer.isBuffer(body) || body.length === 0) return null
  let raw: unknown
  try {
    raw = JSON.parse(body.toString('utf8'))
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  if (value.draft === true || value.prerelease === true) return null
  const version = parseStableSemver(value.tag_name)
  if (!version) return null
  const releaseUrl = validateReleaseUrl(value.html_url, version.canonical)
  if (!releaseUrl) return null
  let publishedAt: string | undefined
  if (
    typeof value.published_at === 'string' &&
    ISO_UTC_TIMESTAMP_RE.test(value.published_at) &&
    Number.isFinite(Date.parse(value.published_at))
  ) {
    publishedAt = value.published_at
  }
  return {
    version,
    releaseUrl,
    ...(publishedAt ? { publishedAt } : {})
  }
}

function messageForFailure(reason: UpdateFailureReason): string {
  switch (reason) {
    case 'timeout':
      return '检查更新超时，请稍后重试。'
    case 'rate_limited':
      return 'GitHub 接口请求过于频繁，请稍后重试。'
    case 'not_found':
      return '暂未找到已发布的版本信息。'
    case 'too_large':
      return '更新信息响应超出安全大小限制，已拒绝读取。'
    case 'redirect':
    case 'invalid_url':
      return '更新地址校验失败，已拒绝访问。'
    case 'invalid_payload':
      return '版本信息格式异常，暂无法检查更新。'
    case 'http_status':
    case 'network':
    default:
      return '检查更新失败，请检查网络后重试。'
  }
}

export interface UpdateCheckerOptions {
  /** Overrides reading `orca-plugin.json` (for unit tests). */
  readCurrentVersion?: () => string | null
  /** Test seam: replaces `https.request`; production leaves it unset. */
  request?: UpdateHttpRequestFn
  /** Clock override for deterministic cache TTL tests. */
  now?: () => number
  timeoutMs?: number
  maxBytes?: number
  maxRedirects?: number
  cacheTtlMs?: number
}

/**
 * Fetches the latest stable release metadata from GitHub Releases under the
 * full URL, redirect, timeout and size guard chain. Never throws and never
 * returns raw upstream response text.
 */
export async function fetchLatestRelease(
  options: Pick<UpdateCheckerOptions, 'request' | 'timeoutMs' | 'maxBytes' | 'maxRedirects'> = {}
): Promise<
  | { ok: true; release: ParsedReleaseInfo }
  | { ok: false; reason: UpdateFailureReason }
> {
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? Math.min(UPDATE_TIMEOUT_MS, options.timeoutMs)
      : UPDATE_TIMEOUT_MS
  const maxBytes =
    typeof options.maxBytes === 'number' && options.maxBytes > 0
      ? Math.min(UPDATE_MAX_BYTES, Math.trunc(options.maxBytes))
      : UPDATE_MAX_BYTES
  const maxRedirects = Math.min(
    UPDATE_MAX_REDIRECTS,
    typeof options.maxRedirects === 'number' && options.maxRedirects >= 0
      ? Math.trunc(options.maxRedirects)
      : UPDATE_MAX_REDIRECTS
  )
  const requestFn = options.request ?? productionRequest

  let destroyCurrent: (() => void) | null = null
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      try {
        destroyCurrent?.()
      } catch {
        // best effort
      }
      reject(new UpdateFailure('timeout'))
    }, timeoutMs)
    ;(timer as { unref?: () => void }).unref?.()
  })

  const run = async (): Promise<
    { ok: true; release: ParsedReleaseInfo } | { ok: false; reason: UpdateFailureReason }
  > => {
    let current = validateUpdateApiUrl(UPDATE_RELEASE_API_URL)
    if (!current) return { ok: false, reason: 'invalid_url' }
    let redirects = 0
    for (;;) {
      if (timedOut) return { ok: false, reason: 'timeout' }
      // Hostname is always the verified literal `api.github.com` on port 443.
      const requestOptions: Record<string, unknown> = {
        protocol: 'https:',
        hostname: UPDATE_ALLOWED_API_HOST,
        port: 443,
        path: `${current.pathname}${current.search}`,
        method: 'GET',
        headers: {
          'User-Agent': UPDATE_USER_AGENT,
          Accept: UPDATE_ACCEPT_HEADER
        },
        minVersion: 'TLSv1.2',
        timeout: timeoutMs
      }
      const hop = await fetchHop(requestOptions, maxBytes, (opts, callback) => {
        const req = requestFn(opts, callback)
        destroyCurrent = () => {
          try {
            req.destroy()
          } catch {
            // best effort
          }
        }
        return req
      })
      destroyCurrent = null
      if (hop.kind === 'redirect') {
        if (redirects >= maxRedirects) return { ok: false, reason: 'redirect' }
        redirects += 1
        let next: URL | null = null
        try {
          next = validateUpdateApiUrl(new URL(hop.location, current).toString())
        } catch {
          next = null
        }
        if (!next) return { ok: false, reason: 'redirect' }
        current = next
        continue
      }
      const parsed = parseLatestReleasePayload(hop.body)
      if (!parsed) return { ok: false, reason: 'invalid_payload' }
      return { ok: true, release: parsed }
    }
  }

  try {
    return await Promise.race([run(), timeoutPromise])
  } catch (error) {
    if (timedOut) return { ok: false, reason: 'timeout' }
    if (error instanceof UpdateFailure) return { ok: false, reason: error.reason }
    return { ok: false, reason: 'network' }
  } finally {
    if (timer) clearTimeout(timer)
    destroyCurrent = null
  }
}

interface CachedUpdateEntry {
  currentVersion: string
  result: UpdateCheckResult
  checkedAt: number
}

/**
 * Worker-side on-demand update checker with a 5-minute in-memory cache.
 * Failed responses are never cached so the user can retry immediately.
 */
export class UpdateChecker {
  private readonly readCurrentVersion: () => string | null
  private readonly now: () => number
  private readonly cacheTtlMs: number
  private readonly fetchOptions: Pick<
    UpdateCheckerOptions,
    'request' | 'timeoutMs' | 'maxBytes' | 'maxRedirects'
  >
  private cache: CachedUpdateEntry | null = null
  private inflight: Promise<UpdateCheckResult> | null = null
  private checkSeq = 0

  constructor(options: UpdateCheckerOptions = {}) {
    this.readCurrentVersion = options.readCurrentVersion ?? readInstalledPluginVersion
    this.now = options.now ?? Date.now
    this.cacheTtlMs =
      typeof options.cacheTtlMs === 'number' && options.cacheTtlMs >= 0
        ? options.cacheTtlMs
        : UPDATE_CACHE_TTL_MS
    this.fetchOptions = {
      request: options.request,
      timeoutMs: options.timeoutMs,
      maxBytes: options.maxBytes,
      maxRedirects: options.maxRedirects
    }
  }

  async check(options: { force?: boolean } = {}): Promise<UpdateCheckResult> {
    const force = options.force === true
    const currentRaw = this.readCurrentVersion()
    const current = parseStableSemver(currentRaw)
    const timestamp = this.now()
    if (!current) {
      return {
        ok: false,
        currentVersion: '',
        hasUpdate: false,
        checkedAt: timestamp,
        error: '无法读取当前插件版本。'
      }
    }

    if (
      !force &&
      this.cache &&
      this.cache.currentVersion === current.canonical &&
      timestamp >= this.cache.checkedAt &&
      timestamp - this.cache.checkedAt < this.cacheTtlMs
    ) {
      return {
        ...this.cache.result,
        cached: true
      }
    }

    if (!force && this.inflight) {
      return this.inflight
    }

    const seq = (this.checkSeq += 1)
    const run = this.performCheck(current, seq)
    if (!force) {
      this.inflight = run
      void run.finally(() => {
        if (this.inflight === run) this.inflight = null
      })
    }
    return run
  }

  clearCache(): void {
    this.checkSeq += 1
    this.cache = null
  }

  private async performCheck(current: StableSemver, seq: number): Promise<UpdateCheckResult> {
    const fetched = await fetchLatestRelease(this.fetchOptions)
    const checkedAt = this.now()
    if (!fetched.ok) {
      return {
        ok: false,
        currentVersion: current.canonical,
        hasUpdate: false,
        checkedAt,
        error: messageForFailure(fetched.reason)
      }
    }
    const latest = fetched.release.version
    const result: UpdateCheckResult = {
      ok: true,
      currentVersion: current.canonical,
      latestVersion: latest.canonical,
      hasUpdate: isNewerSemver(latest, current),
      releaseUrl: fetched.release.releaseUrl,
      ...(fetched.release.publishedAt ? { publishedAt: fetched.release.publishedAt } : {}),
      checkedAt,
      cached: false
    }
    if (this.checkSeq === seq) {
      this.cache = {
        currentVersion: current.canonical,
        result,
        checkedAt
      }
    }
    return result
  }
}
