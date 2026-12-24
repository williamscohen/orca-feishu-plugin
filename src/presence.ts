// Optional desktop-presence probe and bounded hold state for "Needs you" cards.
//
// The probe reads only the operating system's idle time and lock screen state:
// no shell, no user interpolation, a short timeout and a 15-second in-memory
// cache. Any unsupported platform, error or timeout is `unknown` and degrades
// to an immediate send so a card is never lost.
import { execFile } from 'node:child_process'

export type PresenceStatus = 'active' | 'away' | 'locked' | 'unknown'

export type PresenceSample =
  | { kind: 'ok'; idleMs: number; locked: boolean }
  | { kind: 'unknown'; reason: string }

export interface PresenceRunnerOptions {
  timeoutMs: number
}

/** Runs one fixed executable without a shell. Injectable so Linux CI is stable. */
export type PresenceRunner = (
  file: string,
  args: readonly string[],
  options: PresenceRunnerOptions
) => Promise<string>

export interface PresenceProbeOptions {
  platform?: () => string
  runner?: PresenceRunner
  now?: () => number
  cacheTtlMs?: number
  timeoutMs?: number
}

export const PRESENCE_CACHE_TTL_MS = 15_000
export const PRESENCE_COMMAND_TIMEOUT_MS = 2_000
export const PRESENCE_WIN32_TIMEOUT_MS = 7_000

/** Fixed, read-only Windows probe. It contains no user input or write operations. */
export const WIN32_PRESENCE_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -TypeDefinition @'",
  'using System;',
  'using System.Runtime.InteropServices;',
  'public static class FeishuBridgePresenceProbe {',
  '  [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }',
  '  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);',
  '  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);',
  '  [DllImport("user32.dll", SetLastError=true)] public static extern bool CloseDesktop(IntPtr hDesktop);',
  '  [DllImport("user32.dll", SetLastError=true, CharSet=CharSet.Unicode)] public static extern bool GetUserObjectInformation(IntPtr hObj, int nIndex, System.Text.StringBuilder pvInfo, uint nLength, out uint lpnLengthNeeded);',
  '  [DllImport("kernel32.dll")] public static extern uint GetTickCount();',
  '  public static string Read() {',
  '    uint idle = 0;',
  '    LASTINPUTINFO info = new LASTINPUTINFO();',
  '    info.cbSize = (uint)Marshal.SizeOf(info);',
  '    if (GetLastInputInfo(ref info)) idle = unchecked(GetTickCount() - info.dwTime);',
  '    bool locked = true;',
  '    IntPtr desktop = OpenInputDesktop(0, false, 0x0001);',
  '    if (desktop != IntPtr.Zero) {',
  '      try {',
  '        System.Text.StringBuilder name = new System.Text.StringBuilder(256);',
  '        uint needed = 0;',
  '        if (GetUserObjectInformation(desktop, 2, name, 512, out needed)) {',
  '          string value = name.ToString();',
  '          locked = value.Equals("Winlogon", StringComparison.OrdinalIgnoreCase);',
  '        }',
  '      } finally { CloseDesktop(desktop); }',
  '    }',
  '    return "idle_ms=" + idle + " locked=" + (locked ? "true" : "false");',
  '  }',
  '}',
  "'@",
  '[FeishuBridgePresenceProbe]::Read()'
].join('\n')

export function defaultPresenceRunner(
  file: string,
  args: readonly string[],
  options: PresenceRunnerOptions
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      { timeout: options.timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 },
      (error, stdout) => {
        if (error) reject(error)
        else resolve(typeof stdout === 'string' ? stdout : String(stdout))
      }
    )
  })
}

/** Parses the macOS `ioreg` HIDIdleTime line (nanoseconds). */
export function parseDarwinIdleOutput(output: string): number | null {
  const match = /["']?HIDIdleTime["']?\s*=\s*(\d+)/.exec(output)
  if (!match) return null
  const value = Number(match[1])
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** Parses the macOS `ioreg -n Root` lock flag. Missing means unlocked. */
export function parseDarwinLockedOutput(output: string): boolean {
  return /["']?CGSSessionScreenIsLocked["']?\s*=\s*(Yes|true|1)\b/i.test(output)
}

/** Parses the fixed Windows probe output. */
export function parseWin32PresenceOutput(
  output: string
): { idleMs: number; locked: boolean } | null {
  const idle = /idle_ms\s*=\s*(\d+)/i.exec(output)
  const locked = /locked\s*=\s*(true|false|1|0|yes|no)/i.exec(output)
  if (!idle || !locked) return null
  const idleMs = Number(idle[1])
  if (!Number.isFinite(idleMs) || idleMs < 0) return null
  return { idleMs, locked: /^(true|1|yes)$/i.test(locked[1]) }
}

/** Converts one raw sample into the four states used by the hold rule. */
export function resolvePresenceStatus(
  sample: PresenceSample,
  idleThresholdMs: number
): PresenceStatus {
  if (sample.kind === 'unknown') return 'unknown'
  if (sample.locked) return 'locked'
  if (sample.idleMs >= Math.max(0, idleThresholdMs)) return 'away'
  return 'active'
}

export type HoldAction = 'hold' | 'send'

/**
 * Locked/away/unknown sends immediately. Only an active desktop holds, and only
 * until the configured maximum hold time; at or after the cap the card sends.
 */
export function resolveHoldAction(input: {
  now: number
  heldSince: number
  status: PresenceStatus
  holdMaxMs: number
}): HoldAction {
  if (input.status !== 'active') return 'send'
  if (input.now - input.heldSince >= input.holdMaxMs) return 'send'
  return 'hold'
}

/**
 * Samples desktop presence for one decision. The first successful or unknown
 * sample is cached for 15 seconds; tests can inject the platform, runner and
 * clock so no real process is ever spawned.
 */
export class PresenceProbe {
  private readonly platform: () => string
  private readonly runner: PresenceRunner
  private readonly now: () => number
  private readonly cacheTtlMs: number
  private readonly timeoutMs?: number
  private cached: { at: number; sample: PresenceSample } | null = null

  constructor(options: PresenceProbeOptions = {}) {
    this.platform = options.platform ?? (() => process.platform)
    this.runner = options.runner ?? defaultPresenceRunner
    this.now = options.now ?? Date.now
    this.cacheTtlMs =
      typeof options.cacheTtlMs === 'number' && options.cacheTtlMs >= 0
        ? options.cacheTtlMs
        : PRESENCE_CACHE_TTL_MS
    this.timeoutMs = options.timeoutMs
  }

  private run(
    file: string,
    args: readonly string[],
    timeoutMs: number
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        reject(new Error('presence probe timeout'))
      }, timeoutMs)
      ;(timer as { unref?: () => void }).unref?.()
      this.runner(file, args, { timeoutMs }).then(
        (output) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          resolve(output)
        },
        (error) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          reject(error)
        }
      )
    })
  }

  async sample(): Promise<PresenceSample> {
    const at = this.now()
    if (
      this.cached &&
      at >= this.cached.at &&
      at - this.cached.at < this.cacheTtlMs
    ) {
      return this.cached.sample
    }
    const sample = await this.readSample()
    this.cached = { at, sample }
    return sample
  }

  private async readSample(): Promise<PresenceSample> {
    const platform = this.platform()
    try {
      if (platform === 'darwin') {
        const timeoutMs = this.timeoutMs ?? PRESENCE_COMMAND_TIMEOUT_MS
        const [idleOut, lockOut] = await Promise.all([
          this.run('ioreg', ['-c', 'IOHIDSystem', '-d', '4'], timeoutMs),
          this.run('ioreg', ['-n', 'Root', '-d', '1'], timeoutMs)
        ])
        const idleNs = parseDarwinIdleOutput(idleOut)
        if (idleNs === null) return { kind: 'unknown', reason: 'unparsed_idle' }
        return { kind: 'ok', idleMs: Math.floor(idleNs / 1_000_000), locked: parseDarwinLockedOutput(lockOut) }
      }
      if (platform === 'win32') {
        const timeoutMs = this.timeoutMs ?? PRESENCE_WIN32_TIMEOUT_MS
        const output = await this.run(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', WIN32_PRESENCE_SCRIPT],
          timeoutMs
        )
        const parsed = parseWin32PresenceOutput(output)
        if (!parsed) return { kind: 'unknown', reason: 'unparsed_output' }
        return { kind: 'ok', idleMs: parsed.idleMs, locked: parsed.locked }
      }
      return { kind: 'unknown', reason: 'unsupported_platform' }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      return { kind: 'unknown', reason: reason || 'probe_failed' }
    }
  }

  clearCache(): void {
    this.cached = null
  }
}

/** Bounded hold table for pending `(itemNumber, askEventId)` cards. */
export interface PresenceHoldEntry {
  key: string
  itemNumber: number
  askEventId: string
  heldSince: number
}

export const MAX_PRESENCE_HOLDS = 100

export function presenceHoldKey(itemNumber: number, askEventId: string): string {
  return `${itemNumber}:${askEventId}`
}

export class PresenceHoldTable {
  private readonly holds = new Map<string, PresenceHoldEntry>()

  get(key: string): PresenceHoldEntry | null {
    return this.holds.get(key) ?? null
  }

  hold(entry: PresenceHoldEntry): void {
    if (!entry.key || this.holds.has(entry.key)) return
    this.holds.set(entry.key, entry)
    while (this.holds.size > MAX_PRESENCE_HOLDS) {
      const oldest = this.holds.keys().next()
      if (oldest.done) break
      this.holds.delete(oldest.value)
    }
  }

  release(key: string): void {
    this.holds.delete(key)
  }

  prune(activeKeys: ReadonlySet<string>): void {
    for (const key of this.holds.keys()) {
      if (!activeKeys.has(key)) this.holds.delete(key)
    }
  }

  drain(): PresenceHoldEntry[] {
    return [...this.holds.values()]
  }

  clear(): void {
    this.holds.clear()
  }

  get size(): number {
    return this.holds.size
  }
}
