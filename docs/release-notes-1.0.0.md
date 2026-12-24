# Feishu Bridge 1.0.0 发布说明（草稿）

> 状态：**待发布**（草稿，未打 tag、未创建 Release、未合并 PR）。基于 `main @ cd510ab35685c9ce3137498a762396f947b3a4a2`，整合 v1.0.0 阶段一 PR #45（A1–A4）、PR #46（B1–B5）与阶段二 PR C（双语控制台整合、CDP 自测、6 张商店截图与发版文档）。零新增宿主权限（仍仅 `secrets:own` + `storage:own`）、零新增 npm 依赖、零新增默认预申请 OAuth scope、零遥测，完全向后兼容。

## 核心能力

### A1 Needs you 在场暂缓
- 新增可选配置：`needsYouHoldWhenActive`（默认关闭 / `false`，需手动开启）、`needsYouIdleMinutes`（1–60，默认 5）、`needsYouHoldMaxMinutes`（1–240，默认 10）。
- 开启后，桌面活跃时先把待推送的 `Needs you` 决策卡放入内存暂缓表；桌面连续空闲达到阈值后补发；关闭时直接发送。macOS 使用只读 `ioreg`，Windows 使用固定只读 PowerShell（`GetLastInputInfo` / `OpenInputDesktop`），结果缓存 15 秒，不接受用户输入。
- 探针不可用、失败或状态未知时**立即发送**；达到最长暂缓时间即使持续活跃也强制发送；并发扫描/刷新与补发不会重复发送同一张卡片；关闭开关、断连或删除应用时清空暂缓表并跳过已失效/已答复/非本应用 Bot 的卡片。手动 `/items` 不受暂缓影响。

### A2 应用内加急
- 新增 `needsYouUrgentMode`（`off` 默认 / `on-timeout` / `always`）与 `needsYouUrgentAfterMinutes`（1–120，默认 10）。
- 仅调用飞书 `urgent_app`；每张已发送卡片每轮次至多一次且**永不重试**；同轮次已答复或事项不再 pending 时跳过。
- 缺少 `im:message.urgent` 权限或接口不可用时按连接静默降级并只记录一次告警，不阻塞决策卡发送或答复。`TENANT_SCOPES` 保持 9 项，**绝不预申请** `im:message.urgent`。

### A3 多选决策卡
- Card 2.0 决策卡在问题标记为多选（`multiSelect`）且至少有 1 个选项时渲染为多选表单（`fb_ask_submit` + `fb_opt_0..N`），最多显示 6 个选项；超过 6 个选项会截断并提示「还有 N 个选项，未在卡片中显示」。返回卡片保持 Card 2.0 → Card 1.0 降级能力。
- 提交后校验操作人 DM 白名单、应用与 Bot 归属、事项与卡片注册表，服务端重新执行 `orca bot item show` 复核真实选项并回写所选标签；空选择拒绝；成功时约 2.2 秒内原地变绿（即使回调预算超时，后台答复也会更新被点击卡片）。
- 回调按固定类别顺序处理：self-check → stop → 多选表单 → 单选答复；冲突 payload 不能绕过授权。

### A4 停止任务、`/stop` 与 `/usage`
- 进行中进度/流式卡片提供停止按钮（`orca_turn_stop`），校验触发者身份；用户显式停止显示「⏹ 已停止」，超时/失败/降级/撤回等非用户停止显示温和收尾文案。
- `/stop` 零 token 在入队前抢占当前会话队列并取消调用者有权停止的运行中、排队与后台异步任务；仅原触发者或显式 DM 白名单 Owner 可停止，不能停止其他群成员或只读成员的任务。
- `/usage` 仅基于内存统计输出今日消息、活跃绑定、前台/异步/恢复任务、近期完成/失败与平均/P50 用时；**不读取磁盘数据库、外部目录或真实用量文件**；只读访客不可用。
- `/help` 同步列出 `/stop`、`/usage`。

### B1 只读群成员层（桥接层硬隔离，非 Agent 工具沙盒）
- 新增 `groupReadOnlyAllowlist`（每行一条 `oc_<chatId>=<ou_openId>`，逗号不是分隔符，规范化去重，最多 500 条）。
- **明确边界**：这是**桥接层的硬隔离 + `[FEISHU_READ_ONLY_GROUP_MEMBER]` 声明，不是 Orca Agent 工具沙盒**。桥接层主动拒绝只读成员的超范围能力，但 Agent 仍运行在 Orca 自身权限模型内。
- 仅接受群白名单内、直接 @机器人、非 `owner-dm` 模式下的只读成员消息；同一账号同时在完整群发送者白名单时按全权处理（**全权发送者优先**）。
- 只读成员仅能做纯文本问答与 `/help`；使用独立 `ro` 映射命名空间；`/<BotName>` 不切换 Bot，只剥离前缀交给主 Bot；回复始终群内纯文本引用发送，不私聊、不附 AppLink。
- 桥接层拒绝/去除：`/stop`、`/usage`、`/new`、`/bots`、`/items`、`/answer`、`/pair`、`/status` 及其他任意斜杠控制指令；不展开引用/转发、不读群历史、不读云文档、不下载入站图片/文件、剥离出站本地图片/文件标记、不加 `OnIt`、不发进度/流式/决策卡、不参与群话题免 `@`、异步回推同样按只读规则处理。
- Handoff 开头附带固定 `[FEISHU_READ_ONLY_GROUP_MEMBER]` 只读纯文本问答声明；排队/回合开始前与异步回推前均按最新配置复核。
- 中英文控制台「安全与访问」页与 README/发布说明均以显式文案展示此边界，不埋没在英文代码注释中。

### B2 群话题粘性绑定
- 新增 `groupThreadSticky`（默认关闭）：仅在群聊开启、群在群白名单、群话题隔离 `groupThreadMode` 开启且全权发送者（非只读）在已存在绑定的话题内发送普通未 @ 消息时生效，复用该话题已绑定 Bot 与会话。
- 只读成员、主群时间线、未绑定/未知话题、`@所有人` 与 Bot 不可用的绑定静默丢弃，不新建会话、不报错；话题表每连接有界（≤300），`/new`、面板重置/改绑、断连重连清除相关条目；首条消息仍须直接 @机器人。

### B3 权限升级链接 / B4 往返自检 / B5 候选群发现
- **B3**：`app.upgradeUrl` 生成 `standard` / `group-history` / `urgent` 预设在飞书开放平台的权限升级链接。`standard` 使用既有 9 个 scope + 事件/回调；`group-history` 申请 `im:message.group_msg` + `im:chat:readonly` + `im:chat.members:read`；`urgent` 申请 `im:message.urgent`。只生成 `https://open.feishu.cn` / `https://open.larksuite.com` 的精确 `/page/launcher` URL，严格校验有序 `clientID`/`addons` 查询参数；复制或经用户确认后 `openExternal`，绝不打开任意 https。
- **B4**：`probe.send` 向当前应用显式 `ou_` 私聊 Owner 发送一次性 Card 2.0 自检卡（`orca_self_check`），仅本应用 Owner 点击确认后原地翻绿并标记通过；非白名单、错误应用、过期、无显式 Owner 或发送失败均返回脱敏错误；状态仅内存有界保存，断开/删除应用清理。
- **B5**：被拒绝的直接 @ 群仅记录有界、节流的群元数据（群 ID/名称，不含消息正文），面板可忽略或跳转加入群白名单；保存白名单/导入备份/删除应用清理；永不自动授权或触发 Bot 回合。

### 控制台整合、随访项与发版准备
- **双语 5 页签控制台**：概览新增 v1.0 能力概览卡片、`/stop` `/usage` 最近任务与「已取消」状态；路由页新增 Needs you / 加急 / 任务控制卡片、群话题粘性开关与禁用提示；安全与访问页新增只读群成员文本域与边界提示、候选群、自检与升级链接卡片；中英文词条键集合与占位符对等。
- **E1 撤回取消文案**：源消息撤回时，该轮已发送的进度卡片通过 `ProgressCards.cancel` 收尾为灰色「💬 回复」+「已取消」（`cancelled`），与 `/stop`、停止按钮的「⏹ 已停止」区分；决策卡不走该路径。仍复用 Owner 授权门与幂等性。
- **E2 `pruneUnseenPresenceHolds` 收紧**：清理未见暂缓项时增加 `owningConfiguredBot` 判定，只有仍为 `needs_you`、ask 身份一致且由本应用配置 Bot 拥有的事项才保留，避免转交/易主事项被旧暂缓项误拦。
- **E3 回调顺序测试**：worker 端新增/扩展测试覆盖 self-check、stop、多选表单与单选固定顺序、授权优先及冲突 payload。
- **版本与文档**：`package.json`、`package-lock.json`（仅版本字段）、`orca-plugin.json` 升至 `1.0.0`；更新 `assets/screenshots/` 6 张截图（1440×960 RGB PNG，合计 998,118 字节）；新增 `README.en.md`、`CHANGELOG.md`、`docs/release-notes-1.0.0.en.md`，更新 `README.md`、`docs/listing-materials.md` 与 `orca-plugin.json` 截图元数据。**发布说明保持草稿/待发布，未打 tag、未创建 Release。**

## 权限、安全与红线

- **宿主权限**：`orca-plugin.json` 仍严格仅声明 `secrets:own` + `storage:own` 两项；无 workspace/agent/通知权限。
- **OAuth scopes**：`src/qr.ts` 的 `TENANT_SCOPES` 保持 9 项，事件为 `im.message.receive_v1` + `im.message.recalled_v1`，回调为 `card.action.trigger`；默认一键授权不包含 `im:message.group_msg` 或 `im:message.urgent`，仅 B3 升级链接按 Owner 手动确认追加。
- **零新增依赖与遥测**：`package-lock.json` 仅版本字段变化；零遥测；`dist/panel.{html,css,js}` 对 `https?://`、`fetch(`、`WebSocket`、`EventSource`、`XMLHttpRequest`、`sendBeacon` 的静态扫描匹配数为 0；`assets/icon.png` 与 `assets/cover.webp` 二进制未变。
- **B1 边界**：见上；只读群成员层是桥接层硬隔离，不是 Orca Agent 工具沙盒。
- **B3 外链**：仅官方 launcher URL，严格校验，绝不打开任意 https。
- **测试与证据隔离**：测试与 CDP 只使用临时目录、内存 mock 与仓库外合成数据 harness；不连接真实插件 storage/凭据/租户，不发起外部网络请求；harness、证据和临时报告不提交。

## 升级说明

- 直接升级即可；旧配置缺少 v1.0 字段时自动归一化为默认值（暂缓关闭（默认）、空闲 5 分钟、最长 10 分钟、加急 `off`、加急延时 10 分钟、只读名单空、话题粘性关闭），既有配置、密钥、会话绑定与备份完全兼容。
- 需要群历史或应用内加急时，请在「安全与访问」用 B3 升级链接手动确认添加对应权限；默认扫码不会预申请。
- 存量应用若未订阅 `card.action.trigger`，决策卡点击不会触发回调，仍可引用卡片回复文字或私聊 `/answer`；可用 B4 往返自检确认回调可达。
- 只读群成员必须直接 @机器人 且不适用于 `owner-dm` 群回复模式；同一账号在群发送者白名单内时按全权处理。

## 验证摘要（本地）

- **构建与类型**：`npm run build` 通过（`dist/main.mjs` 7,318,101 字节、`dist/panel.js` 448,510 字节、`dist/panel.css` 53,652 字节、`dist/panel.html` 451 字节）；`orca plugin types .`、`npx tsc --noEmit`、`npm run lint`、`orca plugin validate .`、`orca plugin check .` 全部通过；`git diff --exit-code -- dist/` 在提交最终构建后通过；`npm audit --omit=dev --audit-level=high` 无 high/critical 告警（存在 1 项传递依赖 `axios` 的 moderate 告警，未引入新依赖）。
- **测试**：`npm test` 1243 个测试，1240 通过、3 跳过、0 失败（49 个文件）；`npm run test:ci` 1046 个测试，1043 通过、3 跳过、0 失败。
- **静态扫描**：`dist/panel.{html,css,js}` 零网络字面量匹配；`orca-plugin.json` capabilities 恰为 2 项；`TENANT_SCOPES` 恰为 9 项；`package-lock.json` 无依赖变更；icon/cover 未修改。
- **CDP 自测**（仓库外 harness 服务真实 `dist/panel.*` + 合成 `window.orca` 数据，headless Chrome）：矩阵 12/12 通过（浅/深 × 中/英 × 1440×960、390×844、520×800），页签检查 60/60 通过，交互断言 22/22 通过，browserErrors=0、resourceFailures=0、externalRequests=0，生成 13 张证据截图；覆盖宽窄屏无横向溢出、真实滚轮滚动到底、窄屏单行顶栏粘性、A1/A2 与 B2 控件保存/禁用态、B3 生成/复制/打开安全 URL、B4 pending→passed、B5 加入/忽略、只读草稿保存及第二个停用应用空态。
- **商店截图**：6 张 1440×960 RGB PNG，单张最大 253,372 字节，合计 998,118 字节（≤8 MB）；概览/路由/日志 × 浅/深主题，均由真实构建面板渲染、合成数据；路由场景采用 2000×1333 CSS + DPR 0.72 输出，以在 1440×960 内完整展示 A1/A2 与 B2 群设置。
- **远端检查与发布**：推送分支并创建 PR 后，合并前需 7/7 远端检查通过且 CodeQL open alerts 为 0；本发布说明保持草稿/待发布，不执行合并、打 tag、创建 Release 或推送 main。

## 相关文档

- `README.md` / `README.en.md`
- `CHANGELOG.md`
- `docs/listing-materials.md`
