import { chromium } from 'playwright';
import { execSync, spawn } from 'child_process';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const artifactsDir = '/opt/cursor/artifacts';
mkdirSync(artifactsDir, { recursive: true });
const PORT = 4175;
const base = `http://127.0.0.1:${PORT}`;
const serverBin = join(root, 'server', 'vistavilla-shot2-bin');
execSync(`go build -o ${serverBin} .`, { cwd: join(root, 'server') });
const dataDir = join(tmpdir(), `vistavilla-shots2-${PORT}`);
mkdirSync(dataDir, { recursive: true });
const reservationsPath = join(dataDir, 'reservations.json');
writeFileSync(
  reservationsPath,
  `${JSON.stringify(
    {
      schema_version: 2,
      reservations: [
        {
          id: 'enq_a1a1a1a1a1a1a1a1',
          status: 'approved',
          checkin: '2027-07-20',
          checkout: '2027-07-25',
          name: 'Stay A',
          contact: 'a@example.test',
          contact_kind: 'email',
          adults: 2,
          children: 0,
          nights: 5,
          total_eur_text: '1250',
          lang: 'en',
          version: 1,
          history: [{ at: '2027-06-01T10:00:00Z', action: 'received' }],
        },
        {
          id: 'enq_a1a1a1a1a1a1a1a2',
          status: 'approved',
          checkin: '2027-01-10',
          checkout: '2027-01-14',
          name: 'Alpha',
          contact: 'alpha@example.test',
          contact_kind: 'email',
          adults: 2,
          children: 0,
          nights: 4,
          total_eur_text: '900',
          lang: 'en',
          version: 1,
          history: [{ at: '2027-06-01T10:00:00Z', action: 'received' }],
        },
        {
          id: 'enq_b2b2b2b2b2b2b2b2',
          status: 'received',
          checkin: '2027-01-13',
          checkout: '2027-01-16',
          name: 'Night Overlap',
          contact: 'b@example.test',
          contact_kind: 'email',
          adults: 2,
          children: 0,
          nights: 3,
          total_eur_text: '900',
          lang: 'en',
          version: 1,
          draft_step: 'confirm',
          draft_action: 'approve',
          draft_approve: 'Test',
          history: [
            { at: '2027-06-01T10:00:00Z', action: 'received' },
            { at: '2027-06-01T11:00:00Z', action: 'draft_saved', actor: 'admin@example.com' },
          ],
        },
        {
          id: 'enq_c3c3c3c3c3c3c3c3',
          status: 'received',
          checkin: '2027-01-14',
          checkout: '2027-01-17',
          name: 'Gap Override',
          contact: 'c@example.test',
          contact_kind: 'email',
          adults: 2,
          children: 0,
          nights: 3,
          total_eur_text: '900',
          lang: 'en',
          version: 1,
          draft_step: 'confirm',
          draft_action: 'approve',
          draft_approve: 'Test',
          history: [
            { at: '2027-06-01T10:00:00Z', action: 'received' },
            { at: '2027-06-01T11:00:00Z', action: 'draft_saved', actor: 'admin@example.com' },
          ],
        },
      ],
    },
    null,
    2,
  )}\n`,
);

const proc = spawn(serverBin, [], {
  env: {
    ...process.env,
    PORT: String(PORT),
    STATIC_DIR: root,
    ENQUIRY_RATE_LIMIT: '0',
    MIN_FILL_SECONDS: '0',
    RESERVATIONS_PATH: reservationsPath,
    NEWSLETTER_LOG_PATH: join(dataDir, 'newsletter.jsonl'),
    ENQUIRY_LOG_PATH: join(dataDir, 'enquiries.jsonl'),
    SMTP_HOST: '',
    ADMIN_TEST_LOGIN: '1',
    ADMIN_HOST: 'admin.test',
    SESSION_SECRET: 'verify-test-session-secret-32chars!!',
    ADMIN_ALLOWED_EMAILS: 'admin@example.com',
    ADMIN_NOW: '2027-01-01T12:00:00Z',
  },
  stdio: 'pipe',
});
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${base}/healthz`)).ok) break;
  } catch (_) {}
  await new Promise((r) => setTimeout(r, 100));
}

async function setStayDates(page, checkin, checkout) {
  await page.fill('#hero-checkin', checkin);
  await page.fill('#hero-checkout', checkout);
  await page.waitForTimeout(100);
}

const fixture = {
  from: '2027-07-01',
  to: '2028-01-01',
  ranges: [{ start: '2027-07-20', end: '2027-07-25' }],
  closed: [],
};

const browser = await chromium.launch({
  args: ['--host-resolver-rules=MAP admin.test 127.0.0.1'],
});
const page = await browser.newPage();
await page.route('**/api/availability**', async (route) => {
  const url = new URL(route.request().url());
  const from = url.searchParams.get('from') || fixture.from;
  const to = url.searchParams.get('to') || fixture.to;
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ ...fixture, from, to }),
  });
});
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(base, { waitUntil: 'networkidle' });
await page.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_lang', 'en');
  localStorage.setItem('vistavilla_theme', 'light');
});
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => window.__vistavillaBooking?.getAvailability?.().loaded === true);

await page.click('[data-date-trigger="hero-checkin"]');
for (let i = 0; i < 12; i++) {
  if ((await page.locator('button[data-iso="2027-07-20"]').count()) > 0) break;
  await page.click('#date-picker-next');
}
await page.locator('#date-picker-legend').screenshot({
  path: join(artifactsDir, 'review2-legend-390-en-light.png'),
});

await page.locator('button[data-iso="2027-07-20"]').click({ force: true });
await page.waitForTimeout(100);
await page.locator('#date-range-picker').screenshot({
  path: join(artifactsDir, 'review2-checkout-fade-390-en-light.png'),
});

await setStayDates(page, '2027-07-22', '2027-07-27');
await page.click('#inline-booking-cta');
await page.waitForSelector('#enquiry-backdrop:not([hidden])');
await page.fill('#form-name', 'Shot Guest');
await page.fill('#form-contact', 'shot@example.test');
const resp = page.waitForResponse((r) => r.url().includes('/api/enquiry') && r.request().method() === 'POST');
await page.click('#form-submit-btn');
await resp;
await page.locator('#enquiry-dialog').screenshot({
  path: join(artifactsDir, 'review2-enquiry-422-top-390-en-light.png'),
});
await page.close();

const adminPage = await browser.newPage();
await adminPage.goto(`http://admin.test:${PORT}/admin/test-login`, { waitUntil: 'networkidle' });
await adminPage.goto(`http://admin.test:${PORT}/admin/legacy/reservations/enq_b2b2b2b2b2b2b2b2`, {
  waitUntil: 'networkidle',
});
await adminPage.screenshot({
  path: join(artifactsDir, 'review2-admin-night-overlap-en-light.png'),
  fullPage: true,
});
await adminPage.goto(`http://admin.test:${PORT}/admin/legacy/reservations/enq_c3c3c3c3c3c3c3c3`, {
  waitUntil: 'networkidle',
});
await adminPage.screenshot({
  path: join(artifactsDir, 'review2-admin-gap-override-en-light.png'),
  fullPage: true,
});

proc.kill();
await browser.close();
console.log('saved review2 screenshots to', artifactsDir);