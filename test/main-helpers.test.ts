import test from 'node:test'
import assert from 'node:assert/strict'
import { describeChatListError } from '../src/chat-error'

/** `LarkChannelError` carries a `code` string; the hint mapping reads it structurally. */
function channelError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code })
}

test('a permission failure names the missing scope without echoing the payload', () => {
  const error = channelError('permission_denied', 'raw platform payload')
  const message = describeChatListError(error, ['raw platform payload'])
  assert.match(message, /im:chat:readonly/)
  assert.equal(message.includes('raw platform payload'), false)
})

test('rate limits and connection failures get actionable Chinese hints', () => {
  assert.match(describeChatListError(channelError('rate_limited', 'too many')), /请求过于频繁/)
  assert.match(describeChatListError(channelError('not_connected', 'down')), /网络或长连接/)
  assert.match(describeChatListError(channelError('send_timeout', 'timeout')), /网络或长连接/)
})

test('unknown errors return a fixed generic message without backend detail', () => {
  const secret = 'raw-secret-value'
  const message = describeChatListError(new Error(`boom ${secret} \u0001‮`), [secret])
  assert.equal(message, '读取群列表失败，请稍后重试。')
  assert.equal(message.includes(secret), false)
  assert.equal(message.includes('boom'), false)
  assert.equal(message.includes('\u0001'), false)
  assert.equal(message.includes('‮'), false)
  assert.equal(describeChatListError(new Error('')), '读取群列表失败，请稍后重试。')
})
