# Community listing materials — 0.2.0 prep

Status of the visual assets the community listing needs. Nothing here is
referenced from `orca-plugin.json` yet: the connector entry is handled in a
later phase, after the core Orca PR ships.

## Required assets

| Asset | Requirement | Status |
| --- | --- | --- |
| Plugin icon | 128 × 128 PNG or WEBP | **Missing** — no image file exists in the repo |
| Cover image | 16:10, at least 800 × 500 | **Missing** — no image file exists in the repo |
| Screenshot 1 | at least 1280 × 800 | **Pending** — must be captured from a running app |
| Screenshot 2 | at least 1280 × 800 | **Pending** — must be captured from a running app |
| Screenshot 3 | at least 1280 × 800 | **Pending** — must be captured from a running app |
| Screenshot 4 | at least 1280 × 800 | **Pending** — must be captured from a running app |

## What exists today

There are no tracked image assets (`git ls-files` finds no `.png`, `.webp`,
`.jpg`, `.svg`, `.ico`). The only screenshots are local development captures
under `.orca/shots/`, which `.gitignore` excludes (`.orca/`) and which are
therefore not part of the repository or the listing:

| File | Size | Usable for listing? |
| --- | --- | --- |
| `access.png` | 720 × 932 | No — below 1280 × 800 |
| `app.png` | 720 × 932 | No — below 1280 × 800 |
| `final-settings-720.png` | 720 × 932 | No — below 1280 × 800 |
| `local.feishu-bridge-feishu.png` | 547 × 1052 | No — below 1280 × 800 |
| `owner-view-547.png` | 547 × 1052 | No — below 1280 × 800 |
| `owner-view-fixed-547.png` | 547 × 1052 | No — below 1280 × 800 |
| `qr-card.png` | 720 × 932 | No — below 1280 × 800 |
| `settings-2.png` | 720 × 932 | No — below 1280 × 800 |
| `settings-3.png` | 720 × 932 | No — below 1280 × 800 |
| `settings-360.png` | 360 × 932 | No — below 1280 × 800 |
| `settings-light.png` | 720 × 932 | No — below 1280 × 800 |
| `setup-light.png` | 720 × 932 | No — below 1280 × 800 |

These are useful as composition references but are too small for the listing
and are not tracked, so nothing from this folder can be submitted as-is.

## Suggested screenshot scenes

Real captures only. Each must come from a running Orca with the plugin enabled
and a real Feishu tenant; do not render product screenshots from HTML strings.

| # | Scene | What to show | Preconditions |
| --- | --- | --- | --- |
| 1 | QR onboarding panel | The Feishu panel with a scannable app-authorization QR code and the "scan to authorize" instructions | Real Feishu tenant, QR session open; redact any tenant/app identifiers that are not meant to be public |
| 2 | Status bar | The Orca status bar item showing the plugin state (connected / disconnected) next to a normal workspace | Plugin installed and enabled |
| 3 | Feishu DM exchange | A Feishu direct message to the bot and the bot's Markdown reply visible in the same conversation | A connected bot and a DM allowlisted sender |
| 4 | Group @ mention | A group message that @-mentions the bot, plus the posted reply (and the basic progress card, if progress is enabled) | Group enabled and allowlisted, bot mentioned |

Additional guidance:

- Capture at 1280 × 800 or larger (use a 2× display scale where possible) so the
  final files are not upscaled.
- Keep the Orca window chrome and the Feishu client readable; the scenes above
  are about a working exchange, not about marketing copy.
- Redact real user names, open IDs, tenant keys and message content that is not
  the demo content being shown.

## Checklist

- [ ] Add a 128 × 128 PNG/WEBP icon.
- [ ] Add a 16:10 cover image, at least 800 × 500.
- [ ] Capture scenes 1–4 at 1280 × 800 or larger from a real Orca + Feishu setup.
- [ ] Review redactions before publishing.
- [ ] Only after the assets exist, wire the icon/listing fields into the
      manifest in the connector-entry phase (not this branch).
