# Feishu Bridge 0.7.1 发布说明

> 状态：已发布。本版本实现 Issue #33 / PR #37——自定义异步回推等待提示与最终结果标题，并集成到 v0.7 双语控制台；零新增权限、零新增依赖，完全向后兼容。基于 `main @ 0f4faa547c5fe4282b55d8874a2e4fff16f7a3a8`（PR #37 已合入）。

## 亮点

### 1. 自定义异步回推等待提示（私聊 / 群聊）

- 新增每应用配置 `asyncWaitNoticeDm`（私聊）与 `asyncWaitNoticeGroup`（群聊），默认均为 `''`；留空回退内置默认文案 `NOTIFY.asyncQueued`。
- **按实际回复位置选用**：群聊且回复模式为 `in-place` 时使用群聊提示；私聊与群聊 `owner-dm`（只私聊回复触发者）使用私聊提示。
- `asyncPushEnabled` 关闭时不生效（沿用原超时提示，不进入异步回推）。
- 保存时自动清洗：换行统一为 `\n`、剥离控制字符 / bidi 覆盖符 / 孤立代理项、`trim`，并按 300 UTF-16 code units 截断。

### 2. 异步回推最终结果标题

- 新增 `asyncReplyTitleMode`：`default` / `custom` / `hidden`，默认 `default`。
- `asyncReplyTitleCustom` 支持可选 `{bot}` 占位符（展开为 Bot 名）；单行清洗，最多 120 UTF-16 code units；留空回退默认标题，**绝不**变成隐藏。
- `default` 使用默认标题 `📬 异步回推（<Bot>，任务已完成）`。
- `hidden` 直接从正文开始，无标题、无开头空行；保留原消息引用、Card 2.0 卡片格式、图片与附件，并照常自动发送最终结果。
- 纯图片 / 纯附件回复在隐藏模式下不发送空文本消息；群聊 `owner-dm` 仍补发 `回到原群：<AppLink>`。
- 发送失败只记录日志，且不会完成超时进度卡片；策略复检与消息撤回取消逻辑完整保留。

### 3. v0.7 双语控制台集成

- 「路由与回复」页「超时后自动异步回推」下方新增：
  - 私聊 / 群聊自定义等待提示 textarea；
  - 最终结果标题三段选择（默认 / 自定义 / 隐藏）；
  - 自定义标题单行输入与隐藏模式说明。
- `asyncPushEnabled` 关闭时相关控件禁用，并给出说明文案。
- 中英文词典对等更新；底部保存条与离开确认文案同步改为覆盖全部文本草稿（白名单、按群上下文覆盖、自定义异步提示/标题）。
- 分层保存：标题模式离散即存；等待提示与自定义标题为文本草稿，经底部保存条或 `Ctrl/Cmd+S` 保存。

### 4. 脱敏备份与输入清洗

- 4 个新字段（`asyncWaitNoticeDm`、`asyncWaitNoticeGroup`、`asyncReplyTitleMode`、`asyncReplyTitleCustom`）纳入备份白名单，导出 / 导入往返保留；旧备份缺少字段时回退默认值。
- 修改这 4 个字段不触发重连；既有配置与默认行为完全兼容。

### 5. 零新增权限与零新增依赖

- `orca-plugin.json` 的 `capabilities` 仍仅 `secrets:own` + `storage:own`。
- 不新增 npm 依赖；不新增 OAuth scope 或事件订阅。

## 升级说明

- 直接升级即可，无需重新授权或重新连接。
- 未自定义等待提示与标题时，行为与 v0.7.0 完全一致。
- 相关文档：`README.md`、`docs/listing-materials.md`。
