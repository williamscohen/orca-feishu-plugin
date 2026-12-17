/** @jsxImportSource preact */
import type { JSX } from 'preact'
import type { AppProfileView, ProfileStatusView, QrDomain } from '../protocol'
import { Alert, Card, Chevron, Field, StatusPill } from './components'
import type { Translate } from './i18n'
import {
  CONNECTION_TONE,
  QR_STATUS_TONE,
  type DraftConfig,
  type QrState,
  type QrViewStatus
} from './state'

export type SetupTab = 'qr' | 'manual'

export interface SetupProps {
  tr: Translate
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

const QR_STATUS_KEYS: Record<QrViewStatus, string> = {
  idle: 'qrIdle',
  polling: 'qrPolling',
  success: 'qrSuccess',
  error: 'qrError',
  cancelled: 'qrCancelled'
}

function formatExpiry(expireIn: number | undefined, tr: Translate): string {
  if (!expireIn || !Number.isFinite(expireIn)) return tr('setupQrExpiryGeneric')
  if (expireIn < 120) return tr('setupQrExpirySeconds', { n: Math.max(1, Math.round(expireIn)) })
  return tr('setupQrExpiryMinutes', { n: Math.ceil(expireIn / 60) })
}

export function Setup(props: SetupProps): JSX.Element {
  const { tr, profileStatus, tab, onTab } = props
  const state = profileStatus?.state ?? 'disconnected'
  return (
    <div class="stack setup-stack">
      <section class="hero">
        <h1 class="hero-title">{props.adding ? tr('setupHeroAdd') : tr('setupHeroConnect')}</h1>
        <p class="hero-lead">{tr('setupHeroLead')}</p>
      </section>

      <div class="steps">
        <article class="step-card">
          <span class="step-index">1</span>
          <h3>{tr('setupStep1Title')}</h3>
          <p>{tr('setupStep1Desc')}</p>
        </article>
        <article class="step-card">
          <span class="step-index">2</span>
          <h3>{tr('setupStep2Title')}</h3>
          <p>{tr('setupStep2Desc')}</p>
        </article>
        <article class="step-card">
          <span class="step-index">3</span>
          <h3>{tr('setupStep3Title')}</h3>
          <p>{tr('setupStep3Desc')}</p>
        </article>
      </div>

      <Card
        title={tr('setupMethodTitle')}
        description={tr('setupMethodDesc')}
        actions={
          <StatusPill tone={CONNECTION_TONE[state]} dot>
            {tr(
              state === 'connected'
                ? 'connConnected'
                : state === 'connecting'
                  ? 'connConnecting'
                  : state === 'error'
                    ? 'connError'
                    : 'connDisconnected'
            )}
          </StatusPill>
        }
      >
        <div class="subtabs" role="tablist" aria-label={tr('setupMethodTitle')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'qr'}
            class={`subtab ${tab === 'qr' ? 'is-active' : ''}`}
            onClick={() => onTab('qr')}
          >
            {tr('setupQrTab')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'manual'}
            class={`subtab ${tab === 'manual' ? 'is-active' : ''}`}
            onClick={() => onTab('manual')}
          >
            {tr('setupManualTab')}
          </button>
        </div>

        {tab === 'qr' ? <QrForm {...props} /> : <ManualForm {...props} />}
      </Card>

      <Card title={tr('setupManageTitle')} description={tr('setupManageDesc')}>
        <div class="actions">
          <button
            type="button"
            class="btn btn-sm"
            disabled={props.busy || props.profiles.length <= 1}
            onClick={() => props.onDeleteProfile(props.config)}
          >
            {tr('setupDelete')}
          </button>
          <span class="field-hint">
            {props.profiles.length <= 1 ? tr('setupDeleteLast') : tr('setupDeleteHint')}
          </span>
        </div>
      </Card>

      <p class="footnote">{tr('setupFootnote')}</p>
    </div>
  )
}

function QrForm({
  tr,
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
      <p class="body-text">{tr('setupQrIntro')}</p>

      <div class="inline-controls">
        <Field label={tr('setupDomainLabel')} hint={tr('setupDomainHint')}>
          <div class="select-wrap">
            <select
              class="select"
              value={qrDomain}
              disabled={busy || session !== null}
              onChange={(event) =>
                onQrDomain(event.currentTarget.value === 'lark' ? 'lark' : 'feishu')
              }
            >
              <option value="feishu">{tr('domainFeishu')}</option>
              <option value="lark">{tr('domainLark')}</option>
            </select>
            <Chevron />
          </div>
        </Field>
        <div class="inline-action">
          <button type="button" class="btn btn-primary" disabled={busy} onClick={onStartQr}>
            {qr.busy ? tr('setupGenerating') : tr('setupGenerate')}
          </button>
          <StatusPill tone={QR_STATUS_TONE[qr.status]}>
            {tr(QR_STATUS_KEYS[qr.status])}
          </StatusPill>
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
              alt={tr('qrImageAlt')}
            />
          ) : (
            <p class="qr-fallback">{tr('setupQrFallback')}</p>
          )}
          <p class="qr-caption">{tr('setupQrCaption')}</p>
          <p class="qr-expiry">{formatExpiry(session.expireIn, tr)}</p>
          <div class="actions">
            {canOpenExternal ? (
              <button
                type="button"
                class="btn btn-primary"
                onClick={() => onOpenAuthUrl(session.authUrl)}
              >
                {tr('setupOpenBrowser')}
              </button>
            ) : null}
            <button type="button" class="btn" onClick={onCancelQr} disabled={qr.busy}>
              {tr('setupCancelAuth')}
            </button>
          </div>
          <div class="url-block">
            <span class="field-label">{tr('setupAuthLink')}</span>
            <textarea
              class="url-box"
              readOnly
              rows={3}
              value={session.authUrl}
              onFocus={(event) => event.currentTarget.select()}
            />
            <span class="field-hint">{tr('setupAuthLinkHint')}</span>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function ManualForm({
  tr,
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
      <p class="body-text">{tr('setupManualIntro')}</p>

      <Field label={tr('setupAppIdLabel')} htmlFor="setup-app-id" hint={tr('setupAppIdHint')}>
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
        label={tr('setupSecretLabel')}
        htmlFor="setup-app-secret"
        hint={config.hasSecret ? tr('setupSecretHintSaved') : tr('setupSecretHintNew')}
      >
        <input
          id="setup-app-secret"
          class="input"
          type="password"
          value={secretInput}
          placeholder={
            config.hasSecret
              ? tr('setupSecretPlaceholderSaved')
              : tr('setupSecretPlaceholderNew')
          }
          autocomplete="new-password"
          onInput={(event) => onSecretInput(event.currentTarget.value)}
        />
      </Field>

      <Field label={tr('setupDomainLabel')} hint={tr('setupDomainSaveHint')}>
        <div class="select-wrap">
          <select
            class="select"
            value={draft.domain}
            onChange={(event) =>
              onDraftChange({ domain: event.currentTarget.value === 'lark' ? 'lark' : 'feishu' })
            }
          >
            <option value="feishu">{tr('domainFeishu')}</option>
            <option value="lark">{tr('domainLark')}</option>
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
          {tr('setupSaveSecret')}
        </button>
        <button
          type="button"
          class="btn"
          disabled={busy || secretBusy || !config.hasSecret}
          onClick={onClearSecret}
        >
          {tr('setupClearSecret')}
        </button>
        <span class={`secret-status ${config.hasSecret ? 'is-saved' : ''}`}>
          {config.hasSecret ? tr('setupSecretSavedStatus') : tr('setupSecretMissingStatus')}
        </span>
      </div>

      <div class="actions">
        <button type="button" class="btn btn-primary" disabled={!canEnter} onClick={onSaveAndEnter}>
          {tr('setupSaveEnter')}
        </button>
        <span class="field-hint">
          {draft.appId.trim() === ''
            ? tr('setupNeedAppId')
            : config.hasSecret
              ? tr('setupCanEnter')
              : tr('setupNeedSecret')}
        </span>
      </div>
    </div>
  )
}
