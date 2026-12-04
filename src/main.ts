// Orca plugin worker. One Feishu long connection per app, one bridge per worker.
// All Orca Bot work goes through the local `orca` CLI (src/cli.ts); see src/bridge.ts
// for the per-Feishu-chat loop.
import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import {
  createLarkChannel,
  type LarkChannel,
  type NormalizedMessage
} from '@larksuite/channel'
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
import { Deduper } from './dedup'
import { createRedactingLogger } from './logger'
import { MappingStore, type JsonStorage } from './mapping'
import { RefusedRecorder } from './refused'
import type {
  ActionResult,
  BotView,
  ConfigInput,
  ConfigView,
  ConnectionState,
  LastRefused,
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

class FeishuBridgeRuntime {
  private readonly orca: OrcaWorkerApi
  private cliInstance: OrcaCli | null = null
  private readonly mappings: MappingStore
  private readonly dedup = new Deduper()
  private readonly chatNames = new Map<string, string | undefined>()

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

    orca.panels.handle('config.get', async () => this.configView())
    orca.panels.handle('config.save', async (input) => this.saveConfig(input))
    orca.panels.handle('secret.set', async ({ value }) => this.saveSecret(value))
    orca.panels.handle('secret.clear', async () => this.clearSecret())
    orca.panels.handle('bots.list', async () => this.listBots())
    orca.panels.handle('status.get', async () => this.statusView())
    orca.panels.handle('bridge.connect', async () => this.connect())
    orca.panels.handle('bridge.disconnect', async () => this.disconnect())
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

  private async saveConfig(input: ConfigInput): Promise<ActionResult> {
    const previousAppId = this.config.appId
    this.config = normalizeConfig({
      appId: input?.appId,
      botName: input?.botName,
      dmAllowlist: normalizeStringList(input?.dmAllowlist),
      groupsEnabled: input?.groupsEnabled === true,
      groupAllowlist: normalizeStringList(input?.groupAllowlist),
      groupSenderAllowlist: normalizeStringList(input?.groupSenderAllowlist),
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
          logger: createRedactingLogger({ secrets: [secret] }),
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
        recallMessage: (messageId) => channel!.recallMessage(messageId)
      }
      this.bridge = new Bridge({
        gateway: cli,
        channel: port,
        mappings: this.mappings,
        getConfig: () => this.config,
        log: (message) => this.log(message),
        onRefused: (refused) => this.recordRefused(refused),
        dedup: this.dedup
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
    const message = sanitizeCliText(error) || '连接失败。'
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
        content: message.content,
        senderType: message.senderType,
        rawContentType: message.rawContentType,
        mentionedBot: message.mentionedBot === true,
        mentionAll: message.mentionAll === true,
        senderIsBot: message.senderIsBot === true,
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

  private setState(state: ConnectionState, error: string | null = null): void {
    this.state = state
    this.lastError = error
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

  private async applyStatusBar(): Promise<void> {
    const entry = STATUS_BAR[this.state]
    try {
      await this.orca.host.call('statusBar.update', {
        id: STATUS_BAR_ID,
        text: entry.text,
        icon: STATUS_BAR_ICON,
        tone: entry.tone,
        tooltip: 'Feishu Bridge'
      })
    } catch {
      // The desktop app may not be presenting a status bar yet; not fatal.
    }
  }

  private log(message: string): void {
    try {
      this.orca.log(sanitizeCliText(message, 500))
    } catch {
      // Logging must never break the bridge.
    }
  }
}

let runtime: FeishuBridgeRuntime | null = null

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  runtime = new FeishuBridgeRuntime(orca)
  await runtime.init()
}

export async function deactivate(): Promise<void> {
  const current = runtime
  runtime = null
  await current?.dispose()
}
