# Community listing materials — 1.0.0

Store-listing copy and visual assets for Feishu Bridge 1.0.0. The icon,
cover and six console screenshots are original works committed under
`assets/`; the screenshots are rendered from the real built panel
(`dist/panel.html` + `dist/panel.js` + `dist/panel.css`) with synthetic
example data and contain no real tenant information.

## Short description

Feishu / Lark messages ↔ Orca Bot, without Webhooks or MCP. Minimal
permissions (`secrets:own` + `storage:own`), zero telemetry, enterprise TLS
out of the box, multi-app support, rich media/file transfer, Card 2.0 reply
modes, CardKit streaming, needs-you presence hold, in-app urgent, multi-select
decision cards, `/stop` and `/usage`, a read-only group-member layer
(bridge-layer isolation, **not** an Agent tool sandbox), sticky topic
bindings, permission upgrade links, round-trip self-check, discovered groups,
and a bilingual 5-tab console. Unofficial plugin; not affiliated with Feishu
or Lark.

## Feature highlights

- **Zero-config onboarding**: scan to create an app in your tenant, select an
  Orca bot, and start chatting. Supports multiple apps in parallel, group
  picker, topic-thread isolation, and session-binding management.
- **Needs-you presence hold (A1, off by default / opt-in)**:
  `needsYouHoldWhenActive` defaults to `false` (off / opt-in); once enabled,
  while the desktop is active, decision cards are held in a bounded memory table
  and released after idle or max hold (`needsYouIdleMinutes` 1–60 default 5,
  `needsYouHoldMaxMinutes` 1–240 default 10). macOS uses read-only `ioreg`,
  Windows a fixed read-only PowerShell/CIM command, cached 15 s; unknown or
  unavailable sends immediately; max hold force-sends.
- **In-app urgent (A2)**: `off` / `on-timeout` / `always`
  (`needsYouUrgentAfterMinutes` 1–120 default 10); at most once per round and
  never retried; missing `im:message.urgent` degrades per connection without
  blocking the card or resending answers. Never pre-requested by default QR.
- **Multi-select decision cards (A3)**: Card 2.0 multi-select forms for 2–6
  options; empty selections rejected; server re-resolves via
  `orca bot item show`; valid submit turns the clicked card green in place in
  ~2.2 s; fixed callback class order (self-check → stop → multi → single).
- **Task control (A4)**: stop button on running progress/streaming cards;
  `/stop` zero-token queue preemption with trigger-sender/owner authorization;
  `/usage` strictly in-memory counters with zero disk scan; read-only visitors
  refused.
- **Read-only group member layer (B1)**: `oc_<chatId>=<ou_openId>` allowlist
  capped at 500. **Bridge-layer hard isolation + `[FEISHU_READ_ONLY_GROUP_MEMBER]`
  declaration, NOT an Orca Agent tool sandbox.** Read-only members get only
  plain-text Q&A and `/help`; control commands, cloud docs, references, group
  history, inbound/outbound local images and files, progress/streaming cards
  and decision cards are refused or stripped by the bridge; full-trust senders
  take precedence; replies stay in-place pure text.
- **Sticky topic binding (B2)**: full-trust senders can continue an existing
  bound topic without a new @-mention when group chat, topic isolation and
  `groupThreadSticky` are enabled; read-only, main-timeline and unbound topics
  are dropped silently.
- **Onboarding tools (B3/B4/B5)**: upgrade links for `standard` /
  `group-history` / `urgent` presets restricted to official
  `open.feishu.cn` / `open.larksuite.com` `/page/launcher` URLs; owner-confirmed
  round-trip self-check card; discovered non-allowlisted @-mentioned group
  metadata with dismiss/add-to-allowlist cleanup.
- **Security by default**: default-deny allowlists for DM, groups and strict
  group senders; App Secret only in the OS keyring / plugin secrets; redacted
  logs; no telemetry; no Webhook or MCP; TLS verification stays enabled with
  the system root CA merged in; zero new host capabilities or npm dependencies.
- **Full media and file pipeline**: inbound/outbound images with long-PNG
  slicing, bounded inbound text/code/log attachments, explicit outbound local
  file links, random-nonce temp media naming.
- **Card 2.0 reading and streaming**: four reply modes (smart / compact /
  expanded / classic), CardKit 2.0 streaming replies, optional minimal footer,
  and async push after a long task times out.
- **Restart recovery & recall**: persisted minimal open-run metadata recovers
  unexpired watches after restart with four terminal classes
  (`completed`/`failed`/`chat_closed`/`expired`), bounded `deliveredRefs`
  idempotency, recall cancellation with gentler cancelled wording (E1).
- **Real bot avatar, observability and docs**: validated data-URI avatar,
  memory-only metrics, redacted in-memory diagnostic logs with filters, copy
  and clear, and bounded plain-text cloud doc/wiki reading.
- **Bilingual 5-tab console**: Overview / Routing & replies / Access &
  security / Session bindings / Logs; desktop 228 px rail + workspace and
  ≤720 px single-row top bar; light/dark/system themes; full zh/en parity;
  four-item trust strip.
- **Unofficial**: no Feishu/Lark trademark or Orca trust badge; the app name
  created during onboarding is `Feishu Bridge`.

## What's new in 1.0.0

- **Phase 1 A1–A4** (PR #45): presence-aware Needs-you hold, in-app urgent
  modes, Card 2.0 multi-select answers, stop buttons + `/stop` preemption and
  `/usage` memory-only metrics; config ranges normalized; panel not touched in
  Phase 1.
- **Phase 1 B1–B5** (PR #46): read-only group-member layer with isolated `ro`
  namespace and explicit boundary, sticky topic continuation, upgrade-link RPC
  `app.upgradeUrl`, self-check RPC `probe.send`, discovered groups RPC
  `groups.discovered.dismiss`.
- **Phase 2 PR C** (this branch): bilingual console integration for every v1.0
  capability, combined wide/narrow CDP self-test, refreshed 6 store screenshots
  from the real built panel, `README.md`/`README.en.md`/`CHANGELOG.md`/
  release notes/listings, version `1.0.0`, and three follow-ups: E1 recall
  progress wording (`cancelled`), E2 `pruneUnseenPresenceHolds` configured-bot
  owner gate, E3 fixed callback-order tests.
- **Release state**: release notes remain draft/pending; no tag, GitHub
  Release, merge or push to `main` in this deliverable.

### Prior releases

- **0.9.0**: restart recovery & four terminal outcome classes, decision-card
  `card.action.trigger` in-place callbacks, incremental group-history cursor
  and console switch, P3 security micro-hardening, version/console integration.
- **0.8.0**: CardKit 2.0 streaming replies and minimal metadata footer,
  on-demand zero-telemetry update check, upgraded group picker, binding
  previews and inline direct send.
- **0.7.1**: custom async wait notices and reply title modes
  (`default`/`custom {bot}`/`hidden`).
- **0.7.0**: 5-tab native responsive bilingual console, real avatar,
  observability/logs, cloud-doc plain-text reading, recall cancellation, media
  nonce hardening.
- **0.6.0**: bounded bidirectional file transfer.

## Required assets

| Asset | Requirement | Status |
| --- | --- | --- |
| Plugin icon | square, at least 128 × 128, PNG/WEBP, ≤256 KB | **Done** — `assets/icon.png`, 512 × 512 PNG, 81,704 bytes, unchanged binary |
| Cover image | 16:10 recommended (1600 × 1000), at least 800 × 500, ≤1024 KB | **Done** — `assets/cover.webp`, 1600 × 1000 WEBP, 97,028 bytes, unchanged binary; v1.0 alt text |
| Screenshot 1 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/overview-light.png`, 1440 × 960 RGB PNG, 134,545 bytes, theme `light` |
| Screenshot 2 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/overview-dark.png`, 1440 × 960 RGB PNG, 134,252 bytes, theme `dark` |
| Screenshot 3 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/routing-light.png`, 1440 × 960 RGB PNG, 240,489 bytes, theme `light` |
| Screenshot 4 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/routing-dark.png`, 1440 × 960 RGB PNG, 253,372 bytes, theme `dark` |
| Screenshot 5 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/logs-light.png`, 1440 × 960 RGB PNG, 117,436 bytes, theme `light` |
| Screenshot 6 | at least 1280 × 800, ≤1536 KB | **Done** — `assets/screenshots/logs-dark.png`, 1440 × 960 RGB PNG, 118,024 bytes, theme `dark` |

Total screenshot size: **998,118 bytes (≈ 0.95 MiB)** across 6 PNG files,
within the 8 MB total limit; largest single file 253,372 bytes (≤1536 KB).
All six are registered in `orca-plugin.json` under `screenshots` with `alt`
(each ≤160 characters), `caption`, and `theme`; `cover.alt` is ≤160
characters. `orca plugin validate .` and `orca plugin check .` pass.

## What exists today

- `assets/icon.png` and `assets/cover.webp` are wired into `orca-plugin.json`
  (`icon`, `cover`, custom editor and new-file icons); binaries are unchanged
  from the baseline, with only manifest metadata updated. Both are static
  raster images: no SVG, no animation, no Feishu/Lark trademark or Orca trust
  badge.
- `assets/screenshots/` contains 6 screenshots of the real built v1.0.0 panel
  (all native full-bleed 1440×960 RGB PNG, no demo bar or layout switcher):
  - **Overview** (`overview-light.png`, `overview-dark.png`): `v1.0.0 控制台`
    brand subtitle, synthetic apps in the 228 px rail (second app off and
    `已停用`), full-bleed avatar, four-item trust strip, four KPIs (in-flight
    card shows `已恢复 1 个任务`), Needs-you banner, v1.0 capability overview
    card (explicitly stating the read-only layer is not an Agent tool sandbox),
    Version & Updates (`v1.0.0`), recent tasks including `/stop` and a
    cancelled row (`已取消`, `💬 回复`), and onboarding command chips.
  - **Routing & replies** (`routing-light.png`, `routing-dark.png`): the v1.0
    Needs-you & task-control card (`在场暂缓` switch, idle/max-hold sliders,
    urgent three-choice cards with `超时未答复提醒` selected, delay slider,
    `im:message.urgent` scope notice, `/stop` `/usage` note) plus the group
    settings card (group switch, allowlist hint + jump button, reply location
    dual cards, per-topic switch, `全权发送者在已绑定话题内免 @ 续聊` sticky
    switch, recent-context slider at 8, and both group-history read-mode cards
    `首轮全量 + 续聊增量（推荐）` / `每次固定窗口`). Rendered at 2000×1333 CSS
    + DPR 0.72 → 1440×960 so the whole 1242 CSS px region fits in one frame.
  - **Diagnostic logs** (`logs-light.png`, `logs-dark.png`): current-app
    description, level filter pills, redacted badge, copy/clear actions, and 12
    redacted v1.0 log rows including presence hold, urgent on-timeout, `/stop`,
    `/usage`, in-place multi-select update, self-check, upgrade-link preset,
    discovered groups, restart recovery, and incremental group-history cursor.
- Screenshot provenance: a temporary Node `http` server on `127.0.0.1`
  (outside the repo) served the final built `dist/panel.*` files and a
  `window.orca` frame API mock injected with synthetic data (two fabricated
  profiles, fabricated ids, synthetic logs/tasks, inline synthetic PNG
  data-URI avatars); headless Chrome via CDP rendered the views. The same
  harness ran a self-test across light/dark × zh/en × 1440×960, 390×844,
  520×800: matrix 12/12 pass, tab checks 60/60 pass, interaction assertions
  22/22 pass, browserErrors=0, resourceFailures=0, externalRequests=0. The
  harness was not committed and touched no real plugin storage, credentials,
  tenant or external network. Evidence lives outside the repo under
  `C:/Users/<user>/AppData/Local/Temp/feishu-v10-cdp-evidence/`.
- `orca-plugin.json` version is `1.0.0`; capabilities remain exactly
  `secrets:own` + `storage:own`; dependency versions unchanged.
- No mockup HTML is committed; `git ls-files | grep -i mockup` is empty.

## Screenshot list

| File | Scene | Theme | Dimensions | Bytes | Caption |
| --- | --- | --- | --- | --- | --- |
| `assets/screenshots/overview-light.png` | Overview v1.0.0: capability overview, recovered KPI, Needs you, `/stop` `/usage` and recent tasks | `light` | 1440 × 960 | 134,545 | 概览 v1.0.0：能力概览、恢复计数 KPI、Needs you、/stop /usage 与最近任务 |
| `assets/screenshots/overview-dark.png` | Overview v1.0.0 (dark) | `dark` | 1440 × 960 | 134,252 | 概览 v1.0.0（深色）：能力概览、恢复计数 KPI、Needs you、/stop /usage 与最近任务 |
| `assets/screenshots/routing-light.png` | Routing v1.0.0: Needs-you presence hold, urgent modes, task controls and group sticky/history controls | `light` | 1440 × 960 | 240,489 | 路由与回复 v1.0.0：在场暂缓、应用内加急与群聊设置 |
| `assets/screenshots/routing-dark.png` | Routing v1.0.0 (dark) | `dark` | 1440 × 960 | 253,372 | 路由与回复 v1.0.0（深色）：在场暂缓、应用内加急与群聊设置 |
| `assets/screenshots/logs-light.png` | Logs v1.0.0: level filters and redacted v1.0 log rows | `light` | 1440 × 960 | 117,436 | 诊断日志 v1.0.0：级别筛选与脱敏日志视图 |
| `assets/screenshots/logs-dark.png` | Logs v1.0.0 (dark) | `dark` | 1440 × 960 | 118,024 | 诊断日志 v1.0.0（深色）：级别筛选与脱敏日志视图 |

## Checklist

- [x] Add a 512 × 512 PNG icon (unchanged binary).
- [x] Add a 1600 × 1000 WEBP cover (unchanged binary).
- [x] Wire the icon/cover into the manifest.
- [x] Render and add six screenshots (overview / routing / logs × light / dark)
      at 1440 × 960 RGB from the real built v1.0.0 panel with synthetic data.
- [x] Verify dimensions (≥1280 × 800), per-file bytes (≤1536 KB) and total
      bytes (≤8 MB); check light/dark contrast, avatar full-bleed rendering,
      no overflow/truncation, no empty states.
- [x] Register the six screenshots in `orca-plugin.json` with updated `alt`,
      `caption` and `theme`; run `orca plugin validate .` and
      `orca plugin check .`.
- [x] Run headless CDP self-test (wide/narrow × light/dark × zh/en) with zero
      console/page/resource errors, zero external requests and refreshed store
      screenshots.
- [x] Confirm no mockup HTML, harness, evidence or real credentials are
      committed.
- [ ] Owner review of listing copy before submission.
