import test from 'node:test'
import assert from 'node:assert/strict'
import {
  OPEN_ITEM_TIMEOUT_MS,
  groupRelay,
  itemLink,
  openItemLink,
  type OpenItemProcess,
  type OpenItemSpawnOptions
} from '../src/item-routing'
import type { OrcaItem } from '../src/item-format'

const LINK = 'orca://bot/owner-1?botItem=42'

function routingItem(overrides: Partial<OrcaItem> = {}): OrcaItem {
  return {
    uid: 'uid-1',
    number: 42,
    owner: { botId: 'owner-1', name: 'Nova' },
    title: 'Ship it?',
    status: 'needs_you',
    chat: { id: 'bot-group-member-seat' },
    question: null,
    version: 1,
    lastEventId: 'e1',
    updatedAt: 1,
    ...overrides
  }
}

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

test('openItemLink rejects unsupported platforms without spawning', async () => {
  let spawned = 0
  await assert.rejects(
    openItemLink(LINK, 200, {
      platform: 'freebsd' as NodeJS.Platform,
      spawn: () => {
        spawned += 1
        return new FakeChild()
      }
    }),
    /Unsupported desktop/
  )
  assert.equal(spawned, 0)
})

test('itemLink only builds bounded bot deep links and excludes access-request', () => {
  assert.equal(itemLink('owner-1', 42), LINK)
  assert.equal(itemLink('A_b-9', 1), 'orca://bot/A_b-9?botItem=1')
  const longest = 'a'.repeat(128)
  assert.equal(itemLink(longest, 9_999_999_999), `orca://bot/${longest}?botItem=9999999999`)
  const rejected: Array<[string | undefined, number]> = [
    [undefined, 42],
    ['', 42],
    ['a'.repeat(129), 42],
    ['bad id', 42],
    ['owner/1', 42],
    ['owner:1', 42],
    ['owner.1', 42],
    ['owner%2F1', 42],
    ['access-request', 42],
    ['access-request', 1],
    ['owner-1', 0],
    ['owner-1', -1],
    ['owner-1', 1.5],
    ['owner-1', Number.NaN],
    ['owner-1', Number.POSITIVE_INFINITY],
    ['owner-1', 10_000_000_000]
  ]
  for (const [botId, number] of rejected) {
    assert.equal(itemLink(botId, number), null, `${String(botId)} / ${String(number)}`)
  }
})

test('groupRelay accepts only a valid owner bot and group-seat chat id', () => {
  for (const seat of ['bot-group-member-seat', 'bot-group-member-A_b-9']) {
    const relay = groupRelay(routingItem({ chat: { id: seat } }), 'e9', 'Yes')
    assert.ok(relay, seat)
    assert.equal(relay!.bot, 'owner-1')
    assert.equal(relay!.chat, 'new')
    assert.equal(relay!.subject, 'Relay Feishu answer for item #42')
    const line = relay!.body.split('\n')[1]!
    const target = JSON.parse(line.slice(line.indexOf('：') + 1)) as Record<string, unknown>
    assert.deepEqual(target, {
      uid: 'uid-1',
      ownerBotId: 'owner-1',
      chatId: seat,
      askEventId: 'e9'
    })
    // Temporary-path characters stay restricted in the instructions.
    assert.match(relay!.body, /只使用字母、数字、点、下划线、连字符、斜杠、反斜杠、冒号和空格/)
    assert.match(relay!.body, /不要包含引号、美元符号、反引号、百分号和感叹号/)
    assert.equal(relay!.body.split('\n').at(-1), JSON.stringify({
      itemNumber: 42,
      askEventId: 'e9',
      answer: 'Yes'
    }))
  }

  const rejected: Array<Partial<OrcaItem>> = [
    { chat: { id: 'chat-1' } },
    { chat: { id: 'bot-group-member-' } },
    { chat: { id: 'bot-group-member-a b' } },
    { chat: { id: 'bot-group-member-a/b' } },
    { chat: { id: 'bot-group-member-a.b' } },
    { chat: null },
    { owner: null },
    { owner: { name: 'Nova' } },
    { owner: { botId: 'bad --to other', name: 'Nova' } },
    { owner: { botId: 'access-request', name: 'Nova' } },
    { number: 0 }
  ]
  for (const patch of rejected) {
    assert.equal(groupRelay(routingItem(patch), 'e9', 'Yes'), null, JSON.stringify(patch))
  }
})

test('groupRelay tells the bot about the Home Chat fallback for a gone or closed seat', () => {
  const reachable = groupRelay(routingItem(), 'e9', 'Yes')!
  assert.match(reachable.body, /原群组会话已关闭或不可达/)
  assert.match(reachable.body, /Home Chat（首页会话）/)
  assert.doesNotMatch(reachable.body, /等待群组处理/)
  assert.equal(reachable.body.includes('"chatGone"'), false)

  const gone = groupRelay(
    routingItem({ chat: { id: 'bot-group-member-seat', gone: true } }),
    'e9',
    'Yes'
  )!
  assert.match(gone.body, /原群组会话已不可达/)
  assert.match(gone.body, /Home Chat（首页会话）/)
  assert.match(gone.body, /"chatGone":true/)
  assert.match(gone.body, /"chatId":"bot-group-member-seat"/)
})
