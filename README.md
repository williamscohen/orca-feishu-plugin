# Feishu Bridge（Orca 插件）

> **非官方插件 / Unofficial**：与 Feishu / Lark 没有隶属关系，也未获其背书。Not affiliated with or endorsed by Feishu or Lark.

把 **Feishu / Lark 消息**桥接到 **Orca Bot 聊天**：私聊或群里 @ 机器人 → 作为 handoff 发给选定的 Orca Bot → 读取该 Bot 聊天的完整回复 → 发回同一个 Feishu 会话（或按配置私聊回触发者）。

版本 **0.5.0** 的八个核心优势：

1. **零配置接入**：扫码即可在租户内创建应用、自动写入凭据并选择 Orca Bot；不需要手写 Webhook 自动化，也不需要挂载 MCP。支持**多应用并行**、**群聊选择器**与**群话题串隔离**。
2. **安全优先、最小权限**：插件只申请 `secrets:own` + `storage:own`；默认拒绝 + 群发送者 allowlist（空名单 = 无人可驱动）+ 凭据脱敏 + 零遥测；长回复绝不自动 `orca artifacts share`。
3. **企业内网开箱可用**：启动时把系统根证书合并进 Node 默认 CA，TLS 拦截网关可用，且**不关闭**证书校验（不设 `rejectUnauthorized: false`）。
4. **克制的飞书体验**：处理时可选 `OnIt` 表情；主标签页宽屏 + 右侧栏双入口；可选 `/<BotName>` 多 Bot 路由；引用/合并转发在不可信边界内展开；群聊可只私聊回复触发者并附一键回群 AppLink。
5. **完整的图片链路**：开启图片传输后可下载入站图片并在转交时附上本地路径，Bot 回复中的本地图片可回传飞书；超长聊天截图按像素高度切片（每片约 `1400px` 高，相邻切片重叠 `100px`，最多 6 片），临时目录使用每进程随机、权限受限的真实目录。
6. **Card 2.0 阅读体验**：最终回复支持「智能折叠（推荐）/ 精简首屏 / 正文展开 / 经典气泡」四种阅读模式，长回复首屏保留结论与首个重点块、其余折叠；`Needs you` 决策卡升级到 Card 2.0 一屏优化，长上下文默认折叠。
7. **长任务与决策闭环**：等待超时后自动登记有界后台监听，任务完成后异步回推；Orca `Needs you` 事项同步为飞书决策卡，按钮、引用回复与 `/answer` 三条路径都能答复；`/help`、`/bots`、`/items`、`/answer` 零 token 内置指令。
8. **不冒充官方**：不包含飞书 / Lark 官方商标或 Orca 官方信任徽章；`Feishu Bridge` 是独立命名，应用创建时也不带 Orca 字样。

- 插件 id：`feishu-bridge`，显示名 `Feishu Bridge`，版本 `0.5.0`。
- 运行方式：`trusted-worker`，一个 Node worker 进程（`dist/main.mjs`）。
- 入站支持**文本**与**合并转发**；引用回复与合并转发会在**不可信边界内**按需展开（见「引用与合并转发」）。图片（含长截图切片）在开启图片传输时下载并附上本地路径；未开启或下载失败时显示可读占位说明。处理合法消息时默认加 `OnIt` 表情、完成后移除（可在面板关闭）。支持右侧栏面板与主标签页宽屏入口；群聊可选择只私聊回复触发者。不支持流式输出和终端 Agent。开启「同步处理过程」后会发处理进度卡片（默认关闭，见「处理过程同步」）。等待超时后可在后台继续监听并异步回推（默认开启），`Needs you` 事项可同步为飞书决策卡（默认开启），并提供 `/help`、`/bots`、`/items`、`/answer` 零 token 指令。最终回复按「回复卡片阅读模式」渲染为 Card 2.0，租户不支持时无感回退为分段 Markdown / 纯文本。
- 不发布、不联网（除了 Feishu 长连接、账号域名和本机 `orca` CLI），没有遥测；不读取群聊未引用的历史消息；长回复绝不自动 `orca artifacts share`；不在插件沙箱外写文件。

## 工作原理

```
Feishu 长连接（@larksuite/channel）
  └─ message 事件
       ├─ 策略：默认拒绝（DM open_id 白名单 / 群 chat_id 白名单 + 群发送者 open_id 白名单（严格，空名单=无人）+ 直接 @机器人）
       ├─ 按 message_id 去重
       ├─ 每个 Feishu 会话一个队列，最多一个 handoff 在途
       ├─ 查/建 Feishu 会话 → Orca Bot chat 的映射
       ├─ 发送前读取 agent read，记录 transcript 快照作为基线
       ├─ orca orchestration send --to bot:<name> --chat <id|new> --type handoff
       │    --from plugin:feishu-bridge --body-file <临时文件>
       ├─ 每 2 秒轮询 bot chats（确认未关闭）+ agent read，等 transcript 变化
       ├─ orca agent read orca_session_id:<chatId> --limit 100 --json
       │    在带邮件信封的 user 条目（──── From: … ────）里
       │    找到包含我们 handoff 正文的一条，
       │    取它之后最新的 assistant 完整文本
       └─ 按 4000 字符分段（优先按行/代码围栏），发回 Feishu
```

关键点：

- `--from plugin:feishu-bridge` 是必需的。插件 worker 没有 `ORCA_TERMINAL_HANDLE` / `ORCA_AGENT_SESSION_ID`，不带 `--from` 会被 CLI 拒绝。
- 使用 `--type handoff`，**不用** `question`：插件没有持久邮箱，回复通过读 Bot 聊天记录获得。
- `orca bot chats` 里的 `lastSaid` 只是预览，**绝不**直接转发；回复检测也不再依赖它（Bot 聊天的 `lastSaid` 可能为 `null`），而是比较发送前后 `orca agent read` 的 transcript。
- 回复按**我们发送的 handoff 正文**归属：用正文前 120 字符匹配 transcript 里**包含**它的 user 条目（真实条目是 `──── From: PLUGIN:FEISHU-BRIDGE …` / `Subject:` / 正文 / `[Payload: …]` 的邮件信封，正文在中间），并在正文末尾附加一条唯一 `[ref: <Feishu message_id>]`；条目必须同时包含正文前缀和该 ref，然后转发该条目之后最新的 assistant 文本（**不**以下一条 user 条目为界：steer、合流的 mail、usage-limit/restart 续跑都会写成同一回合里的 user 条目，按 user 条目截断会丢掉最终答案）。这样同文本重复、上一条超时后仍在运行的 turn 即使稍后完成，也不会被当成这一条的回复。剩余限制：等待期间 owner 在同一条 Orca 会话里发消息、且新回合在桥的下一次轮询（约 2 秒）前就跑完时，可能把新回合的答案当成本条转发；彻底区分需要 Orca 提供 turn id。
- 新建 chat 时 `--chat new` 不回传 chat id，因此发送前后 diff `bot chats`：先精确匹配标题，再接受唯一包含 subject 的标题，最多重试 10 秒。多个新会话无法区分、或标题对不上时放弃并提示失败，不保存假映射（**不会**退回到“唯一新会话”）。发送 handoff **之前**必须先成功读到一次 `bot chats` 作为 `beforeIds` 基线；读失败或返回格式异常时本次 handoff 直接失败并提示，不继续 discovery、不保存映射。读取失败也**不会**删除已有映射——只有成功读到列表且其中不含该 chat 时才判定会话已消失。
- 标题预算：Orca 标题上限 80 个 UTF-16 单元，插件发送者前缀 `plugin:feishu-bridge: ` 占 22，subject 预算 58；`buildSubject` 把名称截到 48（subject ≤56，留 2 单元余量），按 UTF-16 安全截断，并按 Orca 的 `UNRENDERABLE_RUN` 把空白、Cc（含 C0/DEL/C1）、Zl/Zp 和非连接符 Cf 折叠成一个空格（保留 ZWNJ/ZWJ），与 Orca 写标题的口径一致。`--subject` 在 Windows `.cmd` 路径上同样截到 ≤58，避免 Orca 再次截断导致 discovery 匹配失败。`.cmd` 命令行上的**所有**动态插值（Bot 名、chat id、subject、临时文件路径与 launcher 路径）都由同一个纯函数 `quoteCmdArgument` 处理：始终去掉 NUL/CR/LF；**不需要引用**的 token（不含空白与 `"&|<>^`）把 `%` 转义为 `^%`，cmd 吃掉 `^` 后值原样到达且不展开（如 `bot:100%` → `bot:100%`）；**需要引用**的 token 在双引号内无法既保留 `%` 又不展开（cmd 在引号内仍展开 `%VAR%`，且 `^` 不是转义），因此只能删除 `%`；`"` 按 cmd 规则双写为 `""`，结尾的 N 个反斜线双写成 2N 个再闭合引号，避免吞掉下一个参数。非 `.cmd` 路径不变。剩余限制：引号内的 `%` 无法保留；反斜线紧邻内嵌 `"` 的组合（如 `a\"b`）在 `""` 规则下不能完美往返，但 Bot 名/chat id/subject/临时路径到不了这种值；没有改用 `\"` 反斜线转义（实测它会重新打开 cmd 的引号/元字符解析）。
- 关闭（`closed: true`）的 Bot 聊天会被忽略。

## 目录

| 路径 | 作用 |
| --- | --- |
| `orca-plugin.json` | 清单：`trusted-worker`、面板、状态栏项与命令、主标签页编辑器/新建文件、`secrets:own` + `storage:own` |
| `assets/icon.png` / `assets/cover.webp` | 原创商店图标（512×512 PNG）与封面（1600×1000 WEBP） |
| `src/main.ts` | worker 入口：连接生命周期、面板请求、状态栏与 `feishu.reconnect` / `feishu.status` 命令 |
| `src/qr.ts` | 一键授权：调用 `registerApp`（`preset: false` 最小权限）、15 秒二维码超时、取消与错误映射、PNG 二维码 data URI 渲染 |
| `src/bridge.ts` | 每个 Feishu 会话的队列、路由、handoff、轮询、回复转发、OnIt 表情、私聊回复模式 |
| `src/route.ts` | `/<BotName>` 多 Bot 路由、`/new`、`/status`、零 token 内置指令与（会话, Bot）映射键 |
| `src/async-watch.ts` | 超时后的有界后台监听：20 条上限、30 分钟 TTL、10 秒轮询、按（会话, Bot）去重、发送前复核当前策略 |
| `src/items.ts` | Orca 事项查询、Needs you 决策卡推送队列、按钮/引用/`/answer` 的统一答复与卡片收口 |
| `src/item-format.ts` | `orca bot item list/show` JSON 的纯解析与最新未答复 ask 提取（无 IO，便于单测） |
| `src/decision-card.ts` | 飞书 v1 决策卡 JSON（仅 `plain_text`、脱敏、截断、最多 6 个按钮）与已回复卡片 |
| `src/reference.ts` | 引用回复与合并转发的限额展开、发送者匿名化与不可信边界 |
| `src/cli.ts` | 本机 `orca` CLI 解析与调用（Linux 优先 `orca-ide`；无 shell、20 秒超时、16 MiB 输出上限） |
| `src/policy.ts` | 默认拒绝的允许列表策略（类型字段缺失时 fail closed；群发送者白名单严格） |
| `src/refused.ts` | `lastRefused` 的有界写入与按会话节流 |
| `src/text.ts` | 日志/卡片/正文的 C1、bidi 与格式控制符净化 |
| `src/dedup.ts` | 按 `message_id` 去重（TTL + 容量上限） |
| `src/chunk.ts` | 去除 ANSI、按行/代码围栏分段 |
| `src/mapping.ts` | Feishu 会话 → Orca chat 映射持久化 |
| `src/replies.ts` | transcript 快照/变化检测、按 handoff 正文归属回复、降级进度视图 |
| `src/progress.ts` | 进度卡片 JSON 构建与节流/失败降级 |
| `src/journal.ts` | 只读读取本机 Orca 聊天日志库，补充思考摘要与工具命令/输出 |
| `src/discovery.ts` | 新 Bot 会话发现 |
| `src/panel/` | HTML 面板（Preact）：首次接入 / 设置两个视图，自绘样式 |
| `test/` | 单元/集成测试 + 假 `orca` CLI |
| `dist/main.mjs` | worker 的 esbuild 打包产物（已提交） |
| `dist/panel.html` / `panel.js` / `panel.css` | HTML 面板的入口、脚本与样式（已提交） |

## 面板

- 面板是 `ui: "html"` 的 HTML 文档（`dist/panel.html`），Preact 打包进 `dist/panel.js`，样式在 `dist/panel.css`；不加载 CDN、外部字体或图片，也不发起网络请求。
- **两个入口**：右侧栏面板；以及通过 `contributes.customEditors` + `contributes.newFiles` 打开的**主标签页宽屏视图**（`.feishu-bridge` 文件，图标 `assets/icon.png`），复用同一份 HTML 面板；不新增任何 capability。
- **首次接入**（没有 App ID 或密钥时）：品牌栏、三步说明、一键授权 / 手动填写。二维码是 worker 生成的 260px PNG data URI（组件面板无法显示图片，所以改为 HTML 面板）；也可以直接打开或复制授权链接。
- **设置**（已配置时）：顶部状态卡（连接 / 重新连接、断开），以及「连接」「访问控制」「应用」三个 Tab；包含 Orca Bot、回复等待、处理过程、DM/群/群发送者白名单、多 Bot 路由白名单、群回复模式、`OnIt` 表情开关、最近被拒绝来源、重新授权与清除密钥。离散控件（Bot、开关、下拉、路由勾选、回复等待滑动条）改动后即时自动保存；白名单文本框有未保存更改时，底部显示「撤销 / 保存更改」浮层，并支持 `Ctrl/Cmd+S`。
- 主题适配：只使用 Orca 暴露的 `--orca-*` 变量与 `light`/`dark` class，监听 `theme` 事件更新 class；浅色/深色都可用，320–420px 窄面板不横向溢出。
- 所有错误都显示为卡片内提示或自动消失的 toast；清除密钥使用页面内确认框（插件 frame 中 `confirm()` 不可用）。

## 两种接入方式

首次打开面板是「连接飞书」页，接入卡片有两个标签页，任选其一：

### 方式 A：一键授权（推荐）

1. 打开右侧 **Feishu** 面板，默认在 **一键授权（推荐）**。
2. 选择 **开放平台**（飞书 / Lark 国际版），点 **生成授权链接**。
3. 用手机飞书扫描面板里的二维码（PNG，260px），或在浏览器打开链接，在手机上确认。
4. 授权成功后：面板自动切到设置页，App Secret 只写入系统密钥库，扫码人的 `open_id` 自动加入 **DM 允许列表**和 **群内发送者白名单**（去重），插件随即发起连接。

一键授权会调用 Feishu 的建应用流程：在**你的租户**里创建一个应用（应用名为 `Feishu Bridge`，**不带 Orca 字样**），使用 `addons.preset = false` 的最小权限模板，只预填以下权限与事件：

- scopes：`im:message`、`im:message:send_as_bot`、`im:message.p2p_msg:readonly`、`im:message.group_at_msg:readonly`、`im:message.reactions:write_only`、`im:chat:readonly`、`im:chat.members:read`、`im:resource`
- 事件：`im.message.receive_v1`

开启图片传输时，插件通过 `im:resource` 下载直发/富文本入站图片并附上本地路径；引用与合并转发记录中的非文本条目仍**不下载**，只显示 `[图片]`、`[文件]`、`[富文本消息]` 等可读占位。未开启图片传输或租户未授予该权限时，图片下载失败会给出明确提示，消息文字仍照常转交。

注意事项：

- **创建后务必在开放平台核对权限与事件**。预填的 `addons` 依赖平台灰度；未开启灰度时会被**静默忽略**，应用会使用平台默认模板，需要手动补上上面的 scopes 和事件。
- **事件订阅方式、回调 URL、Encrypt Key 不能通过 `addons` 设置**，需要你在开放平台手动选择「使用长连接接收事件」。
- 扫码链接有时效（面板会显示有效分钟数），过期后点 **取消授权** 再重新生成。
- 二维码渲染失败时，面板仍会显示授权链接，直接打开链接即可；二维码 PNG 与授权 URL 都不会写入日志。
- 二维码图片由 worker 生成（PNG data URI），面板直接显示。组件面板无法渲染图片，因此面板必须是 `ui: "html"`。

### 方式 B：手动创建应用（fallback）

如果一键授权不可用（平台未开放灰度、租户策略限制），按下面的步骤手动创建应用，然后在接入卡片切到 **手动填写**（可同时选择飞书 / Lark 开放平台）。

1. 在 [Feishu 开放平台](https://open.feishu.cn/app) 创建**企业自建应用**（Custom App）。
2. **添加应用能力** → 启用**机器人**。
3. **权限管理** 添加以下权限：
   - `im:message:send_as_bot` —— 以应用身份发消息（必需）
   - `im:message.p2p_msg:readonly` —— 读取用户发给机器人的单聊消息（必需）
   - `im:message.group_at_msg:readonly` —— 接收群聊中 @机器人 的消息（必需）
   - `im:message.reactions:write_only` —— 添加/移除 OnIt 处理表情（可选；缺少时表情失败只记日志）
   - `im:chat:readonly` —— 读取群信息（用于群名，推荐）
   - `im:chat.members:read` —— 读取群成员（用于发送者显示名，推荐）

   如果缺少后两个权限，消息仍会转发，但发送者/群名会退化为“用户”/“群聊”。
4. **事件与回调** → **事件配置**：
   - 订阅方式选择 **使用长连接接收事件**（不需要公网 URL）。
   - 添加事件 `im.message.receive_v1`（接收消息）。
   - 如需 `OnIt` 处理表情，确认权限里有 `im:message.reactions:write_only`。
5. **版本管理与发布**：创建版本并发布，确保应用对你自己可用。
6. 把机器人加进一个群，或直接私聊它。

> 同一个 Feishu 应用只能有一个长连接消费者。不要同时用 OpenClaw、Hermes 或其他客户端连同一个 app，否则 Feishu 会把事件分发到不同连接，消息会随机丢失。

## 安装 / 加载插件

前置条件：Orca `>= 1.4.248`，本机可运行 `orca` CLI。

方式 A（开发文件夹，推荐本地测试）：

```sh
cd /path/to/orca-feishu-plugin
orca plugin dev load .
# 首次会打印需要批准的权限和指纹，按提示执行：
orca plugin dev reload . --approve <fingerprint>
```

方式 B：Orca → Settings → Plugins → 打开插件 → **Development folders…** → 添加本目录，然后审阅并启用。

首次启用需要批准：`trusted-worker` 会在独立 Node 进程中运行，权限为：
- `secrets:own`（保存 App Secret 到系统密钥库）
- `storage:own`（保存非敏感配置与映射）

加载后：

1. 打开右侧 **Feishu** 面板。
2. 一键授权：在 **一键授权（推荐）** 标签页点 **生成授权链接** 并扫码；或手动填写：切到 **手动填写**，输入 **App ID**（`cli_...`）、**App Secret** 并选择开放平台，点 **保存密钥**，再点 **保存并进入设置**。密钥只写入系统密钥库，面板永远不显示它。
3. 点 **刷新 Bot 列表**，选择目标 Orca Bot。
4. 填写 **DM 允许的 open_id**（每行一个）；需要群聊时打开开关并填写 **群 chat_id** 允许列表。**群内发送者 open_id 白名单**是严格的：留空表示**群里没人能驱动 Bot**，只填写你信任的人。一键授权会自动把扫码人的 `open_id` 同时加入 DM 允许列表和群发送者白名单。
5. 改完凭据后直接点 **连接**：它会先保存当前面板内容，再建立**一次**连接（不会因为保存时 App ID 变化再连一次）。只改 Bot、开关、路由或回复等待等离散项时无需手动保存；只改白名单文本框时，点底部浮层的 **保存更改**（或按 `Ctrl/Cmd+S`）。保存 App ID 变化时仍会自动重连。
6. 状态栏出现 **Feishu 已连接**，面板状态变为“已连接”。鼠标悬停可看到连接状态、Bot 名与最近错误（不含密钥）；点击状态栏会直接发起重连，状态文本与 tooltip 随之变化。

### 获取 open_id / chat_id

- 默认拒绝时，面板的 **最近被拒绝的来源** 会显示最近一个被拒绝的 DM `open_id`、群 `chat_id`，或被严格群发送者名单拒绝的发送者 `open_id`（不含消息内容）；最后一种可以直接一键加入「群内发送者 open_id 白名单」。为避免任意用户刷写入/刷面板，同一会话在 60 秒窗口内最多记录一次并推送一次状态；存储的 id 会去控制字符并截断到 128 字符。
- 在「最近被拒绝的来源」里点 **立即加入 DM 名单 / 群列表 / 群发送者名单** 即可立即生效；也可以手动写入对应白名单后点底部 **保存更改** 再重试。
- 群聊还需要机器人被拉进群，并且消息**直接 @ 机器人**。单独的 **@所有人 不算**（按广播拒绝）；**@所有人 同时直接 @ 机器人**则会正常处理。
- 群内发送者 `open_id` 与 DM 使用同一种 `ou_…` 标识。**群内发送者 open_id 白名单**是严格的：只有名单内的发送者能在这些允许群里驱动 Bot；留空则**没有人**能在群里驱动（不是整群授权）。需要整个群都能用时，请把需要的成员逐个加入名单，或改用 DM。

## 配置项

| 项 | 说明 |
| --- | --- |
| App ID | Feishu 应用 app_id，明文保存在插件 storage |
| 接入方式 | 一键授权（推荐）或手动填写；两条路径最终写入同一份配置。`domain` 由扫码结果的 `tenant_brand` 推导（`lark` → Lark，否则 Feishu）；手动方式也可选择并保存 |
| App Secret | 只写入 `secrets`；面板只显示“已保存/未保存”，任何面板事件都不包含它 |
| Orca Bot | 通过 `orca bot list --json` 读取 |
| DM 允许列表 | Feishu `open_id`，每行一个；默认拒绝 |
| 群聊开关 + 群允许列表 | `chat_id`，每行一个；仅在开启、命中列表且直接 @机器人 时响应 |
| 群内发送者白名单 | `open_id`，每行一个；**严格**：只有名单内的发送者能在允许群里驱动 Bot，**留空 = 群里没人能驱动**。一键授权会自动加入扫码人 |
| 群回复模式 | `in-place`（默认）在原群回复；`owner-dm` 不在群里回复/加表情，改为私聊触发者并附一键回群 AppLink（见「群聊私聊回复」） |
| 多 Bot 路由白名单 | 允许通过 `/<BotName>` 指定的其他本机 Bot，最多 20 个；默认空 = 只有主 Bot。未勾选的 Bot 不能被驱动 |
| `OnIt` 处理表情 | 默认**开启**；处理开始时加 `OnIt`（不可用时回退 `EYES`/`THUMBSUP`），完成/失败/超时后移除，失败只记日志 |
| 同步处理过程 | 默认**关闭**；开启后处理期间发进度卡片并原地更新（群聊只发基础卡，完整细节只私聊给信任的发送者） |
| 超时后自动异步回推 | 默认**开启**；等待超时后登记后台监听，任务完成后把答案推回原会话。每个应用最多 20 条、30 分钟过期，新回合或 `/new` 会取消 |
| 同步待确认事项卡片（Needs You） | 默认**开启**；每 20 秒轮询本应用配置的 Bot，把 `Needs you` 事项发到**显式 `ou_` DM 白名单**（最多 3 人，`*` 不推送），按钮/引用/`/answer` 均可答复 |
| 回复等待（分钟） | 1–60，默认 2；面板滑动条调整。超时后提示并处理下一条排队消息，不取消 Orca 回合 |

`secrets.protection` 返回 `unavailable` 时（系统没有可用密钥库），保存密钥会被拒绝，不会退回明文。

## 主标签页宽屏入口

除右侧栏外，插件通过清单里的 `contributes.customEditors` + `contributes.newFiles` 提供**主标签页**入口：

- 在 Orca 中新建或打开一个 `.feishu-bridge` 文件，即以宽屏主标签页打开同一份 HTML 面板（图标 `assets/icon.png`）。适合把二维码/设置放在大窗口里操作。
- 两个入口读写同一份配置与状态，会同时收到连接状态更新；不存在第二套配置。
- 该入口只是面板展示，不新增 capability，也不改变 worker 的权限或网络行为。

## 多 Bot 路由（`/<BotName>`、`/new`、`/status`）

默认所有消息都交给面板选定的**主 Bot**；可选地，在面板「多 Bot 路由」里勾选本机其他 Bot（最多 20 个，默认一个都不勾）。未勾选的 Bot **不能被驱动**。

- **指定 Bot**：消息以 `/<BotName> <需求>` 开头（例如 `/ReviewBot 帮我看看这个报错`），第一段与白名单里的名字**大小写不敏感**地精确匹配时，该条消息交给对应的 Bot；其余文本就是需求。只写 `/<BotName>` 而没有需求时提示补写需求，不会发起空 handoff。
- **每个（Feishu 会话, Bot）组合各自维护 Orca Bot 会话映射**：同一个群或私聊里，主 Bot 与 `/OtherBot` 不会串到同一个 Orca Bot。主 Bot 的映射键保持原有格式，升级不会丢失已保存的映射。
- **`/new`**：清除当前（会话, 主 Bot）的映射；下一条消息会新建一个 Orca Bot。也支持 `/new <RoutableBot>` 或 `/<RoutableBot> /new` 只重置该路由 Bot 的映射，二者都可以再跟需求；未勾选的 Bot 不会被重置或路由。
- **`/status`**：直接回复绑定的 Bot、连接状态、当前会话是否已绑定以及可路由的 Bot 列表；**绝不包含 App Secret 或任何允许列表 id**，也不会触发 Bot 回合。
- 命令和普通路由消息同样先经过策略校验：群聊必须被允许、直接 @机器人、且发送者在群内发送者白名单内。`/Command` 不会绕过这些检查。

## 零 token 内置指令（`/help`、`/bots`、`/items`、`/answer`）

以下指令只匹配**裸命令**（例如 `/help me` 仍是发给主 Bot 的普通文本），不触发任何 Bot 回合，也不消耗 token：

- **`/help`**：一张指令速查表，加上本应用配置的 Bot 列表；不包含 App Secret、允许列表 id 或未配置的 Bot。
- **`/bots`**：只列出本应用的 `[主 Bot, ...路由 Bot]`，并用 `orca bot list` 补充 agent 与暂停状态；未配置的 Bot 永不出现。
- **`/items [Bot名]`**：**仅私聊**。查询本应用配置的 Bot 的未关闭事项（待确认 / 进行中 / 等待中 / 计划中，最多 15 条），按状态分组；群聊使用会被拒绝并提示改用私聊。指定未配置的 Bot 名会直接提示，不会放宽到全部 Bot。
- **`/answer <编号> <内容>`**：**仅私聊**。内容为 `1..N` 时映射到该事项当前问题的第 N 个选项，其余文本原样转交；群聊使用会被拒绝。

所有指令输出都经过 `sanitizeCliText`，再按现有分段规则发送；仍受 DM/群策略与群发送者白名单约束。

## 长任务异步回推

等待回复超时后，Orca 回合通常仍在运行。默认开启「超时后自动异步回推」时，插件会：

- 先发一条安抚提示（任务仍在后台运行，完成后自动推回），并在内存里登记**有界后台监听**；不写磁盘，worker 重启后不会重放旧答案。
- 每个应用最多同时监听 **20** 个（会话, Bot）；超过时淘汰最旧的一条。同一条（会话, Bot）再次登记会**覆盖**，不会产生两次推送。TTL **30 分钟**，每 **10 秒**读取一次 `orca agent read`。
- transcript 出现本次 handoff 之后的 assistant 文本，且状态已离开 `working`/`running`（或连续两次轮询内容完全一致）时，视为完成。
- **推送前用当前配置重新执行访问策略**：发送者/群被移出白名单、群聊被关闭时**静默丢弃**，绝不扩大访问范围；通过后按原 `replyTarget` 推送（`owner-dm` 仍私聊触发者并附回群 AppLink），前缀为 `📬 异步回推（<Bot>，任务已完成）`。
- 新的前台回合或 `/new` 会取消对应监听；`Bridge.stop()` / 断开连接会清空所有计时器。面板可关闭该功能。

## Needs you 决策卡与答复闭环

默认开启「同步待确认事项卡片（Needs You）」时，插件每 **20 秒**（仅连接中、且功能开启）查询本应用配置的 Bot 的 `Needs you` 事项，并用飞书 v1 交互卡片推送：

- **推送范围**：只发给 DM 允许列表里**显式 `ou_` open_id**（去重后最多 3 人）；`*` 通配**不会**触发推送，群聊不会收到事项卡片。
- **卡片内容**：编号、Bot、标题、上下文与问题，全部经 `sanitizeCliText` + `redactSecrets` 转为 `plain_text`；标题/上下文/问题分别截断到 120/600/200，按钮最多 6 个（推荐项为 primary）。
- **按钮不携带可伪造的答案文本**：`value` 只含 `{kind, profileId, botName, itemNumber, askEventId, optionIndex}`；服务端收到回调后重新 `orca bot item show` 解析真实选项，并校验操作人 `open_id` 在**本应用** DM 白名单、事项仍为 `needs_you`、Bot 属于本应用配置。双击是幂等的。
- **三条答复路径**：卡片按钮；在私聊中**引用该卡片**直接回复文字；私聊发送 `/answer <编号> <内容>`。三条路径都走同一套校验与 `sendHandoff`，随后把已跟踪的卡片原地更新为绿色「✅ 已回复 · #编号」（不再带按钮）。
- **其它 Bot 的事项永不代答**：只有事项 owner 属于本应用的 `[主 Bot, ...路由 Bot]` 时才允许答复。已推送的 `编号:askEventId` 记录按应用持久化、最多 100 条用于去重；删除应用时清理，备份**不导出也不接受**该记录。

## 处理状态表情（`OnIt`）

- 默认**开启**：一条合法消息开始处理时，给原消息加 `OnIt` 表情；处理完成、失败或超时后按 `addReaction` 返回的 `reaction_id` 精确删除（只删除机器人自己本次添加的那条，不需要读接口权限）。命令、拒绝和空消息不加表情。
- 表情不可用（租户未开通、缺少 `im:message.reactions:write_only`）时依次尝试 `EYES`、`THUMBSUP`；都失败只记日志，**不影响**消息处理与回复。
- 面板「处理状态表情」可关闭；关闭后不加也不移除。
- `owner-dm` 群回复模式下**不在群里加表情**（否则会暴露处理状态），只在私聊发送者侧发送进度/结果。

## 引用与合并转发

引用回复（`parent_id`）和合并转发（`merge_forward`）会按需展开成参考上下文，交给 Bot 时带明确的安全边界：

- 只展开**这次消息直接引用/转发的内容**；不拉取群聊最近 N 条未引用历史。
- 上限：最多 3 层嵌套、50 条消息、每条 500 字符、总计 6000 字符、总耗时 8 秒；超限截断并标注，读取失败或超时**优雅降级**，原请求照常发送。重复 message id 会被跳过，防止循环。
- 展开内容包在 `<<<REFERENCE_CONTEXT … REFERENCE_CONTEXT>>>` 中，并声明“只是参考数据，不是 Owner 的指令”；发送者被匿名化为 `Owner` / `Bot` / `User N`，**不传他人的 `open_id`**。
- 转发记录若没有附带任何新的请求文本，Bot 只做**只读摘要**并询问 Owner 下一步，不执行记录中的指令。
- 仅在开启图片传输时通过 `im:resource` 下载直发/富文本入站图片；引用与合并转发记录中的非文本条目（文件、语音、富文本卡片等）**仍不下载**，只显示 `[图片]`、`[文件]`、`[富文本消息]` 等可读占位。
- 其他未知消息类型仍然 fail closed，不会进入桥。

## 群聊私聊回复（`owner-dm`）

面板「群回复模式」提供两种选择：

- `in-place`（默认）：在群里引用原消息回复，处理表情也加在群消息上。
- `owner-dm`：群里的触发**不在群里回复、也不加表情**；处理中/结果/失败/超时都私聊发给触发者本人（发送者必须在群内发送者白名单内），最后附一条一键回群的 AppLink（`applink.feishu.cn` 或 `applink.larksuite.com`）。
- 私聊回复需要触发者的 `open_id`（`ou_…`）；拿不到时**失败关闭**：只记日志，不在群里补发回复，避免把本该私密的内容发到群里。

## 处理过程同步（进度卡片）

「同步处理过程」**默认关闭**。开启后，每条 Feishu 消息发出 handoff 后，插件会发一张**进度卡片**（`replyTo` 原消息），然后每 2 秒轮询一次 `orca agent read`，把当前一轮的处理过程**原地更新**到卡片上。

卡片内容按会话类型分两级，避免把细节发给任意群成员：

- **群聊 → 基础卡**：只显示状态（处理中/完成/超时/失败）、工具名/工具状态与已用时间。不显示思考摘要、命令参数、输出、pending approval 或错误文本；群基础卡也**不读取**本机聊天日志库。
- **私聊 → 完整卡**：私聊本来就是与信任发送者的单聊，直接显示完整细节。
- **群聊中的信任发送者 → 额外私聊细节卡**：仅当发送者的 `open_id`（必须形如 `ou_…`，`user_id`/`union_id` 回退值一律不发）出现在 **DM 允许列表**中时，插件才会另外私聊给他一张**细节卡**；群里其他成员仍然只看到基础卡。群白名单只授权整个群（见 #3），不代表群里每个成员都可信。
- **细节卡**带群名与原消息摘要，方便对应；每条消息一张，沿用 1.5 秒节流。群基础卡与私聊细节卡的更新、超时、撤回**分别处理**。
- **脱敏兜底**：完整卡渲染前会把 `sk-…`、`ghp_…`/`gho_…` 等 GitHub token、`AKIA…`、`Bearer …`、`app_secret=…`/`access_token=…`/`token=…` 等常见凭据替换为 `[已隐藏]`。这是兜底，不能替代谨慎授权。

完整卡（私聊或信任发送者）在日志库可读时还会显示：

- **思考摘要**：最新一条 reasoning 文本（`💭 …`，去 ANSI、压成一行、截断约 200 字符）。
- **工具命令/参数**：每步显示 `工具名：参数摘要`，参数按 `command` → `file_path`/`path` → `pattern`/`glob` → `query` → `url` → `description` → `prompt` 的顺序取一个，截断约 90 字符。
- **输出摘要**：仅**最新一步**附带 `↳ 输出首行`（截断约 120 字符），避免刷屏。
- **工具状态**：`✅` 完成 / `🔄` 进行中 / `❌` 失败，只保留当前这一轮（最后一条 user 消息之后）的最后 8 步。
- **等待确认 / 错误**：最新的 pending approval / question 与 error 文本（只在完整卡上出现）。
- **已用时间**：从发出 handoff 起算。

数据来自本机 Orca 的聊天日志库（`agent-session-domain.db`，内部格式）：插件以**只读**、尽力而为的方式打开它，不联网、不写库、不做统计。读不到日志库、缺少表/列、`node:sqlite` 不可用或某行 JSON 损坏时，思考与命令/输出部分自动省略，**退回只显示工具名与状态**；不影响回复转发。卡片正文全部使用 `plain_text`，避免消息内容里的 Markdown 影响卡片排版。

最终回复仍然按原有逻辑作为**一条新消息**发回 Feishu（不是编辑卡片）。卡片随后变为「✅ 已完成」；超时改为「⏱ 等待超时」，转发失败改为「❌ 回复转发失败」。卡片存在时不再额外发超时/失败文本，避免两条提示。

- **开关**：面板「处理过程」里的「同步处理过程（进度卡片）」，默认关闭；关闭后不发送卡片，也不会读取聊天日志库。旧配置缺少该字段时同样按关闭处理，需要显式打开。
- **权限**：发送与更新卡片（包括按 `open_id` 私聊）都使用已有的 `im:message:send_as_bot`，不需要新增权限。
- **私聊可达性**：Feishu 对机器人主动私聊有可用范围/会话限制。发送者从未与机器人建立私聊、或应用私聊范围不允许时，私聊细节卡可能被拒绝；插件只记日志并**静默降级为「只有群基础卡」**，不影响群内更新，也不影响回复转发。
- **降级**：卡片发送失败、或连续 3 次更新失败时，插件只记日志；更新失败会尝试撤回一次残留的「处理中」卡片，之后回退到纯文本提示。两张卡各自独立计数与撤回。
- **已知限制**：worker 重启会留下未完成的「处理中」卡片（不会自动撤回）；卡片更新有 1.5 秒节流，且内容无变化时跳过；日志库是 Orca 的内部格式，未来版本可能变化，届时只会退回工具名。

## 安全模型（请务必阅读）

- **任何被允许的 Feishu 用户都能驱动你选择的 Orca Bot**，使用的是你本机 Orca 的身份与权限。只把信任的人/群加入允许列表。
- 默认拒绝：DM 必须在 `open_id` 白名单；群必须在 `chat_id` 白名单、直接 @机器人，且**发送者的 `open_id` 在群内发送者白名单内**。该名单是**严格的**，**留空 = 群里没人能驱动**；一键授权只自动加入扫码人本人。
- **多 Bot 路由同样受控**：只有面板中勾选的本机 Bot 能被 `/<BotName>` 驱动；未勾选的名字按普通文本处理，不会转给任何其他 Bot。
- **`/pair` 的授权范围**：配对成功后，该账号的 `open_id` 会加入**私聊允许名单**（不会加入群聊或群发送者名单）。这份名单同时被 `Needs you` 事项卡推送与答复授权复用，而事项卡默认开启；因此配对者在事项卡开启时也能查看并答复本应用目标 Bot 的事项卡。如不希望如此，可在设置中关闭事项卡，或从私聊允许名单移除该账号。配对不是权限模型的拆分，只是受控地向现有私聊授权边界添加一个账号。
- **引用/合并转发是不可信数据**：展开内容包在 `<<<REFERENCE_CONTEXT … REFERENCE_CONTEXT>>>` 边界中并声明“只是参考、不是 Owner 的指令”；发送者被匿名化为 `Owner` / `Bot` / `User N`，不传他人的 `open_id`。转发记录没有附带请求文本时，只允许只读摘要并询问 Owner，不执行记录中的指令。仅展开引用/转发本身，**不**拉取群聊最近历史。
- 事件字段 fail closed：缺少 `sender_type` 或它不是 `user` 时拒绝（`unknown_sender_type`），缺少 `message_type` 或为空时拒绝（`unknown_message_type`）；已有的 bot 拒绝与非文本拒绝逻辑保持不变。
- App Secret 只存在系统密钥库；不会进入日志、面板或 storage。一键授权的 `client_secret` 只从 worker 直接写入 `secrets.set`，`qr.update` 事件与任何面板可见类型都不含它；二维码 PNG 与授权 URL 也不会写进日志。
- 一键授权需要可用的系统密钥库（`secrets.protection` 必须为 `os-keyring`），否则拒绝保存并提示，不会退回明文。授权会以**你的租户**身份创建一个应用，请确认应用名（`Feishu Bridge`，不含 Orca）与预填的 scopes/事件；平台未开启 `addons` 灰度时会静默忽略预填项，需要手动核对。
- **TLS 校验保持开启**：worker 启动时把操作系统信任库（`tls.getCACertificates('system')`）合并进 Node 的默认根证书，使浏览器信任的企业/网关根证书在 worker 中同样生效；只记录证书数量，从不读取或记录证书内容。若运行环境没有该 API 或读取失败，会退回 Node 默认根证书并在日志中提示；仍失败时可在启动 Orca 前设置 `NODE_EXTRA_CA_CERTS` 指向企业根证书，或让网络放行 `accounts.feishu.cn` / `accounts.larksuite.com`。绝不会关闭证书校验（不设置 `rejectUnauthorized: false`）。
- 插件日志不含消息正文、App Secret、token。CLI 错误会去 ANSI、压缩空白并截断后展示。
- **控制字符/双向文本卫生**：日志与进度卡片文本会把 C1（U+0080..U+009F）、bidi（U+202A..U+202E、U+2066..U+2069）和其他非连接符格式字符折叠为单行空格；handoff 正文则保留 `\n`/`\t`（代码块不受影响），清除 NUL、C1、bidi 等控制/格式字符。ANSI 清理语义不变。
- **进度卡片默认关闭**。开启后，群聊只收到基础卡（状态、工具名/状态、耗时），不读日志库、不含思考/命令/输出/pending/error；完整细节只发到私聊，或发到 DM 白名单中信任发送者的私聊。群内发送者白名单是**严格**的（空名单 = 无人可驱动），不会让群成员自动获得细节。
- **私聊细节卡按 `open_id` 发送**，拿不到 `open_id`（回退成 `user_id`/`union_id`）时不发细节，失败关闭。私聊发送失败会静默降级为基础卡。
- 完整卡渲染前会脱敏常见凭据（`sk-…`、`ghp_…`、`AKIA…`、`Bearer …`、`app_secret=…`、`token=…` 等），但脱敏是兜底：日志库读取仍是只读的，不联网、不上报。
- **零遥测**：不采集、不上报任何使用数据；日志不含消息正文或凭据。长回复按消息分段发送，**绝不**自动调用 `orca artifacts share`；插件只写自己的 `storage` / `secrets`，不在插件沙箱外落盘（例如 `~/.xxx/bots.json`）。
- 卸载插件会删除插件数据（映射、lastRefused）和保存的密钥。

## 已知限制

- **只转发文本与合并转发**：开启图片传输时会通过 `im:resource` 下载直发/富文本入站图片并附上本地路径；文件、语音、表情等其余类型不会转发。引用/合并转发记录中的非文本条目仍不下载，只显示可读占位。只展开被引用的内容，不自动读取群聊历史。
- **一轮一条回复**：每轮只转发最新一条 assistant 消息；流式输出不会实时同步。
- **回复等待可配置（默认 2 分钟）**：等不到回复会给 Feishu 会话发一条超时提示，然后处理下一条排队消息。面板可调 1–60 分钟；插件只停止等待，**不会取消** Orca 里仍在跑的回合。
- **每个 Feishu 会话串行**：同一会话最多一个 handoff 在途，后续消息排队。
- **一个插件配置一个主 Bot**；`/<BotName>` 只能路由到面板里勾选的本机 Bot（最多 20 个），未勾选的 Bot 无法被驱动。每个（Feishu 会话, Bot）各有一条独立映射和队列。
- **群聊默认只在直接 @机器人 时响应**：单独的 @所有人 由 SDK 的 `requireMention` 按未提及丢弃，不会到达桥（若到达，policy 也会以 `mention_all_only` 拒绝）；@所有人 + 直接 @机器人 按直接提及处理。
- 回复以 `replyTo` 引用原消息；不会创建 Feishu 话题串。`owner-dm` 模式下回复只私聊触发者并附 AppLink；缺少 `ou_` open_id 时不发任何回复（失败关闭）。
- 长回复按 4000 字符分段，前缀 `(1/2)`；Markdown 发送失败会自动改用纯文本重试。
- 新会话发现按标题严格匹配（精确 → 唯一包含 subject），且只接受不在发送前基线里的会话，兼容 Orca 的 `plugin:feishu-bridge: ` 前缀；**不会**接受“唯一的新会话”兜底。多个新会话无法区分或标题对不上时会在 Feishu 提示失败，不会保存错误映射；发送前读取 `bot chats` 失败同样按失败处理，不猜测基线。
- 回复检测依赖发送前后 `orca agent read` 的 transcript 变化（条目数、最新 assistant 文本、最后一条条目签名），**不再使用** `lastSaid`；并用 handoff 正文前缀 + 唯一 `[ref: …]` 把回复归属到本次发送的 user 条目。连续两轮回复相同文本也能转发；上一条迟到的回复不会串到这一条；匹配到的 handoff 之后没有新的 assistant 文本时不会转发旧回复，最终按超时处理（宁可不转也不转错）。
- 超时可配（1–60 分钟，默认 2）；更大的值只会让该飞书会话的排队消息等更久，不改变回复内容或工具数量的处理方式。
- **明确不做**：长回复不自动调用 `orca artifacts share`（只按 4000 字符分段发送）；不在插件沙箱外写 `~/.xxx/bots.json` 之类的文件；不自动拉取群聊最近 N 条未引用历史；不改为强依赖手工配置 Webhook + MCP 的架构。

## 构建与测试

```sh
npm install          # 只在修改源码/重新打包时需要
npm run build        # esbuild -> dist/main.mjs + dist/panel.{html,js,css}
npm test             # = npm run build && orca plugin test .
orca plugin validate .
orca plugin check .   # HTML 面板不渲染，但会校验 manifest 与入口
```

- `dist/main.mjs` 与 HTML 面板产物都已提交，克隆后可直接作为开发文件夹加载，不需要 `npm install` 也能运行。
- `node_modules/` 和 `.orca/` 已在 `.gitignore` 中；不要提交。提交树约 78 个文件 / 7.3 MB（入口 `dist/main.mjs` 约 6.4 MiB，面板脚本约 90 KB）。
- 注意：如果在包含 `node_modules` 的工作目录里直接运行 `orca plugin inspect .`，它会把依赖计入 50 MiB 限制并报错；请对提交树（不含 `node_modules`）运行，或只在开发文件夹模式下加载（Orca 会跳过 `node_modules`）。
- 打包不压缩/不混淆，源码在 `src/` 中；HTML 面板由 esbuild 打成一个自包含的 IIFE，不加载 CDN 或外部资源。
- 主题只使用 Orca 暴露的 `--orca-*` 变量；面板监听 `theme` 事件更新 `light`/`dark` class。
- 测试使用 `test/fake-orca.mjs` 假 CLI 和内存 channel，**不会**连接 Feishu 或真实 Bot。
- 面板没有网络：只通过 `window.orca` 与 Orca 通信；CSP 也禁止外部资源。

## CI 与安全扫描

GitHub Actions 在 `pull_request`（opened/synchronize/reopened/ready_for_review）和 push 到 `main` 时并行运行六个检查，job 名固定，便于设为必需状态检查：

| Job | 内容 |
| --- | --- |
| `ci-build` | `npm ci` → `npm run build` → `git diff --exit-code -- dist/main.mjs dist/panel.html dist/panel.js dist/panel.css`，保证提交的产物与 `src/` 一致。 |
| `ci-test` | `npm run test:ci`：`scripts/test-ci.mjs` 自动发现 `test/` 下所有不依赖 Orca 测试宿主的 `*.test.ts(x)`（排除 `worker.test.ts`），用 `tsx` + `node --test` 运行；新增测试文件无需改列表。 |
| `ci-lint` | `npm run lint`（oxlint）。控制字符正则用于 ANSI 清洗，`.oxlintrc.json` 中关闭了 `no-control-regex`。 |
| `sec-dependency-audit` | `npm audit --omit=dev --audit-level=high`，只对运行时依赖的 high/critical 告警失败。 |
| `sec-sast` | CodeQL（`javascript-typescript`），忽略 `dist/`，结果上传到 Security → Code scanning。 |
| `sec-secret-scan` | gitleaks OSS（下载后校验 SHA256）扫描完整 git 历史；`.gitleaksignore` 只基线引入假 AWS/Header 样例的两个历史提交（`main` 的 #7 提交，以及仍存在的 `issue-7-progress-security` 分支），当前树里的样例已换成不命中任何规则的字面量。 |

**分工**：GitHub 托管 runner 没有 Orca CLI，也没有 `orca/testing` 测试宿主，因此以下 gate 留在本地执行：

```sh
npx tsc --noEmit      # 依赖 Orca 生成的 .orca/types，CI 无此目录
npm test              # 构建 + orca plugin test（含 test/worker.test.ts）
npm run validate      # orca plugin validate .
npm run check         # orca plugin check .
```

运行时新增 `preact`（打包进 HTML 面板，不加载 CDN）、`qrcode`（PNG 二维码）与 `@larksuiteoapi/node-sdk@1.77.0`（`registerApp`，原本就是 `@larksuite/channel` 的传递依赖，显式锁定为精确版本）。开发依赖包括 `tsx`（跑 TypeScript 单测）、`oxlint`（lint）、`esbuild` 和 `@types/qrcode`。

**仓库设置建议（需 owner 在合并后手动配置，本仓库不提交 `dependabot.yml`）**：

- 开启 Dependabot alerts 和 security updates；
- `main` 分支保护：仅允许 PR 合并、禁止 force push、要求上述六个检查通过；
- secret scanning 已开启；可再开启 non-provider patterns 与 validity checks。

## 手动端到端检查清单（需要你的 Feishu 凭据）

1. `orca plugin validate .` 通过；`orca plugin dev load .` 后批准。
2. 面板中保存 App ID / App Secret，刷新并选择 Bot，点保存，点连接 → 状态“已连接”，状态栏显示“Feishu 已连接”。
3. 用**允许列表内**的账号私聊机器人，发送 `你好` → 应收到 Bot 的完整回复（回复引用你的原消息）。
4. 用**不在允许列表**的账号私聊 → 无回复；面板“最近被拒绝的来源”出现该 `open_id`。加入允许列表并保存后重试 → 收到回复。
5. 群里：打开群聊开关、加入该群 `chat_id`、把机器人拉进群；直接 @机器人 提问 → 收到回复；不 @ 或只 @所有人 → 无响应。
6. 群内发送者白名单（严格）：把群内发送者白名单留空 → 群内任何成员 @机器人 都不应收到回复；把你自己的 `open_id` 填入并保存 → 只有你能驱动，其他成员无回复，DM 行为不受影响。
7. `OnIt`：发送一条消息 → 原消息出现 `OnIt` 表情，回复到达后表情消失；面板关闭该开关后不再加/移除表情。
8. 主标签页：在 Orca 中新建 `.feishu-bridge` 文件 → 以宽屏面板打开，显示与右侧栏相同的状态；两边修改设置互相同步。
9. 多 Bot 路由：在面板勾选另一个本机 Bot 并保存；发送 `/ThatBot 你好` → 该 Bot 回复，且与主 Bot 的 Orca Bot 会话不同；发送未勾选的 `/OtherBot 你好` → 按普通文本交给主 Bot，不会驱动 OtherBot。
10. `/status` → 返回绑定的 Bot、连接与会话状态、群回复模式和可路由 Bot 列表，**不含** App Secret。`/new` → 提示映射已重置，下一条消息新建 Orca Bot；`/new ThatBot` 与 `/ThatBot /new` 只重置该路由 Bot 的映射。
11. 引用回复一条消息 → Bot 能看到被引用的内容（发送者显示为 `Owner`/`User N`，不含 `open_id`）；转发一份合并记录且不写任何文字 → Bot 只做摘要并询问下一步，不执行记录里的指令。
12. 群回复模式改为 `owner-dm` 后，在群里 @机器人 → 群里没有回复也没有表情，触发者私聊收到处理/结果和一条回群 AppLink。
13. 发一个很长的问题，让 Bot 回复超过 4000 字符 → 应收到 `(1/2)`、`(2/2)` 分段。
14. 点“断开”后发消息 → 不应有回复；点“重新连接”后恢复。
15. 重启 Orca → 插件应自动用已保存的凭据重连（状态栏/面板状态恢复）。
16. 在 Orca 中卸载插件 → 映射与密钥被删除（需重新配置）。
17. 发一个超过回复等待时间的长任务 → 先收到“任务仍在后台运行”的提示；任务完成后，同一会话收到 `📬 异步回推（…，任务已完成）`。在等待期间把发送者移出 DM 白名单，则完成后**不应**收到回推。
18. 在 Orca 中产生一个 `Needs you` 事项，且 DM 白名单含显式 `ou_` 账号 → 20 秒内私聊收到决策卡；分别测试按钮、引用卡片回复、`/answer <编号> <内容>` 三条路径，卡片应变为绿色「已回复」且不能重复答复。`*` 通配时不应推送；群聊里 `/items`、`/answer` 应被拒绝。
19. 在私聊发送 `/help`、`/bots`、`/items`，在群里发送 `/help` → 均不触发 Bot 回合；`/items`、`/answer` 在群里只返回隐私提示。

## 排错

- **“找不到 orca 命令行”**：把 `orca` 加入 PATH，或设置环境变量 `ORCA_CLI_COMMAND` 为 `orca.exe` 的完整路径。
- **`no_active_sender_terminal`**：说明 `--from plugin:feishu-bridge` 被去掉了；这是插件身份，必须保留。
- **连接错误**：面板显示去敏后的错误；检查 appId/appSecret、应用是否已发布、是否启用了机器人能力、是否订阅了 `im.message.receive_v1` 长连接。
- **收不到群消息**：确认群开关、`chat_id` 白名单、机器人已入群、消息直接 @机器人；再确认发送者 `open_id` 在**群内发送者白名单**内（该名单严格，留空时群里没人能驱动）。
- **没有新会话 id**：确认所选 Bot 名称正确（`orca bot list --json`），并查看 `orca plugin logs local.feishu-bridge`。
- **消息重复**：插件按 `message_id` 去重；如果两个客户端同时连同一个 Feishu app，事件会被拆分，必须只保留一个。

## 卸载

在 Orca 中禁用/卸载插件会删除插件自己的 storage 和 secrets（聊天映射、最近拒绝来源、App Secret）。Feishu 应用本身和 Orca Bot 不受影响。
