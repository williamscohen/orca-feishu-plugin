// Orca plugin worker. One Feishu long connection per app, one bridge per worker.
// All Orca Bot work goes through the local `orca` CLI (src/cli.ts); see src/bridge.ts
// for the per-Feishu-chat loop.
import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import {
  createLarkChannel,
  type LarkChannel,
  type NormalizedMessage
} from '@larksuite/channel'
// `Domain` is the numeric enum the channel SDK expects (Feishu = 0, Lark = 1);
// `@larksuite/channel` re-exports neither, so it comes from the node SDK.
import { Domain } from '@larksuiteoapi/node-sdk'
import {
  Bridge,
  describeError,
  type ChannelPort,
  type IncomingMessage
} from './bridge'
import { createOrcaCli, sanitizeCliText, type BotInfo, type OrcaCli } from './cli'
import {
  DEFAULT_CONFIG,
  normalizeConfig,
  normalizeRefused,
  normalizeStringList,
  SECRET_KEY,
  shouldReconnectOnSave,
  STORAGE_KEYS,
  type BridgeConfig
} from './config'
import { truncateUtf16 } from './chunk'
import { Deduper } from './dedup'
import { createRedactingLogger } from './logger'
import { MappingStore, type JsonStorage } from './mapping'
import { QrAuthManager, type QrAuthResult, type RegisterAppFn, type RenderQrFn } from './qr'
import { ReferenceExpander } from './reference'
import { RefusedRecorder } from './refused'
import { installSystemCaTrust } from './system-ca'
import type {
  ActionResult,
  BotView,
  ConfigInput,
  ConfigView,
  ConnectionState,
  LastRefused,
  QrDomain,
  QrStartResult,
  QrUpdateEvent,
  StatusView
} from './protocol'

const STATUS_BAR_ID = 'feishu'
const STATUS_BAR_ICON = 'bot' as const

const STATUS_BAR: Record<ConnectionState, { text: string; tone: 'neutral' | 'accent' | 'success' | 'danger' }> = {
  disconnected: { text: 'Feishu 未连接', tone: 'neutral' },
  connecting: { text: 'Feishu 连接中', tone: 'accent' },
  connected: { text: 'Feishu 已连接', tone: 'success' },
  error: { text: 'Feishu 连接错误', tone: 'danger' }
}

const CONNECTION_LABEL: Record<ConnectionState, string> = {
  disconnected: '未连接',
  connecting: '连接中',
  connected: '已连接',
  error: '连接错误'
}

/**
 * Test seam for the QR flow. The real `registerApp` opens a browser login and
 * the real `connect` opens a Feishu long connection, neither of which a unit
 * test may do. Production never sets these.
 */
export interface QrRuntimeOverrides {
  register?: RegisterAppFn
  renderQr?: RenderQrFn
  connect?: () => Promise<ActionResult>
}

let qrRuntimeOverrides: QrRuntimeOverrides = {}

/** Replaces the QR flow's side effects for tests. */
export function setQrRuntimeOverrides(overrides: QrRuntimeOverrides): void {
  qrRuntimeOverrides = { ...overrides }
}

/** Restores the production QR flow. */
export function resetQrRuntimeOverrides(): void {
  qrRuntimeOverrides = {}
}

class FeishuBridgeRuntime {
  private readonly orca: OrcaWorkerApi
  private cliInstance: OrcaCli | null = null
  private readonly mappings: MappingStore
  private readonly dedup = new Deduper()
  private readonly chatNames = new Map<string, string | undefined>()
  private readonly qrAuth: QrAuthManager
  /** Every secret seen this run, so the SDK logger redacts all of them. */
  private readonly redactedSecrets = new Set<string>()

  private config: BridgeConfig = { ...DEFAULT_CONFIG }
  private hasSecret = false
  private state: ConnectionState = 'disconnected'
  private lastError: string | null = null
  private lastRefused: LastRefused | null = null
  private refusedRecorder: RefusedRecorder | null = null

  private channel: LarkChannel | null = null
  private bridge: Bridge | null = null
  private connectedAppId = ''
  private connectChain: Promise<ActionResult> = Promise.resolve({ ok: true })
  private disposed = false
  private loggedDrop = 0

  constructor(orca: OrcaWorkerApi) {
    this.orca = orca
    const storage: JsonStorage = {
      get: (key) => orca.storage.get(key),
      set: (key, value) => orca.storage.set(key, value as JsonValue)
    }
    this.mappings = new MappingStore(storage)
    this.qrAuth = new QrAuthManager({
      register: qrRuntimeOverrides.register,
      renderQr: qrRuntimeOverrides.renderQr,
      onUpdate: (event) => this.postQrUpdate(event),
      onStatusChange: ({ sessionId }) =>
        this.postQrUpdate({ sessionId, status: 'polling' }),
      onSuccess: (result) => this.completeQrAuth(result),
      log: (message) => this.log(message)
    })

    orca.panels.handle('config.get', async () => this.configView())
    orca.panels.handle('config.save', async (input) => this.saveConfig(input))
    orca.panels.handle('secret.set', async ({ value }) => this.saveSecret(value))
    orca.panels.handle('secret.clear', async () => this.clearSecret())
    orca.panels.handle('bots.list', async () => this.listBots())
    orca.panels.handle('status.get', async () => this.statusView())
    orca.panels.handle('bridge.connect', async () => this.connect())
    orca.panels.handle('bridge.disconnect', async () => this.disconnect())
    orca.panels.handle('qr.start', async (input) => this.startQr(input?.domain))
    orca.panels.handle('qr.cancel', async ({ sessionId }) => {
      this.qrAuth.cancel(sessionId)
      return { ok: true }
    })

    // The two palette commands behind `contributes.commands`. The status bar
    // item runs `feishu.reconnect`, so clicking it acts immediately. Orca
    // discards a command's return string in that path; the visible feedback is
    // the status-bar text and tooltip, which `setState` refreshes.
    orca.commands.register('feishu.reconnect', async () => {
      const result = await this.connect()
      await this.applyStatusBar()
      return result.ok ? 'Feishu：已发起重新连接。' : `Feishu：${result.error ?? '连接失败。'}`
    })
    orca.commands.register('feishu.status', async () => {
      // Refresh the visible tooltip as well as returning text for the command
      // palette / CLI. The log line carries no secret.
      await this.applyStatusBar()
      this.log(`已刷新状态栏：${CONNECTION_LABEL[this.state]}`)
      return this.commandStatus()
    })
  }

  /** Resolved lazily: a missing CLI should not stop the worker or the panel from opening. */
  private get cli(): OrcaCli {
    if (!this.cliInstance) this.cliInstance = createOrcaCli()
    return this.cliInstance
  }

  async init(): Promise<void> {
    await this.loadState()
    if (this.config.appId && this.hasSecret) {
      void this.connect().catch(() => {})
    } else {
      this.setState('disconnected')
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.qrAuth.cancelAll()
    this.bridge?.stop()
    this.bridge = null
    await this.closeChannel()
    this.state = 'disconnected'
  }

  private async loadState(): Promise<void> {
    try {
      this.config = normalizeConfig(await this.orca.storage.get(STORAGE_KEYS.config))
    } catch (error) {
      this.config = { ...DEFAULT_CONFIG }
      this.log(`读取配置失败：${describeError(error)}`)
    }
    try {
      const secret = await this.orca.secrets.get(SECRET_KEY)
      this.hasSecret = typeof secret === 'string' && secret.length > 0
    } catch (error) {
      this.hasSecret = false
      this.log(`读取密钥状态失败：${describeError(error)}`)
    }
    try {
      this.lastRefused = normalizeRefused(await this.orca.storage.get(STORAGE_KEYS.lastRefused))
    } catch {
      this.lastRefused = null
    }
  }

  private configView(): ConfigView {
    return { ...this.config, hasSecret: this.hasSecret }
  }

  private statusView(): StatusView {
    return {
      state: this.state,
      error: this.lastError,
      lastRefused: this.lastRefused,
      appId: this.config.appId,
      hasSecret: this.hasSecret,
      botName: this.config.botName
    }
  }

  /** The status-bar command's answer: state and configuration, never a secret. */
  private commandStatus(): string {
    const bot = this.config.botName.trim() || '未选择'
    const appId = this.config.appId.trim() || '未配置'
    const error = this.lastError ? `；最近错误：${this.lastError}` : ''
    return `Feishu Bridge：${CONNECTION_LABEL[this.state]}；Bot：${bot}；App ID：${appId}；密钥：${
      this.hasSecret ? '已保存' : '未保存'
    }${error}`
  }

  private async saveConfig(input: ConfigInput): Promise<ActionResult> {
    const previousAppId = this.config.appId
    this.config = normalizeConfig({
      appId: input?.appId,
      // The manual form does not edit the domain; keep whatever the QR flow set.
      domain: input?.domain ?? this.config.domain,
      botName: input?.botName,
      dmAllowlist: normalizeStringList(input?.dmAllowlist),
      groupsEnabled: input?.groupsEnabled === true,
      groupAllowlist: normalizeStringList(input?.groupAllowlist),
      groupSenderAllowlist: normalizeStringList(input?.groupSenderAllowlist),
      groupReplyMode: input?.groupReplyMode ?? this.config.groupReplyMode,
      routableBots: normalizeStringList(input?.routableBots),
      onItReaction: input?.onItReaction ?? this.config.onItReaction,
      showProgress: input?.showProgress,
      replyTimeoutMinutes: input?.replyTimeoutMinutes
    })
    try {
      await this.orca.storage.set(STORAGE_KEYS.config, this.config as unknown as JsonValue)
    } catch (error) {
      this.log(`保存配置失败：${describeError(error)}`)
      return { ok: false, error: '保存配置失败，请查看插件日志。' }
    }
    try {
      this.orca.panels.post('config.changed', this.configView())
    } catch {
      // No open panel.
    }
    this.postStatus()
    // A save changes the bot name and other tooltip fields; refresh the bar now
    // instead of waiting for the next connection-state transition.
    void this.applyStatusBar()
    if (
      shouldReconnectOnSave({
        hasChannel: this.channel !== null,
        previousAppId,
        nextAppId: this.config.appId,
        skipReconnect: input?.skipReconnect
      })
    ) {
      // A Feishu app has one connection; replacing the appId means reconnecting.
      // The panel's Connect button saves with skipReconnect and connects itself,
      // so this path only runs for a plain "save" with a new App ID.
      void this.connect().catch(() => {})
    }
    return { ok: true }
  }

  private async saveSecret(value: string): Promise<ActionResult> {
    const secret = typeof value === 'string' ? value.trim() : ''
    if (!secret) return { ok: false, error: 'App Secret 不能为空。' }
    try {
      const protection = await this.orca.host.call('secrets.protection')
      if (protection.status !== 'os-keyring') {
        return {
          ok: false,
          error: '系统密钥库不可用，拒绝保存 App Secret（不会退回到明文存储）。'
        }
      }
      await this.orca.secrets.set(SECRET_KEY, secret)
      this.redactedSecrets.add(secret)
      this.hasSecret = true
      this.postStatus()
      return { ok: true, hasSecret: true }
    } catch (error) {
      this.log(`保存密钥失败：${describeError(error)}`)
      return { ok: false, error: sanitizeCliText(describeError(error)) || '保存密钥失败。' }
    }
  }

  private async clearSecret(): Promise<ActionResult> {
    try {
      await this.orca.secrets.delete(SECRET_KEY)
      this.hasSecret = false
      this.postStatus()
      return { ok: true, hasSecret: false }
    } catch (error) {
      this.log(`清除密钥失败：${describeError(error)}`)
      return { ok: false, error: '清除密钥失败。' }
    }
  }

  private startQr(domain: QrDomain | undefined): Promise<QrStartResult> {
    return this.qrAuth.start({ domain: domain === 'lark' ? 'lark' : 'feishu' })
  }

  /**
   * Persists the scanned app's credentials and reconnects. The secret goes
   * straight into the OS keychain; no panel-visible value carries it.
   */
  private async completeQrAuth(result: QrAuthResult): Promise<void> {
    // Same pre-check as the manual path: never fall back to plaintext.
    const protection = await this.orca.host.call('secrets.protection')
    if (protection.status !== 'os-keyring') {
      throw new Error('系统密钥库不可用，拒绝保存 App Secret（不会退回到明文存储）。')
    }
    await this.orca.secrets.set(SECRET_KEY, result.appSecret)
    this.redactedSecrets.add(result.appSecret)
    this.hasSecret = true

    // The person who scanned is the owner: allow them in DM and in groups
    // without unblocking anyone else. The group sender list is strict, so
    // without this a freshly authorized app could not be used in any group.
    // normalizeStringList dedupes.
    const dmAllowlist = result.userOpenId
      ? normalizeStringList([...this.config.dmAllowlist, result.userOpenId])
      : this.config.dmAllowlist
    const groupSenderAllowlist = result.userOpenId
      ? normalizeStringList([...this.config.groupSenderAllowlist, result.userOpenId])
      : this.config.groupSenderAllowlist
    this.config = normalizeConfig({
      ...this.config,
      appId: result.appId,
      domain: result.domain,
      dmAllowlist,
      groupSenderAllowlist
    })
    await this.orca.storage.set(STORAGE_KEYS.config, this.config as unknown as JsonValue)
    try {
      this.orca.panels.post('config.changed', this.configView())
    } catch {
      // No open panel.
    }
    this.postStatus()
    await (qrRuntimeOverrides.connect ?? (() => this.connect()))()
  }

  private postQrUpdate(event: QrUpdateEvent): void {
    try {
      this.orca.panels.post('qr.update', event)
    } catch {
      // No open panel.
    }
  }

  private async listBots(): Promise<{ bots: BotView[]; error?: string }> {
    try {
      const bots: BotInfo[] = await this.cli.listBots()
      return {
        bots: bots.map((bot) => ({
          id: bot.id,
          name: bot.name,
          agent: bot.agent,
          paused: bot.paused
        }))
      }
    } catch (error) {
      return { bots: [], error: sanitizeCliText(describeError(error)) }
    }
  }

  private connect(): Promise<ActionResult> {
    const run = async (): Promise<ActionResult> => {
      if (this.disposed) return { ok: false, error: '插件正在停止。' }
      this.setState('connecting')
      this.bridge?.stop()
      this.bridge = null
      this.chatNames.clear()
      await this.closeChannel()

      const appId = this.config.appId.trim()
      let secret = ''
      try {
        secret = (await this.orca.secrets.get(SECRET_KEY)) ?? ''
        if (secret) this.redactedSecrets.add(secret)
      } catch (error) {
        this.log(`读取密钥失败：${describeError(error)}`)
        return this.connectFailed('无法读取已保存的 App Secret。')
      }
      if (!appId) return this.connectFailed('请填写 App ID。')
      if (!secret) return this.connectFailed('请先保存 App Secret。')

      let cli: OrcaCli
      try {
        cli = this.cli
      } catch (error) {
        return this.connectFailed(describeError(error))
      }

      let channel: LarkChannel | null = null
      try {
        channel = createLarkChannel({
          appId,
          appSecret: secret,
          // `createLarkChannel` takes the Domain enum; `registerApp` takes a
          // host string. Do not mix the two shapes up.
          domain: this.config.domain === 'lark' ? Domain.Lark : Domain.Feishu,
          transport: 'websocket',
          source: 'orca-feishu-bridge',
          resolveSenderNames: true,
          // The bridge applies its own allowlists. requireMention drops group
          // messages without a direct @bot before they reach us, including
          // @all-only ones. respondToMentionAll must stay true: turning it off
          // would also drop @all + @bot, so that combination reaches policy,
          // which refuses @all-only explicitly and allows a direct @bot.
          policy: { dmMode: 'open', requireMention: true, respondToMentionAll: true },
          outbound: { textChunkLimit: 5000 },
          // The SDK logs the raw AxiosError on a failed tenant_access_token
          // request, including the request body with app_secret. Redact it
          // structurally, and ask for LoggerLevel.fatal (0) as well; the SDK's
          // inner Client falls back to info for 0, so the logger still matters.
          logger: createRedactingLogger({ secrets: [secret, ...this.redactedSecrets] }),
          loggerLevel: 0 as never
        })
        this.attachChannelHandlers(channel)
        await channel.connect()
        if (this.disposed) {
          // The plugin stopped while we were connecting.
          await channel.disconnect().catch(() => {})
          return { ok: false, error: '插件正在停止。' }
        }
      } catch (error) {
        try {
          await channel?.disconnect()
        } catch {
          // Ignore cleanup failure.
        }
        return this.connectFailed(describeError(error))
      }

      this.channel = channel
      this.connectedAppId = appId
      const port: ChannelPort = {
        send: (chatId, input, options) => channel!.send(chatId, input, options),
        updateCard: (messageId, card) => channel!.updateCard(messageId, card),
        recallMessage: (messageId) => channel!.recallMessage(messageId),
        addReaction: (messageId, emoji) => channel!.addReaction(messageId, emoji),
        // Remove by the exact reaction id returned from addReaction. The
        // `removeReactionByEmoji` helper lists reactions first, which needs a
        // read scope the QR flow deliberately does not request.
        removeReaction: async (messageId, reactionId) => {
          await channel!.removeReaction(messageId, reactionId)
        }
      }
      this.bridge = new Bridge({
        gateway: cli,
        channel: port,
        mappings: this.mappings,
        getConfig: () => this.config,
        log: (message) => this.log(message),
        onRefused: (refused) => this.recordRefused(refused),
        dedup: this.dedup,
        references: new ReferenceExpander({
          fetchRawMessage: (messageId) => channel!.fetchRawMessage(messageId)
        })
      })
      this.setState('connected')
      return { ok: true }
    }

    const next = this.connectChain.then(run, run)
    this.connectChain = next.catch(() => ({ ok: false, error: '连接失败。' }))
    return next
  }

  private disconnect(): Promise<ActionResult> {
    const run = async (): Promise<ActionResult> => {
      this.bridge?.stop()
      this.bridge = null
      await this.closeChannel()
      this.setState('disconnected')
      return { ok: true }
    }
    const next = this.connectChain.then(run, run)
    this.connectChain = next.catch(() => ({ ok: false, error: '断开失败。' }))
    return next
  }

  private async closeChannel(): Promise<void> {
    const channel = this.channel
    this.channel = null
    if (!channel) return
    try {
      await channel.disconnect()
    } catch (error) {
      this.log(`断开连接失败：${describeError(error)}`)
    }
  }

  private connectFailed(error: string): ActionResult {
    const message = this.redactSecrets(sanitizeCliText(error)) || '连接失败。'
    this.setState('error', message)
    return { ok: false, error: message }
  }

  private attachChannelHandlers(channel: LarkChannel): void {
    channel.on('message', (message) => this.onMessage(channel, message))
    channel.on('error', (error) => {
      if (this.disposed) return
      this.setState('error', sanitizeCliText(error.message) || 'Feishu 连接错误。')
    })
    channel.on('reconnecting', () => {
      if (this.disposed) return
      // The SDK owns reconnection; never open a second channel here.
      this.setState('connecting')
    })
    channel.on('reconnected', () => {
      if (this.disposed) return
      this.setState('connected')
    })
  }

  private onMessage(channel: LarkChannel, message: NormalizedMessage): void {
    if (this.disposed || !this.bridge) return
    if (!message?.messageId || !message.chatId) return

    try {
      const identity = channel.getBotIdentity()
      if (identity?.openId && message.senderId === identity.openId) return
    } catch {
      // Identity is unavailable before connect; ignore.
    }

    void (async () => {
      let chatName: string | undefined
      if (
        message.chatType === 'group' &&
        this.config.groupsEnabled &&
        this.config.groupAllowlist.includes(message.chatId)
      ) {
        chatName = await this.resolveChatName(channel, message.chatId)
      }
      const item: IncomingMessage = {
        messageId: message.messageId,
        chatId: message.chatId,
        chatType: message.chatType,
        senderId: message.senderId,
        senderName: message.senderName,
        chatName,
        // A merge_forward message's SDK content is an already-expanded
        // <forwarded_messages> block that can carry display names and ids.
        // Drop it: the bridge expands the record itself with anonymized
        // senders and its own limits.
        content: message.rawContentType === 'merge_forward' ? '' : message.content,
        senderType: message.senderType,
        rawContentType: message.rawContentType,
        mentionedBot: message.mentionedBot === true,
        mentionAll: message.mentionAll === true,
        senderIsBot: message.senderIsBot === true,
        parentId: message.replyToMessageId,
        createTime: message.createTime
      }
      const decision = await this.bridge?.handleMessage(item)
      if (decision && !decision.allowed && decision.reason !== 'duplicate') {
        this.logDrop(decision.reason)
      }
    })().catch((error) => this.log(`消息处理异常：${describeError(error)}`))
  }

  private async resolveChatName(
    channel: LarkChannel,
    chatId: string
  ): Promise<string | undefined> {
    if (this.chatNames.has(chatId)) return this.chatNames.get(chatId)
    let name: string | undefined
    try {
      const info = await channel.getChatInfo(chatId)
      name = typeof info?.name === 'string' ? info.name : undefined
    } catch {
      name = undefined
    }
    if (this.chatNames.size >= 200) this.chatNames.clear()
    this.chatNames.set(chatId, name)
    return name
  }

  /**
   * The panel helper is best-effort and unauthenticated: any Feishu user can
   * trigger a refusal. `RefusedRecorder` bounds storage writes and status
   * pushes to once per conversation per window.
   */
  private getRefusedRecorder(): RefusedRecorder {
    if (!this.refusedRecorder) {
      this.refusedRecorder = new RefusedRecorder({
        initial: this.lastRefused,
        write: async (value) => {
          await this.orca.storage.set(STORAGE_KEYS.lastRefused, value as unknown as JsonValue)
        },
        notify: (value) => {
          this.lastRefused = value
          this.postStatus()
        }
      })
    }
    return this.refusedRecorder
  }

  private async recordRefused(refused: LastRefused): Promise<void> {
    await this.getRefusedRecorder().record(refused)
  }

  private logDrop(reason: string): void {
    // Never log message text. Cap the volume of policy-drop lines.
    if (this.loggedDrop >= 50) return
    this.loggedDrop += 1
    this.log(`丢弃消息：${reason}`)
  }

  /** Removes every secret seen this run from text shown in UI/log surfaces. */
  private redactSecrets(text: string): string {
    if (!text) return text
    let redacted = text
    for (const secret of this.redactedSecrets) {
      if (secret.length >= 4) redacted = redacted.split(secret).join('[已隐藏]')
    }
    return redacted
  }

  private setState(state: ConnectionState, error: string | null = null): void {
    this.state = state
    this.lastError = error === null ? null : this.redactSecrets(error)
    this.postStatus()
    void this.applyStatusBar()
  }

  private postStatus(): void {
    try {
      this.orca.panels.post('status.changed', this.statusView())
    } catch {
      // No open panel.
    }
  }

  /**
   * A live, single-line summary for the status-bar tooltip. It names the
   * connection state, the selected bot and the last sanitized error, and never
   * includes the App Secret or a raw allowlist id.
   */
  private statusBarTooltip(): string {
    const bot = sanitizeCliText(this.config.botName).trim() || '未选择 Bot'
    const error = this.lastError
      ? ` · 错误：${truncateUtf16(sanitizeCliText(this.lastError), 100)}`
      : ''
    return truncateUtf16(
      `Feishu Bridge · ${CONNECTION_LABEL[this.state]} · Bot：${bot}${error}`,
      180
    )
  }

  private async applyStatusBar(): Promise<void> {
    const entry = STATUS_BAR[this.state]
    try {
      await this.orca.host.call('statusBar.update', {
        id: STATUS_BAR_ID,
        text: entry.text,
        icon: STATUS_BAR_ICON,
        tone: entry.tone,
        tooltip: this.statusBarTooltip()
      })
    } catch {
      // The desktop app may not be presenting a status bar yet; not fatal.
    }
  }

  private log(message: string): void {
    try {
      this.orca.log(sanitizeCliText(this.redactSecrets(message), 500))
    } catch {
      // Logging must never break the bridge.
    }
  }
}

let runtime: FeishuBridgeRuntime | null = null

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  // Corporate TLS interception: trust the same roots the OS/browser trusts
  // before any SDK request runs. Counts only; certificate data never reaches
  // the log.
  const ca = installSystemCaTrust()
  try {
    orca.log(
      ca.installed
        ? `已合并系统根证书（system ${ca.system} 个，共 ${ca.total} 个）`
        : '未能合并系统根证书，TLS 校验仍使用 Node 默认根证书。'
    )
  } catch {
    // Logging must not block activation.
  }
  runtime = new FeishuBridgeRuntime(orca)
  await runtime.init()
}

export async function deactivate(): Promise<void> {
  const current = runtime
  runtime = null
  await current?.dispose()
}
