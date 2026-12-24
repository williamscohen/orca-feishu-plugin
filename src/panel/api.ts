// Typed access to the frame API. Orca validates every `plugin.request` input
// as strict JSON, so `undefined` fields are dropped before the call.
import '../protocol'
import type { PluginRequests } from 'orca'
import type { OrcaFrameApi } from 'orca/frame'
import { isSafeExternalUrl, isSafeReleaseUrl, isSafeUpgradeUrl } from './state'

export const NO_FRAME_MESSAGE =
  '这个面板需要在 Orca 桌面应用中打开：当前环境没有 window.orca，无法连接插件 worker。'

export function frameApi(): OrcaFrameApi | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { orca?: OrcaFrameApi }).orca
}

export async function request<K extends keyof PluginRequests>(
  name: K,
  input?: PluginRequests[K] extends { input: infer I } ? I : undefined,
  options?: { timeoutMs?: number }
): Promise<PluginRequests[K] extends { output: infer O } ? O : null> {
  const frame = frameApi()
  if (!frame) throw new Error(NO_FRAME_MESSAGE)
  const cleanInput = input === undefined ? undefined : (JSON.parse(JSON.stringify(input)) as typeof input)
  return frame.plugin.request(name, cleanInput as never, options) as Promise<
    PluginRequests[K] extends { output: infer O } ? O : null
  >
}

/** A short, single-line message safe to show in a toast or an inline alert. */
export function describeError(error: unknown, fallback = '操作失败，请查看插件日志。'): string {
  const message =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message ?? '').trim()
      : error instanceof Error
        ? error.message.trim()
        : ''
  if (!message) return fallback
  return message.length > 300 ? `${message.slice(0, 300)}…` : message
}

/**
 * Opens an allowlisted https URL in the OS browser; false when the frame has no
 * shell. The allowlist is enforced here as well as at the call site, so no
 * future caller can hand an arbitrary scheme/host to the shell.
 */
export async function openExternal(url: string): Promise<boolean> {
  if (!isSafeExternalUrl(url)) return false
  const shell = frameApi()?.shell
  if (!shell) return false
  const result = await shell.openExternal(url)
  return result.opened
}

/**
 * Opens a verified B3 app permission upgrade launcher URL in the OS browser;
 * false when the URL fails the strict canonical launcher allowlist or the
 * frame shell is unavailable.
 */
export async function openUpgradeUrl(url: string): Promise<boolean> {
  const trimmed = typeof url === 'string' ? url.trim() : ''
  if (!isSafeUpgradeUrl(trimmed)) return false
  const shell = frameApi()?.shell
  if (!shell) return false
  try {
    const result = await shell.openExternal(trimmed)
    return result.opened === true
  } catch {
    return false
  }
}

/**
 * Opens a verified GitHub release tag URL in the OS browser; false when the
 * URL fails the strict release allowlist or the frame shell is unavailable.
 */
export async function openReleaseUrl(url: string): Promise<boolean> {
  const trimmed = typeof url === 'string' ? url.trim() : ''
  if (!isSafeReleaseUrl(trimmed)) return false
  const shell = frameApi()?.shell
  if (!shell) return false
  try {
    const result = await shell.openExternal(trimmed)
    return result.opened === true
  } catch {
    return false
  }
}
