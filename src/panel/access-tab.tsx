/** @jsxImportSource preact */
import { useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import type {
  AppProfileView,
  AppUpgradePreset,
  QrDomain,
  RefusedEntry
} from '../protocol'
import { describeError, openUpgradeUrl, request } from './api'
import { copyText } from './clipboard'
import { Alert, EmptyState } from './components'
import type { ConsoleProps } from './console-props'
import {
  formatDuration,
  formatLocalDateTime,
  formatRelativeTime
} from './format'
import {
  explicitDmTargetsInText,
  isSafeUpgradeUrl,
  mergeGroupIds,
  parseGroupReadOnlyAllowlistText,
  parseIdLines
} from './state'
import { DangerZone, GroupPickerModal, PairingPanel, SecretForm } from './tabs-shared'

const UPGRADE_PRESETS: readonly {
  id: AppUpgradePreset
  title: string
  desc: string
}[] = [
  { id: 'standard', title: 'upgradePresetStandard', desc: 'upgradePresetStandardDesc' },
  { id: 'group-history', title: 'upgradePresetGroupHistory', desc: 'upgradePresetGroupHistoryDesc' },
  { id: 'urgent', title: 'upgradePresetUrgent', desc: 'upgradePresetUrgentDesc' }
]

const SELF_CHECK_BADGE: Record<string, { label: string; cls: string }> = {
  pending: { label: 'selfCheckBadgePending', cls: 'badge-amber' },
  passed: { label: 'selfCheckBadgePassed', cls: 'badge-green' },
  failed: { label: 'selfCheckBadgeFailed', cls: 'badge-danger' }
}

function refusedKindLabel(kind: RefusedEntry['kind'], tr: ConsoleProps['tr']): string {
  if (kind === 'dm') return tr('auditKindDm')
  if (kind === 'group-sender') return tr('auditKindSender')
  return tr('auditKindGroup')
}

function refusedBadgeClass(kind: RefusedEntry['kind']): string {
  if (kind === 'dm') return 'badge-primary'
  if (kind === 'group-sender') return 'badge-amber'
  return ''
}

function refusedAddLabel(kind: RefusedEntry['kind'], tr: ConsoleProps['tr']): string {
  if (kind === 'dm') return tr('auditAddDm')
  if (kind === 'group-sender') return tr('auditAddSender')
  return tr('auditAddGroup')
}

function refusedInSaved(config: AppProfileView, entry: RefusedEntry): boolean {
  if (entry.kind === 'dm') return config.dmAllowlist.includes(entry.id)
  if (entry.kind === 'group-sender') return config.groupSenderAllowlist.includes(entry.id)
  return config.groupAllowlist.includes(entry.id)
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

export function AccessTab(props: ConsoleProps): JSX.Element {
  const { tr, config, draft, profileStatus, busyAny } = props
  const [pickerOpen, setPickerOpen] = useState(false)
  const [savingRefusedId, setSavingRefusedId] = useState<string | null>(null)
  const [now] = useState(() => Date.now())
  const profileIdRef = useRef(config.id)
  profileIdRef.current = config.id

  const [upgradePreset, setUpgradePreset] = useState<AppUpgradePreset>('standard')
  const [upgradeResult, setUpgradeResult] = useState<{
    profileId: string
    preset: AppUpgradePreset
    url: string
    domain: QrDomain
  } | null>(null)
  const [upgradeBusy, setUpgradeBusy] = useState(false)
  const [upgradeError, setUpgradeError] = useState<string | null>(null)

  const [probeBusy, setProbeBusy] = useState(false)
  const [probeError, setProbeError] = useState<string | null>(null)
  const [dismissingChatIds, setDismissingChatIds] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    setUpgradePreset('standard')
    setUpgradeResult(null)
    setUpgradeError(null)
    setUpgradeBusy(false)
    setProbeBusy(false)
    setProbeError(null)
    setDismissingChatIds(new Set())
  }, [config.id])

  const history = profileStatus?.refusedHistory ?? []
  const readOnlyCount = parseGroupReadOnlyAllowlistText(draft.groupReadOnlyAllowlist).length
  const discoveredGroups = profileStatus?.discoveredGroups ?? []
  const selfCheck = profileStatus?.selfCheck
  const explicitTargets = explicitDmTargetsInText(config.dmAllowlist.join('\n'))
  const selfCheckTarget = explicitTargets[0]
  const connectionState = profileStatus?.state ?? 'disconnected'
  const selfCheckOffline = connectionState !== 'connected'
  const selfCheckNoDm = explicitTargets.length === 0

  const generateUpgrade = async (): Promise<void> => {
    const requested = config.id
    setUpgradeBusy(true)
    setUpgradeError(null)
    setUpgradeResult(null)
    try {
      const result = await request('app.upgradeUrl', {
        ...(requested ? { profileId: requested } : {}),
        preset: upgradePreset
      })
      if (profileIdRef.current !== requested) return
      if (!result.ok) {
        setUpgradeError(result.error ?? tr('appUpgradeFailed'))
        return
      }
      if (!result.url || !isSafeUpgradeUrl(result.url)) {
        setUpgradeError(tr('appUpgradeInvalidUrl'))
        return
      }
      setUpgradeResult({
        profileId: requested,
        preset: result.preset ?? upgradePreset,
        url: result.url,
        domain: result.domain ?? config.domain
      })
    } catch (error) {
      if (profileIdRef.current !== requested) return
      setUpgradeError(describeError(error, tr('appUpgradeFailed')))
    } finally {
      if (profileIdRef.current === requested) setUpgradeBusy(false)
    }
  }

  const copyUpgrade = async (url: string): Promise<void> => {
    const copied = await copyText(url)
    props.notify(copied ? tr('appUpgradeCopied') : tr('appUpgradeCopyFailed'), copied ? 'success' : 'danger')
  }

  const openUpgrade = async (url: string): Promise<void> => {
    try {
      const opened = await openUpgradeUrl(url)
      if (!opened) props.notify(tr('appUpgradeOpenFailed'), 'info')
    } catch (error) {
      props.notify(describeError(error, tr('appUpgradeOpenFailed')), 'danger')
    }
  }

  const runSelfCheck = async (): Promise<void> => {
    const requested = config.id
    setProbeBusy(true)
    setProbeError(null)
    try {
      const result = await request('probe.send', requested ? { profileId: requested } : {})
      if (profileIdRef.current !== requested) return
      if (!result.ok) {
        const message = result.error ?? tr('selfCheckSendFailed')
        setProbeError(message)
        props.notify(message, 'danger')
        return
      }
      props.notify(tr('selfCheckSentToast'), 'success')
    } catch (error) {
      if (profileIdRef.current !== requested) return
      const message = describeError(error, tr('selfCheckSendFailed'))
      setProbeError(message)
      props.notify(message, 'danger')
    } finally {
      if (profileIdRef.current === requested) setProbeBusy(false)
    }
  }

  const dismissDiscovered = async (chatId: string): Promise<void> => {
    const requested = config.id
    setDismissingChatIds((current) => new Set(current).add(chatId))
    try {
      const result = await request('groups.discovered.dismiss', {
        ...(requested ? { profileId: requested } : {}),
        chatId
      })
      if (profileIdRef.current !== requested) return
      if (!result.ok) {
        props.notify(result.error ?? tr('discoveredDismissFailed'), 'danger')
        return
      }
      props.notify(tr('discoveredDismissedToast'), 'success')
    } catch (error) {
      if (profileIdRef.current !== requested) return
      props.notify(describeError(error, tr('discoveredDismissFailed')), 'danger')
    } finally {
      if (profileIdRef.current === requested) {
        setDismissingChatIds((current) => {
          const next = new Set(current)
          next.delete(chatId)
          return next
        })
      }
    }
  }

  const visibleUpgrade =
    upgradeResult && upgradeResult.profileId === config.id ? upgradeResult : null
  const upgradePresetMeta = visibleUpgrade
    ? UPGRADE_PRESETS.find((preset) => preset.id === visibleUpgrade.preset)
    : undefined
  const draftGroupIds = new Set(parseIdLines(draft.groupAllowlist))

  return (
    <>
      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('pairingTitle')}</h3>
            <p class="fb-card-desc">{tr('pairingDesc')}</p>
          </div>
        </div>
        <PairingPanel profileId={config.id} busy={busyAny} tr={tr} />
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('whitelistTitle')}</h3>
            <p class="fb-card-desc">{tr('whitelistDesc')}</p>
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="access-dm-allowlist">
            {tr('dmLabel')}
          </label>
          <textarea
            id="access-dm-allowlist"
            class="textarea"
            rows={4}
            value={draft.dmAllowlist}
            placeholder="ou_xxxxxxxxxxxxxxxx"
            onInput={(event) => props.onDraftChange({ dmAllowlist: event.currentTarget.value })}
          />
          <p class="field-hint">{tr('dmHint')}</p>
        </div>

        <div class="field">
          <label class="field-label" for="access-group-allowlist">
            {tr('groupAllowlistLabel')}
          </label>
          <textarea
            id="access-group-allowlist"
            class="textarea"
            rows={3}
            value={draft.groupAllowlist}
            placeholder="oc_xxxxxxxxxxxxxxxx"
            disabled={!draft.groupsEnabled}
            onInput={(event) => props.onDraftChange({ groupAllowlist: event.currentTarget.value })}
          />
          <div class="actions">
            <button
              type="button"
              class="btn btn-sm"
              disabled={!draft.groupsEnabled || busyAny}
              onClick={() => setPickerOpen(true)}
            >
              {tr('pickGroups')}
            </button>
            <span class="field-hint">{tr('pickGroupsHint')}</span>
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="access-group-sender-allowlist">
            {tr('groupSenderLabel')}
          </label>
          <textarea
            id="access-group-sender-allowlist"
            class="textarea"
            rows={3}
            value={draft.groupSenderAllowlist}
            placeholder="ou_xxxxxxxxxxxxxxxx"
            disabled={!draft.groupsEnabled}
            onInput={(event) =>
              props.onDraftChange({ groupSenderAllowlist: event.currentTarget.value })
            }
          />
          <p class="field-hint">{tr('groupSenderHint')}</p>
        </div>

        <div class="field">
          <div class="fb-card-head">
            <label class="field-label" for="access-group-readonly-allowlist">
              {tr('groupReadOnlyLabel')}
            </label>
            <span class="badge badge-amber">
              {tr('groupReadOnlyCount', { count: readOnlyCount })}
            </span>
          </div>
          <textarea
            id="access-group-readonly-allowlist"
            class="textarea"
            rows={3}
            value={draft.groupReadOnlyAllowlist}
            placeholder={tr('groupReadOnlyPlaceholder')}
            disabled={!draft.groupsEnabled}
            onInput={(event) =>
              props.onDraftChange({ groupReadOnlyAllowlist: event.currentTarget.value })
            }
          />
          <p class="field-hint">{tr('groupReadOnlyHint')}</p>
          <div class="readonly-boundary">
            <Alert tone="warning">{tr('groupReadOnlyBoundaryNote')}</Alert>
          </div>
        </div>

        {!draft.groupsEnabled ? (
          <div class="hint-bar">
            <Alert tone="info">{tr('groupsDisabledHint')}</Alert>
            <button
              type="button"
              class="btn btn-sm"
              onClick={() => props.onTab('routing')}
            >
              {tr('goEnableGroups')}
            </button>
          </div>
        ) : null}
        <p class="field-hint">{tr('groupNote')}</p>
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('discoveredGroupsTitle')}</h3>
            <p class="fb-card-desc">{tr('discoveredGroupsDesc')}</p>
          </div>
          <span class="badge badge-primary">
            {tr('discoveredGroupsCount', { count: discoveredGroups.length })}
          </span>
        </div>

        {discoveredGroups.length === 0 ? (
          <EmptyState
            title={tr('discoveredGroupsEmptyTitle')}
            hint={tr('discoveredGroupsEmptyHint')}
          />
        ) : (
          <div class="discovered-list">
            {discoveredGroups.slice(0, 20).map((group) => {
              const alreadySaved = config.groupAllowlist.includes(group.chatId)
              const inDraft = draftGroupIds.has(group.chatId)
              const dismissing = dismissingChatIds.has(group.chatId)
              return (
                <div class="discovered-row" key={group.chatId}>
                  <div class="audit-info">
                    <div class="audit-head">
                      <strong class="audit-name">
                        {group.chatName || tr('discoveredUnknownName')}
                      </strong>
                      <span class="badge">{tr('discoveredTimes', { count: group.count })}</span>
                      <span class="setting-hint">
                        {formatRelativeTime(group.lastSeenAt, now, tr)}
                      </span>
                    </div>
                    <code class="audit-id">{group.chatId}</code>
                  </div>
                  <div class="audit-actions">
                    <button
                      type="button"
                      class="btn btn-sm"
                      disabled={busyAny || alreadySaved || inDraft}
                      onClick={() => {
                        if (alreadySaved || inDraft) return
                        props.onDraftChange({
                          groupAllowlist: mergeGroupIds(draft.groupAllowlist, [group.chatId])
                        })
                        props.notify(tr('discoveredAddedDraftToast'), 'info')
                      }}
                    >
                      {alreadySaved
                        ? tr('discoveredAlreadyAllowed')
                        : inDraft
                          ? tr('discoveredInDraft')
                          : tr('discoveredAddAllowlist')}
                    </button>
                    <button
                      class="btn btn-sm"
                      type="button"
                      disabled={busyAny || dismissing}
                      onClick={() => void dismissDiscovered(group.chatId)}
                    >
                      {dismissing ? tr('discoveredDismissing') : tr('discoveredDismiss')}
                    </button>
                  </div>
                </div>
              )
            })}
            <p class="field-hint">{tr('discoveredAddHint')}</p>
          </div>
        )}
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('selfCheckTitle')}</h3>
            <p class="fb-card-desc">{tr('selfCheckDesc')}</p>
          </div>
          <span class={`badge ${selfCheck ? SELF_CHECK_BADGE[selfCheck.status]?.cls ?? '' : ''}`}>
            {tr(
              selfCheck
                ? SELF_CHECK_BADGE[selfCheck.status]?.label ?? 'selfCheckBadgeIdle'
                : 'selfCheckBadgeIdle'
            )}
          </span>
        </div>

        {!selfCheck ? (
          <div class="selfcheck-panel">
            <p class="field-hint">{tr('selfCheckIdleHint')}</p>
          </div>
        ) : (
          <div class="selfcheck-panel">
            <p class="field-hint">
              {selfCheck.status === 'pending'
                ? tr('selfCheckPendingHint')
                : selfCheck.status === 'passed'
                  ? tr('selfCheckPassedHint')
                  : tr('selfCheckFailedHint')}
            </p>
            <div class="kv-grid">
              <div class="kv-item">
                <div class="kv-label">{tr('selfCheckSentAtLabel')}</div>
                <div class="kv-val mono">{formatLocalDateTime(selfCheck.sentAt)}</div>
              </div>
              {selfCheck.confirmedAt ? (
                <div class="kv-item">
                  <div class="kv-label">{tr('selfCheckConfirmedAtLabel')}</div>
                  <div class="kv-val mono">{formatLocalDateTime(selfCheck.confirmedAt)}</div>
                </div>
              ) : null}
              {typeof selfCheck.latencyMs === 'number' ? (
                <div class="kv-item">
                  <div class="kv-label">{tr('selfCheckLatencyLabel')}</div>
                  <div class="kv-val mono">{formatDuration(selfCheck.latencyMs)}</div>
                </div>
              ) : null}
            </div>
            {selfCheck.error ? (
              <Alert tone="danger">{tr('selfCheckErrorLine', { error: selfCheck.error })}</Alert>
            ) : null}
          </div>
        )}

        <div class="actions selfcheck-actions">
          <button
            type="button"
            class="btn btn-sm"
            disabled={busyAny || probeBusy || selfCheckOffline || selfCheckNoDm}
            onClick={() => void runSelfCheck()}
          >
            {probeBusy ? tr('selfCheckSending') : tr('selfCheckSend')}
          </button>
          {selfCheckTarget ? (
            <span class="field-hint">
              {tr('selfCheckTargetHint', { target: selfCheckTarget })}
            </span>
          ) : null}
        </div>
        {selfCheckOffline ? (
          <p class="field-hint">{tr('selfCheckDisabledOffline')}</p>
        ) : selfCheckNoDm ? (
          <p class="field-hint">{tr('selfCheckDisabledNoDm')}</p>
        ) : null}
        {probeError ? <Alert tone="danger">{probeError}</Alert> : null}
        <p class="field-hint">{tr('selfCheckConfirmNote')}</p>
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('auditTitle')}</h3>
            <p class="fb-card-desc">{tr('auditDesc')}</p>
          </div>
          <button
            type="button"
            class="btn btn-sm"
            disabled={history.length === 0 || busyAny}
            onClick={props.onClearRefused}
          >
            {tr('auditClear')}
          </button>
        </div>

        {history.length === 0 ? (
          <EmptyState title={tr('auditEmptyTitle')} hint={tr('auditEmptyHint')} />
        ) : (
          <div class="audit-list">
            {history.slice(0, 20).map((entry) => {
              const key = `${entry.kind}:${entry.id}`
              const present = refusedInSaved(config, entry)
              const saving = savingRefusedId === key
              return (
                <div class="audit-row" key={key}>
                  <div class="audit-info">
                    <div class="audit-head">
                      <span class={`badge ${refusedBadgeClass(entry.kind)}`}>
                        {refusedKindLabel(entry.kind, tr)}
                      </span>
                      {entry.name ? <strong class="audit-name">{entry.name}</strong> : null}
                      <span class="setting-hint">
                        {formatRelativeTime(entry.lastAt, now, tr)} ·{' '}
                        {tr('auditTimes', { count: entry.count })}
                      </span>
                    </div>
                    <code class="audit-id">{entry.id}</code>
                  </div>
                  <div class="audit-actions">
                    <button
                      type="button"
                      class="btn btn-sm"
                      disabled={present || busyAny || saving}
                      onClick={() => {
                        if (saving) return
                        setSavingRefusedId(key)
                        void props
                          .onAllowRefused({
                            kind: entry.kind,
                            id: entry.id,
                            at: entry.lastAt
                          })
                          .finally(() => setSavingRefusedId(null))
                      }}
                    >
                      {present ? tr('auditAllowed') : refusedAddLabel(entry.kind, tr)}
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm"
                      disabled={busyAny}
                      onClick={() => props.onDismissRefused(entry)}
                    >
                      {tr('auditIgnore')}
                    </button>
                  </div>
                  <p class="field-hint audit-hint">
                    {entry.kind !== 'dm' && !draft.groupsEnabled
                      ? tr('auditHintGroupsOff')
                      : tr('auditHint')}
                  </p>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('credentialsTitleAccess')}</h3>
            <p class="fb-card-desc">{tr('secretWriteOnlyHint')}</p>
          </div>
          <span class={`badge ${config.hasSecret ? 'badge-green' : 'badge-amber'}`}>
            {config.hasSecret ? tr('credBadgeSaved') : tr('credBadgeMissing')}
          </span>
        </div>
        <div class="kv-grid">
          <div class="kv-item">
            <div class="kv-label">{tr('appIdLabel')}</div>
            <div class="kv-val mono">{config.appId || tr('appUnconfigured')}</div>
          </div>
          <div class="kv-item">
            <div class="kv-label">{tr('authMethodLabel')}</div>
            <div class="kv-val">{authMethodLabel(props)}</div>
          </div>
        </div>
        <SecretForm
          config={config}
          busyAny={busyAny}
          onClearSecret={props.onClearSecret}
          onSecretChanged={props.onSecretChanged}
          notify={props.notify}
          tr={tr}
        />
      </section>

      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('appUpgradeTitle')}</h3>
            <p class="fb-card-desc">{tr('appUpgradeDesc')}</p>
          </div>
        </div>

        <div>
          <div class="setting-label field-label">{tr('upgradePresetLabel')}</div>
          <div class="choice-3col" role="group" aria-label={tr('upgradePresetLabel')}>
            {UPGRADE_PRESETS.map((preset) => {
              const selected = upgradePreset === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  class={`choice-card${selected ? ' is-selected' : ''}`}
                  aria-pressed={selected ? 'true' : 'false'}
                  disabled={busyAny || upgradeBusy}
                  onClick={() => {
                    setUpgradePreset(preset.id)
                    setUpgradeResult(null)
                    setUpgradeError(null)
                  }}
                >
                  <strong class="choice-title">{tr(preset.title)}</strong>
                  <span class="setting-hint">{tr(preset.desc)}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div class="actions upgrade-actions">
          <button
            type="button"
            class="btn btn-sm"
            disabled={busyAny || upgradeBusy || !config.appId.trim()}
            onClick={() => void generateUpgrade()}
          >
            {upgradeBusy ? tr('appUpgradeGenerating') : tr('appUpgradeGenerate')}
          </button>
          {!config.appId.trim() ? (
            <span class="field-hint">{tr('appUpgradeNeedAppId')}</span>
          ) : null}
        </div>

        {upgradeError ? <Alert tone="danger">{upgradeError}</Alert> : null}

        {visibleUpgrade ? (
          <div class="upgrade-result">
            <div class="fb-card-head">
              <span class="setting-label">{tr('appUpgradeResultTitle')}</span>
              <span class="badge badge-primary">
                {tr('appUpgradeResultBadge', {
                  preset: upgradePresetMeta ? tr(upgradePresetMeta.title) : visibleUpgrade.preset,
                  domain:
                    visibleUpgrade.domain === 'lark'
                      ? tr('upgradeDomainLark')
                      : tr('upgradeDomainFeishu')
                })}
              </span>
            </div>
            <code class="upgrade-url">{visibleUpgrade.url}</code>
            <div class="actions">
              <button
                type="button"
                class="btn btn-sm"
                onClick={() => void copyUpgrade(visibleUpgrade.url)}
              >
                {tr('appUpgradeCopy')}
              </button>
              <button
                type="button"
                class="btn btn-sm"
                onClick={() => void openUpgrade(visibleUpgrade.url)}
              >
                {tr('appUpgradeOpen')}
              </button>
              <span class="field-hint">{tr('appUpgradeOpenHint')}</span>
            </div>
          </div>
        ) : upgradeBusy ? (
          <p class="field-hint">{tr('appUpgradeGeneratingHint')}</p>
        ) : (
          <p class="field-hint">{tr('appUpgradeEmptyHint')}</p>
        )}
        <Alert tone="info">{tr('appUpgradeNewInstallNote')}</Alert>
      </section>

      <DangerZone
        config={config}
        profilesCount={props.profiles.length}
        busyAny={busyAny}
        onClearSecret={props.onClearSecret}
        onDeleteProfile={props.onDeleteProfile}
        tr={tr}
      />

      <GroupPickerModal
        open={pickerOpen}
        configId={config.id}
        draft={draft}
        onDraftChange={props.onDraftChange}
        onClose={() => setPickerOpen(false)}
        tr={tr}
      />

      <p class="footnote">{tr('routingFootnote')}</p>
    </>
  )
}

export function authMethodText(props: ConsoleProps): string {
  return authMethodLabel(props)
}
