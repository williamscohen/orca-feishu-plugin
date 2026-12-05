# Feishu Bridge（Orca 插件）

> **非官方插件 / Unofficial**：与 Feishu / Lark 没有隶属关系，也未获其背书。Not affiliated with or endorsed by Feishu or Lark.

把 **Feishu 文本消息**桥接到一个 **Orca Bot 聊天**：私聊或群里 @ 机器人 → 作为 handoff 发给选定的 Orca Bot → 读取该 Bot 聊天的完整回复 → 发回同一个 Feishu 会话。

- 插件 id：`feishu-bridge`，显示名 `Feishu Bridge`。
- 运行方式：`trusted-worker`，一个 Node worker 进程（`dist/main.mjs`）。
- 入站只支持文本消息；不支持图片、文件、流式输出和终端 Agent。开启「同步处理过程」后会发处理进度卡片（默认关闭，见「处理过程同步」）。
- 不发布、不联网（除了 Feishu 长连接和本机 `orca` CLI），没有遥测。

## 工作原理

```
Feishu 长连接（@larksuite/channel）
  └─ message 事件
       ├─ 策略：默认拒绝（DM open_id 白名单 / 群 chat_id 白名单 + 直接 @机器人；可选群内发送者 open_id 白名单）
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
| `orca-plugin.json` | 清单：`trusted-worker`、面板、状态栏项、`secrets:own` + `storage:own` |
| `src/main.ts` | worker 入口：连接生命周期、面板请求、状态栏 |
| `src/qr.ts` | 一键授权：调用 `registerApp`、15 秒二维码超时、取消与错误映射、PNG 二维码 data URI 渲染 |
| `src/bridge.ts` | 每个 Feishu 会话的队列、handoff、轮询、回复转发 |
| `src/cli.ts` | 本机 `orca` CLI 解析与调用（无 shell、20 秒超时、16 MiB 输出上限） |
| `src/policy.ts` | 默认拒绝的允许列表策略（类型字段缺失时 fail closed） |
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
- **首次接入**（没有 App ID 或密钥时）：品牌栏、三步说明、一键授权 / 手动填写。二维码是 worker 生成的 260px PNG data URI（组件面板无法显示图片，所以改为 HTML 面板）；也可以直接打开或复制授权链接。
- **设置**（已配置时）：顶部状态卡（连接 / 重新连接、断开、保存），以及「连接」「访问控制」「应用」三个 Tab；包含 Orca Bot、回复等待、处理过程、DM/群/群发送者白名单、最近被拒绝来源、重新授权与清除密钥。
- 主题适配：只使用 Orca 暴露的 `--orca-*` 变量与 `light`/`dark` class，监听 `theme` 事件更新 class；浅色/深色都可用，320–420px 窄面板不横向溢出。
- 所有错误都显示为卡片内提示或自动消失的 toast；清除密钥使用页面内确认框（插件 frame 中 `confirm()` 不可用）。

## 两种接入方式

首次打开面板是「连接飞书」页，接入卡片有两个标签页，任选其一：

### 方式 A：一键授权（推荐）

1. 打开右侧 **Feishu** 面板，默认在 **一键授权（推荐）**。
2. 选择 **开放平台**（飞书 / Lark 国际版），点 **生成授权链接**。
3. 用手机飞书扫描面板里的二维码（PNG，260px），或在浏览器打开链接，在手机上确认。
4. 授权成功后：面板自动切到设置页，App Secret 只写入系统密钥库，扫码人的 `open_id` 自动加入 **DM 允许列表**，插件随即发起连接。

一键授权会调用 Feishu 的建应用流程：在**你的租户**里创建一个应用（应用名为 `Feishu Bridge`，**不带 Orca 字样**），并预填以下权限与事件：

- scopes：`im:message`、`im:chat:readonly`、`im:chat.members:read`
- 事件：`im.message.receive_v1`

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
   - `im:chat:readonly` —— 读取群信息（用于群名，推荐）
   - `im:chat.members:read` —— 读取群成员（用于发送者显示名，推荐）

   如果缺少后两个权限，消息仍会转发，但发送者/群名会退化为“用户”/“群聊”。
4. **事件与回调** → **事件配置**：
   - 订阅方式选择 **使用长连接接收事件**（不需要公网 URL）。
   - 添加事件 `im.message.receive_v1`（接收消息）。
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
4. 填写 **DM 允许的 open_id**（每行一个）；需要群聊时打开开关并填写 **群 chat_id** 允许列表。需要限制群内发送者时，再填写可选的 **群内发送者 open_id 白名单**；留空表示整群成员都可驱动。一键授权会自动把扫码人的 `open_id` 加入 DM 允许列表。
5. 改完凭据后直接点 **连接**：它会先保存当前面板内容，再建立**一次**连接（不会因为保存时 App ID 变化再连一次）。只改白名单/Bot 等非凭据项时，点 **保存** 即可；保存按钮在 App ID 变化时仍会自动重连。
6. 状态栏出现 **Feishu 已连接**，面板状态变为“已连接”。

### 获取 open_id / chat_id

- 默认拒绝时，面板的 **最近被拒绝的来源** 会显示最近一个被拒绝的 DM `open_id` 或群 `chat_id`（不含消息内容）。为避免任意用户刷写入/刷面板，同一会话在 60 秒窗口内最多记录一次并推送一次状态；存储的 id 会去控制字符并截断到 128 字符。
- 把它加入对应允许列表，保存后重试即可。
- 群聊还需要机器人被拉进群，并且消息**直接 @ 机器人**。单独的 **@所有人 不算**（按广播拒绝）；**@所有人 同时直接 @ 机器人**则会正常处理。
- 群内发送者 `open_id` 与 DM 使用同一种 `ou_…` 标识。填入 **群内发送者 open_id 白名单** 后，只有名单内的发送者能在这些允许群里驱动 Bot；留空则保持整群授权（群内所有成员都可驱动）。

## 配置项

| 项 | 说明 |
| --- | --- |
| App ID | Feishu 应用 app_id，明文保存在插件 storage |
| 接入方式 | 一键授权（推荐）或手动填写；两条路径最终写入同一份配置。`domain` 由扫码结果的 `tenant_brand` 推导（`lark` → Lark，否则 Feishu）；手动方式也可选择并保存 |
| App Secret | 只写入 `secrets`；面板只显示“已保存/未保存”，任何面板事件都不包含它 |
| Orca Bot | 通过 `orca bot list --json` 读取 |
| DM 允许列表 | Feishu `open_id`，每行一个；默认拒绝 |
| 群聊开关 + 群允许列表 | `chat_id`，每行一个；仅在开启、命中列表且直接 @机器人 时响应。**群白名单默认 = 群内所有成员都可驱动** |
| 群内发送者白名单 | 可选，`open_id`，每行一个；非空时只有名单内发送者能在允许群里驱动 Bot，留空保持整群授权 |
| 同步处理过程 | 默认**关闭**；开启后处理期间发进度卡片并原地更新（群聊只发基础卡，完整细节只私聊给信任的发送者） |
| 回复等待（分钟） | 1–60，默认 2；面板滑动条调整。超时后提示并处理下一条排队消息，不取消 Orca 回合 |

`secrets.protection` 返回 `unavailable` 时（系统没有可用密钥库），保存密钥会被拒绝，不会退回明文。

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

- **任何被允许的 Feishu 用户（或允许群里的成员）都能驱动你选择的 Orca Bot**，使用的是你本机 Orca 的身份与权限。只把信任的人/群加入允许列表。
- 默认拒绝：DM 必须在 `open_id` 白名单；群必须在 `chat_id` 白名单且直接 @机器人。**群白名单 = 群内所有成员都可驱动**，除非另外配置了 **群内发送者 open_id 白名单**；配置后只有名单内的发送者可以驱动。建议只添加小范围可信群。
- 事件字段 fail closed：缺少 `sender_type` 或它不是 `user` 时拒绝（`unknown_sender_type`），缺少 `message_type` 或为空时拒绝（`unknown_message_type`）；已有的 bot 拒绝与非文本拒绝逻辑保持不变。
- App Secret 只存在系统密钥库；不会进入日志、面板或 storage。一键授权的 `client_secret` 只从 worker 直接写入 `secrets.set`，`qr.update` 事件与任何面板可见类型都不含它；二维码 PNG 与授权 URL 也不会写进日志。
- 一键授权需要可用的系统密钥库（`secrets.protection` 必须为 `os-keyring`），否则拒绝保存并提示，不会退回明文。授权会以**你的租户**身份创建一个应用，请确认应用名（`Feishu Bridge`，不含 Orca）与预填的 scopes/事件；平台未开启 `addons` 灰度时会静默忽略预填项，需要手动核对。
- **TLS 校验保持开启**：worker 启动时把操作系统信任库（`tls.getCACertificates('system')`）合并进 Node 的默认根证书，使浏览器信任的企业/网关根证书在 worker 中同样生效；只记录证书数量，从不读取或记录证书内容。若运行环境没有该 API 或读取失败，会退回 Node 默认根证书并在日志中提示；仍失败时可在启动 Orca 前设置 `NODE_EXTRA_CA_CERTS` 指向企业根证书，或让网络放行 `accounts.feishu.cn` / `accounts.larksuite.com`。绝不会关闭证书校验（不设置 `rejectUnauthorized: false`）。
- 插件日志不含消息正文、App Secret、token。CLI 错误会去 ANSI、压缩空白并截断后展示。
- **控制字符/双向文本卫生**：日志与进度卡片文本会把 C1（U+0080..U+009F）、bidi（U+202A..U+202E、U+2066..U+2069）和其他非连接符格式字符折叠为单行空格；handoff 正文则保留 `\n`/`\t`（代码块不受影响），清除 NUL、C1、bidi 等控制/格式字符。ANSI 清理语义不变。
- **进度卡片默认关闭**。开启后，群聊只收到基础卡（状态、工具名/状态、耗时），不读日志库、不含思考/命令/输出/pending/error；完整细节只发到私聊，或发到 DM 白名单中信任发送者的私聊。群白名单默认是**整群授权**（配置发送者白名单后仅名单内成员可驱动），不会让群成员自动获得细节。
- **私聊细节卡按 `open_id` 发送**，拿不到 `open_id`（回退成 `user_id`/`union_id`）时不发细节，失败关闭。私聊发送失败会静默降级为基础卡。
- 完整卡渲染前会脱敏常见凭据（`sk-…`、`ghp_…`、`AKIA…`、`Bearer …`、`app_secret=…`、`token=…` 等），但脱敏是兜底：日志库读取仍是只读的，不联网、不上报。
- 卸载插件会删除插件数据（映射、lastRefused）和保存的密钥。

## 已知限制

- **仅文本**：图片、文件、富文本卡片、表情等不会转发。
- **一轮一条回复**：每轮只转发最新一条 assistant 消息；流式输出不会实时同步。
- **回复等待可配置（默认 2 分钟）**：等不到回复会给 Feishu 会话发一条超时提示，然后处理下一条排队消息。面板可调 1–60 分钟；插件只停止等待，**不会取消** Orca 里仍在跑的回合。
- **每个 Feishu 会话串行**：同一会话最多一个 handoff 在途，后续消息排队。
- **一个插件配置一个 Bot**。
- **群聊默认只在直接 @机器人 时响应**：单独的 @所有人 由 SDK 的 `requireMention` 按未提及丢弃，不会到达桥（若到达，policy 也会以 `mention_all_only` 拒绝）；@所有人 + 直接 @机器人 按直接提及处理。
- 回复以 `replyTo` 引用原消息；不会创建 Feishu 话题串。
- 长回复按 4000 字符分段，前缀 `(1/2)`；Markdown 发送失败会自动改用纯文本重试。
- 新会话发现按标题严格匹配（精确 → 唯一包含 subject），且只接受不在发送前基线里的会话，兼容 Orca 的 `plugin:feishu-bridge: ` 前缀；**不会**接受“唯一的新会话”兜底。多个新会话无法区分或标题对不上时会在 Feishu 提示失败，不会保存错误映射；发送前读取 `bot chats` 失败同样按失败处理，不猜测基线。
- 回复检测依赖发送前后 `orca agent read` 的 transcript 变化（条目数、最新 assistant 文本、最后一条条目签名），**不再使用** `lastSaid`；并用 handoff 正文前缀 + 唯一 `[ref: …]` 把回复归属到本次发送的 user 条目。连续两轮回复相同文本也能转发；上一条迟到的回复不会串到这一条；匹配到的 handoff 之后没有新的 assistant 文本时不会转发旧回复，最终按超时处理（宁可不转也不转错）。
- 超时可配（1–60 分钟，默认 2）；更大的值只会让该飞书会话的排队消息等更久，不改变回复内容或工具数量的处理方式。

## 构建与测试

```sh
npm install          # 只在修改源码/重新打包时需要
npm run build        # esbuild -> dist/main.mjs + dist/panel.{html,js,css}
npm test             # = npm run build && orca plugin test .
orca plugin validate .
orca plugin check .   # HTML 面板不渲染，但会校验 manifest 与入口
```

- `dist/main.mjs` 与 HTML 面板产物都已提交，克隆后可直接作为开发文件夹加载，不需要 `npm install` 也能运行。
- `node_modules/` 和 `.orca/` 已在 `.gitignore` 中；不要提交。提交树约 69 个文件 / 7.2 MB（入口 `dist/main.mjs` 约 6.4 MiB，面板脚本约 82 KB）。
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
6. 群内发送者白名单：先在群允许列表内留空发送者白名单 → 群内任意成员 @机器人 都应收到回复；再把某个成员的 `open_id` 填入 **群内发送者 open_id 白名单** 并保存 → 只有该成员能驱动，其他成员 @机器人 无回复，DM 行为不受影响。
7. 发一个很长的问题，让 Bot 回复超过 4000 字符 → 应收到 `(1/2)`、`(2/2)` 分段。
8. 点“断开”后发消息 → 不应有回复；点“重新连接”后恢复。
9. 重启 Orca → 插件应自动用已保存的凭据重连（状态栏/面板状态恢复）。
10. 在 Orca 中卸载插件 → 映射与密钥被删除（需重新配置）。

## 排错

- **“找不到 orca 命令行”**：把 `orca` 加入 PATH，或设置环境变量 `ORCA_CLI_COMMAND` 为 `orca.exe` 的完整路径。
- **`no_active_sender_terminal`**：说明 `--from plugin:feishu-bridge` 被去掉了；这是插件身份，必须保留。
- **连接错误**：面板显示去敏后的错误；检查 appId/appSecret、应用是否已发布、是否启用了机器人能力、是否订阅了 `im.message.receive_v1` 长连接。
- **收不到群消息**：确认群开关、`chat_id` 白名单、机器人已入群、消息直接 @机器人；若配置了群内发送者白名单，确认发送者 `open_id` 在名单内。
- **没有新会话 id**：确认所选 Bot 名称正确（`orca bot list --json`），并查看 `orca plugin logs local.feishu-bridge`。
- **消息重复**：插件按 `message_id` 去重；如果两个客户端同时连同一个 Feishu app，事件会被拆分，必须只保留一个。

## 卸载

在 Orca 中禁用/卸载插件会删除插件自己的 storage 和 secrets（聊天映射、最近拒绝来源、App Secret）。Feishu 应用本身和 Orca Bot 不受影响。
