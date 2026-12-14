/** @jsxImportSource preact */
import type { JSX } from 'preact'
import type { AppProfileView, ProfileStatusView, QrDomain } from '../protocol'
import { Alert, Card, Chevron, Field, StatusPill } from './components'
import {
  CONNECTION_LABEL,
  CONNECTION_TONE,
  DOMAIN_LABEL,
  QR_STATUS_LABEL,
  QR_STATUS_TONE,
  type DraftConfig,
  type QrState
} from './state'

export type SetupTab = 'qr' | 'manual'

export interface SetupProps {
  config: AppProfileView
  /** Every app: the deletion guard needs the total count. */
  profiles: AppProfileView[]
  profileStatus: ProfileStatusView | null
  draft: DraftConfig
  onDraftChange: (patch: Partial<DraftConfig>) => void
  /** Adding another app to an already configured worker. */
  adding: boolean
  tab: SetupTab
  onTab: (tab: SetupTab) => void
  qrDomain: QrDomain
  onQrDomain: (domain: QrDomain) => void
  qr: QrState
  busy: boolean
  secretBusy: boolean
  secretInput: string
  onSecretInput: (value: string) => void
  error: string | null
  canOpenExternal: boolean
  onStartQr: () => void
  onCancelQr: () => void
  onOpenAuthUrl: (url: string) => void
  onSaveSecret: () => void
  onClearSecret: () => void
  onSaveAndEnter: () => void
  /** Reuses the settings tab's confirm-then-`profile.delete` flow. */
  onDeleteProfile: (profile: AppProfileView) => void
}

function formatExpiry(expireIn: number | undefined): string {
  if (!expireIn || !Number.isFinite(expireIn)) return '链接有时效，过期后请重新生成。'
  if (expireIn < 120) return `链接约 ${Math.max(1, Math.round(expireIn))} 秒内有效。`
  return `链接约 ${Math.ceil(expireIn / 60)} 分钟内有效。`
}

export function Setup(props: SetupProps): JSX.Element {
  const { profileStatus, tab, onTab } = props
  const state = profileStatus?.state ?? 'disconnected'
  return (
    <div class="stack">
      <section class="hero">
        <h1 class="hero-title">{props.adding ? '添加飞书应用' : '连接飞书'}</h1>
        <p class="hero-lead">
          把 Feishu / Lark 消息接到一个 Orca Bot 聊天。App Secret 只写入系统密钥库，不会出现在面板里。
        </p>
      </section>

      <div class="steps">
        <article class="step-card">
          <span class="step-index">1</span>
          <h3>创建应用</h3>
          <p>扫码一键创建，或在开放平台手动创建企业自建应用。</p>
        </article>
        <article class="step-card">
          <span class="step-index">2</span>
          <h3>保存密钥</h3>
          <p>App Secret 只进入系统密钥库；密钥不可用时拒绝保存。</p>
        </article>
        <article class="step-card">
          <span class="step-index">3</span>
          <h3>选择 Bot</h3>
          <p>授权完成后选择 Orca Bot，并设置回复等待与访问控制。</p>
        </article>
      </div>

      <Card
        title="接入方式"
        description="推荐扫码一键授权；平台限制或已有应用时可手动填写。"
        actions={
          <StatusPill tone={CONNECTION_TONE[state]} dot>
            {CONNECTION_LABEL[state]}
          </StatusPill>
        }
      >
        <div class="subtabs" role="tablist" aria-label="接入方式">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'qr'}
            class={`subtab ${tab === 'qr' ? 'is-active' : ''}`}
            onClick={() => onTab('qr')}
          >
            一键授权（推荐）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'manual'}
            class={`subtab ${tab === 'manual' ? 'is-active' : ''}`}
            onClick={() => onTab('manual')}
          >
            手动填写
          </button>
        </div>

        {tab === 'qr' ? <QrForm {...props} /> : <ManualForm {...props} />}
      </Card>

      <Card
        title="应用管理"
        description="删除这个尚未完成配置的应用，不会影响其它应用。"
      >
        <div class="actions">
          <button
            type="button"
            class="btn btn-sm"
            disabled={props.busy || props.profiles.length <= 1}
            onClick={() => props.onDeleteProfile(props.config)}
          >
            删除此应用
          </button>
          <span class="field-hint">
            {props.profiles.length <= 1
              ? '至少保留一个应用；请先添加新应用再删除这个。'
              : '会清理该应用的密钥、会话映射、拒绝记录与临时文件。'}
          </span>
        </div>
      </Card>

      <p class="footnote">
        只处理文本消息；长回复按 4000 字符分段；卸载插件会删除保存的密钥与映射。
      </p>
    </div>
  )
}

function QrForm({
  qrDomain,
  onQrDomain,
  qr,
  busy,
  canOpenExternal,
  onStartQr,
  onCancelQr,
  onOpenAuthUrl
}: SetupProps): JSX.Element {
  const session = qr.session
  return (
    <div class="stack-sm">
      <p class="body-text">
        扫码后会在你的飞书租户里创建一个应用，并尝试预填所需权限与事件。App Secret
        只写入系统密钥库，扫码人的 open_id 会自动加入 DM 白名单。
      </p>

      <div class="inline-controls">
        <Field label="开放平台" hint="扫码创建到哪个开放平台。">
          <div class="select-wrap">
            <select
              class="select"
              value={qrDomain}
              disabled={busy || session !== null}
              onChange={(event) =>
                onQrDomain(event.currentTarget.value === 'lark' ? 'lark' : 'feishu')
              }
            >
              <option value="feishu">{DOMAIN_LABEL.feishu}</option>
              <option value="lark">{DOMAIN_LABEL.lark}</option>
            </select>
            <Chevron />
          </div>
        </Field>
        <div class="inline-action">
          <button type="button" class="btn btn-primary" disabled={busy} onClick={onStartQr}>
            {qr.busy ? '正在生成…' : '生成授权链接'}
          </button>
          <StatusPill tone={QR_STATUS_TONE[qr.status]}>{QR_STATUS_LABEL[qr.status]}</StatusPill>
        </div>
      </div>

      {qr.error ? <Alert>{qr.error}</Alert> : null}

      {session ? (
        <div class="qr-card">
          {session.qrDataUri ? (
            <img
              class="qr-img"
              src={session.qrDataUri}
              width={260}
              height={260}
              alt="飞书授权二维码"
            />
          ) : (
            <p class="qr-fallback">二维码渲染失败，请使用下方的授权链接。</p>
          )}
          <p class="qr-caption">用手机飞书扫描二维码，并在手机上确认授权</p>
          <p class="qr-expiry">{formatExpiry(session.expireIn)}</p>
          <div class="actions">
            {canOpenExternal ? (
              <button
                type="button"
                class="btn btn-primary"
                onClick={() => onOpenAuthUrl(session.authUrl)}
              >
                在浏览器打开授权页
              </button>
            ) : null}
            <button type="button" class="btn" onClick={onCancelQr} disabled={qr.busy}>
              取消授权
            </button>
          </div>
          <div class="url-block">
            <span class="field-label">授权链接</span>
            <textarea
              class="url-box"
              readOnly
              rows={3}
              value={session.authUrl}
              onFocus={(event) => event.currentTarget.select()}
            />
            <span class="field-hint">链接包含一次性授权码，可选中复制；不要分享给他人。</span>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function ManualForm({
  config,
  draft,
  onDraftChange,
  busy,
  secretBusy,
  secretInput,
  onSecretInput,
  error,
  onSaveSecret,
  onClearSecret,
  onSaveAndEnter
}: SetupProps): JSX.Element {
  const canEnter = draft.appId.trim() !== '' && config.hasSecret && !busy
  return (
    <div class="stack-sm">
      <p class="body-text">
        在开放平台创建企业自建应用，启用机器人并发布后，把 App ID 与 App Secret 填到这里。
        App Secret 只写入系统密钥库，面板不会读回它。
      </p>

      <Field label="App ID" htmlFor="setup-app-id" hint="形如 cli_xxxxxxxxxxxxxxxx。">
        <input
          id="setup-app-id"
          class="input"
          value={draft.appId}
          placeholder="cli_xxxxxxxxxxxxxxxx"
          autocomplete="off"
          spellcheck={false}
          onInput={(event) => onDraftChange({ appId: event.currentTarget.value })}
        />
      </Field>

      <Field
        label="App Secret"
        htmlFor="setup-app-secret"
        hint={config.hasSecret ? '密钥已保存；留空则保持不变。' : '保存后只写入系统密钥库。'}
      >
        <input
          id="setup-app-secret"
          class="input"
          type="password"
          value={secretInput}
          placeholder={config.hasSecret ? '已保存（不显示）' : '未保存'}
          autocomplete="new-password"
          onInput={(event) => onSecretInput(event.currentTarget.value)}
        />
      </Field>

      <Field label="开放平台" hint="所选平台会随配置一起保存。">
        <div class="select-wrap">
          <select
            class="select"
            value={draft.domain}
            onChange={(event) =>
              onDraftChange({ domain: event.currentTarget.value === 'lark' ? 'lark' : 'feishu' })
            }
          >
            <option value="feishu">{DOMAIN_LABEL.feishu}</option>
            <option value="lark">{DOMAIN_LABEL.lark}</option>
          </select>
          <Chevron />
        </div>
      </Field>

      {error ? <Alert>{error}</Alert> : null}

      <div class="actions">
        <button
          type="button"
          class="btn"
          disabled={busy || secretBusy || secretInput.trim() === ''}
          onClick={onSaveSecret}
        >
          保存密钥
        </button>
        <button
          type="button"
          class="btn"
          disabled={busy || secretBusy || !config.hasSecret}
          onClick={onClearSecret}
        >
          清除密钥
        </button>
        <span class={`secret-status ${config.hasSecret ? 'is-saved' : ''}`}>
          {config.hasSecret ? '密钥：已保存' : '密钥：未保存'}
        </span>
      </div>

      <div class="actions">
        <button type="button" class="btn btn-primary" disabled={!canEnter} onClick={onSaveAndEnter}>
          保存并进入设置
        </button>
        <span class="field-hint">
          {draft.appId.trim() === ''
            ? '先填写 App ID。'
            : config.hasSecret
              ? '保存当前配置后进入设置页。'
              : '先保存 App Secret。'}
        </span>
      </div>
    </div>
  )
}
