# Feishu Bridge 0.9.0 发布说明

> 状态：待发布（基于 `main @ c615f728e10c763fbb3f3a43fecbd0d89ea9d59d`，整合 v0.9.0 阶段一 PR #42/#43 与阶段二控制台 UI PR）。零新增宿主权限（仍仅 `secrets:own` + `storage:own`）、零新增 npm 依赖、零遥测，完全向后兼容。

## 核心能力

### 1. 重启恢复与 4 类终态结果分类
- **持久化待恢复任务（`openRuns`）**：等待超时时仅持久化最小恢复元数据（会话键、Bot 名、Orca 会话 id、消息 id、handoff ref 与 transcript 锚点计数/哈希等；**不保存消息正文、发送者/群名称、预览或附件路径**），重启或重连后自动恢复未过期的后台监听。
- **恢复四道门禁**：按 TTL、`asyncPushEnabled` 开关、当前访问策略（白名单/群开关）、已送达/已撤回幂等顺序判定；任一不过则删除对应恢复行而不是重新监听；前台仍有活跃会话时保留持久化行但不注册竞争监听，避免重复推送。
- **已送达环（`deliveredRefs`）**：有界持久化本轮已送达 handoff ref；重启后不会把崩溃前已成功发送的回复再发一遍。读取已送达环发生瞬时存储失败时按 **fail-closed** 处理：不发送、不写入 `deliveredRefs`、不删除 `openRuns`，保留监听等待下一轮存储恢复后**只精确送达一次**。
- **4 类终态分类**：`completed`（正常回复）、`failed`（任务失败）、`chat_closed`（Orca 会话关闭）、`expired`（TTL 过期）。失败或会话关闭会提前结束等待并发送脱敏提示（群聊只发通用提示，私聊才附脱敏摘要，最多 200 字符）。
- 控制台「概览」页进行中/异步跟踪 KPI 卡片在 `recoveredRuns > 0` 时以紧凑副标题展示双语恢复计数（如 `已恢复 1 个任务` / `1 recovered`），不增加额外 KPI 卡片。

### 2. 决策卡回调闭环（`card.action.trigger`）
- `Needs you` 决策卡按钮回调走 `card.action.trigger` 长连接回调：服务端重新查询 `orca bot item show` 解析真实选项，校验操作人 `open_id` 属于本应用 DM 白名单、事项仍为 `needs_you`、Bot 属于本应用配置；按钮 `value` 不携带可伪造的答案文本；重复点击幂等。
- 点击成功后即时回包并原地把卡片更新为绿色「✅ 已回复 · #编号」（保留 Card 2.0 → Card 1.0 降级），无需等待后续消息。
- **新扫码应用**会自动订阅 `card.action.trigger` 回调（零新增 OAuth scope）；**v0.9.0 之前创建的存量应用**需在飞书开放平台「事件与回调」中手动开启 `card.action.trigger` 回调并发布新版本（或重新扫码授权），否则点击不会触发回调也不会报错。兜底路径：**引用该决策卡回复文字**（仅适用于 v0.9+ 发出且在当前 worker 本地追踪的卡片）或私聊 `/answer <编号> <内容>`（对所有卡片始终有效）。

### 3. 群历史增量游标与控制台开关
- 可选的群聊近期上下文（`groupRecentContextMessages > 0`，默认仍关闭，仍需手动开通 `im:message.group_msg`）默认使用 `groupContextMode: 'incremental'`：首轮或重置后的会话读取完整有界窗口，后续只注入比本会话内存游标更新的新消息（游标仅内存，`/new`、面板重置/改绑、断连重连后清空）。
- 游标只在 `sendHandoff` 成功且消息未被撤回后推进；撤回或发送失败不推进，下一轮仍会重新读到该批消息。
- 控制台「路由与回复」页在群历史条数滑块下方新增 2 选 1 双卡片开关：**首轮全量 + 续聊增量（推荐）** / **每次固定窗口**。群历史为 0、未开启群聊或保存忙碌时禁用；点击即时保存。选择「每次固定窗口」可恢复 v0.8 每轮完整窗口行为。
- 控制台权限说明补齐新扫码应用自动订阅回调与存量应用升级说明，异步回推说明补充重启恢复监听与失败/会话关闭提前提示。

### 4. 安全微加固
- 4 项 P3 级微加固：`src/route.ts` 嵌套 `/pair` 控制指令识别（任意前缀与深度均拦截，配对码不进入群历史或 Bot）；`src/main.ts` 面板直发按会话隔离的幂等去重（`panelSendDedup`）；`src/bot-avatar.ts` 严格 4 种 MIME（PNG/JPEG/GIF/WebP）data URI 校验；`src/chat-error.ts` 未知错误返回固定安全文案、不泄露后端原文。上述加固继续收紧输入校验与输出脱敏，不改变最小权限与零遥测架构。
- 清理 `.gitleaksignore` 中临时 fork 分支遗留的测试夹具基线条目；`gitleaks` 秘密扫描保持零真实告警。
- 收紧配置与协议类型：`BridgeConfig.groupContextMode` 与 `AppProfileView.groupContextMode` 改为必填（默认 `incremental`），`ConfigInput.groupContextMode` 保持可选以兼容旧调用方。

### 5. 控制台双语整合与发版
- 升版本至 `0.9.0`：`package.json`、`package-lock.json`（仅顶层与 `packages[""]` 版本）、`orca-plugin.json`、面板 `brandSub`（`v0.9.0 控制台` / `v0.9.0 Console`）与 `INSTALLED_PLUGIN_VERSION`。
- 补齐中英文对等词条：群历史读取方式与提示、恢复计数副标题等；所有既有 5 页签控制台、宽窄屏单一滚动容器、主题与语言切换保持不变。
- 基于真实构建产物 `dist/panel.html` 重拍 6 张 `1440×960` 商店截图（`overview` / `routing` / `logs` × 浅色 / 深色，纯虚构脱敏示例数据）。

## 权限与安全架构
- **宿主权限**：`orca-plugin.json` 仍严格仅声明 2 项最小权限——`secrets:own` 与 `storage:own`；不申请 workspace、agent 或通知权限；零新增 OAuth scope/回调之外的新权限。
- **零遥测与零外网面板**：`dist/panel.{html,css,js}` 经静态扫描确认对 `https?://`、`fetch(`、`WebSocket`、`EventSource`、`XMLHttpRequest`、`sendBeacon` 匹配数为 0。
- **依赖零变更**：无新增或变更 npm 依赖。

## 升级说明
- 直接升级即可，所有既有配置、密钥、会话绑定与备份完全兼容；旧配置缺少 `groupContextMode` 时自动归一化为 `incremental`。
- 需要决策卡按钮原地秒更新的存量应用：请在飞书开放平台手动订阅 `card.action.trigger` 回调并发布新版本，或重新执行一次扫码授权；未开启前仍可在私聊引用卡片回复文字（仅适用于 v0.9+ 发出且当前 worker 本地追踪的卡片）或发送 `/answer`（对所有卡片始终有效）。
- 相关文档：`README.md`、`docs/listing-materials.md`。

## 验证摘要
- 全套构建与产物一致性：`npm run build` 且 `git diff --exit-code -- dist/` 通过。
- 静态与类型门禁：`orca plugin types .`、`npx tsc --noEmit`、`npm run lint`、`orca plugin validate .`、`orca plugin check .`、`npm audit --omit=dev --audit-level=high` 全通过；`dist/panel.{html,css,js}` 零网络字面量扫描匹配数均为 0。
- 单元与集成测试：`npm run test:ci` 与 `npm test` 全绿（含新增前台/异步瞬时读取失败恢复回归测试）；远端 CI 7/7 通过且 CodeQL open alerts 为 0。
- 宽窄屏无头 Chrome CDP 实测：覆盖 `1440×960` 与 `520×800`、浅色/深色、中文/英文，验证纵向滚动、群历史读取方式切换与禁用态、恢复计数 KPI 展示、控制台/页面错误计数为 0，并刷新全部 6 张商店截图。
