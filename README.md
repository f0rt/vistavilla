# Vista Villa — Alpine Timber Redesign

Static one-page direct-booking website for **Vista Villa** (Katarino SPA, near Bansko), implementing the usability review & Alpine Timber redesign specification.

## Key Highlights

- **Direct bookings only** — No third-party platform links, no availability calendar, and no booked/blocked dates anywhere on the page.
- **Transparent EUR-first pricing** — `€300/night` (`€2,100/week`, `€9,000/month`) until **31 January 2027**, updating to `€350/night` (`€2,450/week`, `€10,500/month`) from **1 February 2027**, with BGN equivalent (`1 EUR = 1.95583 BGN`) and accurate night-by-night calculation across the boundary.
- **Unified booking path** — Every `"Провери дати"` (`Check dates`) CTA leads to the same synced flow (floating hero card & enquiry form on desktop; sticky bottom bar & accessible bottom sheet on phone).
- **Accessible & responsive (320px – 1440px+)** — WCAG AA+ color contrast pairs (`#F6F1E8` Sand, `#123226` Pine, `#1F4D3A` Forest, `#B4531A` Copper), `>= 44px` touch targets, `3px` Forest focus rings, visible form labels above inputs, plain-language inline validation, and `prefers-reduced-motion` support.
- **Bilingual (`BG | EN`)** — Defaults to `<html lang="bg">` with instant client-side switching to English.
- **Optimized real villa photography** — All 15 gallery photos, hero exterior, resort photos and host portrait converted to resized WebP (`img/` and `img/thumbs/`), lazy-loaded below the fold with descriptive `alt` text and room captions in a keyboard- and touch-accessible lightbox.

## Local Preview

Because the scripts use ES modules (`type="module"`), serve the directory over a local static server:

```bash
npx serve .
# or
python -m http.server 8080
```

Then open `http://localhost:8080`.

## Owner Configuration (`js/config.js`)

All owner-pending details are centralized in [`js/config.js`](js/config.js):

- `host.replyTimeBg` / `host.replyTimeEn` — Confirmed reply time promise (default: `до 2 часа` / `within 2 hours`).
- `host.languagesBg` / `host.languagesEn` — Host languages.
- `operator.bg` / `operator.en` — Legal company/operator name, registered address, and ID/VAT for the footer.
- `property.areaSqm` — Confirm `100` vs `90` m².
- `forms.enquiryEndpoint` / `forms.newsletterEndpoint` — Formspree endpoints.
- `reviews` — Add real verified guest reviews (with guest permission) to automatically enable the Reviews section; leave `[]` to keep it hidden.

## Deployment

Zero build step required. Push `main` and enable **GitHub Pages** from the repository root (`/`), or point a `CNAME` to `vistavilla.estate` when ready to replace the live site.
