# Feishu Bridge 0.8.0 发布说明

> 状态：待发布（基于 `main @ 77ba129128534d031ff07d1507e498fc87263f7c`，整合 PR #39、PR #40 与 v0.8.0 控制台 UI PR）。零新增宿主权限（仍仅 `secrets:own` + `storage:own`）、零新增 npm 依赖、零遥测，完全向后兼容。

## 核心能力

### 1. CardKit 2.0 真流式回复与极简元信息页脚
- **CardKit 2.0 流式回复（`streamingReplyEnabled`，默认开启）**：在 Bot 生成回复期间通过 CardKit 2.0 原地流式更新卡片正文，生成结束后原地无缝升级为最终 Card 2.0 回复（多卡分段时第 1 张卡原地更新，后续卡片顺序发出）。流式正文发送前统一脱敏并过滤本地图片/文件未闭合标记，撤回取消时立即停止流式更新并尽量关闭流式态。
- **极简元信息页脚（`replyCardMetaFooter`，默认关闭）**：开启后在最终 Card 2.0 回复底部附加极简一行 `Bot 名 · 用时 Xs`，与群聊 `owner-dm`（私聊触发者）回群 AppLink 共存。
- **权限授权与旧应用静默降级**：
  - 新扫码一键授权会自动在最小权限模板中增加 `cardkit:card:write`。
  - 既有老应用若尚未开通 `cardkit:card:write`（接口返回 403 / 99991672 / 权限不足），worker 会按连接标记降级，后续回复静默回退为标准 Card 2.0，**不报错、不阻塞回复，也不强制要求重新扫码授权**。
  - 在控制台「路由与回复」页的回复卡片模式卡片内提供这两个即时保存开关；切换为「经典气泡（`classic`）」模式时自动禁用并提示仅 Card 2.0 模式生效。

### 2. 群聊近期上下文交互卡片可读化
- 开启可选的群聊近期上下文（`groupRecentContextMessages > 0`，默认仍关闭且一键授权不预申请 `im:message.group_msg`）时，历史消息中的飞书交互卡片不再退化为不可读占位符，而是提取为受控的纯文本摘要并置于 `GROUP_CONTEXT` 不可信边界内。

### 3. 严格按需的零遥测版本更新检查
- Worker 侧新增按需 `update.check` RPC：仅向固定端点 `api.github.com/repos/williamscohen/orca-feishu-plugin/releases/latest` 发起只带 `User-Agent` 与 `Accept` 两个固定头的 HTTPS 请求（不发送任何用户、租户、设备或应用标识），严格校验证书、禁止跨站重定向、限制响应 ≤256 KiB、总超时 8 秒、5 分钟内存缓存（失败不缓存）、仅识别稳定版 SemVer（忽略 draft/prerelease）并校验精确的 GitHub Release 标签页地址。
- 控制台「概览」页新增「版本与更新」条：
  - **严格按需**：打开面板或切换应用时**绝不**自动发起更新检查；首次点击「检查更新」走 `{ force: false }`，后续再次点击走 `{ force: true }`，受 `RequestGeneration` 与卸载守卫保护。
  - 完整覆盖检查中、已是最新（含当前版本与检查时间）、发现新版本横幅（`v0.8.0 → vX.Y.Z` + 可选发布日期 +「查看发布页」按钮经 `isSafeReleaseUrl` 严格校验后调用 `openReleaseUrl`，外部浏览器不可用时自动提供复制链接回退）与脱敏错误提示四种状态。

### 4. 升级版群聊选择弹窗
- 「安全与访问」页的群聊选择弹窗全面升级：
  - 每行展示 `32×32px` 圆形群头像：worker 侧有界并发拉取并沿用 SSRF + 魔数校验链（30 分钟内存 TTL 缓存），面板严格经 `safeAvatarDataUri` 校验后渲染 `<img>`，缺失或无效时回退双字 monogram。
  - 展示群名、可选单行截断群简介（悬停 `title` 查看完整简介）、`chat_id` 与「已在白名单」状态徽标。
  - 搜索框同时匹配群名、群简介与 `chat_id`；弹窗内新增「刷新」按钮（受 `RequestGeneration` 保护）与轻量手动输入 `oc_...` 快速加入栏（校验格式后直接勾选并合并进草稿）。

### 5. 会话绑定脱敏预览与内联直发消息
- 「会话绑定」页为每条绑定卡片新增：
  - **可折叠对话预览（默认折叠）**：按需展开查看 worker 返回的脱敏、截断版 `lastAsked` / `lastSaid` 摘要（最多 160 字符）。
  - **内联直发消息**：支持在控制台直接向已绑定飞书会话发送文本消息（`<textarea rows={2} maxLength={2000}>`、实时 `x/2000` 字数统计、`Ctrl/Cmd+Enter` 快捷发送）；每次发送生成独立 `clientRequestId` 配合 worker 60 秒幂等去重；发送成功清空输入并提示，失败保留输入并内联展示脱敏错误；应用未连接时禁用并给出明确 tooltip 提示。

### 6. 双语控制台打磨、头像阈值对齐与商店截图更新
- 将面板侧 `MAX_AVATAR_DATA_URI_LENGTH` 从 `512 * 1024` 对齐为 `700_000`（与 worker `AVATAR_MAX_DATA_URI_LENGTH` 一致）。
- 完整补齐所有新增文案的中英文对等词条（`brandSub` 升级为 `v0.8.0 控制台` / `v0.8.0 Console`，权限说明同步覆盖 `cardkit:card:write`）。
- 严格保持宽窄屏唯一滚动容器（`.app`）与窄屏顶栏吸顶（`.narrow-topbar` `position: sticky; top: 0`）不变量。
- 基于真实构建产物 `dist/panel.html` 重拍全部 6 张商店截图（`overview` / `routing` / `logs` × 浅色 / 深色，`1440×960`）。

## 权限与安全架构
- **宿主权限**：`orca-plugin.json` 仍严格仅声明 2 项最小权限——`secrets:own` 与 `storage:own`；不申请 workspace、agent 或通知权限。
- **零遥测与零外网面板**：`dist/panel.{html,css,js}` 经静态扫描确认对 `https?://`、`fetch(`、`WebSocket`、`EventSource`、`XMLHttpRequest`、`sendBeacon` 匹配数为 0；更新检查仅在 worker 中由用户手动点击触发。

## 升级说明
- 直接升级即可，所有既有配置、密钥与会话绑定完全兼容。
- 已有应用无需重新授权即可继续正常使用；如需启用 CardKit 2.0 真流式回复，可在飞书开放平台补充 `cardkit:card:write` 权限并发布应用版本，或重新执行一次扫码一键授权。
- 相关文档：`README.md`、`docs/listing-materials.md`。

## 验证摘要
- 全套构建与产物一致性：`npm run build` 且 `git diff --exit-code -- dist/` 通过。
- 静态与类型门禁：`orca plugin types .`、`npx tsc --noEmit`、`npm run lint`、`orca plugin validate .`、`orca plugin check .`、`npm audit --omit=dev --audit-level=high` 全通过；`dist/panel.{html,css,js}` 零网络字面量扫描匹配数为 0。
- 单元与集成测试：`npm run test:ci`（882 项，879 通过、3 跳过、0 失败）与 `npm test`（1034 项，1031 通过、3 跳过、0 失败，44 个测试文件，含 `worker.test.ts`）全绿。
- 宽窄屏无头 Chrome CDP 实测：在 `1440×700` 与 `390×700` 两个视口覆盖全部 5 个页签、`GroupPickerModal` 与 `SessionsTab` 交互，确认 0 横向溢出、真实 `mouseWheel` 滚轮可滚到底部、窄屏滚动后 `.narrow-topbar` `top === 0`。
