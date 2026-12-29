import test from 'node:test'
import assert from 'node:assert/strict'
import {
  OPEN_ITEM_TIMEOUT_MS,
  openItemLink,
  type OpenItemProcess,
  type OpenItemSpawnOptions
} from '../src/item-routing'

const LINK = 'orca://bot/owner-1?botItem=42'

class FakeChild implements OpenItemProcess {
  killed = false
  unreffed = false
  private errorListeners: Array<(error: Error) => void> = []
  private exitListeners: Array<(code: number | null, signal: NodeJS.Signals | null) => void> = []

  once(event: 'error', listener: (error: Error) => void): void
  once(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): void
  once(
    event: 'error' | 'exit',
    listener:
      | ((error: Error) => void)
      | ((code: number | null, signal: NodeJS.Signals | null) => void)
  ): void {
    if (event === 'error') this.errorListeners.push(listener as (error: Error) => void)
    else {
      this.exitListeners.push(
        listener as (code: number | null, signal: NodeJS.Signals | null) => void
      )
    }
  }

  kill(): boolean {
    this.killed = true
    return true
  }

  unref(): void {
    this.unreffed = true
  }

  emitError(error: Error): void {
    for (const listener of this.errorListeners) listener(error)
  }

  emitExit(code: number | null, signal: NodeJS.Signals | null = null): void {
    for (const listener of this.exitListeners) listener(code, signal)
  }
}

test('openItemLink keeps the per-platform commands and resolves only on a zero exit', async () => {
  assert.equal(OPEN_ITEM_TIMEOUT_MS, 1800)
  const cases: Array<[NodeJS.Platform, string, string[]]> = [
    ['darwin', '/usr/bin/open', [LINK]],
    ['win32', 'rundll32.exe', ['url.dll,FileProtocolHandler', LINK]],
    ['linux', 'xdg-open', [LINK]]
  ]
  for (const [platform, command, args] of cases) {
    const child = new FakeChild()
    const calls: Array<{
      command: string
      args: readonly string[]
      options: OpenItemSpawnOptions
    }> = []
    const promise = openItemLink(LINK, 200, {
      platform,
      spawn: (cmd, spawnArgs, options) => {
        calls.push({ command: cmd, args: spawnArgs, options })
        return child
      }
    })
    assert.deepEqual(calls, [
      {
        command,
        args,
        options: { detached: true, stdio: 'ignore', windowsHide: true, shell: false }
      }
    ])
    assert.equal(child.unreffed, true)
    child.emitExit(0, null)
    await promise
  }
})

test('openItemLink rejects spawn errors and synchronous launch failures', async () => {
  const errored = new FakeChild()
  const pending = openItemLink(LINK, 200, { platform: 'linux', spawn: () => errored })
  errored.emitError(new Error('spawn ENOENT'))
  await assert.rejects(pending, /spawn ENOENT/)

  await assert.rejects(
    openItemLink(LINK, 200, {
      platform: 'linux',
      spawn: () => {
        throw new Error('launch boom')
      }
    }),
    /launch boom/
  )
})

test('openItemLink rejects non-zero exits and signal termination', async () => {
  const failed = new FakeChild()
  const nonZero = openItemLink(LINK, 200, { platform: 'win32', spawn: () => failed })
  failed.emitExit(1, null)
  await assert.rejects(nonZero, /exited with code 1/)

  const signalled = new FakeChild()
  const killed = openItemLink(LINK, 200, { platform: 'linux', spawn: () => signalled })
  signalled.emitExit(null, 'SIGTERM')
  await assert.rejects(killed, /ended by signal SIGTERM/)
})

test('openItemLink times out and kills a launcher that never exits', async () => {
  const child = new FakeChild()
  const started = Date.now()
  const pending = openItemLink(LINK, 25, { platform: 'linux', spawn: () => child })
  await assert.rejects(pending, /timed out/)
  assert.equal(child.killed, true)
  assert.equal(child.unreffed, true)
  assert.ok(Date.now() - started < 1000)
})

test('openItemLink fails immediately when the budget is not positive', async () => {
  let spawned = 0
  const spawn = () => {
    spawned += 1
    return new FakeChild()
  }
  for (const budget of [0, -1, Number.NaN]) {
    await assert.rejects(
      openItemLink(LINK, budget, { platform: 'linux', spawn }),
      /timed out/
    )
  }
  assert.equal(spawned, 0)
})
