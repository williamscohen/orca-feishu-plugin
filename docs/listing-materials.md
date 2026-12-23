# Community listing materials — 0.9.0

Store-listing copy and visual assets for Feishu Bridge 0.9.0. The icon,
cover and six console screenshots are original works committed under
`assets/`; the screenshots are rendered from the real built panel
(`dist/panel.html` + `dist/panel.js` + `dist/panel.css`) with synthetic
example data and contain no real tenant information.

## Short description

Feishu / Lark messages ↔ Orca Bot, without Webhooks or MCP. Minimal
permissions (`secrets:own` + `storage:own`), zero telemetry, enterprise TLS
out of the box, restart recovery with terminal outcome classes, in-place
decision card callbacks, incremental group context, multi-app support, rich
media/file transfer, Card 2.0 reply modes, and a bilingual 5-tab console.
Unofficial plugin; not affiliated with Feishu or Lark.

## Feature highlights

- **Zero-config onboarding**: scan to create an app in your tenant, select an
  Orca bot, and start chatting. Supports multiple apps in parallel, group
  picker, topic-thread isolation, and session-binding management (view,
  rebind idle bindings, or reset to a new session).
- **Restart recovery & terminal outcomes**: persisted minimal pending-run
  metadata (`openRuns`, no message bodies or previews) re-registers unexpired
  async watches after reconnect behind four gates (TTL, async push switch,
  access policy, delivered/recalled idempotency); a bounded `deliveredRefs`
  ring prevents duplicate replies across restarts and fails closed on transient
  read errors; terminal outcomes are classified as `completed` / `failed` /
  `chat_closed` / `expired`, with sanitized early notices.
- **Decision card callback loop**: `card.action.trigger` re-queries the item,
  validates the operator against the app DM allowlist, applies idempotent
  in-place updates (✅ answered) immediately, and falls back to a local quote
  reply for v0.9+ tracked cards or `/answer` for any card. New QR apps
  auto-subscribe the callback; pre-v0.9 apps can upgrade by enabling
  `card.action.trigger` and publishing, or re-running QR authorization.
- **Security by default**: default-deny allowlists for DM, groups and strict
  group senders; App Secret only in the OS keyring / plugin secrets; redacted
  logs; no telemetry; no Webhook or MCP; TLS verification stays enabled with
  the system root CA merged in; v0.9.0 adds P3 micro-hardening.
- **Full media and file pipeline**: inbound/outbound images with long-PNG
  slicing, bounded inbound text/code/log attachments, explicit outbound local
  file links, and random-nonce temporary media naming.
- **Card 2.0 reading experience**: four reply card modes (smart fold / compact
  first screen / expanded / classic bubbles), CardKit 2.0 streaming replies,
  Card 2.0 decision cards for `Needs you`, and async push after a long task
  times out.
- **Group history incremental cursor**: optional group recent context now reads
  the full bounded window on the first (or reset) turn and appends only unseen
  messages on later turns by default (`groupContextMode = 'incremental'`, memory
  cursor cleared on `/new`, reset or reconnect); the console Routing tab offers
  two auto-saved choice cards to switch between incremental and fixed window
  (v0.8 behavior), disabled when group history is off.
- **Real bot avatar and observability**: worker-fetched, validated
  `data:image/...;base64,...` avatar rendered full-bleed in the panel with a
  monogram fallback; per-app metrics (including compact recovered-run count in
  the existing in-flight KPI) and recent-task metadata; redacted in-memory
  diagnostic logs with level filters, copy and clear.
- **Cloud doc / wiki link reading**: recognizable Feishu `docx` / `wiki` /
  `docs` links on `feishu.cn` / `larksuite.com` are read as **plain text** and
  injected as untrusted reference context (`docReadingEnabled`, default on,
  switchable in the panel). Read-only plain text: embedded images/attachments
  are never downloaded; failures/timeouts/unauthorized cases add a safe notice
  inside the reference block without blocking the original message; existing
  permissions are reused with no extra scope.
- **Message recall cancellation**: recalling a message cancels pending,
  in-flight or async-watch processing known in the current worker process;
  mappings/bindings are untouched and already-sent Feishu messages cannot be
  recalled. New QR/re-auth authorization subscribes `im.message.recalled_v1`
  automatically (existing `im:message` scope); apps created before v0.7.0 must
  manually subscribe the event and publish a new version (or re-run QR
  authorization) — otherwise recall cancellation silently degrades.
- **Bilingual 5-tab console**: Overview / Routing & replies / Access &
  security / Session bindings / Logs; desktop 228px rail + workspace and a
  ≤720px single-row top bar; light/dark/system themes; full zh/en parity;
  four-item trust strip (minimal permissions, enterprise TLS root CA,
  default-deny allowlists, pending items).
- **Unofficial**: no Feishu/Lark trademark or Orca trust badge; the app name
  created during onboarding is `Feishu Bridge`.

## What's new in 0.9.0

- **Restart recovery & four terminal outcome classes**: durable `openRuns`
  records re-register unexpired background watches on reconnect only when all
  four gates pass (TTL, async push enabled, current allowlist policy,
  delivered/recalled idempotency). The bounded persisted `deliveredRefs` ring
  prevents re-sending after a crash; a transient delivered-ring read failure
  now fails closed (`unknown`) — nothing is sent or remembered, foreground
  defers to a background watch when allowed, and async delivery returns
  `retry` so the registry re-registers the same watch until storage recovers
  and the reply is delivered exactly once. Failure and chat-close terminal
  states notify early with sanitized text (group chats get a generic notice,
  DMs a redacted ≤200-char summary); expired watches stop cleanly.
- **Decision card `card.action.trigger` in-place instant update**: button
  callbacks go through the Feishu long-connection callback, re-resolve real
  options via `orca bot item show`, validate the operator's `open_id` against
  the app DM allowlist, require a `needs_you` item owned by a configured bot,
  and never trust answer text from button `value`. A valid click returns the
  in-place green ✅ answered card immediately (Card 2.0 with Card 1.0
  fallback); repeated clicks are idempotent. New QR apps auto-subscribe
  `card.action.trigger` with the existing `im:message` scope; pre-v0.9 apps
  need manual callback subscription + a new version, or re-running QR auth.
  Fallback: quote a locally tracked v0.9+ decision card with text, or DM
  `/answer <id> <text>` which works for all cards.
- **Group history incremental cursor & console switch**: `groupContextMode`
  defaults to `incremental` (cursor is memory-only per session, advances only
  after a successful non-recalled handoff; `/new`, reset/rebind or reconnect
  clears it); `window` restores v0.8 fixed-window behavior. The Routing tab
  adds a two-choice card grid under the group-history slider (disabled when
  group chat/history is off or busy), saved instantly. The console Overview
  in-flight KPI now shows a compact recovered-run subtitle
  (`已恢复 N 个任务` / `N recovered`) without adding a fifth KPI card;
  permissions copy explains the new callback subscription and early async
  notices.
- **Security micro-hardening**: four P3 hardening items: nested `/pair`
  control-command recognition in `src/route.ts` (any prefix or depth is
  intercepted, so pairing codes never reach group history or the bot),
  per-session panel-send deduplication (`panelSendDedup`) in `src/main.ts`,
  strict four-MIME (PNG/JPEG/GIF/WebP) data-URI validation in
  `src/bot-avatar.ts`, and fixed safe fallback copy for unknown errors in
  `src/chat-error.ts` (backend error text is never exposed); minimal
  permissions stay exactly `secrets:own` + `storage:own`; `.gitleaksignore`
  drops the stale temporary fork test-fixture baseline entry.
- **Version & release prep**: version `0.9.0` across `package.json`,
  `package-lock.json` (version fields only, zero dependency changes),
  `orca-plugin.json`, panel brand subtitle (`v0.9.0 控制台` / `v0.9.0 Console`)
  and `INSTALLED_PLUGIN_VERSION`; bilingual copy additions; all 6 store
  screenshots (`1440×960`, light/dark) recaptured from the real v0.9.0 panel.

## What's new in 0.8.0

- **CardKit 2.0 streaming replies & minimal metadata footer**: incremental
  in-place CardKit 2.0 streaming replies (`streamingReplyEnabled`, default on)
  that upgrade cleanly to the final Card 2.0 reply on completion, plus an
  optional minimal metadata footer (`Bot · Xs`, `replyCardMetaFooter`, default
  off, compatible with `owner-dm` jump links). New QR onboarding requests
  `cardkit:card:write`; legacy apps missing the scope silently degrade per
  connection to standard Card 2.0 without blocking replies. Both controls live
  under the Card 2.0 mode selector and disable cleanly in `classic` mode.
- **Readable group history cards**: group recent context now extracts readable
  plain-text summaries from Feishu interactive cards instead of opaque
  placeholders.
- **On-demand zero-telemetry update check**: Overview tab adds a "Version &
  Updates" card that queries GitHub Releases only when clicked (never on mount,
  5-minute worker memory cache, fixed headers, redirect/size/timeout guards,
  strict `isSafeReleaseUrl` validation before `shell.openExternal`, with copy
  fallback when the external browser cannot be opened).
- **Upgraded group picker modal**: displays 32×32 circular group avatars
  (validated `data:image/...;base64,...` or monogram fallback), single-line
  truncated descriptions with tooltips, search across name/description/ID,
  in-modal Refresh button, and lightweight manual `oc_...` quick-add input.
- **Session binding previews & inline direct send**: each session binding
  offers a default-collapsed redacted `lastAsked`/`lastSaid` preview toggle and
  an inline direct-send composer (`mapping.send`, 2000-char counter,
  `Ctrl/Cmd+Enter` shortcut, fresh `clientRequestId` per send, disabled with a
  tooltip while offline).
- **Console polish & screenshots**: aligned panel `MAX_AVATAR_DATA_URI_LENGTH`
  to `700_000` (matching worker `AVATAR_MAX_DATA_URI_LENGTH`), preserved wide
  (`1440×700`) and narrow (`390×700`) scroll/sticky invariants, and recaptured
  all 6 store screenshots (`1440×960`, light/dark) from the real v0.8.0 panel.
- **Least privilege unchanged**: `orca-plugin.json` capabilities remain
  strictly `secrets:own` + `storage:own`; zero new npm dependencies.

## What's new in 0.7.1

- Custom async wait notice per actual reply location (DM vs in-place group;
  `owner-dm` uses the DM notice; blank falls back to the built-in default).
- Async push reply title modes: `default` / `custom` (optional `{bot}`
  placeholder) / `hidden` (starts directly with the body, no leading blank
  line; quote, Card 2.0 format, images and attachments kept; still
  auto-sent).
- Wired into the bilingual 5-tab v0.7 console (Routing & replies tab) with
  layered save (title mode auto-saves, custom copy saves from the bottom bar
  / `Ctrl/Cmd+S`); sanitized backup roundtrip; version `0.7.1`.
- Zero new permissions (`secrets:own` + `storage:own` unchanged), zero new
  dependencies, fully backward compatible.

## What's new in 0.7.0

### Console UI, i18n and release integration (PR C)

- Replaced the panel with a high-fidelity 5-tab console: Overview, Routing &
  replies, Access & security, Session bindings, Diagnostic logs. All v0.6.0
  settings, operations and layered save semantics (`SaveQueue`,
  `PendingDiscreteTracker`, per-profile `revision`, `saveClientId`/`saveSeq`,
  floating save bar, discrete instant save, manual text save with
  `Ctrl/Cmd+S`, leave-dirty guards) are preserved.
- Native responsive layout: full-bleed shell (no outer frame, radius or
  shadow; no demo bar or layout switcher). `>720px` fixed 228px left
  rail (sticky footer tool row with theme cycle and language switch) +
  workspace; `≤720px` single-row `.narrow-topbar` (scrollable avatar app
  pills, enable switch, reconnect, add, plus theme/language controls on the
  right in `.narrow-actions`) without duplicate desktop rail/avatar/name.
  Setup first screen `.topbar` also has a language switch. Verified with
  headless Chrome at 390×900 via CDP device-metrics override: no horizontal
  overflow (`innerWidth === scrollWidth === 390`).
- Layout hardening from review: `.trust-strip` wraps (`flex-wrap: wrap`);
  rail app-name/subtitle area truncates with ellipsis (`min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap`) while
  keeping gap and not squashing the switch (`flex-shrink: 0`); `html.dark`
  root background prevents white edges when scrolling; autosave pill only
  appears for `saving`/`saved`/`dirty`/`error` beside the tabs (idle `ready`
  occupies no space).
- Real bot avatars render full-bleed (`object-fit: cover; border-radius:
  inherit`) only for validated `data:image/(png|jpeg|webp|gif);base64,` URIs
  with bounded length; otherwise a monogram fallback is shown. Online status
  dot breathes gently; `statusForProfile(...).avatarDataUri` is the single
  source of truth (no panel-side override cache). The text button
  `刷新头像` / `Refresh avatar` calls `avatar.refresh`, is disabled offline or
  without credentials with a clear tooltip, and failures show only a generic
  sanitized message.
- Logs tab always reads the current app via `logs.list({ profileId, level? })`
  and clears only that app via `logs.clear({ profileId })`; empty `config.id`
  short-circuits to an empty list with clear disabled. Level filter
  (`all` / `info` / `warn` / `error`) is passed as `level`. The worker treats
  requests without `profileId` as global-ring-only (never falling back to the
  first app); the panel never exposes a button that could clear global or
  other apps' logs. Long log lines truncate with full `title`; redaction badge,
  local clipboard copy with fallback, confirm-before-clear, enter/manual/
  throttled `status.changed` refresh and no fast polling.
- Sender labels include `群成员` / `Group member`; group sender allowlist
  label is `群成员发送者 open_id 白名单（必填）` / `Group member sender open_id
  allowlist (required)`. All three allowlist editors (DM, group chat_id +
  group picker, group sender open_id) live only on Security & Access; Routing
  & replies keeps the group switch/modes/context plus a compact configured
  count hint and a jump button. Routing and Access each render the accurate
  footnote once at the bottom.
- Routing tab includes the `docReadingEnabled` switch with plain-text-only /
  no-embedded-images / existing-permissions / graceful-degrade copy; Overview
  shows four KPIs, `Needs you` banner, recent-task metadata (including
  `cancelled`) and clickable onboarding command chips.
- Bilingual `zh`/`en` dictionary in `src/panel/i18n.ts` with key parity,
  placeholder parity, safe `localStorage` persistence and complete UI copy;
  `permDesc` lists `im.message.receive_v1` and `im.message.recalled_v1` (the
  recall event reuses the existing `im:message` scope, no new scope), and
  `setupFootnote` reflects v0.7.0 text/image/file and Card 2.0 support.
  Theme defaults to following Orca and cycles Follow Orca → Light → Dark from
  native controls.
- Built `dist/panel.html` / `dist/panel.js` / `dist/panel.css` contain no
  `http(s)://` literals, no external resources/fonts/CDN/remote images and no
  `fetch` / `WebSocket` / `EventSource` / `XMLHttpRequest`.
- Six store screenshots (3 scenes × light/dark, 1440×960) and manifest
  `screenshots` registration; version bumped to `0.7.0`; README and
  `docs/release-notes-0.7.0.md` updated.

### Real avatar, observability, diagnostic logs, media nonce (PR A)

- Worker fetches and validates the real bot avatar under a strict SSRF guard
  (HTTPS default port only; official CDN subdomains; single DNS resolution
  with public-unicast checks pinned via custom lookup; at most 2 redirects
  fully revalidated; 512 KiB body cap; 4 s timeout; magic bytes for PNG /
  JPEG / GIF / WebP) and exposes it as a bounded `avatarDataUri` (≤700,000
  chars) plus `botDisplayName`. The cache is validated again on read, stored
  per profile in plugin `profileStorage`, cleared on app rebind/re-auth/import/
  delete and never included in backups. `avatar.refresh` lets the panel
  refresh it; failures return a generic message and never expose a URL.
- `ProfileMetricsView` (messages today, active bindings, active tasks,
  blocked unauthorized sources) and `RecentTaskView[]` metadata (time, scope,
  bot, status incl. `cancelled`, duration, command kind) live only in worker
  memory; no message text, ids or credentials. `StatusView.systemCa` powers
  the enterprise TLS trust pill.
- Bounded in-memory diagnostic log rings (per-app max 200 entries, 500-char
  messages, 32-char scopes; plus a runtime global ring); automatic redaction;
  `logs.list({ profileId?, level? })` and `logs.clear({ profileId? })`;
  without `profileId` only the global ring is read/cleared, never the first
  app.
- Random per-call nonce (`randomUUID()` 8 hex chars) added to temporary media
  final file names to harden against extreme message-id normalization
  collisions.

### Cloud doc reading and recall cancellation (PR B)

- `docReadingEnabled` (default `true`, absent in older config = enabled):
  only `https://` links on `feishu.cn` / `larksuite.com` (or subdomains) at
  `/docx/`, `/wiki/`, `/docs/` are recognized (max 3 links/message). Only
  `docx.v1.document.rawContent` and `wiki.v2.space.getNode` are called (wiki
  node must be `obj_type === 'docx'`; legacy `/docs/` is attempted as docx and
  failure explains only new docx is supported). Limits: 8 s per API call,
  12 s total budget, 12,000 chars per doc, 20,000 chars total, with explicit
  truncation markers. No extra OAuth scope (`docx:*` / `wiki:*` / `docs:*` /
  `drive.v1.media.*` are not requested) and **no embedded image or attachment
  is downloaded**. Content is wrapped in a `<<<FEISHU_DOC …>` / `FEISHU_DOC>>>`
  boundary with a not-instructions notice and per-line forged-boundary
  neutralization. Unauthorized/failed/timed-out/empty/non-docx cases still
  send the original message with a safe notice inside the reference block
  (they are not silently dropped).
- Recalled messages cancel queued, in-flight and async-watch tasks for that
  exact message id in the current process; late replies are not sent and
  recent tasks show `cancelled`. Ordinary recalls never touch
  `MappingStore` bindings or other conversations; `/new` recalled before the
  reset skips the reset while a committed reset is not reverted; a recall
  arriving before its message drops the message on arrival. `RecallRegistry`
  holds at most 256 ids for 10 minutes in memory only. Already-sent Feishu
  messages are not recalled. Event subscription: new QR/re-auth subscribes
  `im.message.recalled_v1` using the existing `im:message` scope; pre-v0.7.0
  apps must subscribe manually and publish a new version or re-authorize.

## Required assets

| Asset | Requirement | Status |
| --- | --- | --- |
| Plugin icon | square, at least 128 × 128, PNG/WEBP, ≤256 KB | **Done** — `assets/icon.png`, 512 × 512 PNG, 82 KB, full-bleed background |
| Cover image | 16:10 recommended (1600 × 1000), at least 800 × 500, ≤1024 KB | **Done** — `assets/cover.webp`, 1600 × 1000 WEBP, 97 KB; alt text current for 0.9.0 |
| Screenshot 1 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/overview-light.png`, 1440 × 960, 105,262 bytes, theme `light` |
| Screenshot 2 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/overview-dark.png`, 1440 × 960, 106,439 bytes, theme `dark` |
| Screenshot 3 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/routing-light.png`, 1440 × 960, 163,712 bytes, theme `light` |
| Screenshot 4 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/routing-dark.png`, 1440 × 960, 165,510 bytes, theme `dark` |
| Screenshot 5 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/logs-light.png`, 1440 × 960, 97,316 bytes, theme `light` |
| Screenshot 6 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/logs-dark.png`, 1440 × 960, 98,890 bytes, theme `dark` |

Total screenshot size: **737,129 bytes (≈ 0.70 MiB)** across 6 PNG files,
within the 8 MB total limit. All six are registered in `orca-plugin.json`
under `screenshots` with required `alt`, optional `caption`, and `theme`.

## What exists today

- `assets/icon.png` and `assets/cover.webp` are wired into `orca-plugin.json`
  (`icon`, `cover`, custom editor and new-file icons). Both are static raster
  images: no SVG, no animation, no Feishu/Lark trademark or Orca trust badge.
  The icon is an original orca mascot with chat bubbles; the cover states the
  zero-config / minimal-permission / enterprise-TLS advantages and the
  unofficial disclaimer.
- `assets/screenshots/` contains 6 screenshots of the real built v0.9.0 panel
  (all native full-bleed 1440×960, no demo bar or layout switcher):
  - **Overview** (`overview-light.png`, `overview-dark.png`): `v0.9.0 控制台`
    brand subtitle, two synthetic apps in the 228px rail (second app `ops-bot`
    disabled with switch off and `已停用`), full-bleed avatar and ellipsized
    names, rail footer theme/lang controls, detail head, four-item trust strip,
    a four-card KPI grid whose in-flight card shows the compact recovered
    counter `前台回合与异步回推 · 已恢复 1 个任务` (`recoveredRuns = 1`, no
    fifth KPI card), `Needs you` banner, on-demand Version & Updates strip
    (`v0.9.0`, `检查更新`), recent task metadata list (including a `cancelled`
    task), and onboarding command chips.
  - **Routing & replies** (`routing-light.png`, `routing-dark.png`, scrolled to
    the `群聊设置` card): end of the capabilities card (`云文档直读`,
    `回复同步等待时长`), then the full group card — `允许群聊` switch on,
    allowlist count hint + jump button, group reply-location dual cards
    (`群内回复（默认）` selected / `私聊触发者`), per-topic session switch,
    group-recent-context slider at 20 (hint with manual `im:message.group_msg`
    note), the new **`群历史读取方式`** dual cards
    (`首轮全量 + 续聊增量（推荐）` selected / `每次固定窗口` v0.8 behavior),
    optional per-group overrides and the `GROUP_CONTEXT` untrusted-boundary
    notice, plus the routing footnote.
  - **Diagnostic logs** (`logs-light.png`, `logs-dark.png`): current-app
    description, level filter pills, redacted badge, copy/refresh/clear
    actions, and 12 redacted v0.9.0 log rows including restart recovery
    (`open-runs` re-registered pending run after reconnect), group incremental
    cursor advanced, decision card in-place update via `card.action.trigger`,
    terminal outcome class `expired`, `deliveredRefs` update, and the legacy
    CardKit 2.0 silent-degradation warning.
- Screenshot provenance: a temporary Node `http` server on `127.0.0.1`
  (outside the repo) served the final built `dist/panel.*` files and a
  `window.orca` frame API mock injected with synthetic data (two fabricated
  profiles, fabricated ids, synthetic logs/tasks, inline synthetic PNG
  data-URI avatars); headless Chrome via CDP rendered the six views. The
  same harness also ran a 17-scenario self-test at wide `1440×960` and narrow
  `520×800`, light/dark and zh/en: root vertical scroll reachable on
  overview/routing at both widths, no horizontal overflow
  (`scrollWidth <= innerWidth`), four KPI cards with recovered subtitle not
  overflowing, group-history mode toggle `incremental -> window -> incremental`
  persisted through `config.save`, both mode cards disabled at
  `groupRecentContextMessages = 0` and when `groupsEnabled = false`, and zero
  console/page errors across all scenarios. The harness was not committed and
  made no external requests and touched no real plugin storage or credentials.
- `orca-plugin.json` version is `0.9.0`; capabilities remain exactly
  `secrets:own` + `storage:own`.
- No mockup HTML is committed; `git ls-files | grep -i mockup` is empty.

## Screenshot list

| File | Scene | Theme | Dimensions | Bytes | Caption |
| --- | --- | --- | --- | --- | --- |
| `assets/screenshots/overview-light.png` | Overview v0.9.0: recovered-run KPI, Needs you, Version & Updates and recent tasks | `light` | 1440 × 960 | 105,262 | 概览 v0.9.0：恢复计数 KPI、Needs you 与最近任务 |
| `assets/screenshots/overview-dark.png` | Overview v0.9.0 (dark) | `dark` | 1440 × 960 | 106,439 | 概览 v0.9.0（深色）：恢复计数 KPI、Needs you 与最近任务 |
| `assets/screenshots/routing-light.png` | Routing v0.9.0: group settings and group history read-mode dual cards | `light` | 1440 × 960 | 163,712 | 路由与回复 v0.9.0：群历史读取方式双卡片与群聊设置 |
| `assets/screenshots/routing-dark.png` | Routing v0.9.0 (dark) | `dark` | 1440 × 960 | 165,510 | 路由与回复 v0.9.0（深色）：群历史读取方式双卡片与群聊设置 |
| `assets/screenshots/logs-light.png` | Logs v0.9.0: level filters and redacted recovery/card/group rows | `light` | 1440 × 960 | 97,316 | 诊断日志 v0.9.0：级别筛选与脱敏日志视图 |
| `assets/screenshots/logs-dark.png` | Logs v0.9.0 (dark) | `dark` | 1440 × 960 | 98,890 | 诊断日志 v0.9.0（深色）：级别筛选与脱敏日志视图 |

## Checklist

- [x] Add a 512 × 512 PNG icon.
- [x] Add a 1600 × 1000 WEBP cover.
- [x] Wire the icon/cover into the manifest.
- [x] Render and add six screenshots (overview / routing / logs × light / dark)
      at 1440 × 960 from the real built v0.9.0 panel with synthetic data.
- [x] Verify dimensions (≥1280 × 800), per-file bytes (≤1536 KB) and total
      bytes (≤8 MB); check light/dark contrast, avatar full-bleed rendering,
      no overflow/truncation, no empty states.
- [x] Register the six screenshots in `orca-plugin.json` with updated `alt`,
      `caption` and `theme`; run `orca plugin validate .`.
- [x] Run headless CDP self-test (wide/narrow × light/dark × zh/en) with zero
      console/page errors and refreshed store screenshots.
- [x] Confirm no mockup HTML, harness or real credentials are committed.
- [ ] Owner review of listing copy before submission.
