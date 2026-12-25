# Vista Villa — Alpine Timber Redesign

Static one-page direct-booking website for **Vista Villa** (Katarino, Razlog, near Bansko), implementing the usability review & Alpine Timber redesign specification.

## Key Highlights

- **Direct bookings only** — No third-party platform links; the date picker loads `/api/availability` (`from`, `to`, `unavailable` dates only — no guest names, stay boundaries, or closure reasons on the public page).
- **Transparent EUR-first pricing** — `€300/night` with **7-night** stays at `€1,785` and **30-night** stays at `€6,300` until **31 January 2027**, updating to `€350/night` with **7-night** stays at `€2,082.50` and **30-night** stays at `€7,350` from **1 February 2027**, with BGN equivalent (`1 EUR = 1.95583 BGN`) and accurate night-by-night calculation across the boundary.
- **Unified booking path** — Every `"Провери дати"` (`Check dates`) CTA leads to the same synced flow (floating hero card & enquiry form on desktop; sticky bottom bar & accessible bottom sheet on phone).
- **Accessible & responsive (320px – 1440px+)** — WCAG AA+ color contrast pairs (`#F6F1E8` Sand, `#123226` Pine, `#1F4D3A` Forest, `#B4531A` Copper), `>= 44px` touch targets, `3px` Forest focus rings, visible form labels above inputs, plain-language inline validation, and `prefers-reduced-motion` support.
- **Bilingual (`BG | EN`)** — Defaults to `<html lang="bg">` with instant client-side switching to English.
- **Optimized real villa photography** — All 15 gallery photos, hero exterior, and host portrait converted to resized WebP (`img/` and `img/thumbs/`), lazy-loaded below the fold with descriptive `alt` text and room captions in a keyboard- and touch-accessible lightbox.

## Local preview

Run the Go server (static files + enquiry API):

```bash
cd server && go run . 
# env: STATIC_DIR=.. PORT=8080 ENQUIRY_LOG_PATH=/tmp/enquiries.jsonl
```

Or use Docker — see [`DEPLOY.md`](DEPLOY.md).

## Owner Configuration (`js/config.js`)

All owner-pending details are centralized in [`js/config.js`](js/config.js):

- `host.replyTimeBg` / `host.replyTimeEn` — Confirmed reply time promise (default: `до 2 часа` / `within 2 hours`).
- `host.languagesBg` / `host.languagesEn` — Host languages.
- `operator.bg` / `operator.en` — Legal company/operator name, registered address, and ID/VAT for the footer.
- `property.areaSqm` — Confirm `100` vs `90` m².
- Enquiry delivery — configure via server env vars in [`DEPLOY.md`](DEPLOY.md).
- `reviews` — Add real verified guest reviews (with guest permission) to automatically enable the Reviews section; leave `[]` to keep it hidden.

## Deployment

Production: `docker compose up --build` on the host (port **8090**). See [`DEPLOY.md`](DEPLOY.md).
