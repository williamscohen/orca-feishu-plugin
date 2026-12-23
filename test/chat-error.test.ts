import test from 'node:test'
import assert from 'node:assert/strict'
import { describeChatListError } from '../src/chat-error'

function codeError(code: string, message = 'raw backend detail'): Error & { code: string } {
  return Object.assign(new Error(message), { code })
}

test('known chat-list error codes map to fixed actionable hints', () => {
  assert.match(
    describeChatListError(codeError('permission_denied')),
    /缺少读取群信息的权限.*im:chat:readonly/
  )
  assert.match(describeChatListError(codeError('rate_limited')), /请求过于频繁/)
  assert.match(describeChatListError(codeError('not_connected')), /网络或长连接/)
  assert.match(describeChatListError(codeError('send_timeout')), /网络或长连接/)
  for (const code of ['permission_denied', 'rate_limited', 'not_connected', 'send_timeout']) {
    const message = describeChatListError(codeError(code, 'raw backend detail with secret-value'))
    assert.equal(message.includes('raw backend detail'), false, code)
    assert.equal(message.includes('secret-value'), false, code)
  }
})

test('unknown or malformed errors always return the fixed generic message', () => {
  const generic = '读取群列表失败，请稍后重试。'
  const inputs: unknown[] = [
    new Error('permission denied: secret-value'),
    Object.assign(new Error('boom secret-value'), { code: 'unknown_code' }),
    { code: 500, message: 'raw detail' },
    { description: 'raw detail secret-value' },
    'string error with secret-value',
    42,
    null,
    undefined
  ]
  for (const input of inputs) {
    const message = describeChatListError(input, ['secret-value'])
    assert.equal(message, generic)
    assert.equal(message.includes('secret-value'), false)
    assert.equal(message.includes('raw detail'), false)
    assert.equal(message.includes('boom'), false)
  }
  // The optional secrets argument stays accepted for existing callers.
  assert.equal(describeChatListError(new Error('x'), new Set(['x'])), generic)
})

test('unknown error text with controls, bidi or secrets is never echoed to the panel', () => {
  const secret = 'sk-very-secret-value'
  const error = new Error(`upstream ${secret} \u0001 \u202e https://internal.example/path`)
  const message = describeChatListError(error, [secret])
  assert.equal(message, '读取群列表失败，请稍后重试。')
  assert.equal(message.includes(secret), false)
  assert.equal(message.includes('\u0001'), false)
  assert.equal(message.includes('\u202e'), false)
  assert.equal(message.includes('internal.example'), false)
})
