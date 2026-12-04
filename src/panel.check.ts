// `orca plugin check` renders the panel once per scenario against a stand-in host,
// so check never needs the real CLI, Feishu or Orca.
import { defineCheck } from 'orca/testing'

const emptyConfig = {
  appId: '',
  domain: 'feishu' as const,
  botName: '',
  dmAllowlist: [],
  groupsEnabled: false,
  groupAllowlist: [],
  groupSenderAllowlist: [],
  showProgress: false,
  replyTimeoutMinutes: 2,
  hasSecret: false
}

const emptyStatus = {
  state: 'disconnected' as const,
  error: null,
  lastRefused: null,
  appId: '',
  hasSecret: false,
  botName: ''
}

const configuredConfig = {
  appId: 'cli_example',
  domain: 'feishu' as const,
  botName: 'TestBot',
  dmAllowlist: ['ou_allowed'],
  groupsEnabled: true,
  groupAllowlist: ['oc_allowed'],
  groupSenderAllowlist: ['ou_trusted'],
  showProgress: true,
  replyTimeoutMinutes: 10,
  hasSecret: true
}

export default defineCheck({
  empty: {
    requests: {
      'config.get': emptyConfig,
      'status.get': emptyStatus,
      'bots.list': { bots: [] }
    }
  },
  configured: {
    requests: {
      'config.get': configuredConfig,
      'status.get': {
        state: 'connected' as const,
        error: null,
        lastRefused: { kind: 'dm' as const, id: 'ou_blocked', at: 1 },
        appId: 'cli_example',
        hasSecret: true,
        botName: 'TestBot'
      },
      'bots.list': {
        bots: [
          { id: 'bot-1', name: 'TestBot', agent: 'claude', paused: false },
          { id: 'bot-2', name: 'Backup', agent: 'codex', paused: true }
        ]
      }
    }
  },
  error: {
    requests: {
      'config.get': { ...configuredConfig, hasSecret: false },
      'status.get': {
        state: 'error' as const,
        error: '连接失败：app_id 无效',
        lastRefused: null,
        appId: 'cli_example',
        hasSecret: false,
        botName: 'TestBot'
      },
      'bots.list': { bots: [], error: '找不到 orca 命令行。' }
    }
  }
})
