// Bot avatar synchronization for the Feishu Bridge panel.
//
// The panel HTML never requests an external URL. The worker reads the bot's
// `avatar_url` through the tenant-authenticated SDK client, downloads the image
// itself under strict SSRF/content guards, and hands the panel a bounded
// `data:image/...;base64,...` URI. The raw URL is never logged, persisted or
// sent to the panel.
//
// Download guard chain (every hop, including redirects):
//   1. HTTPS only, default port only, no userinfo, no IP literal, no controls.
//   2. Host must be a subdomain of an official Feishu/Lark static CDN domain.
//   3. DNS is resolved once; every address must be public unicast (no loopback,
//      RFC1918, CGNAT, link-local, multicast, documentation, IPv6 specials,
//      IPv4-mapped IPv6). The validated addresses are pinned via a custom
//      `lookup` so TLS cannot be redirected by a second DNS answer.
//   4. Redirects are followed manually (at most 2), and each Location goes
//      through the full URL/DNS/IP validation again.
//   5. Response body is capped (content-length and streaming), timeout covers
//      the whole chain, and the MIME type comes only from magic bytes: PNG,
//      JPEG, GIF87a/GIF89a or WebP. SVG/HTML/everything else is rejected.
// TLS verification stays on with Node's default (system-merged) CA; no custom
// `ca` and never `rejectUnauthorized: false`.
import { isIP } from 'node:net'
import { lookup as dnsLookup } from 'node:dns'
import * as https from 'node:https'
import { sanitizeAppName } from './config'
import type { LogLevel } from './protocol' // type-only; keeps the module tree explicit

export const BOT_INFO_URL = '/open-apis/bot/v3/info'
export const BOT_INFO_TIMEOUT_MS = 4000
export const AVATAR_TIMEOUT_MS = 4000
export const AVATAR_MAX_BYTES = 512 * 1024
export const AVATAR_MAX_REDIRECTS = 2

/** Group picker avatar bounds: smaller & faster so a large chat list stays responsive. */
export const CHAT_AVATAR_CONCURRENCY = 4
export const CHAT_AVATAR_MAX_UNCACHED_PER_LIST = 40
export const CHAT_AVATAR_TIMEOUT_MS = 2_500
export const CHAT_AVATAR_MAX_BYTES = 128 * 1024
export const CHAT_AVATAR_CACHE_TTL_MS = 30 * 60 * 1000
export const CHAT_AVATAR_CACHE_MAX_ENTRIES = 200

/** Longest valid data URI produced from a 512 KiB image plus its prefix. */
export const AVATAR_MAX_DATA_URI_LENGTH = 700_000
export const AVATAR_MAX_URL_LENGTH = 2048

/** Official static asset domains a bot avatar may come from (subdomains only). */
export const AVATAR_ALLOWED_HOST_SUFFIXES = [
  'feishucdn.com',
  'larksuitecdn.com',
  'byteimg.com',
  'feishu.cn',
  'larksuite.com'
] as const

export type AvatarMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
export type AvatarImageKind = 'png' | 'jpeg' | 'gif' | 'webp'

const MIME_BY_KIND: Record<AvatarImageKind, AvatarMime> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}

const DATA_URI_PREFIX: Record<AvatarMime, string> = {
  'image/png': 'data:image/png;base64,',
  'image/jpeg': 'data:image/jpeg;base64,',
  'image/gif': 'data:image/gif;base64,',
  'image/webp': 'data:image/webp;base64,'
}

const STRICT_AVATAR_DATA_URI = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/

/**
 * Strict four-MIME data-URI check shared by cache hits and downloads. Only
 * PNG/JPEG/GIF/WebP base64 payloads within the bounded length are accepted, so
 * a polluted cache entry or injected download can never surface SVG/HTML or a
 * non-image URI to the panel.
 */
function isStrictAvatarDataUri(value: unknown): value is string {
  if (typeof value !== 'string' || value === '' || value.length > AVATAR_MAX_DATA_URI_LENGTH) {
    return false
  }
  return STRICT_AVATAR_DATA_URI.test(value)
}

/** The minimum bot-info client shape this module needs. */
export interface BotInfoChannel {
  rawClient?: {
    request?: (options: { method: string; url: string; timeout: number }) => Promise<unknown>
  }
}

export interface BotInfoOutcome {
  ok: boolean
  /** Present only when the platform returned a usable URL string. */
  avatarUrl?: string
  /** Sanitized optional `bot.app_name`. */
  botDisplayName?: string
}

export interface ParsedBotInfo {
  avatarUrl: string
  botDisplayName?: string
}

/** Strips trailing dots and lowercases a hostname; null when suspicious. */
export function normalizeAvatarHostname(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let host = raw.trim().toLowerCase()
  if (!host) return null
  host = host.replace(/\.+$/, '')
  if (!host) return null
  // Bracketed/raw IPv6, zone ids, and any colon-bearing host are rejected.
  if (host.startsWith('[') || host.endsWith(']') || host.includes(':') || host.includes('%')) {
    return null
  }
  // IPv4 literals and numeric-only hosts are rejected.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null
  if (/^[0-9.]+$/.test(host)) return null
  if (host.startsWith('.') || host.endsWith('.') || host.includes('..')) return null
  // Only DNS-label characters are acceptable; controls, spaces and slashes
  // in a host never reach a request.
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(host)) return null
  return host
}

/** True when `raw` is a subdomain of one of the official CDN domains. */
export function isAllowedAvatarHost(raw: unknown): boolean {
  const host = normalizeAvatarHostname(raw)
  if (!host) return false
  for (const domain of AVATAR_ALLOWED_HOST_SUFFIXES) {
    const suffix = `.${domain}`
    if (!host.endsWith(suffix)) continue
    const prefix = host.slice(0, host.length - suffix.length)
    if (prefix !== '' && !prefix.startsWith('.') && !prefix.endsWith('.')) return true
  }
  return false
}

/**
 * Parses and validates an avatar URL. Returns the normalized URL only when it
 * is HTTPS, default-port, credential-free, non-literal-host, control-free and
 * on an allowlisted official subdomain.
 */
export function validateAvatarUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  // Reject any whitespace or control character in the source string itself;
  // a URL that needed trimming is not normalized into something "safe".
  if (text === '' || text.length > AVATAR_MAX_URL_LENGTH) return null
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
  // `URL` normalizes an explicit :443 to an empty port; anything left is a
  // non-default port and is rejected.
  if (url.port !== '') return null
  const host = normalizeAvatarHostname(url.hostname)
  if (!host) return null
  if (!isAllowedAvatarHost(host)) return null
  return url
}

// ---------------------------------------------------------------------------
// Public-unicast address checks
// ---------------------------------------------------------------------------

function parseIPv4(address: string): number[] | null {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return null
  const octets = address.split('.').map((part) => Number(part))
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return null
  return octets
}

function isPublicIPv4(octets: readonly number[]): boolean {
  const [a, b, c] = octets as [number, number, number, number]
  if (a === 0) return false // 0.0.0.0/8 "this network"
  if (a === 10) return false // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return false // CGNAT 100.64.0.0/10
  if (a === 127) return false // loopback
  if (a === 169 && b === 254) return false // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false // RFC1918
  if (a === 192 && b === 0 && c === 0) return false // IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return false // TEST-NET-1
  if (a === 192 && b === 168) return false // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return false // benchmarking
  if (a === 198 && b === 51 && c === 100) return false // TEST-NET-2
  if (a === 192 && b === 88 && c === 99) return false // deprecated 6to4 relay anycast
  if (a === 203 && b === 0 && c === 113) return false // TEST-NET-3
  if (a >= 224) return false // multicast 224/4 + reserved 240/4 + broadcast
  return true
}

function parseIPv6(address: string): number[] | null {
  if (!address.includes(':')) return null
  const halves = address.split('::')
  if (halves.length > 2) return null
  const parsePart = (part: string): number[] | null => {
    if (part === '') return []
    const pieces = part.split(':')
    const out: number[] = []
    for (const piece of pieces) {
      if (piece.includes('.')) {
        const octets = parseIPv4(piece)
        if (!octets) return null
        out.push((octets[0]! << 8) | octets[1]!, (octets[2]! << 8) | octets[3]!)
        continue
      }
      if (!/^[0-9a-f]{1,4}$/.test(piece)) return null
      out.push(Number.parseInt(piece, 16))
    }
    return out
  }
  if (halves.length === 1) {
    const only = parsePart(halves[0]!)
    return only && only.length === 8 ? only : null
  }
  const left = parsePart(halves[0]!)
  const right = parsePart(halves[1]!)
  if (!left || !right) return null
  const missing = 8 - left.length - right.length
  if (missing < 1) return null
  return [...left, ...Array.from({ length: missing }, () => 0), ...right]
}

function isPublicIPv6(hextets: readonly number[]): boolean {
  const h = hextets as [number, number, number, number, number, number, number, number]
  const allZero = h.every((value) => value === 0)
  if (allZero) return false // ::
  const firstZero = h.slice(0, 5).every((value) => value === 0)
  // IPv4-mapped (::ffff:0:0/96), IPv4-compatible (::/96, includes ::1) and
  // the unspecified address are all refused regardless of the embedded IPv4.
  if (firstZero && (h[5] === 0 || h[5] === 0xffff)) return false
  if ((h[0] & 0xfe00) === 0xfc00) return false // unique local fc00::/7
  if ((h[0] & 0xffc0) === 0xfe80) return false // link-local fe80::/10
  if ((h[0] & 0xffc0) === 0xfec0) return false // deprecated site-local
  if ((h[0] & 0xff00) === 0xff00) return false // multicast ff00::/8
  if (h[0] === 0x2001 && h[1] === 0x0db8) return false // documentation 2001:db8::/32
  if (h[0] === 0x2001 && h[1] === 0x0002 && h[2] === 0) return false // benchmarking 2001:2::/48
  // ORCHID / ORCHIDv2 (non-routable identifiers): 2001:10::/28, 2001:20::/28
  if (h[0] === 0x2001 && (h[1]! & 0xfff0) === 0x0010) return false
  if (h[0] === 0x2001 && (h[1]! & 0xfff0) === 0x0020) return false
  if (h[0] === 0x3fff && (h[1]! & 0xf000) === 0) return false // documentation 3fff::/20
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return false // discard 100::/64
  if (h[0] === 0x0064 && h[1] === 0xff9b) return false // NAT64 64:ff9b::/96
  if (h[0] === 0x2002) {
    // 6to4 embeds an IPv4 address in hextets 1-2; allow only when public.
    const embedded = [h[1]! >> 8, h[1]! & 0xff, h[2]! >> 8, h[2]! & 0xff]
    return isPublicIPv4(embedded)
  }
  if (h[0] === 0x2001 && h[1] === 0) return false // Teredo 2001::/32
  // Global unicast 2000::/3 is the only other public block.
  return (h[0] & 0xe000) === 0x2000
}

/** True only for a public, globally routable unicast IPv4/IPv6 literal. */
export function isPublicUnicastAddress(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  const address = raw.trim().toLowerCase()
  if (!address || address.includes('%')) return false
  const family = isIP(address)
  if (family === 4) {
    const octets = parseIPv4(address)
    return octets !== null && isPublicIPv4(octets)
  }
  if (family === 6) {
    const hextets = parseIPv6(address)
    return hextets !== null && isPublicIPv6(hextets)
  }
  return false
}

// ---------------------------------------------------------------------------
// DNS + pinned lookup
// ---------------------------------------------------------------------------

export interface ResolvedAddress {
  address: string
  family: 4 | 6
}

/**
 * Node-style lookup callback: `(err, address, family)` normally, or an array
 * of `{ address, family }` when `options.all` is true.
 */
export type AvatarLookupCallback = (
  error: NodeJS.ErrnoException | null,
  address?: string | ResolvedAddress[],
  family?: number
) => void

export type AvatarLookupFn = (
  hostname: string,
  options: { all?: boolean; family?: number; hints?: number },
  callback: AvatarLookupCallback
) => void

/** A lookup that returns only the addresses validated up front (no second DNS answer). */
export function pinnedLookup(addresses: readonly ResolvedAddress[]): AvatarLookupFn {
  const pinned = addresses.map((entry) => ({ address: entry.address, family: entry.family }))
  return (hostname, options, callback) => {
    void hostname
    if (pinned.length === 0) {
      callback(Object.assign(new Error('DNS lookup returned no addresses'), { code: 'ENOTFOUND' }))
      return
    }
    if (options?.all === true) {
      callback(null, pinned.map((entry) => ({ ...entry })))
      return
    }
    callback(null, pinned[0]!.address, pinned[0]!.family)
  }
}

function defaultAvatarLookup(
  hostname: string,
  _options: { all?: boolean; family?: number; hints?: number },
  callback: AvatarLookupCallback
): void {
  dnsLookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
    if (error) {
      callback(error)
      return
    }
    const list: ResolvedAddress[] = []
    for (const entry of addresses) {
      const family = entry.family === 6 ? 6 : 4
      list.push({ address: entry.address, family })
    }
    callback(null, list)
  })
}

/**
 * Resolves `hostname` and returns the addresses only when every answer is a
 * public unicast address. Any failure or any single non-public answer rejects
 * the whole host.
 */
export async function resolvePublicAvatarAddresses(
  hostname: string,
  lookup: AvatarLookupFn = defaultAvatarLookup
): Promise<ResolvedAddress[] | null> {
  const raw = await new Promise<unknown>((resolve) => {
    let settled = false
    const done = (value: unknown): void => {
      if (settled) return
      settled = true
      resolve(value)
    }
    try {
      lookup(hostname, { all: true }, (error, addresses) => {
        if (error) {
          done(null)
          return
        }
        done(addresses)
      })
    } catch {
      done(null)
    }
  })
  const list = Array.isArray(raw) ? raw : []
  if (list.length === 0) return null
  const out: ResolvedAddress[] = []
  for (const entry of list) {
    const address =
      typeof entry === 'string'
        ? entry
        : entry && typeof entry === 'object' && typeof (entry as { address?: unknown }).address === 'string'
          ? (entry as { address: string }).address
          : ''
    if (!address) return null
    if (!isPublicUnicastAddress(address)) return null
    const family = isIP(address) === 6 ? 6 : 4
    const declared =
      entry && typeof entry === 'object'
        ? (entry as { family?: unknown }).family
        : undefined
    if (declared !== undefined && declared !== family) return null
    out.push({ address, family })
  }
  return out
}

// ---------------------------------------------------------------------------
// Magic bytes + data URI
// ---------------------------------------------------------------------------

/** Identifies PNG/JPEG/GIF/WebP strictly by magic bytes; everything else is null. */
export function detectAvatarImageKind(buffer: Buffer): AvatarImageKind | null {
  if (!Buffer.isBuffer(buffer)) return null
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png'
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg'
  }
  if (
    buffer.length >= 6 &&
    buffer.subarray(0, 6).toString('ascii') === 'GIF87a'
  ) {
    return 'gif'
  }
  if (
    buffer.length >= 6 &&
    buffer.subarray(0, 6).toString('ascii') === 'GIF89a'
  ) {
    return 'gif'
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp'
  }
  return null
}

export function avatarMimeForKind(kind: AvatarImageKind): AvatarMime {
  return MIME_BY_KIND[kind]
}

export function avatarDataUriFor(buffer: Buffer, kind: AvatarImageKind): string {
  return `${DATA_URI_PREFIX[MIME_BY_KIND[kind]]}${buffer.toString('base64')}`
}

// ---------------------------------------------------------------------------
// Cached avatar shape (stored per profile in plugin-private storage)
// ---------------------------------------------------------------------------

export interface CachedAvatar {
  dataUri: string
  mime: AvatarMime
  fetchedAt: number
  botDisplayName?: string
}

function isAvatarMime(value: unknown): value is AvatarMime {
  return (
    value === 'image/png' ||
    value === 'image/jpeg' ||
    value === 'image/gif' ||
    value === 'image/webp'
  )
}

/**
 * Defensively validates a stored avatar record: the data URI must carry one of
 * the four allowed prefixes, a matching MIME and a bounded base64 payload.
 * Anything damaged or oversized is treated as "no cache".
 */
export function normalizeCachedAvatar(raw: unknown): CachedAvatar | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const dataUri = value.dataUri
  const mime = value.mime
  if (typeof dataUri !== 'string' || !isAvatarMime(mime)) return null
  if (dataUri.length > AVATAR_MAX_DATA_URI_LENGTH) return null
  const prefix = DATA_URI_PREFIX[mime]
  if (!dataUri.startsWith(prefix)) return null
  const payload = dataUri.slice(prefix.length)
  if (payload === '' || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return null
  const fetchedAt =
    typeof value.fetchedAt === 'number' && Number.isFinite(value.fetchedAt)
      ? value.fetchedAt
      : 0
  const botDisplayName = sanitizeAppName(value.botDisplayName)
  return {
    dataUri,
    mime,
    fetchedAt,
    ...(botDisplayName ? { botDisplayName } : {})
  }
}

// ---------------------------------------------------------------------------
// Bot info (`/open-apis/bot/v3/info`)
// ---------------------------------------------------------------------------

/** Parses the bot info envelope defensively; rejects non-zero codes and missing fields. */
export function parseBotInfoResponse(raw: unknown): ParsedBotInfo | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  if (value.code !== undefined && value.code !== 0) return null
  const bot = value.bot
  if (!bot || typeof bot !== 'object' || Array.isArray(bot)) return null
  const fields = bot as Record<string, unknown>
  const avatarUrl = fields.avatar_url
  if (typeof avatarUrl !== 'string' || avatarUrl.trim() === '') return null
  const botDisplayName = sanitizeAppName(fields.app_name)
  return {
    avatarUrl: avatarUrl.trim(),
    ...(botDisplayName ? { botDisplayName } : {})
  }
}

/** Reads the bot's avatar URL and optional display name through the live channel. */
export async function requestBotInfo(
  channel: BotInfoChannel,
  options: { timeoutMs?: number } = {}
): Promise<BotInfoOutcome> {
  try {
    const request = channel?.rawClient?.request
    if (typeof request !== 'function') return { ok: false }
    const timeout =
      typeof options.timeoutMs === 'number' && options.timeoutMs > 0
        ? options.timeoutMs
        : BOT_INFO_TIMEOUT_MS
    const raw = await request.call(channel.rawClient, {
      method: 'GET',
      url: BOT_INFO_URL,
      timeout
    })
    const parsed = parseBotInfoResponse(raw)
    if (!parsed) return { ok: false }
    return {
      ok: true,
      avatarUrl: parsed.avatarUrl,
      ...(parsed.botDisplayName ? { botDisplayName: parsed.botDisplayName } : {})
    }
  } catch {
    return { ok: false }
  }
}

// ---------------------------------------------------------------------------
// Download
// ---------------------------------------------------------------------------

export interface AvatarHttpResponse {
  statusCode?: number
  headers?: Record<string, string | string[] | undefined> | undefined
  on(event: string, listener: (...args: unknown[]) => void): unknown
  destroy?(error?: Error): void
}

export interface AvatarHttpRequest {
  on(event: string, listener: (...args: unknown[]) => void): unknown
  end(): void
  destroy(error?: Error): void
}

export type AvatarHttpRequestFn = (
  options: Record<string, unknown>,
  callback: (response: AvatarHttpResponse) => void
) => AvatarHttpRequest

export type AvatarFailureReason =
  | 'invalid_url'
  | 'dns'
  | 'network'
  | 'timeout'
  | 'redirect'
  | 'http_status'
  | 'too_large'
  | 'unsupported_type'

export type AvatarDownloadResult =
  | { ok: true; avatarDataUri: string; mime: AvatarMime; bytes: number }
  | { ok: false; reason: AvatarFailureReason }

export interface AvatarDownloadDeps {
  lookup?: AvatarLookupFn
  /** Test seam: replaces `https.request`; production leaves it unset. */
  request?: AvatarHttpRequestFn
  /** Test seam: replaces the whole download step in `fetchBotAvatar`. */
  download?: (url: string, deps?: AvatarDownloadDeps) => Promise<AvatarDownloadResult>
  timeoutMs?: number
  maxBytes?: number
  maxRedirects?: number
  now?: () => number
}

export interface FetchAvatarDeps extends AvatarDownloadDeps {
  /** Test seam: replaces the bot-info request. */
  requestBotInfo?: (channel: BotInfoChannel) => Promise<BotInfoOutcome>
}

class AvatarFailure extends Error {
  constructor(readonly reason: AvatarFailureReason) {
    super(reason)
  }
}

function headerValue(
  headers: AvatarHttpResponse['headers'],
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

const productionRequest: AvatarHttpRequestFn = (options, callback) =>
  https.request(options as https.RequestOptions, (response) => {
    callback(response as unknown as AvatarHttpResponse)
  }) as unknown as AvatarHttpRequest

interface HopResponse {
  kind: 'body'
  body: Buffer
}

interface HopRedirect {
  kind: 'redirect'
  location: string
}

function fetchHop(options: Record<string, unknown>, requestFn: AvatarHttpRequestFn): Promise<HopResponse | HopRedirect> {
  return new Promise((resolve, reject) => {
    let settled = false
    let req: AvatarHttpRequest | null = null
    const fail = (error: unknown): void => {
      if (settled) return
      settled = true
      reject(error)
    }
    const ok = (value: HopResponse | HopRedirect): void => {
      if (settled) return
      settled = true
      resolve(value)
    }
    try {
      req = requestFn(options, (response) => {
        try {
          const statusCode = response.statusCode
          if (
            typeof statusCode === 'number' &&
            statusCode >= 300 &&
            statusCode < 400
          ) {
            const location = headerValue(response.headers, 'location')
            if (!location || location.trim() === '') {
              fail(new AvatarFailure('redirect'))
              try {
                response.destroy?.()
              } catch {
                // best effort
              }
              return
            }
            ok({ kind: 'redirect', location })
            try {
              response.destroy?.()
            } catch {
              // best effort
            }
            return
          }
          if (statusCode !== 200) {
            fail(new AvatarFailure('http_status'))
            try {
              response.destroy?.()
            } catch {
              // best effort
            }
            return
          }
          const maxBytes = Number(options.maxBytes)
          const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : AVATAR_MAX_BYTES
          const declared = headerValue(response.headers, 'content-length')
          if (declared !== undefined && /^\d+$/.test(declared.trim())) {
            if (Number(declared.trim()) > limit) {
              fail(new AvatarFailure('too_large'))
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
              fail(new AvatarFailure('unsupported_type'))
              return
            }
            total += buffer.length
            if (total > limit) {
              fail(new AvatarFailure('too_large'))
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
            if (!ended) fail(new AvatarFailure('network'))
          })
          response.on('aborted', () => {
            if (!ended) fail(new AvatarFailure('network'))
          })
          response.on('close', () => {
            if (!ended && !settled) fail(new AvatarFailure('network'))
          })
        } catch (error) {
          fail(error instanceof AvatarFailure ? error : new AvatarFailure('network'))
        }
      })
      req.on?.('error', () => {
        fail(new AvatarFailure('network'))
      })
      req.on?.('timeout', () => {
        try {
          req?.destroy()
        } catch {
          // best effort
        }
        fail(new AvatarFailure('timeout'))
      })
      req.end()
    } catch (error) {
      fail(error instanceof AvatarFailure ? error : new AvatarFailure('network'))
    }
  })
}

/**
 * Downloads one avatar URL under the full SSRF/content guard chain.
 * Never throws and never includes the URL in the result.
 */
export async function downloadAvatarImage(
  rawUrl: string,
  deps: AvatarDownloadDeps = {}
): Promise<AvatarDownloadResult> {
  const timeoutMs =
    typeof deps.timeoutMs === 'number' && deps.timeoutMs > 0
      ? deps.timeoutMs
      : AVATAR_TIMEOUT_MS
  const maxBytes =
    typeof deps.maxBytes === 'number' && deps.maxBytes > 0
      ? Math.trunc(deps.maxBytes)
      : AVATAR_MAX_BYTES
  const maxRedirects = Math.min(
    AVATAR_MAX_REDIRECTS,
    typeof deps.maxRedirects === 'number' && deps.maxRedirects >= 0
      ? Math.trunc(deps.maxRedirects)
      : AVATAR_MAX_REDIRECTS
  )
  const lookup = deps.lookup ?? defaultAvatarLookup
  const requestFn = deps.request ?? productionRequest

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
      reject(new AvatarFailure('timeout'))
    }, timeoutMs)
    ;(timer as { unref?: () => void }).unref?.()
  })

  const run = async (): Promise<AvatarDownloadResult> => {
    let current = validateAvatarUrl(rawUrl)
    if (!current) return { ok: false, reason: 'invalid_url' }
    let redirects = 0
    for (;;) {
      const host = normalizeAvatarHostname(current.hostname)
      if (!host || !isAllowedAvatarHost(host)) return { ok: false, reason: 'invalid_url' }
      const addresses = await resolvePublicAvatarAddresses(host, lookup)
      if (!addresses) return { ok: false, reason: 'dns' }
      if (timedOut) return { ok: false, reason: 'timeout' }
      const options: Record<string, unknown> = {
        protocol: 'https:',
        hostname: host,
        port: 443,
        path: `${current.pathname}${current.search}`,
        method: 'GET',
        headers: {
          Host: host,
          Accept: 'image/png,image/jpeg,image/gif,image/webp;q=0.9',
          'User-Agent': 'orca-feishu-bridge-plugin'
        },
        lookup: pinnedLookup(addresses),
        minVersion: 'TLSv1.2',
        // The download budget is enforced for the whole chain, not per hop.
        timeout: timeoutMs,
        maxBytes
      }
      const hop = await fetchHop(options, (opts, callback) => {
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
          next = validateAvatarUrl(new URL(hop.location, current).toString())
        } catch {
          next = null
        }
        if (!next) return { ok: false, reason: 'invalid_url' }
        current = next
        continue
      }
      if (hop.body.length === 0) return { ok: false, reason: 'unsupported_type' }
      const kind = detectAvatarImageKind(hop.body)
      if (!kind) return { ok: false, reason: 'unsupported_type' }
      const mime = avatarMimeForKind(kind)
      const avatarDataUri = avatarDataUriFor(hop.body, kind)
      if (avatarDataUri.length > AVATAR_MAX_DATA_URI_LENGTH) {
        return { ok: false, reason: 'too_large' }
      }
      return { ok: true, avatarDataUri, mime, bytes: hop.body.length }
    }
  }

  try {
    const result = await Promise.race([run(), timeoutPromise])
    return result
  } catch (error) {
    if (timedOut) return { ok: false, reason: 'timeout' }
    if (error instanceof AvatarFailure) return { ok: false, reason: error.reason }
    return { ok: false, reason: 'network' }
  } finally {
    if (timer) clearTimeout(timer)
    destroyCurrent = null
  }
}

/** The full refresh step: bot info -> URL validation -> guarded download. */
export async function fetchBotAvatar(
  channel: BotInfoChannel,
  deps: FetchAvatarDeps = {}
): Promise<{ ok: boolean; avatarDataUri?: string; mime?: AvatarMime; botDisplayName?: string }> {
  let info: BotInfoOutcome
  try {
    const readInfo = deps.requestBotInfo ?? ((target: BotInfoChannel) => requestBotInfo(target))
    info = await readInfo(channel)
  } catch {
    return { ok: false }
  }
  if (!info.ok || !info.avatarUrl) return { ok: false }
  if (!validateAvatarUrl(info.avatarUrl)) return { ok: false }
  const runDownload = deps.download ?? downloadAvatarImage
  let downloaded: AvatarDownloadResult
  try {
    downloaded = await runDownload(info.avatarUrl, deps)
  } catch {
    return { ok: false }
  }
  if (!downloaded.ok) return { ok: false }
  return {
    ok: true,
    avatarDataUri: downloaded.avatarDataUri,
    mime: downloaded.mime,
    ...(info.botDisplayName ? { botDisplayName: info.botDisplayName } : {})
  }
}

/** Runtime validation for a log level injected by the panel (defence in depth). */
export function isLogLevel(value: unknown): value is LogLevel {
  return value === 'info' || value === 'warn' || value === 'error'
}

// ---------------------------------------------------------------------------
// Group picker avatar cache + bounded batch fetcher
// ---------------------------------------------------------------------------

interface ChatAvatarCacheEntry {
  url: string
  dataUri: string
  expiresAt: number
}

export interface ChatAvatarCacheOptions {
  ttlMs?: number
  maxEntries?: number
}

/**
 * Per-app, memory-only TTL cache of group chat avatars (`data:image/...`).
 * Bounded to 200 entries / 30 minutes and cleared on disconnect or profile delete.
 */
export class ChatAvatarCache {
  private readonly ttlMs: number
  private readonly maxEntries: number
  private readonly entries = new Map<string, ChatAvatarCacheEntry>()

  constructor(options: ChatAvatarCacheOptions = {}) {
    this.ttlMs =
      typeof options.ttlMs === 'number' && options.ttlMs > 0
        ? options.ttlMs
        : CHAT_AVATAR_CACHE_TTL_MS
    this.maxEntries =
      typeof options.maxEntries === 'number' && options.maxEntries > 0
        ? Math.min(CHAT_AVATAR_CACHE_MAX_ENTRIES, Math.trunc(options.maxEntries))
        : CHAT_AVATAR_CACHE_MAX_ENTRIES
  }

  get size(): number {
    return this.entries.size
  }

  get(chatId: string, avatarUrl: string, now = Date.now()): string | undefined {
    if (!chatId || !avatarUrl) return undefined
    const entry = this.entries.get(chatId)
    if (!entry) return undefined
    if (entry.expiresAt <= now || entry.url !== avatarUrl || !isStrictAvatarDataUri(entry.dataUri)) {
      this.entries.delete(chatId)
      return undefined
    }
    // Refresh insertion order for LRU eviction.
    this.entries.delete(chatId)
    this.entries.set(chatId, entry)
    return entry.dataUri
  }

  set(chatId: string, avatarUrl: string, dataUri: string, now = Date.now()): void {
    if (!chatId || !avatarUrl || !isStrictAvatarDataUri(dataUri)) return
    this.entries.delete(chatId)
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key)
    }
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next()
      if (oldest.done) break
      this.entries.delete(oldest.value)
    }
    this.entries.set(chatId, {
      url: avatarUrl,
      dataUri,
      expiresAt: now + this.ttlMs
    })
  }

  clear(): void {
    this.entries.clear()
  }
}

export interface ChatAvatarItem {
  id: string
  avatarUrl?: string
}

export interface FetchChatAvatarsOptions extends AvatarDownloadDeps {
  cache?: ChatAvatarCache
  concurrency?: number
  maxUncached?: number
  /** Checked before and after each download so disconnect/delete stops writes. */
  isCancelled?: () => boolean
}

/**
 * Fetches group avatars under the full `bot-avatar` SSRF/DNS/magic-bytes chain
 * with bounded concurrency (<= 4), bounded uncached count per call (<= 40),
 * bounded timeout (<= 2.5 s) and bounded size (<= 128 KiB). Individual failures
 * silently degrade to no avatar and never fail the caller.
 */
export async function fetchChatAvatars(
  items: readonly ChatAvatarItem[],
  options: FetchChatAvatarsOptions = {}
): Promise<Map<string, string>> {
  const results = new Map<string, string>()
  if (!Array.isArray(items) || items.length === 0) return results

  const now = options.now ?? Date.now
  const concurrency = Math.max(
    1,
    Math.min(
      CHAT_AVATAR_CONCURRENCY,
      typeof options.concurrency === 'number' && options.concurrency > 0
        ? Math.trunc(options.concurrency)
        : CHAT_AVATAR_CONCURRENCY
    )
  )
  const maxUncached = Math.max(
    0,
    Math.min(
      CHAT_AVATAR_MAX_UNCACHED_PER_LIST,
      typeof options.maxUncached === 'number' && options.maxUncached >= 0
        ? Math.trunc(options.maxUncached)
        : CHAT_AVATAR_MAX_UNCACHED_PER_LIST
    )
  )
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? Math.min(CHAT_AVATAR_TIMEOUT_MS, options.timeoutMs)
      : CHAT_AVATAR_TIMEOUT_MS
  const maxBytes =
    typeof options.maxBytes === 'number' && options.maxBytes > 0
      ? Math.min(CHAT_AVATAR_MAX_BYTES, Math.trunc(options.maxBytes))
      : CHAT_AVATAR_MAX_BYTES

  const runDownload = options.download ?? downloadAvatarImage
  const downloadDeps: AvatarDownloadDeps = {
    lookup: options.lookup,
    request: options.request,
    timeoutMs,
    maxBytes,
    maxRedirects: options.maxRedirects,
    now
  }

  const toFetch: Array<{ id: string; avatarUrl: string }> = []
  const seen = new Set<string>()
  const currentNow = now()
  for (const item of items) {
    if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue
    seen.add(item.id)
    const avatarUrl = typeof item.avatarUrl === 'string' ? item.avatarUrl.trim() : ''
    if (!avatarUrl) continue
    // Reject non-allowlisted/invalid URLs before consulting cache or spending
    // one of the per-list uncached slots.
    if (!validateAvatarUrl(avatarUrl)) continue
    const cached = options.cache?.get(item.id, avatarUrl, currentNow)
    if (cached && isStrictAvatarDataUri(cached)) {
      results.set(item.id, cached)
      continue
    }
    if (toFetch.length < maxUncached) {
      toFetch.push({ id: item.id, avatarUrl })
    }
  }

  if (toFetch.length === 0 || options.isCancelled?.()) return results

  let cursor = 0
  const workerCount = Math.min(concurrency, toFetch.length)
  const workers = Array.from({ length: workerCount }, async () => {
    for (;;) {
      if (options.isCancelled?.()) return
      const index = cursor
      cursor += 1
      if (index >= toFetch.length) return
      const task = toFetch[index]!
      let downloaded: AvatarDownloadResult
      try {
        downloaded = await runDownload(task.avatarUrl, downloadDeps)
      } catch {
        continue
      }
      if (options.isCancelled?.()) return
      if (!downloaded.ok || !downloaded.avatarDataUri) continue
      // Defence in depth for injected download seams: never cache or expose a
      // non-data-URI value or an oversized image.
      if (
        downloaded.bytes > maxBytes ||
        !isStrictAvatarDataUri(downloaded.avatarDataUri)
      ) {
        continue
      }
      options.cache?.set(task.id, task.avatarUrl, downloaded.avatarDataUri, now())
      results.set(task.id, downloaded.avatarDataUri)
    }
  })
  await Promise.all(workers)
  return results
}
