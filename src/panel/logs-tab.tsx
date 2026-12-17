/** @jsxImportSource preact */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import type { LogEntryView } from '../protocol'
import { describeError, frameApi, request } from './api'
import { copyText } from './clipboard'
import { Alert, EmptyState, Modal } from './components'
import type { ConsoleProps } from './console-props'
import {
  filterLogEntries,
  formatLocalTime,
  formatLogsText,
  LOG_LEVEL_FILTERS,
  type LogLevelFilter
} from './format'
import { RequestGeneration } from './state'

const STATUS_REFRESH_THROTTLE_MS = 1500

function levelLabel(level: LogLevelFilter, tr: ConsoleProps['tr']): string {
  return level === 'all' ? tr('logsFilterAll') : level.toUpperCase()
}

/** Diagnostic log viewer: in-memory worker entries, redacted at creation. */
export function LogsTab(props: ConsoleProps): JSX.Element {
  const { tr, config } = props
  const [entries, setEntries] = useState<LogEntryView[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [level, setLevel] = useState<LogLevelFilter>('all')
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)
  const gate = useRef(new RequestGeneration()).current
  const mountedRef = useRef(true)
  const profileIdRef = useRef(config.id)

  const load = useCallback(async (): Promise<void> => {
    if (!config.id) {
      gate.invalidate()
      setEntries([])
      setError(null)
      setLoading(false)
      return
    }
    const seq = gate.next()
    setLoading(true)
    setError(null)
    try {
      // Omitting profileId would read only the global ring; the page always
      // asks for the currently selected app's ring. A concrete level is passed
      // through so the worker filters the ring server-side as well.
      const result = await request('logs.list', {
        profileId: config.id,
        ...(level === 'all' ? {} : { level })
      })
      if (!gate.isCurrent(seq)) return
      if (!result.ok) {
        setError(result.error ?? tr('logsLoadFailed'))
        return
      }
      setEntries(result.entries)
    } catch (failure) {
      if (!gate.isCurrent(seq)) return
      setError(describeError(failure, tr('logsLoadFailed')))
    } finally {
      if (gate.isCurrent(seq)) setLoading(false)
    }
  }, [config.id, gate, level, tr])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      gate.invalidate()
    }
  }, [gate])

  useEffect(() => {
    profileIdRef.current = config.id
    gate.invalidate()
    setEntries([])
    setLoading(false)
    setError(null)
    setLevel('all')
    setConfirmClear(false)
    setClearing(false)
    // Reload only when the selected app changes (not on language switches).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.id, gate])

  // Fetch again whenever the selected app or the exact-level filter changes.
  useEffect(() => {
    void load()
  }, [load])

  // Throttled refresh on worker status events; never a fast polling loop.
  useEffect(() => {
    const frame = frameApi()
    if (!frame) return
    let timer: ReturnType<typeof setTimeout> | null = null
    let lastRun = 0
    const trigger = (): void => {
      lastRun = Date.now()
      timer = null
      if (mountedRef.current && profileIdRef.current === config.id) void load()
    }
    const subscription = frame.plugin.on('status.changed', () => {
      const elapsed = Date.now() - lastRun
      if (elapsed >= STATUS_REFRESH_THROTTLE_MS) {
        trigger()
      } else if (!timer) {
        timer = setTimeout(trigger, STATUS_REFRESH_THROTTLE_MS - elapsed)
      }
    })
    return () => {
      subscription.dispose()
      if (timer) clearTimeout(timer)
    }
  }, [config.id, load])

  const visible = filterLogEntries(entries, level)

  const copyVisible = async (): Promise<void> => {
    if (visible.length === 0) {
      props.notify(tr('logsCopyEmpty'), 'info')
      return
    }
    const ok = await copyText(formatLogsText(visible, (at) => formatLocalTime(at)))
    props.notify(ok ? tr('logsCopied') : tr('logsCopyFailed'), ok ? 'success' : 'danger')
  }

  const clearLogs = async (): Promise<void> => {
    if (!config.id || clearing) return
    setClearing(true)
    try {
      const result = await request('logs.clear', { profileId: config.id })
      if (!result.ok) {
        props.notify(result.error ?? tr('logsClearFailed'), 'danger')
        return
      }
      setConfirmClear(false)
      props.notify(tr('logsCleared'), 'success')
      await load()
    } catch (failure) {
      props.notify(describeError(failure, tr('logsClearFailed')), 'danger')
    } finally {
      setClearing(false)
    }
  }

  return (
    <>
      <section class="fb-card">
        <div class="fb-card-head">
          <div>
            <h3 class="fb-card-title">{tr('logsTitle')}</h3>
            <p class="fb-card-desc">{tr('logsDesc')}</p>
          </div>
          <div class="logs-head-actions">
            <span class="badge badge-green">{tr('logsRedacted')}</span>
            <button
              type="button"
              class="btn btn-sm"
              disabled={loading}
              onClick={() => void load()}
            >
              {loading ? tr('logsRefreshing') : tr('logsRefresh')}
            </button>
          </div>
        </div>

        <div class="logs-toolbar">
          <div class="filter-pills" role="group" aria-label={tr('logsLevelAria')}>
            {LOG_LEVEL_FILTERS.map((filterKey) => (
              <button
                key={filterKey}
                type="button"
                class={`filter-pill${level === filterKey ? ' is-active' : ''}`}
                aria-pressed={level === filterKey ? 'true' : 'false'}
                onClick={() => setLevel(filterKey)}
              >
                {levelLabel(filterKey, tr)}
              </button>
            ))}
          </div>
          <div class="actions">
            <button
              type="button"
              class="btn btn-sm"
              disabled={visible.length === 0}
              onClick={() => void copyVisible()}
            >
              {tr('logsCopy')}
            </button>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              disabled={!config.id || entries.length === 0 || clearing}
              onClick={() => setConfirmClear(true)}
            >
              {tr('logsClear')}
            </button>
          </div>
        </div>

        {error ? <Alert>{error}</Alert> : null}

        {entries.length === 0 && !loading && !error ? (
          <EmptyState title={tr('logsEmptyTitle')} hint={tr('logsEmptyHint')} />
        ) : visible.length === 0 && !loading && !error ? (
          <EmptyState title={tr('logsFilteredEmptyTitle')} hint={tr('logsFilteredEmptyHint')} />
        ) : (
          <div class="log-box" role="log" aria-live="off" aria-label={tr('logsTitle')}>
            {visible.map((entry) => (
              <div class="log-line" key={entry.id}>
                <span class="log-ts">{formatLocalTime(entry.at)}</span>
                <span class={`log-lvl-${entry.level}`}>[{String(entry.level).toUpperCase()}]</span>
                {entry.scope ? <span class="log-scope">[{entry.scope}]</span> : null}
                <span class="log-msg">{entry.message}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {confirmClear ? (
        <Modal
          title={tr('logsClearTitle')}
          cancelLabel={tr('cancel')}
          confirmLabel={clearing ? tr('clearing') : tr('logsClear')}
          danger
          busy={clearing}
          onCancel={() => {
            if (!clearing) setConfirmClear(false)
          }}
          onConfirm={() => void clearLogs()}
        >
          <p class="field-hint">{tr('logsClearBody')}</p>
        </Modal>
      ) : null}
    </>
  )
}
