/** @jsxImportSource preact */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import type {
  AppProfileView,
  ChatSummaryView,
  PairingView
} from '../protocol'
import { describeError, frameApi, request } from './api'
import { Alert, EmptyState, Modal } from './components'
import type { Notify } from './console-props'
import { monogramFor, safeAvatarDataUri } from './format'
import type { Translate } from './i18n'
import { Icon } from './icons'
import { mergeGroupIds, RequestGeneration, type DraftConfig } from './state'

const EMPTY_PAIRING: PairingView = { active: false }
const MANUAL_GROUP_ID_RE = /^oc_[A-Za-z0-9_-]{1,120}$/

/** `mm:ss` left before a code expires; never negative. */
export function countdownLabel(expiresAt: number | undefined, now: number): string {
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return '--:--'
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

/** 32×32 circular group avatar with strict data-URI validation and monogram fallback. */
function GroupAvatar({
  name,
  dataUri
}: {
  name: string
  dataUri?: string
}): JSX.Element {
  const safe = safeAvatarDataUri(dataUri)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [safe])
  return (
    <span class="group-picker-avatar" aria-hidden="true">
      {safe && !failed ? (
        <img
          class="group-picker-avatar-img"
          src={safe}
          alt=""
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <span class="group-picker-avatar-monogram">{monogramFor(name)}</span>
      )}
    </span>
  )
}

/**
 * Bot-joined group picker. A response from a previous profile (or previous
 * open) is ignored, so it can never overwrite the current list or merge
 * old-app groups into the new draft.
 */
export function GroupPickerModal({
  open,
  configId,
  draft,
  onDraftChange,
  onClose,
  tr
}: {
  open: boolean
  configId: string
  draft: DraftConfig
  onDraftChange: (patch: Partial<DraftConfig>) => void
  onClose: () => void
  tr: Translate
}): JSX.Element | null {
  const [chats, setChats] = useState<ChatSummaryView[]>([])
  const [manualChats, setManualChats] = useState<ChatSummaryView[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [manualInput, setManualInput] = useState('')
  const [manualError, setManualError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const requestGate = useRef(new RequestGeneration()).current
  const mountedRef = useRef(true)
  const trRef = useRef(tr)
  trRef.current = tr

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      requestGate.invalidate()
    }
  }, [requestGate])

  const loadChats = useCallback(async (): Promise<void> => {
    const seq = requestGate.next()
    setError(null)
    setLoading(true)
    try {
      const result = await request(
        'chats.list',
        configId ? { profileId: configId } : undefined
      )
      if (!mountedRef.current || !requestGate.isCurrent(seq)) return
      if (!result.ok) {
        setChats([])
        setError(result.error ?? trRef.current('pickGroupsLoadFailed'))
        return
      }
      setChats(result.chats)
    } catch (failure) {
      if (!mountedRef.current || !requestGate.isCurrent(seq)) return
      setChats([])
      setError(describeError(failure, trRef.current('pickGroupsLoadFailed')))
    } finally {
      if (mountedRef.current && requestGate.isCurrent(seq)) setLoading(false)
    }
  }, [configId, requestGate])

  useEffect(() => {
    requestGate.invalidate()
    setChats([])
    setManualChats([])
    setError(null)
    setLoading(false)
    setQuery('')
    setManualInput('')
    setManualError(null)
    setSelected(new Set())
  }, [configId, requestGate])

  useEffect(() => {
    if (!open) {
      requestGate.invalidate()
      return
    }
    setQuery('')
    setManualInput('')
    setManualError(null)
    setManualChats([])
    setSelected(new Set())
    void loadChats()
  }, [open, configId, requestGate, loadChats])

  if (!open) return null

  const savedGroups = new Set(
    draft.groupAllowlist
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
  )
  const mergedChats: ChatSummaryView[] = [
    ...manualChats.filter((entry) => !chats.some((chat) => chat.id === entry.id)),
    ...chats
  ]
  const manualIds = new Set(manualChats.map((entry) => entry.id))
  const needle = query.trim().toLowerCase()
  const visibleChats = mergedChats.filter(
    (chat) =>
      !needle ||
      chat.id.toLowerCase().includes(needle) ||
      (chat.name ?? '').toLowerCase().includes(needle) ||
      (chat.description ?? '').toLowerCase().includes(needle)
  )

  const toggleSelected = (id: string, checked: boolean): void => {
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const addManualGroup = (): void => {
    const id = manualInput.trim()
    if (!MANUAL_GROUP_ID_RE.test(id)) {
      setManualError(tr('pickGroupsManualInvalid'))
      return
    }
    if (savedGroups.has(id)) {
      setManualError(tr('pickGroupsAlreadySaved'))
      return
    }
    setManualError(null)
    setManualInput('')
    setManualChats((current) =>
      current.some((item) => item.id === id) ? current : [{ id }, ...current]
    )
    setSelected((current) => {
      const next = new Set(current)
      next.add(id)
      return next
    })
  }

  const confirmPicker = (): void => {
    if (selected.size === 0) {
      onClose()
      return
    }
    // Only the group allowlist textarea changes; every other unsaved textarea
    // and the layered save state machine are left exactly as they were.
    onDraftChange({ groupAllowlist: mergeGroupIds(draft.groupAllowlist, [...selected]) })
    onClose()
  }

  return (
    <Modal
      title={tr('pickGroupsTitle')}
      cancelLabel={tr('close')}
      confirmLabel={
        loading
          ? tr('refreshing')
          : selected.size > 0
            ? tr('pickGroupsAddCount', { count: selected.size })
            : tr('close')
      }
      busy={loading}
      onCancel={onClose}
      onConfirm={confirmPicker}
    >
      <p class="field-hint">{tr('pickGroupsSelectHint')}</p>
      <div class="group-picker-toolbar">
        <div class="search-wrap">
          <input
            class="input"
            type="search"
            value={query}
            placeholder={tr('pickGroupsSearchPlaceholder')}
            aria-label={tr('pickGroupsSearchPlaceholder')}
            disabled={loading}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
        <button
          type="button"
          class="btn btn-sm"
          disabled={loading}
          onClick={() => void loadChats()}
        >
          <Icon name="refresh" size={13} />
          <span>{loading ? tr('refreshing') : tr('pickGroupsRefresh')}</span>
        </button>
      </div>
      <div class="group-picker-manual">
        <input
          class="input mono"
          type="text"
          value={manualInput}
          placeholder={tr('pickGroupsManualPlaceholder')}
          aria-label={tr('pickGroupsManualLabel')}
          onInput={(event) => {
            setManualInput(event.currentTarget.value)
            if (manualError) setManualError(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              if (manualInput.trim() === '') return
              addManualGroup()
            }
          }}
        />
        <button
          type="button"
          class="btn btn-sm"
          disabled={manualInput.trim() === ''}
          onClick={addManualGroup}
        >
          {tr('pickGroupsManualAdd')}
        </button>
      </div>
      {manualError ? <p class="field-hint group-picker-manual-error">{manualError}</p> : null}
      {error ? <Alert tone="warning">{error}</Alert> : null}
      {loading ? (
        <p class="field-hint">{tr('pickGroupsLoading')}</p>
      ) : mergedChats.length === 0 && !error ? (
        <EmptyState title={tr('pickGroupsEmptyTitle')} hint={tr('pickGroupsEmptyHint')} />
      ) : (
        <div class="check-list modal-picker-list">
          {visibleChats.length === 0 ? (
            <p class="field-hint">{tr('pickGroupsNoMatch')}</p>
          ) : (
            visibleChats.map((chat) => {
              const present = savedGroups.has(chat.id)
              const displayName = chat.name || chat.id
              const isManual = !chats.some((entry) => entry.id === chat.id) && manualIds.has(chat.id)
              return (
                <label class="check-row group-picker-row" key={chat.id}>
                  <input
                    type="checkbox"
                    checked={selected.has(chat.id)}
                    disabled={present}
                    onChange={(event) => toggleSelected(chat.id, event.currentTarget.checked)}
                  />
                  <GroupAvatar name={displayName} dataUri={chat.avatarDataUri} />
                  <span class="group-picker-info">
                    <span class="group-picker-title-row">
                      <span class="check-label group-picker-name">{displayName}</span>
                      {present ? (
                        <span class="badge">{tr('pickGroupsAlreadySaved')}</span>
                      ) : isManual ? (
                        <span class="badge badge-primary">{tr('pickGroupsManualAdded')}</span>
                      ) : null}
                    </span>
                    {chat.description ? (
                      <span class="group-picker-desc" title={chat.description}>
                        {chat.description}
                      </span>
                    ) : null}
                    <span class="group-picker-id mono">{chat.id}</span>
                  </span>
                </label>
              )
            })
          )}
        </div>
      )}
    </Modal>
  )
}

/**
 * The DM pairing code controls. The code lives only in worker memory and is
 * shown only here; clicking it copies `/pair <code>` without sending anything.
 */
export function PairingPanel({
  profileId,
  busy,
  tr
}: {
  profileId: string
  busy: boolean
  tr: Translate
}): JSX.Element {
  const [pairing, setPairing] = useState<PairingView>(EMPTY_PAIRING)
  const [actionBusy, setActionBusy] = useState(false)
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
          profileId ? { profileId } : undefined
        )
        if (mounted && result.ok) setPairing(result.pairing)
      } catch {
        // A closed panel or an older worker simply leaves the code inactive.
      }
    })()
    const frame = frameApi()
    const subscription = frame?.plugin.on('pairing.changed', (event) => {
      if (!mounted || event.profileId !== profileId) return
      setPairing(event.pairing)
      setCopied(false)
    })
    return () => {
      mounted = false
      subscription?.dispose()
    }
  }, [profileId])

  useEffect(() => {
    if (!pairing.active) return
    const timer = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [pairing.active, pairing.expiresAt])

  const run = useCallback(
    async (action: 'pairing.generate' | 'pairing.revoke'): Promise<void> => {
      setActionBusy(true)
      setError(null)
      try {
        const result = await request(action, profileId ? { profileId } : undefined)
        if (!result.ok) {
          setError(result.error ?? tr('pairingErrorFallback'))
          return
        }
        setPairing(result.pairing)
        setCopied(false)
        setTick(Date.now())
      } catch (failure) {
        setError(describeError(failure, tr('pairingErrorFallback')))
      } finally {
        setActionBusy(false)
      }
    },
    [profileId, tr]
  )

  const copy = async (): Promise<void> => {
    if (!pairing.active || !pairing.code) return
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard) {
        setError(tr('clipboardUnavailable'))
        return
      }
      await navigator.clipboard.writeText(`/pair ${pairing.code}`)
      setCopied(true)
      setError(null)
    } catch {
      setError(tr('copyFailed'))
    }
  }

  const disabled = actionBusy || busy
  const pct = (() => {
    if (typeof pairing.expiresAt !== 'number' || !Number.isFinite(pairing.expiresAt)) {
      return 0
    }
    const remaining = pairing.expiresAt - tick
    return Math.max(0, Math.min(100, Math.round((remaining / 600_000) * 100)))
  })()

  return (
    <div class="pair-hero">
      {pairing.active && pairing.code ? (
        <>
          <div class="pair-code-box">
            <span class="pair-digits" aria-label={pairing.code}>
              {pairing.code.slice(0, 3)} {pairing.code.slice(3)}
            </span>
            <div class="pair-actions">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                disabled={disabled}
                onClick={() => void copy()}
              >
                {copied ? tr('pairingCopied') : tr('pairingCopy')}
              </button>
              <button
                type="button"
                class="btn btn-sm"
                disabled={disabled}
                onClick={() => void run('pairing.generate')}
              >
                {tr('pairingRegenerate')}
              </button>
              <button
                type="button"
                class="btn btn-danger btn-sm"
                disabled={disabled}
                onClick={() => void run('pairing.revoke')}
              >
                {tr('pairingRevoke')}
              </button>
            </div>
          </div>
          <div class="pair-progress-track" aria-hidden="true">
            <div class="pair-progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <div class="setting-hint">
            {tr('pairingRemain', {
              time: countdownLabel(pairing.expiresAt, tick),
              attempts: pairing.attemptsLeft ?? 0
            })}{' '}
            · <code>/pair {pairing.code}</code>
          </div>
          <p class="field-hint">{tr('pairingActivePrivacy')}</p>
        </>
      ) : (
        <>
          <div class="pair-inactive-row">
            <span class="setting-hint">{tr('pairingInactive')}</span>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              disabled={disabled}
              onClick={() => void run('pairing.generate')}
            >
              {tr('pairingGenerate')}
            </button>
          </div>
          <p class="field-hint">{tr('pairingInactivePrivacy')}</p>
        </>
      )}
      {error ? <Alert tone="warning">{error}</Alert> : null}
    </div>
  )
}

/** Write-only App Secret form: the secret is never read back or displayed. */
export function SecretForm({
  config,
  busyAny,
  onClearSecret,
  onSecretChanged,
  notify,
  tr
}: {
  config: AppProfileView
  busyAny: boolean
  onClearSecret: () => void
  onSecretChanged: () => Promise<void>
  notify: Notify
  tr: Translate
}): JSX.Element {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setValue('')
    setError(null)
  }, [config.id])

  const save = async (): Promise<void> => {
    const trimmed = value.trim()
    if (!trimmed) {
      setError(tr('secretNeedValue'))
      return
    }
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await request('secret.set', {
        value: trimmed,
        ...(config.id ? { profileId: config.id } : {})
      })
      if (!result.ok) {
        setError(result.error ?? tr('secretSaveFailed'))
        return
      }
      setValue('')
      await onSecretChanged()
      notify(tr('secretSavedToast'), 'success')
    } catch (failure) {
      setError(describeError(failure, tr('secretSaveFailed')))
    } finally {
      setBusy(false)
    }
  }

  const disabled = busyAny || busy
  return (
    <div class="secret-form">
      <div class="field">
        <label class="field-label" for="access-app-secret">
          {tr('secretLabel')}
        </label>
        <input
          id="access-app-secret"
          class="input"
          type="password"
          value={value}
          placeholder={
            config.hasSecret
              ? tr('secretInputPlaceholderSaved')
              : tr('secretInputPlaceholder')
          }
          autocomplete="new-password"
          disabled={disabled}
          onInput={(event) => setValue(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void save()
            }
          }}
        />
        <p class="field-hint">{tr('secretWriteOnlyHint')}</p>
      </div>
      <div class="actions">
        <button
          type="button"
          class="btn btn-primary btn-sm"
          disabled={disabled || value.trim() === ''}
          onClick={() => void save()}
        >
          {tr('saveSecret')}
        </button>
        <button
          type="button"
          class="btn btn-danger btn-sm"
          disabled={disabled || !config.hasSecret}
          onClick={onClearSecret}
        >
          {tr('clearSecret')}
        </button>
        <span class={`badge ${config.hasSecret ? 'badge-green' : 'badge-amber'}`}>
          {config.hasSecret ? tr('secretSaved') : tr('secretMissing')}
        </span>
      </div>
      {error ? <Alert tone="warning">{error}</Alert> : null}
    </div>
  )
}

/** Destructive actions scoped to this app only. */
export function DangerZone({
  config,
  profilesCount,
  busyAny,
  onClearSecret,
  onDeleteProfile,
  tr
}: {
  config: AppProfileView
  profilesCount: number
  busyAny: boolean
  onClearSecret: () => void
  onDeleteProfile: (profile: AppProfileView) => void
  tr: Translate
}): JSX.Element {
  return (
    <div class="danger-zone">
      <div class="danger-text">
        <div class="danger-title">{tr('dangerTitle')}</div>
        <div class="setting-hint">{tr('dangerDesc')}</div>
        <div class="setting-hint">{tr('deleteHint')}</div>
      </div>
      <div class="danger-actions">
        <button
          type="button"
          class="btn btn-danger btn-sm"
          disabled={busyAny || !config.hasSecret}
          onClick={onClearSecret}
        >
          {tr('clearSecret')}
        </button>
        <button
          type="button"
          class="btn btn-danger btn-sm"
          disabled={busyAny || profilesCount <= 1}
          onClick={() => onDeleteProfile(config)}
        >
          {tr('deleteApp')}
        </button>
      </div>
      {profilesCount <= 1 ? (
        <p class="field-hint danger-footnote">{tr('deleteAppLast')}</p>
      ) : null}
    </div>
  )
}
