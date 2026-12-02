// Regression: saving the App Secret used to re-read the whole config, wiping
// the App ID (and allowlists) the owner had typed but not saved yet, which left
// the Connect button permanently disabled.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from '../src/panel'

const emptyConfig = {
  appId: '',
  botName: '',
  dmAllowlist: [] as string[],
  groupsEnabled: false,
  groupAllowlist: [] as string[],
  groupSenderAllowlist: [] as string[],
  showProgress: false,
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

test('saving the secret keeps an unsaved App ID and enables Connect', async () => {
  const host = mockHost({
    requests: {
      'config.get': emptyConfig,
      'status.get': emptyStatus,
      'bots.list': { bots: [] },
      'secret.set': { ok: true, hasSecret: true }
    },
    results: { 'secrets.protection': { status: 'os-keyring' } }
  })
  const view = await mount(panel, { host })
  try {
    await view.type({ label: 'App ID' }, 'cli_example')
    await view.type({ label: 'App Secret' }, 'app-secret')
    await view.press({ role: 'button', text: '保存密钥' })

    assert.equal(view.valueOf({ label: 'App ID' }), 'cli_example')
    const connect = view.find({ role: 'button', text: '连接' })
    assert.ok(connect)
    assert.equal(connect.disabled, false)
    assert.deepEqual(view.errors, [])
    assert.deepEqual(view.refusals, [])
  } finally {
    await view.unmount()
  }
})

test('the optional group sender allowlist is saved with the config', async () => {
  const host = mockHost({
    requests: {
      'config.get': { ...emptyConfig, groupsEnabled: true },
      'status.get': emptyStatus,
      'bots.list': { bots: [] },
      'config.save': { ok: true }
    },
    results: { 'secrets.protection': { status: 'os-keyring' } }
  })
  const view = await mount(panel, { host })
  const field = { label: '群内发送者 open_id 白名单（可选，每行一个）' }
  try {
    assert.equal(view.valueOf(field), '')
    await view.type(field, 'ou_trusted\nou_second')
    await view.press({ role: 'button', text: '保存配置' })

    const saves = host.calls
      .map(
        (call) => call.params as { name?: string; input?: { groupSenderAllowlist?: string[] } }
      )
      .filter((params) => params.name === 'config.save')
    assert.deepEqual(saves.at(-1)?.input?.groupSenderAllowlist, ['ou_trusted', 'ou_second'])
    assert.deepEqual(view.errors, [])
  } finally {
    await view.unmount()
  }
})

test('the progress switch defaults off and saving persists showProgress', async () => {
  const host = mockHost({
    requests: {
      'config.get': emptyConfig,
      'status.get': emptyStatus,
      'bots.list': { bots: [] },
      'config.save': { ok: true }
    },
    results: { 'secrets.protection': { status: 'os-keyring' } }
  })
  const view = await mount(panel, { host })
  const sw = { role: 'switch', label: '同步处理过程（进度卡片）' }
  try {
    assert.equal(view.valueOf(sw), false)
    await view.toggle(sw)
    assert.equal(view.valueOf(sw), true)
    await view.press({ role: 'button', text: '保存配置' })

    const saves = host.calls
      .map((call) => call.params as { name?: string; input?: { showProgress?: boolean } })
      .filter((params) => params.name === 'config.save')
    assert.equal(saves.at(-1)?.input?.showProgress, true)
    assert.deepEqual(view.errors, [])
  } finally {
    await view.unmount()
  }
})
