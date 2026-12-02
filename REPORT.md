# Feishu ↔ Orca Bots MVP — 工作报告

日期：2026-12-02  
分支：`feishu-mvp`（worker worktree）  
状态：**实现完成，离线验证通过；真实 Feishu 连接尚未测试（需要 owner 的凭据）。**

## 交付内容

| 文件 | 说明 |
| --- | --- |
| `orca-plugin.json` | manifest v2：`feishu-bridge` / `trusted-worker` / `main: dist/main.mjs` / 面板 `Feishu` / 状态栏项 / `secrets:own` + `storage:own` |
| `src/main.ts` | worker 入口、连接生命周期、面板请求、状态栏、错误去敏 |
| `src/bridge.ts` | 每会话队列、handoff、baseline、轮询、转发、超时 |
| `src/cli.ts` | `orca` CLI 解析与调用（`execFile`、无 shell、20s、16MiB、`.cmd` 支持、临时 `--body-file`） |
| `src/policy.ts` | 默认拒绝 allowlist 策略 |
| `src/dedup.ts` | `message_id` 去重 |
| `src/chunk.ts` | ANSI 清理 + 4000 字符分段（行/代码围栏） |
| `src/mapping.ts` | Feishu chat → Orca chat 映射持久化 |
| `src/replies.ts` | `lastSaid` 变化检测、最新 assistant 消息 |
| `src/discovery.ts` | 新 Bot 聊天发现（标题匹配、重试） |
| `src/panel.tsx` | 组件面板：状态、凭据、Bot、白名单、最近拒绝 |
| `src/panel.check.ts` | 面板 check 场景（empty / configured / error） |
| `test/*.test.ts` | 12 个测试文件，共 92 个测试（含本次进度卡片） |
| `test/fake-orca.mjs` | 假 `orca` 可执行文件 |
| `build.mjs` | esbuild 打包到 `dist/main.mjs` |
| `dist/main.mjs` | 已提交的 6.2 MB bundle |
| `README.md` | 中文安装/配置/安全/限制/排错/E2E 清单 |

`node_modules/`、`.orca/` 未提交（见 `.gitignore`）。`dist/` 已提交，克隆后可直接作为开发文件夹加载。

## 测试与检查（原始输出）

### `npm test`（先 `npm run build`，再 `orca plugin test .`）

```
✔ ...（64 个测试全部通过）
ℹ tests 64
ℹ suites 0
ℹ pass 64
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 11590.4706
10 test file(s) passed (node).
```

> `test/worker.test.ts` 加载的是打包后的 `dist/main.mjs`，所以测试脚本先构建；单独运行 `orca plugin test .` 前请先 `npm run build`。

覆盖：allowlist 策略、去重/TTL/容量、分段/ANSI/代码围栏、映射读写与损坏数据、baseline 检测、最新 assistant 消息、新会话发现、CLI 解析/`.cmd`/超时/错误/坏 JSON、配置归一化，以及两个真实 spawn 假 CLI 的集成场景（新建会话并转发、已有会话 baseline 两轮、超时提示、Markdown 失败回退、拒绝记录、群 @ 规则、重复消息）。

### `npm run build`

```
> orca-feishu-bridge@0.1.0 build
> node build.mjs

  dist\main.mjs  6.2mb

Done in 153ms
```

### `orca plugin validate .`

```
...\orca-plugin.json: ok
local.feishu-bridge 0.1.0 (trusted-worker)
  Runs its own code in a separate Node.js process on the Orca host, with your user account’s access to that machine.
  - Store and read secrets in the plugin's own encrypted file
  - Store data in the plugin's own storage folder
  adds panels: Feishu
  adds statusBarItems: Feishu
  Loading or enabling it needs --approve <fingerprint>; Orca prints the fingerprint.
```

退出码 0。

### `orca plugin check .`

```
...\orca-plugin.json: ok
feishu (src/panel.tsx, scenario "empty"): rendered 20 element(s)
  Heading "Feishu Bridge"
feishu (src/panel.tsx, scenario "configured"): rendered 23 element(s)
  Heading "Feishu Bridge"
feishu (src/panel.tsx, scenario "error"): rendered 22 element(s)
  Heading "Feishu Bridge"
  Callout danger "最近错误"
```

退出码 0，三个场景均成功渲染。

### bundle 在纯 Node 中可加载

```
$ node -e "import('./dist/main.mjs').then(m=>console.log('default:',typeof m.default))"
default: function
```

### 类型检查

```
$ npx tsc -p . --noEmit
（无输出，退出码 0）
```

### 干净副本的 `orca plugin inspect`

提交树（不含 `node_modules`、`.orca`、`.git`）复制到临时目录后：

```
local.feishu-bridge 0.1.0 (trusted-worker)
Content hash: <每次运行不同；见文件数与字节数> (37 files, ~6665 KB)
```

> `content hash` 覆盖整棵目录树，包括本报告，所以这里不锁定具体值；关键是 `orca plugin inspect` 退出码 0，且文件数/总大小远低于限制。

约 37 个文件 / 6.67 MB，低于 2,000 文件 / 50 MiB 限制；入口 6,492,486 字节（6.49 MB），低于 10 MiB。

> 注意：在**当前工作目录**直接运行 `orca plugin inspect .` 会把本地 `node_modules` 计入大小并报“exceeds the 52428800-byte limit”。提交的仓库不含 `node_modules`，开发文件夹模式也会跳过它；请不要提交 `node_modules`。

## 如何加载

```sh
cd /path/to/orca-feishu-plugin
orca plugin dev load .
# 按提示批准：
orca plugin dev reload . --approve <fingerprint>
```

或 Orca → Settings → Plugins → Development folders… → 添加该目录 → 审阅并启用。随后打开右侧 **Feishu** 面板配置 appId/appSecret、Bot 和白名单。

## 需要 owner 做的事

1. 提供 Feishu **自建应用**的 App ID / App Secret，并在开发者后台启用机器人能力。
2. 添加权限：`im:message:send_as_bot`、`im:message.p2p_msg:readonly`、`im:message.group_at_msg:readonly`；推荐再加 `im:chat:readonly`、`im:chat.members:read` 以显示名称。
3. 事件订阅选择**长连接**并添加 `im.message.receive_v1`；发布版本，确保应用对你可用。
4. 把机器人拉进群或直接私聊。
5. 在面板中选择 Orca Bot、填写 DM/群白名单并连接。
6. 按 `README.md` 的“手动端到端检查清单”逐项验证。

## 已知风险 / 未验证项

- **真实 Feishu 连接完全未测试**：没有 owner 的 appId/appSecret，无法验证长连接、事件格式、权限、markdown 发送回退、`resolveSenderNames`/`getChatInfo` 的实际行为。所有 Feishu 相关测试都使用假 channel/fake CLI。
- **真实 Orca CLI 的响应细节**：`bot list` / `bot chats` / `agent read` 的输出结构已在本机只读验证；`orchestration send --chat new` 的收据不含 chat id，因此新会话发现依赖 `bot chats` 标题与 subject 匹配（精确匹配 → 唯一包含 subject 的标题 → 唯一新会话，最多重试 10 秒；多义时绝不猜测，失败时不保存错误映射）。
- **新会话标题规则**：Orca 实际标题是 `your owner's agent: <subject>`；已兼容此前缀及用户改名，但若未来同时出现多个新会话且标题都不匹配，仍会放弃并提示失败。
- **时间戳比较**：baseline 检测使用本机 `Date.now()` 与 `lastActivityAt` 比较，假设同一台机器时钟；极端时钟回拨可能导致等待超时。
- **相同文本的连续回复**：检测依据是 `lastSaid` 变化；若 Bot 连续两轮回复文本完全相同，可能被判为无回复并超时。
- **一个 app 一个长连接**：同一 Feishu 应用不能同时被 OpenClaw/Hermes/本插件等多个客户端消费，否则事件会被拆分。
- **权限范围**：被允许的 Feishu 用户/群成员可以以 owner 的 Orca 身份驱动所选 Bot；这是产品语义，不是漏洞，但必须谨慎配置白名单。
- **系统密钥库**：`secrets.protection` 为 `unavailable` 时拒绝保存密钥，不会退回明文；此类机器上无法使用本插件。
- **CLI 路径**：若 `orca` 不在 PATH 且不在默认安装路径，需要用 `ORCA_CLI_COMMAND` 指定。
- **卸载数据删除**：卸载插件会删除映射与密钥；这是 Orca 的插件数据语义，已写入 README。

## 设计说明（给后续维护者）

- 每个 Feishu 会话严格串行：最多一个 handoff 在途，回复或超时后才处理下一条。
- 发送前读取映射 chat 的 `lastSaid` 作为 baseline；新会话 baseline 为 `null`。检测条件：chat 未关闭、`lastSaid` 非空且不等于 baseline、`lastActivityAt >= sentAt`。
- `lastSaid` 只是预览，永远不作为回复内容；转发内容来自 `orca agent read` 的最新 assistant 消息。
- 长正文通过临时 `--body-file`（0600，finally 删除）传递，避开命令行长度限制。
- 插件启动时若已有 appId + secret 会在后台自动连接，不阻塞面板请求。
- 手动 `connect` 会先关闭旧 channel 再创建新 channel；`reconnecting` 事件只更新状态，绝不再建第二个 channel。

## 本次改动：处理过程同步（进度卡片）

在原有「消息 → handoff → 轮询 → 转发回复」之上，增加一张**原地更新的进度卡片**：

| 文件 | 改动 |
| --- | --- |
| `src/replies.ts` | 新增 `progressView(entries, maxSteps)`：取最后一条 user 消息之后的工具名/状态、最新 pending approval/question、最新 error，文本用 `sanitizeCliText` 截断；`newestAssistantText` 不变 |
| `src/progress.ts`（新） | `buildProgressCard`（Feishu v1 卡片，`plain_text`，标题/颜色按 working/done/timeout/failed）和 `ProgressCard`（1500ms 节流、摘要去重、连续 3 次失败后撤回并停止） |
| `src/bridge.ts` | `ChannelPort` 增加可选 `updateCard`/`recallMessage`；handoff 后发卡片；`waitForReply` 每次轮询都 `readReply` 并回调 `onProgress`；`forward` 改为返回是否成功；超时/转发失败时优先更新卡片，卡片不可用时回退文本通知 |
| `src/cli.ts` | `readReply` 额外返回 `entries` 与 `limited` |
| `src/config.ts` / `src/protocol.ts` / `src/panel.tsx` / `src/panel.check.ts` | 新增 `showProgress`（默认 `true`）与面板开关「同步处理过程（进度卡片）」 |
| `src/main.ts` | 从真实 channel 实现 `updateCard` / `recallMessage` |
| `test/fake-orca.mjs` | 每个 chat 支持 `readSequence`（逐次 `agent read` 返回，最后一项重复），保持原有 `replies` 行为 |
| `test/*.test.ts` | 新增 `progress.test.ts`，扩展 `bridge` / `replies` / `config` / `cli` / `worker` / `panel` 测试 |
| `dist/main.mjs` | 重新构建 |

不显示思考过程（`orca agent read` 无 thinking/reasoning 条目），也不读取工具参数或输出。最终回复仍是新消息；卡片只做状态同步。未新增 capabilities（发送/更新卡片都用 `im:message:send_as_bot`），版本保持 `0.1.0`。

### 验证结果（worktree `feishu-mvp`）

```
$ npm test
ℹ tests 92
ℹ pass 92
ℹ fail 0
12 test file(s) passed (node).

$ npx tsc -p . --noEmit
（无输出，退出码 0）

$ orca plugin validate .
orca-plugin.json: ok
local.feishu-bridge 0.1.0 (trusted-worker)

$ orca plugin check .
feishu (src/panel.tsx, scenario "empty"): rendered 24 element(s)
feishu (src/panel.tsx, scenario "configured"): rendered 26 element(s)
feishu (src/panel.tsx, scenario "error"): rendered 26 element(s)
退出码 0
```

新增测试覆盖：进度视图切片/上限/pending/error/截断；卡片标题/颜色/图标/「…还有 N 步」/`plain_text`；节流与摘要去重、`finish` 强制、连续失败撤回；默认发卡片且最终回复仍为新消息；`showProgress:false` 与缺少 `updateCard` 时不发卡片；超时/转发失败优先更新卡片且不重复发文本；卡片发送失败仍转发回复；`showProgress` 默认/显式/损坏值。

### 未覆盖的风险

- 真实 Feishu 的 `im.v1.message.patch`（`updateCard`）与卡片 JSON 校验未在真实应用上验证；所有相关测试使用假 channel。
- 卡片更新有 1.5 秒节流、内容摘要不变时跳过，轮询间隔 2 秒，因此进度最多有约 2 秒延迟；极快的工具调用可能只体现在最终「已完成」卡片上。
- worker 重启会留下未完成的「处理中」卡片（设计上不在 `dispose` 时撤回）；仅在连续更新失败时尝试撤回一次。
