# Feishu Bridge 1.0.0 Release Notes (draft)

> Status: **Pending / draft** — no tag, no Release, PR not merged. Based on `main @ cd510ab35685c9ce3137498a762396f947b3a4a2`, integrating v1.0.0 Phase 1 PR #45 (A1–A4), PR #46 (B1–B5) and Phase 2 PR C (bilingual console integration, CDP self-test, 6 store screenshots and release prep). Zero new host capabilities (`secrets:own` + `storage:own` only), zero new npm dependencies, zero new pre-requested OAuth scopes, zero telemetry, fully backward compatible.

## Highlights

### A1 — Needs-you presence hold
- New optional config: `needsYouHoldWhenActive` (default off, opt-in), `needsYouIdleMinutes` (1–60, default 5), `needsYouHoldMaxMinutes` (1–240, default 10).
- Once enabled (default off), while the desktop is active pending `Needs you` decision cards enter a bounded in-memory hold table and are released once idle reaches the threshold; when disabled, cards are sent directly. macOS uses read-only `ioreg`; Windows uses fixed read-only PowerShell (`GetLastInputInfo` / `OpenInputDesktop`); results are cached 15 s and no user input is executed.
- Probe unavailable, failed or unknown sends **immediately**; reaching max hold force-sends even if continuously active; concurrent scan/flush and release never double-send; disabling, disconnecting or deleting clears holds and skips invalid/answered/non-owned cards. Manual `/items` queries are unaffected.

### A2 — In-app urgent
- New `needsYouUrgentMode` (`off` default / `on-timeout` / `always`) and `needsYouUrgentAfterMinutes` (1–120, default 10).
- Only calls Feishu `urgent_app`; at most once per sent card per round and **never retried**; skipped if already answered or no longer pending.
- Missing `im:message.urgent` scope or endpoint failure degrades per connection with one log entry and never blocks card delivery or answers. `TENANT_SCOPES` stays at 9 entries and never pre-requests `im:message.urgent`.

### A3 — Multi-select decision cards
- A Card 2.0 decision card renders a multi-select form (`fb_ask_submit` + `fb_opt_0..N`) when the question is marked multiSelect and has at least one option, showing up to 6 options; options beyond 6 are truncated with the fixed Chinese card notice "还有 N 个选项，未在卡片中显示。" (English rendering: "N more options not shown on the card"), retaining Card 2.0 → Card 1.0 fallback.
- Submission checks operator DM allowlist, app and Bot ownership, item and card registry, then re-runs `orca bot item show` server-side to resolve real options and write back selected labels; empty selection rejected; valid submit turns the clicked card green in place in ~2.2 s (timed-out callbacks still update the clicked card in the background).
- Callback classes run in fixed order: self-check → stop → multi form → single answer; conflicting payloads cannot bypass authorization.

### A4 — Task stop, `/stop` and `/usage`
- Running progress/streaming cards include a stop button (`orca_turn_stop`) with trigger-sender authorization; explicit user stop shows "⏹ stopped", while timeout/failure/degrade/recall use gentler non-stop wording.
- `/stop` zero-token preempts the per-session queue and cancels running, queued and async-watch tasks the caller may stop (original trigger sender or explicit DM allowlist owner); never cancels another member's or a read-only member's task.
- `/usage` reports memory-only counters (today messages, active bindings, foreground/async/recovered tasks, recent done/failed, average/P50 durations); **never reads disk databases, external directories or real usage files**; read-only visitors refused.
- `/help` lists `/stop` and `/usage`.

### B1 — Read-only group member layer (bridge-layer hard isolation, NOT an Agent tool sandbox)
- New `groupReadOnlyAllowlist` (one `oc_<chatId>=<ou_openId>` per line, commas are not separators; deduped, capped at 500).
- **Explicit boundary**: this is a **bridge-layer hard isolation plus a `[FEISHU_READ_ONLY_GROUP_MEMBER]` declaration, NOT an Orca Agent tool sandbox**. The bridge refuses capabilities beyond plain text, but the Agent still runs under Orca's own permission model.
- Applies only to read-only members in allowlisted groups who directly @-mention the bot, and never in `owner-dm` mode; a sender also in the full group sender allowlist remains full-access (**full trust takes precedence**).
- Read-only members may only do plain-text Q&A and `/help`; they use an isolated `ro` mapping namespace; `/<BotName>` never switches bots (prefix stripped, primary bot targeted); replies are always in-place pure text in the group, never DM/AppLink.
- Refused/stripped by the bridge: `/stop`, `/usage`, `/new`, `/bots`, `/items`, `/answer`, `/pair`, `/status` and any other slash control token; no reference/forward expansion, no group history, no cloud docs, no inbound image/file download, outbound local image/file markers stripped, no `OnIt`, no progress/streaming/decision cards, no sticky non-mention continuation; async pushes follow the same read-only rules.
- Handoff bodies start with the fixed `[FEISHU_READ_ONLY_GROUP_MEMBER]` plain-text-only declaration; policy is rechecked before queued/foreground turns and async pushes.
- Both the zh/en Access & security tab and README/release docs state this boundary explicitly, not buried in English code comments.

### B2 — Sticky topic binding
- New `groupThreadSticky` (default off): only when group chat is enabled, the group is allowlisted, topic isolation `groupThreadMode` is on, and a full-trust sender (not read-only) sends an ordinary un-mentioned message in a topic that already has a binding. Reuses that topic's bound Bot and session.
- Read-only members, main-timeline messages, unknown/unbound topics, `@all`, and unavailable Bot bindings are dropped silently without creating a session or notice; the topic table is bounded per connection (≤300); `/new`, panel reset/rebind and reconnect clear relevant entries; the first message must still directly @ the bot.

### B3 upgrade links / B4 round-trip self-check / B5 discovered groups
- **B3**: `app.upgradeUrl` builds existing-app permission upgrade links for `standard` / `group-history` / `urgent`. `standard` uses the existing 9 scopes + events/callback; `group-history` requests `im:message.group_msg` + `im:chat:readonly` + `im:chat.members:read`; `urgent` requests `im:message.urgent`. Only `https://open.feishu.cn` / `https://open.larksuite.com` exact `/page/launcher` URLs with strictly validated ordered `clientID`/`addons` parameters are generated; copy or confirmed `openExternal` only, never arbitrary https.
- **B4**: `probe.send` sends a one-time Card 2.0 self-check card (`orca_self_check`) to the app's explicit `ou_` DM owner; only that owner click confirms in place; non-allowlisted, wrong app, expired, missing explicit owner and send failures return sanitized errors; state is bounded in memory and cleared on disconnect/delete.
- **B5**: refused direct @-mention groups record bounded, throttled metadata (group id/name only, no message text); the panel can dismiss or add to allowlist; saving allowlist/importing backup/deleting app cleans entries; never auto-authorizes or triggers a bot turn.

### Console integration, follow-ups and release prep
- **Bilingual 5-tab console**: Overview adds the v1.0 capability card, `/stop` `/usage` recent tasks and cancelled state; Routing adds the Needs-you / urgent / task-control card, sticky switch and disabled hints; Access & security adds read-only member textarea + boundary alert, discovered groups, self-check and upgrade link cards; zh/en key and placeholder parity verified.
- **E1 recall wording**: when the source message is recalled, that round's progress card uses `ProgressCards.cancel` to end with grey "💬 reply" + "cancelled", distinct from `/stop` / stop button "⏹ stopped"; decision cards do not use this path. Owner authorization and idempotency are kept.
- **E2 hold pruning**: `pruneUnseenPresenceHolds` now also checks `owningConfiguredBot`, retaining a hold only when the item is still `needs_you`, ask identity matches and a configured bot owns it, preventing stale holds on transferred/expired items.
- **E3 callback-order tests**: worker tests cover fixed class order (self-check, stop, multi form, single answer), auth first and conflicting payloads.
- **Version and docs**: `package.json`, `package-lock.json` (version fields only) and `orca-plugin.json` bumped to `1.0.0`; 6 store screenshots refreshed (1440×960 RGB PNG, 998,118 bytes total); added `README.en.md`, `CHANGELOG.md`, `docs/release-notes-1.0.0.en.md`; updated `README.md`, `docs/listing-materials.md` and manifest screenshot metadata. **Release notes stay draft/pending; no tag or Release created.**

## Permissions, security and red lines

- **Host capabilities**: `orca-plugin.json` still declares only `secrets:own` + `storage:own`; no workspace/agent/notification permission.
- **OAuth scopes**: `TENANT_SCOPES` in `src/qr.ts` stays exactly 9; events are `im.message.receive_v1` + `im.message.recalled_v1`; callback is `card.action.trigger`; default QR onboarding never includes `im:message.group_msg` or `im:message.urgent` — only B3 upgrade links add them after owner confirmation.
- **Zero new deps/telemetry**: `package-lock.json` changes version fields only; zero telemetry; static scan of `dist/panel.{html,css,js}` for `https?://`, `fetch(`, `WebSocket`, `EventSource`, `XMLHttpRequest`, `sendBeacon` yields 0 matches; `assets/icon.png` and `assets/cover.webp` binaries unchanged.
- **B1 boundary**: bridge-layer hard isolation, not an Orca Agent tool sandbox.
- **B3 external links**: official launcher URLs only, strictly validated, never arbitrary https.
- **Test/evidence isolation**: tests and CDP use temp dirs, in-memory mocks and an out-of-repo synthetic harness only; never connect real plugin storage/credentials/tenants or make external requests; harness, evidence and temp reports are not committed.

## Upgrade notes

- Upgrade directly; older configs normalize missing v1.0 fields to defaults (hold off (default), idle 5, max 10, urgent `off`, urgent delay 10, empty read-only list, sticky off). Existing config, secrets, bindings and backups remain compatible.
- Use the B3 upgrade link on Access & security to manually confirm group history or in-app urgent scopes; default QR never pre-requests them.
- Legacy apps without `card.action.trigger` still answer via quoted decision-card text or DM `/answer`; use B4 self-check to verify callback reachability.
- Read-only group members must directly @ the bot each turn and do not apply in `owner-dm` mode; the same account in the group sender allowlist is full-access.

## Verification summary (local)

- **Build/type**: `npm run build` passed (`dist/main.mjs` 7,318,180 bytes, `dist/panel.js` 449,870, `dist/panel.css` 53,652, `dist/panel.html` 451); `orca plugin types .`, `npx tsc --noEmit`, `npm run lint`, `orca plugin validate .`, `orca plugin check .` passed; `git diff --exit-code -- dist/` passes after final committed build; `npm audit --omit=dev --audit-level=high` has no high/critical alerts (one pre-existing moderate transitive `axios` advisory; no new dependencies).
- **Tests**: `npm test` 1246 tests — 1243 pass, 3 skipped, 0 fail (49 files); `npm run test:ci` 1049 tests — 1046 pass, 3 skipped, 0 fail.
- **Static checks**: zero network literals in `dist/panel.{html,css,js}`; manifest capabilities exactly 2; `TENANT_SCOPES` exactly 9; no dependency diff in `package-lock.json`; icon/cover unchanged.
- **CDP self-test** (out-of-repo harness serving real `dist/panel.*` with synthetic `window.orca` data, headless Chrome): matrix 12/12, tab checks 60/60, interaction assertions 22/22, browserErrors=0, resourceFailures=0, externalRequests=0, 13 evidence screenshots; covers no horizontal overflow, real mouse-wheel scroll to bottom, narrow sticky single-row top bar, A1/A2 and B2 control saves/disabled states, B3 generate/copy/open safe URL, B4 pending→passed, B5 add/dismiss, read-only draft save and second disabled-app empty states.
- **Store screenshots**: six 1440×960 RGB PNGs, largest 253,372 bytes, total 998,118 bytes (≤8 MB); overview/routing/logs × light/dark rendered from the real built panel with synthetic data. Routing renders at 2000×1333 CSS + DPR 0.72 to fit all A1/A2 and B2 group controls in 1440×960.
- **Remote checks and release**: after pushing the branch and opening the PR, all 7/7 remote checks must pass with CodeQL open alerts 0 before merge; these notes stay draft/pending — no merge, tag, Release or push to main is performed here.

## Related docs

- `README.md` / `README.en.md`
- `CHANGELOG.md`
- `docs/listing-materials.md`
