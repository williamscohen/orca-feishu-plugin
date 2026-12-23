// Actionable hints for a failed Bot chat-list read.
//
// This module deliberately has no SDK import: the Orca plugin test loader only
// allows relative imports and `orca`, and the hint logic is pure string work.
// The channel SDK's `LarkChannelError` carries a `code` string; reading it
// structurally keeps this module loadable everywhere (including tests) without
// coupling the mapping to a class identity.
/**
 * Maps a `listChats` failure to a short, actionable Chinese hint. Only known
 * error codes get a specific hint; unknown failures return a fixed generic
 * message so backend error text (which may carry URLs, ids or secrets) never
 * reaches the panel.
 */
export function describeChatListError(
  error: unknown,
  _secrets: Iterable<string> = []
): string {
  const code = (error as { code?: unknown } | null | undefined)?.code
  switch (code) {
    case 'permission_denied':
      return '读取群列表失败：应用缺少读取群信息的权限（im:chat:readonly），请在开发者后台添加权限并重新发布应用。'
    case 'rate_limited':
      return '读取群列表失败：请求过于频繁，请稍后重试。'
    case 'not_connected':
    case 'send_timeout':
      return '读取群列表失败：网络或长连接暂时不可用，请稍后重试。'
    default:
      break
  }
  return '读取群列表失败，请稍后重试。'
}
