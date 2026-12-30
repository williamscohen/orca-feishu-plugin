# 更新日志 / Changelog

本项目的重要变更按版本记录。每条中文条目后附对应英文摘要；完整发布说明见 `docs/release-notes-*.md`。

All notable changes to Feishu Bridge. Each Chinese entry is followed by its English summary; full release notes live in `docs/release-notes-*.md`.

## [1.0.1] - 2026-12-30

基于 `v1.0.0..main`，汇总外部贡献者的三项修复/增强，以及随后的异步等待、群组事项转交、会话直发可靠性与安全加固。本版本无新增宿主权限（仍仅 `secrets:own` + `storage:own`）、无新增 npm 依赖、无新增预申请 OAuth scope、零遥测，完全向后兼容。

Based on `v1.0.0..main`, this release includes three fixes/enhancements from an external contributor plus follow-up hardening for async waiting, group-item relay, direct-send reliability and dependency security. There are no new host capabilities (`secrets:own` + `storage:own` only), no newly added npm dependencies, no new pre-requested OAuth scopes, zero telemetry, and full backward compatibility.

### 致谢 / Contributor thanks

- 感谢外部贡献者 YuZeZhang：PR #49 支持在飞书私聊中答复 Orca 群组事项，并可从决策卡「在 Orca 中打开」原事项；PR #50 修复异步回推结束判定，等待 Orca 任务真正结束后再回推最终结果；PR #51 让会话绑定直发复用机器人的回复卡片与折叠模式，并遵循 4000 字符上限。
  - Thanks to external contributor YuZeZhang: PR #49 supports answering Orca group items from Feishu DMs and opening the original item from the decision card; PR #50 fixes async push completion detection so the final result is pushed only after the Orca turn has truly settled; PR #51 makes session-bound direct sends reuse the bot's reply cards and collapse mode while respecting the 4000-character limit.

### 修复与加固 / Fixes and hardening

- PR #59 补齐异步与前台等待状态路径测试并同步文档：中间进度不会提前回推，只有本轮结束且 handoff 后存在助手回复才交付最终结果；兼容当前与旧版宿主终态，并覆盖超时转异步、TTL 到期与过期清理。
  - PR #59 adds state-path tests for foreground and async waiting and aligns the documentation: intermediate progress is not pushed early, and the final reply is delivered only after the turn settles with an assistant reply after the handoff; current and legacy host terminal states are covered, including timeout-to-async, TTL expiry and expiry cleanup.
- PR #60 将群组事项转交记录为独立状态，增加 60 秒冷却与冷却后重试入口；按 Orca 的真实路由说明原群组会话不可达时由所属 Bot 的 Home Chat 接收；打开事项后的卡片刷新会明确提示并重置未提交的多选/折叠状态。
  - PR #60 records group-item relay as a distinct state, adds a 60-second cool-down and a retry path afterward; documents Orca's real routing where an unreachable original group chat falls back to the owning Bot's Home Chat; and makes card refreshes after opening an item clearly warn about and reset unsubmitted multi-select/collapsed state.
- PR #61 关闭飞书 SDK 的隐式自动重试，仅对 HTTP 429 / `rate_limited` 保留最多 3 次指数退避；为结果不确定的会话直发增加同一请求 ID 与同 profile/目标/归一化正文的双层 60 秒去重保护；按 `profileId` 跨页签保活草稿与状态并隔离多草稿；收窄 `format_error` 降级，仅确认属于内容/卡片格式问题时才执行卡片 → Markdown → 纯文本回退。
  - PR #61 disables implicit Feishu SDK auto-retries and retains only rate-limit retries (up to 3 exponential-backoff attempts for HTTP 429 / `rate_limited`); adds two-layer 60-second protection for uncertain direct sends by request ID and by profile/target/normalized-body signature; keeps drafts and state alive across tabs per `profileId` with multi-draft isolation; and narrows `format_error` fallback to confirmed content/card-format failures before degrading card → Markdown → plain text.
- PR #48 将运行时依赖 `axios` 从 1.21.1 更新到 1.23.0，修复安全公告 `GHSA-26pv-57r2-4g6r`。
  - PR #48 updates the runtime dependency `axios` from 1.21.1 to 1.23.0, addressing advisory `GHSA-26pv-57r2-4g6r`.

### 发布边界 / Release scope

- 宿主能力仍严格维持 `secrets:own` + `storage:own`；无新增依赖、无新增预申请 OAuth scope、零遥测，配置与持久化格式保持向后兼容。
  - Host capabilities remain strictly `secrets:own` + `storage:own`; no dependencies or pre-requested OAuth scopes are added, telemetry remains disabled, and configuration/persistence formats remain backward compatible.

## 1.0.0（待发布 / Pending）

基于 `main @ cd510ab35685c9ce3137498a762396f947b3a4a2`，整合 v1.0.0 阶段一 PR #45（A1/A2/A3/A4）与 PR #46（B1–B5）以及阶段二 PR C（双语控制台整合、CDP 自测、6 张商店截图与发版文档）。零新增宿主权限（仍仅 `secrets:own` + `storage:own`）、零新增 npm 依赖、零新增预申请 OAuth scope、零遥测，向后兼容。

Based on `main @ cd510ab35685c9ce3137498a762396f947b3a4a2`, integrating Phase 1 PR #45 (A1/A2/A3/A4), PR #46 (B1–B5) and Phase 2 PR C (bilingual console integration, CDP self-test, 6 store screenshots and release prep). No new host capabilities (`secrets:own` + `storage:own` only), no new npm dependencies, no new pre-requested OAuth scopes, zero telemetry, backward compatible. **Status: draft / pending, not tagged or released.**

### 新增 / Added

- **A1 Needs you 在场暂缓**：开启后，桌面活跃时暂缓决策卡，空闲达到阈值后补发（macOS 只读 `ioreg`、Windows 固定只读 PowerShell（`GetLastInputInfo` / `OpenInputDesktop`）、15 秒缓存、未知即发、最长暂缓到点强制发送）。`needsYouHoldWhenActive`（默认关闭，需手动开启）、`needsYouIdleMinutes`（1–60，默认 5）、`needsYouHoldMaxMinutes`（1–240，默认 10）。
  - **A1 needs-you presence hold**: `needsYouHoldWhenActive` is off by default (opt-in); when enabled, holds decision cards while the desktop is active and releases them after an idle threshold (macOS read-only `ioreg`, fixed Windows PowerShell (`GetLastInputInfo` / `OpenInputDesktop`), 15 s cache, unknown sends immediately, max hold force-sends). Config fields as above.
- **A2 应用内加急**：`needsYouUrgentMode`（`off` 默认 / `on-timeout` / `always`）与 `needsYouUrgentAfterMinutes`（1–120，默认 10）；每轮次最多一次、不重试、缺 `im:message.urgent` 时优雅降级，绝不预申请该 scope。
  - **A2 in-app urgent**: modes `off` (default) / `on-timeout` / `always` with delay 1–120 (default 10); at most once per round, never retried, graceful degradation when `im:message.urgent` is missing, never pre-requested.
- **A3 多选决策卡**：问题标记为多选（`multiSelect`）时渲染 Card 2.0 多选表单（最多显示 6 个选项，超过 6 个截断并提示未显示数量），约 2.2 秒原地变绿，服务端重新 `orca bot item show` 复核，空选择拒绝，固定回调类顺序（self-check → stop → 多选 → 单选）。
  - **A3 multi-select decision cards**: when the question is marked multiSelect, Card 2.0 renders a form with up to 6 options (more than 6 are truncated with a notice), ~2.2 s in-place green, server-side `orca bot item show` recheck, empty rejection and fixed callback class order.
- **A4 任务控制**：`/stop` 零 token 抢占队列并按原触发者/DM 白名单 Owner 授权停止；`/usage` 仅输出内存严格计数、零磁盘扫描；只读成员不可用。
  - **A4 task control**: `/stop` zero-token queue preemption with sender/owner authorization; `/usage` strict memory-only counters with zero disk scan; read-only members refused.
- **B1 只读群成员层**：`groupReadOnlyAllowlist`（`oc_<chatId>=<ou_openId>`，最多 500 条）；**桥接层硬隔离 + `[FEISHU_READ_ONLY_GROUP_MEMBER]` 声明，不是 Orca Agent 工具沙盒**；只读成员仅纯文本问答与 `/help`，控制指令/云文档/本地图片与文件回传/引用/群历史/决策卡均由桥接层拒绝，全权发送者优先。
  - **B1 read-only group member layer**: per-member allowlist capped at 500; **bridge-layer hard isolation + declaration, not an Orca Agent tool sandbox**; only plain-text Q&A + `/help`; control commands/cloud docs/local image & file return/references/group history/decision cards refused or stripped by the bridge; full trust wins.
- **B2 群话题粘性绑定**：`groupThreadSticky`（默认关闭）；仅全权发送者在已绑定话题内免 `@` 续聊，只读成员/未绑定话题/主时间线静默丢弃，不新建会话。
  - **B2 sticky topic binding**: off by default; full-trust senders only, existing bound topic only; read-only/unbound/main timeline silently dropped; no new chats.
- **B3/B4/B5 接入工具**：`app.upgradeUrl` 权限升级预设（`standard` / `group-history` / `urgent`，仅官方 `open.feishu.cn` / `open.larksuite.com` `/page/launcher`）、`probe.send` 决策卡往返自检、候选群发现元数据（`groups.discovered.dismiss`）。
  - **B3/B4/B5 onboarding tools**: upgrade presets (official launcher URLs only), round-trip self-check, discovered group metadata and dismiss.
- **E1 撤回取消文案**：源消息撤回时，将该轮已发送的进度卡片收尾为灰色「💬 回复 / 已取消」（`cancelled`），与 `/stop` / 停止按钮的「⏹ 已停止」区分；决策卡不走该路径。
  - **E1 recall wording**: when the source message is recalled, that round's progress card ends with grey "💬 reply / cancelled", distinct from `/stop` / stop button "⏹ stopped"; decision cards do not use this path.
- **E2 暂缓表清理收紧**：`pruneUnseenPresenceHolds` 仅在事项仍为 `needs_you`、ask 身份匹配且由本应用配置 Bot 拥有时才保留暂缓项，避免已转交/易主事项被旧暂缓项误拦。
  - **E2 hold pruning**: unseen presence holds are retained only when the item is still `needs_you`, the ask identity matches and a configured bot owns it.
- **E3 回调顺序测试**：worker 测试覆盖 self-check、stop、多选表单与单选的固定分流顺序及冲突 payload 授权校验。
  - **E3 callback-order tests**: worker tests cover fixed class order and auth with conflicting payloads.

### 控制台与文档 / Console and docs

- 中英双语 5 页签控制台整合 v1.0 能力：概览能力概览卡片与 `/stop` `/usage`、路由页 Needs-you/加急/任务控制/群粘性/群历史读取方式、安全与访问页只读群成员边界提示/候选群/自检/升级链接；全部新增词条中英对等。
  - Bilingual 5-tab console integrates all v1.0 controls and explicit B1/B2/B3/B4/B5 copy with zh/en parity.
- 基于真实 `dist/panel.*` 重拍 6 张 1440×960 RGB 商店截图（合计 998,118 字节）；概览/路由/日志 × 浅/深主题。
  - Six 1440×960 RGB store screenshots recaptured from the real built panel (998,118 bytes total).
- 升版本至 `1.0.0`：`package.json`、`package-lock.json`（仅版本字段）、`orca-plugin.json`、`dist/*`、`README.md`、`README.en.md`、`CHANGELOG.md`、`docs/release-notes-1.0.0{,.en}.md`、`docs/listing-materials.md`；发布说明保持草稿/待发布，未打 tag、未创建 Release。
  - Version bumped to 1.0.0 with updated bilingual docs; release notes remain draft/pending, no tag or Release created.

## 0.9.0

- 重启恢复与四类终态（`openRuns`、`deliveredRefs`、`completed`/`failed`/`chat_closed`/`expired`）。
  - Restart recovery and four terminal outcome classes.
- 决策卡 `card.action.trigger` 回调原地秒更新；新应用自动订阅回调，旧应用可手动订阅或扫码重授权。
  - Decision-card `card.action.trigger` in-place callback updates.
- 群历史增量游标（`groupContextMode`）与面板读取方式双卡片；P3 安全微加固；控制台双语整合与 6 张截图。
  - Incremental group-history cursor, console read-mode switch, P3 hardening, bilingual console and screenshots.
- 详见 / Details: [`docs/release-notes-0.9.0.md`](docs/release-notes-0.9.0.md)。

## 0.8.0

- CardKit 2.0 真流式回复与极简元信息页脚；旧应用缺 `cardkit:card:write` 按连接静默降级。
  - CardKit 2.0 streaming replies and minimal metadata footer with per-connection degradation.
- 按需零遥测更新检查、升级版群聊选择器、会话绑定脱敏预览与内联直发。
  - On-demand zero-telemetry update check, upgraded group picker, binding previews and inline send.
- 详见 / Details: [`docs/release-notes-0.8.0.md`](docs/release-notes-0.8.0.md)。

## 0.7.1

- 自定义异步回推等待提示（按实际回复位置选用）与回推标题三选一（默认/自定义 `{bot}`/隐藏）。
  - Custom async wait notices and reply title modes.
- 详见 / Details: [`docs/release-notes-0.7.1.md`](docs/release-notes-0.7.1.md)。

## 0.7.0

- 5 页签原生响应式双语控制台；真实机器人头像、可观测指标、脱敏诊断日志。
  - 5-tab native responsive bilingual console; real avatar, metrics and redacted logs.
- 云文档/知识库链接纯文本直读与消息撤回取消；媒体 nonce 加固。
  - Plain-text cloud-doc/wiki reading and recall cancellation; media nonce hardening.
- 详见 / Details: [`docs/release-notes-0.7.0.md`](docs/release-notes-0.7.0.md)。

## 0.6.0

- 文件双向传输（受限入站文本/代码/日志附件与显式出站本地文件链接）。
  - Bidirectional file transfer with bounded attachments and explicit local links.
- 详见 / Details: [`docs/release-notes-0.6.0.md`](docs/release-notes-0.6.0.md)。
