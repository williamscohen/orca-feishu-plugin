/** @jsxImportSource preact */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import type { SessionBindingView, SessionCandidateView } from '../protocol'
import { describeError, request } from './api'
import { Alert, EmptyState, Modal } from './components'
import type { ConsoleProps } from './console-props'
import {
  BINDING_SCOPE_FILTERS,
  countBindingsByScope,
  filterBindings,
  formatRelativeTime,
  type BindingScopeFilter
} from './format'
import {
  RequestGeneration,
  sessionResponseIsCurrent,
  startSessionRequest
} from './state'

function scopeLabel(scope: SessionBindingView['scope'], tr: ConsoleProps['tr']): string {
  if (scope === 'dm') return tr('scopeDm')
  if (scope === 'group') return tr('scopeGroup')
  if (scope === 'topic') return tr('scopeTopic')
  return tr('scopeUnknown')
}

function scopeBadgeClass(scope: SessionBindingView['scope']): string {
  if (scope === 'dm') return 'badge-primary'
  if (scope === 'topic') return 'badge-amber'
  return ''
}

function bindingStatusLabel(status: SessionBindingView['status'], tr: ConsoleProps['tr']): string {
  switch (status) {
    case 'open':
      return tr('bindingOpen')
    case 'closed':
      return tr('bindingClosed')
    case 'missing':
      return tr('bindingMissing')
    default:
      return tr('bindingUnknown')
  }
}

function filterLabel(filter: BindingScopeFilter, count: number, tr: ConsoleProps['tr']): string {
  if (filter === 'all') return tr('filterAllCount', { count })
  if (filter === 'dm') return tr('filterDmCount', { count })
  if (filter === 'group') return tr('filterGroupCount', { count })
  return tr('filterTopicCount', { count })
}

/**
 * Per-app session bindings. The worker resolves scope, idleness and the live
 * Orca chat state; this view only renders them and issues rebind/reset
 * requests. It never receives or displays an App Secret.
 */
export function SessionsTab(props: ConsoleProps): JSX.Element {
  const { tr, config } = props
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
  const [query, setQuery] = useState('')
  const [scopeFilter, setScopeFilter] = useState<BindingScopeFilter>('all')
  const [now, setNow] = useState(() => Date.now())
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
        setError(result.error ?? tr('bindingsLoadFailed'))
        return
      }
      setSessions(result.sessions)
      setBotErrors(result.errors ?? [])
      setNow(Date.now())
    } catch (failure) {
      if (!sessionResponseIsCurrent(gate, seq, stamp, currentView())) return
      setSessions([])
      setError(describeError(failure, tr('bindingsLoadFailed')))
    } finally {
      if (sessionResponseIsCurrent(gate, seq, stamp, currentView())) setLoading(false)
    }
  }, [config.id, gate, tr])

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
    setQuery('')
    setScopeFilter('all')
    void load()
  }, [config.id, gate, candidateGate, actionGate, load])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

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
          setCandidatesError(result.error ?? tr('rebindLoadFailed'))
          return
        }
        setCandidates(result.chats)
      } catch (failure) {
        if (!sessionResponseIsCurrent(candidateGate, seq, stamp, currentView())) return
        setCandidatesError(describeError(failure, tr('rebindLoadFailed')))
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
          setActionError(result.error ?? tr('rebindFailed'))
          return
        }
        closeRebind()
        setNotice(tr('rebindDone'))
        await load()
      } catch (failure) {
        if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return
        setActionError(describeError(failure, tr('rebindFailed')))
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
          setActionError(result.error ?? tr('resetFailed'))
          return
        }
        setResetTarget(null)
        setNotice(tr('resetDone'))
        await load()
      } catch (failure) {
        if (!sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) return
        setActionError(describeError(failure, tr('resetFailed')))
      } finally {
        if (sessionResponseIsCurrent(actionGate, seq, stamp, currentView())) {
          setActionBusy(false)
        }
      }
    })()
  }

  const controlsDisabled = props.busyAny || actionBusy
  const counts = countBindingsByScope(sessions)
  const visible = filterBindings(sessions, query, scopeFilter)

  return (
    <>
      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('bindingsTitle')}</h3>
            <p class="fb-card-desc">{tr('bindingsDesc')}</p>
          </div>
          <button
            type="button"
            class="btn btn-sm"
            disabled={loading || controlsDisabled}
            onClick={() => void load()}
          >
            {loading ? tr('bindingsRefreshing') : tr('bindingsRefresh')}
          </button>
        </div>

        <div class="binding-toolbar">
          <input
            class="input"
            type="search"
            value={query}
            placeholder={tr('bindingsSearchPlaceholder')}
            aria-label={tr('bindingsSearchPlaceholder')}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
          <div class="filter-pills" role="group" aria-label={tr('bindingsTitle')}>
            {BINDING_SCOPE_FILTERS.map((filter) => (
              <button
                key={filter}
                type="button"
                class={`filter-pill${scopeFilter === filter ? ' is-active' : ''}`}
                aria-pressed={scopeFilter === filter ? 'true' : 'false'}
                onClick={() => setScopeFilter(filter)}
              >
                {filterLabel(filter, counts[filter], tr)}
              </button>
            ))}
          </div>
        </div>

        {error ? <Alert>{error}</Alert> : null}
        {botErrors.map((message) => (
          <Alert tone="warning" key={message}>
            {message}
          </Alert>
        ))}
        {notice ? <Alert tone="info">{notice}</Alert> : null}
        {actionError && !rebind && !resetTarget ? <Alert>{actionError}</Alert> : null}

        {sessions.length === 0 && !loading && !error ? (
          <EmptyState title={tr('bindingsEmptyTitle')} hint={tr('bindingsEmptyHint')} />
        ) : visible.length === 0 && sessions.length > 0 ? (
          <EmptyState title={tr('bindingsNoMatchTitle')} hint={tr('bindingsNoMatchHint')} />
        ) : (
          <div class="binding-list">
            {visible.map((session) => (
              <article class="binding-card" key={session.key}>
                <div class="binding-head">
                  <div class="binding-source">
                    <span class={`badge ${scopeBadgeClass(session.scope)}`}>
                      {scopeLabel(session.scope, tr)}
                    </span>
                    <strong class="binding-title">
                      {session.chatName || session.chatId}
                    </strong>
                    {session.busy ? (
                      <span class="badge badge-amber">{tr('bindingBusy')}</span>
                    ) : null}
                  </div>
                  <span
                    class={`badge${
                      !session.busy && session.status === 'open'
                        ? ' badge-green'
                        : !session.busy
                          ? ' badge-amber'
                          : ''
                    }`}
                  >
                    {session.busy
                      ? tr('bindingBusy')
                      : bindingStatusLabel(session.status, tr)}
                  </span>
                </div>
                <div class="bridge-link-row">
                  <span class="mono bridge-id">{session.chatId}</span>
                  <span class="bridge-arrow" aria-hidden="true">
                    ──→
                  </span>
                  <span>
                    <strong>{session.botName || tr('botFallback')}</strong> ·{' '}
                    {session.orcaChatTitle || session.orcaChatId}
                  </span>
                </div>
                {session.threadKey ? (
                  <div class="setting-hint">{tr('bindingThread', { thread: session.threadKey })}</div>
                ) : null}
                <div class="binding-foot">
                  <span class="setting-hint">
                    {tr('rebindLastActive', {
                      time: formatRelativeTime(session.updatedAt, now, tr)
                    })}
                  </span>
                  <div class="actions">
                    <button
                      type="button"
                      class="btn btn-sm"
                      disabled={session.busy || controlsDisabled}
                      onClick={() => openRebind(session)}
                    >
                      {tr('bindingRebind')}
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
                      {tr('bindingReset')}
                    </button>
                  </div>
                </div>
                {session.busy ? (
                  <p class="field-hint">{tr('bindingBusyHint')}</p>
                ) : null}
              </article>
            ))}
          </div>
        )}
        <p class="field-hint">{tr('bindingsFootHint')}</p>
      </section>

      {rebind ? (
        <Modal
          title={tr('rebindTitle')}
          cancelLabel={tr('cancel')}
          confirmLabel={
            actionBusy
              ? tr('rebindSaving')
              : selectedTarget
                ? tr('rebindConfirm')
                : tr('rebindSelect')
          }
          busy={actionBusy || candidatesLoading}
          onCancel={closeRebind}
          onConfirm={confirmRebind}
        >
          <p class="field-hint">
            {scopeLabel(rebind.scope, tr)} · {rebind.chatName || rebind.chatId} · Bot{' '}
            {rebind.botName}
          </p>
          <p class="field-hint">{tr('rebindHint')}</p>
          {candidatesError ? <Alert tone="warning">{candidatesError}</Alert> : null}
          {actionError ? <Alert>{actionError}</Alert> : null}
          {candidatesLoading ? (
            <p class="field-hint">{tr('rebindLoading')}</p>
          ) : candidates.length === 0 && !candidatesError ? (
            <EmptyState title={tr('rebindEmptyTitle')} hint={tr('rebindEmptyHint')} />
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
                      ? tr('rebindLastActive', {
                          time: formatRelativeTime(chat.lastActivityAt, now, tr)
                        })
                      : chat.id}
                  </span>
                  {chat.occupied === true ? (
                    <span class="badge badge-amber">{tr('rebindOccupied')}</span>
                  ) : null}
                </label>
              ))}
            </div>
          )}
        </Modal>
      ) : null}

      {resetTarget ? (
        <Modal
          title={tr('resetTitle')}
          cancelLabel={tr('cancel')}
          confirmLabel={actionBusy ? tr('resetting') : tr('resetConfirm')}
          danger
          busy={actionBusy}
          onCancel={() => {
            if (!actionBusy) setResetTarget(null)
          }}
          onConfirm={confirmReset}
        >
          <p class="field-hint">
            {tr('resetBody', {
              scope: scopeLabel(resetTarget.scope, tr),
              chat: resetTarget.chatName || resetTarget.chatId
            })}
          </p>
          {actionError ? <Alert>{actionError}</Alert> : null}
        </Modal>
      ) : null}
    </>
  )
}
