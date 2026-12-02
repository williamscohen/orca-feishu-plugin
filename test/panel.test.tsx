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
