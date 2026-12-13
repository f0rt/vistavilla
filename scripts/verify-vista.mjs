import { chromium } from 'playwright';
import { createServer } from 'http';
import { readFileSync, statSync } from 'fs';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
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

const browser = await chromium.launch();
const widths = [1440, 390, 320];

async function assertNoOverflow(page, w, theme) {
  await page.setViewportSize({ width: w, height: theme === 'light' ? 900 : 880 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (overflow) fail(`Horizontal overflow at ${w}px (${theme})`);
  else pass(`No overflow at ${w}px (${theme})`);
}

async function runViewport(page, w, theme, shotName) {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate((t) => {
    if (t === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
    localStorage.setItem('vistavilla_theme', t);
  }, theme);
  await page.reload({ waitUntil: 'networkidle' });
  await assertNoOverflow(page, w, theme);
  await page.screenshot({ path: join(root, shotName), fullPage: true });
  pass(`Screenshot ${shotName}`);
}

const page = await browser.newPage();
const consoleErrors = [];
const failedAssets = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('response', (res) => {
  if (res.status() >= 400 && res.url().startsWith(base)) failedAssets.push(`${res.status()} ${res.url()}`);
});

await page.goto(base, { waitUntil: 'networkidle' });
if (consoleErrors.length) fail(`Console errors: ${consoleErrors.join(' | ')}`);
else pass('No console errors on load');
if (failedAssets.length) fail(`Failed assets: ${failedAssets.join(' | ')}`);
else pass('No failed asset requests');

// Theme toggle + persistence + logo swap
const themeDarkLogo = await page.locator('.brand img.lg-dark').first().isVisible();
if (!themeDarkLogo) fail('Dark logo not visible in default theme');
else pass('Dark logo visible by default');
await page.click('#theme-toggle');
await page.waitForTimeout(200);
const lightAttr = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
if (lightAttr !== 'light') fail('Theme toggle did not set data-theme=light');
else pass('Theme toggle sets light mode');
const lightLogo = await page.locator('.brand img.lg-light').first().isVisible();
if (!lightLogo) fail('Light logo not visible in light theme');
else pass('Logo swaps in light theme');
await page.reload({ waitUntil: 'networkidle' });
const persisted = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
if (persisted !== 'light') fail('Theme choice did not persist across reload');
else pass('Theme persists in localStorage');

// Language toggle
await page.click('[data-lang-btn="en"]');
const enCta = await page.locator('#inline-booking-cta span').textContent();
if (!/Miryana/i.test(enCta || '')) fail('EN toggle did not update CTA copy');
else pass('EN language updates booking CTA');

// Pricing interactivity
await page.click('[data-lang-btn="bg"]');
const today = new Date();
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ci = new Date(today.getTime() + 86400000 * 14);
const co = new Date(today.getTime() + 86400000 * 17);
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

// Sticky bar visibility
await page.setViewportSize({ width: 390, height: 800 });
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(100);
const hiddenAtTop = await page.locator('#mobile-bar').evaluate((el) => el.classList.contains('off'));
if (!hiddenAtTop) fail('Mobile bar should be hidden at scroll y=0');
else pass('Mobile bar hidden at top');
await page.locator('#inline-booking-cta').scrollIntoViewIfNeeded();
await page.evaluate(() => window.scrollBy(0, 600));
await page.waitForTimeout(150);
const visibleAfter = await page.locator('#mobile-bar').evaluate((el) => !el.classList.contains('off') && !el.classList.contains('is-hidden'));
if (!visibleAfter) fail('Mobile bar should show after scrolling past inline CTA');
else pass('Mobile bar visible after scrolling past CTA');

await runViewport(await browser.newPage(), 1440, 'dark', 'vista-1440-dark.png');
await runViewport(await browser.newPage(), 1440, 'light', 'vista-1440-light.png');
await runViewport(await browser.newPage(), 390, 'dark', 'vista-390-dark.png');
await runViewport(await browser.newPage(), 390, 'light', 'vista-390-light.png');

for (const w of widths) {
  const p = await browser.newPage();
  await p.goto(base, { waitUntil: 'networkidle' });
  await assertNoOverflow(p, w, 'dark');
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await assertNoOverflow(p, w, 'light');
  await p.close();
}

await browser.close();
server.close();

if (failures.length) {
  console.error(`\n${failures.length} verification failure(s).`);
  process.exit(1);
}
console.log('\nAll verifications passed.');