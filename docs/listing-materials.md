# Community listing materials — 0.5.0

Status of the visual assets the community listing needs. The icon and cover are
original works committed in `assets/`; screenshots remain pending because they
must come from a real, de-identified Orca + Feishu run.

## What's new in 0.5.0

- **Image transfer both ways**: with 「传输图片」 enabled, inbound images are
  downloaded to a private temporary directory and their local paths are passed
  to the agent; local images in a bot reply are uploaded back to Feishu. Long
  chat screenshots are sliced by pixel height (about 1400 px per slice, with a
  100 px overlap and at most 6 slices).
- **Card 2.0 replies**: final answers render as Feishu Card 2.0 with four
  reading modes — 智能折叠（推荐）/ 精简首屏 / 正文展开 / 经典气泡 — selected in
  the panel's new 「消息与交互」 section. Long answers keep the conclusion and
  first highlight block on the first screen and fold the rest into a
  collapsible panel. Tenants without Card 2.0 fall back to chunked Markdown,
  then plain text, without duplicating content.
- **Card 2.0 decision cards**: `Needs you` cards keep the prompt and buttons
  outside the fold and collapse long context; the answered card turns green in
  place, with a legacy Card 1.0 fallback for older tenants.
- **Multi-app, chat picker and thread isolation**: several apps run side by
  side, the chat picker starts a conversation without typing an ID, and group
  topic threads no longer leak context into each other.
- **Security hardening**: random per-process media roots, symlink/permission
  checks on download paths, nested/self-closing `<at>` scrubbing, and bounded
  card sizes (24 KB JSON, 4 tables per card, 3800 characters per element).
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
| Screenshot 7 | at least 1280 × 800 | **Pending** — Card 2.0 long reply with the folded remainder expanded |
| Screenshot 8 | at least 1280 × 800 | **Pending** — image transfer (inbound screenshot and/or outbound image reply) |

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
- [ ] Capture scenes 1–8 at 1280 × 800 or larger from a real Orca + Feishu setup.
- [ ] Review redactions before publishing.
- [ ] Add the screenshots to `orca-plugin.json` only after review.
