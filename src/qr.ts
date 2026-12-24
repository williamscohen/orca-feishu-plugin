// One-click Feishu app authorization ("scan to create an app").
//
// `registerApp` from `@larksuiteoapi/node-sdk` shows a QR login page and
// resolves with the new app's credentials. It is injected so tests can replace
// it; the default is loaded lazily so this module has no runtime import outside
// `node:` builtins (the Orca test loader only resolves relative imports).
//
// Things the SDK does not do for us, handled here:
// - A rejection is a plain `{ code, description }`, not an `Error`.
// - `onQRCodeReady` has no timeout: a QR code that never arrives would wait
//   forever, so a 15 s guard aborts the flow.
// - `addons` (scopes/events/callbacks) only takes effect while the platform
//   gray-scale is enabled; otherwise it is silently ignored and the default
//   template is used.
//   The event subscription type, request URL and encrypt key cannot be set
//   through `addons` at all, so the owner still confirms those on the page.
//
// Secret handling: the resolved `client_secret` goes only to `onSuccess` (the
// worker stores it in the OS keychain). `QrUpdateEvent` has no secret field and
// neither the authorization URL nor the rendered QR is ever logged.
import { randomUUID } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import type {
  AppUpgradePreset,
  AppUpgradeUrlResult,
  QrDomain,
  QrStartResult,
  QrUpdateEvent
} from './protocol'

/** The subset of `registerApp`'s options this module sets (its types are not exported). */
export interface QrRegisterOptions {
  domain?: string
  larkDomain?: string
  source?: string
  signal?: AbortSignal
  onQRCodeReady: (info: { url: string; expireIn: number }) => void
  onStatusChange?: (info: {
    status: QrStatusName
    interval?: number
  }) => void
  appPreset?: { name?: string; desc?: string }
  addons?: {
    /**
     * `false` drops the platform's default template and asks only for the
     * scopes/events declared here (the minimal base keeps the bot capability).
     */
    preset?: boolean
    scopes?: { tenant?: string[] }
    events?: { items?: { tenant?: string[] } }
    callbacks?: { items?: string[] }
  }
}

export interface QrRegisterResult {
  client_id: string
  client_secret: string
  user_info?: { open_id?: string; tenant_brand?: 'feishu' | 'lark' }
}

export type RegisterAppFn = (options: QrRegisterOptions) => Promise<QrRegisterResult>
/**
 * Renders `url` as a PNG data URI the HTML panel can show in an `<img>`.
 * Component panels cannot display images, which is why the panel is `ui: "html"`.
 */
export type RenderQrFn = (url: string) => Promise<string>

export type QrStatusName = 'polling' | 'slow_down' | 'domain_switched'

export interface QrStatusChange {
  sessionId: string
  status: QrStatusName
}

/** What the worker needs to persist; `appSecret` never leaves the worker. */
export interface QrAuthResult {
  appId: string
  appSecret: string
  userOpenId?: string
  domain: QrDomain
  /** The profile the panel asked to re-authorize, or undefined for a new one. */
  profileId?: string
}

export interface QrAuthManagerOptions {
  register?: RegisterAppFn
  renderQr?: RenderQrFn
  /** Panel-visible progress (`qr.update`), secret-free. */
  onUpdate?: (event: QrUpdateEvent) => void
  /** Raw SDK status changes, forwarded as they arrive. */
  onStatusChange?: (event: QrStatusChange) => void
  /** Persists the credentials and reconnects. A throw is reported as an error. */
  onSuccess?: (result: QrAuthResult) => void | Promise<void>
  log?: (message: string) => void
  /** Guards `onQRCodeReady`; defaults to 15 s. */
  qrTimeoutMs?: number
  createSessionId?: () => string
}

export const QR_TIMEOUT_MS = 15_000

const DOMAINS = {
  feishu: 'accounts.feishu.cn',
  lark: 'accounts.larksuite.com'
} as const
const LARK_DOMAIN = 'accounts.larksuite.com'
const APP_PRESET = {
  name: 'Feishu Bridge',
  desc: 'Connect Feishu / Lark messages to an Orca Bot chat'
} as const
// `preset: false` keeps the created app on the minimal base: only the scopes
// events and callback below, never the platform's default template.
// `card.action.trigger` makes decision-card button taps reach the worker (no
// extra OAuth scope). `im:resource` is requested only for the bounded
// image/file read/send path; `cardkit:card:write` enables CardKit 2.0
// streaming replies (older apps without this scope degrade silently to standard
// Card 2.0 replies). Audio and video remain absent, and non-text references
// still degrade to placeholders.
const TENANT_SCOPES = [
  'im:message',
  'im:message:send_as_bot',
  'im:message.p2p_msg:readonly',
  'im:message.group_at_msg:readonly',
  'im:message.reactions:write_only',
  'im:chat:readonly',
  'im:chat.members:read',
  'im:resource',
  'cardkit:card:write'
] as const
// `im.message.recalled_v1` relies on the existing `im:message` scope only;
// no additional permission scope is requested. Apps authorized before this
// event was added must subscribe to it (or re-run QR authorization) in the
// Feishu developer console for recall cancellation to take effect.
const TENANT_EVENTS = ['im.message.receive_v1', 'im.message.recalled_v1'] as const
// Card action callbacks are subscribed without adding any OAuth scope. Existing
// apps that have not subscribed to `card.action.trigger` cannot receive button
// callback events at all; they degrade to replying to the decision card as a
// quoted message text, or `/answer <number> <content>`, which still answer the
// same item round through the text paths.
const CALLBACK_EVENTS = ['card.action.trigger'] as const

/** v1.0 B3: public app console hosts for existing-app upgrade links. */
export const APP_UPGRADE_DOMAINS = {
  feishu: 'https://open.feishu.cn',
  lark: 'https://open.larksuite.com'
} as const
const APP_ID_PATTERN = /^cli_[a-zA-Z0-9_-]{4,64}$/
const GROUP_HISTORY_SCOPES = ['im:message.group_msg', 'im:chat:readonly', 'im:chat.members:read'] as const
const URGENT_SCOPES = ['im:message.urgent'] as const

// Existing-app upgrade links incrementally add permissions to an app that
// already exists, so they must not carry `preset: false` (that switch is only
// for creating a new PersonalAgent-template app). User scopes stay empty.
function upgradeAddonSections(preset: AppUpgradePreset): Record<string, unknown> {
  if (preset === 'standard') {
    return {
      scopes: { tenant: [...TENANT_SCOPES], user: [] },
      events: { items: { tenant: [...TENANT_EVENTS], user: [] } },
      callbacks: { items: [...CALLBACK_EVENTS] }
    }
  }
  if (preset === 'group-history') {
    return { scopes: { tenant: [...GROUP_HISTORY_SCOPES], user: [] } }
  }
  return { scopes: { tenant: [...URGENT_SCOPES], user: [] } }
}

/**
 * v1.0 B3: builds a one-click existing-app permission upgrade link. The owner
 * still confirms the additions on Feishu's page; nothing is pre-authorized
 * here and no secrets are involved.
 */
export function buildAppUpgradeUrl(
  domain: QrDomain,
  appId: string,
  preset: AppUpgradePreset
): AppUpgradeUrlResult {
  if (typeof appId !== 'string' || !APP_ID_PATTERN.test(appId)) {
    return { ok: false, error: 'App ID 格式无效。' }
  }
  if (preset !== 'standard' && preset !== 'group-history' && preset !== 'urgent') {
    return { ok: false, error: '升级权限预设无效。' }
  }
  const resolvedDomain: QrDomain = domain === 'lark' ? 'lark' : 'feishu'
  const encoded = gzipSync(Buffer.from(JSON.stringify(upgradeAddonSections(preset)), 'utf8'))
    .toString('base64url')
    .replace(/=+$/, '')
  const url = `${APP_UPGRADE_DOMAINS[resolvedDomain]}/page/launcher?clientID=${encodeURIComponent(
    appId
  )}&addons=${encoded}`
  return { ok: true, url, preset, domain: resolvedDomain }
}

const CANCELLED_MESSAGE = '授权已取消。'
const TIMEOUT_MESSAGE = '生成授权二维码超时，请重试。'
const FALLBACK_MESSAGE = '授权失败，请重试。'
// A TLS-intercepting gateway on the network serves an untrusted chain for the
// account domains. Point at the fix without suggesting that verification be
// turned off.
const TLS_TRUST_MESSAGE =
  '证书链不受信任：当前网络对飞书账号域名做了 TLS 拦截，且系统根证书未生效。请重启 Orca 后重试；' +
  '仍失败时，请在启动 Orca 前设置 NODE_EXTRA_CA_CERTS 指向企业根证书，' +
  '或让网络放行 accounts.feishu.cn / accounts.larksuite.com。'

const TLS_TRUST_MARKERS = [
  'self signed certificate in certificate chain',
  'unable to get local issuer certificate',
  'unable to verify the first certificate'
] as const

interface Session {
  id: string
  /** The existing profile to re-authorize; absent means "create one on success". */
  profileId?: string
  controller: AbortController
  timer: ReturnType<typeof setTimeout> | null
  /** Set once the session must ignore further SDK callbacks. */
  settled: boolean
  startResolved: boolean
  resolveStart: (result: QrStartResult) => void
  /** Resolves once `onQRCodeReady` has been handled; the success path waits for it. */
  ready: Promise<void> | null
}

function readField(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object') return undefined
  try {
    return (value as Record<string, unknown>)[key]
  } catch {
    return undefined
  }
}

function errorCodeOf(error: unknown): string {
  const code = readField(error, 'code')
  return typeof code === 'string' ? code : ''
}

function errorDescriptionOf(error: unknown): string {
  const description = readField(error, 'description')
  if (typeof description === 'string' && description.trim()) return description.trim()
  if (error instanceof Error && error.message) return error.message
  return ''
}

/**
 * A TLS trust failure is actionable: the network is intercepting the account
 * domains and Node does not trust the gateway's root. Match the OpenSSL code
 * and the common Node/OpenSSL messages.
 */
function isTlsTrustFailure(error: unknown): boolean {
  if (errorCodeOf(error) === 'SELF_SIGNED_CERT_IN_CHAIN') return true
  const description = errorDescriptionOf(error).toLowerCase()
  return TLS_TRUST_MARKERS.some((marker) => description.includes(marker))
}

/**
 * Maps an SDK rejection to a panel message. `abort` is silent (the caller
 * cancelled deliberately and has already been told); everything else gets a
 * message.
 */
export function describeQrError(error: unknown): string | null {
  const code = errorCodeOf(error)
  if (code === 'abort') return null
  if (code === 'access_denied') return '用户取消授权。'
  if (code === 'expired_token') return '授权已过期，请重新生成。'
  if (isTlsTrustFailure(error)) return TLS_TRUST_MESSAGE
  return errorDescriptionOf(error) || FALLBACK_MESSAGE
}

/** `tenant_brand` is the only domain signal: `lark` is international, else Feishu. */
export function domainFromTenantBrand(brand: unknown): QrDomain {
  return brand === 'lark' ? 'lark' : 'feishu'
}

async function defaultRegister(options: QrRegisterOptions): Promise<QrRegisterResult> {
  const { registerApp } = await import('@larksuiteoapi/node-sdk')
  return registerApp(options)
}

async function defaultRenderQr(url: string): Promise<string> {
  const { toDataURL } = await import('qrcode')
  return toDataURL(url, { width: 260, margin: 1, errorCorrectionLevel: 'M' })
}

/**
 * Owns at most one authorization session per scan. Sessions are keyed by id so
 * the panel can cancel the one it started; `cancelAll` runs on dispose.
 */
export class QrAuthManager {
  private readonly sessions = new Map<string, Session>()
  private readonly register: RegisterAppFn
  private readonly renderQr: RenderQrFn
  private readonly onUpdate?: (event: QrUpdateEvent) => void
  private readonly onStatusChange?: (event: QrStatusChange) => void
  private readonly onSuccess?: (result: QrAuthResult) => void | Promise<void>
  private readonly log: (message: string) => void
  private readonly qrTimeoutMs: number
  private readonly createSessionId: () => string

  constructor(options: QrAuthManagerOptions = {}) {
    this.register = options.register ?? defaultRegister
    this.renderQr = options.renderQr ?? defaultRenderQr
    this.onUpdate = options.onUpdate
    this.onStatusChange = options.onStatusChange
    this.onSuccess = options.onSuccess
    this.log = options.log ?? (() => {})
    this.qrTimeoutMs = options.qrTimeoutMs && options.qrTimeoutMs > 0 ? options.qrTimeoutMs : QR_TIMEOUT_MS
    this.createSessionId = options.createSessionId ?? randomUUID
  }

  /**
   * Starts the flow and resolves once the QR code is ready (or the flow fails).
   * The credential result arrives later through `onSuccess`; awaiting this
   * promise never yields the secret.
   */
  start(input: { domain: QrDomain; profileId?: string }): Promise<QrStartResult> {
    const domain: QrDomain = input?.domain === 'lark' ? 'lark' : 'feishu'
    const profileId =
      typeof input?.profileId === 'string' && input.profileId ? input.profileId : undefined
    let resolveStart: (result: QrStartResult) => void = () => {}
    const start = new Promise<QrStartResult>((resolve) => {
      resolveStart = resolve
    })
    const session: Session = {
      id: this.createSessionId(),
      ...(profileId ? { profileId } : {}),
      controller: new AbortController(),
      timer: null,
      settled: false,
      startResolved: false,
      resolveStart,
      ready: null
    }
    this.sessions.set(session.id, session)

    session.timer = setTimeout(() => this.onQrTimeout(session), this.qrTimeoutMs)

    const options: QrRegisterOptions = {
      domain: DOMAINS[domain],
      larkDomain: LARK_DOMAIN,
      source: 'feishu-bridge',
      appPreset: { ...APP_PRESET },
      addons: {
        preset: false,
        scopes: { tenant: [...TENANT_SCOPES] },
        events: { items: { tenant: [...TENANT_EVENTS] } },
        callbacks: { items: [...CALLBACK_EVENTS] }
      },
      signal: session.controller.signal,
      onQRCodeReady: (info) => {
        if (session.settled) return
        // Start rendering before `register` can resolve: the success path waits
        // for `ready` so a fast success cannot race the URL out of the result.
        session.ready = this.handleQrReady(session, info)
      },
      onStatusChange: (info) => {
        if (session.settled) return
        try {
          this.onStatusChange?.({ sessionId: session.id, status: info.status })
        } catch {
          // A listener must not break the SDK callback.
        }
      }
    }

    Promise.resolve()
      .then(() => this.register(options))
      .then((result) => this.handleSuccess(session, result))
      .catch((error) => this.handleFailure(session, error))

    return start
  }

  /** Stops one session; a pending `start` resolves as cancelled. */
  cancel(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return
    this.settle(session)
    this.emit({ sessionId, status: 'cancelled' })
    this.settleStart(session, { ok: false, error: CANCELLED_MESSAGE })
    this.log(`二维码授权已取消：${sessionId}`)
  }

  cancelAll(): void {
    // Deleting the current entry while iterating a Map is safe.
    for (const id of this.sessions.keys()) this.cancel(id)
  }

  private async handleQrReady(session: Session, info: { url: string; expireIn: number }): Promise<void> {
    this.clearTimer(session)
    let qrDataUri: string | undefined
    try {
      qrDataUri = await this.renderQr(info.url)
    } catch {
      // Rendering the QR is not part of the authorization: the link still
      // works, so degrade to it instead of blocking the flow.
      qrDataUri = undefined
      this.log(`二维码渲染失败，降级为授权链接：${session.id}`)
    }
    if (session.settled) return
    this.emit({
      sessionId: session.id,
      status: 'polling',
      ...(session.profileId ? { profileId: session.profileId } : {})
    })
    this.settleStart(session, {
      ok: true,
      sessionId: session.id,
      authUrl: info.url,
      qrDataUri,
      expireIn: Number.isFinite(info.expireIn) ? info.expireIn : undefined,
      ...(session.profileId ? { profileId: session.profileId } : {})
    })
  }

  private async handleSuccess(session: Session, result: QrRegisterResult): Promise<void> {
    if (session.ready) await session.ready
    if (session.settled) return
    this.settle(session)
    this.settleStart(session, { ok: true, sessionId: session.id })

    const appId = typeof result?.client_id === 'string' ? result.client_id : ''
    const appSecret = typeof result?.client_secret === 'string' ? result.client_secret : ''
    if (!appId || !appSecret) {
      this.emit({ sessionId: session.id, status: 'error', error: FALLBACK_MESSAGE })
      return
    }
    const openId = readField(result.user_info, 'open_id')
    const userOpenId = typeof openId === 'string' && openId ? openId : undefined
    const domain = domainFromTenantBrand(readField(result.user_info, 'tenant_brand'))
    try {
      await this.onSuccess?.({
        appId,
        appSecret,
        userOpenId,
        domain,
        ...(session.profileId ? { profileId: session.profileId } : {})
      })
    } catch (error) {
      // Never log the raw error: it is downstream of the secret and may echo it.
      this.log(`保存授权结果失败：${session.id}`)
      this.emit({
        sessionId: session.id,
        status: 'error',
        ...(session.profileId ? { profileId: session.profileId } : {}),
        error: errorDescriptionOf(error) || '保存 App Secret 失败，请重试。'
      })
      return
    }
    this.emit({
      sessionId: session.id,
      status: 'success',
      appId,
      userOpenId,
      domain,
      ...(session.profileId ? { profileId: session.profileId } : {})
    })
  }

  private handleFailure(session: Session, error: unknown): void {
    if (session.settled) return
    this.settle(session)
    const message = describeQrError(error)
    if (message) {
      // Keep the raw SDK text for diagnosis (it carries no secret even when
      // the panel message is the friendlier TLS hint).
      this.log(`二维码授权失败：${session.id} ${errorDescriptionOf(error) || message}`)
      this.emit({ sessionId: session.id, status: 'error', error: message })
    }
    this.settleStart(session, message ? { ok: false, error: message } : { ok: false, error: CANCELLED_MESSAGE })
  }

  private onQrTimeout(session: Session): void {
    if (session.settled) return
    this.settle(session)
    this.emit({ sessionId: session.id, status: 'error', error: TIMEOUT_MESSAGE })
    this.settleStart(session, { ok: false, error: TIMEOUT_MESSAGE })
    this.log(`二维码生成超时：${session.id}`)
  }

  /** Marks the session done, aborts the SDK, drops it from the map and clears its timer. */
  private settle(session: Session): void {
    session.settled = true
    this.clearTimer(session)
    this.sessions.delete(session.id)
    try {
      session.controller.abort()
    } catch {
      // AbortController.abort never throws, but a listener might.
    }
  }

  private clearTimer(session: Session): void {
    if (session.timer === null) return
    clearTimeout(session.timer)
    session.timer = null
  }

  private settleStart(session: Session, result: QrStartResult): void {
    if (session.startResolved) return
    session.startResolved = true
    session.resolveStart(result)
  }

  private emit(event: QrUpdateEvent): void {
    try {
      this.onUpdate?.(event)
    } catch {
      // A panel post must not break the flow.
    }
  }
}
