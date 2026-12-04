// Typed access to the frame API. Orca validates every `plugin.request` input
// as strict JSON, so `undefined` fields are dropped before the call.
import '../protocol'
import type { PluginRequests } from 'orca'
import type { OrcaFrameApi } from 'orca/frame'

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

/** Opens an http(s) URL in the OS browser; false when the frame has no shell. */
export async function openExternal(url: string): Promise<boolean> {
  const shell = frameApi()?.shell
  if (!shell) return false
  const result = await shell.openExternal(url)
  return result.opened
}
