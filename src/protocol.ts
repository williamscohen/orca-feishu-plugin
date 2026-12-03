// The panel <-> worker contract, declared once and imported by both sides.
// Everything here is plain JSON data; the worker never sends the app secret back.

export interface BotView {
  id: string
  name: string
  agent: string
  paused: boolean
}

export interface LastRefused {
  /** `dm` names a Feishu open_id; `group` names a Feishu chat_id. */
  kind: 'dm' | 'group'
  id: string
  at: number
}

export interface ConfigView {
  appId: string
  botName: string
  dmAllowlist: string[]
  groupsEnabled: boolean
  groupAllowlist: string[]
  groupSenderAllowlist: string[]
  showProgress: boolean
  replyTimeoutMinutes: number
  hasSecret: boolean
}

export interface ConfigInput {
  appId: string
  botName: string
  dmAllowlist: string[]
  groupsEnabled: boolean
  groupAllowlist: string[]
  groupSenderAllowlist: string[]
  showProgress: boolean
  replyTimeoutMinutes: number
  /**
   * Request-only: the panel saves the form and then connects itself, so the
   * save must not also reconnect on an App ID change. Never persisted.
   */
  skipReconnect?: boolean
}

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface StatusView {
  state: ConnectionState
  /** Last sanitized connection error, or null. */
  error: string | null
  lastRefused: LastRefused | null
  appId: string
  hasSecret: boolean
  botName: string
}

export interface ActionResult {
  ok: boolean
  /** A sanitized message when `ok` is false. */
  error?: string
  hasSecret?: boolean
}

declare module 'orca' {
  interface PluginRequests {
    'config.get': { output: ConfigView }
    'config.save': { input: ConfigInput; output: ActionResult }
    'secret.set': { input: { value: string }; output: ActionResult }
    'secret.clear': { output: ActionResult }
    'bots.list': { output: { bots: BotView[]; error?: string } }
    'status.get': { output: StatusView }
    'bridge.connect': { output: ActionResult }
    'bridge.disconnect': { output: ActionResult }
  }
  interface PluginPanelEvents {
    'status.changed': StatusView
    'config.changed': ConfigView
  }
}
