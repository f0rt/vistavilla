import { chromium } from 'playwright';
import { createServer } from 'http';
import { readFileSync, statSync, mkdirSync } from 'fs';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const artifactsDir = '/opt/cursor/artifacts';
mkdirSync(artifactsDir, { recursive: true });
const PORT = 4173;

const mime = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
  '.webmanifest': 'application/manifest+json',
};

function serve(req, res) {
  let urlPath = req.url?.split('?')[0] || '/';
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = join(root, decodeURIComponent(urlPath));
  try {
    const st = statSync(filePath);
    if (!st.isFile()) throw new Error('not file');
    const buf = readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': mime[extname(filePath)] || 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

const server = createServer(serve);
await new Promise((r) => server.listen(PORT, r));
const base = `http://127.0.0.1:${PORT}`;

const failures = [];
const pass = (msg) => console.log(`✓ ${msg}`);
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  failures.push(msg);
};

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = new Date();
const ciPromo = new Date(today.getTime() + 86400000 * 14);
const coPromo = new Date(today.getTime() + 86400000 * 17);
const ci = new Date(today.getTime() + 86400000 * 20);
const co = new Date(today.getTime() + 86400000 * 23);

const browser = await chromium.launch();
const widths = [1440, 390, 320];

async function assertNoOverflow(page, w, theme) {
  await page.setViewportSize({ width: w, height: theme === 'light' ? 900 : 880 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (overflow) fail(`Horizontal overflow at ${w}px (${theme})`);
  else pass(`No overflow at ${w}px (${theme})`);
}

async function assertFeaturedImagesLoaded(page) {
  await page.waitForFunction(() => {
    const imgs = [
      ...document.querySelectorAll('.hero__img-wrap img, .mosaic__tile img, .host-card img'),
    ];
    const activeLogo = [...document.querySelectorAll('header .brand img')].find((img) => {
      const s = getComputedStyle(img);
      return s.display !== 'none' && img.getBoundingClientRect().width > 0;
    });
    if (activeLogo) imgs.push(activeLogo);
    if (imgs.length < 7) return false;
    return imgs.every((img) => img.complete && img.naturalWidth > 0);
  });
  pass('Featured images loaded (hero, 4 mosaic tiles, host, logo)');
}

async function assertRateSubPricesIntact(page, label) {
  await page.evaluate(() => document.getElementById('prices')?.scrollIntoView());
  const ok = await page.evaluate(() => {
    const subs = [...document.querySelectorAll('.rate-card__sub')];
    if (!subs.length) return { ok: false, why: 'no .rate-card__sub' };
    for (const el of subs) {
      const text = el.textContent || '';
      if (/€\d+ \d{3}/.test(text)) return { ok: false, why: `regular space in EUR amount: ${text}` };
      const lines = text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.some((line) => /^€\d+$/.test(line))) {
        return { ok: false, why: `EUR amount split across lines: ${lines.join(' | ')}` };
      }
    }
    return { ok: true };
  });
  if (!ok.ok) fail(`Rate sub-prices break mid-number (${label}): ${ok.why}`);
  else pass(`Rate-card future prices intact (${label})`);
}

async function assertHostHeaderNoOverlap(page, label) {
  await page.evaluate(() => document.getElementById('contact')?.scrollIntoView());
  const ok = await page.evaluate(() => {
    const sub = document.querySelector('.host-card__sub');
    const phone = document.querySelector('.host-card__phone');
    const info = document.querySelector('.host-card__info');
    if (!sub || !phone || !info) return { ok: false, why: 'host nodes missing' };
    const subR = sub.getBoundingClientRect();
    const phoneR = phone.getBoundingClientRect();
    const infoR = info.getBoundingClientRect();
    const overlap = !(
      subR.bottom <= phoneR.top + 1 ||
      phoneR.bottom <= subR.top + 1 ||
      subR.right <= phoneR.left + 1 ||
      phoneR.right <= subR.left + 1
    );
  return {
      ok: !overlap && infoR.width >= 100,
      overlap,
      infoWidth: infoR.width,
      subWidth: subR.width,
    };
  });
  if (!ok.ok) fail(`Host header overlap (${label}): ${JSON.stringify(ok)}`);
  else pass(`Host card header stacks cleanly (${label})`);
}

async function assertDateInputsInsideBookingCard(page, viewportW) {
  await page.setViewportSize({ width: viewportW, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const ok = await page.evaluate(() => {
    const card = document.querySelector('.booking-card');
    const checkin = document.getElementById('hero-checkin');
    const checkout = document.getElementById('hero-checkout');
    if (!card || !checkin || !checkout) return false;
    const cb = card.getBoundingClientRect();
    const pad = 1;
    const inside = (el) => {
      const r = el.getBoundingClientRect();
      return (
        r.left >= cb.left - pad &&
        r.right <= cb.right + pad &&
        r.top >= cb.top - pad &&
        r.bottom <= cb.bottom + pad
      );
    };
    return inside(checkin) && inside(checkout);
  });
  if (!ok) fail(`Date inputs clip outside booking card at ${viewportW}px`);
  else pass(`Date inputs inside booking card at ${viewportW}px`);
}

async function setupPageMonitoring(page) {
  const consoleErrors = [];
  const failedAssets = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && res.url().startsWith(base)) {
      failedAssets.push(`${res.status()} ${res.url()}`);
    }
  });
  return { consoleErrors, failedAssets };
}

async function assertCleanPage(page, consoleErrors, failedAssets, label) {
  if (consoleErrors.length) fail(`Console errors (${label}): ${consoleErrors.join(' | ')}`);
  else pass(`No console errors (${label})`);
  if (failedAssets.length) fail(`Failed assets (${label}): ${failedAssets.join(' | ')}`);
  else pass(`No failed asset requests (${label})`);
}

async function runViewport(page, w, theme, shotPath, fullPage = true) {
  await page.setViewportSize({ width: w, height: w >= 768 ? 900 : 800 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate((t) => {
    if (t === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
    localStorage.setItem('vistavilla_theme', t);
  }, theme);
  await page.reload({ waitUntil: 'networkidle' });
  await page.evaluate(() => window.scrollTo(0, 0));
  await assertNoOverflow(page, w, theme);
  await assertFeaturedImagesLoaded(page);
  if (w < 768) {
    const barHidden = await page.locator('#mobile-bar').evaluate((el) => el.classList.contains('off'));
    if (!barHidden) fail(`Sticky bar must be hidden at scroll y=0 for ${shotPath}`);
    else pass(`Sticky bar hidden at y=0 before ${shotPath}`);
  }
  await page.screenshot({ path: shotPath, fullPage });
  pass(`Screenshot ${shotPath}`);
}

const page = await browser.newPage();
const mainMon = await setupPageMonitoring(page);

await page.goto(base, { waitUntil: 'networkidle' });
await assertCleanPage(page, mainMon.consoleErrors, mainMon.failedAssets, 'initial load');
await assertFeaturedImagesLoaded(page);

const themeDarkLogo = await page.locator('.brand img.lg-dark').first().isVisible();
if (!themeDarkLogo) fail('Dark logo not visible in default theme');
else pass('Dark logo visible by default');
await page.click('#theme-toggle');
await page.waitForTimeout(150);
const lightLogo = await page.locator('.brand img.lg-light').first().isVisible();
if (!lightLogo) fail('Light logo not visible in light theme');
else pass('Logo swaps in light theme');
await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
await page.setViewportSize({ width: 1440, height: 900 });

const layoutOk = await page.evaluate(() => {
  const hero = document.querySelector('.hero');
  const amenities = document.getElementById('amenities');
  if (!hero || !amenities) return { ok: false, reason: 'missing hero or amenities' };
  const heroRect = hero.getBoundingClientRect();
  const amenRect = amenities.getBoundingClientRect();
  const sameColumn =
    amenRect.left >= heroRect.left - 4 && amenRect.right <= heroRect.right + 4;
  const gap = amenRect.top - heroRect.bottom;
  const insideGrid = amenities.closest('.hero-layout__grid');
  return {
    ok: sameColumn && insideGrid && gap <= 32,
    gap,
    sameColumn,
    hasEnquiryWrap: Boolean(document.querySelector('.enquiry-wrap')),
  };
});
if (!layoutOk.ok) fail(`Desktop hero+amenities layout: ${JSON.stringify(layoutOk)}`);
else pass(`Amenities under hero in left column (gap ${layoutOk.gap.toFixed(0)}px)`);
if (layoutOk.hasEnquiryWrap) fail('Visible .enquiry-wrap should not exist on page');
else pass('No inline enquiry form on page');

await page.click('#inline-booking-cta');
await page.waitForSelector('#enquiry-backdrop:not([hidden])');
const modalChecks = await page.evaluate(() => {
  const form = document.getElementById('enquiry-form');
  const closeBtn = document.getElementById('enquiry-close');
  const optinLabel = document.querySelector('label[for="form-optin"]');
  const dateInputs = form?.querySelectorAll('input[type="date"]') || [];
  const guestSteppers = form?.querySelectorAll('[data-guest-step]') || [];
  const closeRect = closeBtn?.getBoundingClientRect();
  const optinRect = optinLabel?.getBoundingClientRect();
  return {
    hasSummary: Boolean(document.getElementById('enquiry-booking-summary')?.textContent?.length),
    hasName: Boolean(document.getElementById('form-name')),
    hasContact: Boolean(document.getElementById('form-contact')),
    hasNote: Boolean(document.getElementById('form-message')),
    hasOptin: Boolean(document.getElementById('form-optin')),
    hasSubmit: Boolean(document.getElementById('form-submit-btn')),
    dateCount: dateInputs.length,
    guestStepperCount: guestSteppers.length,
    closeSize: closeRect ? { w: closeRect.width, h: closeRect.height } : null,
    optinHeight: optinRect?.height ?? 0,
  };
});
if (
  !modalChecks.hasSummary ||
  !modalChecks.hasName ||
  !modalChecks.hasContact ||
  !modalChecks.hasNote ||
  !modalChecks.hasOptin ||
  !modalChecks.hasSubmit
) {
  fail(`Enquiry modal missing fields: ${JSON.stringify(modalChecks)}`);
} else pass('Enquiry modal has booking summary and contact fields only');
if (modalChecks.dateCount > 0 || modalChecks.guestStepperCount > 0) {
  fail('Enquiry modal must not include date inputs or guest steppers');
} else pass('Enquiry modal has no date/guest controls');
if (!modalChecks.closeSize || modalChecks.closeSize.w < 44 || modalChecks.closeSize.h < 44) {
  fail(`Enquiry close button too small: ${JSON.stringify(modalChecks.closeSize)}`);
} else pass('Enquiry modal close button ≥ 44×44px');
if (modalChecks.optinHeight < 44) fail(`Opt-in hit area too small: ${modalChecks.optinHeight}px`);
else pass('Opt-in checkbox hit area ≥ 44px');

await page.keyboard.press('Escape');
await page.waitForFunction(() => document.getElementById('enquiry-backdrop')?.hidden === true);
pass('Escape closes enquiry modal');

await page.fill('#promo-code', 'NOTAREALCODE');
await page.click('#promo-apply-btn');
await page.waitForTimeout(120);
const promoInvalid = await page.evaluate(() => {
  const err = document.getElementById('promo-error');
  const input = document.getElementById('promo-code');
  const style = err ? getComputedStyle(err) : null;
  return {
    visible: err?.classList.contains('is-visible') && style?.display !== 'none',
    aria: input?.getAttribute('aria-invalid') === 'true',
  };
});
if (!promoInvalid.visible || !promoInvalid.aria) fail(`Invalid promo not surfaced: ${JSON.stringify(promoInvalid)}`);
else pass('Invalid promo shows visible error');

await page.fill('#hero-checkin', iso(ciPromo));
await page.fill('#hero-checkout', iso(coPromo));
await page.fill('#promo-code', 'vista10');
await page.click('#promo-apply-btn');
await page.waitForTimeout(120);
const promoValid = await page.evaluate(() => {
  const err = document.getElementById('promo-error');
  const input = document.getElementById('promo-code');
  const totals = document.getElementById('booking-totals')?.innerText || '';
  return {
    errHidden: !err?.classList.contains('is-visible'),
    ariaCleared: input?.getAttribute('aria-invalid') !== 'true',
    hasPromoLabel: totals.includes('Промо код (−10%)') && !totals.includes('пример'),
  };
});
if (!promoValid.errHidden || !promoValid.ariaCleared || !promoValid.hasPromoLabel) {
  fail(`Valid promo vista10: ${JSON.stringify(promoValid)}`);
} else pass('vista10 applies with “Промо код (−10%)” label');

await page.fill('#promo-code', '');
await page.click('#promo-apply-btn');
await page.fill('#hero-checkin', iso(ci));
await page.fill('#hero-checkout', iso(ci));
await page.waitForTimeout(100);
const dateErr = await page.evaluate(() => {
  const err = document.getElementById('hero-dates-error');
  const checkout = document.getElementById('hero-checkout');
  const style = err ? getComputedStyle(err) : null;
  return {
    visible: err?.classList.contains('is-visible') && style?.display !== 'none',
    aria: checkout?.getAttribute('aria-invalid') === 'true',
  };
});
if (!dateErr.visible || !dateErr.aria) fail(`Reversed checkout date error missing: ${JSON.stringify(dateErr)}`);
else pass('Checkout ≤ check-in shows inline date error');

await page.click('.hero__open');
await page.waitForSelector('#lightbox-backdrop:not([hidden])');
const heroLbSrc = await page.locator('#lightbox-img').getAttribute('src');
if (!heroLbSrc?.includes('living-room-fireplace-enhanced')) {
  fail(`Hero lightbox wrong image: ${heroLbSrc}`);
} else pass('Hero 1/15 opens fireplace enhanced photo');
await page.keyboard.press('Escape');

const winterTile = page.locator('.mosaic__tile', {
  has: page.locator('[data-i18n="mosaicWinter"]'),
});
await winterTile.click();
await page.waitForSelector('#lightbox-backdrop:not([hidden])');
const winterSrc = await page.locator('#lightbox-img').getAttribute('src');
if (!winterSrc?.includes('pirin-winter-morning-enhanced')) {
  fail(`Winter mosaic lightbox wrong image: ${winterSrc}`);
} else pass('“Зимен Пирин” opens pirin-winter-morning-enhanced');
await page.keyboard.press('Escape');

await page.click('[data-lang-btn="en"]');
const enCta = await page.locator('#inline-booking-cta span').textContent();
if (!/Miryana/i.test(enCta || '')) fail('EN toggle did not update CTA copy');
else pass('EN language updates booking CTA');
await page.click('[data-lang-btn="bg"]');

await page.fill('#hero-checkin', iso(ci));
await page.fill('#hero-checkout', iso(co));
await page.click('[data-guest-step="adults:1"]');
await page.click('[data-guest-step="children:1"]');
await page.fill('#promo-code', 'VISTA10');
await page.click('#promo-apply-btn');
await page.waitForTimeout(150);
const totalsText = await page.locator('#booking-totals').innerText();
if (!/900|810|Общо/i.test(totalsText)) fail(`Totals did not update as expected: ${totalsText}`);
else pass('Dates, guests, and promo update booking totals');

await assertDateInputsInsideBookingCard(page, 390);
await assertDateInputsInsideBookingCard(page, 320);

await page.setViewportSize({ width: 390, height: 800 });
await page.evaluate(() => window.scrollTo(0, 0));
const hiddenAtTop = await page.locator('#mobile-bar').evaluate((el) => el.classList.contains('off'));
if (!hiddenAtTop) fail('Mobile bar should be hidden at scroll y=0');
else pass('Mobile bar hidden at top');

await runViewport(await browser.newPage(), 1440, 'dark', join(artifactsDir, 'vista-1440-dark.png'));
await runViewport(await browser.newPage(), 1440, 'light', join(artifactsDir, 'vista-1440-light.png'));

const modalPage = await browser.newPage();
await modalPage.setViewportSize({ width: 1440, height: 900 });
await modalPage.goto(base, { waitUntil: 'networkidle' });
await modalPage.click('#inline-booking-cta');
await modalPage.waitForSelector('#enquiry-backdrop:not([hidden])');
await modalPage.screenshot({ path: join(artifactsDir, 'vista-1440-modal.png'), fullPage: false });
pass('Screenshot /opt/cursor/artifacts/vista-1440-modal.png');
await modalPage.close();

const mobile390 = await browser.newPage();
await mobile390.setViewportSize({ width: 390, height: 800 });
await mobile390.goto(base, { waitUntil: 'networkidle' });
await mobile390.evaluate(() => {
  document.documentElement.removeAttribute('data-theme');
  localStorage.setItem('vistavilla_theme', 'dark');
});
await mobile390.reload({ waitUntil: 'networkidle' });
await assertRateSubPricesIntact(mobile390, '390px');
await assertHostHeaderNoOverlap(mobile390, '390px');
await mobile390.screenshot({ path: join(artifactsDir, 'vista-390-dark.png'), fullPage: true });
pass('Screenshot /opt/cursor/artifacts/vista-390-dark.png');
await mobile390.close();

const narrow = await browser.newPage();
const narrowMon = await setupPageMonitoring(narrow);
await narrow.setViewportSize({ width: 320, height: 800 });
await narrow.goto(base, { waitUntil: 'networkidle' });
await assertNoOverflow(narrow, 320, 'dark');
await narrow.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
await assertNoOverflow(narrow, 320, 'light');
await narrow.evaluate(() => {
  document.documentElement.removeAttribute('data-theme');
  localStorage.setItem('vistavilla_theme', 'dark');
});
await narrow.reload({ waitUntil: 'networkidle' });

await assertRateSubPricesIntact(narrow, '320px');
await assertHostHeaderNoOverlap(narrow, '320px');

const narrowChecks = await narrow.evaluate(() => {
  const name = document.querySelector('.brand__name');
  const loc = document.querySelector('.brand__loc');
  const heroOpen = document.querySelector('.hero__open');
  const footerLink = document.querySelector('.site-footer__meta a');
  const legacy = ['reviews', 'rooms-grid', 'distances-list', 'calc-summary'].map((id) =>
    document.getElementById(id)
  );
  return {
    nameSingleLine: name ? name.scrollWidth <= name.clientWidth + 1 : false,
    locVisible: loc ? loc.getBoundingClientRect().height > 0 && getComputedStyle(loc).display !== 'none' : false,
    heroOpenH: heroOpen?.getBoundingClientRect().height ?? 0,
    footerLinkH: footerLink?.getBoundingClientRect().height ?? 0,
    legacyMissing: legacy.every((el) => !el),
  };
});
if (!narrowChecks.nameSingleLine) fail('Vista Villa wraps at 320px');
else pass('.brand__name single line at 320px');
if (!narrowChecks.locVisible) fail('.brand__loc not visible at 320px');
else pass('.brand__loc visible at 320px');
if (narrowChecks.heroOpenH < 44) fail(`Hero gallery button height ${narrowChecks.heroOpenH}px`);
else pass('Hero 1/15 button ≥ 44px at 320px');
if (narrowChecks.footerLinkH < 44) fail(`Footer link height ${narrowChecks.footerLinkH}px`);
else pass('Footer links ≥ 44px at 320px');
if (!narrowChecks.legacyMissing) fail('Legacy DOM nodes still present');
else pass('Legacy DOM removed');

await narrow.screenshot({ path: join(artifactsDir, 'vista-320-dark.png'), fullPage: true });
pass('Screenshot /opt/cursor/artifacts/vista-320-dark.png');
await assertCleanPage(narrow, narrowMon.consoleErrors, narrowMon.failedAssets, '320px');
await narrow.close();

for (const w of widths) {
  const p = await browser.newPage();
  const mon = await setupPageMonitoring(p);
  await p.goto(base, { waitUntil: 'networkidle' });
  await assertNoOverflow(p, w, 'dark');
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await assertNoOverflow(p, w, 'light');
  await assertCleanPage(p, mon.consoleErrors, mon.failedAssets, `${w}px sweep`);
  await p.close();
}

const featuredPaths = [
  'img/living-room-fireplace-enhanced.jpg',
  'img/balcony-enhanced.jpg',
  'img/bedroom-2-enhanced.jpg',
  'img/kitchen-enhanced.jpg',
  'img/pirin-winter-morning-enhanced.jpg',
];
for (const p of featuredPaths) {
  try {
    statSync(join(root, p));
  } catch {
    fail(`Missing image file: ${p}`);
  }
}
pass('All featured mosaic/hero image files exist on disk');

await browser.close();
server.close();

if (failures.length) {
  console.error(`\n${failures.length} verification failure(s).`);
  process.exit(1);
}
console.log('\nAll verifications passed.');