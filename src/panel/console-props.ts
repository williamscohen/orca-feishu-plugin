import type {
  AppProfileView,
  BotView,
  LastRefused,
  ProfileStatusView,
  RefusedEntry,
  StatusView
} from '../protocol'
import type { Translate } from './i18n'
import type { DraftConfig } from './state'

export type ConsoleTab = 'overview' | 'routing' | 'access' | 'sessions' | 'logs'
export type ThemeChoice = 'auto' | 'light' | 'dark'
export type LayoutChoice = 'desktop' | 'sidebar'
export type AuthMethod = 'unset' | 'configured' | 'qr' | 'manual'
export type NotifyTone = 'success' | 'danger' | 'info'
export type Notify = (text: string, tone?: NotifyTone) => void
export type AutosaveStatus = 'ready' | 'saving' | 'saved' | 'dirty' | 'error'

export interface ConsoleProps {
  tr: Translate
  lang: 'zh' | 'en'
  config: AppProfileView
  profileStatus: ProfileStatusView | null
  profiles: AppProfileView[]
  status: StatusView | null
  draft: DraftConfig
  /** Text-only edit: does not save until the user asks. */
  onDraftChange: (patch: Partial<DraftConfig>) => void
  /** Discrete control edit: updates the UI and saves immediately. */
  onAutoSave: (patch: Partial<DraftConfig>) => void
  textDirty: boolean
  textDirtyGroups: number
  savingText: boolean
  onRevertText: () => void
  onSaveText: () => Promise<boolean>
  bots: BotView[]
  botsError: string | null
  botsLoading: boolean
  tab: ConsoleTab
  onTab: (tab: ConsoleTab) => void
  busy: boolean
  /** busy plus an in-flight whitelist save; disables leave/top controls too. */
  busyAny: boolean
  authMethod: AuthMethod
  error: string | null
  autosaveStatus: AutosaveStatus
  theme: ThemeChoice
  onTheme: (theme: ThemeChoice) => void
  layout: LayoutChoice
  onLayout: (layout: LayoutChoice) => void
  onToggleLanguage: () => void
  onConnect: () => void
  onDisconnect: () => void
  onRefreshBots: () => void
  onReauthorize: () => void
  onManualSetup: () => void
  onClearSecret: () => void
  onAllowRefused: (refused: LastRefused) => Promise<boolean>
  onDismissRefused: (entry: RefusedEntry) => void
  onClearRefused: () => void
  onDeleteProfile: (profile: AppProfileView) => void
  onExportBackup: () => void
  onPreviewImport: (json: string) => void
  onSwitchProfile: (profileId: string) => void
  onAddApp: () => void
  onCleanupBlank: () => void
  removableBlankCount: number
  onToggleProfileEnabled: (profile: AppProfileView, enabled: boolean) => void
  onRefreshAvatar: (profileId?: string) => void
  avatarBusy: boolean
  avatarFor: (profile: AppProfileView) => string | undefined
  statusFor: (profileId: string) => ProfileStatusView | null
  onSecretChanged: () => Promise<void>
  notify: Notify
}
