/** @jsxImportSource preact */
import { useState } from 'preact/hooks'
import type { JSX } from 'preact'
import type { AppProfileView, RefusedEntry } from '../protocol'
import { Alert, EmptyState } from './components'
import type { ConsoleProps } from './console-props'
import { formatRelativeTime } from './format'
import { DangerZone, GroupPickerModal, PairingPanel, SecretForm } from './tabs-shared'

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
  const history = profileStatus?.refusedHistory ?? []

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
