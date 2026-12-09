# Community listing materials — 0.4.0

Status of the visual assets the community listing needs. The icon and cover are
original works committed in `assets/`; screenshots remain pending because they
must come from a real, de-identified Orca + Feishu run.

## What's new in 0.4.0

- **Async push after timeout**: a bounded in-memory watch (20 per app, 30-minute
  TTL, 10-second polling) pushes the late answer back to the original chat with
  a `📬 异步回推` prefix, after re-checking the current allowlists. Controlled by
  the new default-on 「超时后自动异步回推」 switch.
- **Needs you decision cards**: default-on 20-second item polling for this
  app's configured bots, delivered only to explicit `ou_` DM allowlist entries
  (max 3; `*` never pushes). Buttons, quoted card replies and `/answer` all
  close the loop through the same server-side validation; answered cards turn
  green in place.
- **Zero-token built-ins**: bare `/help`, `/bots`, `/items [Bot]` and
  `/answer <编号> <内容>` answer from local state without starting a bot turn;
  `/items` and `/answer` are private-chat only.
- **No permission change**: still exactly `secrets:own` + `storage:own`, no
  Webhook / HTTP inbound / MCP, no TLS-verification relaxation, zero telemetry.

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
- [ ] Capture scenes 1–6 at 1280 × 800 or larger from a real Orca + Feishu setup.
- [ ] Review redactions before publishing.
- [ ] Add the screenshots to `orca-plugin.json` only after review.
