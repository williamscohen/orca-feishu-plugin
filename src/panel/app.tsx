/** @jsxImportSource preact */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import type {
  AppProfileView,
  BackupPreview,
  BotView,
  ConfigInput,
  ConfigView,
  LastRefused,
  ProfileMutationResult,
  QrDomain,
  RefusedEntry,
  StatusView
} from '../protocol'
import { describeError, frameApi, openExternal, request } from './api'
import { Alert, BrandMark, Modal, Skeleton, StatusPill, Toast } from './components'
import type { AuthMethod, AutosaveStatus, ConsoleTab, ThemeChoice } from './console-props'
import { safeAvatarDataUri } from './format'
import {
  THEME_STORAGE_KEY,
  loadLanguage,
  makeT,
  readStoredChoice,
  saveLanguage,
  type Lang,
  type Translate
} from './i18n'
import { Console } from './settings'
import { Setup, type SetupTab } from './setup'
import {
  CONNECTION_TONE,
  SaveQueue,
  appendRefusedToDraft,
  blankCleanupNotice,
  blankProfileIds,
  buildDiscreteSaveInput,
  buildRefusedSaveInput,
  buildTextSaveInput,
  countDirtyTextKeys,
  decideView,
  draftFromConfig,
  draftToInput,
  INITIAL_QR_STATE,
  isBlankProfile,
  isDiscreteDraftKey,
  isSafeExternalUrl,
  isUnconfiguredProfile,
  mergeConfigIntoDraft,
  PendingDiscreteTracker,
  profileById,
  profileLabel,
  qrReducer,
  revertTextDraft,
  rollbackDiscreteDraft,
  saveTargetProfile,
  setupDeleteNeedsOwnerConfirm,
  statusForProfile,
  textKeyForRefused,
  withTextDraft,
  type DiscreteDraftKey,
  type DraftConfig,
  type PanelView,
  type QrState
} from './state'

const EMPTY_CONFIG: ConfigView = { apps: [], activeProfileId: '' }

const EMPTY_PROFILE: AppProfileView = {
  id: '',
  name: '',
  enabled: true,
  appId: '',
  domain: 'feishu',
  botName: '',
  dmAllowlist: [],
  groupsEnabled: false,
  groupAllowlist: [],
  groupSenderAllowlist: [],
  groupReplyMode: 'in-place',
  groupThreadMode: false,
  routableBots: [],
  onItReaction: true,
  showProgress: false,
  replyTimeoutMinutes: 2,
  asyncPushEnabled: true,
  asyncWaitNoticeDm: '',
  asyncWaitNoticeGroup: '',
  asyncReplyTitleMode: 'default',
  asyncReplyTitleCustom: '',
  itemCardsEnabled: true,
  imageTransferEnabled: true,
  fileTransferEnabled: true,
  docReadingEnabled: true,
  replyCardMode: 'smart',
  streamingReplyEnabled: true,
  replyCardMetaFooter: false,
  groupRecentContextMessages: 0,
  groupRecentContextOverrides: [],
  groupContextMode: 'incremental',
  groupReadOnlyAllowlist: [],
  needsYouHoldWhenActive: false,
  needsYouIdleMinutes: 5,
  needsYouHoldMaxMinutes: 10,
  needsYouUrgentMode: 'off',
  needsYouUrgentAfterMinutes: 10,
  groupThreadSticky: false,
  hasSecret: false,
  revision: 0
}

const CONNECTION_KEYS: Record<string, string> = {
  connected: 'connConnected',
  connecting: 'connConnecting',
  disconnected: 'connDisconnected',
  error: 'connError'
}

type ToastTone = 'success' | 'danger' | 'info'
interface ToastState {
  id: number
  text: string
  tone: ToastTone
}

/** An action that leaves the settings form while a whitelist draft is dirty. */
type LeaveIntent = 'connect' | 'disconnect' | 'reauthorize' | 'manual'

type PendingLeave =
  | { kind: 'action'; intent: LeaveIntent }
  | { kind: 'switch'; profileId: string }
  | { kind: 'remove'; profileId: string }
  | { kind: 'add' }

/** Downloads a file when the sandbox webview allows it; false lets the caller copy instead. */
function downloadText(text: string, filename: string): boolean {
  try {
    if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') return false
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.rel = 'noopener'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  } catch {
    return false
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return false
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function App(): JSX.Element {
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [view, setView] = useState<PanelView>('setup')
  const [config, setConfig] = useState<ConfigView>(EMPTY_CONFIG)
  const [activeProfileId, setActiveProfileId] = useState('')
  const [status, setStatus] = useState<StatusView | null>(null)
  const [draft, setDraft] = useState<DraftConfig>(() => draftFromConfig(EMPTY_PROFILE))
  const [qrDomain, setQrDomain] = useState<QrDomain>('feishu')
  const [qr, dispatchQr] = useReducer(qrReducer, INITIAL_QR_STATE)
  /** Adding a brand-new app: setup runs before a profile exists. */
  const [addingApp, setAddingApp] = useState(false)

  const [setupTab, setSetupTab] = useState<SetupTab>('qr')
  const [secretInput, setSecretInput] = useState('')
  const [setupError, setSetupError] = useState<string | null>(null)
  const [secretBusy, setSecretBusy] = useState(false)

  const [settingsTab, setSettingsTab] = useState<ConsoleTab>('overview')
  const [settingsError, setSettingsError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [savingText, setSavingText] = useState(false)
  const [authMethod, setAuthMethod] = useState<AuthMethod>('unset')
  const [lang, setLang] = useState<Lang>(() => loadLanguage())
  const tr: Translate = useMemo(() => makeT(lang), [lang])
  const [theme, setTheme] = useState<ThemeChoice>(() =>
    readStoredChoice<ThemeChoice>(THEME_STORAGE_KEY, ['auto', 'light', 'dark'], 'auto')
  )
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>('ready')
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [bots, setBots] = useState<BotView[]>([])
  const [botsError, setBotsError] = useState<string | null>(null)
  const [botsLoading, setBotsLoading] = useState(false)

  const [confirmClear, setConfirmClear] = useState(false)
  const [confirmCleanup, setConfirmCleanup] = useState(false)
  const [pendingLeave, setPendingLeave] = useState<PendingLeave | null>(null)
  const [pendingDelete, setPendingDelete] = useState<AppProfileView | null>(null)
  /**
   * Setup deletion refused because the app became partially configured between
   * render and click. This second, explicit owner confirmation performs the
   * unconditional delete that the unreachable settings page would have done.
   */
  const [pendingForceDelete, setPendingForceDelete] = useState<AppProfileView | null>(null)
  const [pendingImport, setPendingImport] = useState<{
    json: string
    preview: BackupPreview
  } | null>(null)
  const [backupText, setBackupText] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const qrRef = useRef<QrState>(qr)
  qrRef.current = qr
  const configRef = useRef<ConfigView>(config)
  const draftRef = useRef<DraftConfig>(draft)
  const activeIdRef = useRef('')
  const profileRef = useRef<AppProfileView>(EMPTY_PROFILE)
  const statusRef = useRef<StatusView | null>(status)
  statusRef.current = status
  /** Saves run one at a time so rapid toggles cannot overwrite each other. */
  const saveQueue = useRef(new SaveQueue())
  /**
   * Stable identity and per-profile sequence for this panel's save queue. The
   * server uses both to recognize a queued sibling write as sequential, not as
   * a stale snapshot from another panel.
   */
  const saveClientIdRef = useRef('')
  if (!saveClientIdRef.current) {
    saveClientIdRef.current = `panel-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2)}`
  }
  const saveSeqRef = useRef(new Map<string, number>())
  /** Synchronous re-entry guard: state alone can lag behind a double click. */
  const savingTextRef = useRef(false)
  /** Synchronous guard for the connection buttons (D3). */
  const connectBusyRef = useRef(false)
  /**
   * How many queued saves still carry each discrete key, isolated per profile.
   * Only these keep their optimistic value when a server config arrives;
   * server normalization wins for every key that is not in flight.
   */
  const pendingDiscreteRef = useRef(new PendingDiscreteTracker())
  const hotkeyState = useRef({
    textDirty: false,
    busy: false,
    saveText: (): Promise<boolean> => Promise.resolve(false)
  })

  const showToast = useCallback((text: string, tone: ToastTone = 'info'): void => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ id: Date.now(), text, tone })
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current)
    }
  }, [])

  useEffect(() => {
    saveLanguage(lang)
  }, [lang])

  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // Cosmetic preference only.
    }
    document.documentElement.dataset.fbTheme = theme
  }, [theme])

  const flashAutosave = useCallback((status: AutosaveStatus): void => {
    setAutosaveStatus(status)
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current)
    if (status === 'saved') {
      autosaveTimer.current = setTimeout(() => setAutosaveStatus('ready'), 1700)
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
          if (result.error) showToast(tr('botsLoadFailed', { error: result.error }), 'danger')
          else showToast(tr('botsRefreshDone', { count: result.bots.length }), 'success')
        }
      } catch (error) {
        const message = describeError(error, tr('openFailed'))
        setBotsError(message)
        if (announce) showToast(message, 'danger')
      } finally {
        setBotsLoading(false)
      }
    },
    [showToast, tr]
  )

  const commitConfig = useCallback((next: ConfigView): void => {
    configRef.current = next
    setConfig(next)
  }, [])

  const commitDraft = useCallback((next: DraftConfig): void => {
    draftRef.current = next
    setDraft(next)
  }, [])

  const selectProfile = useCallback(
    (profile: AppProfileView): void => {
      activeIdRef.current = profile.id
      profileRef.current = profile
      setActiveProfileId(profile.id)
      commitDraft(draftFromConfig(profile))
      setQrDomain(profile.domain)
    },
    [commitDraft]
  )

  /** First load or a profile deletion: everything starts from the server. */
  const resetFromServer = useCallback(
    (next: ConfigView, preferredId?: string | null): AppProfileView | null => {
      const chosen = profileById(next, preferredId ?? activeIdRef.current)
      commitConfig(next)
      if (chosen) selectProfile(chosen)
      return chosen
    },
    [commitConfig, selectProfile]
  )

  /**
   * Every later server update (config.changed, refreshConfig, QR success) keeps
   * dirty textarea drafts and in-flight optimistic controls intact, but only
   * for the profile that is currently selected.
   */
  const mergeFromServer = useCallback(
    (next: ConfigView): void => {
      const previous = profileRef.current
      const chosen = profileById(next, activeIdRef.current) ?? next.apps[0] ?? null
      commitConfig(next)
      if (!chosen) return
      if (chosen.id !== previous.id) {
        selectProfile(chosen)
        return
      }
      // Only the selected app's own in-flight keys may hold an optimistic value.
      const pending = pendingDiscreteRef.current.keysFor(chosen.id)
      const merged = mergeConfigIntoDraft(nextProfile(next, chosen.id), draftRef.current, previous, pending)
      profileRef.current = chosen
      commitDraft(merged)
      setQrDomain(chosen.domain)
    },
    [commitConfig, commitDraft, selectProfile]
  )

  useEffect(() => {
    let mounted = true
    void (async () => {
      try {
        const [configView, statusView] = await Promise.all([
          request('config.get'),
          request('status.get')
        ])
        if (!mounted) return
        const chosen = resetFromServer(configView)
        setStatus(statusView)
        setView(chosen ? decideView(chosen) : 'setup')
        setAuthMethod(chosen?.appId.trim() ? 'configured' : 'unset')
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
  }, [resetFromServer, refreshBots])

  const applyQrSuccess = useCallback(
    async (profileId?: string, appId?: string): Promise<void> => {
      try {
        const [nextConfig, nextStatus] = await Promise.all([
          request('config.get'),
          request('status.get')
        ])
        setStatus(nextStatus)
        const preferred =
          profileId ??
          (appId ? nextConfig.apps.find((app) => app.appId === appId)?.id : undefined) ??
          nextConfig.apps[nextConfig.apps.length - 1]?.id
        const chosen = resetFromServer(nextConfig, preferred ?? null)
        setAddingApp(false)
        setView(chosen ? decideView(chosen) : 'setup')
      } catch (error) {
        showToast(describeError(error), 'danger')
      }
    },
    [resetFromServer, showToast]
  )

  useEffect(() => {
    const frame = frameApi()
    if (!frame) return
    const subscriptions = [
      frame.plugin.on('status.changed', (next) => setStatus(next)),
      frame.plugin.on('config.changed', (next) => mergeFromServer(next)),
      frame.plugin.on('qr.update', (event) => {
        dispatchQr({ type: 'update', event })
        if (event.status !== 'success') return
        setAuthMethod('qr')
        setSetupError(null)
        showToast(tr('qrAuthorizedToast'), 'success')
        void applyQrSuccess(event.profileId, event.appId)
      })
    ]
    return () => {
      for (const subscription of subscriptions) subscription.dispose()
    }
  }, [applyQrSuccess, mergeFromServer, showToast, tr])

  // Closing the panel mid-scan stops the SDK session; fire-and-forget.
  useEffect(() => {
    return () => {
      const session = qrRef.current.session
      if (session) void request('qr.cancel', { sessionId: session.sessionId }).catch(() => undefined)
    }
  }, [])

  const patchDraft = useCallback(
    (patch: Partial<DraftConfig>): void => {
      commitDraft({ ...draftRef.current, ...patch })
    },
    [commitDraft]
  )

  const profile = useMemo(() => profileById(config, activeProfileId), [config, activeProfileId])
  const profileStatus = useMemo(
    () => statusForProfile(status, profile?.id ?? null),
    [status, profile?.id]
  )
  const textDirtyGroups = useMemo(
    () => (profile ? countDirtyTextKeys(draft, profile) : 0),
    [draft, profile]
  )
  const textDirty = textDirtyGroups > 0
  const configured = Boolean(profile && profile.appId.trim() !== '' && profile.hasSecret)
  const canOpenExternal = Boolean(frameApi()?.shell)
  const busyAny = busy || savingText
  const profiles = config.apps
  /** Blank profiles other than the selected one; the batched cleanup target. */
  const removableBlankCount = useMemo(
    () => blankProfileIds(profiles).filter((id) => id !== activeProfileId).length,
    [profiles, activeProfileId]
  )

  const refreshConfig = useCallback(async (): Promise<ConfigView> => {
    const next = await request('config.get')
    mergeFromServer(next)
    return next
  }, [mergeFromServer])

  const refreshStatus = useCallback(async (): Promise<void> => {
    try {
      setStatus(await request('status.get'))
    } catch {
      // Keep the last status.
    }
  }, [])

  /** Runs one task after every earlier queued task, never concurrently. */
  const runExclusive = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    return saveQueue.current.run(task)
  }, [])

  /** Drops one reference for each discrete key the finished save carried. */
  const releasePending = useCallback(
    (profileId: string, keys: readonly DiscreteDraftKey[]): void => {
      pendingDiscreteRef.current.release(profileId, keys)
    },
    []
  )

  /**
   * Queues one config.save after every earlier save. The profile is captured at
   * call time, so a save started for one app always writes that app even if the
   * server answers after the user selected another one. The builder receives
   * the captured profile as read from the newest saved config; if that profile
   * was deleted meanwhile the queued save aborts instead of writing app B's
   * values into app A.
   */
  const enqueueSave = useCallback(
    (
      build: (saved: AppProfileView) => ConfigInput | null,
      options: {
        successToast?: string
        onSuccess?: () => void
        onFailure?: (message: string) => void
        /** Discrete keys this save carries; released before the refresh. */
        pendingKeys?: readonly DiscreteDraftKey[]
        /** Config fields whose values this queued write actually owns. */
        changedFields?: readonly string[]
        /** Save a specific app (rail switch) instead of the selected one. */
        targetProfileId?: string
      } = {}
    ): Promise<boolean> => {
      const profileId = options.targetProfileId ?? activeIdRef.current
      // Assigned when the write is queued, not when it finally runs: two saves
      // started before the first commit share a base revision but have strict
      // consecutive sequence numbers.
      const clientId = saveClientIdRef.current
      const clientSeq = (saveSeqRef.current.get(profileId) ?? 0) + 1
      saveSeqRef.current.set(profileId, clientSeq)
      return runExclusive(async (): Promise<boolean> => {
        let released = false
        const release = (): void => {
          if (released) return
          released = true
          releasePending(profileId, options.pendingKeys ?? [])
        }
        try {
          const savedProfile = saveTargetProfile(configRef.current, profileId)
          if (!savedProfile) {
            release()
            options.onFailure?.(tr('targetMissing'))
            return false
          }
          const built = build(savedProfile)
          if (!built) {
            release()
            return false
          }
          setAutosaveStatus('saving')
          const saved = await request('config.save', {
            ...built,
            ...(profileId ? { profileId } : {}),
            baseRevision: savedProfile.revision ?? 0,
            clientId,
            clientSeq,
            ...(options.changedFields ? { changedFields: [...options.changedFields] } : {})
          })
          // The request is settled: later server reads must see the server's
          // value, so the optimistic hold is dropped before the refresh.
          release()
          if (!saved.ok) {
            const message = saved.error ?? tr('saveFailed')
            flashAutosave('error')
            options.onFailure?.(message)
            return false
          }
          await refreshConfig()
          await refreshStatus()
          flashAutosave('saved')
          if (options.successToast) showToast(options.successToast, 'success')
          options.onSuccess?.()
          return true
        } catch (error) {
          release()
          flashAutosave('error')
          options.onFailure?.(describeError(error, tr('saveFailed')))
          return false
        }
      })
    },
    [flashAutosave, refreshConfig, refreshStatus, releasePending, runExclusive, showToast, tr]
  )

  /** Optimistically applies a discrete control, then saves it in the queue. */
  const autoSave = useCallback(
    (patch: Partial<DraftConfig>): void => {
      const profileId = activeIdRef.current
      const keys = Object.keys(patch).filter(isDiscreteDraftKey) as DiscreteDraftKey[]
      pendingDiscreteRef.current.retain(profileId, keys)
      commitDraft({ ...draftRef.current, ...patch })
      setSettingsError(null)
      // Only this patch is captured. The base config is read from the captured
      // profile when the queued request runs, so neither an earlier failed
      // field nor another app's draft is ever re-sent with it.
      void enqueueSave((saved) => buildDiscreteSaveInput(saved, patch), {
        successToast: tr('autoSavedToast'),
        pendingKeys: keys,
        changedFields: keys,
        onFailure: (message) => {
          // Roll back only while that app is still on screen; a failure for app
          // A must not rewrite the draft of app B the user has switched to.
          if (activeIdRef.current === profileId) {
            const target = saveTargetProfile(configRef.current, profileId)
            if (target) {
              commitDraft(rollbackDiscreteDraft(draftRef.current, patch, target, keys))
            }
          }
          setSettingsError(message)
          showToast(message, 'danger')
        }
      })
    },
    [commitDraft, enqueueSave, showToast, tr]
  )

  /** Saves the allowlist textareas and custom text drafts; ignores re-entry while in flight. */
  const saveText = useCallback((): Promise<boolean> => {
    if (savingTextRef.current) return Promise.resolve(false)
    savingTextRef.current = true
    setSavingText(true)
    setSettingsError(null)
    // Snapshot the text at click time, then merge it onto the newest saved
    // snapshot when the queued save runs so discrete auto-saves are included.
    const text = {
      dmAllowlist: draftRef.current.dmAllowlist,
      groupAllowlist: draftRef.current.groupAllowlist,
      groupSenderAllowlist: draftRef.current.groupSenderAllowlist,
      groupRecentContextOverrides: draftRef.current.groupRecentContextOverrides,
      groupReadOnlyAllowlist: draftRef.current.groupReadOnlyAllowlist,
      asyncWaitNoticeDm: draftRef.current.asyncWaitNoticeDm,
      asyncWaitNoticeGroup: draftRef.current.asyncWaitNoticeGroup,
      asyncReplyTitleCustom: draftRef.current.asyncReplyTitleCustom
    }
    return enqueueSave(
      (saved) => buildTextSaveInput(saved, { ...draftFromConfig(saved), ...text }),
      {
        successToast: tr('savedToast'),
        changedFields: [
          'dmAllowlist',
          'groupAllowlist',
          'groupSenderAllowlist',
          'groupRecentContextOverrides',
          'groupReadOnlyAllowlist',
          'asyncWaitNoticeDm',
          'asyncWaitNoticeGroup',
          'asyncReplyTitleCustom'
        ],
        onFailure: (message) => setSettingsError(message)
      }
    ).finally(() => {
      savingTextRef.current = false
      setSavingText(false)
    })
  }, [enqueueSave, tr])

  const revertText = useCallback((): void => {
    commitDraft(revertTextDraft(draftRef.current, profileRef.current))
  }, [commitDraft])

  /**
   * "Add to allowlist" persists immediately, but the saved request only adds
   * the id to the last saved lists. The textarea draft receives the same id
   * without committing anything else the user has typed.
   */
  const allowRefused = useCallback(
    (refused: LastRefused): Promise<boolean> => {
      const profileId = activeIdRef.current
      const field = textKeyForRefused(refused.kind)
      const before = draftRef.current[field]
      const nextDraft = appendRefusedToDraft(draftRef.current, refused.kind, refused.id)
      const appended = nextDraft[field]
      commitDraft(nextDraft)
      setSettingsError(null)
      return enqueueSave((saved) => buildRefusedSaveInput(saved, refused.kind, refused.id), {
        successToast: tr('auditAllowToast'),
        changedFields: [field],
        onFailure: (message) => {
          if (activeIdRef.current === profileId && draftRef.current[field] === appended) {
            commitDraft(withTextDraft(draftRef.current, field, before))
          }
          setSettingsError(message)
          showToast(message, 'danger')
        }
      })
    },
    [commitDraft, enqueueSave, showToast, tr]
  )

  const dismissRefused = useCallback(
    async (entry: RefusedEntry): Promise<void> => {
      try {
        const result = await request('refused.dismiss', {
          ...(activeIdRef.current ? { profileId: activeIdRef.current } : {}),
          kind: entry.kind,
          id: entry.id
        })
        if (!result.ok) {
          showToast(result.error ?? tr('auditIgnoreFailed'), 'danger')
          return
        }
        await refreshStatus()
        showToast(tr('auditIgnoreToast'), 'success')
      } catch (error) {
        showToast(describeError(error), 'danger')
      }
    },
    [refreshStatus, showToast, tr]
  )

  const clearRefused = useCallback(async (): Promise<void> => {
    try {
      const result = await request(
        'refused.clear',
        activeIdRef.current ? { profileId: activeIdRef.current } : {}
      )
      if (!result.ok) {
        showToast(result.error ?? tr('auditClearFailed'), 'danger')
        return
      }
      await refreshStatus()
      showToast(tr('auditClearToast'), 'success')
    } catch (error) {
      showToast(describeError(error, tr('auditClearFailed')), 'danger')
    }
  }, [refreshStatus, showToast, tr])

  const startQr = useCallback(async (): Promise<void> => {
    dispatchQr({ type: 'start' })
    setSetupError(null)
    const target = activeIdRef.current
    try {
      const result = await request('qr.start', {
        domain: qrDomain,
        ...(target ? { profileId: target } : {})
      })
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
        dispatchQr({ type: 'failed', error: result.error ?? tr('qrStartFailed') })
      }
    } catch (error) {
      dispatchQr({ type: 'failed', error: describeError(error, tr('qrStartFailed')) })
    }
  }, [qrDomain, tr])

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
      // The QR flow hands us a Feishu URL. Refuse anything that is not HTTPS
      // before it reaches the OS browser (no javascript:/file:/http:).
      if (!isSafeExternalUrl(url)) {
        showToast(tr('authUrlRejected'), 'danger')
        return
      }
      void (async () => {
        try {
          const opened = await openExternal(url)
          if (!opened) showToast(tr('browserNotOpened'), 'info')
        } catch (error) {
          showToast(describeError(error, tr('openFailed')), 'danger')
        }
      })()
    },
    [showToast, tr]
  )

  const saveSecret = useCallback(async (): Promise<void> => {
    const value = secretInput.trim()
    if (!value) {
      setSetupError(tr('secretNeedValue'))
      return
    }
    setSecretBusy(true)
    setSetupError(null)
    try {
      const result = await request('secret.set', {
        value,
        ...(activeIdRef.current ? { profileId: activeIdRef.current } : {})
      })
      if (!result.ok) {
        setSetupError(result.error ?? tr('secretSaveFailed'))
        return
      }
      profileRef.current = { ...profileRef.current, hasSecret: true }
      await refreshConfig()
      setSecretInput('')
      showToast(tr('secretSavedToast'), 'success')
      await refreshStatus()
    } catch (error) {
      setSetupError(describeError(error, tr('secretSaveFailed')))
    } finally {
      setSecretBusy(false)
    }
  }, [refreshConfig, refreshStatus, secretInput, showToast, tr])

  const clearSecret = useCallback(async (): Promise<void> => {
    setBusy(true)
    setSetupError(null)
    setSettingsError(null)
    try {
      const result = await request(
        'secret.clear',
        activeIdRef.current ? { profileId: activeIdRef.current } : {}
      )
      if (!result.ok) {
        const message = result.error ?? tr('secretClearFailed')
        if (view === 'setup') setSetupError(message)
        else setSettingsError(message)
        return
      }
      profileRef.current = { ...profileRef.current, hasSecret: false }
      await refreshConfig()
      setConfirmClear(false)
      showToast(tr('secretClearedToast'), 'success')
      await refreshStatus()
    } catch (error) {
      const message = describeError(error, tr('secretClearFailed'))
      if (view === 'setup') setSetupError(message)
      else setSettingsError(message)
    } finally {
      setBusy(false)
    }
  }, [refreshConfig, refreshStatus, showToast, tr, view])

  const saveAndEnter = useCallback(async (): Promise<void> => {
    if (!draftRef.current.appId.trim()) return
    setBusy(true)
    setSetupError(null)
    try {
      const saved = await request('config.save', {
        ...draftToInput(draftRef.current),
        ...(activeIdRef.current ? { profileId: activeIdRef.current } : {}),
        skipReconnect: true
      })
      if (!saved.ok) {
        setSetupError(saved.error ?? tr('saveFailed'))
        return
      }
      await refreshConfig()
      setAddingApp(false)
      setAuthMethod('manual')
      setView('settings')
      setSettingsTab('overview')
      showToast(tr('setupSavedToast'), 'success')
    } catch (error) {
      setSetupError(describeError(error, tr('saveFailed')))
    } finally {
      setBusy(false)
    }
  }, [refreshConfig, showToast, tr])

  const connect = useCallback(async (): Promise<boolean> => {
    if (connectBusyRef.current) return false
    connectBusyRef.current = true
    setBusy(true)
    setSettingsError(null)
    const profileId = activeIdRef.current
    // Snapshot what is on screen for this app now; by the time the queued save
    // runs the user may have switched to another app's draft.
    const input = draftToInput(draftRef.current)
    try {
      // Join the save queue so an in-flight auto-save cannot race this write.
      return await runExclusive(async (): Promise<boolean> => {
        // Save first so the connection uses what is on screen. skipReconnect
        // keeps the save from opening a second connection.
        const saved = await request('config.save', {
          ...input,
          ...(profileId ? { profileId } : {}),
          skipReconnect: true
        })
        if (!saved.ok) {
          setSettingsError(saved.error ?? tr('saveFailed'))
          return false
        }
        await refreshConfig()
        const result = await request('bridge.connect', profileId ? { profileId } : undefined)
        if (!result.ok) {
          setSettingsError(result.error ?? tr('connectFailed'))
          showToast(result.error ?? tr('connectFailed'), 'danger')
          return false
        }
        showToast(tr('connectStarted'), 'success')
        await refreshStatus()
        return true
      })
    } catch (error) {
      const message = describeError(error, tr('connectFailed'))
      setSettingsError(message)
      showToast(message, 'danger')
      return false
    } finally {
      connectBusyRef.current = false
      setBusy(false)
    }
  }, [refreshConfig, refreshStatus, runExclusive, showToast, tr])

  const disconnect = useCallback(async (): Promise<void> => {
    setBusy(true)
    setSettingsError(null)
    const profileId = activeIdRef.current
    try {
      const result = await request(
        'bridge.disconnect',
        profileId ? { profileId } : undefined
      )
      if (!result.ok) {
        setSettingsError(result.error ?? tr('disconnectFailed'))
        showToast(result.error ?? tr('disconnectFailed'), 'danger')
      } else {
        showToast(tr('disconnectSuccess'), 'success')
      }
      await refreshStatus()
    } catch (error) {
      const message = describeError(error, tr('disconnectFailed'))
      setSettingsError(message)
      showToast(message, 'danger')
    } finally {
      setBusy(false)
    }
  }, [refreshStatus, showToast, tr])

  /**
   * Selects another app from anywhere, including the "add app" wizard. It
   * abandons the wizard state (and any QR session it started), so switching to
   * an already configured app always lands on that app's real view instead of
   * leaving the user stranded on the setup page.
   */
  const doSwitch = useCallback(
    (profileId: string): void => {
      const chosen = configRef.current.apps.find((app) => app.id === profileId)
      if (!chosen) return
      const session = qrRef.current.session
      if (session) void request('qr.cancel', { sessionId: session.sessionId }).catch(() => undefined)
      dispatchQr({ type: 'reset' })
      setAddingApp(false)
      setSecretInput('')
      selectProfile(chosen)
      setSettingsError(null)
      setSetupError(null)
      setView(decideView(chosen))
    },
    [selectProfile]
  )

  const performLeave = useCallback(
    (intent: LeaveIntent): void => {
      if (intent === 'connect') {
        void connect()
      } else if (intent === 'disconnect') {
        void disconnect()
      } else if (intent === 'reauthorize') {
        setAddingApp(false)
        setSetupTab('qr')
        setSetupError(null)
        setView('setup')
      } else {
        setAddingApp(false)
        setSetupTab('manual')
        setSetupError(null)
        setView('setup')
      }
    },
    [connect, disconnect]
  )

  const requestSwitch = useCallback(
    (profileId: string): void => {
      if (profileId === activeIdRef.current) return
      if (textDirty) setPendingLeave({ kind: 'switch', profileId })
      else doSwitch(profileId)
    },
    [doSwitch, textDirty]
  )

  const requestRemove = useCallback(
    (target: AppProfileView): void => {
      if (target.id === activeIdRef.current && textDirty) {
        setPendingLeave({ kind: 'remove', profileId: target.id })
      } else {
        setPendingDelete(target)
      }
    },
    [textDirty]
  )

  const addApp = useCallback(async (): Promise<void> => {
    setBusy(true)
    setSettingsError(null)
    try {
      // Join the save queue: creating a profile rewrites the whole config list,
      // so it must not race an in-flight discrete auto-save.
      await runExclusive(async () => {
        // A leftover blank profile (created by an earlier "+ 添加机器人" that
        // was abandoned) is reused instead of creating yet another one. The
        // worker applies the same guard, so a race cannot duplicate it.
        const existing = configRef.current.apps.find((app) => isBlankProfile(app))
        const result: ProfileMutationResult = existing
          ? { ok: true, profile: existing, config: configRef.current }
          : await request('profile.create', { domain: 'feishu' })
        if (!result.ok || !result.profile) {
          showToast(result.error ?? tr('addAppFailed'), 'danger')
          return
        }
        const next = result.config ?? (await request('config.get'))
        resetFromServer(next, result.profile.id)
        const session = qrRef.current.session
        if (session) void request('qr.cancel', { sessionId: session.sessionId }).catch(() => undefined)
        dispatchQr({ type: 'reset' })
        setSecretInput('')
        setAddingApp(true)
        setSetupTab('qr')
        setSetupError(null)
        setView('setup')
      })
    } catch (error) {
      showToast(describeError(error, tr('addAppFailed')), 'danger')
    } finally {
      setBusy(false)
    }
  }, [resetFromServer, runExclusive, showToast, tr])

  /**
   * Leaves the "add app" wizard safely. A profile created by `+ 添加机器人`
   * but never configured is removed again (when another app still exists);
   * otherwise the panel selects another app and shows its real view.
   */
  const cancelAddApp = useCallback(async (): Promise<void> => {
    const addedId = activeIdRef.current
    const current = configRef.current.apps.find((app) => app.id === addedId)
    if (!current) {
      setAddingApp(false)
      return
    }
    const session = qrRef.current.session
    if (session) void request('qr.cancel', { sessionId: session.sessionId }).catch(() => undefined)
    dispatchQr({ type: 'reset' })
    setSecretInput('')
    setAddingApp(false)
    setSetupError(null)
    // Join the save queue: deleting rewrites the whole config list and must not
    // race an in-flight discrete auto-save of the app being removed.
    setBusy(true)
    try {
      await runExclusive(async () => {
        // Re-read inside the queue: a save that landed between the click and
        // this task may have configured (or removed) the profile already.
        const latest = configRef.current.apps.find((app) => app.id === addedId)
        if (isUnconfiguredProfile(latest) && configRef.current.apps.length >= 2) {
          try {
            const result = await request('profile.delete', {
              profileId: addedId,
              onlyIfBlank: true
            })
            if (result.ok) {
              const next = result.config ?? (await request('config.get'))
              const chosen = resetFromServer(next, null)
              setView(chosen ? decideView(chosen) : 'setup')
              await refreshStatus()
              return
            }
          } catch {
            // Fall through to a plain, non-destructive return.
          }
        }
        const fallback = configRef.current.apps.find((app) => app.id !== addedId) ?? null
        if (fallback) {
          selectProfile(fallback)
          setView(decideView(fallback))
        } else {
          setView('setup')
        }
        await refreshStatus().catch(() => undefined)
      })
    } finally {
      setBusy(false)
    }
  }, [refreshStatus, resetFromServer, runExclusive, selectProfile])

  /**
   * Adding another app leaves the current form. It uses the same three-way
   * prompt as switching, so a dirty whitelist draft is never silently dropped.
   */
  const requestAdd = useCallback((): void => {
    if (textDirty) setPendingLeave({ kind: 'add' })
    else void addApp()
  }, [addApp, textDirty])

  /** Actions that leave the form ask first when a whitelist draft is dirty. */
  const guardLeave = useCallback(
    (intent: LeaveIntent): void => {
      if (textDirty) setPendingLeave({ kind: 'action', intent })
      else performLeave(intent)
    },
    [performLeave, textDirty]
  )

  const confirmLeaveSaving = useCallback(async (): Promise<void> => {
    const pending = pendingLeave
    if (!pending) return
    if (pending.kind === 'action') {
      // The modal stays open (and busy) until the save, and for connect the
      // connection it triggers, has finished. connect() saves the whole draft
      // once with skipReconnect and then connects, so it needs no saveText().
      const saved = pending.intent === 'connect' ? await connect() : await saveText()
      setPendingLeave(null)
      if (saved && pending.intent !== 'connect') performLeave(pending.intent)
      return
    }
    const saved = await saveText()
    setPendingLeave(null)
    if (!saved) return
    if (pending.kind === 'switch') {
      doSwitch(pending.profileId)
    } else if (pending.kind === 'add') {
      void addApp()
    } else {
      const target = configRef.current.apps.find((app) => app.id === pending.profileId)
      if (target) setPendingDelete(target)
    }
  }, [addApp, connect, doSwitch, pendingLeave, performLeave, saveText])

  const confirmLeaveDiscarding = useCallback((): void => {
    const pending = pendingLeave
    if (!pending) return
    setPendingLeave(null)
    commitDraft(revertTextDraft(draftRef.current, profileRef.current))
    if (pending.kind === 'action') {
      performLeave(pending.intent)
    } else if (pending.kind === 'switch') {
      doSwitch(pending.profileId)
    } else if (pending.kind === 'add') {
      void addApp()
    } else {
      const target = configRef.current.apps.find((app) => app.id === pending.profileId)
      if (target) setPendingDelete(target)
    }
  }, [addApp, commitDraft, doSwitch, pendingLeave, performLeave])

  const confirmDelete = useCallback(async (): Promise<void> => {
    const target = pendingDelete
    if (!target) return
    setBusy(true)
    try {
      // Deletion must not interleave with an in-flight config.save.
      await runExclusive(async () => {
        // The setup view only cancels/removes an app that has not finished
        // configuring. Always let the worker re-check blankness server-side:
        // the panel's cached view may predate a config.save or QR completion
        // from another panel. The settings view is an explicit owner delete
        // and keeps its full effect.
        const result =
          view === 'setup'
            ? await request('profile.delete', { profileId: target.id, onlyIfBlank: true })
            : await request('profile.delete', { profileId: target.id })
        if (!result.ok) {
          if (setupDeleteNeedsOwnerConfirm(view, result.error)) {
            // The cached setup view said blank; the worker saw a partially
            // configured app. Do not strand the owner on an unreachable
            // settings page: ask once more, explicitly.
            setPendingDelete(null)
            setPendingForceDelete(target)
            return
          }
          showToast(result.error ?? tr('deleteFailed'), 'danger')
          return
        }
        setPendingDelete(null)
        const next = result.config ?? (await request('config.get'))
        const chosen = resetFromServer(next, null)
        if (chosen) setView(decideView(chosen))
        await refreshStatus()
        // Never claim a complete cleanup when teardown reported a warning.
        if (result.warning) showToast(result.warning, 'danger')
        else showToast(tr('deleteDone'), 'success')
      })
    } catch (error) {
      showToast(describeError(error, tr('deleteFailed')), 'danger')
    } finally {
      setBusy(false)
    }
  }, [pendingDelete, refreshStatus, resetFromServer, runExclusive, showToast, tr, view])

  const confirmForceDelete = useCallback(async (): Promise<void> => {
    const target = pendingForceDelete
    if (!target) return
    setBusy(true)
    try {
      await runExclusive(async () => {
        const result = await request('profile.delete', { profileId: target.id })
        if (!result.ok) {
          showToast(result.error ?? tr('deleteFailed'), 'danger')
          return
        }
        setPendingForceDelete(null)
        const next = result.config ?? (await request('config.get'))
        const chosen = resetFromServer(next, null)
        if (chosen) setView(decideView(chosen))
        await refreshStatus()
        if (result.warning) showToast(result.warning, 'danger')
        else showToast(tr('deleteDone'), 'success')
      })
    } catch (error) {
      showToast(describeError(error, tr('deleteFailed')), 'danger')
    } finally {
      setBusy(false)
    }
  }, [pendingForceDelete, refreshStatus, resetFromServer, runExclusive, showToast, tr])

  /**
   * Batched cleanup of leftover blank profiles. The selected profile and every
   * non-blank profile are always kept; each deletion re-reads the latest config
   * inside the serial queue and re-checks blankness, so a save that landed in
   * between can never turn a now-configured app into a deletion target.
   */
  const cleanupBlankProfiles = useCallback(async (): Promise<void> => {
    setConfirmCleanup(false)
    setBusy(true)
    try {
      let removed = 0
      let skippedConfigured = 0
      let failed = 0
      let warned = 0
      await runExclusive(async () => {
        for (const id of blankProfileIds(configRef.current.apps)) {
          if (id === activeIdRef.current) continue
          if (configRef.current.apps.length <= 1) break
          const app = configRef.current.apps.find((candidate) => candidate.id === id)
          if (!app || !isBlankProfile(app)) continue
          // The server re-checks blankness against its own current state, so a
          // profile configured by another panel or the QR flow after this
          // panel's last refresh is refused instead of being deleted.
          const result = await request('profile.delete', { profileId: id, onlyIfBlank: true })
          if (!result.ok) {
            if (result.error === '该应用已配置，未删除。') skippedConfigured += 1
            else failed += 1
            continue
          }
          removed += 1
          if (result.warning) warned += 1
          const next = result.config ?? (await request('config.get'))
          resetFromServer(next, activeIdRef.current)
        }
        const next = await request('config.get')
        const chosen = resetFromServer(next, activeIdRef.current)
        if (chosen) setView(decideView(chosen))
        await refreshStatus()
      })
      const notice = blankCleanupNotice({
        removed,
        skipped: skippedConfigured,
        failed,
        warned
      })
      showToast(notice.text, notice.tone)
    } catch (error) {
      showToast(describeError(error, tr('cleanupFailed')), 'danger')
    } finally {
      setBusy(false)
    }
  }, [refreshStatus, resetFromServer, runExclusive, showToast, tr])

  const exportBackup = useCallback(async (): Promise<void> => {
    try {
      const result = await request('backup.export')
      if (!result.ok || !result.json) {
        showToast(result.error ?? tr('exportFailed'), 'danger')
        return
      }
      const filename = result.filename ?? 'feishu-bridge-backup.json'
      if (downloadText(result.json, filename)) {
        showToast(tr('exportDone'), 'success')
        return
      }
      if (await copyText(result.json)) {
        showToast(tr('exportCopied'), 'success')
        return
      }
      setBackupText(result.json)
      showToast(tr('exportManual'), 'info')
    } catch (error) {
      showToast(describeError(error, tr('exportFailed')), 'danger')
    }
  }, [showToast, tr])

  const previewImport = useCallback(
    async (json: string): Promise<void> => {
      try {
        const result = await request('backup.import', { json, dryRun: true })
        if (!result.ok || !result.preview) {
          showToast(result.error ?? tr('importPreviewFailed'), 'danger')
          return
        }
        setPendingImport({ json, preview: result.preview })
      } catch (error) {
        showToast(describeError(error, tr('importPreviewFailed')), 'danger')
      }
    },
    [showToast, tr]
  )

  const confirmImport = useCallback(async (): Promise<void> => {
    const pending = pendingImport
    if (!pending) return
    setBusy(true)
    try {
      // Import rewrites every profile, so it joins the same serial queue as
      // config.save instead of racing an in-flight auto-save.
      await runExclusive(async () => {
        const result = await request('backup.import', { json: pending.json })
        if (!result.ok) {
          showToast(result.error ?? tr('importFailed'), 'danger')
          return
        }
        setPendingImport(null)
        const next = result.config ?? (await request('config.get'))
        resetFromServer(next, activeIdRef.current)
        await refreshStatus()
        showToast(
          tr('importDone', {
            updated: result.preview?.updated ?? 0,
            added: result.preview?.added ?? 0
          }),
          'success'
        )
      })
    } catch (error) {
      showToast(describeError(error, tr('importFailed')), 'danger')
    } finally {
      setBusy(false)
    }
  }, [pendingImport, refreshStatus, resetFromServer, runExclusive, showToast, tr])

  const toggleProfileEnabled = useCallback(
    (target: AppProfileView, enabled: boolean): void => {
      if (target.enabled === enabled) return
      if (target.id === activeIdRef.current) {
        autoSave({ enabled })
        return
      }
      // Non-selected app from the rail: save only its enable switch, targeting
      // that profile explicitly. No other app's draft is touched.
      const profileId = target.id
      pendingDiscreteRef.current.retain(profileId, ['enabled'])
      setSettingsError(null)
      void enqueueSave((saved) => buildDiscreteSaveInput(saved, { enabled }), {
        targetProfileId: profileId,
        successToast: tr('autoSavedToast'),
        pendingKeys: ['enabled'],
        changedFields: ['enabled'],
        onFailure: (message) => {
          if (activeIdRef.current === profileId) {
            const current = saveTargetProfile(configRef.current, profileId)
            if (current) {
              commitDraft(
                rollbackDiscreteDraft(draftRef.current, { enabled }, current, ['enabled'])
              )
            }
          }
          showToast(message, 'danger')
        }
      })
    },
    [autoSave, commitDraft, enqueueSave, showToast, tr]
  )

  const refreshAvatar = useCallback(
    async (profileId?: string): Promise<void> => {
      if (avatarBusy) return
      const targetId = profileId ?? activeIdRef.current
      setAvatarBusy(true)
      try {
        const result = await request(
          'avatar.refresh',
          targetId ? { profileId: targetId } : undefined
        )
        if (!result.ok) {
          showToast(result.error ?? tr('avatarRefreshFailed'), 'danger')
          return
        }
        const safe = safeAvatarDataUri(result.avatarDataUri)
        if (!safe && !result.botDisplayName) {
          showToast(tr('avatarRefreshEmpty'), 'info')
          return
        }
        await refreshStatus()
        showToast(tr('avatarRefreshed'), 'success')
      } catch (error) {
        showToast(describeError(error, tr('avatarRefreshFailed')), 'danger')
      } finally {
        setAvatarBusy(false)
      }
    },
    [avatarBusy, refreshStatus, showToast, tr]
  )

  const onSecretChanged = useCallback(async (): Promise<void> => {
    await refreshConfig()
    await refreshStatus()
  }, [refreshConfig, refreshStatus])

  const avatarFor = useCallback(
    (app: AppProfileView): string | undefined => {
      const row = statusForProfile(status, app.id)
      return safeAvatarDataUri(row?.avatarDataUri)
    },
    [status]
  )

  const statusFor = useCallback(
    (profileId: string) => statusForProfile(status, profileId),
    [status]
  )

  hotkeyState.current = { textDirty, busy: busyAny, saveText }
  useEffect(() => {
    if (view !== 'settings') return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      if (event.key.toLowerCase() !== 's') return
      event.preventDefault()
      const latest = hotkeyState.current
      if (latest.textDirty && !latest.busy) void latest.saveText()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [view])

  const state = profileStatus?.state ?? 'disconnected'
  const connected = state === 'connected' || state === 'connecting'
  const topbarState = (
    <StatusPill tone={CONNECTION_TONE[state]} dot>
      {tr(CONNECTION_KEYS[state] ?? 'connDisconnected')}
    </StatusPill>
  )
  const leaveLabels = leaveModalLabels(pendingLeave, connected, textDirtyGroups, tr)
  const autosaveForView: AutosaveStatus =
    textDirty && autosaveStatus === 'ready' ? 'dirty' : autosaveStatus
  const currentProfile = profile ?? EMPTY_PROFILE
  const showConsole = view === 'settings' && !loading && !loadError
  const listSep = lang === 'zh' ? '、' : ', '

  return (
    <div class={`app theme-${theme} view-${view}`}>
      {showConsole ? (
        <Console
          tr={tr}
          lang={lang}
          config={currentProfile}
          profileStatus={profileStatus}
          profiles={profiles}
          status={status}
          draft={draft}
          onDraftChange={patchDraft}
          onAutoSave={autoSave}
          textDirty={textDirty}
          textDirtyGroups={textDirtyGroups}
          savingText={savingText}
          onRevertText={revertText}
          onSaveText={saveText}
          bots={bots}
          botsError={botsError}
          botsLoading={botsLoading}
          tab={settingsTab}
          onTab={setSettingsTab}
          busy={busy}
          busyAny={busyAny}
          authMethod={authMethod}
          error={settingsError}
          autosaveStatus={autosaveForView}
          theme={theme}
          onTheme={setTheme}
          onToggleLanguage={() => setLang((current) => (current === 'zh' ? 'en' : 'zh'))}
          onConnect={() => guardLeave('connect')}
          onDisconnect={() => guardLeave('disconnect')}
          onRefreshBots={() => void refreshBots(true)}
          onReauthorize={() => guardLeave('reauthorize')}
          onManualSetup={() => guardLeave('manual')}
          onClearSecret={() => setConfirmClear(true)}
          onAllowRefused={allowRefused}
          onDismissRefused={(entry) => void dismissRefused(entry)}
          onClearRefused={() => void clearRefused()}
          onDeleteProfile={requestRemove}
          onExportBackup={() => void exportBackup()}
          onPreviewImport={(json) => void previewImport(json)}
          onSwitchProfile={requestSwitch}
          onAddApp={requestAdd}
          onCleanupBlank={() => setConfirmCleanup(true)}
          removableBlankCount={removableBlankCount}
          onToggleProfileEnabled={toggleProfileEnabled}
          onRefreshAvatar={(profileId) => void refreshAvatar(profileId)}
          avatarBusy={avatarBusy}
          avatarFor={avatarFor}
          statusFor={statusFor}
          onSecretChanged={onSecretChanged}
          notify={showToast}
        />
      ) : (
        <>
          <header class="topbar">
            <div class="brand">
              <span class="brand-icon">
                <BrandMark />
              </span>
              <span class="brand-name">{tr('brandTitle')}</span>
            </div>
            <div class="topbar-actions">
              <button
                type="button"
                class="tool-btn"
                title={tr('langSwitchTitle')}
                aria-label={tr('langSwitchTitle')}
                onClick={() => setLang((current) => (current === 'zh' ? 'en' : 'zh'))}
              >
                {tr('langSwitch')}
              </button>
              {view !== 'settings' && configured ? (
                <button
                  type="button"
                  class="btn btn-sm"
                  disabled={busyAny}
                  onClick={() => {
                    setAddingApp(false)
                    setView('settings')
                  }}
                >
                  {tr('backToSettings')}
                </button>
              ) : null}
              {addingApp ? (
                <button
                  type="button"
                  class="btn btn-sm"
                  disabled={busyAny}
                  onClick={() => void cancelAddApp()}
                >
                  {tr('cancelAdd')}
                </button>
              ) : (
                <button type="button" class="btn btn-sm" disabled={busyAny} onClick={requestAdd}>
                  {tr('topbarAdd')}
                </button>
              )}
              {topbarState}
            </div>
          </header>

          {profiles.length >= 2 && !loading && !loadError ? (
            <nav class="app-switcher" aria-label={tr('appSwitcherAria')}>
              <div class="app-switcher-list">
                {profiles.map((app) => {
                  const appStatus = statusForProfile(status, app.id)
                  const appState = appStatus?.state ?? 'disconnected'
                  const blank = isBlankProfile(app)
                  return (
                    <button
                      key={app.id}
                      type="button"
                      class={`app-chip ${app.id === activeProfileId ? 'is-active' : ''} ${blank ? 'is-blank' : ''}`}
                      disabled={busyAny}
                      onClick={() => requestSwitch(app.id)}
                    >
                      <span class={`app-dot app-dot-${appState}`} />
                      <span class="app-chip-name">{profileLabel(app)}</span>
                      <span class="app-chip-state">
                        {blank
                          ? tr('appUnconfigured')
                          : tr(CONNECTION_KEYS[appState] ?? 'connDisconnected')}
                      </span>
                    </button>
                  )
                })}
              </div>
              {removableBlankCount > 0 ? (
                <button
                  type="button"
                  class="btn btn-sm app-cleanup"
                  disabled={busyAny}
                  onClick={() => setConfirmCleanup(true)}
                >
                  {tr('cleanupBlank', { count: removableBlankCount })}
                </button>
              ) : null}
            </nav>
          ) : null}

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
            ) : (
              <Setup
                tr={tr}
                config={currentProfile}
                profiles={profiles}
                profileStatus={profileStatus}
                draft={draft}
                onDraftChange={patchDraft}
                adding={addingApp}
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
                onDeleteProfile={requestRemove}
              />
            )}
          </main>
        </>
      )}

      {pendingLeave ? (
        <Modal
          title={leaveLabels.title}
          cancelLabel={tr('cancel')}
          confirmLabel={leaveLabels.confirm}
          secondaryLabel={leaveLabels.secondary}
          busy={busyAny}
          onCancel={() => setPendingLeave(null)}
          onSecondary={confirmLeaveDiscarding}
          onConfirm={() => void confirmLeaveSaving()}
        >
          {leaveLabels.body}
        </Modal>
      ) : null}

      {pendingDelete ? (
        <Modal
          title={tr('deleteTitle', { name: profileLabel(pendingDelete) })}
          cancelLabel={tr('cancel')}
          confirmLabel={busy ? tr('deleting') : tr('deleteBtn')}
          danger
          busy={busy}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void confirmDelete()}
        >
          {view === 'setup' ? tr('deleteSetupBody') : tr('deleteSettingsBody')}
        </Modal>
      ) : null}

      {pendingForceDelete ? (
        <Modal
          title={tr('forceDeleteTitle', { name: profileLabel(pendingForceDelete) })}
          cancelLabel={tr('cancel')}
          confirmLabel={busy ? tr('deleting') : tr('forceDeleteConfirm')}
          danger
          busy={busy}
          onCancel={() => setPendingForceDelete(null)}
          onConfirm={() => void confirmForceDelete()}
        >
          {tr('forceDeleteBody')}
        </Modal>
      ) : null}

      {pendingImport ? (
        <Modal
          title={tr('importTitle')}
          cancelLabel={tr('cancel')}
          confirmLabel={busy ? tr('importing') : tr('importBtn')}
          busy={busy}
          onCancel={() => setPendingImport(null)}
          onConfirm={() => void confirmImport()}
        >
          <p class="body-text">
            {tr('importBody', {
              updated: pendingImport.preview.updated,
              added: pendingImport.preview.added
            })}
          </p>
          {pendingImport.preview.updatedNames.length > 0 ? (
            <p class="field-hint">
              {tr('importUpdated', { names: pendingImport.preview.updatedNames.join(listSep) })}
            </p>
          ) : null}
          {pendingImport.preview.addedNames.length > 0 ? (
            <p class="field-hint">
              {tr('importAdded', { names: pendingImport.preview.addedNames.join(listSep) })}
            </p>
          ) : null}
        </Modal>
      ) : null}

      {confirmCleanup ? (
        <Modal
          title={tr('cleanupTitle', { count: removableBlankCount })}
          cancelLabel={tr('cancel')}
          confirmLabel={busy ? tr('cleaning') : tr('cleanupBtn')}
          danger
          busy={busy}
          onCancel={() => setConfirmCleanup(false)}
          onConfirm={() => void cleanupBlankProfiles()}
        >
          {tr('cleanupBody')}
        </Modal>
      ) : null}

      {confirmClear ? (
        <Modal
          title={tr('clearSecretTitle')}
          cancelLabel={tr('cancel')}
          confirmLabel={busy ? tr('clearing') : tr('clearBtn')}
          danger
          busy={busy}
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => void clearSecret()}
        >
          {tr('clearSecretBody')}
        </Modal>
      ) : null}

      {backupText ? (
        <Modal
          title={tr('exportManualTitle')}
          cancelLabel={tr('close')}
          confirmLabel={tr('close')}
          busy={false}
          onCancel={() => setBackupText(null)}
          onConfirm={() => setBackupText(null)}
        >
          <textarea class="textarea url-box" readOnly rows={8} value={backupText} />
        </Modal>
      ) : null}

      {toast ? (
        <Toast text={toast.text} tone={toast.tone} lifted={showConsole && textDirty} />
      ) : null}
    </div>
  )
}

function nextProfile(config: ConfigView, id: string): AppProfileView {
  return config.apps.find((app) => app.id === id) ?? config.apps[0] ?? EMPTY_PROFILE
}

function leaveModalLabels(
  pending: PendingLeave | null,
  connected: boolean,
  dirtyCount: number,
  tr: Translate
): { title: string; confirm: string; secondary: string; body: string } {
  const body = tr('modalLeaveBody', { count: dirtyCount })
  const title = tr('modalLeaveTitle')
  if (pending?.kind === 'switch') {
    return {
      title,
      confirm: tr('leaveSwitchSave'),
      secondary: tr('leaveSwitchDiscard'),
      body
    }
  }
  if (pending?.kind === 'remove') {
    return {
      title,
      confirm: tr('leaveRemoveSave'),
      secondary: tr('leaveRemoveDiscard'),
      body
    }
  }
  if (pending?.kind === 'add') {
    return {
      title,
      confirm: tr('leaveAddSave'),
      secondary: tr('leaveAddDiscard'),
      body
    }
  }
  return {
    title,
    confirm:
      pending?.kind === 'action' && pending.intent === 'connect' && connected
        ? tr('leaveActionReconnectSave')
        : tr('leaveActionSave'),
    secondary: tr('leaveActionDiscard'),
    body
  }
}
