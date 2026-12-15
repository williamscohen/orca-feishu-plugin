/** @jsxImportSource preact */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import { GROUP_RECENT_CONTEXT_MAX, REPLY_TIMEOUT_MINUTES } from '../config'
import {
  normalizeReplyCardMode,
  REPLY_CARD_MODES,
  REPLY_CARD_MODE_LABELS
} from '../reply-card'
import type {
  AppProfileView,
  BotView,
  ChatSummaryView,
  LastRefused,
  PairingView,
  ProfileStatusView,
  RefusedEntry,
  SessionBindingView,
  SessionCandidateView
} from '../protocol'
import { describeError, frameApi, request } from './api'
import { Alert, Card, Chevron, EmptyState, Field, Modal, StatusPill, Switch } from './components'
import {
  CONNECTION_LABEL,
  CONNECTION_TONE,
  DOMAIN_LABEL,
  mergeGroupIds,
  parseIdLines,
  RequestGeneration,
  sessionResponseIsCurrent,
  startSessionRequest,
  profileLabel,
  type DraftConfig
} from './state'

export type SettingsTab = 'connect' | 'access' | 'sessions' | 'app'

export interface SettingsProps {
  /** The currently selected app. */
  config: AppProfileView
  profileStatus: ProfileStatusView | null
  /** Every app: the deletion guard needs the total count. */
  profiles: AppProfileView[]
  draft: DraftConfig
  /** Text-only edit: does not save until the user asks. */
  onDraftChange: (patch: Partial<DraftConfig>) => void
  /** Discrete control edit: updates the UI and saves immediately. */
  onAutoSave: (patch: Partial<DraftConfig>) => void
  textDirty: boolean
  bots: BotView[]
  botsError: string | null
  botsLoading: boolean
  tab: SettingsTab
  onTab: (tab: SettingsTab) => void
  busy: boolean
  /** busy plus an in-flight whitelist save; disables leave/top controls too. */
  busyAny: boolean
  authMethod: string
  error: string | null
  onConnect: () => void
  onDisconnect: () => void
  onRefreshBots: () => void
  onReauthorize: () => void
  onManualSetup: () => void
  onClearSecret: () => void
  onAllowRefused: (refused: LastRefused) => Promise<boolean>
  onDismissRefused: (entry: RefusedEntry) => void
  onClearRefused: () => void
  onDeleteProfile: (profile: AppProfileView) => void
  onExportBackup: () => void
  onPreviewImport: (json: string) => void
}

function botOptions(bots: BotView[], current: string): { value: string; label: string }[] {
  const options = bots.map((bot) => ({
    value: bot.name,
    label: bot.paused ? `${bot.name}（已暂停）` : bot.name
  }))
  if (current && !options.some((option) => option.value === current)) {
    options.unshift({ value: current, label: `${current}（当前配置）` })
  }
  return options
}

function formatRelativeTime(at: number, now = Date.now()): string {
  if (!Number.isFinite(at) || at <= 0) return '时间未知'
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 60) return '刚刚'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days} 天前`
  return new Date(at).toLocaleDateString()
}

function refusedKindLabel(kind: RefusedEntry['kind']): string {
  return kind === 'dm' ? 'DM' : kind === 'group-sender' ? '群发送者' : '群聊'
}

function refusedBadgeClass(kind: RefusedEntry['kind']): string {
  return kind === 'dm' ? 'badge-accent' : kind === 'group-sender' ? 'badge-warn' : 'badge-neutral'
}

function refusedAddLabel(kind: RefusedEntry['kind']): string {
  if (kind === 'dm') return '立即加入 DM 名单'
  if (kind === 'group-sender') return '立即加入群发送者名单'
  return '立即加入群列表'
}

function refusedInSaved(config: AppProfileView, entry: RefusedEntry): boolean {
  if (entry.kind === 'dm') return config.dmAllowlist.includes(entry.id)
  if (entry.kind === 'group-sender') return config.groupSenderAllowlist.includes(entry.id)
  return config.groupAllowlist.includes(entry.id)
}

export function Settings(props: SettingsProps): JSX.Element {
  const { config, profileStatus, draft, textDirty, busyAny } = props
  const state = profileStatus?.state ?? 'disconnected'
  const connected = state === 'connected' || state === 'connecting'
  const missingCredentials = !config.appId.trim() || !config.hasSecret
  const dmCount = parseIdLines(draft.dmAllowlist).length
  const groupCount = parseIdLines(draft.groupAllowlist).length
  const groupSenderCount = parseIdLines(draft.groupSenderAllowlist).length

  return (
    <div class="stack">
      <section class="card hero-card">
        <div class="hero-head">
          <div class="hero-head-text">
            <div class="hero-title-row">
              <h1 class="hero-title">{profileLabel(config)}</h1>
              <StatusPill tone={CONNECTION_TONE[state]} dot>
                {CONNECTION_LABEL[state]}
              </StatusPill>
              {textDirty ? <span class="badge badge-warn">未保存</span> : null}
            </div>
            <p class="hero-sub">
              Feishu / Lark 消息接入 Orca Bot。凭据只保存在本机；多个应用各自独立运行。
            </p>
          </div>
          <div class="hero-actions">
            <button
              type="button"
              class="btn btn-primary"
              disabled={busyAny || missingCredentials}
              title={missingCredentials ? '先填写 App ID 并保存 App Secret' : undefined}
              onClick={props.onConnect}
            >
              {connected ? '重新连接' : '连接'}
            </button>
            <button
              type="button"
              class="btn"
              disabled={busyAny || !connected}
              onClick={props.onDisconnect}
            >
              断开
            </button>
          </div>
        </div>

        <div class="summary">
          <span class="summary-item">
            <span class="summary-key">Orca Bot</span>
            <span class="summary-value">{draft.botName || '未选择'}</span>
          </span>
          <span class="summary-item">
            <span class="summary-key">应用 ID</span>
            <span class="summary-value mono">{config.appId || draft.appId || '未配置'}</span>
          </span>
          <span class="summary-item">
            <span class="summary-key">开放平台</span>
            <span class="summary-value">{DOMAIN_LABEL[config.domain]}</span>
          </span>
          <span class="summary-item">
            <span class="summary-key">访问策略</span>
            <span class="summary-value">
              DM {dmCount} 个 ·{' '}
              {draft.groupsEnabled
                ? `群聊 ${groupCount} 个 · 群发送者 ${groupSenderCount} 个`
                : '群聊关闭'}
            </span>
          </span>
        </div>

        {missingCredentials ? (
          <p class="field-hint">
            {config.appId.trim() ? 'App Secret 未保存。' : 'App ID 未保存。'}请到「应用」标签页补全。
          </p>
        ) : null}
        {profileStatus?.error ? <Alert>最近错误：{profileStatus.error}</Alert> : null}
        {props.error ? <Alert>{props.error}</Alert> : null}
      </section>

      <nav class="tabs" role="tablist" aria-label="设置">
        {(
          [
            ['connect', '连接'],
            ['access', '访问控制'],
            ['sessions', '会话绑定'],
            ['app', '应用']
          ] as [SettingsTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={props.tab === id}
            class={`tab ${props.tab === id ? 'is-active' : ''}`}
            onClick={() => props.onTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {props.tab === 'connect' ? <ConnectionTab {...props} /> : null}
      {props.tab === 'access' ? <AccessTab {...props} /> : null}
      {props.tab === 'sessions' ? <SessionsTab {...props} /> : null}
      {props.tab === 'app' ? <AppTab {...props} /> : null}

      <p class="footnote">
        支持文本、引用回复与合并转发；图片双向传输开启时会下载入站图片并回传本地图片，长图自动切片。最终回复按所选阅读模式渲染为
        Card 2.0，失败时回退为分段 Markdown 文本；卸载插件会删除保存的密钥与映射。
      </p>
    </div>
  )
}

function ConnectionTab({
  draft,
  onDraftChange,
  onAutoSave,
  bots,
  botsError,
  botsLoading,
  busy,
  onRefreshBots
}: SettingsProps): JSX.Element {
  const options = botOptions(bots, draft.botName)
  return (
    <>
      <Card
        title="Orca Bot"
        description="每条 Feishu 消息会作为 handoff 发到这个 Bot 的一个聊天，并读取该聊天的完整回复。"
        actions={
          <button type="button" class="btn btn-sm" disabled={busy || botsLoading} onClick={onRefreshBots}>
            {botsLoading ? '刷新中…' : '刷新 Bot 列表'}
          </button>
        }
      >
        <Field label="目标 Bot" hint={botsError ? `读取失败：${botsError}` : '列表中带「（已暂停）」的 Bot 仍可保存，但暂停时不会回复。'}>
          <div class="select-wrap">
            <select
              class="select"
              value={draft.botName}
              disabled={busy}
              onChange={(event) => onAutoSave({ botName: event.currentTarget.value })}
            >
              {draft.botName === '' ? (
                <option value="" disabled>
                  选择一个 Orca Bot
                </option>
              ) : null}
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <Chevron />
          </div>
        </Field>
        {botsError ? <Alert tone="warning">{botsError}</Alert> : null}
      </Card>

      <Card
        title="回复等待"
        description="每条消息最多等待多久。超时后提示并处理下一条排队消息，不会取消 Orca 里正在跑的回合。"
        actions={<span class="value-chip">{draft.replyTimeoutMinutes} 分钟</span>}
      >
        <input
          class="range"
          type="range"
          min={REPLY_TIMEOUT_MINUTES.min}
          max={REPLY_TIMEOUT_MINUTES.max}
          step={1}
          value={draft.replyTimeoutMinutes}
          aria-label="最长等待分钟数"
          onInput={(event) =>
            onDraftChange({ replyTimeoutMinutes: Number(event.currentTarget.value) })
          }
          onChange={(event) =>
            onAutoSave({ replyTimeoutMinutes: Number(event.currentTarget.value) })
          }
        />
        <div class="range-scale">
          <span>{REPLY_TIMEOUT_MINUTES.min} 分钟</span>
          <span>{REPLY_TIMEOUT_MINUTES.max} 分钟</span>
        </div>
        <p class="field-hint">
          默认 {REPLY_TIMEOUT_MINUTES.default} 分钟。调大后，该飞书会话的排队消息会等更久。
        </p>
      </Card>

      <Card
        title="多 Bot 路由"
        description="默认所有消息都发给上面的主 Bot。勾选后，在消息开头写 /BotName 即可把这一条转给该 Bot；每个（飞书会话, Bot）维护自己的 Orca 聊天。未勾选的 Bot 不能被飞书驱动。"
        actions={<span class="value-chip">{draft.routableBots.length} 个可路由</span>}
      >
        {bots.length === 0 ? (
          <p class="field-hint">
            先刷新 Bot 列表。列表为空时无法勾选；已保存的路由名单会保留。
          </p>
        ) : (
          <div class="check-list">
            {bots.map((bot) => {
              const checked = draft.routableBots.some(
                (name) => name.toLowerCase() === bot.name.toLowerCase()
              )
              return (
                <label class="check-row" key={bot.id || bot.name}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={busy}
                    onChange={(event) => {
                      const next = event.currentTarget.checked
                        ? [...draft.routableBots, bot.name]
                        : draft.routableBots.filter(
                            (name) => name.toLowerCase() !== bot.name.toLowerCase()
                          )
                      const unique = next.filter(
                        (name, index) =>
                          next.findIndex(
                            (other) => other.toLowerCase() === name.toLowerCase()
                          ) === index
                      )
                      onAutoSave({ routableBots: unique })
                    }}
                  />
                  <span class="check-label">{bot.name}</span>
                  <span class="field-hint">{bot.agent || 'Orca Bot'}</span>
                </label>
              )
            })}
          </div>
        )}
        {draft.routableBots.length > 0 ? (
          <p class="field-hint">
            内置命令：/new 重置当前会话映射，/status 查看绑定状态。Bot 名称按大小写不敏感精确匹配。
          </p>
        ) : null}
      </Card>

      <Card title="处理状态表情" description="收到消息并开始处理时，在原消息上加一个表情；完成、失败或超时后移除。">
        <Switch
          checked={draft.onItReaction}
          onChange={(checked) => onAutoSave({ onItReaction: checked })}
          label="处理时添加 OnIt 表情"
          hint="默认开启。租户不支持 OnIt 时依次尝试 EYES、THUMBSUP；全部失败只记日志，不影响回复。群聊设为「私聊触发者」时不加表情，避免在群里暴露处理状态。"
        />
      </Card>

      <Card title="处理过程" description="默认关闭。开启后，Bot 处理时在飞书里发一张会原地更新的卡片。">
        <Switch
          checked={draft.showProgress}
          onChange={(checked) => onAutoSave({ showProgress: checked })}
          label="同步处理过程（进度卡片）"
          hint="群聊只发基础卡（状态、工具名与耗时）；思考摘要、命令参数与输出只私聊发给 DM 白名单里的发送者，并在渲染前脱敏。读不到 Orca 聊天日志时退回工具名与状态。"
        />
      </Card>

      <Card
        title="图片与文件"
        description="默认开启。入站媒体下载到受限制的临时目录，Bot 回复中的本地图片 / 文件可回传飞书。"
      >
        <Switch
          checked={draft.imageTransferEnabled}
          onChange={(checked) => onAutoSave({ imageTransferEnabled: checked })}
          label="允许图片双向传输"
          hint="独立于自动保存：开启后，白名单消息里的图片会下载到本机临时目录（单条最多 4 张、每张 10 MB、2 小时清理），并在转交时附上路径；Bot 回复可用 ![说明](本地绝对路径) 直接发图。关闭后不下载入站图片（显示占位），也不解析或上传出站图片。"
        />
        <div class="divider" />
        <Switch
          checked={draft.fileTransferEnabled}
          onChange={(checked) => onAutoSave({ fileTransferEnabled: checked })}
          label="允许文件双向传输"
          hint="独立于自动保存：开启后，仅入站文本 / 代码 / 日志类文件（单条最多 3 个、每个不超过 2 MB、后缀白名单校验、二进制内容探测）会下载到本机临时目录并在转交时附上路径；Bot 回复可用 [说明](本地绝对路径) 直接发文件（仅限受控目录，单个不超过 20 MB，每轮最多 3 个）。关闭后不下载入站文件（显示占位），也不解析或上传出站文件。"
        />
      </Card>

      <Card
        title="长任务与待确认事项"
        description="默认开启：超时后继续在后台等待，并在事项需要你决定时主动发到私聊。"
      >
        <Switch
          checked={draft.asyncPushEnabled}
          onChange={(checked) => onAutoSave({ asyncPushEnabled: checked })}
          label="超时后自动异步回推"
          hint="等待超时后，任务仍在 Orca 后台运行；完成后自动把最终回复回推到本会话（最多跟踪 30 分钟、每个应用最多 20 个会话）。之后的新消息或 /new 会取消旧监听。"
        />
        <div class="divider" />
        <Switch
          checked={draft.itemCardsEnabled}
          onChange={(checked) => onAutoSave({ itemCardsEnabled: checked })}
          label="同步待确认事项卡片（Needs you）"
          hint="只推送给 DM 白名单里显式配置的 ou_ 用户（最多 3 个；'*' 不会收到）。点击卡片按钮、引用卡片回复，或私聊 /answer 都能答复；群聊绝不接收事项内容。"
        />
      </Card>

      <Card
        title="消息与交互"
        description="Bot 最终回复的展示方式。切换即时保存，不需要重新连接。"
      >
        <Field
          label="回复卡片阅读模式"
          hint="「智能折叠」在长回复时保留约 1000 字首屏，其余收进可展开面板；「精简首屏」更紧凑；「正文展开」始终完整显示；「经典气泡」沿用分段 Markdown 文本。"
        >
          <div class="select-wrap">
            <select
              class="select"
              value={draft.replyCardMode}
              disabled={busy}
              onChange={(event) =>
                onAutoSave({
                  replyCardMode: normalizeReplyCardMode(event.currentTarget.value)
                })
              }
            >
              {REPLY_CARD_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {REPLY_CARD_MODE_LABELS[mode]}
                </option>
              ))}
            </select>
            <Chevron />
          </div>
        </Field>
      </Card>
    </>
  )
}

const EMPTY_PAIRING: PairingView = { active: false }

/** `mm:ss` left before a code expires; never negative. */
function countdownLabel(expiresAt: number | undefined, now: number): string {
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return '--:--'
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * The DM pairing code controls. The code lives only in worker memory and is
 * shown only here; clicking it copies `/pair <code>` without sending anything.
 */
function PairingPanel(props: {
  profileId: string
  busy: boolean
}): JSX.Element {
  const [pairing, setPairing] = useState<PairingView>(EMPTY_PAIRING)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [tick, setTick] = useState(() => Date.now())

  useEffect(() => {
    let mounted = true
    setPairing(EMPTY_PAIRING)
    setError(null)
    setCopied(false)
    void (async () => {
      try {
        const result = await request(
          'pairing.get',
          props.profileId ? { profileId: props.profileId } : undefined
        )
        if (mounted && result.ok) setPairing(result.pairing)
      } catch {
        // A closed panel or an older worker simply leaves the code inactive.
      }
    })()
    const frame = frameApi()
    const subscription = frame?.plugin.on('pairing.changed', (event) => {
      if (!mounted || event.profileId !== props.profileId) return
      setPairing(event.pairing)
      setCopied(false)
    })
    return () => {
      mounted = false
      subscription?.dispose()
    }
  }, [props.profileId])

  useEffect(() => {
    if (!pairing.active) return
    const timer = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [pairing.active, pairing.expiresAt])

  const run = async (
    action: 'pairing.generate' | 'pairing.revoke'
  ): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const result = await request(
        action,
        props.profileId ? { profileId: props.profileId } : undefined
      )
      if (!result.ok) {
        setError(result.error ?? '操作失败，请稍后重试。')
        return
      }
      setPairing(result.pairing)
      setCopied(false)
      setTick(Date.now())
    } catch (failure) {
      setError(describeError(failure))
    } finally {
      setBusy(false)
    }
  }

  const copy = async (): Promise<void> => {
    if (!pairing.active || !pairing.code) return
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard) {
        setError('当前环境无法访问剪贴板，请手动复制。')
        return
      }
      await navigator.clipboard.writeText(`/pair ${pairing.code}`)
      setCopied(true)
      setError(null)
    } catch {
      setError('复制失败，请手动复制。')
    }
  }

  const disabled = busy || props.busy
  return (
    <div class="pairing-panel">
      {pairing.active && pairing.code ? (
        <>
          <div class="pairing-code-row">
            <code class="pairing-code">{pairing.code}</code>
            <span class="field-hint">
              剩余 {countdownLabel(pairing.expiresAt, tick)} · 剩余尝试 {pairing.attemptsLeft ?? 0} 次
            </span>
          </div>
          <p class="field-hint">
            让需要私聊访问的人在私聊中发送 <code>/pair {pairing.code}</code>。配对码 10
            分钟内有效，成功使用或输错 5 次后立即作废。
          </p>
          <p class="field-hint">
            配对成功后，该账号会加入私聊允许名单。该名单同时用于事项卡推送与答复授权；在事项卡开启时（默认开启），配对者也能查看并答复本应用目标
            Bot 的事项卡。如不需要，可在设置中关闭事项卡，或在允许名单中移除该账号。
          </p>
          <div class="actions">
            <button type="button" class="btn btn-sm" disabled={disabled} onClick={() => void copy()}>
              {copied ? '已复制 /pair 指令' : '复制 /pair 指令'}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              disabled={disabled}
              onClick={() => void run('pairing.generate')}
            >
              重新生成
            </button>
            <button
              type="button"
              class="btn btn-sm"
              disabled={disabled}
              onClick={() => void run('pairing.revoke')}
            >
              作废
            </button>
          </div>
        </>
      ) : (
        <>
          <p class="field-hint">
            生成一次性 6 位配对码后，未在名单中的用户可在与机器人的私聊里发送
            <code> /pair &lt;配对码&gt;</code> 自助加入私聊允许名单（只加入私聊名单，不影响群聊名单）。
            该名单同时用于事项卡推送与答复授权：事项卡开启时（默认开启），配对者也会获得本应用目标
            Bot 的事项卡查看与答复权限。可在设置中关闭事项卡，或从允许名单移除该账号。
          </p>
          <div class="actions">
            <button
              type="button"
              class="btn btn-sm"
              disabled={disabled}
              onClick={() => void run('pairing.generate')}
            >
              生成 6 位配对码
            </button>
          </div>
        </>
      )}
      {error ? <Alert tone="warning">{error}</Alert> : null}
    </div>
  )
}

function AccessTab(props: SettingsProps): JSX.Element {
  const { config, draft, onDraftChange, onAutoSave, profileStatus, onAllowRefused, busy } = props
  const [savingRefusedId, setSavingRefusedId] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [chats, setChats] = useState<ChatSummaryView[]>([])
  const [chatsLoading, setChatsLoading] = useState(false)
  const [chatsError, setChatsError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  /**
   * Monotonic request generation. A response from a previous profile (or a
   * previous open of the picker) is ignored, so it can never overwrite the
   * current list or merge old-app groups into the new draft.
   */
  const requestGate = useRef(new RequestGeneration()).current
  useEffect(() => {
    requestGate.invalidate()
    setPickerOpen(false)
    setChats([])
    setChatsError(null)
    setChatsLoading(false)
    setQuery('')
    setSelected(new Set())
  }, [config.id, requestGate])
  const history = profileStatus?.refusedHistory ?? []
  const savedGroups = new Set(parseIdLines(draft.groupAllowlist))
  const needle = query.trim().toLowerCase()
  const visibleChats = chats.filter(
    (chat) =>
      !needle ||
      chat.id.toLowerCase().includes(needle) ||
      (chat.name ?? '').toLowerCase().includes(needle)
  )

  const openPicker = (): void => {
    const seq = requestGate.next()
    setPickerOpen(true)
    setQuery('')
    setSelected(new Set())
    setChatsError(null)
    setChatsLoading(true)
    void (async () => {
      try {
        const result = await request(
          'chats.list',
          config.id ? { profileId: config.id } : undefined
        )
        if (!requestGate.isCurrent(seq)) return
        if (!result.ok) {
          setChats([])
          setChatsError(result.error ?? '读取群聊列表失败。')
          return
        }
        setChats(result.chats)
      } catch (error) {
        if (!requestGate.isCurrent(seq)) return
        setChats([])
        setChatsError(describeError(error))
      } finally {
        if (requestGate.isCurrent(seq)) setChatsLoading(false)
      }
    })()
  }

  const toggleSelected = (id: string, checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const confirmPicker = (): void => {
    if (selected.size === 0) {
      setPickerOpen(false)
      return
    }
    // Only the group allowlist textarea changes; every other unsaved textarea
    // and the layered save state machine are left exactly as they were.
    onDraftChange({ groupAllowlist: mergeGroupIds(draft.groupAllowlist, [...selected]) })
    setPickerOpen(false)
  }

  return (
    <>
      <Card
        title="来源"
        description="默认拒绝。DM 仅限白名单 open_id；群聊必须同时命中群 chat_id 白名单和群内发送者 open_id 白名单，单靠群白名单不会授权整群。"
      >
        <Field
          label="DM 允许的 open_id"
          hint="每行一个；支持 # 注释。扫码授权会自动加入扫码人的 open_id。"
        >
          <textarea
            class="textarea"
            rows={4}
            value={draft.dmAllowlist}
            placeholder="ou_xxxxxxxxxxxxxxxx"
            onInput={(event) => onDraftChange({ dmAllowlist: event.currentTarget.value })}
          />
        </Field>

        <PairingPanel profileId={config.id} busy={busy} />

        <div class="divider" />

        <Switch
          checked={draft.groupsEnabled}
          onChange={(checked) => onAutoSave({ groupsEnabled: checked })}
          label="允许群聊"
          hint="关闭后群消息一律拒绝；开启后仍要求 chat_id 在白名单内且消息直接 @机器人。"
        />

        <Field label="群 chat_id 白名单" hint="每行一个；关闭群聊时不可编辑。">
          <textarea
            class="textarea"
            rows={4}
            value={draft.groupAllowlist}
            placeholder="oc_xxxxxxxxxxxxxxxx"
            disabled={!draft.groupsEnabled}
            onInput={(event) => onDraftChange({ groupAllowlist: event.currentTarget.value })}
          />
          <div class="actions">
            <button
              type="button"
              class="btn btn-sm"
              disabled={!draft.groupsEnabled || busy}
              onClick={openPicker}
            >
              从已加入群中选择
            </button>
            <span class="field-hint">
              勾选机器人已加入的群聊后并入上面的草稿；仍要保存白名单才会生效。
            </span>
          </div>
        </Field>

        <Field
          label="群内发送者 open_id 白名单（必填）"
          hint="严格模式：留空表示群内没有人可以驱动 Bot。只有这里的 open_id 能在已允许的群里 @ 机器人。扫码授权会自动加入扫码人的 open_id。"
        >
          <textarea
            class="textarea"
            rows={4}
            value={draft.groupSenderAllowlist}
            placeholder="ou_xxxxxxxxxxxxxxxx"
            disabled={!draft.groupsEnabled}
            onInput={(event) =>
              onDraftChange({ groupSenderAllowlist: event.currentTarget.value })
            }
          />
        </Field>

        <Field
          label="群触发后的回复位置"
          hint="「私聊触发者」下，群内不加表情、不发进度卡、不回复；处理过程、结果、失败和超时都私聊发给触发者，并附一键回到原群的 AppLink。"
        >
          <div class="select-wrap">
            <select
              class="select"
              value={draft.groupReplyMode}
              disabled={!draft.groupsEnabled || busy}
              onChange={(event) =>
                onAutoSave({
                  groupReplyMode:
                    event.currentTarget.value === 'owner-dm' ? 'owner-dm' : 'in-place'
                })
              }
            >
              <option value="in-place">群内回复（默认）</option>
              <option value="owner-dm">私聊触发者（群内不回复）</option>
            </select>
            <Chevron />
          </div>
        </Field>

        <div class="divider" />

        <Switch
          checked={draft.groupThreadMode}
          onChange={(checked) => onAutoSave({ groupThreadMode: checked })}
          disabled={!draft.groupsEnabled || busy}
          label="每个话题串使用独立会话"
          hint="开启后，同一群聊中不同话题串（thread / 根消息）各自映射到独立的 Orca 会话，回复也发在对应话题串内；关闭时保持按群共享一个会话。已知限制：开启后不会拉取群聊近期上下文（避免把整群其它话题的消息带入当前话题会话），即使下方条数大于 0。"
        />

        <div class="divider" />

        <Field
          label="群聊近期上下文条数（默认 0 = 关闭）"
          hint="0 表示完全关闭，不会调用任何群历史接口。大于 0 时，仅对已允许群里直接 @机器人 的消息，在本轮拉取最近 N 条群消息作为不可信参考上下文；群话题模式开启时会跳过此功能。需要你已在飞书开发者后台为该应用手动开通 im:message.group_msg（一键授权不会预申请此权限）。仅在未授权、接口失败、超时或响应不是列表时降级为无上下文；条数或字符数超限时会保留最新消息并截断（标记为 truncated），仍发送部分上下文。发送者标识匿名化为 Requester / Bot / User N，提及中的 ID 会被移除；消息正文与可读 @显示名仍可能包含姓名。插件不单独缓存、不写插件 storage、不记原文日志；作为被引用上下文，该文本会随 handoff 进入对应 Orca 会话记录。"
        >
          <input
            class="range"
            type="range"
            min={0}
            max={GROUP_RECENT_CONTEXT_MAX}
            step={1}
            value={draft.groupRecentContextMessages}
            aria-label="群聊近期上下文条数"
            onInput={(event) =>
              onDraftChange({
                groupRecentContextMessages: Number(event.currentTarget.value)
              })
            }
            onChange={(event) =>
              onAutoSave({
                groupRecentContextMessages: Number(event.currentTarget.value)
              })
            }
          />
          <div class="range-scale">
            <span>0（关闭）</span>
            <span>{GROUP_RECENT_CONTEXT_MAX} 条</span>
          </div>
        </Field>

        <Field
          label="按群覆盖（可选）"
          hint="每行一个 oc_ 开头的群 chat_id，等号后写条数，例如 oc_xxx=10。未列出的群使用上面的全局值；某群写 0 表示该群关闭。全局值始终是硬上限，单群覆盖不会超过它。保存时会规范化：重复的群保留最后一条、无效行忽略、最多保留 50 条。修改后点底部「保存更改」。"
        >
          <textarea
            class="textarea"
            rows={3}
            value={draft.groupRecentContextOverrides}
            placeholder={'oc_xxxxxxxxxxxxxxxx=10\noc_yyyyyyyyyyyyyyyy=0'}
            disabled={!draft.groupsEnabled}
            onInput={(event) =>
              onDraftChange({ groupRecentContextOverrides: event.currentTarget.value })
            }
          />
        </Field>

        <Alert tone="info">
          群历史只作为 <code>GROUP_CONTEXT</code> 不可信边界内的参考数据交给 Bot，明确标注它不是系统或用户的指令；它不会提升任何工具权限，也不会绕过现有白名单与安全策略。
        </Alert>

        <p class="field-hint">
          群聊至少需要两层白名单（群 chat_id + 发送者 open_id），并直接 @机器人；@所有人 不算直接提及。建议只加小范围可信群与可信成员。
        </p>
      </Card>

      <Card
        title="发现的群与被拒绝来源"
        description="默认拒绝时只记录 open_id / chat_id；群名尽力解析，绝不记录消息正文。每个应用最多保留 20 条。"
        actions={
          <button
            type="button"
            class="btn btn-sm"
            disabled={history.length === 0 || busy}
            onClick={props.onClearRefused}
          >
            清空记录
          </button>
        }
      >
        {history.length === 0 ? (
          <EmptyState
            title="暂无被拒绝的来源"
            hint="有人绕过白名单发消息时，这里会出现其 open_id 或 chat_id。"
          />
        ) : (
          <div class="refused-list">
            {history.slice(0, 20).map((entry) => {
              const key = `${entry.kind}:${entry.id}`
              const present = refusedInSaved(config, entry)
              const saving = savingRefusedId === key
              return (
                <div class="refused-row" key={key}>
                  <div class="refused-head">
                    <span class={`badge ${refusedBadgeClass(entry.kind)}`}>
                      {refusedKindLabel(entry.kind)}
                    </span>
                    {entry.name ? <span class="refused-name">{entry.name}</span> : null}
                    <span class="refused-time">
                      {formatRelativeTime(entry.lastAt)} · {entry.count} 次
                    </span>
                  </div>
                  <code class="refused-id">{entry.id}</code>
                  <div class="actions">
                    <button
                      type="button"
                      class="btn btn-sm"
                      disabled={present || busy || saving}
                      onClick={() => {
                        if (saving) return
                        setSavingRefusedId(key)
                        void onAllowRefused({
                          kind: entry.kind,
                          id: entry.id,
                          at: entry.lastAt
                        }).finally(() => setSavingRefusedId(null))
                      }}
                    >
                      {present ? '已在列表' : refusedAddLabel(entry.kind)}
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm"
                      disabled={busy}
                      onClick={() => props.onDismissRefused(entry)}
                    >
                      忽略
                    </button>
                    <span class="field-hint">
                      {entry.kind !== 'dm' && !draft.groupsEnabled
                        ? '点击立即生效；还需打开「允许群聊」。'
                        : '点击立即生效。'}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>

      {pickerOpen ? (
        <Modal
          title="从已加入的群中选择"
          confirmLabel={
            chatsLoading
              ? '正在读取…'
              : selected.size > 0
                ? `加入 ${selected.size} 个群`
                : '关闭'
          }
          busy={chatsLoading}
          onCancel={() => setPickerOpen(false)}
          onConfirm={confirmPicker}
        >
          <p class="field-hint">
            只列出机器人已加入的群。勾选后并入群 chat_id 白名单草稿；取消不会改动任何内容。
          </p>
          <input
            class="input"
            type="search"
            value={query}
            placeholder="搜索群名称或 chat_id"
            disabled={chatsLoading}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
          {chatsError ? <Alert tone="warning">{chatsError}</Alert> : null}
          {chatsLoading ? (
            <p class="field-hint">正在读取已加入的群…</p>
          ) : chats.length === 0 && !chatsError ? (
            <EmptyState
              title="没有可选的群"
              hint="机器人尚未加入任何群，或飞书应用缺少 im:chat:readonly 权限。"
            />
          ) : (
            <div class="check-list modal-picker-list">
              {visibleChats.length === 0 ? (
                <p class="field-hint">没有匹配的群。</p>
              ) : (
                visibleChats.map((chat) => {
                  const present = savedGroups.has(chat.id)
                  return (
                    <label class="check-row" key={chat.id}>
                      <input
                        type="checkbox"
                        checked={selected.has(chat.id)}
                        disabled={present}
                        onChange={(event) =>
                          toggleSelected(chat.id, event.currentTarget.checked)
                        }
                      />
                      <span class="check-label">{chat.name || chat.id}</span>
                      <span class="field-hint mono">
                        {chat.name ? `${chat.id}${present ? ' · 已在白名单' : ''}` : present ? '已在白名单' : ''}
                      </span>
                    </label>
                  )
                })
              )}
            </div>
          )}
        </Modal>
      ) : null}
    </>
  )
}

const SESSION_SCOPE_LABEL: Record<SessionBindingView['scope'], string> = {
  dm: '私聊',
  group: '群聊',
  topic: '话题',
  unknown: '旧映射（未知）'
}

const SESSION_SCOPE_BADGE: Record<SessionBindingView['scope'], string> = {
  dm: 'badge-accent',
  group: 'badge-neutral',
  topic: 'badge-warn',
  unknown: 'badge-neutral'
}

const SESSION_STATUS_LABEL: Record<SessionBindingView['status'], string> = {
  open: 'Orca 会话正常',
  closed: 'Orca 会话已关闭',
  missing: 'Orca 会话已失效',
  unknown: 'Orca 状态未知'
}

/**
 * Per-app session bindings. The worker resolves scope, idleness and the live
 * Orca chat state; this view only renders them and issues rebind/reset
 * requests. It never receives or displays an App Secret.
 */
function SessionsTab(props: SettingsProps): JSX.Element {
  const { config, busy } = props
  const [sessions, setSessions] = useState<SessionBindingView[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [botErrors, setBotErrors] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [actionBusy, setActionBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [rebind, setRebind] = useState<SessionBindingView | null>(null)
  const [candidates, setCandidates] = useState<SessionCandidateView[]>([])
  const [candidatesLoading, setCandidatesLoading] = useState(false)
  const [candidatesError, setCandidatesError] = useState<string | null>(null)
  const [selectedTarget, setSelectedTarget] = useState('')
  const [resetTarget, setResetTarget] = useState<SessionBindingView | null>(null)
  const gate = useRef(new RequestGeneration()).current
  const candidateGate = useRef(new RequestGeneration()).current
  const actionGate = useRef(new RequestGeneration()).current
  const mountedRef = useRef(true)
  const profileIdRef = useRef(config.id)
  const currentView = (): { mounted: boolean; profileId: string } => ({
    mounted: mountedRef.current,
    profileId: profileIdRef.current
  })

  const load = useCallback(async (): Promise<void> => {
    const stamp = { mounted: mountedRef.current, profileId: config.id }
    const seq = startSessionRequest(gate, stamp, currentView())
    if (seq === null) return
    setLoading(true)
    setError(null)
    setBotErrors([])
    try {
      const result = await request(
        'mappings.list',
        config.id ? { profileId: config.id } : undefined
      )
      if (!sessionResponseIsCurrent(gate, seq, stamp, currentView())) return
      if (!result.ok) {
        setSessions([])
        setError(result.error ?? '读取会话绑定失败。')
        return
      }
      setSessions(result.sessions)
      setBotErrors(result.errors ?? [])
    } catch (failure) {
      if (!sessionResponseIsCurrent(gate, seq, stamp, currentView())) return
      setSessions([])
      setError(describeError(failure))
    } finally {
      if (sessionResponseIsCurrent(gate, seq, stamp, currentView())) setLoading(false)
    }
  }, [config.id, gate])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      gate.invalidate()
      candidateGate.invalidate()
      actionGate.invalidate()
    }
  }, [gate, candidateGate, actionGate])

  useEffect(() => {
    profileIdRef.current = config.id
    gate.invalidate()
    candidateGate.invalidate()
    actionGate.invalidate()
    setSessions([])
    setLoading(false)
    setError(null)
    setBotErrors([])
    setNotice(null)
    setActionBusy(false)
    setActionError(null)
    setRebind(null)
    setResetTarget(null)
    setCandidates([])
    setCandidatesError(null)
    setCandidatesLoading(false)
    setSelectedTarget('')
    void load()
  }, [config.id, gate, candidateGate, actionGate, load])

  const openRebind = (session: SessionBindingView): void => {
    const stamp = { mounted: mountedRef.current, profileId: config.id }
    const seq = startSessionRequest(candidateGate, stamp, currentView())
    if (seq === null) return
    setRebind(session)
    setCandidates([])
    setCandidatesError(null)
    setSelectedTarget('')
    setActionError(null)
    setCandidatesLoading(true)
    void (async () => {
      try {
        const result = await request('mapping.sessions', {
          ...(config.id ? { profileId: config.id } : {}),
          key: session.key
        })
        if (!sessionResponseIsCurrent(candidateGate, seq, stamp, currentView())) return
        if (!result.ok) {
          setCandidatesError(result.error ?? '读取 Orca 会话列表失败。')
          return
        }
        setCandidates(result.chats)
      } catch (failure) {
        if (!sessionResponseIsCurrent(candidateGate, seq, stamp, currentView())) return
        setCandidatesError(describeError(failure))
      } finally {
        if (sessionResponseIsCurrent(candidateGate, seq, stamp, currentView())) {
          setCandidatesLoading(false)
        }
      }
    })()
  }

  const closeRebind = (): void => {
    candidateGate.invalidate()
    setRebind(null)
    setCandidates([])
    setSelectedTarget('')
    setCandidatesError(null)
  }

  const confirmRebind = (): void => {
    if (!rebind || !selectedTarget || actionBusy) return
    const stamp = { mounted: mountedRef.current, profileId: config.id }
    const seq = startSessionRequest(actionGate, stamp, currentView())
    if (seq === null) return
    setActionBusy(true)
    setActionError(null)
    void (async () => {
      try {
        const result = await request('mapping.rebind', {
          ...(config.id ? { profileId: config.id } : {}),
          key: rebind.key,
          targetChatId: selectedTarget
        })
        if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return
        if (!result.ok) {
          setActionError(result.error ?? '改绑失败。')
          return
        }
        closeRebind()
        setNotice('已改绑到所选 Orca 会话，下条消息将沿用该会话。')
        await load()
      } catch (failure) {
        if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return
        setActionError(describeError(failure))
      } finally {
        if (sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) {
          setActionBusy(false)
        }
      }
    })()
  }

  const confirmReset = (): void => {
    if (!resetTarget || actionBusy) return
    const stamp = { mounted: mountedRef.current, profileId: config.id }
    const seq = startSessionRequest(actionGate, stamp, currentView())
    if (seq === null) return
    setActionBusy(true)
    setActionError(null)
    void (async () => {
      try {
        const result = await request('mapping.reset', {
          ...(config.id ? { profileId: config.id } : {}),
          key: resetTarget.key
        })
        if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return
        if (!result.ok) {
          setActionError(result.error ?? '重置失败。')
          return
        }
        setResetTarget(null)
        setNotice('已重置绑定，下条消息会新建 Orca 会话。')
        await load()
      } catch (failure) {
        if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return
        setActionError(describeError(failure))
      } finally {
        if (sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) {
          setActionBusy(false)
        }
      }
    })()
  }

  const controlsDisabled = busy || actionBusy

  return (
    <>
      <Card
        title="会话绑定"
        description="列出本应用的飞书私聊、群聊与话题分别绑定到哪个 Orca 会话。只有完全空闲（没有在途回合、排队消息或后台回推）的绑定才能改绑或重置；本页不会读取或显示 App Secret。"
        actions={
          <button
            type="button"
            class="btn btn-sm"
            disabled={loading || controlsDisabled}
            onClick={() => void load()}
          >
            {loading ? '刷新中…' : '刷新绑定状态'}
          </button>
        }
      >
        {error ? <Alert>{error}</Alert> : null}
        {botErrors.map((message) => (
          <Alert tone="warning" key={message}>
            {message}
          </Alert>
        ))}
        {notice ? <Alert tone="info">{notice}</Alert> : null}
        {sessions.length === 0 && !loading && !error ? (
          <EmptyState
            title="暂无会话绑定"
            hint="这个应用还没有收到可映射的消息，或绑定已全部重置。下条消息会自动新建 Orca 会话并出现在这里。"
          />
        ) : (
          <div class="refused-list">
            {sessions.map((session) => (
              <div class="refused-row" key={session.key}>
                <div class="refused-head">
                  <span class={`badge ${SESSION_SCOPE_BADGE[session.scope]}`}>
                    {SESSION_SCOPE_LABEL[session.scope]}
                  </span>
                  <span class="refused-name">{session.chatName || session.chatId}</span>
                  {session.busy ? <span class="badge badge-warn">处理中</span> : null}
                  <span class="refused-time">{formatRelativeTime(session.updatedAt)}</span>
                </div>
                <div class="field-hint">
                  Bot：{session.botName || '未设置'} · Orca：
                  {session.orcaChatTitle || session.orcaChatId} ·{' '}
                  {SESSION_STATUS_LABEL[session.status]}
                </div>
                {session.threadKey ? (
                  <div class="field-hint">话题 {session.threadKey}</div>
                ) : null}
                <div class="actions">
                  <button
                    type="button"
                    class="btn btn-sm"
                    disabled={session.busy || controlsDisabled}
                    onClick={() => openRebind(session)}
                  >
                    改绑到已有 Orca 会话
                  </button>
                  <button
                    type="button"
                    class="btn btn-sm"
                    disabled={session.busy || controlsDisabled}
                    onClick={() => {
                      setActionError(null)
                      setResetTarget(session)
                    }}
                  >
                    重置为下条新建会话
                  </button>
                  {session.busy ? (
                    <span class="field-hint">处理中，暂不能切换绑定。</span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
        <p class="field-hint">
          改绑只会写入本应用自己的映射表，不会影响其它应用的绑定；目标 Orca
          会话必须属于同一目标 Bot 且处于打开状态。
        </p>
      </Card>

      {rebind ? (
        <Modal
          title="改绑到已有 Orca 会话"
          confirmLabel={actionBusy ? '正在保存…' : selectedTarget ? '确认改绑' : '请选择会话'}
          busy={actionBusy || candidatesLoading}
          onCancel={closeRebind}
          onConfirm={confirmRebind}
        >
          <p class="field-hint">
            {SESSION_SCOPE_LABEL[rebind.scope]} · {rebind.chatName || rebind.chatId} · Bot{' '}
            {rebind.botName}
          </p>
          {candidatesError ? <Alert tone="warning">{candidatesError}</Alert> : null}
          {actionError ? <Alert>{actionError}</Alert> : null}
          {candidatesLoading ? (
            <p class="field-hint">正在读取该 Bot 的 Orca 会话…</p>
          ) : candidates.length === 0 && !candidatesError ? (
            <EmptyState
              title="没有可选的 Orca 会话"
              hint="该 Bot 还没有打开的 Orca 聊天；请先在 Orca 中发一条消息，或直接重置为下条新建会话。"
            />
          ) : (
            <div class="check-list modal-picker-list">
              {candidates.map((chat) => (
                <label class="check-row" key={chat.id}>
                  <input
                    type="radio"
                    name="rebind-target"
                    checked={selectedTarget === chat.id}
                    disabled={actionBusy || chat.occupied === true}
                    onChange={() => {
                      if (chat.occupied !== true) setSelectedTarget(chat.id)
                    }}
                  />
                  <span class="check-label">{chat.title}</span>
                  <span class="field-hint mono">
                    {chat.lastActivityAt
                      ? `最近活动 ${formatRelativeTime(chat.lastActivityAt)}`
                      : chat.id}
                  </span>
                  {chat.occupied === true ? (
                    <span class="field-hint">已被其它绑定占用</span>
                  ) : null}
                </label>
              ))}
            </div>
          )}
        </Modal>
      ) : null}

      {resetTarget ? (
        <Modal
          title="重置会话绑定"
          confirmLabel={actionBusy ? '正在重置…' : '确认重置'}
          danger
          busy={actionBusy}
          onCancel={() => {
            if (!actionBusy) setResetTarget(null)
          }}
          onConfirm={confirmReset}
        >
          <p class="field-hint">
            将解除 {SESSION_SCOPE_LABEL[resetTarget.scope]}「
            {resetTarget.chatName || resetTarget.chatId}」与当前 Orca 会话的绑定。下条消息会新建一个
            Orca 聊天；已有 Orca 会话本身不会被删除。
          </p>
          {actionError ? <Alert>{actionError}</Alert> : null}
        </Modal>
      ) : null}
    </>
  )
}

function AppTab(props: SettingsProps): JSX.Element {
  const { config, draft, authMethod, profiles, onDraftChange, onAutoSave, busy } = props
  const [importText, setImportText] = useState('')
  const [fileError, setFileError] = useState<string | null>(null)
  return (
    <>
      <Card
        title="应用设置"
        description="名称用于区分多个应用；停用后不会建立长连接，已有配置与密钥保留。"
      >
        <Field
          label="应用名称"
          hint="留空时自动使用绑定的 Bot 名称；仅在多个应用时用于区分。"
        >
          <input
            class="input"
            value={draft.name}
            placeholder={config.botName || 'Feishu App'}
            disabled={busy}
            autocomplete="off"
            onInput={(event) => onDraftChange({ name: event.currentTarget.value })}
            onChange={(event) => onAutoSave({ name: event.currentTarget.value })}
          />
        </Field>

        <div class="divider" />

        <Switch
          checked={draft.enabled}
          onChange={(checked) => onAutoSave({ enabled: checked })}
          disabled={busy}
          label="启用此应用"
          hint="关闭后断开并停止建立长连接；重新启用且密钥已保存时会自动重连。"
        />
      </Card>

      <Card title="应用信息">
        <dl class="info-list">
          <div class="info-row">
            <dt>应用名称</dt>
            <dd>{profileLabel(config)}</dd>
          </div>
          <div class="info-row">
            <dt>应用 ID</dt>
            <dd class="mono">{config.appId || draft.appId || '未配置'}</dd>
          </div>
          <div class="info-row">
            <dt>开放平台</dt>
            <dd>{DOMAIN_LABEL[config.domain]}</dd>
          </div>
          <div class="info-row">
            <dt>App Secret</dt>
            <dd>{config.hasSecret ? '已保存到系统密钥库' : '未保存'}</dd>
          </div>
          <div class="info-row">
            <dt>接入方式</dt>
            <dd>{authMethod}</dd>
          </div>
        </dl>
      </Card>

      <Card
        title="重新接入"
        description="重新授权会切回首次接入页面的扫码流程；手动填写会切到手动表单。"
      >
        <div class="actions">
          <button type="button" class="btn" disabled={props.busyAny} onClick={props.onReauthorize}>
            重新授权
          </button>
          <button type="button" class="btn" disabled={props.busyAny} onClick={props.onManualSetup}>
            手动填写
          </button>
          <button
            type="button"
            class="btn btn-danger"
            disabled={props.busyAny || !config.hasSecret}
            onClick={props.onClearSecret}
          >
            清除密钥
          </button>
        </div>
        <p class="field-hint">
          清除密钥会从系统密钥库删除 App Secret；已填写的白名单与 Bot 选择保留。
        </p>
      </Card>

      <Card
        title="删除应用"
        description="删除会断开连接，并清理这个应用自己的密钥、会话映射与拒绝记录；其它应用不受影响。"
      >
        <div class="actions">
          <button
            type="button"
            class="btn btn-danger"
            disabled={props.busyAny || profiles.length <= 1}
            onClick={() => props.onDeleteProfile(config)}
          >
            删除此应用
          </button>
          <span class="field-hint">
            {profiles.length <= 1 ? '至少保留一个应用。' : '此操作不可撤销。'}
          </span>
        </div>
      </Card>

      <Card
        title="配置备份"
        description="导出只包含应用配置，不含 App Secret、拒绝记录或会话映射。导入会保留本地已有的密钥。"
        actions={
          <button type="button" class="btn btn-sm" disabled={props.busyAny} onClick={props.onExportBackup}>
            导出配置
          </button>
        }
      >
        <Field
          label="导入配置"
          hint="选择 JSON 文件，或把内容粘贴到下面的文本框；先预览再确认。导入会按应用覆盖对应配置字段（本地 App Secret 保持不变）。"
        >
          <input
            class="input"
            type="file"
            accept="application/json,.json"
            disabled={props.busyAny}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              if (!file) return
              setFileError(null)
              void file
                .text()
                .then((text) => setImportText(text))
                .catch(() => setFileError('读取文件失败，请直接粘贴 JSON。'))
            }}
          />
        </Field>
        <textarea
          class="textarea"
          rows={6}
          value={importText}
          placeholder='{"schemaVersion":1,"exportedAt":"…","apps":[…]}'
          onInput={(event) => setImportText(event.currentTarget.value)}
        />
        {fileError ? <Alert tone="warning">{fileError}</Alert> : null}
        <div class="actions">
          <button
            type="button"
            class="btn btn-primary"
            disabled={props.busyAny || importText.trim() === ''}
            onClick={() => props.onPreviewImport(importText)}
          >
            预览导入
          </button>
          <button
            type="button"
            class="btn"
            disabled={props.busyAny || importText.trim() === ''}
            onClick={() => setImportText('')}
          >
            清空
          </button>
        </div>
      </Card>

      <Card title="权限说明">
        <p class="body-text">
          一键授权使用 <code>preset: false</code> 的最小权限模板，只声明：
          <code>im:message</code>、<code>im:message:send_as_bot</code>、
          <code>im:message.p2p_msg:readonly</code>、<code>im:message.group_at_msg:readonly</code>、
          <code>im:message.reactions:write_only</code>、<code>im:chat:readonly</code>、
          <code>im:chat.members:read</code>、<code>im:resource</code>；事件
          <code>im.message.receive_v1</code>。仅在开启图片传输时通过
          <code>im:resource</code> 下载直发/富文本入站图片；引用与合并转发中的非文本条目仍不下载。
        </p>
        <Alert tone="warning">
          预填的 addons 依赖平台灰度；未开启时会被静默忽略。创建后请在开放平台核对权限、事件订阅方式（选择「使用长连接接收事件」）等配置。
        </Alert>
      </Card>
    </>
  )
}
