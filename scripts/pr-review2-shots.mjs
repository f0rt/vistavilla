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
    ADMIN_NOW: '2027-06-15T12:00:00Z',
  },
  stdio: 'pipe',
});
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${base}/healthz`)).ok) break;
  } catch (_) {}
  await new Promise((r) => setTimeout(r, 100));
}

function clampAvailability(from, to, maxSpan = 120) {
  let wf = from;
  let wt = to;
  const span = Math.round((Date.parse(`${wt}T00:00:00Z`) - Date.parse(`${wf}T00:00:00Z`)) / 86400000) + 1;
  if (span > maxSpan) {
    const end = new Date(Date.parse(`${wf}T00:00:00Z`) + (maxSpan - 1) * 86400000);
    wt = end.toISOString().slice(0, 10);
  }
  return { from: wf, to: wt };
}

const browser = await chromium.launch({
  args: ['--host-resolver-rules=MAP admin.test 127.0.0.1'],
});
const page = await browser.newPage();
await page.route('**/api/availability**', async (route) => {
  const url = new URL(route.request().url());
  const reqFrom = url.searchParams.get('from') || '2027-07-01';
  const reqTo = url.searchParams.get('to') || '2028-01-01';
  const { from, to } = clampAvailability(reqFrom, reqTo);
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      from,
      to,
      ranges: [{ start: '2027-07-20', end: '2027-07-25' }],
      closed: from <= '2027-07-22' && to >= '2027-07-22' ? ['2027-07-22'] : [],
    }),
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
  if ((await page.locator('button[data-iso="2027-07-17"]').count()) > 0) break;
  await page.click('#date-picker-next');
}
await page.locator('button[data-iso="2027-07-17"]').click({ force: true });
await page.waitForTimeout(120);
await page.locator('#date-range-picker').screenshot({
  path: join(artifactsDir, 'review3-checkout-enabled-gap-390-light.png'),
});

await page.close();

const retryPage = await browser.newPage();
await retryPage.route('**/api/availability**', (route) => route.abort('failed'));
await retryPage.setViewportSize({ width: 390, height: 844 });
await retryPage.goto(base, { waitUntil: 'networkidle' });
await retryPage.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_lang', 'en');
});
await retryPage.click('[data-date-trigger="hero-checkin"]');
await retryPage.waitForSelector('[data-load-retry]', { timeout: 8000 });
await retryPage.locator('#date-range-picker').screenshot({
  path: join(artifactsDir, 'review3-try-again-390-light.png'),
});
await retryPage.close();

const adminCtx = await browser.newContext({
  baseURL: `http://admin.test:${PORT}`,
});
const adminPage = await adminCtx.newPage();
await adminPage.goto('/auth/login', { waitUntil: 'networkidle' });
await adminPage.locator('form[action="/auth/test-login"] button[type="submit"]').click();
await adminPage.waitForURL(/\/admin/);
await adminPage.goto('/admin/legacy/reservations/enq_c3c3c3c3c3c3c3c3', { waitUntil: 'networkidle' });
await adminPage.screenshot({
  path: join(artifactsDir, 'review3-admin-gap-detail-light.png'),
  fullPage: true,
});
await adminPage.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'dark');
  try {
    localStorage.setItem('vv_admin_theme', 'dark');
  } catch (_) {}
});
await adminPage.reload({ waitUntil: 'networkidle' });
await adminPage.screenshot({
  path: join(artifactsDir, 'review3-admin-gap-detail-dark.png'),
  fullPage: true,
});

proc.kill();
await browser.close();
console.log('saved review3 screenshots to', artifactsDir);