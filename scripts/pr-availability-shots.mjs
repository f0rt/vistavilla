import { chromium } from 'playwright';
import { execSync, spawn } from 'child_process';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const artifactsDir = '/opt/cursor/artifacts';
mkdirSync(artifactsDir, { recursive: true });
const PORT = 4174;
const base = `http://127.0.0.1:${PORT}`;
const serverBin = join(root, 'server', 'vistavilla-shot-bin');
execSync(`go build -o ${serverBin} .`, { cwd: join(root, 'server') });
const verifyDataDir = join(tmpdir(), `vistavilla-shots-${PORT}`);
mkdirSync(verifyDataDir, { recursive: true });
writeFileSync(join(verifyDataDir, 'reservations.json'), '{"schema_version":2,"reservations":[]}\n');
const proc = spawn(serverBin, [], {
  env: {
    ...process.env,
    PORT: String(PORT),
    STATIC_DIR: root,
    ENQUIRY_RATE_LIMIT: '0',
    MIN_FILL_SECONDS: '0',
    RESERVATIONS_PATH: join(verifyDataDir, 'reservations.json'),
    NEWSLETTER_LOG_PATH: join(verifyDataDir, 'newsletter.jsonl'),
    ENQUIRY_LOG_PATH: join(verifyDataDir, 'enquiries.jsonl'),
    SMTP_HOST: '',
  },
  stdio: 'pipe',
});
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${base}/healthz`)).ok) break;
  } catch (_) {}
  await new Promise((r) => setTimeout(r, 100));
}

const fixture = {
  from: '2027-07-01',
  to: '2028-01-01',
  ranges: [{ start: '2027-07-20', end: '2027-07-25' }],
  closed: ['2027-08-10'],
};

const browser = await chromium.launch();
async function shot(name, { lang, theme, width, setup }) {
  const page = await browser.newPage();
  await page.route('**/api/availability**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) });
  });
  await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(
    ({ l, t }) => {
      if (t === 'light') document.documentElement.setAttribute('data-theme', 'light');
      else document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('vistavilla_lang', l);
      localStorage.setItem('vistavilla_theme', t);
    },
    { l: lang, t: theme },
  );
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__vistavillaBooking?.getAvailability?.().loaded === true);
  await setup(page);
  await page.locator('#date-range-picker').screenshot({ path: join(artifactsDir, name) });
  await page.close();
}

async function shotLegend(name, { lang, theme, width }) {
  const page = await browser.newPage();
  await page.route('**/api/availability**', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) });
  });
  await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(
    ({ l, t }) => {
      if (t === 'light') document.documentElement.setAttribute('data-theme', 'light');
      else document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('vistavilla_lang', l);
      localStorage.setItem('vistavilla_theme', t);
    },
    { l: lang, t: theme },
  );
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__vistavillaBooking?.getAvailability?.().loaded === true);
  await page.click('[data-date-trigger="hero-checkin"]');
  await navTo(page, '2027-07-20');
  await page.locator('#date-picker-legend').screenshot({ path: join(artifactsDir, name) });
  await page.close();
}

async function navTo(page, iso) {
  await page.click('[data-date-trigger="hero-checkin"]');
  for (let i = 0; i < 30; i++) {
    if ((await page.locator(`button[data-iso="${iso}"]`).count()) > 0) return;
    const dir = await page.evaluate((target) => {
      const cells = [...document.querySelectorAll('#date-range-picker button[data-iso]')];
      return cells[0]?.dataset.iso < target ? 'next' : 'prev';
    }, iso);
    await page.click(dir === 'prev' ? '#date-picker-prev' : '#date-picker-next');
  }
}

await shot('availability-picker-390-bg-dark-checkin.png', {
  lang: 'bg',
  theme: 'dark',
  width: 390,
  setup: async (page) => navTo(page, '2027-07-20'),
});
await shot('availability-picker-1280-en-light-checkin.png', {
  lang: 'en',
  theme: 'light',
  width: 1280,
  setup: async (page) => navTo(page, '2027-07-20'),
});
await shot('availability-picker-390-bg-dark-checkout-gap.png', {
  lang: 'bg',
  theme: 'dark',
  width: 390,
  setup: async (page) => {
    await navTo(page, '2027-07-17');
    await page.locator('button[data-iso="2027-07-17"]').click({ force: true });
    await page.waitForTimeout(100);
  },
});
await shotLegend('availability-picker-1280-en-dark-legend.png', {
  lang: 'en',
  theme: 'dark',
  width: 1280,
});

proc.kill();
await browser.close();
console.log('saved 4 screenshots to', artifactsDir);