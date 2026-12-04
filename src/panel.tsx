// Components panel: connection status, credentials, bot choice and allowlists.
// The app secret is write-only: it is saved through secrets.set and never read back.
import {
  atom,
  Badge,
  Button,
  Callout,
  Card,
  Code,
  Heading,
  Input,
  Link,
  plugin,
  read,
  Row,
  Select,
  Separator,
  set,
  Slider,
  Stack,
  Switch,
  Tab,
  Tabs,
  Text,
  Textarea,
  type PanelContext
} from 'orca'
import { REPLY_TIMEOUT_MINUTES } from './config'
import type {
  BotView,
  ConfigInput,
  ConfigView,
  ConnectionState,
  QrDomain,
  QrSessionStatus,
  QrUpdateEvent,
  StatusView
} from './protocol'

const EMPTY_CONFIG: ConfigView = {
  appId: '',
  domain: 'feishu',
  botName: '',
  dmAllowlist: [],
  groupsEnabled: false,
  groupAllowlist: [],
  groupSenderAllowlist: [],
  showProgress: false,
  replyTimeoutMinutes: REPLY_TIMEOUT_MINUTES.default,
  hasSecret: false
}

const loading = atom(true)
const busy = atom(false)
const status = atom<StatusView | null>(null)
const config = atom<ConfigView>(EMPTY_CONFIG)
const bots = atom<BotView[]>([])
const botsError = atom<string | null>(null)

const appId = atom('')
const botName = atom('')
const dmAllowlist = atom('')
const groupsEnabled = atom(false)
const groupAllowlist = atom('')
const groupSenderAllowlist = atom('')
const showProgress = atom(false)
const replyTimeoutMinutes = atom<number>(REPLY_TIMEOUT_MINUTES.default)
const secretInput = atom('')

const notice = atom<{ tone: 'success' | 'danger' | 'warning'; text: string } | null>(null)

/** Which credentials method the card shows. */
const credentialTab = atom('qr')
/** Open platform for the one-click flow; manual saves keep the stored domain. */
const qrDomain = atom<QrDomain>('feishu')
const qrSession = atom<{
  sessionId: string
  authUrl: string
  qrText?: string
  expireIn?: number
} | null>(null)
const qrStatus = atom<QrSessionStatus | 'idle'>('idle')
const qrError = atom<string | null>(null)
const qrBusy = atom(false)

const QR_STATUS_LABEL: Record<QrSessionStatus | 'idle', string> = {
  idle: '未开始',
  polling: '等待手机确认',
  success: '已成功授权',
  error: '授权失败',
  cancelled: '已取消'
}

const QR_STATUS_TONE: Record<
  QrSessionStatus | 'idle',
  'neutral' | 'accent' | 'success' | 'warning' | 'danger'
> = {
  idle: 'neutral',
  polling: 'accent',
  success: 'success',
  error: 'danger',
  cancelled: 'warning'
}

const STATE_LABEL: Record<ConnectionState, string> = {
  connected: '已连接',
  connecting: '连接中',
  disconnected: '未连接',
  error: '错误'
}

const STATE_TONE: Record<ConnectionState, 'neutral' | 'accent' | 'success' | 'danger'> = {
  connected: 'success',
  connecting: 'accent',
  disconnected: 'neutral',
  error: 'danger'
}

function linesToArray(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
}

function applyConfig(view: ConfigView): void {
  set(config, view)
  set(appId, view.appId)
  set(botName, view.botName)
  set(dmAllowlist, view.dmAllowlist.join('\n'))
  set(groupsEnabled, view.groupsEnabled)
  set(groupAllowlist, view.groupAllowlist.join('\n'))
  set(groupSenderAllowlist, view.groupSenderAllowlist.join('\n'))
  set(showProgress, view.showProgress)
  set(replyTimeoutMinutes, view.replyTimeoutMinutes)
}

async function refreshConfig(): Promise<void> {
  try {
    applyConfig(await plugin.request('config.get'))
  } catch (error) {
    set(notice, { tone: 'danger', text: describe(error) })
  }
}

async function refreshBots(announce: boolean): Promise<void> {
  try {
    const result = await plugin.request('bots.list')
    set(bots, result.bots)
    set(botsError, result.error ?? null)
    if (result.error && announce) {
      set(notice, { tone: 'warning', text: `读取 Bot 列表失败：${result.error}` })
    } else if (announce) {
      set(notice, { tone: 'success', text: `已刷新，共 ${result.bots.length} 个 Bot。` })
    }
  } catch (error) {
    set(botsError, describe(error))
    if (announce) set(notice, { tone: 'danger', text: describe(error) })
  }
}

async function load(): Promise<void> {
  set(loading, true)
  try {
    const [configView, statusView] = await Promise.all([
      plugin.request('config.get'),
      plugin.request('status.get')
    ])
    applyConfig(configView)
    set(status, statusView)
  } catch (error) {
    set(notice, { tone: 'danger', text: describe(error) })
  } finally {
    set(loading, false)
  }
  await refreshBots(false)
}

function configInput(): ConfigInput {
  return {
    appId: read(appId),
    // The manual form never edits the domain; preserve what the QR flow stored.
    domain: read(config).domain,
    botName: read(botName),
    dmAllowlist: linesToArray(read(dmAllowlist)),
    groupsEnabled: read(groupsEnabled),
    groupAllowlist: linesToArray(read(groupAllowlist)),
    groupSenderAllowlist: linesToArray(read(groupSenderAllowlist)),
    showProgress: read(showProgress),
    replyTimeoutMinutes: read(replyTimeoutMinutes)
  }
}

async function saveConfig(): Promise<void> {
  set(busy, true)
  try {
    const result = await plugin.request('config.save', configInput())
    if (result.ok) {
      set(notice, { tone: 'success', text: '配置已保存。' })
      await refreshConfig()
      await refreshStatus()
    } else {
      set(notice, { tone: 'danger', text: result.error ?? '保存失败。' })
    }
  } catch (error) {
    set(notice, { tone: 'danger', text: describe(error) })
  } finally {
    set(busy, false)
  }
}

async function saveSecret(): Promise<void> {
  const value = read(secretInput)
  if (!value.trim()) {
    set(notice, { tone: 'warning', text: '请先输入 App Secret。' })
    return
  }
  set(busy, true)
  try {
    const result = await plugin.request('secret.set', { value })
    if (result.ok) {
      set(secretInput, '')
      // Only the secret flag changed; re-reading the whole config would wipe
      // the App ID and allowlist edits the owner has not saved yet.
      set(config, { ...read(config), hasSecret: true })
      await refreshStatus()
      set(notice, { tone: 'success', text: 'App Secret 已保存到系统密钥库。' })
    } else {
      set(notice, { tone: 'danger', text: result.error ?? '保存密钥失败。' })
    }
  } catch (error) {
    set(notice, { tone: 'danger', text: describe(error) })
  } finally {
    set(busy, false)
  }
}

async function clearSecret(): Promise<void> {
  set(busy, true)
  try {
    const result = await plugin.request('secret.clear')
    if (result.ok) {
      set(config, { ...read(config), hasSecret: false })
      await refreshStatus()
      set(notice, { tone: 'success', text: 'App Secret 已清除。' })
    } else {
      set(notice, { tone: 'danger', text: result.error ?? '清除密钥失败。' })
    }
  } catch (error) {
    set(notice, { tone: 'danger', text: describe(error) })
  } finally {
    set(busy, false)
  }
}

async function refreshStatus(): Promise<void> {
  try {
    set(status, await plugin.request('status.get'))
  } catch {
    // Keep the last status.
  }
}

async function startQr(): Promise<void> {
  set(qrBusy, true)
  set(qrError, null)
  set(notice, null)
  set(qrSession, null)
  set(qrStatus, 'idle')
  try {
    const result = await plugin.request('qr.start', { domain: read(qrDomain) })
    if (result.ok && result.sessionId) {
      set(qrSession, {
        sessionId: result.sessionId,
        authUrl: result.authUrl ?? '',
        qrText: result.qrText,
        expireIn: result.expireIn
      })
      set(qrStatus, 'polling')
    } else {
      set(qrStatus, 'error')
      set(qrError, result.error ?? '生成授权链接失败。')
    }
  } catch (error) {
    set(qrStatus, 'error')
    set(qrError, describe(error))
  } finally {
    set(qrBusy, false)
  }
}

async function cancelQr(): Promise<void> {
  const session = read(qrSession)
  if (!session) return
  set(qrBusy, true)
  try {
    await plugin.request('qr.cancel', { sessionId: session.sessionId })
    set(qrSession, null)
    set(qrStatus, 'cancelled')
    set(qrError, null)
  } catch (error) {
    set(qrError, describe(error))
  } finally {
    set(qrBusy, false)
  }
}

/** The worker posts progress; success refreshes config so the App ID appears. */
function onQrUpdate(event: QrUpdateEvent): void {
  set(qrStatus, event.status)
  if (event.status === 'success') {
    set(qrError, null)
    set(qrBusy, false)
    // The authorization is done; drop the link/QR and the Cancel button.
    set(qrSession, null)
    if (event.appId) set(appId, event.appId)
    set(notice, { tone: 'success', text: 'App Secret 已保存到系统密钥库。' })
    void (async () => {
      await refreshConfig()
      await refreshStatus()
    })()
    return
  }
  if (event.status === 'error' || event.status === 'cancelled') {
    set(qrError, event.error ?? (event.status === 'cancelled' ? '授权已取消。' : '授权失败。'))
  }
}

async function connect(): Promise<void> {
  set(busy, true)
  set(notice, null)
  try {
    // Save first so the connection uses what is on screen. skipReconnect tells
    // the worker not to start a connection of its own: this button connects next.
    const saved = await plugin.request('config.save', {
      ...configInput(),
      skipReconnect: true
    })
    if (!saved.ok) {
      set(notice, { tone: 'danger', text: saved.error ?? '保存配置失败。' })
      return
    }
    await refreshConfig()
    const result = await plugin.request('bridge.connect')
    if (!result.ok) set(notice, { tone: 'danger', text: result.error ?? '连接失败。' })
    else set(notice, { tone: 'success', text: '已发起连接。' })
    await refreshStatus()
  } catch (error) {
    set(notice, { tone: 'danger', text: describe(error) })
  } finally {
    set(busy, false)
  }
}

async function disconnect(): Promise<void> {
  set(busy, true)
  try {
    const result = await plugin.request('bridge.disconnect')
    if (!result.ok) set(notice, { tone: 'danger', text: result.error ?? '断开失败。' })
    else set(notice, { tone: 'success', text: '已断开连接。' })
    await refreshStatus()
  } catch (error) {
    set(notice, { tone: 'danger', text: describe(error) })
  } finally {
    set(busy, false)
  }
}

function describe(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const value = String((error as { message?: unknown }).message ?? '')
    if (value) return value.length > 300 ? `${value.slice(0, 300)}…` : value
  }
  return '操作失败，请查看插件日志。'
}

function botOptions(): { value: string; label: string }[] {
  const list = read(bots).map((bot) => ({
    value: bot.name,
    label: bot.paused ? `${bot.name}（已暂停）` : bot.name
  }))
  const current = read(botName)
  if (current && !list.some((option) => option.value === current)) {
    list.unshift({ value: current, label: `${current}（当前配置）` })
  }
  return list
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('status.changed', (view) => set(status, view)),
    plugin.on('config.changed', (view) => applyConfig(view)),
    plugin.on('qr.update', (event) => onQrUpdate(event))
  )
  void load()
}

export default function Panel() {
  const current = read(status)
  const view = read(config)
  const state = current?.state ?? 'disconnected'
  const currentNotice = read(notice)
  const refused = current?.lastRefused ?? null
  const canConnect = read(appId).trim().length > 0 && view.hasSecret
  const connected = state === 'connected' || state === 'connecting'

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading level={2}>Feishu Bridge</Heading>
        <Badge tone={STATE_TONE[state]}>{STATE_LABEL[state]}</Badge>
      </Row>

      {read(loading) ? <Text muted>正在读取配置…</Text> : null}

      {currentNotice ? (
        <Callout tone={currentNotice.tone} title="提示">
          <Text>{currentNotice.text}</Text>
        </Callout>
      ) : null}

      {current?.error ? (
        <Callout tone="danger" title="最近错误">
          <Text>{current.error}</Text>
        </Callout>
      ) : null}

      <Card title="Feishu 应用凭据" description="App ID 保存在普通配置中；App Secret 只写入系统密钥库。">
        <Tabs
          label="接入方式"
          value={read(credentialTab)}
          onChange={(value) => set(credentialTab, value)}
        >
          <Tab value="qr" label="一键授权（推荐）">
            <Stack gap="sm">
              <Text size="sm">
                扫码后会在你的飞书租户里创建一个应用（名称不带 Orca），自动开通所需权限，并把扫码人的
                open_id 加入 DM 白名单。App Secret 只写入系统密钥库，不在面板显示。
              </Text>
              <Select
                label="开放平台"
                value={read(qrDomain)}
                options={[
                  { value: 'feishu', label: '飞书（中国）' },
                  { value: 'lark', label: 'Lark（国际版）' }
                ]}
                disabled={read(qrBusy) || read(qrSession) !== null}
                onChange={(value) => set(qrDomain, value === 'lark' ? 'lark' : 'feishu')}
              />
              <Row gap="xs" align="center" wrap>
                <Button onPress={startQr} disabled={read(busy) || read(qrBusy)}>
                  生成授权链接
                </Button>
                {read(qrSession) ? (
                  <Button variant="outline" onPress={cancelQr} disabled={read(qrBusy)}>
                    取消授权
                  </Button>
                ) : null}
                <Badge tone={QR_STATUS_TONE[read(qrStatus)]}>
                  {QR_STATUS_LABEL[read(qrStatus)]}
                </Badge>
              </Row>

              {read(qrError) ? (
                <Callout tone="danger" title="授权未完成">
                  <Text>{read(qrError)}</Text>
                </Callout>
              ) : null}

              {read(qrSession) ? (
                <Stack gap="sm">
                  <Text size="sm">在浏览器打开下面的链接，或用飞书扫描二维码并在手机上确认：</Text>
                  <Code block>{read(qrSession)?.authUrl ?? ''}</Code>
                  <Link href={read(qrSession)?.authUrl ?? ''}>在浏览器中打开授权页</Link>
                  {read(qrSession)?.qrText ? (
                    <Code block>{read(qrSession)?.qrText ?? ''}</Code>
                  ) : (
                    <Text muted size="xs">
                      二维码渲染失败，请直接打开上面的链接。
                    </Text>
                  )}
                  <Text muted size="xs">
                    {read(qrSession)?.expireIn
                      ? `链接约 ${Math.max(1, Math.round((read(qrSession)?.expireIn ?? 0) / 60))} 分钟内有效。`
                      : '链接有时效，过期后请重新生成。'}
                    授权成功后 App ID 会自动填入，App Secret 只保存在系统密钥库。
                  </Text>
                </Stack>
              ) : null}
            </Stack>
          </Tab>

          <Tab value="manual" label="手动填写">
            <Stack gap="sm">
              <Input
                label="App ID"
                value={read(appId)}
                placeholder="cli_xxxxxxxxxxxxxxxx"
                onChange={(value) => set(appId, value)}
              />
              <Input
                label="App Secret"
                type="password"
                value={read(secretInput)}
                placeholder={view.hasSecret ? '已保存；留空则保持不变' : '未保存'}
                onChange={(value) => set(secretInput, value)}
              />
              <Row gap="xs" align="center">
                <Button onPress={saveSecret} disabled={read(busy)}>
                  保存密钥
                </Button>
                <Button
                  variant="outline"
                  onPress={clearSecret}
                  disabled={read(busy) || !view.hasSecret}
                >
                  清除密钥
                </Button>
                <Text muted size="xs">
                  {view.hasSecret ? '密钥：已保存（不显示）' : '密钥：未保存'}
                </Text>
              </Row>
              <Text muted size="xs">
                填好 App ID 并保存密钥后，直接点下方「连接」即可（会先保存当前面板）。
              </Text>
            </Stack>
          </Tab>
        </Tabs>
      </Card>

      <Card title="Orca Bot" description="一条 Feishu 消息会作为 handoff 发到这个 Bot 的一个聊天，并读取该聊天的完整回复。">
        <Stack gap="sm">
          <Select
            label="Orca Bot"
            value={read(botName)}
            options={botOptions()}
            placeholder="选择一个 Orca Bot"
            onChange={(value) => set(botName, value)}
          />
          <Row gap="xs" align="center">
            <Button variant="outline" onPress={() => void refreshBots(true)} disabled={read(busy)}>
              刷新 Bot 列表
            </Button>
            {read(botsError) ? (
              <Text muted size="xs">
                {read(botsError)}
              </Text>
            ) : null}
          </Row>
        </Stack>
      </Card>

      <Card
        title="回复等待"
        description="每条 Feishu 消息最多等待多久；超时后提示并处理下一条排队消息，不会取消 Orca 里正在跑的回合。"
      >
        <Stack gap="sm">
          <Slider
            label="最长等待（分钟）"
            min={REPLY_TIMEOUT_MINUTES.min}
            max={REPLY_TIMEOUT_MINUTES.max}
            step={1}
            value={read(replyTimeoutMinutes)}
            showValue
            onChange={(value) => set(replyTimeoutMinutes, value)}
          />
          <Text muted size="xs">
            默认 2 分钟，范围 1–60。调大后，该飞书会话的排队消息会等更久。
          </Text>
        </Stack>
      </Card>

      <Card title="处理过程" description="默认关闭。开启后，Bot 处理时在飞书里发一张会原地更新的卡片。">
        <Stack gap="sm">
          <Switch
            label="同步处理过程（进度卡片）"
            checked={read(showProgress)}
            onChange={(checked) => set(showProgress, checked)}
          />
          <Text muted size="xs">
            群聊只发基础卡（状态、工具名与耗时）；思考摘要、命令参数与输出只私聊发给 DM 白名单里的发送者，并在渲染前脱敏。读不到 Orca 聊天日志时退回工具名与状态。
          </Text>
        </Stack>
      </Card>

      <Card
        title="访问控制"
        description="默认拒绝。DM 仅限白名单 open_id；群白名单授权整群，配置发送者白名单后仅名单内成员可驱动。"
      >
        <Stack gap="sm">
          <Textarea
            label="DM 允许的 open_id（每行一个）"
            rows={4}
            value={read(dmAllowlist)}
            placeholder="ou_xxxxxxxxxxxxxxxx"
            onChange={(value) => set(dmAllowlist, value)}
          />
          <Separator />
          <Switch
            label="允许群聊"
            checked={read(groupsEnabled)}
            onChange={(checked) => set(groupsEnabled, checked)}
          />
          <Textarea
            label="群 chat_id 允许列表（每行一个）"
            rows={4}
            value={read(groupAllowlist)}
            placeholder="oc_xxxxxxxxxxxxxxxx"
            disabled={!read(groupsEnabled)}
            onChange={(value) => set(groupAllowlist, value)}
          />
          <Textarea
            label="群内发送者 open_id 白名单（可选，每行一个）"
            rows={4}
            value={read(groupSenderAllowlist)}
            placeholder="ou_xxxxxxxxxxxxxxxx"
            disabled={!read(groupsEnabled)}
            onChange={(value) => set(groupSenderAllowlist, value)}
          />
          <Text muted size="xs">
            群白名单 = 群内所有成员都可驱动，除非填写了发送者白名单。填写后只有名单内的 open_id
            能在这些群里驱动 Bot，建议只加小范围可信群。群聊仍需开启、chat_id 在列表内，并且消息直接 @
            机器人；@所有人 不算。
          </Text>
        </Stack>
      </Card>

      <Row gap="xs" wrap>
        <Button onPress={saveConfig} disabled={read(busy)}>
          保存配置
        </Button>
        <Button variant="outline" onPress={connect} disabled={read(busy)}>
          {connected ? '重新连接' : '连接'}
        </Button>
        <Button variant="outline" onPress={disconnect} disabled={read(busy) || !connected}>
          断开
        </Button>
      </Row>

      {!canConnect ? (
        <Text muted size="xs">
          {read(appId).trim() ? '请先保存 App Secret。' : '请先填写 App ID。'}
        </Text>
      ) : null}

      <Separator />

      <Card title="最近被拒绝的来源" description="默认拒绝时记录 open_id / chat_id，不记录消息内容。">
        {refused ? (
          <Stack gap="xs">
            <Row gap="xs" align="center">
              <Badge tone="warning">{refused.kind === 'dm' ? 'DM' : '群聊'}</Badge>
              <Text size="sm">
                {refused.kind === 'dm' ? '发送者 open_id' : '群 chat_id'}
              </Text>
            </Row>
            <Code block>{refused.id}</Code>
            <Text muted size="xs">
              把上面的 id 加入对应允许列表，然后保存配置。
            </Text>
          </Stack>
        ) : (
          <Text muted size="xs">
            暂无被拒绝的来源。
          </Text>
        )}
      </Card>

      <Text muted size="xs">
        只处理文本消息；每条消息最多等待回复 {read(replyTimeoutMinutes)} 分钟；长回复按 4000 字符分段。卸载插件会删除映射和已保存的密钥。
      </Text>
    </Stack>
  )
}
