/** @jsxImportSource preact */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import type { BotView, ConfigView, LastRefused, QrDomain, StatusView } from '../protocol'
import { describeError, frameApi, openExternal, request } from './api'
import { Alert, BrandMark, Modal, Skeleton, StatusPill, Toast } from './components'
import { Settings, type SettingsTab } from './settings'
import { Setup, type SetupTab } from './setup'
import {
  CONNECTION_LABEL,
  CONNECTION_TONE,
  appendAllowedId,
  decideView,
  draftFromConfig,
  draftToInput,
  INITIAL_QR_STATE,
  isConfigDirty,
  qrReducer,
  type DraftConfig,
  type PanelView,
  type QrState
} from './state'

const EMPTY_CONFIG: ConfigView = {
  appId: '',
  domain: 'feishu',
  botName: '',
  dmAllowlist: [],
  groupsEnabled: false,
  groupAllowlist: [],
  groupSenderAllowlist: [],
  groupReplyMode: 'in-place',
  routableBots: [],
  onItReaction: true,
  showProgress: false,
  replyTimeoutMinutes: 2,
  hasSecret: false
}

type ToastTone = 'success' | 'danger' | 'info'
interface ToastState {
  id: number
  text: string
  tone: ToastTone
}

export function App(): JSX.Element {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [view, setView] = useState<PanelView>('setup')
  const [config, setConfig] = useState<ConfigView>(EMPTY_CONFIG)
  const [status, setStatus] = useState<StatusView | null>(null)
  const [draft, setDraft] = useState<DraftConfig>(() => draftFromConfig(EMPTY_CONFIG))
  const [qrDomain, setQrDomain] = useState<QrDomain>('feishu')
  const [qr, dispatchQr] = useReducer(qrReducer, INITIAL_QR_STATE)

  const [setupTab, setSetupTab] = useState<SetupTab>('qr')
  const [secretInput, setSecretInput] = useState('')
  const [setupError, setSetupError] = useState<string | null>(null)
  const [secretBusy, setSecretBusy] = useState(false)

  const [settingsTab, setSettingsTab] = useState<SettingsTab>('connect')
  const [settingsError, setSettingsError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [authMethod, setAuthMethod] = useState('未配置')

  const [bots, setBots] = useState<BotView[]>([])
  const [botsError, setBotsError] = useState<string | null>(null)
  const [botsLoading, setBotsLoading] = useState(false)

  const [confirmClear, setConfirmClear] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const qrRef = useRef<QrState>(qr)
  qrRef.current = qr

  const showToast = useCallback((text: string, tone: ToastTone = 'info'): void => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ id: Date.now(), text, tone })
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
    }
  }, [])

  const refreshBots = useCallback(
    async (announce: boolean): Promise<void> => {
      setBotsLoading(true)
      try {
        const result = await request('bots.list')
        setBots(result.bots)
        setBotsError(result.error ?? null)
        if (announce) {
          if (result.error) showToast(`读取 Bot 列表失败：${result.error}`, 'danger')
          else showToast(`已刷新，共 ${result.bots.length} 个 Bot。`, 'success')
        }
      } catch (error) {
        const message = describeError(error)
        setBotsError(message)
        if (announce) showToast(message, 'danger')
      } finally {
        setBotsLoading(false)
      }
    },
    [showToast]
  )

  const applyConfig = useCallback((next: ConfigView): void => {
    setConfig(next)
    setDraft(draftFromConfig(next))
    setQrDomain(next.domain)
  }, [])

  useEffect(() => {
    let mounted = true
    void (async () => {
      try {
        const [configView, statusView] = await Promise.all([
          request('config.get'),
          request('status.get')
        ])
        if (!mounted) return
        applyConfig(configView)
        setStatus(statusView)
        setView(decideView(configView))
        setAuthMethod(configView.appId.trim() ? '已配置' : '未配置')
        setLoading(false)
        await refreshBots(false)
      } catch (error) {
        if (!mounted) return
        setLoadError(describeError(error))
        setLoading(false)
      }
    })()
    return () => {
      mounted = false
    }
  }, [applyConfig, refreshBots])

  useEffect(() => {
    const frame = frameApi()
    if (!frame) return
    const subscriptions = [
      frame.plugin.on('status.changed', (next) => setStatus(next)),
      frame.plugin.on('config.changed', (next) => applyConfig(next)),
      frame.plugin.on('qr.update', (event) => {
        dispatchQr({ type: 'update', event })
        if (event.status !== 'success') return
        setAuthMethod('一键授权')
        setSetupError(null)
        showToast('授权成功，App Secret 已保存到系统密钥库', 'success')
        void (async () => {
          try {
            const [nextConfig, nextStatus] = await Promise.all([
              request('config.get'),
              request('status.get')
            ])
            applyConfig(nextConfig)
            setStatus(nextStatus)
            setView(decideView(nextConfig))
          } catch (error) {
            showToast(describeError(error), 'danger')
          }
        })()
      })
    ]
    return () => {
      for (const subscription of subscriptions) subscription.dispose()
    }
  }, [applyConfig, showToast])

  // Closing the panel mid-scan stops the SDK session; fire-and-forget.
  useEffect(() => {
    return () => {
      const session = qrRef.current.session
      if (session) void request('qr.cancel', { sessionId: session.sessionId }).catch(() => undefined)
    }
  }, [])

  const patchDraft = useCallback((patch: Partial<DraftConfig>): void => {
    setDraft((previous) => ({ ...previous, ...patch }))
  }, [])

  const dirty = useMemo(() => isConfigDirty(draft, config), [draft, config])
  const configured = config.appId.trim() !== '' && config.hasSecret
  const canOpenExternal = Boolean(frameApi()?.shell)

  const refreshConfig = useCallback(async (): Promise<ConfigView> => {
    const next = await request('config.get')
    applyConfig(next)
    return next
  }, [applyConfig])

  const refreshStatus = useCallback(async (): Promise<void> => {
    try {
      setStatus(await request('status.get'))
    } catch {
      // Keep the last status.
    }
  }, [])

  const startQr = useCallback(async (): Promise<void> => {
    dispatchQr({ type: 'start' })
    setSetupError(null)
    try {
      const result = await request('qr.start', { domain: qrDomain })
      if (result.ok && result.sessionId && result.authUrl) {
        dispatchQr({
          type: 'ready',
          session: {
            sessionId: result.sessionId,
            authUrl: result.authUrl,
            ...(result.qrDataUri ? { qrDataUri: result.qrDataUri } : {}),
            ...(result.expireIn !== undefined ? { expireIn: result.expireIn } : {})
          }
        })
      } else {
        dispatchQr({ type: 'failed', error: result.error ?? '生成授权链接失败。' })
      }
    } catch (error) {
      dispatchQr({ type: 'failed', error: describeError(error) })
    }
  }, [qrDomain])

  const cancelQr = useCallback(async (): Promise<void> => {
    const session = qrRef.current.session
    if (!session) return
    dispatchQr({ type: 'cancel-requested' })
    try {
      await request('qr.cancel', { sessionId: session.sessionId })
    } catch (error) {
      dispatchQr({ type: 'failed', error: describeError(error) })
    }
  }, [])

  const openAuthUrl = useCallback(
    (url: string): void => {
      void (async () => {
        try {
          const opened = await openExternal(url)
          if (!opened) showToast('未打开浏览器（可能已取消）。', 'info')
        } catch (error) {
          showToast(describeError(error), 'danger')
        }
      })()
    },
    [showToast]
  )

  const saveSecret = useCallback(async (): Promise<void> => {
    const value = secretInput.trim()
    if (!value) {
      setSetupError('请先输入 App Secret。')
      return
    }
    setSecretBusy(true)
    setSetupError(null)
    try {
      const result = await request('secret.set', { value })
      if (!result.ok) {
        setSetupError(result.error ?? '保存密钥失败。')
        return
      }
      setConfig((previous) => ({ ...previous, hasSecret: true }))
      setSecretInput('')
      showToast('App Secret 已保存到系统密钥库。', 'success')
      await refreshStatus()
    } catch (error) {
      setSetupError(describeError(error))
    } finally {
      setSecretBusy(false)
    }
  }, [refreshStatus, secretInput, showToast])

  const clearSecret = useCallback(async (): Promise<void> => {
    setBusy(true)
    setSetupError(null)
    setSettingsError(null)
    try {
      const result = await request('secret.clear')
      if (!result.ok) {
        const message = result.error ?? '清除密钥失败。'
        if (view === 'setup') setSetupError(message)
        else setSettingsError(message)
        return
      }
      setConfig((previous) => ({ ...previous, hasSecret: false }))
      setConfirmClear(false)
      showToast('App Secret 已清除。', 'success')
      await refreshStatus()
    } catch (error) {
      const message = describeError(error)
      if (view === 'setup') setSetupError(message)
      else setSettingsError(message)
    } finally {
      setBusy(false)
    }
  }, [refreshStatus, showToast, view])

  const saveAndEnter = useCallback(async (): Promise<void> => {
    if (!draft.appId.trim()) return
    setBusy(true)
    setSetupError(null)
    try {
      const saved = await request('config.save', { ...draftToInput(draft), skipReconnect: true })
      if (!saved.ok) {
        setSetupError(saved.error ?? '保存配置失败。')
        return
      }
      await refreshConfig()
      setAuthMethod('手动填写')
      setView('settings')
      setSettingsTab('connect')
      showToast('配置已保存。', 'success')
    } catch (error) {
      setSetupError(describeError(error))
    } finally {
      setBusy(false)
    }
  }, [draft, refreshConfig, showToast])

  const save = useCallback(async (): Promise<void> => {
    setBusy(true)
    setSettingsError(null)
    try {
      const saved = await request('config.save', draftToInput(draft))
      if (!saved.ok) {
        setSettingsError(saved.error ?? '保存配置失败。')
        return
      }
      await refreshConfig()
      await refreshStatus()
      showToast('配置已保存。', 'success')
    } catch (error) {
      setSettingsError(describeError(error))
    } finally {
      setBusy(false)
    }
  }, [draft, refreshConfig, refreshStatus, showToast])

  const connect = useCallback(async (): Promise<void> => {
    setBusy(true)
    setSettingsError(null)
    try {
      // Save first so the connection uses what is on screen. skipReconnect
      // keeps the save from opening a second connection.
      const saved = await request('config.save', { ...draftToInput(draft), skipReconnect: true })
      if (!saved.ok) {
        setSettingsError(saved.error ?? '保存配置失败。')
        return
      }
      await refreshConfig()
      const result = await request('bridge.connect')
      if (!result.ok) {
        setSettingsError(result.error ?? '连接失败。')
        showToast(result.error ?? '连接失败。', 'danger')
      } else {
        showToast('已发起连接。', 'success')
      }
      await refreshStatus()
    } catch (error) {
      const message = describeError(error)
      setSettingsError(message)
      showToast(message, 'danger')
    } finally {
      setBusy(false)
    }
  }, [draft, refreshConfig, refreshStatus, showToast])

  const disconnect = useCallback(async (): Promise<void> => {
    setBusy(true)
    setSettingsError(null)
    try {
      const result = await request('bridge.disconnect')
      if (!result.ok) {
        setSettingsError(result.error ?? '断开失败。')
        showToast(result.error ?? '断开失败。', 'danger')
      } else {
        showToast('已断开连接。', 'success')
      }
      await refreshStatus()
    } catch (error) {
      const message = describeError(error)
      setSettingsError(message)
      showToast(message, 'danger')
    } finally {
      setBusy(false)
    }
  }, [refreshStatus, showToast])

  const allowRefused = useCallback(
    (refused: LastRefused): void => {
      patchDraft(
        refused.kind === 'dm'
          ? { dmAllowlist: appendAllowedId(draft.dmAllowlist, refused.id) }
          : refused.kind === 'group-sender'
            ? {
                groupSenderAllowlist: appendAllowedId(
                  draft.groupSenderAllowlist,
                  refused.id
                )
              }
            : { groupAllowlist: appendAllowedId(draft.groupAllowlist, refused.id) }
      )
      showToast('已加入草稿，保存后生效。', 'info')
    },
    [
      draft.dmAllowlist,
      draft.groupAllowlist,
      draft.groupSenderAllowlist,
      patchDraft,
      showToast
    ]
  )

  const state = status?.state ?? 'disconnected'
  const topbarState = (
    <StatusPill tone={CONNECTION_TONE[state]} dot>
      {CONNECTION_LABEL[state]}
    </StatusPill>
  )

  return (
    <div class="app">
      <header class="topbar">
        <div class="brand">
          <span class="brand-icon">
            <BrandMark />
          </span>
          <span class="brand-name">Feishu Bridge</span>
        </div>
        <div class="topbar-actions">
          {view === 'setup' && configured ? (
            <button type="button" class="btn btn-sm" onClick={() => setView('settings')}>
              返回设置
            </button>
          ) : null}
          {topbarState}
        </div>
      </header>

      <main class="content">
        {loading ? (
          <div class="stack">
            <Skeleton width="46%" height="26px" />
            <Skeleton width="100%" height="92px" />
            <Skeleton width="100%" height="180px" />
            <Skeleton width="82%" height="120px" />
          </div>
        ) : loadError ? (
          <Alert>{loadError}</Alert>
        ) : view === 'setup' ? (
          <Setup
            config={config}
            status={status}
            draft={draft}
            onDraftChange={patchDraft}
            tab={setupTab}
            onTab={(tab) => {
              setSetupTab(tab)
              setSetupError(null)
            }}
            qrDomain={qrDomain}
            onQrDomain={setQrDomain}
            qr={qr}
            busy={busy || secretBusy}
            secretBusy={secretBusy}
            secretInput={secretInput}
            onSecretInput={setSecretInput}
            error={setupError}
            canOpenExternal={canOpenExternal}
            onStartQr={() => void startQr()}
            onCancelQr={() => void cancelQr()}
            onOpenAuthUrl={openAuthUrl}
            onSaveSecret={() => void saveSecret()}
            onClearSecret={() => setConfirmClear(true)}
            onSaveAndEnter={() => void saveAndEnter()}
          />
        ) : (
          <Settings
            config={config}
            status={status}
            draft={draft}
            onDraftChange={patchDraft}
            dirty={dirty}
            bots={bots}
            botsError={botsError}
            botsLoading={botsLoading}
            tab={settingsTab}
            onTab={setSettingsTab}
            busy={busy}
            authMethod={authMethod}
            error={settingsError}
            onSave={() => void save()}
            onConnect={() => void connect()}
            onDisconnect={() => void disconnect()}
            onRefreshBots={() => void refreshBots(true)}
            onReauthorize={() => {
              setSetupTab('qr')
              setSetupError(null)
              setView('setup')
            }}
            onManualSetup={() => {
              setSetupTab('manual')
              setSetupError(null)
              setView('setup')
            }}
            onClearSecret={() => setConfirmClear(true)}
            onAllowRefused={allowRefused}
          />
        )}
      </main>

      {confirmClear ? (
        <Modal
          title="清除 App Secret？"
          confirmLabel={busy ? '正在清除…' : '清除'}
          danger
          busy={busy}
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => void clearSecret()}
        >
          密钥会从系统密钥库删除，Feishu 连接将无法继续使用。白名单、Bot 选择等其他配置会保留。
        </Modal>
      ) : null}

      {toast ? <Toast text={toast.text} tone={toast.tone} /> : null}
    </div>
  )
}
