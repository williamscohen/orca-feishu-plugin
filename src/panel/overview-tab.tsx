/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import type { TaskStatus, UpdateCheckResult } from '../protocol'
import { describeError, openReleaseUrl, request } from './api'
import { copyText } from './clipboard'
import { Alert, Switch } from './components'
import type { ConsoleProps } from './console-props'
import { formatDuration, formatLocalTime, formatRelativeTime, metricCount } from './format'
import { Icon } from './icons'
import { INSTALLED_PLUGIN_VERSION, isSafeReleaseUrl, RequestGeneration } from './state'
import { DangerZone } from './tabs-shared'

function formatReleaseDate(iso: string | undefined): string | null {
  if (typeof iso !== 'string') return null
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso)
  return match ? match[1] : null
}

const MODE_LABEL_KEYS: Record<string, string> = {
  smart: 'modeSmart',
  compact: 'modeCompact',
  expanded: 'modeExpanded',
  classic: 'modeClassic'
}

function taskStatusLabel(status: TaskStatus, tr: ConsoleProps['tr']): string {
  switch (status) {
    case 'running':
      return tr('taskRunning')
    case 'done':
      return tr('taskDone')
    case 'error':
      return tr('taskError')
    case 'timeout':
      return tr('taskTimeout')
    case 'cancelled':
      return tr('taskCancelled')
    default:
      return tr('noValue')
  }
}

function taskStatusBadge(status: TaskStatus): string {
  switch (status) {
    case 'running':
      return 'badge-primary'
    case 'done':
      return 'badge-green'
    case 'error':
      return 'badge-danger'
    case 'timeout':
    case 'cancelled':
      return 'badge-amber'
    default:
      return ''
  }
}

function scopeLabel(scope: string, tr: ConsoleProps['tr']): string {
  if (scope === 'dm') return tr('scopeDm')
  if (scope === 'group') return tr('scopeGroup')
  if (scope === 'topic') return tr('scopeTopic')
  return scope || tr('noValue')
}

function authMethodLabel(props: ConsoleProps): string {
  switch (props.authMethod) {
    case 'qr':
      return props.tr('authMethodQr')
    case 'manual':
      return props.tr('authMethodManual')
    case 'configured':
      return props.tr('authMethodSet')
    default:
      return props.config.hasSecret ? props.tr('authMethodSet') : props.tr('authMethodUnset')
  }
}

export function OverviewTab(props: ConsoleProps): JSX.Element {
  const { tr, draft, profileStatus, config, notify, onTab } = props
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [fileError, setFileError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [updateChecking, setUpdateChecking] = useState(false)
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [releaseOpenFallback, setReleaseOpenFallback] = useState(false)
  const hasCheckedUpdateRef = useRef(false)
  const updateGate = useRef(new RequestGeneration()).current
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      updateGate.invalidate()
    }
  }, [updateGate])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

  const checkForUpdates = async (): Promise<void> => {
    const seq = updateGate.next()
    const force = hasCheckedUpdateRef.current
    hasCheckedUpdateRef.current = true
    setUpdateChecking(true)
    setUpdateError(null)
    setReleaseOpenFallback(false)
    try {
      const result = await request('update.check', { force })
      if (!mountedRef.current || !updateGate.isCurrent(seq)) return
      if (!result.ok) {
        setUpdateResult(result.currentVersion ? result : null)
        setUpdateError(result.error ?? tr('updateCheckFailed'))
        return
      }
      setUpdateResult(result)
      setUpdateError(null)
    } catch (failure) {
      if (!mountedRef.current || !updateGate.isCurrent(seq)) return
      setUpdateResult(null)
      setUpdateError(describeError(failure, tr('updateCheckFailed')))
    } finally {
      if (mountedRef.current && updateGate.isCurrent(seq)) {
        setUpdateChecking(false)
      }
    }
  }

  const currentVersion = updateResult?.currentVersion || INSTALLED_PLUGIN_VERSION
  const safeReleaseUrl =
    updateResult?.releaseUrl && isSafeReleaseUrl(updateResult.releaseUrl)
      ? updateResult.releaseUrl.trim()
      : null
  const releaseDate = formatReleaseDate(updateResult?.publishedAt)

  const handleViewRelease = async (): Promise<void> => {
    if (!safeReleaseUrl) return
    const opened = await openReleaseUrl(safeReleaseUrl)
    if (!mountedRef.current) return
    if (!opened) {
      setReleaseOpenFallback(true)
      const copied = await copyText(safeReleaseUrl)
      if (!mountedRef.current) return
      notify(
        copied ? tr('updateOpenFallbackCopied') : tr('updateOpenFallbackManual'),
        'info'
      )
    }
  }

  const handleCopyReleaseLink = async (): Promise<void> => {
    if (!safeReleaseUrl) return
    const copied = await copyText(safeReleaseUrl)
    if (!mountedRef.current) return
    notify(copied ? tr('updateLinkCopied') : tr('copyFailed'), copied ? 'success' : 'danger')
  }

  const state = profileStatus?.state ?? 'disconnected'
  const metrics = profileStatus?.metrics
  const messagesToday = metricCount(metrics?.messagesToday)
  const activeBindings = metricCount(metrics?.activeBindings)
  const activeCount = metricCount(metrics?.activeCount)
  const recoveredRuns = metricCount(profileStatus?.recoveredRuns) ?? 0
  const refusedCount = metricCount(metrics?.refusedCount) ?? 0
  const pendingCount = metricCount(profileStatus?.pendingItemsCount) ?? 0
  const tasks = profileStatus?.recentTasks ?? []
  const modeKey = MODE_LABEL_KEYS[draft.replyCardMode] ?? 'modeSmart'

  const copyCommand = async (command: string): Promise<void> => {
    const ok = await copyText(command)
    notify(ok ? tr('copiedCmd', { cmd: command }) : tr('copyFailed'), ok ? 'success' : 'danger')
  }

  const msgsSub = !draft.enabled
    ? tr('kpiMsgsSubStopped')
    : state !== 'connected'
      ? tr('kpiMsgsSubOff')
      : tr('kpiMsgsSubOn')

  const commandChips = (
    <div class="cmd-chips">
      {['/help', '/bots', '/items', '/answer', '/new', '/status', '/pair', '/stop', '/usage'].map((command) => (
        <button
          key={command}
          type="button"
          class="cmd-chip"
          title={command}
          onClick={() => void copyCommand(command)}
        >
          {command}
        </button>
      ))}
    </div>
  )

  return (
    <>
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">{tr('kpiMsgs')}</div>
          <div class="kpi-value">{messagesToday ?? '—'}</div>
          <div class={`kpi-sub${draft.enabled && state === 'connected' && messagesToday !== undefined ? ' is-up' : ''}`}>
            {msgsSub}
          </div>
        </div>
        <button
          type="button"
          class="kpi-card is-clickable"
          onClick={() => onTab('sessions')}
          title={tr('tabBindings')}
        >
          <div class="kpi-label">{tr('kpiSessions')}</div>
          <div class="kpi-value">{activeBindings ?? '—'}</div>
          <div class="kpi-sub">{tr('kpiSessionsSub')}</div>
        </button>
        <div class="kpi-card">
          <div class="kpi-label">{tr('kpiActive')}</div>
          <div class="kpi-value">{activeCount ?? '—'}</div>
          <div class={`kpi-sub${(activeCount ?? 0) > 0 || recoveredRuns > 0 ? ' is-up' : ''}`}>
            {(activeCount ?? 0) > 0
              ? recoveredRuns > 0
                ? tr('kpiActiveSubWithRecovered', { count: recoveredRuns })
                : tr('kpiActiveSub')
              : recoveredRuns > 0
                ? tr('kpiRecovered', { count: recoveredRuns })
                : '—'}
          </div>
        </div>
        <button
          type="button"
          class="kpi-card is-clickable"
          onClick={() => onTab('access')}
          title={tr('tabAccess')}
        >
          <div class="kpi-label">{tr('kpiBlocked')}</div>
          <div class="kpi-value">{metricCount(metrics?.refusedCount) ?? '—'}</div>
          <div class={`kpi-sub${refusedCount > 0 ? ' is-warn' : ''}`}>
            {refusedCount > 0 ? tr('kpiBlockedSub') : tr('kpiBlockedSubZero')}
          </div>
        </button>
      </div>

      {pendingCount > 0 ? (
        <div class="decision-banner">
          <div class="decision-left">
            <div class="decision-title">{tr('needsYouTitle')}</div>
            <div class="decision-meta">
              {draft.itemCardsEnabled
                ? tr('needsYouCount', { count: pendingCount })
                : tr('needsYouDisabled')}
            </div>
            {draft.itemCardsEnabled ? (
              <div class="setting-hint">{tr('needsYouHint')}</div>
            ) : null}
          </div>
          <button
            type="button"
            class="btn btn-sm"
            onClick={() => void copyCommand('/items')}
          >
            {tr('copyCmd', { cmd: '/items' })}
          </button>
        </div>
      ) : null}

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('overviewV1Title')}</h3>
            <p class="fb-card-desc">{tr('overviewV1Desc')}</p>
          </div>
          <span class="badge badge-primary mono">v1.0</span>
        </div>
        <ul class="v1-list">
          <li>{tr('overviewV1NeedsYou')}</li>
          <li>{tr('overviewV1StopUsage')}</li>
          <li>{tr('overviewV1ReadOnly')}</li>
          <li>{tr('overviewV1Tools')}</li>
        </ul>
      </section>

      <section class="fb-card update-card">
        <div class="update-row">
          <div class="update-info">
            <div class="update-title-line">
              <h3 class="fb-card-title">{tr('updateTitle')}</h3>
              <span class="badge mono">v{currentVersion}</span>
              {updateResult && updateResult.ok && !updateResult.hasUpdate && !updateChecking ? (
                <span class="badge badge-green">{tr('updateUpToDate')}</span>
              ) : null}
              {updateResult && updateResult.ok && updateResult.hasUpdate && !updateChecking ? (
                <span class="badge badge-primary">{tr('updateAvailableTitle')}</span>
              ) : null}
            </div>
            <p class="fb-card-desc">
              {updateResult && updateResult.ok && !updateResult.hasUpdate && !updateChecking
                ? tr('updateUpToDateMeta', {
                    version: currentVersion,
                    time: formatLocalTime(updateResult.checkedAt)
                  })
                : tr('updateDesc')}
            </p>
          </div>
          <button
            type="button"
            class="btn btn-sm"
            disabled={updateChecking}
            onClick={() => void checkForUpdates()}
          >
            <Icon name="refresh" size={13} />
            <span>{updateChecking ? tr('updateChecking') : tr('updateCheckBtn')}</span>
          </button>
        </div>

        {updateResult && updateResult.ok && updateResult.hasUpdate && updateResult.latestVersion ? (
          <div class="update-banner" role="status">
            <div class="update-banner-text">
              <div class="update-banner-title">
                {tr('updateAvailableRange', {
                  current: currentVersion,
                  latest: updateResult.latestVersion
                })}
              </div>
              {releaseDate ? (
                <div class="setting-hint">
                  {tr('updatePublishedAt', { date: releaseDate })}
                </div>
              ) : null}
            </div>
            {safeReleaseUrl ? (
              <div class="actions">
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  onClick={() => void handleViewRelease()}
                >
                  {tr('updateViewRelease')}
                </button>
                {releaseOpenFallback ? (
                  <button
                    type="button"
                    class="btn btn-sm"
                    onClick={() => void handleCopyReleaseLink()}
                  >
                    <Icon name="copy" size={13} />
                    <span>{tr('updateCopyLink')}</span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {updateError ? <Alert tone="warning">{updateError}</Alert> : null}
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('recentTasks')}</h3>
          </div>
          {tasks.length > 0 ? (
            <span class="badge badge-primary">
              {tr('recentTasksBadge', { mode: tr(modeKey) })}
            </span>
          ) : null}
        </div>

        {tasks.length === 0 ? (
          <div class="onboard-box">
            <div class="onboard-step">
              <span class="onboard-num">1</span>
              <div class="onboard-text">{tr('boardStep1')}</div>
            </div>
            <div class="onboard-step">
              <span class="onboard-num">2</span>
              <div class="onboard-text">
                <div>{tr('boardDesc')}</div>
                {commandChips}
              </div>
            </div>
            <div class="onboard-step">
              <span class="onboard-num">3</span>
              <div class="onboard-text">{tr('boardStep3')}</div>
            </div>
          </div>
        ) : (
          <>
            <div class="task-list">
              {tasks.map((task) => (
                <div class="task-row" key={task.id}>
                  <span class={`task-dot${task.status === 'running' ? ' is-running' : ''}`} />
                  <div class="task-main">
                    <div class="task-title">
                      {task.commandKind === 'message' ? tr('taskMessage') : task.commandKind}
                    </div>
                    <div class="task-meta">
                      {tr('taskMeta', {
                        time: formatRelativeTime(task.at, now, tr),
                        scope: scopeLabel(task.scope, tr),
                        bot: task.botName || tr('botFallback')
                      })}
                    </div>
                  </div>
                  <span class={`badge ${taskStatusBadge(task.status)}`}>
                    {taskStatusLabel(task.status, tr)}
                    {task.durationMs >= 0 && Number.isFinite(task.durationMs)
                      ? ` · ${formatDuration(task.durationMs)}`
                      : ''}
                  </span>
                </div>
              ))}
            </div>
            <div class="cmd-row">
              <span class="setting-hint">{tr('boardTitle')}</span>
              {commandChips}
            </div>
          </>
        )}
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('appSettingsTitle')}</h3>
            <p class="fb-card-desc">{tr('appSettingsDesc')}</p>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="overview-app-name">
            {tr('appNameLabel')}
          </label>
          <input
            id="overview-app-name"
            class="input"
            value={draft.name}
            placeholder={config.botName || 'Feishu App'}
            disabled={props.busy}
            autocomplete="off"
            onInput={(event) => props.onDraftChange({ name: event.currentTarget.value })}
            onChange={(event) => props.onAutoSave({ name: event.currentTarget.value })}
          />
          <p class="field-hint">{tr('appNameHint')}</p>
        </div>
        <div class="setting-group">
          <Switch
            checked={draft.enabled}
            onChange={(checked) => props.onAutoSave({ enabled: checked })}
            disabled={props.busy}
            label={tr('enableApp')}
            hint={tr('enableAppHint')}
          />
        </div>
      </section>

      <details class="fb-details">
        <summary class="fb-details-summary">
          <span class="fb-details-left">
            <span class="chevron" aria-hidden="true" />
            <span>{tr('credTitle')}</span>
          </span>
          <span class={`badge ${config.hasSecret ? 'badge-green' : 'badge-amber'}`}>
            {config.hasSecret ? tr('credBadgeSaved') : tr('credBadgeMissing')}
          </span>
        </summary>
        <div class="fb-details-body">
          <div class="kv-grid">
            <div class="kv-item">
              <div class="kv-label">{tr('appIdLabel')}</div>
              <div class="kv-val mono">{config.appId || draft.appId || tr('appUnconfigured')}</div>
            </div>
            <div class="kv-item">
              <div class="kv-label">{tr('secretLabel')}</div>
              <div class="kv-val mono">
                {config.hasSecret ? `•••••••••••• (${tr('secretSaved')})` : tr('secretMissing')}
              </div>
            </div>
            <div class="kv-item">
              <div class="kv-label">Orca Bot</div>
              <div class="kv-val">{draft.botName || tr('botFallback')}</div>
            </div>
            <div class="kv-item">
              <div class="kv-label">{tr('domainLabel')}</div>
              <div class="kv-val">
                {config.domain === 'lark' ? tr('domainLark') : tr('domainFeishu')}
              </div>
            </div>
            <div class="kv-item">
              <div class="kv-label">{tr('authMethodLabel')}</div>
              <div class="kv-val">{authMethodLabel(props)}</div>
            </div>
            <div class="kv-item">
              <div class="kv-label">{tr('replyTimeoutLabel')}</div>
              <div class="kv-val">{tr('minutes', { n: draft.replyTimeoutMinutes })}</div>
            </div>
          </div>
          <div class="actions">
            <button
              type="button"
              class="btn btn-sm"
              disabled={
                props.busyAny || !(state === 'connected' || state === 'connecting')
              }
              onClick={props.onDisconnect}
            >
              {tr('disconnect')}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              disabled={props.busyAny}
              onClick={props.onReauthorize}
            >
              {tr('credReauth')}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              disabled={props.busyAny}
              onClick={props.onManualSetup}
            >
              {tr('credManual')}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              disabled={props.busyAny}
              onClick={props.onExportBackup}
            >
              <Icon name="download" size={13} />
              {tr('credExport')}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              disabled={props.busyAny}
              aria-expanded={importOpen ? 'true' : 'false'}
              onClick={() => setImportOpen((open) => !open)}
            >
              <Icon name="upload" size={13} />
              {tr('credImport')}
            </button>
          </div>
          <p class="field-hint">{tr('backupDesc')}</p>
          {importOpen ? (
            <div class="import-panel">
              <div class="field">
                <label class="field-label" for="overview-import-json">
                  {tr('backupImportLabel')}
                </label>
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
                      .catch(() => setFileError(tr('backupFileError')))
                  }}
                />
                <textarea
                  id="overview-import-json"
                  class="textarea"
                  rows={5}
                  value={importText}
                  placeholder='{"schemaVersion":1,"exportedAt":"…","apps":[…]}'
                  onInput={(event) => setImportText(event.currentTarget.value)}
                />
                <p class="field-hint">{tr('backupImportHint')}</p>
              </div>
              {fileError ? <Alert tone="warning">{fileError}</Alert> : null}
              <div class="actions">
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  disabled={props.busyAny || importText.trim() === ''}
                  onClick={() => props.onPreviewImport(importText)}
                >
                  {tr('backupPreview')}
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  disabled={props.busyAny || importText.trim() === ''}
                  onClick={() => setImportText('')}
                >
                  {tr('backupClear')}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </details>

      <details class="fb-details">
        <summary class="fb-details-summary">
          <span class="fb-details-left">
            <span class="chevron" aria-hidden="true" />
            <span>{tr('permTitle')}</span>
          </span>
          <span class="badge">{tr('trustCaps')}</span>
        </summary>
        <div class="fb-details-body">
          <p class="body-text">{tr('permDesc')}</p>
          <Alert tone="warning">{tr('permWarning')}</Alert>
        </div>
      </details>

      <DangerZone
        config={config}
        profilesCount={props.profiles.length}
        busyAny={props.busyAny}
        onClearSecret={props.onClearSecret}
        onDeleteProfile={props.onDeleteProfile}
        tr={tr}
      />
    </>
  )
}
