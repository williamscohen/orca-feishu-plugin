// The OS trust-store merge is exercised with a fake TLS API so the test never
// changes this process's default CA store.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installSystemCaTrust, type TlsCaApi } from '../src/system-ca'

test('merges default and system roots, de-duplicates, and installs once', () => {
  const installed: string[][] = []
  const api: TlsCaApi = {
    getCACertificates: (type) =>
      type === 'default' ? ['default-a', 'shared'] : ['system-b', 'shared'],
    setDefaultCACertificates: (certs) => installed.push(certs)
  }

  const result = installSystemCaTrust(api)

  assert.deepEqual(result, { default: 2, system: 2, total: 3, installed: true })
  assert.deepEqual(installed, [['default-a', 'shared', 'system-b']])
})

test('keeps working when the system store has no certificates', () => {
  const installed: string[][] = []
  const result = installSystemCaTrust({
    getCACertificates: (type) => (type === 'default' ? ['default-a'] : []),
    setDefaultCACertificates: (certs) => installed.push(certs)
  })

  assert.deepEqual(result, { default: 1, system: 0, total: 1, installed: true })
  assert.deepEqual(installed, [['default-a']])
})

test('reports unavailable without throwing when the API is missing', () => {
  assert.deepEqual(installSystemCaTrust({}), {
    default: 0,
    system: 0,
    total: 0,
    installed: false
  })
  assert.deepEqual(
    installSystemCaTrust({ getCACertificates: () => ['default-a'] }),
    { default: 0, system: 0, total: 0, installed: false }
  )
})

test('a throwing getter leaves the default store untouched', () => {
  let setterCalls = 0
  const result = installSystemCaTrust({
    getCACertificates: (type) => {
      if (type === 'system') throw new Error('system store unavailable')
      return ['default-a']
    },
    setDefaultCACertificates: () => {
      setterCalls += 1
    }
  })

  assert.deepEqual(result, { default: 0, system: 0, total: 0, installed: false })
  assert.equal(setterCalls, 0)
})

test('a throwing setter is reported instead of escaping', () => {
  const result = installSystemCaTrust({
    getCACertificates: (type) => (type === 'default' ? ['default-a'] : ['system-b']),
    setDefaultCACertificates: () => {
      throw new Error('install failed')
    }
  })

  assert.deepEqual(result, { default: 1, system: 1, total: 2, installed: false })
})

test('a non-array certificate result is treated as unavailable', () => {
  let setterCalls = 0
  const result = installSystemCaTrust({
    getCACertificates: (() => 'not-a-list') as unknown as TlsCaApi['getCACertificates'],
    setDefaultCACertificates: () => {
      setterCalls += 1
    }
  })

  assert.equal(result.installed, false)
  assert.equal(setterCalls, 0)
})
