// Contract with @larksuite/channel: the bridge relies on a plain @all setting
// `mentionAll` without `mentionedBot`, and on a direct @bot setting both. If a
// future SDK changes that, policy would silently stop refusing @all-only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { RawMessageEvent } from '@larksuite/channel'

let sdk: typeof import('@larksuite/channel') | null = null
try {
  sdk = await import('@larksuite/channel')
} catch {
  sdk = null
}
const skip = sdk ? false : '@larksuite/channel is unavailable'

const BOT_OPEN_ID = 'ou_bot'

function rawEvent(mentions: RawMessageEvent['message']['mentions']): RawMessageEvent {
  return {
    sender: { sender_id: { open_id: 'ou_user' }, sender_type: 'user' },
    message: {
      message_id: 'om_1',
      chat_id: 'oc_1',
      chat_type: 'group',
      message_type: 'text',
      content: JSON.stringify({ text: '@_all hello' }),
      mentions
    }
  }
}

async function normalizeEvent(mentions: RawMessageEvent['message']['mentions']) {
  assert.ok(sdk, 'the SDK must be imported for this test to run')
  return sdk.normalize(rawEvent(mentions), {
    botIdentity: { openId: BOT_OPEN_ID, name: 'Bot' }
  })
}

test('SDK: @larksuiteoapi/node-sdk exports registerApp for the QR flow', async () => {
  // The QR module calls the SDK's top-level `registerApp`; a future major that
  // moves it would break one-click authorization with no other signal.
  let nodeSdk: typeof import('@larksuiteoapi/node-sdk') | null = null
  try {
    nodeSdk = await import('@larksuiteoapi/node-sdk')
  } catch {
    nodeSdk = null
  }
  assert.ok(nodeSdk, '@larksuiteoapi/node-sdk must be installed')
  assert.equal(typeof nodeSdk.registerApp, 'function')
})

test('package.json pins @larksuiteoapi/node-sdk to the lockfile version 1.77.0', () => {
  // `registerApp` is only in the dependency tree because @larksuite/channel
  // pulls it in; pin it exactly so a compatible-range bump cannot change the
  // bundled flow silently (the CI bundle diff would then hide the change).
  const pkg = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8')
  ) as { dependencies?: Record<string, string> }
  assert.equal(pkg.dependencies?.['@larksuiteoapi/node-sdk'], '1.77.0')
})

test('SDK: a normal text user message fills senderType and rawContentType', { skip }, async () => {
  // policy fails closed on a missing sender_type/message_type; the SDK must
  // keep populating both for an ordinary user text event.
  const message = await normalizeEvent([])
  assert.equal(message.senderType, 'user')
  assert.equal(message.senderIsBot, false)
  assert.equal(message.rawContentType, 'text')
})

test('SDK: an @all-only event sets mentionAll but not mentionedBot', { skip }, async () => {
  const message = await normalizeEvent([{ key: '@_all', id: {}, name: '所有人' }])
  assert.equal(message.mentionAll, true)
  assert.equal(message.mentionedBot, false)
})

test('SDK: @all plus a direct @bot sets both flags', { skip }, async () => {
  const message = await normalizeEvent([
    { key: '@_all', id: {}, name: '所有人' },
    { key: '@_user_1', id: { open_id: BOT_OPEN_ID }, name: 'Bot' }
  ])
  assert.equal(message.mentionAll, true)
  assert.equal(message.mentionedBot, true)
})
