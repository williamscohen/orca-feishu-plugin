/** @jsxImportSource preact */
import type { JSX } from 'preact'
import { AccessTab } from './access-tab'
import { copyText } from './clipboard'
import { Avatar, BrandMark, SwitchButton } from './components'
import type { AutosaveStatus, ConsoleProps, ConsoleTab } from './console-props'
import { systemCaState, trustSummary } from './format'
import { Icon } from './icons'
import { LogsTab } from './logs-tab'
import { OverviewTab } from './overview-tab'
import { RoutingTab } from './routing-tab'
import { SessionsTab } from './sessions-tab'
import { profileLabel } from './state'

export type SettingsTab = ConsoleTab

const CONNECTION_KEYS: Record<string, string> = {
  connected: 'connConnected',
  connecting: 'connConnecting',
  disconnected: 'connDisconnected',
  error: 'connError'
}

const AUTOSAVE_KEYS: Record<AutosaveStatus, string> = {
  ready: 'autosaveReady',
  saving: 'autosaveSaving',
  saved: 'autosaveSaved',
  dirty: 'autosaveDirty',
  error: 'autosaveError'
}

const TABS: readonly [ConsoleTab, string][] = [
  ['overview', 'tabOverview'],
  ['routing', 'tabRouting'],
  ['access', 'tabAccess'],
  ['sessions', 'tabBindings'],
  ['logs', 'tabLogs']
]

export function Console(props: ConsoleProps): JSX.Element {
  const { tr, config, draft, profiles, profileStatus, status, tab } = props
  const state = profileStatus?.state ?? 'disconnected'
  const connected = state === 'connected' || state === 'connecting'
  const missingCredentials = !config.appId.trim() || !config.hasSecret
  const appId = config.appId || draft.appId
  const trust = trustSummary(profileStatus, status?.systemCa, config)
  const caState = systemCaState(status?.systemCa)
  const caLabel =
    caState === 'ready'
      ? tr('trustTlsReady')
      : caState === 'not-ready'
        ? tr('trustTlsNotReady')
        : tr('trustTlsUnknown')
  const caTip =
    caState === 'ready'
      ? tr('trustTlsReadyTip', { system: trust.caSystem, total: trust.caTotal })
      : caState === 'not-ready'
        ? tr('trustTlsNotReadyTip')
        : tr('trustTlsUnknownTip')
  const displayName = profileLabel(config)
  const avatarName = profileStatus?.botDisplayName || displayName

  const copyAppId = async (): Promise<void> => {
    if (!appId) return
    const ok = await copyText(appId)
    props.notify(ok ? tr('copySuccess') : tr('copyFailed'), ok ? 'success' : 'danger')
  }

  return (
    <div class={`console-shell layout-${props.layout}`}>
      <div class="proto-bar" role="region" aria-label="Console controls">
        <div class="proto-group">
          <div class="proto-seg" role="group" aria-label={tr('protoLayoutLabel')}>
            {(['desktop', 'sidebar'] as const).map((layout) => (
              <button
                key={layout}
                type="button"
                class={`proto-seg-btn${props.layout === layout ? ' is-active' : ''}`}
                aria-pressed={props.layout === layout ? 'true' : 'false'}
                onClick={() => props.onLayout(layout)}
              >
                {layout === 'desktop' ? tr('layoutDesktop') : tr('layoutSidebar')}
              </button>
            ))}
          </div>
          <div class="proto-seg" role="group" aria-label={tr('protoThemeLabel')}>
            {(['auto', 'light', 'dark'] as const).map((theme) => (
              <button
                key={theme}
                type="button"
                class={`proto-seg-btn${props.theme === theme ? ' is-active' : ''}`}
                aria-pressed={props.theme === theme ? 'true' : 'false'}
                onClick={() => props.onTheme(theme)}
              >
                {theme === 'auto'
                  ? tr('themeAuto')
                  : theme === 'light'
                    ? tr('themeLight')
                    : tr('themeDark')}
              </button>
            ))}
          </div>
          <button
            type="button"
            class="proto-lang-btn"
            title={tr('langSwitchTitle')}
            onClick={props.onToggleLanguage}
          >
            {tr('langSwitch')}
          </button>
        </div>
        <div class="proto-right">
          <span
            class={`autosave-pill is-${props.autosaveStatus}`}
            role="status"
            aria-live="polite"
          >
            <span class="autosave-dot" />
            <span>{tr(AUTOSAVE_KEYS[props.autosaveStatus])}</span>
          </span>
        </div>
      </div>

      <div class="console-window">
        <div class="narrow-topbar">
          <div class="narrow-app-pills" role="group" aria-label={tr('appSwitcherAria')}>
            {profiles.length === 0 ? (
              <span class="setting-hint">{tr('railAppsEmpty')}</span>
            ) : (
              profiles.map((app) => {
                const appStatus = props.statusFor(app.id)
                const appState = appStatus?.state ?? 'disconnected'
                const appConnected = appState === 'connected' || appState === 'connecting'
                const selected = app.id === config.id
                const label = profileLabel(app)
                return (
                  <button
                    key={app.id}
                    type="button"
                    class={`narrow-app-chip${selected ? ' is-selected' : ''}`}
                    aria-current={selected ? 'true' : undefined}
                    disabled={props.busyAny}
                    onClick={() => props.onSwitchProfile(app.id)}
                  >
                    <Avatar
                      name={label}
                      dataUri={props.avatarFor(app)}
                      size="sm"
                      status={appConnected ? 'connected' : 'idle'}
                      alt={tr('avatarAlt', { name: label })}
                    />
                    <span>{label}</span>
                  </button>
                )
              })
            )}
          </div>
          <div class="narrow-actions">
            <SwitchButton
              checked={draft.enabled}
              disabled={props.busyAny}
              label={tr('enableApp')}
              title={tr('enableApp')}
              onChange={(checked) => props.onAutoSave({ enabled: checked })}
            />
            <button
              type="button"
              class="btn btn-icon"
              title={missingCredentials ? tr('missingCredentialsHint') : tr('reconnect')}
              aria-label={tr('reconnect')}
              disabled={props.busyAny || missingCredentials}
              onClick={props.onConnect}
            >
              <Icon name="refresh" />
            </button>
            <button
              type="button"
              class="btn btn-icon"
              title={tr('addApp')}
              aria-label={tr('addApp')}
              disabled={props.busyAny}
              onClick={props.onAddApp}
            >
              <Icon name="plus" />
            </button>
          </div>
        </div>

        <div class="console-main">
          <aside class="rail">
            <div class="brand-row">
              <span class="brand-badge">
                <BrandMark />
              </span>
              <div class="brand-text">
                <div class="brand-title">{tr('brandTitle')}</div>
                <div class="brand-sub">{tr('brandSub')}</div>
              </div>
            </div>
            <div class="rail-section-label">
              {tr('railApps', { count: profiles.length })}
            </div>
            <div class="rail-list">
              {profiles.length === 0 ? (
                <p class="field-hint rail-empty">{tr('railAppsEmpty')}</p>
              ) : (
                profiles.map((app) => {
                  const appStatus = props.statusFor(app.id)
                  const appState = appStatus?.state ?? 'disconnected'
                  const appConnected = appState === 'connected' || appState === 'connecting'
                  const selected = app.id === config.id
                  const label = profileLabel(app)
                  const stateText = !app.appId.trim()
                    ? tr('appUnconfigured')
                    : !app.enabled
                      ? tr('appStopped')
                      : tr(CONNECTION_KEYS[appState] ?? 'connDisconnected')
                  return (
                    <div
                      key={app.id}
                      class={`app-item${selected ? ' is-selected' : ''}`}
                    >
                      <button
                        type="button"
                        class="app-select-btn"
                        title={label}
                        aria-current={selected ? 'true' : undefined}
                        disabled={props.busyAny}
                        onClick={() => props.onSwitchProfile(app.id)}
                      >
                        <Avatar
                          name={label}
                          dataUri={props.avatarFor(app)}
                          status={appConnected ? 'connected' : 'idle'}
                          alt={tr('avatarAlt', { name: label })}
                        />
                        <span class="app-meta">
                          <span class="app-name">{label}</span>
                          <span class="app-sub">
                            {app.botName || tr('botFallback')} · {stateText}
                          </span>
                        </span>
                      </button>
                      <SwitchButton
                        checked={app.enabled}
                        disabled={props.busyAny}
                        label={label}
                        title={tr('enableApp')}
                        onChange={(checked) => props.onToggleProfileEnabled(app, checked)}
                      />
                    </div>
                  )
                })
              )}
            </div>
            <div class="rail-foot">
              <button
                type="button"
                class="btn rail-add-btn"
                disabled={props.busyAny}
                onClick={props.onAddApp}
              >
                <Icon name="plus" size={13} />
                <span>{tr('addApp')}</span>
              </button>
              {props.removableBlankCount > 0 ? (
                <button
                  type="button"
                  class="btn btn-sm rail-cleanup-btn"
                  disabled={props.busyAny}
                  onClick={props.onCleanupBlank}
                >
                  {tr('cleanupBlank', { count: props.removableBlankCount })}
                </button>
              ) : null}
            </div>
          </aside>

          <main class="workspace">
            <div class="detail-head">
              <div class="identity-left">
                <Avatar
                  name={avatarName}
                  dataUri={props.avatarFor(config)}
                  size="lg"
                  status={connected ? 'connected' : 'idle'}
                  alt={tr('avatarAlt', { name: avatarName })}
                />
                <div class="identity-text">
                  <div class="identity-title-row">
                    <h2 class="identity-name">{displayName}</h2>
                    <span class={`state-text${connected && draft.enabled ? '' : ' is-stopped'}`}>
                      {connected && draft.enabled ? '●' : '○'}{' '}
                      {!draft.enabled
                        ? tr('appStopped')
                        : tr(CONNECTION_KEYS[state] ?? 'connDisconnected')}
                    </span>
                    <span class="bot-target-chip">
                      {tr('botChip', {
                        bot: draft.botName || profileStatus?.botDisplayName || tr('botFallback')
                      })}
                    </span>
                  </div>
                  <div class="identity-sub">
                    <span>
                      {config.domain === 'lark' ? tr('domainLark') : tr('domainFeishu')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      class="copy-id-btn"
                      title={tr('copyAppId')}
                      disabled={!appId}
                      onClick={() => void copyAppId()}
                    >
                      {appId || tr('appUnconfigured')}
                    </button>
                  </div>
                </div>
              </div>
              <div class="head-right-btns">
                <button
                  type="button"
                  class="btn btn-icon"
                  title={tr('refreshAvatarTitle')}
                  aria-label={tr('refreshAvatar')}
                  disabled={props.busyAny || props.avatarBusy}
                  onClick={() => props.onRefreshAvatar(config.id)}
                >
                  <Icon name="spark" />
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  title={missingCredentials ? tr('missingCredentialsHint') : tr('reconnect')}
                  disabled={props.busyAny || missingCredentials}
                  onClick={props.onConnect}
                >
                  <Icon name="refresh" size={13} />
                  <span>{tr('reconnect')}</span>
                </button>
              </div>
            </div>

            <div class="trust-strip">
              <button
                type="button"
                class="trust-pill is-green"
                title={tr('trustCapsTip')}
                onClick={() => props.notify(tr('trustCapsTip'), 'info')}
              >
                <Icon name="shield" size={12} />
                <span>{tr('trustCaps')}</span>
              </button>
              <button
                type="button"
                class={`trust-pill${
                  caState === 'ready' ? ' is-green' : caState === 'not-ready' ? ' is-amber' : ''
                }`}
                title={caTip}
                onClick={() => props.notify(caTip, 'info')}
              >
                <Icon name="lock" size={12} />
                <span>{caLabel}</span>
              </button>
              <button
                type="button"
                class="trust-pill"
                title={tr('trustDenyTip', {
                  dm: trust.dmCount,
                  group: trust.groupCount
                })}
                onClick={() => props.onTab('access')}
              >
                <span>{tr('trustDeny')}</span>
              </button>
              <button
                type="button"
                class={`trust-pill${trust.pendingCount > 0 ? ' is-amber' : ''}`}
                title={
                  trust.pendingCount > 0
                    ? tr('trustPendingTip', { count: trust.pendingCount })
                    : tr('trustPendingZeroTip')
                }
                onClick={() => props.onTab('overview')}
              >
                <span>
                  {trust.pendingCount > 0
                    ? tr('trustPending', { count: trust.pendingCount })
                    : tr('trustPendingZero')}
                </span>
              </button>
            </div>

            <nav class="tabs-bar" role="tablist" aria-label={tr('tabsAria')}>
              {TABS.map(([id, key]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id ? 'true' : 'false'}
                  class={`tab-btn${tab === id ? ' is-active' : ''}`}
                  onClick={() => props.onTab(id)}
                >
                  {tr(key)}
                </button>
              ))}
            </nav>

            <div class={`tab-body${props.textDirty ? ' has-floating-bar' : ''}`}>
              {tab === 'overview' ? <OverviewTab {...props} /> : null}
              {tab === 'routing' ? <RoutingTab {...props} /> : null}
              {tab === 'access' ? <AccessTab {...props} /> : null}
              {tab === 'sessions' ? <SessionsTab {...props} /> : null}
              {tab === 'logs' ? <LogsTab {...props} /> : null}
              <p class="footnote">{tr('routingFootnote')}</p>
            </div>

            {props.textDirty ? (
              <div class="floating-savebar" role="region" aria-label={tr('modalLeaveTitle')}>
                <span class="savebar-label">
                  {tr('saveBarLabel', { count: props.textDirtyGroups })}
                </span>
                <div class="savebar-actions">
                  <button
                    type="button"
                    class="btn btn-sm"
                    disabled={props.busyAny}
                    onClick={props.onRevertText}
                  >
                    {tr('revert')}
                  </button>
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    disabled={props.busyAny}
                    onClick={() => void props.onSaveText()}
                  >
                    {props.savingText ? tr('autosaveSaving') : tr('saveChanges')}
                  </button>
                </div>
              </div>
            ) : null}
          </main>
        </div>
      </div>
    </div>
  )
}
