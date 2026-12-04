/** @jsxImportSource preact */
import type { JSX } from 'preact'
import { REPLY_TIMEOUT_MINUTES } from '../config'
import type { BotView, ConfigView, LastRefused, StatusView } from '../protocol'
import { Alert, Card, Chevron, EmptyState, Field, StatusPill, Switch } from './components'
import {
  CONNECTION_LABEL,
  CONNECTION_TONE,
  DOMAIN_LABEL,
  parseIdLines,
  type DraftConfig
} from './state'

export type SettingsTab = 'connect' | 'access' | 'app'

export interface SettingsProps {
  config: ConfigView
  status: StatusView | null
  draft: DraftConfig
  onDraftChange: (patch: Partial<DraftConfig>) => void
  dirty: boolean
  bots: BotView[]
  botsError: string | null
  botsLoading: boolean
  tab: SettingsTab
  onTab: (tab: SettingsTab) => void
  busy: boolean
  authMethod: string
  error: string | null
  onSave: () => void
  onConnect: () => void
  onDisconnect: () => void
  onRefreshBots: () => void
  onReauthorize: () => void
  onManualSetup: () => void
  onClearSecret: () => void
  onAllowRefused: (refused: LastRefused) => void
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

export function Settings(props: SettingsProps): JSX.Element {
  const { config, status, draft, dirty, busy } = props
  const state = status?.state ?? 'disconnected'
  const connected = state === 'connected' || state === 'connecting'
  const missingCredentials = !config.appId.trim() || !config.hasSecret
  const dmCount = parseIdLines(draft.dmAllowlist).length
  const groupCount = parseIdLines(draft.groupAllowlist).length

  return (
    <div class="stack">
      <section class="card hero-card">
        <div class="hero-head">
          <div class="hero-head-text">
            <div class="hero-title-row">
              <h1 class="hero-title">Feishu Bridge</h1>
              <StatusPill tone={CONNECTION_TONE[state]} dot>
                {CONNECTION_LABEL[state]}
              </StatusPill>
              {dirty ? <span class="badge badge-warn">未保存</span> : null}
            </div>
            <p class="hero-sub">Feishu / Lark 消息接入 Orca Bot。凭据只保存在本机。</p>
          </div>
          <div class="hero-actions">
            <button
              type="button"
              class="btn btn-primary"
              disabled={busy || missingCredentials}
              title={missingCredentials ? '先填写 App ID 并保存 App Secret' : undefined}
              onClick={props.onConnect}
            >
              {connected ? '重新连接' : '连接'}
            </button>
            <button
              type="button"
              class="btn"
              disabled={busy || !connected}
              onClick={props.onDisconnect}
            >
              断开
            </button>
            <button type="button" class="btn" disabled={busy || !dirty} onClick={props.onSave}>
              保存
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
              DM {dmCount} 个 · {draft.groupsEnabled ? `群聊 ${groupCount} 个` : '群聊关闭'}
            </span>
          </span>
        </div>

        {missingCredentials ? (
          <p class="field-hint">
            {config.appId.trim() ? 'App Secret 未保存。' : 'App ID 未保存。'}请到「应用」标签页补全。
          </p>
        ) : null}
        {status?.error ? <Alert>最近错误：{status.error}</Alert> : null}
        {props.error ? <Alert>{props.error}</Alert> : null}
      </section>

      <nav class="tabs" role="tablist" aria-label="设置">
        {(
          [
            ['connect', '连接'],
            ['access', '访问控制'],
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
      {props.tab === 'app' ? <AppTab {...props} /> : null}

      <p class="footnote">只处理文本消息；长回复按 4000 字符分段；卸载插件会删除保存的密钥与映射。</p>
    </div>
  )
}

function ConnectionTab({
  draft,
  onDraftChange,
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
              onChange={(event) => onDraftChange({ botName: event.currentTarget.value })}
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
        />
        <div class="range-scale">
          <span>{REPLY_TIMEOUT_MINUTES.min} 分钟</span>
          <span>{REPLY_TIMEOUT_MINUTES.max} 分钟</span>
        </div>
        <p class="field-hint">
          默认 {REPLY_TIMEOUT_MINUTES.default} 分钟。调大后，该飞书会话的排队消息会等更久。
        </p>
      </Card>

      <Card title="处理过程" description="默认关闭。开启后，Bot 处理时在飞书里发一张会原地更新的卡片。">
        <Switch
          checked={draft.showProgress}
          onChange={(checked) => onDraftChange({ showProgress: checked })}
          label="同步处理过程（进度卡片）"
          hint="群聊只发基础卡（状态、工具名与耗时）；思考摘要、命令参数与输出只私聊发给 DM 白名单里的发送者，并在渲染前脱敏。读不到 Orca 聊天日志时退回工具名与状态。"
        />
      </Card>
    </>
  )
}

function AccessTab(props: SettingsProps): JSX.Element {
  const { draft, onDraftChange, status, onAllowRefused } = props
  const refused = status?.lastRefused ?? null
  return (
    <>
      <Card
        title="来源"
        description="默认拒绝。DM 仅限白名单 open_id；群白名单授权整群，配置发送者白名单后仅名单内成员可驱动。"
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

        <div class="divider" />

        <Switch
          checked={draft.groupsEnabled}
          onChange={(checked) => onDraftChange({ groupsEnabled: checked })}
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
        </Field>

        <Field
          label="群内发送者 open_id 白名单（可选）"
          hint="留空表示群内所有成员都可驱动；填写后只有名单内的 open_id 可以驱动 Bot。"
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

        <p class="field-hint">
          群白名单 = 群内所有成员都可驱动，除非填写了发送者白名单。@所有人 不算直接提及。建议只加小范围可信群。
        </p>
      </Card>

      <Card
        title="最近被拒绝的来源"
        description="默认拒绝时只记录 open_id / chat_id，不记录消息内容。"
      >
        {refused ? (
          <div class="refused">
            <div class="refused-head">
              <span class={`badge ${refused.kind === 'dm' ? 'badge-accent' : 'badge-neutral'}`}>
                {refused.kind === 'dm' ? 'DM' : '群聊'}
              </span>
              <span class="refused-kind">
                {refused.kind === 'dm' ? '发送者 open_id' : '群 chat_id'}
              </span>
              <span class="refused-time">{formatRelativeTime(refused.at)}</span>
            </div>
            <code class="refused-id">{refused.id}</code>
            <div class="actions">
              <button
                type="button"
                class="btn btn-sm"
                disabled={
                  refused.kind === 'dm'
                    ? parseIdLines(draft.dmAllowlist).includes(refused.id)
                    : parseIdLines(draft.groupAllowlist).includes(refused.id)
                }
                onClick={() => onAllowRefused(refused)}
              >
                {refused.kind === 'dm'
                  ? parseIdLines(draft.dmAllowlist).includes(refused.id)
                    ? '已在 DM 列表'
                    : '加入白名单'
                  : parseIdLines(draft.groupAllowlist).includes(refused.id)
                    ? '已在群列表'
                    : '加入白名单'}
              </button>
              <span class="field-hint">
                {refused.kind === 'group' && !draft.groupsEnabled
                  ? '加入群列表后还需打开「允许群聊」。'
                  : '只修改草稿；点右上角「保存」后生效。'}
              </span>
            </div>
          </div>
        ) : (
          <EmptyState
            title="暂无被拒绝的来源"
            hint="有人绕过白名单发消息时，这里会出现其 open_id 或 chat_id。"
          />
        )}
      </Card>
    </>
  )
}

function AppTab(props: SettingsProps): JSX.Element {
  const { config, draft, authMethod } = props
  return (
    <>
      <Card title="应用信息">
        <dl class="info-list">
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
          <button type="button" class="btn" onClick={props.onReauthorize}>
            重新授权
          </button>
          <button type="button" class="btn" onClick={props.onManualSetup}>
            手动填写
          </button>
          <button
            type="button"
            class="btn btn-danger"
            disabled={!config.hasSecret}
            onClick={props.onClearSecret}
          >
            清除密钥
          </button>
        </div>
        <p class="field-hint">
          清除密钥会从系统密钥库删除 App Secret；已填写的白名单与 Bot 选择保留。
        </p>
      </Card>

      <Card title="权限说明">
        <p class="body-text">
          一键授权创建的应用会预填 scopes：<code>im:message</code>、<code>im:chat:readonly</code>、
          <code>im:chat.members:read</code>，事件 <code>im.message.receive_v1</code>。
        </p>
        <Alert tone="warning">
          预填的 addons 依赖平台灰度；未开启时会被静默忽略。创建后请在开放平台核对权限、事件订阅方式（选择「使用长连接接收事件」）等配置。
        </Alert>
      </Card>
    </>
  )
}
