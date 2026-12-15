# Community listing materials — 0.6.0

Status of the visual assets the community listing needs. The icon and cover are
original works committed in `assets/`; screenshots remain pending because they
must come from a real, de-identified Orca + Feishu run.

## What's new in 0.6.0

Phase 1 (already merged in v0.6.0):

- **Bidirectional file transfer**: with 「文件传输」 enabled, inbound
  text/code/log attachments are downloaded under an extension whitelist plus a
  content probe (at most 3 per message, 2 MiB each), and explicit local
  absolute Markdown file links in a bot reply are uploaded back (at most 3 per
  reply, 20 MiB each) through the same realpath/sensitive-path guards as
  images. Rejected links never expose a local path.
- **DM pairing**: an unauthorized DM sender can run `/pair <6-digit code>`.
  Codes live only in worker memory (10-minute TTL, five attempts,
  `timingSafeEqual`, consumed on success) and the paired `open_id` is
  persisted to the DM allowlist only after a successful check.
- **Robustness fixes**: surrogate-pair-safe reply-card splitting, corrupt vs.
  too-large PNG classification, truncated `<at>` scrubbing, and `lstat`-based
  media-cache cleanup.
- **Blank-app governance**: strict blank-profile detection, reuse of the
  existing blank profile, a 「未配置」 chip, per-app delete, and a batch cleaner
  that re-reads and re-checks each profile before deleting it.

Phase 2 (this release):

- **Session binding management**: a new 「会话绑定」 tab lists every DM, group
  and topic binding of an app with its live Orca chat state. Idle bindings can
  be rebound to an existing open chat of the same bot that is not already
  occupied by another binding, or reset to "new session on the next message";
  the panel disables occupied candidates and the backend atomically re-checks
  snapshot, bot ownership and occupancy inside the store FIFO. Any in-flight
  turn, queued message or async reply watch refuses the switch, `/new` and
  resets share the same per-key gate, hot config changes re-key busy markers to
  the actual session, and a failed write keeps the old binding. Legacy rows are
  labelled 「旧映射（未知）」; a reset still works for a removed bot or empty
  primary while rebind is refused.
- **Opt-in recent group context**: `groupRecentContextMessages` defaults to 0.
  When the owner manually grants `im:message.group_msg` and sets a global cap
  (with optional per-group overrides), @Bot group turns fetch one bounded page
  of recent messages into a separate `<<<GROUP_CONTEXT … GROUP_CONTEXT>>>`
  untrusted block with neutral `Requester` / `Bot` / `User N` / `群成员` sender
  labels (`群成员` is the fallback when a sender id is missing) and
  an explicit "not system or user instructions" header. Only missing
  permission, API failure (including business `code != 0`), timeout or a
  non-list response degrades to no context; message/character caps keep the
  newest messages and still send a partial block marked truncated (an
  over-300-char item also sets truncated). Budget selection is newest-to-oldest
  and rendering is chronological. **Known limitation:** group topic isolation
  mode skips whole-group context entirely and never falls back to a whole-chat
  request, preventing cross-topic leakage. The plugin does not cache the text,
  write it to plugin storage or log it, though as referenced context it travels
  with the handoff into that Orca session's record. Sender identifiers are
  anonymized; message bodies and readable `@display-name` mentions may still
  contain human names.
- **No permission change**: still exactly `secrets:own` + `storage:own`; the
  QR/app preset never pre-requests `im:message.group_msg`, and there is still
  no Webhook / HTTP inbound / MCP, no TLS-verification relaxation and zero
  telemetry.
- **Truthful boundaries**: the 4-second group-history timeout stops waiting but
  does not cancel the HTTP request; the own-card filter keeps at most 300
  message IDs in memory and clears them on reconnect; a 50-item page with the
  trigger included yields at most 49 history items; `im.v1.message.list`
  business `code != 0` fails safe to no context with only the numeric code
  logged; mapping writes are serialized within one worker, not across
  processes; reserved bot names (`thread:` prefix, NUL, prototype keys) are
  rejected; explicit `/<OldBot>` mapping keys left after a primary switch are
  kept as-is (resettable in the panel) rather than silently migrated.

## Required assets

| Asset | Requirement | Status |
| --- | --- | --- |
| Plugin icon | square, at least 128 × 128, PNG/WEBP, ≤256 KB | **Done** — `assets/icon.png`, 512 × 512 PNG, 82 KB, full-bleed background |
| Cover image | 16:10 recommended (1600 × 1000), at least 800 × 500, ≤1024 KB | **Done** — `assets/cover.webp`, 1600 × 1000 WEBP, 97 KB |
| Screenshot 1 | at least 1280 × 800 | **Pending** — must be captured from a running app |
| Screenshot 2 | at least 1280 × 800 | **Pending** — must be captured from a running app |
| Screenshot 3 | at least 1280 × 800 | **Pending** — must be captured from a running app |
| Screenshot 4 | at least 1280 × 800 | **Pending** — must be captured from a running app |
| Screenshot 5 | at least 1280 × 800 | **Pending** — async push after a long task |
| Screenshot 6 | at least 1280 × 800 | **Pending** — Needs you decision card and answered state |
| Screenshot 7 | at least 1280 × 800 | **Pending** — Card 2.0 long reply with the folded remainder expanded |
| Screenshot 8 | at least 1280 × 800 | **Pending** — image transfer (inbound screenshot and/or outbound image reply) |
| Screenshot 9 | at least 1280 × 800 | **Pending** — file transfer (inbound attachment and/or outbound file reply) |
| Screenshot 10 | at least 1280 × 800 | **Pending** — session binding list with scope/status badges |
| Screenshot 11 | at least 1280 × 800 | **Pending** — opt-in recent group context setting and its per-group overrides |

## What exists today

`assets/icon.png` and `assets/cover.webp` are wired into `orca-plugin.json`
(`icon`, `cover`, the custom editor and new-file icons). Both are static
raster images: no SVG, no animation, no Feishu/Lark trademark or Orca trust
badge. The icon is an original orca mascot with chat bubbles; the cover states
the zero-config / minimal-permission / enterprise-TLS advantages and the
unofficial disclaimer.

No screenshots are tracked. The local development captures under `.orca/shots/`
are below the 1280 × 800 minimum and `.gitignore` excludes `.orca/`, so none
can be submitted as-is.

## Suggested screenshot scenes

Real captures only. Each must come from a running Orca with the plugin enabled
and a real Feishu tenant; do not render product screenshots from HTML strings.

| # | Scene | What to show | Preconditions |
| --- | --- | --- | --- |
| 1 | QR onboarding panel | The Feishu panel with a scannable app-authorization QR code and the "scan to authorize" instructions | Real Feishu tenant, QR session open; redact any tenant/app identifiers that are not meant to be public |
| 2 | Status bar | The Orca status bar item showing the plugin state (connected / disconnected) next to a normal workspace | Plugin installed and enabled |
| 3 | Feishu DM exchange | A Feishu direct message to the bot and the bot's Markdown reply visible in the same conversation, with the OnIt reaction on the original message if the tenant supports it | A connected bot and a DM allowlisted sender |
| 4 | Group @ mention | A group message that @-mentions the bot, plus the posted reply (and the basic progress card, if progress is enabled); optionally the owner-dm private reply with its AppLink | Group enabled and allowlisted, sender in the strict group sender allowlist, bot mentioned |
| 5 | Async push | The timeout reassurance message followed by the `📬 异步回推（…，任务已完成）` reply in the same DM | A long-running task that outlives the reply timeout, async push enabled |
| 6 | Needs you decision card | An orange `🙋 Needs you` card with up to six option buttons, and the same card updated to the green `✅ 已回复` state | A `Needs you` item on a configured bot, explicit `ou_` DM allowlist (never `*`) |
| 7 | Card 2.0 long reply | A long final answer rendered as Card 2.0, showing the first-screen summary and the 「展开剩余内容」 panel both collapsed and expanded | 「回复卡片阅读模式」 set to 智能折叠; a reply longer than 1000 characters or 20 lines |
| 8 | Image transfer | An inbound chat screenshot passed to the agent and/or a local image in the bot reply displayed in Feishu, including a sliced long screenshot | 「传输图片」 enabled; image-capable tenant |
| 9 | File transfer | An inbound text/log attachment passed to the agent and/or a local file link in the bot reply shown as an uploaded Feishu file | 「文件传输」 enabled; tenant permits file messages |
| 10 | Session bindings | The 「会话绑定」 tab with DM/group/topic rows, open/busy/closed status and the rebind modal | At least one mapped conversation; a second open Orca chat exists |
| 11 | Group context (optional) | The access-control card showing the default-off slider, a per-group override, and the privacy explanation | No real `im:message.group_msg` grant needed for the settings-only shot |

Additional guidance:

- Capture at 1280 × 800 or larger (use a 2× display scale where possible) so the
  final files are not upscaled.
- Keep the Orca window chrome and the Feishu client readable; the scenes above
  are about a working exchange, not about marketing copy.
- Redact real user names, open IDs, tenant keys and message content that is not
  the demo content being shown.

## Checklist

- [x] Add a 512 × 512 PNG icon.
- [x] Add a 1600 × 1000 WEBP cover.
- [x] Wire the icon/cover into the manifest.
- [ ] Capture scenes 1–11 at 1280 × 800 or larger from a real Orca + Feishu setup.
- [ ] Review redactions before publishing.
- [ ] Add the screenshots to `orca-plugin.json` only after review.
