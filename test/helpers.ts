import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { JsonStorage } from '../src/mapping'

export const fakeOrcaScript = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url))
export const fakeOrcaCmd = fileURLToPath(new URL('./fixtures/fake-orca.cmd', import.meta.url))
export const echoArgsCmd = fileURLToPath(new URL('./fixtures/echo-args.cmd', import.meta.url))
export const echoArgsScript = fileURLToPath(new URL('./fixtures/echo-args.mjs', import.meta.url))

export interface StateFile {
  path: string
  read: <T = Record<string, unknown>>() => T
  write: (value: unknown) => void
  cleanup: () => void
}

export function createStateFile(initial: Record<string, unknown>): StateFile {
  const dir = mkdtempSync(join(tmpdir(), 'orca-feishu-bridge-test-'))
  const path = join(dir, 'state.json')
  writeFileSync(path, JSON.stringify(initial), 'utf8')
  return {
    path,
    read: <T = Record<string, unknown>>() => JSON.parse(readFileSync(path, 'utf8')) as T,
    write: (value: unknown) => writeFileSync(path, JSON.stringify(value), 'utf8'),
    cleanup: () => rmSync(dir, { recursive: true, force: true })
  }
}

export interface MemoryStorage extends JsonStorage {
  data: Map<string, unknown>
}

export function memoryStorage(initial: Record<string, unknown> = {}): MemoryStorage {
  const data = new Map<string, unknown>(Object.entries(initial))
  return {
    data,
    async get(key) {
      return data.has(key) ? data.get(key) : null
    },
    async set(key, value) {
      data.set(key, value)
    },
    async delete(key) {
      data.delete(key)
    }
  }
}

export function fakeEnv(statePath: string): Record<string, string | undefined> {
  return { ...process.env, FAKE_ORCA_STATE: statePath }
}
