# Feishu Bridge (Orca plugin)

> **Unofficial**: Not affiliated with or endorsed by Feishu or Lark. 非官方插件，与 Feishu / Lark 没有隶属关系，也未获其背书。

Bridge **Feishu / Lark messages** to an **Orca Bot chat**: a DM or a group @-mention becomes a handoff to the selected Orca Bot; the plugin reads the Bot chat's full reply and sends it back to the same Feishu conversation (or privately to the trigger sender when configured).

Version **1.0.0** highlights:

1. **Zero-config onboarding**: scan to create an app in your tenant, store credentials and select an Orca Bot; no hand-written Webhook automation or MCP. Supports **multiple apps in parallel**, an upgraded **group picker** (32×32 circular avatars, single-line truncated descriptions, name/description/ID search, in-modal refresh, manual `oc_` quick-add), **topic-thread isolation**, and **session-binding management** (view every DM/group/topic binding, expand redacted recent ask/reply previews, inline direct send when online, rebind idle bindings or reset to the next new session).
2. **Security first, least privilege**: the manifest requests only `secrets:own` + `storage:own`; default-deny plus strict group sender allowlists (empty = nobody can drive), secret redaction and zero telemetry; long replies never auto-call `orca artifacts share`. Group history is **off by default**, and QR onboarding **never** pre-requests `im:message.group_msg` or `im:message.urgent`. Recall cancels unfinished processing (already-sent Feishu messages are not retracted; new authorization subscribes `im.message.recalled_v1`; apps created before v0.7.0 must subscribe manually and publish or re-authorize; no new scope; silent degradation when absent).
3. **Read-only group member layer (v1.0.0, B1)**: per-member `oc_<chatId>=<ou_openId>` allowlist (up to 500 entries) restricts selected group members to a read-only Q&A role. **This is a bridge-layer hard isolation plus a `[FEISHU_READ_ONLY_GROUP_MEMBER]` declaration, NOT an Orca Agent tool sandbox**: read-only members can only do plain-text Q&A and `/help`; control commands, cloud-doc reading, local image/file return, references, group history and decision cards are refused/stripped by the bridge; full-trust senders take precedence. Both the Access tab and all bilingual UI/README copy state this boundary explicitly.
4. **Enterprise TLS out of the box**: at startup the system trust store is merged into Node's default CA so TLS-intercepting gateways work without disabling certificate verification (never `rejectUnauthorized: false`).
5. **Restrained Feishu UX**: optional `OnIt` reaction; main-tab widescreen + right-sidebar entries; optional `/<BotName>` multi-Bot routing; references and merge-forward forwarded inside untrusted boundaries; optional private `owner-dm` replies with a jump-back AppLink; one-time `/pair` DM pairing; v1.0.0 **sticky topic binding (B2)** lets full-trust senders continue an existing bound topic without a new @-mention when group chat, topic isolation and the sticky switch are all enabled.
6. **Full media and file pipeline**: inbound images (with long-PNG slicing, ~1400 px slices, 100 px overlap, max 6) and outbound local images; bounded inbound text/code/log attachments and explicit outbound local file links; random-nonce temp media paths.
7. **CardKit 2.0 streaming, Card 2.0 reading modes and multi-select answers (A3)**: four reply modes (smart fold / compact / expanded / classic); CardKit 2.0 streaming replies (default on, auto-upgrades to final Card 2.0; missing `cardkit:card:write` degrades per connection without blocking); optional minimal metadata footer (`Bot · Xs`); group-context readable card summaries and incremental cursor; `Needs you` Card 2.0 decision cards with `card.action.trigger` in-place updates; v1.0.0 **Card 2.0 multi-select forms** (marked multiSelect questions render a form with up to 6 options; more than 6 are truncated with a notice; in-place receipt after ~2.2 s, server-side `orca bot item show` recheck, empty selection rejected).
8. **Needs you presence hold, in-app urgent and task control (A1/A2/A4)**: optional **Needs-you presence hold (off by default, opt-in)**; once enabled, hold decision cards while the desktop is active and send them after idle (macOS read-only `ioreg`, Windows fixed read-only PowerShell (`GetLastInputInfo` / `OpenInputDesktop`), 15 s cache; unknown/unavailable sends immediately; max hold forces delivery); optional in-app urgent `off` / `on-timeout` / `always` (at most once per round, never retried, graceful degradation; **never** pre-requests `im:message.urgent`); `/stop` zero-token queue preemption and stop-card handling, `/usage` strict memory-only counters (zero disk scan), unavailable to read-only visitors; `/help`, `/bots`, `/items`, `/answer` zero-token built-ins.
9. **Long tasks and decision loop**: bounded async watch after timeout, persisted open-run recovery after restart, four terminal classes (`completed` / `failed` / `chat_closed` / `expired`); decision cards answerable by button, quoted reply and `/answer`; recall ends the round's progress card with the gentler "💬 reply" / "cancelled" wording (decision cards do not use this path; E1).
10. **Real bot avatar, observability and logs**: validated `data:image/(png|jpeg|webp|gif);base64,` avatar rendered full-bleed with monogram fallback; overview KPIs (today messages, active bindings, in-flight tasks with recovered count, blocked unauthorized) and recent-task metadata only (never message text, includes `/stop` and cancelled marks); redacted per-app in-memory diagnostic logs with level filters, copy and clear.
11. **Cloud doc / wiki link reading**: recognizable `feishu.cn` / `larksuite.com` `docx` / `wiki` / `docs` links are read as **plain text** and injected as untrusted reference context (`docReadingEnabled`, default on, switchable). Plain text only: embedded images/attachments are never downloaded; failures/timeouts/unauthorized add a safe notice without blocking; existing permissions are reused. Read-only visitors do not trigger doc reads.
12. **Bilingual 5-tab console, onboarding tools and on-demand update check**: Overview / Routing & replies / Access & security / Session bindings / Logs; strictly click-triggered GitHub Releases check (5-minute memory cache, zero telemetry, fixed stable tag URL check); native full-bleed layout, 228 px left rail (>720 px) + workspace, or single-row top bar (≤720 px), no demo bar or layout switcher; Follow Orca / Light / Dark themes and full zh/en parity; four-item trust strip. v1.0.0 adds on Access & security: read-only member editor and discovered groups (B5), decision-card round-trip self-check (B4), and existing-app permission upgrade links (B3 presets `standard` / `group-history` / `urgent`, opening only official launcher URLs `open.feishu.cn` / `open.larksuite.com` at `/page/launcher`, strictly validated, never arbitrary https).
13. **Unofficial**: no Feishu/Lark trademark or Orca trust badge; the app created during onboarding is named `Feishu Bridge`.

- Plugin id: `feishu-bridge`; display name: `Feishu Bridge`; version: `1.0.0`.
- Execution: `trusted-worker`, one Node worker process (`dist/main.mjs`).
- Inbound supports text, bounded text/code/log attachments and merge-forward; quoted replies and forwarded records expand inside untrusted boundaries. Images/files download when enabled; otherwise readable placeholders. Adds/removes `OnIt` by default. Supports right-sidebar panel and main-tab widescreen entry; optional private group replies. CardKit 2.0 streaming is on by default (degrades silently when `cardkit:card:write` is absent; inactive in `classic` mode). Terminal agents are not supported. `Needs you` decision cards are synced by default and answerable by callback, quoted reply or `/answer`; `/help`, `/bots`, `/items`, `/answer`, `/stop`, `/usage` are zero-token built-ins. Long tasks continue in a bounded async watch and recover after restart across four terminal classes. Messages with Feishu cloud-doc/wiki links can be read as untrusted plain-text context when `docReadingEnabled` is on.
- **Zero telemetry / zero external panel resources**: the panel HTML loads no CDN scripts/styles/fonts/icons or remote images and makes no network requests; it talks only to `window.orca` and accepts only validated `data:image/...;base64,` avatars. The worker only talks to Feishu long-connection/account domains and the local `orca` CLI. No `orca artifacts share`; no files written outside plugin storage/secrets and the random-nonce temp media root.

## How it works

```
Feishu long connection (@larksuite/channel)
  └─ message event
       ├─ policy: default deny (DM open_id allowlist / group chat_id allowlist + strict group sender allowlist + direct @bot)
       ├─ per-message_id dedup
       ├─ per-Feishu-conversation queue, at most one in-flight handoff
       ├─ mapping Feishu conversation → Orca Bot chat
       ├─ baseline via agent read
       ├─ orca orchestration send --to bot:<name> --chat <id|new> --type handoff
       │    --from plugin:feishu-bridge --body-file <temp file> [ref: <message_id>]
       ├─ poll bot chats + agent read until the turn is settled and an assistant reply appears after this handoff
       └─ forward the latest assistant text after the matched handoff (4000-char chunks)
```

Key points: `--from plugin:feishu-bridge` is required (the CLI rejects handoffs without it); replies are attributed by the handoff text prefix plus a unique `[ref: <message_id>]`, never by `lastSaid` previews; closed Bot chats are ignored; new-chat discovery matches exact title then unique subject containment (never a "sole new chat" fallback) and fails without saving a fake mapping when ambiguous. Windows `.cmd` arguments use `quoteCmdArgument` (NUL/CR/LF stripped, `%` escaped outside quotes, `"` doubled, trailing backslashes doubled).

## Directory

| Path | Purpose |
| --- | --- |
| `orca-plugin.json` | Manifest: `trusted-worker`, panel, commands/status item, main-tab editor/new-file, `secrets:own` + `storage:own`, 6 screenshots |
| `assets/icon.png` / `assets/cover.webp` | Original store icon (512×512 PNG) and cover (1600×1000 WEBP) |
| `assets/screenshots/` | Six v1.0.0 store screenshots (overview / routing / logs × light/dark, 1440×960 RGB PNG, 998,118 bytes total), rendered by the real built panel with synthetic data |
| `src/main.ts` | Worker entry: connection lifecycle, panel RPCs (including v1.0 `app.upgradeUrl` / `probe.send` / `groups.discovered.dismiss`), status bar, A1 holds, A2 urgent, B1 orchestration, B4 self-check, B5 discovered groups |
| `src/presence.ts` | v1.0 A1 read-only desktop presence probe and bounded hold table (macOS `ioreg`, fixed Windows PowerShell (`GetLastInputInfo` / `OpenInputDesktop`), 15 s cache, unknown sends immediately, max hold) |
| `src/self-check.ts` | v1.0 B4 decision-card round-trip self-check manager (one-time probe, explicit owner DM check, TTL, bounded cleanup) |
| `src/discovered-groups.ts` | v1.0 B5 refused @-mentioned group metadata store (throttled, bounded, dismissed/cleaned on allowlist save, no message text) |
| `src/qr.ts` | One-click authorization (`preset: false`, 9 `TENANT_SCOPES`, events + callback) and v1.0 B3 upgrade link presets with official launcher URL validation |
| `src/bridge.ts` | Per-conversation queues, policy, read-only isolation, sticky topics, handoff, polling, replies, `/stop`/`/usage`, async watch, recall |
| `src/items.ts` | Item queries, Needs-you decision push queue, answer paths, multi-select parsing, urgent request helpers |
| `src/commands.ts` | Zero-token `/usage` / `/stop` pure formatters and read-only access helper |
| `src/route.ts` | `/<BotName>` routing, `/new`, `/status`, built-in commands, read-only route namespace (`ro`) and uniform command gate |
| `src/progress.ts` | Progress card JSON, throttling/fallback, gentler `cancelled` status for recall (E1) |
| `src/streaming-card.ts`, `src/reply-card.ts` | CardKit 2.0 streaming and Card 2.0 reply rendering |
| `src/doc-reader.ts`, `src/group-context.ts`, `src/reference.ts` | Bounded cloud-doc reading, optional group context, untrusted reference expansion |
| `src/open-runs.ts`, `src/async-watch.ts`, `src/delivery.ts` | Restart recovery, async watches, four terminal classes, delivery idempotency |
| `src/bot-avatar.ts`, `src/panel-metrics.ts`, `src/logger.ts` | Avatar SSRF guard/cache, in-memory metrics, redacted log rings |
| `src/config.ts`, `src/backup.ts`, `src/policy.ts` | Config normalization/bounds (7 v1.0 optional fields), backup round-trip, default-deny policy |
| `src/panel/` | Preact HTML panel: onboarding + 5-tab console, bilingual `i18n.ts`, pure `state.ts`, tab components, `styles.css` |
| `dist/main.mjs`, `dist/panel.{html,js,css}` | Committed esbuild outputs (minify: false) |
| `test/` | Unit/integration tests + fake `orca` CLI (temp dirs and in-memory mocks only) |

## Console panel

- `ui: "html"` (`dist/panel.html`), Preact bundled into `dist/panel.js`, CSS in `dist/panel.css`; no external URLs/CDN/fonts/images/network calls in `dist/panel.{html,css,js}` (static scan for `https?://`, `fetch(`, `WebSocket`, `EventSource`, `XMLHttpRequest`, `sendBeacon` = 0 matches).
- **Two entries**: right-sidebar panel and main-tab widescreen `.feishu-bridge` file, sharing the same HTML panel and config; no new capabilities.
- **5 fixed tabs**:
  1. **Overview**: four KPIs (messages today, active bindings, in-flight tasks, blocked unauthorized), `Needs you` banner, v1.0 **capability overview** card (A1–A4/B1–B5 bilingual summary stating the read-only layer is not an Agent tool sandbox), click-triggered Version & Updates strip (strict `isSafeReleaseUrl` + `openReleaseUrl`/copy fallback), recent-task metadata (time, scope, Bot, command kind incl. `/stop` & `/usage`, status incl. amber `Cancelled` badge (task title stays command kind or `Message`; `💬 reply` is only the recalled progress-card title), duration; never message text), onboarding/credentials summary, app settings, backup/import and danger zone.
  2. **Routing & replies**: primary Bot & refresh, `/<BotName>` allowlist, Card 2.0 mode selector with inline diagrams plus `streamingReplyEnabled` and `replyCardMetaFooter` (disabled in `classic`), capability switches (`onItReaction`, `showProgress`, `imageTransferEnabled`, `fileTransferEnabled`, `asyncPushEnabled`, `itemCardsEnabled`, `docReadingEnabled`), async-wait copy and custom title, reply wait slider, **v1.0 Needs-you & task-control** card (`needsYouHoldWhenActive`, default off; idle/max-hold sliders, urgent three-choice `off`/`on-timeout`/`always` + delay slider, scope-unrequested notice, `/stop`/`/usage` note), group settings (group switch, reply mode, topic isolation, `groupThreadSticky`, recent-context count, read-mode dual cards, per-group overrides), configured-count hint + jump to Access.
  3. **Access & security**: `/pair` pairing hero card, single editors for all allowlists (DM, group `chat_id` + upgraded group picker, strict group sender), **v1.0 read-only group member** textarea with explicit boundary alert (bridge-layer isolation, not Agent tool sandbox; only plain-text Q&A + `/help`; commands/docs/references expansion/group history/local resources/decision cards refused; full trust wins), **discovered groups (B5)**, **self-check (B4)** with pending/passed state, **upgrade links (B3)** preset cards + copy/open safe launcher URL, refused-source audit, credentials (App Secret write-only, never echoed), danger zone.
  4. **Session bindings**: searchable/filterable bindings, collapsed redacted previews, inline direct send (`mapping.send`, Markdown using the app’s reply mode, 4000-character limit and counter, `Ctrl/Cmd+Enter`, same request id reused while the Feishu delivery target and normalized body are unchanged), idle rebind/reset with server-side atomic rechecks and busy rejection.
  5. **Diagnostic logs**: current-app-only `logs.list({ profileId, level? })`, level filters, redacted badge, local copy with fallback, confirm-before-clear `logs.clear({ profileId })`, throttled `status.changed` refresh, no high-frequency polling.
- **Direct send (`mapping.send`)**: inline sends from a binding render with the app’s current reply mode — Card 2.0 (long reports split into ordered cards) in non-classic modes, Markdown (falling back to plain text only for a confirmed content/card format error) in classic mode. While the Feishu delivery target (`key`/`chatId`/`threadKey`) and the body normalized with the worker's rules are unchanged, the panel reuses the same `clientRequestId` (rebinding the Orca chat, adding/removing leading/trailing whitespace or line endings, and stripped control characters do not change the signature); a new id is generated only when the normalized body changes, the Feishu target changes, or a send succeeds. Partial delivery and timeout/network/unknown-outcome failures are remembered in bounded worker memory for 60 seconds: the same request id, or a new request id for the same profile, target and normalized body, returns the cached result without sending again (allowed again at exactly 60 seconds), with the hint “the message may have been sent; check the Feishu chat first.” Explicit not-sent rejections — format, permission, `target_revoked`, and final rate-limit failures — are not remembered by that guard. The panel keeps drafts and per-normalized-body partial/uncertain guards by `profileId` across tab and app switches without letting multiple drafts overwrite each other; it disables both the send button and `Ctrl/Cmd+Enter` until the normalized body changes, and releases the content guard after a successful send. Card → Markdown → plain-text fallback occurs only when the underlying HTTP status, Feishu business code and error message confirm a content/card format problem (for example 230001/230002); non-format HTTP 400 cases such as 230019, permission errors and group-membership errors do not downgrade and retain the original `format_error` classification with a sanitized hint. A rejected thread parameter (`reply_in_thread`/`thread`/`topic`) retries once without `replyInThread`, with `replyTo` only. The SDK's `outbound.retry.maxAttempts` is fixed at 1, disabling implicit retries for network interruption, timeout, 5xx and `unknown`; both bot replies and direct sends use bounded `Delivery` retries only for HTTP 429/`rate_limited` (up to 3 attempts with exponential backoff). The SDK's existing post→text and withdrawn-reply fallbacks remain. Retry and fallback logs contain only fixed text and a reason code — never the SDK error body or draft.
- **Responsive & themes**: full-bleed native shell (no demo bar/layout switcher; responsive only at `@media (max-width: 720px)`); 228 px sticky-footer rail on desktop; single-row top bar with avatar pills/enable/reconnect/add and theme/language on narrow screens; setup page also has a language switch; Follow Orca → Light → Dark persisted in webview `localStorage` (memory fallback); all zh/en keys and placeholders verified for parity.
- **Save semantics**: `SaveQueue`, `PendingDiscreteTracker`, per-profile revision, `saveClientId`/`saveSeq`; discrete controls auto-save; text drafts (allowlists, custom copy, read-only list) use bottom save bar / `Ctrl/Cmd+S`; dirty-leave guards; compact autosave pill only for saving/saved/dirty/error.
- **Screenshots**: 6 files under `assets/screenshots/` produced from real `dist/panel.*` through an out-of-repo local 127.0.0.1 CDP harness with synthetic `window.orca` data (no external requests, no real storage/credentials, harness/evidence uncommitted). Routing uses a 2000×1333 CSS viewport at DPR 0.72 → 1440×960 so A1/A2 and B2 group controls fit fully.

## Onboarding

### A. One-click authorization (recommended)

Generate an authorization link (260 px PNG QR data URI), scan with Feishu, confirm. The worker stores the secret only in the OS keychain, adds the scanner's `open_id` to DM and group-sender allowlists, and connects. `addons.preset = false` requests exactly:

- scopes (9): `im:message`, `im:message:send_as_bot`, `im:message.p2p_msg:readonly`, `im:message.group_at_msg:readonly`, `im:message.reactions:write_only`, `im:chat:readonly`, `im:chat.members:read`, `im:resource`, `cardkit:card:write`
- events: `im.message.receive_v1`, `im.message.recalled_v1` (reuses `im:message`)
- callback: `card.action.trigger` (zero new OAuth scope)

**Never pre-requested**: `im:message.group_msg` and `im:message.urgent`. Existing apps can generate v1.0 B3 upgrade links from Access & security: `standard` (existing 9 scopes + events/callback), `group-history` (`im:message.group_msg`, `im:chat:readonly`, `im:chat.members:read`), `urgent` (`im:message.urgent`). Only official `https://open.feishu.cn` / `https://open.larksuite.com` `/page/launcher` URLs with strictly validated `clientID`/`addons` query parameters are generated/opened after confirmation.

Existing apps without `card.action.trigger`: subscribe the callback and publish a new version, or re-run QR authorization; otherwise quote the tracked v0.9+ decision card or DM `/answer`. The event subscription type, callback URL and Encrypt Key cannot be set via `addons`; choose long-connection mode manually.

### B. Manual setup

Create a Custom App at [Feishu Open Platform](https://open.feishu.cn/app), enable Bot capability, add the required scopes above (minimum: `im:message:send_as_bot`, `im:message.p2p_msg:readonly`, `im:message.group_at_msg:readonly`; add `cardkit:card:write` for streaming, `im:chat:readonly` + `im:chat.members:read` for names, `im:message.reactions:write_only` for OnIt), subscribe `im.message.receive_v1` and optionally `im.message.recalled_v1` with **long-connection** mode, publish a version, then add the bot to a group or DM it. Only one long-connection consumer may use a Feishu app.

## Configuration

| Field | Description |
| --- | --- |
| App ID / App Secret | App ID in plugin storage; App Secret only in OS keychain (`secret.set`/`secret.clear`; never echoed) |
| DM allowlist / group switch + chat allowlist / group sender allowlist | Default deny; strict group senders (empty = nobody in groups can drive) |
| Group reply mode | `in-place` (default) or `owner-dm` (private reply + jump-back AppLink, fail closed without `ou_` open_id) |
| `replyCardMode` / `streamingReplyEnabled` / `replyCardMetaFooter` | `smart` / `compact` / `expanded` / `classic`; CardKit streaming default on; minimal footer default off |
| `needsYouHoldWhenActive` | Default `false` (opt-in); when enabled, holds decision cards while desktop is active; probe unavailable/unknown sends immediately; disabling flushes held cards |
| `needsYouIdleMinutes` | 1–60, default 5; idle minutes before releasing held cards (only when hold is on) |
| `needsYouHoldMaxMinutes` | 1–240, default 10; max hold, force-sends even if still active |
| `needsYouUrgentMode` | `off` (default) / `on-timeout` / `always`; at most one `urgent_app` per round, never retried, graceful per-connection degradation when scope is missing; never re-sends an answer |
| `needsYouUrgentAfterMinutes` | 1–120, default 10; only used in `on-timeout` |
| `groupReadOnlyAllowlist` | One `oc_<chatId>=<ou_openId>` per line (commas are not separators), deduped and capped at 500; read-only tier is **bridge-layer isolation, not an Orca Agent tool sandbox**; full-trust senders win; read-only members need not be in the group sender allowlist, while the same account in that allowlist is full-trust; requires direct @, not `owner-dm` |
| `groupThreadSticky` | Default off; requires group enabled + topic isolation + `groupThreadMode`; full-trust senders only, existing bound topic only |
| `groupRecentContextMessages` / `groupContextMode` / per-group overrides | Default 0 (off); optional `im:message.group_msg`; `incremental` (default) vs `window`; super-max 50; skipped in topic mode |
| `/stop` & `/usage` | Zero-token; `/stop` preempts queue with sender/owner authorization; `/usage` strict memory-only counters, zero disk scan; read-only visitors refused |
| `docReadingEnabled` | Default on; plain-text-only `docx`/`wiki`/`docs` reading with untrusted boundary and safe degradation; read-only visitors skip |
| Async wait copy/title, `asyncPushEnabled`, reply wait | Custom per-location wait notices, title `default`/`custom ({bot})`/`hidden`, async push default on, wait 1–60 min default 2 |

If `secrets.protection` is `unavailable`, saving secrets is refused; there is no plaintext fallback.

## v1.0.0 behavior details

### A1/A2/A3 — Needs-you hold, urgent, multi-select

- **A1**: once enabled (default off), desktop presence is probed read-only (macOS `ioreg`, Windows fixed PowerShell (`GetLastInputInfo` / `OpenInputDesktop`)), cached 15 s, no user input. Active desktop holds cards in a bounded in-memory table; idle threshold releases them; max hold force-sends even if continuously active; concurrent scan/flush cannot double-send. Unknown/unavailable never blocks delivery. `/items` manual queries are unaffected.
- **A2**: `off` by default. `on-timeout` checks after the threshold that the round is still pending and unanswered; `always` sends immediately. Missing `im:message.urgent` scope or endpoint errors cache unavailability per connection and log once. Scope is never pre-requested by QR onboarding.
- **A3**: when the question is marked multiSelect (at least one option), it renders as a Card 2.0 form (`fb_ask_submit` + `fb_opt_N`) with up to 6 options; options beyond 6 are truncated with the fixed Chinese card notice "还有 N 个选项，未在卡片中显示。" (English rendering: "N more options not shown on the card"). Callbacks are re-validated (DM allowlist, profile, Bot, registry item/ask), re-resolved via `orca bot item show`, empty selections rejected, and the clicked card shows a receipt in place in ~2.2 s (Card 2.0 with fallback). Callback class order is fixed: self-check → stop → open item → multi form → single answer; conflicting payloads cannot bypass authorization. Cards with a form or folded context note that clicking 在 Orca 中打开 refreshes the card and resets unsubmitted checkboxes and the context fold, because Feishu's `card.action.trigger` sends `form_value` only on form submit and carries neither form drafts on non-submit buttons nor fold state.

### Replying to Orca group items and opening a decision

Use an option button, quote the card with a text reply, or send `/answer <number> <text>` in an authorized Feishu DM. All three reply paths re-check the current question and Bot ownership. Direct items keep the green reply receipt. Orca restricts external senders from addressing group seats. For group items, the bridge starts a new private chat with the owning bot and asks it to verify the pending question and relay the answer to its own seat. This costs an extra bot run. The blue **已转交** receipt confirms dispatch to that bot. Check the original group item for the outcome. Following Orca's actual routing, the relay is handled by the group while its seat still takes mail; once that group chat is closed or unreachable, `--item` delivers the message to the owning bot's **Home Chat** instead. The blue receipt and relay instructions state that destination honestly (and say it is already unreachable when `orca bot item show` reports `chat.gone`), instead of claiming the group is waiting. Repeating an answer for the same question round within a 60-second cool-down returns a retry hint; after the cool-down, while the item is still `needs_you` with the same `askEventId`, `/answer`, a quoted card reply or a button may relay again. "Relayed" is separate from "answered" and never permanently suppresses the round's timeout urgent reminder (still at most one per sent card). The blue receipt keeps **在 Orca 中打开** with the same permission, Bot ID, nonce-refresh and concurrency guards as a pending card. Feishu group chats cannot answer decisions.

Answer buttons carry only `{kind, profileId, botName, itemNumber, askEventId, optionIndex}` in `value`; the server re-reads the real options with `orca bot item show` and checks the operator's `open_id` against this app's DM allowlist, the pending state and the configured Bot. Open buttons carry `{kind, nonce, itemNumber, askEventId, profileId}`; the destination comes only from the local card record, contains no URL, does not consume the reply and does not re-run `orca bot item show`. Blue relay receipts keep the open button and their tracked record.

On a pending card, **在 Orca 中打开** asks the computer running the bridge to try to open the item and leaves the question unanswered. It requires `itemCardsEnabled`, a subscription to `card.action.trigger`, an explicitly allowed DM operator, a card still tracked by this app, a Bot still in the current configuration, and a valid `botId` in the local card record. An unauthorized operator gets 「无权打开此事项」; a stale or mismatched card gets 「卡片已失效或与应用不匹配」; only an invalid Bot ID or a failed launch points to searching by item number under Orca → Bots → Items. The button does not launch Orca on the phone. The open path has only been manually tested by the contributor on macOS; Windows and Linux have not been verified on real machines. Existing cards do not gain the button retroactively. A successful, failed or timed-out open, or an invalid Bot ID, returns a refreshed card with a new nonce so the button can be retried (unauthorized or stale cards do not refresh); the refresh rotates only the open button's nonce and keeps every answer button's callback value identical. Feishu's `card.action.trigger` sends `form_value` only when a form is submitted; a non-submit button such as the open action does not carry draft form values, and collapsed-panel state is not part of the callback either. The refresh therefore resets unchecked multi-select boxes to unchecked and the context fold to collapsed; cards with a multi-select form or a folded context say so explicitly. The bridge keeps the rendered card only in memory to refresh the open button (blue receipts keep an in-memory record too). After a restart, the Feishu SDK may suppress repeat opens on older cards, and a card without `render` cannot refresh its nonce.

### A4 — `/stop` and `/usage`

`/stop` is handled before enqueueing so it preempts a long running turn; it cancels running, queued and async-watch tasks in the session that the caller may stop (original trigger sender or explicit DM allowlist owner), never another member's or a read-only member's task, and replies with a count. `orca_turn_stop` card buttons use the same server-side auth. `/usage` formats counters assembled purely from in-memory metrics (today messages, bindings, foreground/async/recovered, recent done/failed, avg/P50 duration); it never reads files, SQLite or external metrics. Read-only visitors are refused both without side effects.

### B1 — Read-only group members (bridge-layer hard isolation, NOT an Agent tool sandbox)

> **Explicit boundary**: read-only group membership is a **bridge-layer hard isolation plus a `[FEISHU_READ_ONLY_GROUP_MEMBER]` declaration**, **not an Orca Agent tool sandbox**. The bridge refuses capabilities beyond plain-text Q&A, but the Agent still runs under Orca's own permission model; do not treat this as an OS- or tool-level sandbox.

- Config entries `oc_<chatId>=<ou_openId>` (non-whitespace, no `=` and no `,`; one pair per line, commas are not separators; deduped, max 500). Applies only when group chat is enabled, the chat is allowlisted, the message directly @-mentions the bot, and group reply mode is not `owner-dm`. A sender also in the full `groupSenderAllowlist` stays full-access (full trust wins).
- Allowed: ordinary plain-text Q&A and bare `/help` only. Read-only turns use an isolated mapping namespace (`ro` suffix), never share/pollute full-trust mappings. A known `/<BotName>` prefix never switches bots; it strips the prefix and targets the primary bot. Replies are always in-place pure text in the group (never DM/AppLink even if config switches to `owner-dm`).
- Refused/stripped by the bridge: `/stop`, `/usage`, `/new`, `/bots`, `/items`, `/answer`, `/pair`, `/status` and any other slash control token → fixed notice "该指令在只读群成员模式下不可用，仅支持普通问答与 /help。"; references/merge-forward not expanded; group history not read; cloud docs not read; inbound image/file attachments not downloaded; outbound local image/file markers stripped; no `OnIt`, no progress card, no streaming CardKit, no decision cards; no sticky non-mention continuation; async-watch pushes apply the same read-only stripping.
- Handoff body starts with: `[FEISHU_READ_ONLY_GROUP_MEMBER] 本条消息来自只读群成员（非 Owner）。请只做纯文字只读问答：不要修改文件、不要执行写操作或控制命令、不要读取或引用任何外部或本地资源，也不要向对方承诺文件、图片或其他本地资源。`
- Policy is rechecked before queued/foreground turns and before async pushes; removal from lists, disabling the group or switching to `owner-dm` silently invalidates pending read-only work.

### B2 — Sticky topic binding

`groupThreadSticky` (default off) works only when group chat is enabled, the chat is allowlisted, topic isolation (`groupThreadMode`) is on, and a full-trust sender (in `groupSenderAllowlist`, not read-only) sends an ordinary un-mentioned message in a topic that already has a binding. The plugin reuses that topic's bound Bot and Orca session. Read-only members, main-timeline messages, unknown/unbound topics, `@all`, or bindings to unavailable Bots are dropped silently (no new chat, no notice). The per-connection topic table is bounded (≤300); `/new`, panel reset/rebind and reconnect clear relevant entries; the first message must still directly @ the bot to establish the binding; eligibility is rechecked before running the turn.

### B3/B4/B5 — Upgrade links, round-trip self-check, discovered groups

- **B3**: upgrade URL only `https://open.feishu.cn` / `https://open.larksuite.com` exact `/page/launcher` with ordered `clientID` and `addons` query values strictly validated; generated links can be copied or opened via `openExternal` only after user confirmation, never arbitrary https.
- **B4**: sends a one-time Card 2.0 self-check card to the app's explicit `ou_` DM owner; only a click from that owner and current profile/probe confirms; TTL and bounded cleanup in memory only; disconnect/delete clears state; failures are sanitized.
- **B5**: refused direct @-mentions from non-allowlisted groups record bounded, throttled metadata (group id/name only, never message text) shown in Access & security; owner can add to group allowlist or dismiss; saving allowlist/importing backup/deleting app cleans entries; never auto-authorizes.

## Long tasks, recall, cloud docs

- Final delivery requires an assistant reply after the current handoff and a settled Orca turn (current state `done`; `idle` and `completed` are legacy-host compatibility names). While the turn is in a current unfinished state (`working`, `blocked` or `waiting`) or a legacy `running` state, or its state is unknown, the bridge keeps watching even if the same text appears in consecutive polls or the transcript shows intermediate replies. A failed turn (state `error`/`failed`, or an unknown state with a `kind: 'error'` entry after the handoff) ends the watch early and sends a sanitized failure notice, with two exceptions: when an assistant reply already exists after the handoff, it is pushed as a reply even if the state is `error`/`failed` and no failure notice is sent; when the state is `done`, `idle` or `completed` but there is no assistant reply after the handoff and a `kind: 'error'` entry exists, it is treated as failed and sends a failure notice. If the Orca chat is closed or unreachable during the watch, it ends early and sends a closed notice instead of waiting 30 minutes. When the state is unknown and there is no error entry, the watch waits until its 30-minute TTL expires, then pushes nothing (including any pending progress text).

- Async watch: default on, 20 entries per app, 30-minute TTL, 10 s polling; re-checks current access policy before push, honours location-specific wait copy and reply titles; persisted open-run metadata (no message body/previews) recovers unexpired watches after restart behind four gates (TTL, async push, policy, delivered/recalled idempotency) with four terminal classes.
- Recall: `im.message.recalled_v1` cancels queued/in-flight/async work in the current process for that exact message id; `RecallRegistry` is memory-only (256 ids, 10 min); queued/recalled before `/new` skips reset; already-sent messages/cards are not retracted; the round's progress card ends with gentler `💬 reply` / `cancelled` wording (decision cards do not use this path; E1).
- Cloud docs: only `https://` `feishu.cn` / `larksuite.com` `/docx/` `/wiki/` `/docs/` links, max 3; only `docx.v1.document.rawContent` and `wiki.v2.space.getNode` (wiki must be docx); 8 s per call, 12 s total, 12000 chars/doc, 20000 chars total; plain text only, no embedded image/attachment download, no new scopes; wrapped in `<<<FEISHU_DOC …>` boundary; safe notice on failure without blocking.

## Security model

- Every allowed Feishu user drives your selected Orca Bot under your local Orca identity. Only allow trusted people/groups.
- Default deny DM/group/strict group senders; multi-Bot routing only drives checked local Bots; `/pair` only widens the DM allowlist and also allows item-card viewing/answering when item cards are enabled.
- **B1 read-only layer is bridge-layer isolation, not an Orca Agent tool sandbox** (see full boundary above). Full-trust senders win; read-only members need direct @ and are refused in `owner-dm`.
- References, group history and cloud docs are untrusted data inside explicit boundaries with forged-boundary neutralization; no raw `open_id` in references or group history; group topic mode skips whole-group history.
- Panel has no external URLs/CDN/fonts/images; dist static scan must show zero network primitives; avatar only validated data URIs and strict SSRF guard in worker; logs redacted at creation, memory-only bounded rings; metrics/task metadata never include message text or credentials.
- Only `secrets:own` + `storage:own`; App Secret only in OS keychain; TLS verification always on with system CA merged; no telemetry; no files outside plugin storage/secrets and bounded temp media root.
- B3 opens only validated official launcher URLs; B4/B5 data are memory/metadata bounded and sanitized.

## Known limitations

- Text, images, bounded text/code/log files and merge-forward only; other types fail closed. Group history off by default, skipped in topic mode, bounded 50 and self-card window can miss old own cards.
- Read-only layer is not an Agent tool sandbox; needs direct @ every turn; disabled in `owner-dm`; allowlist caps at 500 and ignores excess entries.
- Presence hold is off by default (opt-in); when enabled, the probe relies on macOS `ioreg` / fixed Windows PowerShell (`GetLastInputInfo` / `OpenInputDesktop`) with 15 s cache; unknown sends immediately; max hold forces delivery.
- Urgent defaults off, at most once per round, no retry, requires manual `im:message.urgent` upgrade; missing scope degrades silently.
- Sticky topics work only for full-trust senders in already-bound topics; cache is memory-only and re-established after reset/reconnect.
- Upgrade links only open official launcher pages; final grants are confirmed by the owner in Feishu. Self-check requires explicit `ou_` DM owner and callback subscription. Discovered groups only provide metadata.
- Mapping/switch/busy serialization is per worker process, not cross-process transactions.
- Reply timeout default 2 min (1–60 configurable); same conversation has at most one in-flight handoff; reply detection requires a settled Orca turn (current state `done`; legacy `idle`/`completed`) and an assistant reply after this handoff, while `working`, `blocked`, `waiting` (legacy `running`) or unknown states keep waiting; new-chat discovery never guesses a sole new chat.
- Builds are not minified (esbuild `minify: false`); source remains readable under `src/`.

## Build and test

```sh
npm install          # only when changing source or rebuilding
npm run build        # esbuild -> dist/main.mjs + dist/panel.{html,js,css}
npm test             # = npm run build && orca plugin test .
npm run test:ci      # host-free tests (CI)
npx tsc --noEmit
npm run lint
orca plugin validate .
orca plugin check .
npm audit --omit=dev --audit-level=high
```

- Committed outputs: `dist/main.mjs` 7,366,593 bytes (~7.03 MiB), `dist/panel.js` 458,194 bytes (~447 KB), `dist/panel.css` 53,652 bytes (~52 KB), `dist/panel.html` 451 bytes. Rebuild and `git diff --exit-code -- dist/` must pass.
- Six screenshots: 998,118 bytes total (~0.95 MiB), each 1440×960 RGB PNG and ≤253,372 bytes.
- Local results on this branch: `npm test` 1332 tests (1329 pass, 3 skipped, 0 fail, 50 files); `npm run test:ci` 1106 tests (1103 pass, 3 skipped, 0 fail, 49 files).
- CDP self-test (out-of-repo harness against real `dist/panel.*`, synthetic data): 12/12 matrix (light/dark × zh/en × 1440×960, 390×844, 520×800), 60/60 tab checks, 22/22 interaction assertions, browserErrors=0, resourceFailures=0, externalRequests=0, 13 evidence screenshots.
- No harness, mockup, temp evidence or real credentials are committed; icon/cover binaries are unchanged from the prior baseline.

## Manual end-to-end checklist (requires your Feishu credentials)

Validate/load the plugin, save credentials, connect, DM from an allowed user, verify denial + panel refusal audit, group @-mention and strict group-sender behavior, OnIt toggle, main-tab entry, `/status` `/new`, multi-Bot routing, quoted/forwarded references, `owner-dm`, 4000-char chunking, reconnect/restart, uninstall cleanup, async push + policy recheck, decision card button/quote/`/answer` + callback subscription, zero-token commands, file transfer, `/pair`, session bindings, group history opt-in + incremental mode, wide/narrow console+theme+i18n, avatar refresh, overview/logs, cloud docs, recall, async wait copy/title, then v1.0 checks:

1. **A1**: enable hold (off by default; idle 5, max 10), create a `Needs you` item while active → card held; receives after idle threshold or max hold; disable flushes immediately; probe unavailable sends immediately; `/items` unaffected.
2. **A2**: test `off` / `on-timeout` / `always`; remove `im:message.urgent` → card still arrives, one degradation log, no retry, no duplicate answer; default QR has no urgent scope.
3. **A3**: multi-option item shows form; empty selection rejected; valid submit shows a receipt in ~2.2 s; repeat/expired/stranger/wrong bot rejected; server rechecks real options; tick options or expand the folded context, click 在 Orca 中打开, and confirm the refreshed card resets them and shows the reset note.
4. **A4**: `/stop` preempts queued/running tasks for original sender/owner only; replies count; `/usage` returns memory-only counters/timings; read-only attempts refused.
5. **B1**: add `oc_<chat>=<ou_>` and have that member directly @bot → pure-text reply with `[FEISHU_READ_ONLY_GROUP_MEMBER]`; `/help` works; other slash commands refused; `/BotName x` does not switch bots; docs/references/inbound media/outbound local markers stripped; no reaction/progress/streaming/decision card; `owner-dm` disables; adding to group sender allowlist makes them full; UI/docs state it is not an Agent tool sandbox.
6. **B2**: enable group + topic isolation + `groupThreadSticky`; full-trust sender @s bot in a topic, then replies without @ → same session; unbound topic/main timeline/read-only/`@all` do nothing; `/new`/reset/reconnect require @ again.
7. **B3/B4/B5**: generate/copy/open the three upgrade presets → only official launcher host/path; confirm self-check card from owner → passed, non-owner/wrong profile/expired rejected and state cleared on disconnect/delete; refused @ group records metadata only, dismiss/add cleans it.
8. **Decision cards**: create a `Needs you` item with an explicit `ou_` account in the DM allowlist → a decision card arrives in DM within 20 seconds; test the option button, quoted-card reply and `/answer <number> <text>` paths — direct items show the green **已回复** receipt and cannot be answered twice. With a group item, verify **在 Orca 中打开** opens the right item without consuming the reply, then quote-reply the card and check the blue **已转交** receipt and what the original group chat receives (or the Bot's Home Chat if the original chat is unreachable, as the blue receipt states); a repeat `/answer` within 60 seconds returns a retry hint, the same `needs_you` round can relay again after the cool-down, and the blue receipt's **在 Orca 中打开** button works and rotates its nonce. A `*` wildcard must not push cards; `/items` and `/answer` in group chats must be refused.

## Troubleshooting

- "orca command not found": put `orca` on PATH or set `ORCA_CLI_COMMAND`.
- `no_active_sender_terminal`: keep `--from plugin:feishu-bridge`.
- Connection errors: check app credentials, published version, bot capability, `im.message.receive_v1` long connection.
- No group replies: check group enable, `chat_id` allowlist, bot membership, direct @bot, strict group-sender allowlist (empty = nobody), and whether the sender is read-only.
- No new chat id: verify Bot name and check `orca plugin logs local.feishu-bridge`.
- Duplicate messages: only one long-connection consumer per Feishu app.

## Uninstall

Disabling/uninstalling in Orca deletes the plugin's own storage and secrets (mappings, refused sources, App Secret). The Feishu app and Orca Bots are unaffected.
