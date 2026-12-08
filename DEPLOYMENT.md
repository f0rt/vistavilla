# Deployment Notes — Vista Villa

This site is a zero-build static site (`index.html`, `css/`, `js/`, `img/`) designed to be hosted directly from GitHub Pages (or any static host).

## 1. Pre-Launch Owner Checklist (`js/config.js`)

Before switching the live domain, confirm and update any remaining owner details in `js/config.js`:

- **`host.replyTimeBg` / `host.replyTimeEn`** — Confirm promised reply window (currently `до 2 часа` / `within 2 hours`).
- **`host.languagesBg` / `host.languagesEn`** — Confirm spoken languages (currently `български, английски` / `Bulgarian, English`).
- **`host.email`** — Optionally add a direct email address to display in the footer.
- **`operator.bg` / `operator.en`** — Fill in legal operator/company name, registered address, and ID/VAT for the footer.
- **`property.areaSqm`** — Confirm `100` m² vs `90` m².
- **`forms.enquiryEndpoint` / `forms.newsletterEndpoint`** — Confirm Formspree endpoints (`https://formspree.io/f/xwkgannp`) and optionally split newsletter signups into a dedicated endpoint.
- **`reviews`** — Add verified guest reviews (with permission) to enable the Reviews section; leave `[]` to keep it hidden.

## 2. Deploy to GitHub Pages (`f0rt/vistavilla`)

1. Push the `main` branch to `origin` (`https://github.com/f0rt/vistavilla.git`).
2. In the GitHub repository, go to **Settings → Pages**.
3. Under **Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / `/ (root)`
4. Save and wait for the initial deployment to succeed at `https://f0rt.github.io/vistavilla/`.

## 3. Custom Domain (`vistavilla.estate`)

When ready to replace the live site:

1. Add a `CNAME` file in the repository root containing:
   ```text
   vistavilla.estate
   ```
   (Or set the custom domain in **Settings → Pages → Custom domain**, which creates the `CNAME` file automatically.)
2. Verify DNS records for `vistavilla.estate`:
   - **Apex (`@`) `A` records** pointing to GitHub Pages IPs:
     - `185.199.108.153`
     - `185.199.109.153`
     - `185.199.110.153`
     - `185.199.111.153`
   - **`www` `CNAME` record** pointing to `f0rt.github.io` (optional, redirects to apex).
3. Once DNS propagates, enable **Enforce HTTPS** in **Settings → Pages**.

## 4. Post-Deploy Verification

- [ ] Load `https://vistavilla.estate/` over HTTPS and confirm zero console errors (ES modules load cleanly).
- [ ] Test language toggle (`BG | EN`) and confirm default loads in Bulgarian (`lang="bg"`).
- [ ] Test pricing calculation before `2027-02-01` (`€300/night`), on/after `2027-02-01` (`€350/night`), and spanning across the `2027-01-31` → `2027-02-01` boundary.
- [ ] Submit a test enquiry through the desktop form and mobile bottom sheet; verify delivery in Formspree.
- [ ] Check gallery lightbox (keyboard navigation + touch swipe) and lazy-loaded WebP images.
- [ ] Confirm `https://vistavilla.estate/robots.txt`, `https://vistavilla.estate/sitemap.xml`, and `img/og-cover.jpg` social preview metadata are reachable.
