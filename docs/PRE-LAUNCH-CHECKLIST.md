# Pre-launch checklist

Run this checklist on the live URL before go-live, before any domain or DNS change, and after every redesign or deploy. Automate it with Playwright (headless Chromium). Save screenshots and a short report, rate each issue by severity from 0 to 4, and end with a clear **GO / NO-GO**. Any issue at severity 3 or 4 means NO-GO.

> Never submit real enquiries while testing. Test the backend only with invalid payloads, and use at most one clearly marked "TEST - ignore" enquiry after a deploy.

## 1. Pixel and layout
- [ ] Check widths 1440, 1024, 768, 390 and 360 px, in dark and light themes, in BG and EN.
- [ ] Every icon, button and badge sits within 1 px of its container's center (measure the painted bounding box against the container center).
- [ ] Custom SVG icons have a correct `viewBox`/`translate`, and inline SVGs use `display:block`.
- [ ] No horizontal scroll, overflow, clipped or overlapping text, misaligned rows, or uneven header and footer gaps on small screens.
- [ ] Images are sharp, not stretched, and not oversized for their slot.

## 2. Working
- [ ] The theme toggle switches and the choice persists. The language switch works, and date pickers follow the page language.
- [ ] Navigation anchors, all links and external links go to the right place.
- [ ] The enquiry, privacy and lightbox modals open and close, Esc works, focus is trapped inside, and focus returns to the trigger.
- [ ] The gallery and lightbox work with the keyboard and with swipe.
- [ ] The form flags required fields with clear inline errors, departure must be after arrival, price and promo math is correct, and success and failure states show.
- [ ] `POST /api/enquiry` rejects invalid payloads cleanly, and the honeypot and rate limit are active.
- [ ] The phone CTA reveals the number as a `tel:` link, and the number is not in the static HTML.
- [ ] No console errors, no 404 assets, and the favicon is present.

## 3. Usability (Nielsen heuristics)
- [ ] The primary CTA is the unmistakable focal point on the first screen, on mobile and desktop.
- [ ] The brand (Vista Villa) is clearly separate from the location (Катарино).
- [ ] The first screen answers what it is, where it is, what it costs and how to book.
- [ ] Error messages are in plain language and say what went wrong and how to fix it.
- [ ] Trust signals are present: real photos, reviews, host info and policies.
- [ ] Copy is scannable, and the date and number inputs have a visible button cue.

## 4. Accessibility basics
- [ ] Focus is visible, the tab order is logical, and a booking can be completed with the keyboard only.
- [ ] Text contrast is at least 4.5:1 in both themes, images have alt text, inputs have labels, and `lang` is set.
- [ ] Tap targets are at least 44 px on mobile.

## 5. Content and data guardrails
- [ ] No private data in the HTML or JS: booked dates, internal price floors, credentials or API keys.
- [ ] Contact details are correct, and prices and promos are current.
- [ ] Title, meta description, OG and Twitter tags and the share image are all set.

## 6. Performance
- [ ] Check page weight and the largest images, lazy-load images below the fold, and do a rough 4G load-time check.

## 7. Go-live (domain)
- [ ] HTTPS has a valid certificate, HTTP redirects to HTTPS, and there is one canonical host (apex or www).
- [ ] The DNS change touches only the web records. Keep the mail records (Brevo DKIM CNAMEs, `_dmarc`, `brevo-code` TXT) and the verification TXT records.
- [ ] After the switch, re-run sections 1 and 2 on the real domain and send one marked test enquiry end to end.
- [ ] A rollback plan is written down: the previous DNS values and the previous container or commit.
