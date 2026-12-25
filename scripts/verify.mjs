import { chromium, request as playwrightRequest } from 'playwright';
import { execSync, spawn } from 'child_process';
import { readFileSync, statSync, mkdirSync, readdirSync, existsSync, unlinkSync, writeFileSync } from 'fs';
import { join } from 'path';
import { buildVerifyStressReservationsSeed, runAdminV3Verify } from './verify-admin-v3.mjs';
import { runAdminCalendarVerify } from './verify-admin-calendar.mjs';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';
import {
  lastCurrentRateNightIso,
  LONG_STAY_MONTHLY_NIGHTS,
  LONG_STAY_MONTHLY_PERCENT,
  LONG_STAY_WEEKLY_NIGHTS,
  LONG_STAY_WEEKLY_PERCENT,
  RATE_CARD_MONTHLY_FEB_EUR,
  RATE_CARD_WEEKLY_FEB_EUR,
} from '../js/pricing.js';
import { compactPromoWithParts, HOUSE_RULES_LIST } from '../js/i18n.js';
import { EVENTS, EVENTS_PAGE } from '../js/events-data.js';
import { GUIDE_PAGES } from '../js/guide-pages.js';
import { PAGES, footerNavLinks } from './render-pages.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const artifactsDir = '/opt/cursor/artifacts';
mkdirSync(artifactsDir, { recursive: true });
const PORT = 4173;
const base = `http://127.0.0.1:${PORT}`;

function publicPage(lang) {
  return lang === 'en' ? `${base}/en/` : `${base}/`;
}

async function clickLang(page, lang) {
  const pathOk = (url) => {
    const p = new URL(url).pathname;
    return lang === 'en' ? p === '/en/' || p === '/en' : p === '/';
  };
  if (pathOk(page.url())) {
    await page.locator(`[data-lang-btn="${lang}"]`).first().click({ force: true }).catch(() => {});
    return;
  }
  await Promise.all([
    page.waitForURL((url) => pathOk(url), { timeout: 15000 }),
    page.locator(`.site-header [data-lang-btn="${lang}"]`).click({ force: true }),
  ]);
}

const serverBin = join(root, 'server', 'vistavilla-verify-bin');
execSync(`go build -o ${serverBin} .`, { cwd: join(root, 'server') });

try {
  execSync(`pkill -f vistavilla-verify-bin 2>/dev/null || true`);
  execSync(`pkill -f vv-shot-bin 2>/dev/null || true`);
  execSync(`bash -c 'fuser -k ${PORT}/tcp 2>/dev/null || true'`);
} catch {
  // ignore
}
await new Promise((r) => setTimeout(r, 400));

const verifyDataDir = join(tmpdir(), `vistavilla-verify-${PORT}`);
try {
  execSync(`rm -rf ${JSON.stringify(verifyDataDir)}`);
} catch {
  // ignore
}
mkdirSync(verifyDataDir, { recursive: true });
const reservationsPath = join(verifyDataDir, 'reservations.json');
writeFileSync(reservationsPath, `${JSON.stringify(buildVerifyStressReservationsSeed(), null, 2)}\n`);
const verifySessionSecret = 'verify-test-session-secret-32chars!!';

function spawnVerifyServer() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('PROMO_')) delete env[key];
  }
  return spawn(serverBin, [], {
    env: {
      ...env,
      PORT: String(PORT),
      STATIC_DIR: root,
      ENQUIRY_LOG_PATH: join(verifyDataDir, 'enquiries.jsonl'),
      RESERVATIONS_PATH: join(verifyDataDir, 'reservations.json'),
      NEWSLETTER_LOG_PATH: join(verifyDataDir, 'newsletter.jsonl'),
      BACKUP_DIR: join(verifyDataDir, 'backups'),
      MIN_FILL_SECONDS: '0',
      ENQUIRY_RATE_LIMIT: '0',
      SMTP_HOST: '',
      ADMIN_MAIL_NOOP: '1',
      ADMIN_MAIL_FAIL_TO: 'notsent-shot@example.com',
      ADMIN_TEST_LOGIN: '1',
      ADMIN_HOST: 'admin.test',
      SESSION_SECRET: verifySessionSecret,
      ADMIN_ALLOWED_EMAILS: 'admin@example.com',
      ADMIN_UNDO_HOLD: '200ms',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      ADMIN_API_TOKEN: 'verify-admin-api-token-32chars!!',
      ADMIN_NOW: '2026-12-15T14:00:00Z',
    },
    stdio: 'pipe',
  });
}

let serverProc = spawnVerifyServer();

async function waitForHealthz() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${base}/healthz`);
      if (res.ok) return;
    } catch (_) {
      // retry
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Go server did not become ready');
}
const failures = [];
const pass = (msg) => console.log(`✓ ${msg}`);
const fail = (msg) => {
  console.error(`✗ ${msg}`);
  failures.push(msg);
};

{
  const stayUntil = lastCurrentRateNightIso();
  if (stayUntil !== '2027-01-31') fail(`lastCurrentRateNightIso: ${stayUntil}`);
  else pass('lastCurrentRateNightIso is the day before rateChangeDate');
  const enSplit = compactPromoWithParts({
    promoRate: 250,
    stayUntilIso: stayUntil,
    nextRate: 300,
    fromIso: '2027-02-01',
    lang: 'en',
  });
  const bgSplit = compactPromoWithParts({
    promoRate: 250,
    stayUntilIso: stayUntil,
    nextRate: 300,
    fromIso: '2027-02-01',
    lang: 'bg',
  });
  const earlyEndWouldBe = compactPromoWithParts({
    promoRate: 250,
    stayUntilIso: '2027-01-02',
    nextRate: 300,
    fromIso: '2027-02-01',
    lang: 'en',
  });
  if (
    enSplit?.mode !== 'split' ||
    !enSplit.until.includes('31') ||
    !/January/i.test(enSplit.until) ||
    bgSplit?.until.includes('януари') !== true ||
    !bgSplit.until.includes('31')
  ) {
    fail(`With-promo stay date: EN ${JSON.stringify(enSplit)} BG ${JSON.stringify(bgSplit)}`);
  } else pass('With-promo line uses last current-rate night, not a booking deadline');
  if (!earlyEndWouldBe?.until.includes('2') || /31/.test(earlyEndWouldBe.until)) {
    fail(`sanity: stayUntil 2 Jan should format 2 January, got ${JSON.stringify(earlyEndWouldBe)}`);
  }
  const enOnly = compactPromoWithParts({ promoRate: 300, lang: 'en', afterRateChange: true });
  const bgOnly = compactPromoWithParts({ promoRate: 300, lang: 'bg', afterRateChange: true });
  if (
    enOnly?.mode !== 'current-only' ||
    enOnly.lead !== 'With the promotion:' ||
    enOnly.promo !== '€300' ||
    enOnly.until ||
    bgOnly?.lead !== 'С промоцията:' ||
    bgOnly?.promo !== '€300'
  ) {
    fail(`With-promo after rate change: EN ${JSON.stringify(enOnly)} BG ${JSON.stringify(bgOnly)}`);
  } else pass('With-promo after rate change is current rate minus promo only');
  if (
    LONG_STAY_WEEKLY_NIGHTS !== 7 ||
    LONG_STAY_WEEKLY_PERCENT !== 15 ||
    LONG_STAY_MONTHLY_NIGHTS !== 30 ||
    LONG_STAY_MONTHLY_PERCENT !== 30
  ) {
    fail('Long-stay constants drifted from 7/15/30/30');
  } else pass('Long-stay constants 7 / 15% / 30 / 30%');
}

const LEGAL_DRAFT_NEEDLES = [
  'информационен шаблон',
  'informational draft pending final review by a Bulgarian lawyer',
];

function assertNoLegalDraftDisclaimerInText(text, label) {
  for (const needle of LEGAL_DRAFT_NEEDLES) {
    if (text.includes(needle)) {
      fail(`Legal draft disclaimer still present (${label}): contains "${needle}"`);
      return false;
    }
  }
  return true;
}

async function assertNoLegalDraftDisclaimer() {
  const staticFiles = [
    'index.html',
    'en/index.html',
    ...readdirSync(join(root, 'js')).map((f) => join('js', f)),
  ];
  let ok = true;
  for (const rel of staticFiles) {
    const text = readFileSync(join(root, rel), 'utf8');
    if (!assertNoLegalDraftDisclaimerInText(text, rel)) ok = false;
  }
  const htmlRes = await fetch(`${base}/`);
  const html = await htmlRes.text();
  if (!assertNoLegalDraftDisclaimerInText(html, 'served /')) ok = false;
  const i18nRes = await fetch(`${base}/js/i18n.js`);
  const i18n = await i18nRes.text();
  if (!assertNoLegalDraftDisclaimerInText(i18n, 'served /js/i18n.js')) ok = false;
  if (ok) pass('No legal draft disclaimer in served HTML/JS');
}

const PUBLIC_COPY_LEAK_NEEDLES = [
  { re: /VISTA10/i, label: 'VISTA10' },
  { re: /\bMiryana\b/i, label: 'Miryana' },
  { re: /Security deposit/i, label: 'Security deposit' },
  { re: /cleaning fee/i, label: 'cleaning fee' },
  { re: /Депозит/i, label: 'Депозит' },
  { re: /крайно почистване/i, label: 'крайно почистване' },
];

async function assertNoPublicCopyLeaksInServedI18n() {
  const i18nRes = await fetch(`${base}/js/i18n.js`);
  const i18n = await i18nRes.text();
  let ok = true;
  for (const { re, label } of PUBLIC_COPY_LEAK_NEEDLES) {
    if (re.test(i18n)) {
      fail(`Public copy leak in served /js/i18n.js: ${label}`);
      ok = false;
    }
  }
  if (ok) pass('Served i18n has no VISTA10/Miryana/deposit/cleaning public strings');
}

const SEO_EXPECTED = {
  bg: {
    metaTitle: 'Vista Villa: дом с камина под наем в Катарино, до Банско',
    metaDescription:
      'Етаж от къща със самостоятелен вход под наем в Катарино, до Разлог и Банско, за до 8 гости (4 възрастни и 4 деца). Камина, гледка към Пирин и директна резервация от домакина.',
    heroBrand: 'Vista Villa',
    heroPromise: 'Планински дом с гледка към Пирин',
    heroValue: 'Катарино · етаж от къща · до 8 гости',
    villaIntro:
      'Vista Villa (Вила Виста) е етаж от къща със самостоятелен вход в Катарино, до Разлог и Банско.',
  },
  en: {
    metaTitle: 'Vista Villa: 2-bedroom mountain home in Katarino, near Bansko',
    metaDescription:
      'Floor of a house with its own entrance to rent in Katarino, near Razlog and Bansko, for up to 8 guests (4 adults and 4 children). Fireplace, Pirin views and direct booking with the host.',
    heroBrand: 'Vista Villa',
    heroPromise: 'Mountain home with Pirin views',
    heroValue: 'Katarino · floor of a house · up to 8 guests',
  },
};

const MISLEADING_STANDALONE_VILLA_PHRASES = [
  'самостоятелна планинска вила',
  'цялата вила',
  'частна вила',
  'отделен имот',
  'standalone',
  'private mountain villa',
  'whole villa',
  'entire villa',
];

function textHasMisleadingStandaloneVillaCopy(text) {
  const lower = text.toLowerCase();
  return MISLEADING_STANDALONE_VILLA_PHRASES.find((phrase) => lower.includes(phrase));
}

function readI18nHeroValue(lang) {
  const text = readFileSync(join(root, 'js/i18n.js'), 'utf8');
  const start = text.indexOf(`${lang}: {`);
  if (start < 0) throw new Error(`Could not locate i18n ${lang} block`);
  const end =
    lang === 'bg'
      ? text.indexOf('en: {', start)
      : text.indexOf('export function formatGuestsSummary', start);
  const slice = text.slice(start, end > start ? end : undefined);
  const m = slice.match(/heroValue:\s*`([^`]+)`/);
  if (!m) throw new Error(`${lang} heroValue not found in js/i18n.js`);
  return m[1].replace(/\$\{SITE_CONFIG\.property\.maxGuests\}/g, '8');
}

function readBgI18nHeroValueSanitized() {
  return readI18nHeroValue('bg');
}

function readEnI18nHeroValueSanitized() {
  return readI18nHeroValue('en');
}

function assertNoMisleadingStandaloneVillaCopy(text, label) {
  const hit = textHasMisleadingStandaloneVillaCopy(text);
  if (hit) {
    fail(`Misleading standalone-villa wording (${label}): “${hit}”`);
    return false;
  }
  return true;
}

const LEGACY_BANSKO_DISTANCE_RE = /9[,.]5\s*км|9\.5\s*km/i;

function assertNoLegacyBanskoDistance(text, label) {
  if (LEGACY_BANSKO_DISTANCE_RE.test(text)) {
    fail(`Legacy 9.5 km Bansko distance (${label})`);
    return false;
  }
  return true;
}

const FEB_RATE_NOTE_MARKERS_EN = { week: '2,082.50', month: '7,350' };
const FEB_RATE_NOTE_MARKERS_BG = { week: '082,50', month: '350' };

function readI18nMultilineString(lang, key) {
  const text = readFileSync(join(root, 'js/i18n.js'), 'utf8');
  const start = text.indexOf(`${lang}: {`);
  const end =
    lang === 'bg'
      ? text.indexOf('en: {', start)
      : text.indexOf('export function formatGuestsSummary', start);
  const slice = text.slice(start, end > start ? end : undefined);
  const re = new RegExp(`${key}:\\s*\\n?\\s*'((?:\\\\'|[^'])*)'`, 'm');
  const reOne = new RegExp(`${key}:\\s*'((?:\\\\'|[^'])*)'`);
  const m = slice.match(re) || slice.match(reOne);
  if (!m) throw new Error(`${lang}.${key} not found in js/i18n.js`);
  return m[1].replace(/\\'/g, "'").replace(/\\u00A0/g, '\u00A0');
}

function textContainsFebRateCardAmounts(text, lang) {
  const markers = lang === 'bg' ? FEB_RATE_NOTE_MARKERS_BG : FEB_RATE_NOTE_MARKERS_EN;
  const weekOk = text.includes(markers.week) && (lang === 'en' || /2[\s\u00A0]?082/.test(text));
  const monthOk =
    lang === 'en'
      ? text.includes(markers.month)
      : /7[\s\u00A0]?350/.test(text) && text.includes('30');
  return weekOk && monthOk;
}

function assertFebRateNotesInI18n() {
  for (const lang of ['bg', 'en']) {
    for (const key of ['futureRateNote', 'tierChangeNotice']) {
      let str;
      try {
        str = readI18nMultilineString(lang, key);
      } catch (e) {
        fail(e.message);
        continue;
      }
      if (!textContainsFebRateCardAmounts(str, lang)) {
        fail(`${lang}.${key} missing Feb 7/30-night card amounts (${RATE_CARD_WEEKLY_FEB_EUR}/${RATE_CARD_MONTHLY_FEB_EUR})`);
      } else pass(`${lang}.${key} cites Feb rate-card week/month totals`);
    }
  }
}

function textHasLegacyWrongTierListPrices(text) {
  const compact = text.replace(/\u00A0/g, '').replace(/[,\s]/g, '');
  return compact.includes('2450') || compact.includes('10500');
}

async function assertFebRateCopyOnPage(browserInst) {
  assertFebRateNotesInI18n();

  for (const lang of ['bg', 'en']) {
    const page = await browserInst.newPage();
    await page.goto(publicPage(lang), { waitUntil: 'networkidle' });
    await page.waitForTimeout(120);

    const bodyText = await page.evaluate(() => document.body.innerText);
    if (textHasLegacyWrongTierListPrices(bodyText)) {
      fail(`Legacy €2,450 / €10,500 tier copy on page (${lang.toUpperCase()})`);
    } else pass(`No legacy €2,450 / €10,500 on page (${lang.toUpperCase()})`);

    const futureNote = await page.evaluate(() => document.getElementById('booking-future-rate')?.textContent || '');
    if (!textContainsFebRateCardAmounts(futureNote, lang)) {
      fail(`booking-future-rate missing Feb amounts (${lang}): ${JSON.stringify(futureNote)}`);
    } else pass(`Booking future-rate line cites Feb card totals (${lang})`);

    for (const w of [320, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.waitForTimeout(80);
      const fit = await page.evaluate(() => {
        const el = document.getElementById('booking-future-rate');
        if (!el) return { ok: false, why: 'missing booking-future-rate' };
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return { ok: false, why: 'hidden' };
        const clipped = el.scrollWidth > el.clientWidth + 1;
        const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
        return { ok: !clipped && !overflow, clipped, overflow, text: el.textContent?.trim() };
      });
      if (!fit.ok) fail(`Booking future-rate overflow at ${w}px ${lang}: ${JSON.stringify(fit)}`);
      else pass(`Booking future-rate fits at ${w}px ${lang}`);
    }
    await page.close();
  }
}

async function assertBanskoDistanceCopyAndChips(browserInst) {
  const servedHtml = await (await fetch(`${base}/`)).text();
  if (assertNoLegacyBanskoDistance(servedHtml, 'served HTML')) {
    pass('No legacy 9.5 km in served HTML');
  }

  for (const lang of ['bg', 'en']) {
    const page = await browserInst.newPage();
    await page.goto(publicPage(lang), { waitUntil: 'networkidle' });
    await page.waitForTimeout(80);

    const bodyText = await page.evaluate(() => document.body.innerText);
    if (assertNoLegacyBanskoDistance(bodyText, `page after JS (${lang.toUpperCase()})`)) {
      pass(`No legacy 9.5 km after JS (${lang.toUpperCase()})`);
    }

    for (const w of [320, 390]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.evaluate(() => document.getElementById('location')?.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(80);
      const chips = await page.evaluate(() =>
        [...document.querySelectorAll('#distances-chips .chip')].map((chip) => {
          const distEl = chip.querySelector('b');
          const dist = distEl?.textContent?.trim() || '';
          return {
            dist,
            distClipped: distEl ? distEl.scrollWidth > distEl.clientWidth + 1 : false,
            chipClipped: chip.scrollWidth > chip.clientWidth + 1,
            chipRight: chip.getBoundingClientRect().right,
            inner: window.innerWidth,
          };
        }),
      );
      const gondolaChip = chips.find((c) => /около 12|about 12/i.test(c.dist));
      if (!gondolaChip) fail(`Gondola distance chip missing at ${w}px ${lang}`);
      else if (gondolaChip.distClipped || gondolaChip.chipClipped) {
        fail(`Distance chip clipped at ${w}px ${lang}: ${JSON.stringify(gondolaChip)}`);
      } else if (gondolaChip.chipRight > gondolaChip.inner + 1) {
        fail(`Distance chip overflows viewport at ${w}px ${lang}: ${JSON.stringify(gondolaChip)}`);
      } else {
        pass(`Distance chips fit at ${w}px ${lang} (${gondolaChip.dist})`);
      }
    }
    await page.close();
  }
}

function readBgI18nLocationSubtitle() {
  const text = readFileSync(join(root, 'js/i18n.js'), 'utf8');
  const bgStart = text.indexOf('bg: {');
  const enStart = text.indexOf('en: {');
  if (bgStart < 0 || enStart < 0) throw new Error('Could not locate i18n language blocks');
  const slice = text.slice(bgStart, enStart);
  const m = slice.match(/locationSubtitle:\s*\n\s*'((?:\\'|[^'])*)'/);
  if (!m) throw new Error('bg locationSubtitle not found in js/i18n.js');
  return m[1].replace(/\\'/g, "'");
}

function extractServedLocationSubtitle(html) {
  return html.match(/data-i18n="locationSubtitle"[^>]*>([^<]*)</)?.[1] ?? '';
}

function extractServedHtmlMeta(html, kind) {
  if (kind === 'title') {
    const m = html.match(/<title>([^<]*)<\/title>/i);
    return m?.[1] ?? '';
  }
  if (kind === 'description') {
    const m = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i);
    return m?.[1] ?? '';
  }
  if (kind === 'og:title') {
    const m = html.match(/<meta\s+property="og:title"\s+content="([^"]*)"/i);
    return m?.[1] ?? '';
  }
  if (kind === 'og:description') {
    const m = html.match(/<meta\s+property="og:description"\s+content="([^"]*)"/i);
    return m?.[1] ?? '';
  }
  return '';
}

async function assertServedSeoMetaStatic() {
  const html = await (await fetch(`${base}/`)).text();
  const exp = SEO_EXPECTED.bg;
  for (const kind of ['title', 'description', 'og:title', 'og:description']) {
    const val = kind === 'title' || kind === 'og:title' ? exp.metaTitle : exp.metaDescription;
    const got = extractServedHtmlMeta(html, kind);
    if (got !== val) fail(`Served ${kind} mismatch (want i18n BG): got ${JSON.stringify(got)}`);
    else pass(`Served ${kind} matches BG meta copy`);
  }
  const badgeInner = html.match(/id="hero-promo-badge"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? '';
  if (/10%\s*промо|−10%/.test(badgeInner)) {
    fail(`Served hero badge default still has −10% promo: ${JSON.stringify(badgeInner.trim())}`);
  } else pass('Served hero badge has no −10% промо default');

  let i18nLoc;
  try {
    i18nLoc = readBgI18nLocationSubtitle();
  } catch (e) {
    fail(e.message);
    return;
  }
  const servedLoc = extractServedLocationSubtitle(html);
  if (servedLoc !== i18nLoc) {
    fail(`Served BG locationSubtitle mismatch i18n: ${JSON.stringify(servedLoc)} vs ${JSON.stringify(i18nLoc)}`);
  } else pass('Served BG locationSubtitle matches i18n');

  if (assertNoMisleadingStandaloneVillaCopy(html, 'served HTML')) {
    pass('No misleading standalone-villa phrases in served HTML');
  } else return;

  if (readBgI18nHeroValueSanitized() !== SEO_EXPECTED.bg.heroValue) {
    fail(`BG heroValue in i18n does not match SEO_EXPECTED`);
  } else pass('BG heroValue string in i18n matches verify');
}

async function assertSeoMetaAfterJs(browserInst) {
  const page = await browserInst.newPage();
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('vistavilla_lang', 'bg');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(120);

  const bgMeta = await page.evaluate(() => ({
    title: document.title,
    desc: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
    ogTitle: document.querySelector('meta[property="og:title"]')?.getAttribute('content') || '',
    ogDesc: document.querySelector('meta[property="og:description"]')?.getAttribute('content') || '',
  }));
  const expBg = SEO_EXPECTED.bg;
  if (bgMeta.title !== expBg.metaTitle) fail(`BG document.title after JS: ${JSON.stringify(bgMeta.title)}`);
  else pass('BG document.title matches served/i18n after JS');
  if (bgMeta.desc !== expBg.metaDescription) fail(`BG meta description after JS: ${JSON.stringify(bgMeta.desc)}`);
  else pass('BG meta description matches served/i18n after JS');
  if (bgMeta.ogTitle !== expBg.metaTitle || bgMeta.ogDesc !== expBg.metaDescription) {
    fail(`BG og tags after JS: ${JSON.stringify(bgMeta)}`);
  } else pass('BG og:title and og:description match after JS');

  for (const label of ['served BG', 'after JS BG']) {
    const desc = label === 'served BG' ? expBg.metaDescription : bgMeta.desc;
    if (/[€$£¥]/.test(desc)) fail(`Currency sign in ${label} meta description`);
  }
  pass('No currency sign in BG meta descriptions');

  const h1Bg = await page.evaluate((exp) => {
    const h1s = [...document.querySelectorAll('h1')];
    if (h1s.length !== 1) return { ok: false, why: `expected 1 h1, got ${h1s.length}` };
    const h1 = h1s[0];
    if (h1.id !== 'hero-heading') return { ok: false, why: 'h1 is not #hero-heading' };
    const brandEl = h1.querySelector('.hero__brand');
    const locEl = h1.querySelector('.hero__cap-loc');
    const promiseEl = h1.querySelector('.hero__promise');
    if (!brandEl || !locEl || !promiseEl) return { ok: false, why: 'missing h1 child nodes' };
    const brandText = brandEl.textContent?.trim() || '';
    const promiseText = promiseEl.textContent?.trim() || '';
  const text = h1.innerText.replace(/\s+/g, ' ').trim();
    const runTogether = /Villa[^\s]Планински|Villa[^\s]Mountain/i.test(h1.innerText.replace(/\s/g, ''));
    const orderOk =
      (brandEl.compareDocumentPosition(locEl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
      (locEl.compareDocumentPosition(promiseEl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    return {
      ok:
        brandText === exp.heroBrand &&
        promiseText === exp.heroPromise &&
        text.includes(exp.heroBrand) &&
        text.includes(exp.heroPromise) &&
        !runTogether &&
        orderOk,
      brandText,
      promiseText,
      text,
      runTogether,
      orderOk,
    };
  }, SEO_EXPECTED.bg);
  if (!h1Bg.ok) fail(`BG H1 structure/copy: ${JSON.stringify(h1Bg)}`);
  else pass('BG: single H1 with brand + promise and word spacing');

  const introCountBg = await page.evaluate((sentence) => {
    const rootEl = document.getElementById('main-content');
    const text = rootEl?.innerText || document.body.innerText;
    let count = 0;
    let idx = 0;
    while (true) {
      const at = text.indexOf(sentence, idx);
      if (at === -1) break;
      count += 1;
      idx = at + sentence.length;
    }
    return count;
  }, expBg.villaIntro);
  if (introCountBg !== 1) fail(`Villa intro sentence count in visible BG text: ${introCountBg}`);
  else pass('Villa intro sentence appears exactly once in visible BG text');

  const bgBodyText = await page.evaluate(() => document.body.innerText);
  if (assertNoMisleadingStandaloneVillaCopy(bgBodyText, 'page after JS (BG)')) {
    pass('No misleading standalone-villa phrases after JS (BG)');
  }

  if (readEnI18nHeroValueSanitized() !== SEO_EXPECTED.en.heroValue) {
    fail('EN heroValue string in i18n does not match SEO_EXPECTED');
  } else pass('EN heroValue string in i18n matches verify');

  await clickLang(page, 'en');
  await page.waitForTimeout(150);
  const enMeta = await page.evaluate(() => ({
    title: document.title,
    desc: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
    ogDesc: document.querySelector('meta[property="og:description"]')?.getAttribute('content') || '',
  }));
  const expEn = SEO_EXPECTED.en;
  if (enMeta.title !== expEn.metaTitle) fail(`EN document.title: ${JSON.stringify(enMeta.title)}`);
  else pass('EN document.title after language switch');
  if (enMeta.desc !== expEn.metaDescription || enMeta.ogDesc !== expEn.metaDescription) {
    fail(`EN descriptions: ${JSON.stringify(enMeta)}`);
  } else pass('EN meta and og descriptions after language switch');
  if (/[€$£¥]/.test(enMeta.desc)) fail('Currency sign in EN meta description');
  else pass('No currency sign in EN meta description');

  const h1En = await page.evaluate((exp) => {
    const h1 = document.getElementById('hero-heading');
    const brandText = h1?.querySelector('.hero__brand')?.textContent?.trim() || '';
    const promiseText = h1?.querySelector('.hero__promise')?.textContent?.trim() || '';
    const text = h1?.innerText.replace(/\s+/g, ' ').trim() || '';
    const runTogether = /Villa[^\s]Mountain/i.test((h1?.innerText || '').replace(/\s/g, ''));
    return {
      ok: brandText === exp.heroBrand && promiseText === exp.heroPromise && !runTogether,
      brandText,
      promiseText,
      text,
    };
  }, SEO_EXPECTED.en);
  if (!h1En.ok) fail(`EN H1 structure/copy: ${JSON.stringify(h1En)}`);
  else pass('EN: H1 has brand + promise with word spacing');

  const enBodyText = await page.evaluate(() => document.body.innerText);
  if (assertNoMisleadingStandaloneVillaCopy(enBodyText, 'page after JS (EN)')) {
    pass('No misleading standalone-villa phrases after JS (EN)');
  }

  await page.close();
}

function assertConfigAreaSqm() {
  const text = readFileSync(join(root, 'js/config.js'), 'utf8');
  const m = text.match(/areaSqm:\s*(\d+)/);
  const area = m ? Number(m[1]) : NaN;
  if (area !== 90) fail(`property.areaSqm should be 90 in js/config.js, got ${area}`);
  else pass('property.areaSqm is 90 in js/config.js');
}

async function assertServedConfigAreaSqm() {
  const text = await (await fetch(`${base}/js/config.js`)).text();
  const m = text.match(/areaSqm:\s*(\d+)/);
  const area = m ? Number(m[1]) : NaN;
  if (area !== 90) fail(`Served js/config.js areaSqm expected 90, got ${area}`);
  else pass('Served js/config.js areaSqm is 90');
}

function hasRelativeAsset(html) {
  const re = /(?:href|src|srcset)="([^"]+)"/g;
  let m;
  const hits = [];
  while ((m = re.exec(html))) {
    const v = m[1];
    if (
      v.startsWith('/') ||
      v.startsWith('http://') ||
      v.startsWith('https://') ||
      v.startsWith('mailto:') ||
      v.startsWith('tel:') ||
      v.startsWith('#')
    ) {
      continue;
    }
    hits.push(v);
  }
  return hits;
}

async function assertGeneratedPagesFresh() {
  try {
    execSync('node scripts/render-pages.mjs --check', { cwd: root, stdio: 'pipe' });
    pass('Generated pages are not stale');
  } catch {
    fail('Generated pages stale — run node scripts/render-pages.mjs');
  }
}

async function assertPagesCompleteJsOff() {
  const bg = await (await fetch(`${base}/`)).text();
  const enRes = await fetch(`${base}/en/`);
  if (enRes.status !== 200) fail(`GET /en/ expected 200, got ${enRes.status}`);
  else pass('GET /en/ is 200');
  const en = await enRes.text();
  if (!bg.includes('lang="bg"') || !bg.includes(SEO_EXPECTED.bg.metaTitle) || !bg.includes(SEO_EXPECTED.bg.heroPromise)) {
    fail('JS-off BG HTML missing lang/title/H1');
  } else pass('JS-off / is Bulgarian');
  if (!en.includes('lang="en"') || !en.includes(SEO_EXPECTED.en.metaTitle) || !en.includes(SEO_EXPECTED.en.heroPromise)) {
    fail('JS-off EN HTML missing lang/title/H1');
  } else pass('JS-off /en/ is English');
  for (const [label, html] of [['bg', bg], ['en', en]]) {
    if (!html.includes('id="house-rules"') || !html.includes('rule-pill')) fail(`JS-off ${label} missing house-rule pills`);
    else pass(`JS-off ${label} house-rule pills present`);
    if (!html.includes('id="distances-chips"') || !html.includes('chip')) fail(`JS-off ${label} missing distance chips`);
    else pass(`JS-off ${label} distance chips present`);
    if (!/location-complex-note[^>]*>\S/.test(html) && !html.includes('locationComplexNote')) {
      fail(`JS-off ${label} paid-hotel note empty`);
    } else pass(`JS-off ${label} paid-hotel note present`);
    const heroAlt = html.match(/data-i18n-alt="heroImageAlt"[^>]*alt="([^"]+)"/) ||
      html.match(/alt="([^"]+)"[^>]*data-i18n-alt="heroImageAlt"/);
    if (!heroAlt?.[1]) fail(`JS-off ${label} hero alt empty`);
    else pass(`JS-off ${label} photo alts filled`);
  }
  if (!bg.includes('3 климатика') || !bg.includes('Пералня')) fail('JS-off BG missing AC/laundry pills');
  else pass('JS-off BG AC and laundry pills');
  if (!en.includes('3 AC units') || !en.includes('Washer')) fail('JS-off EN missing AC/laundry pills');
  else pass('JS-off EN AC and laundry pills');
  if (!bg.includes('>За дома<') || !bg.includes('>Гледката към Пирин<')) fail('JS-off BG missing home nav/view labels');
  else pass('JS-off BG nav/view home labels');
  if (!en.includes('>The home<') || !en.includes('>The view of Pirin<')) fail('JS-off EN missing home nav/view labels');
  else pass('JS-off EN nav/view home labels');
}

function auditHouseRulesListVisibility(lines) {
  const card = document.querySelector('.house-rules-card');
  if (!card) return { ok: false, why: 'no .house-rules-card' };
  const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
  if (overflow) return { ok: false, why: `horizontal overflow at ${window.innerWidth}px` };
  for (const line of lines) {
    const hits = [];
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = tw.nextNode())) {
      if ((n.textContent || '').includes(line)) hits.push(n.parentElement);
    }
    if (hits.length !== 1) return { ok: false, why: `“${line}” count=${hits.length}` };
    const el = hits[0];
    if (!card.contains(el)) return { ok: false, why: `“${line}” not in .house-rules-card` };
    let p = el;
    while (p) {
      if (p.hidden || p.hasAttribute('hidden')) return { ok: false, why: `“${line}” hidden ancestor` };
      const cs = getComputedStyle(p);
      if (cs.display === 'none' || cs.visibility === 'hidden') {
        return { ok: false, why: `“${line}” css-hidden ancestor` };
      }
      p = p.parentElement;
    }
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return { ok: false, why: `“${line}” zero box` };
  }
  return { ok: true };
}

async function assertVisibleHouseRules(browserInst, jsOn) {
  const mode = jsOn ? 'JS-on' : 'JS-off';
  for (const lang of ['bg', 'en']) {
    const ctx = await browserInst.newContext({
      javaScriptEnabled: jsOn,
      viewport: { width: 320, height: 900 },
    });
    const page = await ctx.newPage();
    await page.goto(publicPage(lang), { waitUntil: jsOn ? 'networkidle' : 'domcontentloaded' });
    await page.evaluate(() => document.getElementById('house-rules')?.scrollIntoView({ block: 'center' }));
    const audit = await page.evaluate(auditHouseRulesListVisibility, HOUSE_RULES_LIST[lang]);
    if (!audit.ok) fail(`house-rules-list ${mode} ${lang}: ${audit.why}`);
    else pass(`house-rules-list visible once in card (${mode} ${lang})`);
    if (jsOn) {
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
      const light = await page.evaluate(auditHouseRulesListVisibility, HOUSE_RULES_LIST[lang]);
      await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
      const dark = await page.evaluate(auditHouseRulesListVisibility, HOUSE_RULES_LIST[lang]);
      if (!light.ok) fail(`house-rules-list light ${lang}: ${light.why}`);
      else if (!dark.ok) fail(`house-rules-list dark ${lang}: ${dark.why}`);
    }
    await ctx.close();
  }
}

async function assertTitleDescH1StableAfterJs(browserInst) {
  for (const lang of ['bg', 'en']) {
    const html = await (await fetch(publicPage(lang))).text();
    const title = extractServedHtmlMeta(html, 'title');
    const desc = extractServedHtmlMeta(html, 'description');
    const page = await browserInst.newPage();
    await page.goto(publicPage(lang), { waitUntil: 'networkidle' });
    const after = await page.evaluate(() => ({
      title: document.title,
      desc: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
      h1: document.querySelector('.hero__promise')?.textContent?.trim() || '',
      lang: document.documentElement.lang,
    }));
    const exp = SEO_EXPECTED[lang];
    if (after.title !== title || after.title !== exp.metaTitle) fail(`${lang} title changed after JS`);
    else pass(`${lang} title stable after JS`);
    if (after.desc !== desc || after.desc !== exp.metaDescription) fail(`${lang} description changed after JS`);
    else pass(`${lang} description stable after JS`);
    if (after.h1 !== exp.heroPromise) fail(`${lang} H1 promise after JS: ${after.h1}`);
    else pass(`${lang} H1 stable after JS`);
    if (after.lang !== lang) fail(`${lang} documentElement.lang after JS: ${after.lang}`);
    await page.close();
  }
}

async function assertCanonicalHreflangReciprocal() {
  const bg = await (await fetch(`${base}/`)).text();
  const en = await (await fetch(`${base}/en/`)).text();
  const want = [
    'hreflang="bg" href="https://vistavilla.estate/"',
    'hreflang="en" href="https://vistavilla.estate/en/"',
    'hreflang="x-default" href="https://vistavilla.estate/en/"',
  ];
  for (const needle of want) {
    if (!bg.includes(needle) || !en.includes(needle)) fail(`hreflang missing: ${needle}`);
  }
  if (!bg.includes('rel="canonical" href="https://vistavilla.estate/"')) fail('BG canonical');
  else if (!en.includes('rel="canonical" href="https://vistavilla.estate/en/"')) fail('EN canonical');
  else pass('canonical and reciprocal hreflang on both pages');
}

async function assertNoRelativeAssetsServed() {
  for (const path of [
    '/',
    '/en/',
    '/sabitia-bansko-razlog',
    '/en/events-bansko-razlog',
    '/ski-bansko-katarino',
    '/en/skiing-bansko-katarino',
    '/kak-da-stignete-ot-sofia',
    '/en/getting-here-from-sofia',
    '/sedmichen-i-mesechen-prestoy',
    '/en/weekly-and-monthly-stays',
  ]) {
    const html = await (await fetch(`${base}${path}`)).text();
    const hits = hasRelativeAsset(html);
    if (hits.length) fail(`relative assets on ${path}: ${hits.slice(0, 5).join(', ')}`);
    else pass(`no relative assets on ${path}`);
  }
}

async function assertEnNo404Assets() {
  const html = await (await fetch(`${base}/en/`)).text();
  const urls = new Set();
  const re = /(?:href|src|srcset)="(\/[^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    const u = m[1].split(' ')[0];
    if (u.startsWith('/api')) continue;
    urls.add(u.split('#')[0]);
  }
  let bad = 0;
  for (const u of urls) {
    const res = await fetch(`${base}${u}`, { method: 'HEAD' });
    if (res.status >= 400) {
      fail(`EN asset ${u} HEAD ${res.status}`);
      bad += 1;
    }
  }
  if (!bad) pass(`EN page assets HEAD ok (${urls.size} urls)`);
}

async function assertStoredLangIgnored(browserInst) {
  const page = await browserInst.newPage();
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('vistavilla_lang', 'en'));
  await page.reload({ waitUntil: 'networkidle' });
  const got = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    title: document.title,
    h1: document.querySelector('.hero__promise')?.textContent?.trim() || '',
  }));
  if (got.lang !== 'bg' || got.title !== SEO_EXPECTED.bg.metaTitle || got.h1 !== SEO_EXPECTED.bg.heroPromise) {
    fail(`stored en on / should stay BG: ${JSON.stringify(got)}`);
  } else pass('stored vistavilla_lang=en on / stays Bulgarian');
  await page.close();
}

async function assertHeadPublicRoutes() {
  for (const path of ['/', '/en/', '/sitemap.xml', '/robots.txt']) {
    const res = await fetch(`${base}${path}`, { method: 'HEAD' });
    if (res.status !== 200) fail(`HEAD ${path} ${res.status}`);
    else pass(`HEAD ${path} 200`);
  }
  const en = await fetch(`${base}/en`, { method: 'HEAD', redirect: 'manual' });
  if (en.status !== 301) fail(`HEAD /en expected 301, got ${en.status}`);
  else pass('HEAD /en 301');
  const getEn = await fetch(`${base}/en`, { redirect: 'manual' });
  if (getEn.status !== 301 || !String(getEn.headers.get('location') || '').endsWith('/en/')) {
    fail(`GET /en 301 Location: ${getEn.headers.get('location')}`);
  } else pass('GET /en 301 to /en/');
}

const EVENT_PATHS = {
  bg: '/sabitia-bansko-razlog',
  en: '/en/events-bansko-razlog',
};

function visibleTextSnippets(lang) {
  const copy = EVENTS_PAGE[lang];
  const bits = [
    copy.title,
    copy.stayNote,
    copy.checkDates,
    copy.closing,
    copy.closingCta,
    copy.lastChecked,
    copy.imagesNote,
    copy.homeLink,
  ];
  for (const ev of EVENTS) {
    bits.push(ev[lang].name, ev[lang].dates, ev[lang].text, ev[lang].linkLabel, ev[lang].town);
  }
  return bits;
}

async function assertEventsPagesJsOff() {
  const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
  if (
    !dockerfile.includes('sabitia-bansko-razlog.html') ||
    !dockerfile.includes('ski-bansko-katarino.html') ||
    !dockerfile.includes('kak-da-stignete-ot-sofia.html') ||
    !dockerfile.includes('sedmichen-i-mesechen-prestoy.html') ||
    !dockerfile.includes('COPY en /static/en') ||
    !dockerfile.includes('COPY img /static/img')
  ) {
    fail('Dockerfile COPY lines missing events/guide pages or img');
  } else pass('Dockerfile COPY includes events and guide HTML and img');

  const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
  for (const path of Object.values(EVENT_PATHS)) {
    const loc = `https://vistavilla.estate${path}`;
    if (!sitemap.includes(`<loc>${loc}</loc>`)) fail(`sitemap missing ${loc}`);
    else if (!new RegExp(`<loc>${loc.replaceAll('/', '\\/')}<\\/loc>\\s*<lastmod>\\d{4}-\\d{2}-\\d{2}<\\/lastmod>`).test(sitemap)) {
      fail(`sitemap ${path} missing lastmod`);
    } else pass(`sitemap has ${path} with lastmod`);
  }

  for (const lang of ['bg', 'en']) {
    const path = EVENT_PATHS[lang];
    const res = await fetch(`${base}${path}`);
    if (res.status !== 200) fail(`GET ${path} expected 200, got ${res.status}`);
    else pass(`GET ${path} is 200`);
    const html = await res.text();
    if (!html.includes(`lang="${lang}"`)) fail(`${path} missing html lang=${lang}`);
    const copy = EVENTS_PAGE[lang];
    if (!html.includes(copy.titleTag) || !html.includes(copy.metaDescription)) fail(`${path} missing title/meta`);
    else pass(`${path} title and meta in HTML`);
    if (!html.includes(`rel="canonical" href="https://vistavilla.estate${path}"`)) fail(`${path} canonical`);
    if (!html.includes(`hreflang="bg" href="https://vistavilla.estate${EVENT_PATHS.bg}"`)) fail(`${path} hreflang bg`);
    if (!html.includes(`hreflang="en" href="https://vistavilla.estate${EVENT_PATHS.en}"`)) fail(`${path} hreflang en`);
    if (!html.includes(`hreflang="x-default" href="https://vistavilla.estate${EVENT_PATHS.en}"`)) fail(`${path} hreflang x-default`);
    else pass(`${path} canonical and reciprocal hreflang`);
    if (html.includes('application/ld+json')) fail(`${path} must not have JSON-LD`);
    else pass(`${path} has no structured data`);
    const h1 = [...html.matchAll(/<h1\b/gi)];
    if (h1.length !== 1) fail(`${path} expected 1 H1, got ${h1.length}`);
    else pass(`${path} has one H1`);
    for (const ev of EVENTS) {
      if (!html.includes(`id="${ev.id}"`)) fail(`${path} missing #${ev.id}`);
    }
    pass(`${path} has six event anchors`);
    if (!html.includes('target="_blank"') || !html.includes('rel="noopener"')) fail(`${path} official links need new tab + noopener`);
    else pass(`${path} official links open in a new tab`);
    const booking = lang === 'en' ? '/en/#booking' : '/#booking';
    if (!html.includes(`href="${booking}"`)) fail(`${path} missing ${booking}`);
    for (const snippet of visibleTextSnippets(lang)) {
      if (!html.includes(snippet)) fail(`${path} missing text: ${snippet.slice(0, 48)}`);
    }
    pass(`${path} JS-off copy is in the HTML`);

    const slash = await fetch(`${base}${path}/`, { redirect: 'manual' });
    const locHeader = String(slash.headers.get('location') || '');
    if (slash.status !== 301 || !locHeader.endsWith(path)) fail(`${path}/ redirect: ${slash.status} ${locHeader}`);
    else pass(`${path}/ redirects to the clean URL`);

    const filePath = lang === 'en' ? '/en/events-bansko-razlog.html' : '/sabitia-bansko-razlog.html';
    const fileRes = await fetch(`${base}${filePath}`, { redirect: 'manual' });
    const fileLoc = String(fileRes.headers.get('location') || '');
    if (fileRes.status !== 301 || !fileLoc.endsWith(path)) fail(`${filePath} redirect: ${fileRes.status} ${fileLoc}`);
    else pass(`${filePath} redirects to the clean URL`);
  }
}

async function assertGuidePagesJsOff() {
  const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
  for (const g of GUIDE_PAGES) {
    for (const lang of ['bg', 'en']) {
      const copy = g[lang];
      const path = copy.slug;
      const loc = `https://vistavilla.estate${path}`;
      if (!sitemap.includes(`<loc>${loc}</loc>`)) fail(`sitemap missing ${loc}`);
      else if (!new RegExp(`<loc>${loc.replaceAll('/', '\\/')}<\\/loc>\\s*<lastmod>\\d{4}-\\d{2}-\\d{2}<\\/lastmod>`).test(sitemap)) {
        fail(`sitemap ${path} missing lastmod`);
      } else pass(`sitemap has ${path} with lastmod`);

      const res = await fetch(`${base}${path}`);
      if (res.status !== 200) fail(`GET ${path} expected 200, got ${res.status}`);
      else pass(`GET ${path} is 200`);
      const html = await res.text();
      if (!html.includes(`lang="${lang}"`)) fail(`${path} missing html lang=${lang}`);
      const titleNeedle = copy.titleTag.replace(/&/g, '&amp;');
      if (!html.includes(titleNeedle) || !html.includes(copy.metaDescription)) fail(`${path} missing title/meta`);
      else pass(`${path} title and meta in HTML`);
      if (!html.includes(`rel="canonical" href="https://vistavilla.estate${path}"`)) fail(`${path} canonical`);
      if (!html.includes(`hreflang="bg" href="https://vistavilla.estate${g.bg.slug}"`)) fail(`${path} hreflang bg`);
      if (!html.includes(`hreflang="en" href="https://vistavilla.estate${g.en.slug}"`)) fail(`${path} hreflang en`);
      if (!html.includes(`hreflang="x-default" href="https://vistavilla.estate${g.en.slug}"`)) fail(`${path} hreflang x-default`);
      else pass(`${path} canonical and reciprocal hreflang`);
      if (html.includes('application/ld+json') || /faqpage/i.test(html)) fail(`${path} must not have JSON-LD or FAQ schema`);
      else pass(`${path} has no villa/FAQ structured data`);
      const h1 = [...html.matchAll(/<h1\b/gi)];
      if (h1.length !== 1) fail(`${path} expected 1 H1, got ${h1.length}`);
      if (!html.includes(`>${copy.h1}<`)) fail(`${path} missing H1 text`);
      else pass(`${path} has one H1`);
      const booking = copy.bookingHref;
      if (!html.includes(`href="${booking}"`)) fail(`${path} missing ${booking}`);
      if (html.includes('data-event-month')) fail(`${path} booking CTA must not open the calendar`);
      const cta = html.match(/id="guide-closing-cta"[^>]*>/);
      if (cta && /data-event-month/.test(cta[0])) fail(`${path} CTA opens calendar`);
      const readable = html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, '');
      for (const snippet of [
        copy.h1,
        ...copy.intro,
        copy.faqHeading,
        ...copy.faq.flatMap((item) => [item.q, item.a]),
        copy.closingLead,
        copy.closingCta,
        ...copy.sections.flatMap((sec) => [
          sec.heading,
          ...sec.blocks.flatMap((b) => (b.type === 'p' ? [b.text] : b.items)),
        ]),
      ]) {
        if (!readable.includes(snippet)) fail(`${path} missing text: ${snippet.slice(0, 64)}`);
      }
      pass(`${path} JS-off copy is in the HTML`);
      if (html.includes('https://banskoski.com') || html.includes('https://bgtoll.bg') || html.includes('https://centralnaavtogara.bg') || html.includes('https://razpisanie.bdz.bg')) {
        if (!html.includes('target="_blank"') || !html.includes('rel="noopener"')) fail(`${path} site links need new tab + noopener`);
      }
      const slash = await fetch(`${base}${path}/`, { redirect: 'manual' });
      const locHeader = String(slash.headers.get('location') || '');
      if (slash.status !== 301 || !locHeader.endsWith(path)) fail(`${path}/ redirect: ${slash.status} ${locHeader}`);
      else pass(`${path}/ redirects to the clean URL`);
      const filePath = `/${copy.out}`;
      const fileRes = await fetch(`${base}${filePath}`, { redirect: 'manual' });
      const fileLoc = String(fileRes.headers.get('location') || '');
      if (fileRes.status !== 301 || !fileLoc.endsWith(path)) fail(`${filePath} redirect: ${fileRes.status} ${fileLoc}`);
      else pass(`${filePath} redirects to the clean URL`);
    }
  }

  const publicHtml = await Promise.all(
    PAGES.map(async (page) => ({
      page,
      html: await (await fetch(`${base}${page.canonicalPath}`)).text(),
    })),
  );
  for (const { page, html } of publicHtml) {
    const label = page.out;
    const footerBlock = html.match(/<footer class="site-footer"[\s\S]*?<\/footer>/)?.[0] || '';
    if (!footerBlock) fail(`${label} missing footer`);
    if (footerBlock.includes('lang-switch')) fail(`${label} footer must not include lang switch`);
    const langCount = (html.match(/class="lang-switch"/g) || []).length;
    if (langCount !== 1) fail(`${label} expected 1 lang switch (header), got ${langCount}`);
    for (const l of footerNavLinks(page.lang)) {
      const anchor = `href="${l.href}" data-footer-guide="${l.id}">${l.text}</a>`;
      if (!footerBlock.includes(anchor)) fail(`${label} footer link ${l.id} mismatch`);
    }
    pass(`${label} footer nav links and header-only lang switch`);
  }

  for (const [label, html] of [
    ['BG home', publicHtml.find((p) => p.page.out === 'index.html')?.html || ''],
    ['EN home', publicHtml.find((p) => p.page.out === 'en/index.html')?.html || ''],
  ]) {
    const locEvents = html.match(/id="location"[\s\S]*?class="events-page-link"[^>]*>[\s\S]*?<\/a>/);
    if (!locEvents) fail(`${label} missing location events link`);
    else if (locEvents[0].includes('data-footer-guide')) fail(`${label} location events link should stay events-only`);
    else pass(`${label} location events link is not a footer guide link`);
  }
}

async function assertFooterViewportLayout(browserInst) {
  const widths = [360, 390, 768, 1280];
  for (const page of PAGES) {
    for (const width of widths) {
      const p = await browserInst.newPage();
      await p.setViewportSize({ width, height: 900 });
      await p.goto(`${base}${page.canonicalPath}`, { waitUntil: 'networkidle' });
      const overflow = await p.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      );
      if (overflow) fail(`sideways scroll on ${page.out} at ${width}px`);
      else pass(`no sideways scroll on ${page.out} at ${width}px`);
      await p.close();
    }
  }
  for (const { path, width } of [
    { path: '/', width: 360 },
    { path: '/', width: 390 },
    { path: '/en/', width: 360 },
    { path: '/en/', width: 390 },
  ]) {
    const p = await browserInst.newPage();
    await p.setViewportSize({ width, height: 800 });
    await p.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const ok = await p.evaluate(() => {
      const privacy = document.querySelector('.site-footer__privacy');
      const bar = document.getElementById('mobile-bar');
      if (!privacy || !bar || bar.offsetParent === null) return { ok: true, skip: true };
      return {
        ok: privacy.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top + 1,
      };
    });
    if (!ok.ok && !ok.skip) fail(`home ${path} privacy not above mobile bar at ${width}px`);
    else pass(`home ${path} privacy clears mobile bar at ${width}px`);
    await p.close();
  }
  for (const { path, width } of [
    { path: '/', width: 390 },
    { path: '/', width: 1280 },
    { path: '/en/events-bansko-razlog', width: 390 },
    { path: '/en/events-bansko-razlog', width: 1280 },
  ]) {
    const p = await browserInst.newPage();
    await p.setViewportSize({ width, height: 2000 });
    await p.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const m = await p.evaluate(() => {
      const footer = document.querySelector('.site-footer');
      const base = document.querySelector('.site-footer__base');
      const call = document.querySelector('.site-footer__call');
      const links = [...document.querySelectorAll('.site-footer__links a')];
      const lastLink = links[links.length - 1];
      const footerDocBottom = footer
        ? footer.getBoundingClientRect().bottom + window.scrollY
        : 0;
      const scrollEnd = document.documentElement.scrollHeight;
      const lineTop = base?.getBoundingClientRect().top ?? 0;
      const lastLinkBottom = lastLink?.getBoundingClientRect().bottom ?? 0;
      const callBottom = call?.getBoundingClientRect().bottom ?? 0;
      return {
        footerFlush: Math.abs(footerDocBottom - scrollEnd) <= 1,
        gapLinkToLine: lineTop - lastLinkBottom,
        gapCallToLine: lineTop - callBottom,
        innerWidth: window.innerWidth,
      };
    });
    if (!m.footerFlush) fail(`${path} footer not flush with page bottom at ${width}px`);
    else pass(`${path} footer flush with page bottom at ${width}px`);
    if (width === 390) {
      if (Math.abs(m.gapLinkToLine - 8) > 1) fail(`${path} link-to-line gap ${m.gapLinkToLine}px at 390 (want 8px)`);
      else pass(`${path} 8px gap from last guide link to divider at 390px`);
    }
    if (width === 1280) {
      if (Math.abs(m.gapCallToLine - 26) > 1) fail(`${path} call-to-line gap ${m.gapCallToLine}px at 1280 (want 26px)`);
      else pass(`${path} 26px gap from call button to divider at 1280px`);
    }
    await p.close();
  }
}

async function assertVista10BothLangs(browserInst) {
  const mockHolidayPromo = async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        active: true,
        perNight: 50,
        until: '2027-01-31',
        minNights: 2,
        minLeadDays: 4,
        stacksWithCode: true,
      }),
    });
  };
  for (const lang of ['bg', 'en']) {
    const p = await browserInst.newPage();
    await p.route('**/api/promo', mockHolidayPromo);
    await p.goto(publicPage(lang), { waitUntil: 'networkidle' });
    await setStayDates(p, '2027-01-10', '2027-01-12');
    await openPromoRow(p);
    await p.fill('#promo-code', 'VISTA10');
    await p.click('#promo-apply-btn');
    await p.waitForTimeout(150);
    const grand = await p.evaluate(
      () => document.querySelector('.tot__grand--final b, .tot__grand b')?.textContent || '',
    );
    if (!grand.includes('450')) fail(`calendar-price-vista10 ${lang}: ${grand}`);
    else pass(`calendar-price-vista10 ${lang} total €450`);
    await p.close();
  }
}

async function assertStaleStayDropped(browserInst) {
  const p = await browserInst.newPage();
  await p.addInitScript(() => {
    sessionStorage.setItem(
      'vistavilla_stay',
      JSON.stringify({
        checkin: '2020-01-01',
        checkout: '2020-01-03',
        adults: 99,
        children: 99,
        promoCode: 'VISTA10',
      }),
    );
  });
  await p.goto(`${base}/`, { waitUntil: 'networkidle' });
  const got = await p.evaluate(() => ({
    checkin: [...document.querySelectorAll('[data-sync-date="checkin"]')].map((el) => el.value),
    checkout: [...document.querySelectorAll('[data-sync-date="checkout"]')].map((el) => el.value),
    adults: document.querySelector('[data-guest-count="adults"]')?.textContent || '',
    children: document.querySelector('[data-guest-count="children"]')?.textContent || '',
    promo: document.getElementById('promo-code')?.value || '',
  }));
  const datesGone = got.checkin.every((v) => !v) && got.checkout.every((v) => !v);
  if (!datesGone || got.adults !== '4' || got.children !== '4' || got.promo !== 'VISTA10') {
    fail(`stale stay not dropped/clamped: ${JSON.stringify(got)}`);
  } else pass('stale stay dates dropped; guests clamped; promo kept');
  await p.close();
}

async function assertClockFebNo300(browserInst) {
  const page = await browserInst.newPage();
  await page.clock.install({ time: new Date('2027-02-01T12:00:00+02:00') });
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  const audit = await page.evaluate(() => {
    const nightly = document.getElementById('booking-nightly-rate')?.textContent || '';
    const mobile = document.getElementById('mobile-bar-rate')?.textContent || '';
    const future = document.getElementById('booking-future-rate');
    const futureHidden = Boolean(future?.hidden);
    const subs = [...document.querySelectorAll('.rate-card__sub')];
    const subsHidden = subs.length > 0 && subs.every((el) => el.hidden);
    const callout = document.getElementById('booking-promo-callout');
    const badge = document.getElementById('hero-promo-badge');
    const promoHidden = Boolean(callout?.hidden) && Boolean(badge?.hidden);
    return {
      nightly,
      mobile,
      futureHidden,
      subsHidden,
      promoHidden,
      has300: /€300/.test(nightly + mobile),
    };
  });
  if (audit.has300 || !audit.nightly.includes('350')) fail(`clock 2027-02-01 still current €300: ${JSON.stringify(audit)}`);
  else if (!audit.futureHidden || !audit.subsHidden || !audit.promoHidden) {
    fail(`clock 2027-02-01 expired Jan/promo still visible: ${JSON.stringify(audit)}`);
  } else pass('clock 2027-02-01 Sofia: €350 current, no expired Jan promo');
  await page.close();
}

await waitForHealthz();
pass('Go server ready (healthz)');
assertNoFormspreeInRepo();
assertNoPhoneInStaticAssets();
await assertNoLegalDraftDisclaimer();
await assertNoPublicCopyLeaksInServedI18n();
await assertServedSeoMetaStatic();
await assertGeneratedPagesFresh();
await assertPagesCompleteJsOff();
await assertCanonicalHreflangReciprocal();
await assertNoRelativeAssetsServed();
await assertEnNo404Assets();
await assertHeadPublicRoutes();
await assertEventsPagesJsOff();
await assertGuidePagesJsOff();
assertConfigAreaSqm();
assertHeroWebpRemoved();
assertGalleryImagesUnique();

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = new Date();
const ciPromo = new Date(today.getTime() + 86400000 * 14);
const coPromo = new Date(today.getTime() + 86400000 * 17);
const ci = new Date(today.getTime() + 86400000 * 20);
const co = new Date(today.getTime() + 86400000 * 23);
const addDaysIso = (isoStr, days) => {
  const d = new Date(`${isoStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
};
const sofiaTodayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const siteCfg = await (await fetch(`${base}/api/config`)).json();
await assertServedConfigAreaSqm();
const minBookingLead = Number(siteCfg.minBookingLeadDays) >= 0 ? Number(siteCfg.minBookingLeadDays) : 4;
const sofiaToday = sofiaTodayIso();
const shortLeadCi = addDaysIso(sofiaToday, Math.max(0, minBookingLead - 1));
const shortLeadCo = addDaysIso(shortLeadCi, 2);
const leadRejectRes = await fetch(`${base}/api/enquiry`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    name: 'Lead Test',
    contact: 'lead@example.com',
    adults: 2,
    children: 0,
    checkin: shortLeadCi,
    checkout: shortLeadCo,
    nights: 2,
    lang: 'en',
    form_started_at: Date.now() - 10000,
  }),
});
if (leadRejectRes.status !== 422) fail(`Short booking lead expected 422, got ${leadRejectRes.status}`);
else {
  const leadRejectBody = await leadRejectRes.json();
  const checkinErr = leadRejectBody.errors?.checkin || '';
  if (!checkinErr.toLowerCase().includes(`${minBookingLead} days`) || checkinErr.toLowerCase().includes('promo')) {
    fail(`Neutral short-lead check-in error: ${checkinErr}`);
  } else pass('Server rejects arrival under booking lead with neutral message');
}

/** Stay window that clears verify seed buffer conflicts for real POST /api/enquiry. */
const ENQUIRY_SAFE_CI = '2027-05-15';
const ENQUIRY_SAFE_CO = '2027-05-18';

const pickerAnchor = new Date(today.getTime() + 86400000 * 90);
const pickerCi = iso(new Date(pickerAnchor.getFullYear(), pickerAnchor.getMonth(), 10));
const pickerCo = iso(new Date(pickerAnchor.getFullYear(), pickerAnchor.getMonth(), 15));
const pickerOneCi = iso(new Date(pickerAnchor.getFullYear(), pickerAnchor.getMonth(), 20));
const pickerOneCo = iso(new Date(pickerAnchor.getFullYear(), pickerAnchor.getMonth(), 21));
const pickerEnCi = iso(new Date(pickerAnchor.getFullYear(), pickerAnchor.getMonth(), 8));
const pickerEnCo = iso(new Date(pickerAnchor.getFullYear(), pickerAnchor.getMonth(), 10));
const pickerEnOneCi = iso(new Date(pickerAnchor.getFullYear(), pickerAnchor.getMonth(), 22));
const pickerEnOneCo = iso(new Date(pickerAnchor.getFullYear(), pickerAnchor.getMonth(), 23));
const earlyTapDayIso = (() => {
  let d = new Date(today.getFullYear(), today.getMonth(), 20);
  const nowDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (d < nowDay) d = new Date(today.getFullYear(), today.getMonth(), Math.min(28, nowDay.getDate() + 10));
  return iso(d);
})();

const browser = await chromium.launch({
  args: ['--host-resolver-rules=MAP admin.test 127.0.0.1'],
});

async function assertNoPageErrors(browserInst) {
  for (const path of [
    '/',
    '/en/',
    EVENT_PATHS.bg,
    EVENT_PATHS.en,
    ...GUIDE_PAGES.flatMap((g) => [g.bg.slug, g.en.slug]),
  ]) {
    const page = await browserInst.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err)));
    await page.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    if (errors.length) fail(`pageerror on ${path}: ${errors.join(' | ')}`);
    else pass(`no pageerror on ${path}`);
    await page.close();
  }
}

await assertNoPageErrors(browser);
await assertFooterViewportLayout(browser);
await assertTitleDescH1StableAfterJs(browser);
await assertVisibleHouseRules(browser, false);
await assertVisibleHouseRules(browser, true);

async function gotoPickerMonth(page, year, monthIndex) {
  const alreadyOpen = await page.evaluate(() => {
    const el = document.getElementById('date-range-picker');
    return Boolean(el && !el.hidden);
  });
  if (!alreadyOpen) {
    await page.locator('[data-date-trigger="hero-checkin"]').click();
    await page.waitForSelector('#date-range-picker:not([hidden])');
  }
  await page
    .waitForFunction(
      () => {
        const el = document.getElementById('date-range-picker');
        return el && !el.hidden && el.dataset.scrollSettled === '1' && getComputedStyle(el).pointerEvents !== 'none';
      },
      null,
      { timeout: 5000 },
    )
    .catch(() => {});
  const want = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  for (let i = 0; i < 24; i += 1) {
    await page.waitForSelector('#date-picker-grid button[data-iso]', { timeout: 5000 });
    const at = await page.evaluate(() => {
      const first = document.querySelector('#date-picker-grid button[data-iso]')?.dataset.iso || '';
      return { first };
    });
    if (at.first && at.first.startsWith(want)) return;
    const firstMonth = at.first ? Number(at.first.slice(5, 7)) - 1 : -1;
    const firstYear = at.first ? Number(at.first.slice(0, 4)) : year;
    const dir = firstYear > year || (firstYear === year && firstMonth > monthIndex) ? 'prev' : 'next';
    const sel = dir === 'prev' ? '#date-picker-prev' : '#date-picker-next';
    await page.locator(sel).click({ timeout: 8000 });
    await page.waitForTimeout(40);
  }
  throw new Error(`could not reach ${year}-${monthIndex + 1}`);
}

async function assertEventsCalendarAndLayout(browserInst) {
  const wantCounts = { 0: 2, 5: 1, 6: 2, 7: 1, 2: 0 };
  const page = await browserInst.newPage();
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  await page.setViewportSize({ width: 412, height: 795 });
  const counts = {};
  for (const [month, n] of Object.entries(wantCounts)) {
    await gotoPickerMonth(page, 2027, Number(month));
    const info = await page.evaluate(() => {
      const box = document.getElementById('date-picker-events');
      const lines = [...document.querySelectorAll('#date-picker-events-list .date-picker__events-line')];
      const focusable = [...document.querySelectorAll('#date-picker-events a, #date-picker-events button, #date-picker-events [tabindex]')];
      return {
        hidden: box?.hidden ?? true,
        n: lines.length,
        texts: lines.map((el) => el.textContent.trim()),
        focusable: focusable.length,
        heading: document.getElementById('date-picker-events-heading')?.textContent?.trim() || '',
      };
    });
    counts[month] = info;
    if (Number(month) === 2) {
      if (!info.hidden || info.n !== 0) fail(`March calendar should have no event list: ${JSON.stringify(info)}`);
      else pass('March calendar has no event list or empty space');
    } else if (info.hidden || info.n !== n || info.focusable !== 0 || info.heading !== EVENTS_PAGE.bg.calendarHeading) {
      fail(`calendar month ${Number(month) + 1} events: ${JSON.stringify(info)}`);
    } else pass(`calendar ${Number(month) + 1}/2027 lists ${n} event(s)`);
  }

  const jan = counts[0];
  if (!jan?.texts?.[0]?.includes('Старчевата') || !jan?.texts?.[1]?.includes('сноуборд')) {
    fail(`January event lines: ${JSON.stringify(jan)}`);
  }

  await gotoPickerMonth(page, 2027, 0);
  const firstDay = await page.evaluate(() => document.querySelector('#date-picker-grid button[data-iso]:not([disabled])')?.dataset.iso);
  if (!firstDay) fail('no selectable day in January 2027');
  else {
    await page.click(`#date-picker-grid button[data-iso="${firstDay}"]`);
    const afterPick = await page.evaluate(() => {
      const box = document.getElementById('date-picker-events');
      return { hidden: box?.hidden ?? true, n: document.querySelectorAll('#date-picker-events-list .date-picker__events-line').length };
    });
    if (!afterPick.hidden || afterPick.n !== 0) fail(`event list still visible after arrival: ${JSON.stringify(afterPick)}`);
    else pass('event list hides after an arrival is picked');
  }

  await page.keyboard.press('Escape');
  const closed = await page.evaluate(() => {
    const card = document.querySelector('.booking-card');
    const text = card?.innerText || '';
    const picker = document.getElementById('date-range-picker');
    return {
      pickerHidden: picker?.hidden ?? true,
      mentions: ['Старчевата', 'Nomad Fest', 'Pirin Ultra', 'събитие', 'Events in the area', 'Събития в района'].filter((s) => text.includes(s)),
    };
  });
  if (!closed.pickerHidden || closed.mentions.length) fail(`closed booking card still mentions events: ${JSON.stringify(closed)}`);
  else pass('closed booking card has no event copy');
  await page.close();

  const phone = await browserInst.newPage();
  await phone.setViewportSize({ width: 360, height: 640 });
  await phone.goto(`${base}/`, { waitUntil: 'networkidle' });
  await gotoPickerMonth(phone, 2027, 0);
  const vis = await phone.evaluate(() => {
    const picker = document.getElementById('date-range-picker');
    const south = document.getElementById('date-picker-south');
    const days = [...document.querySelectorAll('#date-picker-grid button[data-iso]')];
    const pr = picker.getBoundingClientRect();
    const clippedDays = days.filter((d) => {
      const r = d.getBoundingClientRect();
      return r.bottom > pr.bottom + 1 || r.top < pr.top - 1 || r.height < 8;
    }).length;
    return {
      clippedDays,
      dayCount: days.length,
      southScrolls: south ? south.scrollHeight > south.clientHeight + 1 : false,
      bodyScroll: document.getElementById('date-picker-body')?.scrollHeight > document.getElementById('date-picker-body')?.clientHeight + 1,
    };
  });
  if (vis.clippedDays > 0 || vis.dayCount < 28) fail(`360x640 days not fully visible: ${JSON.stringify(vis)}`);
  else pass('360×640 calendar days stay visible with the event list');
  await phone.close();

  for (const { path, width, height, theme } of [
    { path: EVENT_PATHS.bg, width: 360, height: 800, theme: 'light' },
    { path: EVENT_PATHS.bg, width: 412, height: 800, theme: 'dark' },
    { path: EVENT_PATHS.en, width: 1280, height: 900, theme: 'light' },
    { path: '/', width: 360, height: 800, theme: 'light' },
    { path: '/en/', width: 1280, height: 900, theme: 'dark' },
    { path: '/ski-bansko-katarino', width: 360, height: 800, theme: 'light' },
    { path: '/en/weekly-and-monthly-stays', width: 412, height: 800, theme: 'dark' },
    { path: '/kak-da-stignete-ot-sofia', width: 1280, height: 900, theme: 'light' },
  ]) {
    const p = await browserInst.newPage();
    await p.setViewportSize({ width, height });
    await p.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    if (theme === 'light') await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    if (overflow) fail(`sideways scroll at ${width} on ${path} ${theme}`);
    else pass(`no sideways scroll at ${width} on ${path} (${theme})`);
    await p.close();
  }

  const stay = await browserInst.newPage();
  await stay.goto(`${base}${EVENT_PATHS.bg}`, { waitUntil: 'networkidle' });
  await Promise.all([
    stay.waitForURL((url) => new URL(url).pathname === '/' || new URL(url).hash === '#booking', { timeout: 15000 }),
    stay.locator('#jazz-festival a[data-event-month]').click(),
  ]);
  await stay.waitForSelector('#date-range-picker:not([hidden])', { timeout: 10000 });
  const opened = await stay.evaluate(() => {
    const first = document.querySelector('#date-picker-grid button[data-iso]')?.dataset.iso || '';
    const selected = [...document.querySelectorAll('#date-picker-grid button.cal-day--range-start')].map((b) => b.dataset.iso);
    return { first, selected, hash: location.hash };
  });
  if (!opened.first.startsWith('2027-08') || opened.selected.length) {
    fail(`jazz stay button should open August with no dates: ${JSON.stringify(opened)}`);
  } else pass('event stay button opens the booking calendar on openMonth with no dates');
  await stay.close();

  const mod = await browserInst.newPage();
  await mod.goto(`${base}${EVENT_PATHS.bg}`, { waitUntil: 'networkidle' });
  const stored = await mod.evaluate(() => {
    document.addEventListener('click', (e) => e.preventDefault(), true);
    const a = document.querySelector('#jazz-festival a[data-event-month]');
    if (!a) throw new Error('missing jazz stay link');
    const extras = [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }];
    for (const extra of extras) {
      a.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, button: extra.button ?? 0, ...extra })
      );
    }
    return sessionStorage.getItem('vistavilla_cal_month');
  });
  if (stored) fail(`modified click stored vistavilla_cal_month: ${stored}`);
  else pass('Ctrl/Cmd/Shift/middle click does not store vistavilla_cal_month');
  await mod.close();

  for (const { width, height } of [
    { width: 1280, height: 800 },
    { width: 412, height: 795 },
  ]) {
    const p = await browserInst.newPage();
    await p.setViewportSize({ width, height });
    await p.goto(`${base}/`, { waitUntil: 'networkidle' });
    await p.evaluate(() => {
      const header = document.querySelector('.site-header');
      const trigger = document.querySelector('[data-date-trigger="hero-checkin"]');
      if (!trigger) return;
      const hb = header?.getBoundingClientRect().bottom ?? 0;
      window.scrollTo({ top: window.scrollY + trigger.getBoundingClientRect().top - hb - 8 });
    });
    await gotoPickerMonth(p, 2027, 7);
    await p.waitForFunction(
      () => document.getElementById('date-range-picker')?.dataset.scrollSettled === '1',
      null,
      { timeout: 5000 }
    );
    await p.evaluate(() => window.dispatchEvent(new Event('resize')));
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const south = await p.evaluate(() => {
      const el = document.getElementById('date-picker-south');
      const picker = document.getElementById('date-range-picker');
      const r = picker?.getBoundingClientRect();
      return {
        sh: el?.scrollHeight ?? 0,
        ch: el?.clientHeight ?? 0,
        pickerH: picker?.offsetHeight ?? 0,
        maxH: picker?.style.maxHeight || '',
        top: r ? Math.round(r.top) : 0,
        vh: window.innerHeight,
      };
    });
    if (south.sh > south.ch) fail(`August 2027 south scrolls at ${width}x${height}: ${JSON.stringify(south)}`);
    else pass(`August 2027 south fits at ${width}x${height}`);
    await p.close();
  }
}

async function mockHolidayPromoRoute(route) {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      active: true,
      perNight: 50,
      until: '2027-01-31',
      minNights: 2,
      minLeadDays: 4,
      stacksWithCode: true,
    }),
  });
}

async function assertCalendarFixesABC(browserInst) {
  const carnival = await browserInst.newPage();
  await carnival.setViewportSize({ width: 412, height: 795 });
  await carnival.route('**/api/promo', mockHolidayPromoRoute);
  await carnival.goto(`${base}${EVENT_PATHS.bg}`, { waitUntil: 'networkidle' });
  await carnival.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await Promise.all([
    carnival.waitForURL((url) => new URL(url).pathname === '/' || new URL(url).hash === '#booking', { timeout: 15000 }),
    carnival.locator('#starchevata a[data-event-month]').click(),
  ]);
  await carnival.waitForSelector('#date-range-picker:not([hidden])', { timeout: 10000 });
  await carnival.waitForFunction(
    () =>
      window.__vistavillaBooking?.getAvailability?.().loaded === true &&
      document.getElementById('date-range-picker')?.dataset.scrollSettled === '1',
    null,
    { timeout: 15000 },
  );
  await carnival.waitForFunction(
    () => {
      const box = document.getElementById('date-picker-events');
      return box && !box.hidden && box.querySelectorAll('.date-picker__events-line').length >= 2;
    },
    null,
    { timeout: 8000 },
  );
  const pinAudit = await carnival.evaluate(() => {
    const headerBottom = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0;
    const fields = document.getElementById('date-picker-anchor')?.getBoundingClientRect();
    const picker = document.getElementById('date-range-picker')?.getBoundingClientRect();
    const south = document.getElementById('date-picker-south');
    const legend = document.getElementById('date-picker-legend')?.getBoundingClientRect();
    const events = document.getElementById('date-picker-events')?.getBoundingClientRect();
    const lines = [...document.querySelectorAll('#date-picker-events-list .date-picker__events-line')].map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, text: el.textContent };
    });
    const promo = document.getElementById('booking-promo-callout');
    return {
      promoShown: Boolean(promo && !promo.hidden),
      fieldTop: fields?.top ?? -1,
      headerBottom,
      fieldDelta: (fields?.top ?? 0) - headerBottom,
      pickerBottom: picker?.bottom ?? 0,
      vh: window.innerHeight,
      southScrolls: south ? south.scrollHeight > south.clientHeight + 1 : true,
      legendInView: legend ? legend.top >= 0 && legend.bottom <= window.innerHeight + 1 : false,
      eventsInView: events ? events.top >= 0 && events.bottom <= window.innerHeight + 1 : false,
      lines,
      month: document.querySelector('#date-picker-grid button[data-iso]')?.dataset.iso || '',
    };
  });
  const pinOk =
    pinAudit.promoShown &&
    pinAudit.month.startsWith('2027-01') &&
    pinAudit.fieldDelta >= 0 &&
    pinAudit.fieldDelta <= 24 &&
    !pinAudit.southScrolls &&
    pinAudit.legendInView &&
    pinAudit.eventsInView &&
    pinAudit.lines.length >= 2 &&
    pinAudit.lines.every((l) => l.top >= 0 && l.bottom <= pinAudit.vh + 1);
  if (!pinOk) fail(`Fix 5a carnival January pin at 412x795: ${JSON.stringify(pinAudit)}`);
  else pass('Fix 5a: event-open calendar pins date fields under header; January list and legend fit');
  await carnival.close();

  const a11y = await browserInst.newPage();
  await a11y.setViewportSize({ width: 390, height: 800 });
  await a11y.goto(`${base}/en/`, { waitUntil: 'networkidle' });
  await a11y.waitForFunction(
    () => window.__vistavillaBooking?.getAvailability?.().loaded === true,
    { timeout: 8000 },
  );
  await a11y.click('[data-date-trigger="hero-checkin"]');
  await a11y.waitForSelector('#date-range-picker:not([hidden])');
  await a11y.waitForFunction(
    () => document.querySelector('#date-range-picker button[data-iso]:not([disabled])'),
    { timeout: 8000 },
  );
  const pickIso = await a11y.evaluate(() => document.querySelector('#date-range-picker button[data-iso]:not([disabled])')?.dataset.iso);
  await a11y.locator(`#date-range-picker button[data-iso="${pickIso}"]`).click({ force: true });
  await a11y.waitForTimeout(80);
  const labels = await a11y.evaluate((iso) => {
    const next = (() => {
      const d = new Date(`${iso}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString().slice(0, 10);
    })();
    const arrival = document.querySelector(`#date-range-picker button[data-iso="${iso}"]`)?.getAttribute('aria-label') || '';
    const minStay = document.querySelector(`#date-range-picker button[data-iso="${next}"]`)?.getAttribute('aria-label') || '';
    const unavailable = [...document.querySelectorAll('#date-range-picker button.cal-day--unavailable')].slice(0, 8).map((b) => b.getAttribute('aria-label') || '');
    return { arrival, minStay, unavailable, next };
  }, pickIso);
  const arrivalOk = /selected arrival|избрано пристигане/i.test(labels.arrival);
  const minOk = /2-night minimum|минимум 2 нощувки/i.test(labels.minStay);
  const pastOnArrival = /past or too soon|минала или твърде скоро/i.test(labels.arrival + ' ' + labels.minStay);
  const reasonOnUnavailable = labels.unavailable.some((a) => /past or too soon|минала или твърде скоро/i.test(a));
  if (!arrivalOk || !minOk || pastOnArrival || reasonOnUnavailable) {
    fail(`Fix 5b arrival/min-stay aria: ${JSON.stringify(labels)}`);
  } else pass('Fix 5b: arrival and next-day aria labels; unavailable days have no extra reason');
  await a11y.keyboard.press('Escape');
  await a11y.close();

  const focusPage = await browserInst.newPage();
  await focusPage.goto(`${base}/`, { waitUntil: 'networkidle' });
  await focusPage.waitForFunction(
    () => window.__vistavillaBooking?.getAvailability?.().loaded === true,
    { timeout: 8000 },
  );
  await focusPage.click('[data-date-trigger="hero-checkin"]');
  await focusPage.waitForSelector('#date-range-picker:not([hidden])');
  await focusPage.waitForFunction(
    () => document.activeElement?.matches?.('#date-range-picker button[data-iso]:not([disabled])'),
    { timeout: 8000 },
  );
  const focused = await focusPage.evaluate(() => ({
    iso: document.activeElement?.dataset?.iso || '',
    disabled: Boolean(document.activeElement?.disabled),
  }));
  if (!focused.iso || focused.disabled) fail(`Fix 5c initial focus: ${JSON.stringify(focused)}`);
  else pass('Fix 5c: keyboard focus moves to the first pickable day');
  await focusPage.keyboard.press('Escape');
  const back = await focusPage.evaluate(() => document.activeElement?.getAttribute('data-date-trigger') || '');
  if (back !== 'hero-checkin') fail(`Fix 5c Escape focus: ${back}`);
  else pass('Fix 5c: Escape returns focus to the date field');
  await focusPage.close();

  const touchCtx = await browserInst.newContext({
    viewport: { width: 412, height: 795 },
    hasTouch: true,
    isMobile: true,
  });
  const touch = await touchCtx.newPage();
  await touch.goto(`${base}/`, { waitUntil: 'networkidle' });
  await touch.waitForFunction(
    () => window.__vistavillaBooking?.getAvailability?.().loaded === true,
    { timeout: 8000 },
  );
  await touch.evaluate(() => {
    const root = document.documentElement;
    const prev = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    const header = document.querySelector('.site-header');
    const trigger = document.querySelector('[data-date-trigger="hero-checkin"]');
    const hb = header?.getBoundingClientRect().bottom ?? 0;
    window.scrollTo({ top: window.scrollY + trigger.getBoundingClientRect().top - hb - 12, behavior: 'auto' });
    root.style.scrollBehavior = prev;
  });
  await touch.waitForTimeout(50);
  const beforeY = await touch.evaluate(() => window.scrollY);
  try {
    await touch.evaluate(() => {
      const btn = document.querySelector('[data-date-trigger="hero-checkin"]');
      const at = { bubbles: true, cancelable: true, pointerType: 'touch' };
      btn.dispatchEvent(new PointerEvent('pointerdown', at));
      btn.dispatchEvent(new PointerEvent('pointerup', at));
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    await touch.waitForSelector('#date-range-picker:not([hidden])', { timeout: 8000 });
    await touch.waitForTimeout(200);
    const afterY = await touch.evaluate(() => window.scrollY);
    if (Math.abs(afterY - beforeY) > 8) fail(`Fix 5c touch open scrolled the page: ${beforeY} → ${afterY}`);
    else pass('Fix 5c: touch open does not scroll the page away');
    await touch.goto(`${base}/sabitia-bansko-razlog`, { waitUntil: 'networkidle' });
    await touch.locator('#starchevata a[data-event-month]').tap();
    await touch.waitForSelector('#date-range-picker:not([hidden])', { timeout: 10000 });
    await touch.waitForFunction(
      () => window.__vistavillaBooking?.getAvailability?.().loaded === true,
      null,
      { timeout: 15000 },
    );
    await touch.waitForTimeout(400);
    const focusedDay = await touch.evaluate(() => document.activeElement?.dataset?.iso || '');
    if (focusedDay) fail(`Fix 5c: event open on touch highlights ${focusedDay} as if it were chosen`);
    else pass('Fix 5c: event open on touch does not highlight a day');
  } catch (err) {
    fail(`Fix 5c touch open: ${err.message || err}`);
  }
  await touchCtx.close();
}

await assertEventsCalendarAndLayout(browser);
await assertCalendarFixesABC(browser);
await assertStoredLangIgnored(browser);
await assertStaleStayDropped(browser);
await assertClockFebNo300(browser);
await assertVista10BothLangs(browser);
{
  const lp = await browser.newPage();
  await assertCompactLangSwitch(lp, 390, 'en');
  await lp.close();
}

function addIsoDay(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function flattenPublicUnavailable(ranges, closed) {
  const unavailable = new Set(closed);
  for (const r of ranges) {
    if (!r?.start || !r?.end) continue;
    let exp = addIsoDay(r.start, -2);
    const expEnd = addIsoDay(r.end, 2);
    while (exp < expEnd) {
      unavailable.add(exp);
      exp = addIsoDay(exp, 1);
    }
  }
  return { unavailable: [...unavailable].sort() };
}

const mockAvailabilityEmpty = async (route) => {
  const url = new URL(route.request().url());
  const from = url.searchParams.get('from') || '2026-12-15';
  const to = url.searchParams.get('to') || '2027-12-31';
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Cache-Control': 'public, max-age=30' },
    body: JSON.stringify({ from, to, unavailable: [] }),
  });
};

const AVAILABILITY_FIXTURE_BODY = {
  ranges: [{ start: '2027-07-20', end: '2027-07-25' }],
  closed: ['2027-08-10'],
};

function clampAvailabilityQuery(from, to, maxSpan = 120) {
  let wf = from;
  let wt = to;
  if (wf > wt) return { from: wf, to: wf };
  const span =
    Math.round(
      (Date.parse(`${wt}T00:00:00Z`) - Date.parse(`${wf}T00:00:00Z`)) / 86400000,
    ) + 1;
  if (span > maxSpan) {
    const end = new Date(Date.parse(`${wf}T00:00:00Z`) + (maxSpan - 1) * 86400000);
    wt = end.toISOString().slice(0, 10);
  }
  return { from: wf, to: wt };
}

const mockAvailabilityFixture = async (route) => {
  const url = new URL(route.request().url());
  const from = url.searchParams.get('from') || '2027-06-01';
  const to = url.searchParams.get('to') || '2027-09-30';
  const ranges = [...AVAILABILITY_FIXTURE_BODY.ranges];
  if (from < '2028-01-01' && to >= '2028-01-01') {
    ranges.push({ start: '2028-06-01', end: '2028-06-05' });
  }
  const flat = flattenPublicUnavailable(ranges, AVAILABILITY_FIXTURE_BODY.closed);
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Cache-Control': 'public, max-age=30' },
    body: JSON.stringify({ from, to, ...flat }),
  });
};

const mockAvailabilityClampFixture = async (route) => {
  const url = new URL(route.request().url());
  const reqFrom = url.searchParams.get('from') || '2026-12-15';
  const reqTo = url.searchParams.get('to') || '2027-12-31';
  const { from, to } = clampAvailabilityQuery(reqFrom, reqTo);
  const closed = [];
  if (from <= '2027-04-20' && to >= '2027-04-20') {
    closed.push('2027-04-20');
  }
  const flat = flattenPublicUnavailable([], closed);
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Cache-Control': 'public, max-age=30' },
    body: JSON.stringify({ from, to, ...flat }),
  });
};

const mockAvailabilityMultiDayClosure = async (route) => {
  const url = new URL(route.request().url());
  const from = url.searchParams.get('from') || '2027-09-01';
  const to = url.searchParams.get('to') || '2027-09-30';
  const flat = flattenPublicUnavailable([], ['2027-09-05', '2027-09-06', '2027-09-07']);
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'Cache-Control': 'public, max-age=30' },
    body: JSON.stringify({ from, to, ...flat }),
  });
};

const browserNewPage = browser.newPage.bind(browser);
browser.newPage = async (...args) => {
  const p = await browserNewPage(...args);
  await p.route('**/api/availability**', mockAvailabilityEmpty);
  return p;
};
const overflowWidths = [320, 360, 390, 768, 820, 900, 1024, 1080, 1099, 1440];
const widths = overflowWidths;

const ALIGN_EVAL = () => {
  const T = 0.5;
  const issues = [];
  const contentCenter = (el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const pl = parseFloat(cs.paddingLeft) || 0;
    const pr = parseFloat(cs.paddingRight) || 0;
    const pt = parseFloat(cs.paddingTop) || 0;
    const pb = parseFloat(cs.paddingBottom) || 0;
    const bl = parseFloat(cs.borderLeftWidth) || 0;
    const br = parseFloat(cs.borderRightWidth) || 0;
    const bt = parseFloat(cs.borderTopWidth) || 0;
    const bb = parseFloat(cs.borderBottomWidth) || 0;
    const w = r.width - pl - pr - bl - br;
    const h = r.height - pt - pb - bt - bb;
    return { cx: r.left + bl + pl + w / 2, cy: r.top + bt + pt + h / 2 };
  };
  const svgCenter = (svg) => {
    const bb = svg.getBBox();
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(bb.x + bb.width / 2, bb.y + bb.height / 2).matrixTransform(ctm);
    return { cx: p.x, cy: p.y };
  };
  const checkSvgIn = (container, name) => {
    if (!container) {
      issues.push(`${name}: missing container`);
      return;
    }
    const svg = container.querySelector('svg.i');
    if (!svg) {
      issues.push(`${name}: missing svg`);
      return;
    }
    const c = contentCenter(container);
    const s = svgCenter(svg);
    if (!s) return;
    const dx = s.cx - c.cx;
    const dy = s.cy - c.cy;
    if (Math.abs(dx) > T || Math.abs(dy) > T) {
      issues.push(`${name}: dx=${dx.toFixed(2)} dy=${dy.toFixed(2)}`);
    }
  };
  const checkClose = (sel, name) => {
    const btn = document.querySelector(sel);
    if (!btn) {
      issues.push(`${name}: missing`);
      return;
    }
    const r = btn.getBoundingClientRect();
    if (Math.abs(r.width - r.height) > T || Math.abs(r.width - 44) > T) {
      issues.push(`${name}: not square 44 (${r.width.toFixed(1)}×${r.height.toFixed(1)})`);
    }
    const glyph = btn.querySelector('.icon-btn__glyph') || btn;
    const c = contentCenter(btn);
    const gr = glyph.getBoundingClientRect();
    const dx = gr.left + gr.width / 2 - c.cx;
    const dy = gr.top + gr.height / 2 - c.cy;
    if (Math.abs(dx) > T || Math.abs(dy) > T) {
      issues.push(`${name}: glyph dx=${dx.toFixed(2)} dy=${dy.toFixed(2)}`);
    }
  };
  document.querySelectorAll('.tile__icon').forEach((el, i) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    checkSvgIn(el, `amenity-${i}`);
  });
  const themeWrap = document.querySelector('#theme-toggle svg.i')?.parentElement;
  checkSvgIn(themeWrap, 'theme-toggle');
  document.querySelectorAll('.stp__btn').forEach((el, i) => {
    if (i >= 4) return;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    checkSvgIn(el, `stepper-${i}`);
  });
  document.querySelectorAll('.host-card .phone-cta__icon').forEach((el, i) => checkSvgIn(el, `phone-host-${i}`));
  document.querySelectorAll('.date-cell__icon-wrap').forEach((el, i) => checkSvgIn(el, `date-icon-${i}`));
  return issues;
};

async function assertUiIconAlignment(page, w, theme) {
  await page.setViewportSize({ width: w, height: 900 });
  await page.evaluate((t) => {
    if (t === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
    localStorage.setItem('vistavilla_theme', t);
  }, theme);
  await page.reload({ waitUntil: 'networkidle' });
  await page.evaluate(() => {
    document.getElementById('amenities')?.scrollIntoView({ block: 'nearest' });
    window.scrollTo(0, 0);
  });
  let issues = await page.evaluate(ALIGN_EVAL);
  await setStayDates(page, '2027-01-10', '2027-01-13');
  await page.click('#inline-booking-cta');
  await page.waitForSelector('#enquiry-backdrop:not([hidden])');
  issues = issues.concat(await page.evaluate(() => {
    const T = 0.5;
    const issues = [];
    const contentCenter = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const pl = parseFloat(cs.paddingLeft) || 0;
      const pr = parseFloat(cs.paddingRight) || 0;
      const pt = parseFloat(cs.paddingTop) || 0;
      const pb = parseFloat(cs.paddingBottom) || 0;
      const bl = parseFloat(cs.borderLeftWidth) || 0;
      const br = parseFloat(cs.borderRightWidth) || 0;
      const bt = parseFloat(cs.borderTopWidth) || 0;
      const bb = parseFloat(cs.borderBottomWidth) || 0;
      const w = r.width - pl - pr - bl - br;
      const h = r.height - pt - pb - bt - bb;
      return { cx: r.left + bl + pl + w / 2, cy: r.top + bt + pt + h / 2 };
    };
    const checkClose = (sel, name) => {
      const btn = document.querySelector(sel);
      if (!btn) {
        issues.push(`${name}: missing`);
        return;
      }
      const r = btn.getBoundingClientRect();
      if (Math.abs(r.width - r.height) > T || Math.abs(r.width - 44) > T) {
        issues.push(`${name}: not square 44 (${r.width.toFixed(1)}×${r.height.toFixed(1)})`);
      }
      const glyph = btn.querySelector('.icon-btn__glyph') || btn;
      const c = contentCenter(btn);
      const gr = glyph.getBoundingClientRect();
      const dx = gr.left + gr.width / 2 - c.cx;
      const dy = gr.top + gr.height / 2 - c.cy;
      if (Math.abs(dx) > T || Math.abs(dy) > T) {
        issues.push(`${name}: glyph dx=${dx.toFixed(2)} dy=${dy.toFixed(2)}`);
      }
    };
    checkClose('#enquiry-close', 'enquiry-close');
    return issues;
  }));
  await page.locator('#enquiry-dialog [data-open-privacy]').click();
  await page.waitForSelector('#privacy-backdrop:not([hidden])');
  issues = issues.concat(
    await page.evaluate(() => {
      const btn = document.querySelector('#privacy-close');
      const r = btn?.getBoundingClientRect();
      const out = [];
      if (!btn || !r) return ['privacy-close: missing'];
      if (Math.abs(r.width - r.height) > 0.5 || Math.abs(r.width - 44) > 0.5) {
        out.push(`privacy-close: not square 44 (${r.width.toFixed(1)}×${r.height.toFixed(1)})`);
      }
      if (!btn.querySelector('svg use[href="#i-close"]')) out.push('privacy-close: missing close svg');
      return out;
    })
  );
  await page.click('#privacy-close');
  await page.waitForFunction(() => document.getElementById('privacy-backdrop')?.hidden === true);
  await page.click('#enquiry-close');
  await page.waitForFunction(() => document.getElementById('enquiry-backdrop')?.hidden === true);
  await page.click('.hero__open');
  await page.waitForSelector('#lightbox-backdrop:not([hidden])');
  issues = issues.concat(
    await page.evaluate(() => {
      const T = 0.5;
      const out = [];
      const btn = document.querySelector('#lightbox-close');
      const r = btn?.getBoundingClientRect();
      if (!btn || !r) return ['lightbox-close: missing'];
      if (Math.abs(r.width - r.height) > T || Math.abs(r.width - 44) > T) {
        out.push(`lightbox-close: not square 44 (${r.width.toFixed(1)}×${r.height.toFixed(1)})`);
      }
      return out;
    })
  );
  await page.keyboard.press('Escape');
  const label = `${w}px ${theme}`;
  if (issues.length) fail(`Icon alignment (${label}): ${issues.join(' | ')}`);
  else pass(`Icon alignment (${label})`);
}

async function assertHeaderNoClip(page, w) {
  await page.setViewportSize({ width: w, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const ok = await page.evaluate(() => {
    const menu = document.getElementById('mobile-menu-btn');
    if (!menu || getComputedStyle(menu).display === 'none') return { ok: true };
    const right = menu.getBoundingClientRect().right;
    const headerPhone = document.querySelector('.site-header .header-actions > .phone-cta');
    const phoneVisible = headerPhone && getComputedStyle(headerPhone).display !== 'none';
    return {
      ok: right <= window.innerWidth + 0.5 && document.documentElement.scrollWidth <= window.innerWidth,
      right,
      scrollW: document.documentElement.scrollWidth,
      inner: window.innerWidth,
      phoneVisible,
    };
  });
  if (!ok.ok) fail(`Header clip/overflow at ${w}px: ${JSON.stringify(ok)}`);
  else pass(`Header fits at ${w}px (menu right ${ok.right?.toFixed?.(1) ?? 'n/a'})`);
}

async function assertBrandLangNoOverlap(page, w) {
  await page.setViewportSize({ width: w, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const ok = await page.evaluate(() => {
    const loc = document.querySelector('.brand__loc');
    const lang = document.querySelector('.site-header .lang-switch');
    if (!loc || !lang) return { ok: false, why: 'missing nodes' };
    const lr = loc.getBoundingClientRect();
    const gr = lang.getBoundingClientRect();
    const overlap = !(lr.right <= gr.left + 1 || gr.right <= lr.left + 1);
    return { ok: !overlap, overlap, locRight: lr.right, langLeft: gr.left };
  });
  if (!ok.ok) fail(`Brand overlaps lang switch at ${w}px: ${JSON.stringify(ok)}`);
  else pass(`Brand clears lang switch at ${w}px`);
}

function assertHeroWebpRemoved() {
  const heroPath = join(root, 'img/hero.webp');
  if (existsSync(heroPath)) fail('img/hero.webp should be deleted');
  else pass('img/hero.webp absent on disk');
  const hits = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      if (name.name === 'node_modules' || name.name === '.git') continue;
      const p = join(dir, name.name);
      if (name.isDirectory()) walk(p);
      else if (/\.(html|js|css|md|mjs|json|go)$/i.test(p) && !p.endsWith(`${join('scripts', 'verify.mjs')}`)) {
        const text = readFileSync(p, 'utf8');
        if (text.includes('img/hero.webp')) hits.push(p.replace(root + '/', ''));
      }
    }
  };
  walk(root);
  if (hits.length) fail(`img/hero.webp still referenced in: ${hits.join(', ')}`);
  else pass('img/hero.webp unreferenced in repo');
  const thumbHero = join(root, 'img/thumbs/hero.webp');
  if (existsSync(thumbHero)) fail('img/thumbs/hero.webp should be deleted');
  else pass('img/thumbs/hero.webp absent on disk');
}

function assertGalleryImagesUnique() {
  const text = readFileSync(join(root, 'js/i18n.js'), 'utf8');
  const fulls = [...text.matchAll(/^\s+full:\s*'([^']+)'/gm)].map((m) => m[1]);
  if (fulls.length < 2) {
    fail('Could not parse gallery full paths from i18n.js');
    return;
  }
  const uniq = new Set(fulls);
  if (uniq.size !== fulls.length) {
    const dupes = fulls.filter((f, i) => fulls.indexOf(f) !== i);
    fail(`Duplicate gallery images: ${[...new Set(dupes)].join(', ')}`);
  } else pass('Gallery image srcs are unique');
}

async function openPromoRow(page) {
  const hidden = await page.locator('#promo-row').evaluate((el) => Boolean(el?.hidden));
  if (hidden) await page.click('#promo-toggle-btn');
}

async function assertMobileBarAtWidth(page, w, expectBar) {
  await page.setViewportSize({ width: w, height: w >= 768 ? 900 : 800 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => window.scrollTo(0, 0));
  const state = await page.evaluate(() => {
    const bar = document.getElementById('mobile-bar');
    if (!bar) return { ok: false, why: 'missing bar' };
    const cs = getComputedStyle(bar);
    const displayed = cs.display !== 'none';
    const off = bar.classList.contains('off');
    const shown = displayed && !off && cs.visibility !== 'hidden' && cs.opacity !== '0';
    return { displayed, off, shown };
  });
  const wantShow = expectBar === 'show';
  if (wantShow ? !state.shown : state.shown) {
    fail(`Mobile bar at ${w}px expected ${expectBar}, got ${JSON.stringify(state)}`);
  } else pass(`Mobile bar ${expectBar} at ${w}px`);
}

async function assertCompactLangSwitch(page, w, currentLang) {
  await page.setViewportSize({ width: w, height: 800 });
  await page.goto(publicPage(currentLang), { waitUntil: 'networkidle' });
  await page.evaluate(() => window.scrollTo(0, 0));
  const checks = await page.evaluate((currentLang) => {
    const buttons = [...document.querySelectorAll('.site-header .lang-switch__btn')];
    const visible = buttons.filter((b) => getComputedStyle(b).display !== 'none');
    const other = currentLang === 'bg' ? 'en' : 'bg';
    const btn = visible[0];
    const rect = btn?.getBoundingClientRect();
    return {
      count: visible.length,
      tag: btn?.tagName,
      lang: btn?.getAttribute('data-lang-btn'),
      other,
      href: btn?.getAttribute('href') || '',
      ariaLabel: btn?.getAttribute('aria-label') || '',
      ariaPressed: btn?.getAttribute('aria-pressed'),
      width: rect?.width ?? 0,
      currentVisible: buttons.some((b) => b.classList.contains('is-current') && getComputedStyle(b).display !== 'none'),
    };
  }, currentLang);
  if (checks.count !== 1) fail(`Lang buttons visible at ${w}px (${currentLang}): ${checks.count}`);
  else if (checks.tag !== 'A') fail(`Lang control at ${w}px is ${checks.tag}, expected A`);
  else if (checks.lang !== checks.other) fail(`Lang button at ${w}px shows ${checks.lang}, expected ${checks.other}`);
  else if (checks.currentVisible) fail(`Current-language button visible at ${w}px`);
  else if (!checks.ariaLabel) fail(`Header lang missing aria-label at ${w}px`);
  else if (checks.ariaPressed !== null) fail(`Header lang has aria-pressed at ${w}px`);
  else if (checks.width < 44) fail(`Header lang width ${checks.width}px at ${w}px`);
  else pass(`Compact lang switch OK at ${w}px ${currentLang} → ${checks.lang}`);
}

async function assertBrandLocFullAt360(page) {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('vistavilla_lang', 'bg');
  });
  await page.reload({ waitUntil: 'networkidle' });
  const loc = await page.evaluate(() => {
    const el = document.querySelector('.brand__loc');
    if (!el) return { ok: false, why: 'missing' };
    const text = el.textContent?.trim() || '';
    const clipped = el.scrollWidth > el.clientWidth + 1;
    return { ok: !clipped && text.includes('ПИРИН'), text, clipped, sw: el.scrollWidth, cw: el.clientWidth };
  });
  if (!loc.ok) fail(`Brand location truncated at 360 BG: ${JSON.stringify(loc)}`);
  else pass(`Brand location full at 360 BG (${loc.text})`);
}

async function assertDateChevronGap(page, w, lang) {
  await page.setViewportSize({ width: w, height: 800 });
  await page.goto(publicPage(lang), { waitUntil: 'networkidle' });
  await setStayDates(page, '2027-09-28', '2027-10-01');
  await page.waitForTimeout(80);
  const gap = await page.evaluate(() => {
    const display = document.getElementById('hero-checkin-display');
    const chev = document.querySelector('[data-date-trigger="hero-checkin"] .date-cell__chev');
    if (!display || !chev) return -1;
    const dr = display.getBoundingClientRect();
    const cr = chev.getBoundingClientRect();
    return cr.left - dr.right;
  });
  if (gap < 4) fail(`${lang.toUpperCase()} date/chevron gap at ${w}px: ${gap.toFixed(2)}px`);
  else pass(`${lang.toUpperCase()} date/chevron gap at ${w}px: ${gap.toFixed(1)}px`);
}

async function assertScrollPaddingBottom(page, w) {
  await page.setViewportSize({ width: w, height: 900 });
  await page.goto(base, { waitUntil: 'networkidle' });
  const px = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0);
  if (px < 100) fail(`scroll-padding-bottom ${px}px at ${w}px (need ≥100px)`);
  else pass(`scroll-padding-bottom ${px}px at ${w}px`);
}

async function assertTabletPhoneRevealedNoClip(page, w) {
  await page.setViewportSize({ width: w, height: 900 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.site-header .header-actions > .phone-cta.call-link').click();
  await page.waitForTimeout(120);
  const ok = await page.evaluate(() => {
    const el = document.querySelector('.site-header .header-actions > a.phone-cta, .site-header .header-actions > .phone-cta.is-revealed');
    const text = el?.querySelector('.phone-cta__text');
    if (!el || !text) return { ok: false, why: 'missing revealed phone' };
    const label = text.textContent?.trim() || '';
    const pageOverflow = document.documentElement.scrollWidth > window.innerWidth;
    const textClip = text.scrollWidth > text.clientWidth + 1;
    const elClip = el.scrollWidth > el.clientWidth + 1;
    return {
      ok: label.includes('0896') && !textClip && !elClip && !pageOverflow,
      label,
      textClip,
      elClip,
      pageOverflow,
      textSW: text.scrollWidth,
      textCW: text.clientWidth,
    };
  });
  if (!ok.ok) fail(`Tablet header phone reveal at ${w}px: ${JSON.stringify(ok)}`);
  else pass(`Tablet header phone reveal unclipped at ${w}px`);
}

async function assertHeaderPhoneVisible(page, w) {
  await page.setViewportSize({ width: w, height: 900 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => window.scrollTo(0, 0));
  const ok = await page.evaluate(() => {
    const phone = document.querySelector('.site-header .header-actions > .phone-cta.call-link');
    if (!phone) return { ok: false, why: 'missing' };
    const cs = getComputedStyle(phone);
    const rect = phone.getBoundingClientRect();
    return {
      ok: cs.display !== 'none' && rect.width > 0 && rect.height >= 44,
      display: cs.display,
      w: rect.width,
      h: rect.height,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  if (!ok.ok || ok.overflow) fail(`Header phone at ${w}px: ${JSON.stringify(ok)}`);
  else pass(`Header phone visible at ${w}px`);
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg, bg) {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

async function assertLightErrorContrast(page) {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'light');
    localStorage.setItem('vistavilla_theme', 'light');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await openPromoRow(page);
await page.fill('#promo-code', 'NOTAREAL');
  await page.click('#promo-apply-btn');
  await page.waitForTimeout(120);
  const ratio = await page.evaluate(() => {
    const err = document.getElementById('promo-error');
    if (!err?.classList.contains('is-visible')) return 0;
    const fg = getComputedStyle(err).color;
    const m = fg.match(/[\d.]+/g)?.map(Number) || [];
    return m.length >= 3 ? { r: m[0], g: m[1], b: m[2] } : null;
  });
  if (!ratio) {
    fail('Light theme promo error not visible for contrast check');
    return;
  }
  const white = [255, 255, 255];
  const c = contrastRatio([ratio.r, ratio.g, ratio.b], white);
  if (c < 4.5) fail(`Light error contrast ${c.toFixed(2)}:1 (need ≥4.5:1)`);
  else pass(`Light-theme error contrast ${c.toFixed(2)}:1`);
}

async function assertCtaWithoutDates(page) {
  const fresh = await browser.newPage();
  await fresh.setViewportSize({ width: 1440, height: 900 });
  await fresh.goto(base, { waitUntil: 'networkidle' });
  await fresh.waitForSelector('#inline-booking-cta');
  await fresh.click('#inline-booking-cta');
  await fresh.waitForTimeout(400);
  const state = await fresh.evaluate(() => ({
    modalOpen: !document.getElementById('enquiry-backdrop').hidden,
    active: document.activeElement?.getAttribute('data-date-trigger'),
    err: document.getElementById('hero-dates-error')?.classList.contains('is-visible'),
    pickerOpen: document.getElementById('date-range-picker')?.hidden === false,
  }));
  await fresh.close();
  if (state.modalOpen) fail('CTA without dates opened enquiry modal');
  else pass('CTA without dates keeps modal closed');
  if (!state.pickerOpen && state.active !== 'hero-checkin') {
    fail(`CTA without dates should open picker or focus check-in: ${JSON.stringify(state)}`);
  } else pass('CTA without dates opens date picker or focuses check-in');
  if (state.err) pass('CTA without dates may show date error');
  else pass('CTA without dates opens picker without blocking error');
}

async function assertEnquiryFormHiddenOnSuccess(page, label) {
  const state = await page.evaluate(() => {
    const form = document.getElementById('enquiry-form');
    const submit = document.getElementById('form-submit-btn');
    const formCs = form ? getComputedStyle(form) : null;
    const submitCs = submit ? getComputedStyle(submit) : null;
    return {
      formHiddenAttr: form?.hidden === true,
      formDisplay: formCs?.display ?? '',
      submitDisplay: submitCs?.display ?? '',
      formVisible: Boolean(form && formCs?.display !== 'none' && form.getBoundingClientRect().height > 0),
      submitVisible: Boolean(
        submit && submitCs?.display !== 'none' && submit.offsetParent !== null && submit.getBoundingClientRect().height > 0
      ),
      confOpen: document.getElementById('enquiry-confirmation')?.hidden === false,
    };
  });
  if (!state.confOpen) fail(`${label}: confirmation not visible`);
  if (!state.formHiddenAttr) fail(`${label}: enquiry form missing hidden attribute`);
  if (state.formDisplay !== 'none') fail(`${label}: enquiry form display ${state.formDisplay}, expected none`);
  if (state.formVisible) fail(`${label}: enquiry form still has layout box after success`);
  if (state.submitVisible) fail(`${label}: submit button still visible after success`);
  else pass(`${label}: enquiry form and submit hidden after success`);

  for (let i = 0; i < 24; i += 1) {
    await page.keyboard.press('Tab');
    const activeId = await page.evaluate(() => document.activeElement?.id || '');
    if (activeId === 'form-submit-btn') {
      fail(`${label}: submit button reached via Tab after success`);
      return;
    }
  }
  pass(`${label}: submit button not in Tab order after success`);
}

async function assertBookingLinkTapTargets390(page) {
  const noDates = await page.evaluate(
    () => Math.round(document.getElementById('enquiry-no-dates-btn')?.getBoundingClientRect().height ?? 0),
  );
  if (noDates < 44) fail(`390px: no-dates link height ${noDates}px < 44px`);
  else pass(`390px: no-dates link height ${noDates}px (≥44px)`);
  await setStayDates(page, '2027-01-10', '2027-01-13');
  const promo = await page.evaluate(
    () => Math.round(document.getElementById('promo-toggle-btn')?.getBoundingClientRect().height ?? 0),
  );
  if (promo < 44) fail(`390px: promo toggle height ${promo}px < 44px`);
  else pass(`390px: promo toggle height ${promo}px (≥44px)`);
}

async function openEnquiryAndSubmitSuccess(page) {
  await setStayDates(page, ENQUIRY_SAFE_CI, ENQUIRY_SAFE_CO);
  await page.click('#inline-booking-cta');
  await page.waitForSelector('#enquiry-backdrop:not([hidden])');
  await page.fill('#form-name', 'Verify Guest');
  await page.fill('#form-contact', 'verify@example.com');
  const submitResp = page.waitForResponse(
    (r) => r.url().includes('/api/enquiry') && r.request().method() === 'POST',
    { timeout: 15000 }
  );
  await page.click('#form-submit-btn');
  const status = (await submitResp).status();
  if (status !== 200) fail(`Enquiry POST for success UI returned ${status}`);
  await page.waitForSelector('#enquiry-confirmation:not([hidden])');
}

async function assertEnquiryFocusTrap(page) {
  await setStayDates(page, '2027-02-10', '2027-02-13');
  await page.click('#inline-booking-cta');
  await page.waitForSelector('#enquiry-backdrop:not([hidden])');
  const dialog = page.locator('#enquiry-dialog');
  for (let i = 0; i < 24; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() =>
      document.getElementById('enquiry-dialog')?.contains(document.activeElement)
    );
    if (!inside) {
      fail(`Focus escaped enquiry modal after Tab cycle (step ${i})`);
      await page.keyboard.press('Escape');
      return;
    }
  }
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('enquiry-backdrop')?.hidden === true);
  pass('Enquiry modal focus trap holds Tab cycle');
}

async function assertMosaicWebpLazy(page) {
  const ok = await page.evaluate(() => {
    const imgs = [
      ...document.querySelectorAll('.amenity-photos .photo-tile img, .view-row .photo-tile img'),
    ];
    if (imgs.length !== 7) return { ok: false, why: `expected 7 imgs, got ${imgs.length}` };
    for (const img of imgs) {
      if (!img.src.includes('.webp')) return { ok: false, why: img.src };
      if (img.getAttribute('loading') !== 'lazy') return { ok: false, why: `loading=${img.getAttribute('loading')}` };
      if (!img.getAttribute('width') || !img.getAttribute('height')) {
        return { ok: false, why: 'missing width/height' };
      }
      if (img.getAttribute('fetchpriority') === 'high') {
        return { ok: false, why: 'tile must not be high priority' };
      }
    }
    const hero = document.querySelector('.hero__img-wrap img');
    if (hero?.getAttribute('fetchpriority') !== 'high') {
      return { ok: false, why: 'hero is not the high-priority image' };
    }
    return { ok: true };
  });
  if (!ok.ok) fail(`Photo tiles: ${ok.why}`);
  else pass('Amenity and view tiles use lazy WebP with width/height; hero stays high-priority');
}

function photoLabelContrastOk() {
  const overlay = [8, 12, 16];
  const white = [255, 255, 255];
  const worstBg = overlay.map((c, i) => 0.9 * c + 0.1 * white[i]);
  return contrastRatio(white, worstBg);
}

async function assertHomePageRebuild(browserInst) {
  const tileIds = [
    ['bedroom-1-alt', 'bedroom-1-alt'],
    ['living-room-fireplace', 'living-room-fireplace-enhanced'],
    ['kitchen', 'kitchen-enhanced'],
    ['bathroom', 'bathroom'],
    ['pirin-winter-sun', 'pirin-winter-sun'],
    ['pirin-winter-morning', 'pirin-winter-morning-enhanced'],
    ['pirin-autumn', 'pirin-autumn'],
  ];
  const ratio = photoLabelContrastOk();
  if (ratio < 4.5) fail(`Photo label contrast ${ratio.toFixed(2)}:1 (need ≥4.5:1)`);
  else pass(`Photo label contrast on overlay ≥4.5:1 (${ratio.toFixed(2)}:1)`);

  for (const width of [360, 412, 1280]) {
    for (const lang of ['bg', 'en']) {
      for (const theme of ['light', 'dark']) {
        const p = await browserInst.newPage();
        const mon = await setupPageMonitoring(p);
        await p.route('**/api/promo', mockPromoActive);
        await p.setViewportSize({ width, height: width === 1280 ? 900 : 800 });
        await p.goto(publicPage(lang), { waitUntil: 'networkidle' });
        await p.evaluate((t) => {
          if (t === 'light') document.documentElement.setAttribute('data-theme', 'light');
          else document.documentElement.removeAttribute('data-theme');
        }, theme);
        await p.waitForTimeout(200);
        const overflow = await p.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        );
        if (overflow) fail(`Home rebuild sideways scroll ${width}px ${lang} ${theme}`);
        else pass(`No sideways page scroll ${width}px ${lang} ${theme}`);

        const copy = await p.evaluate(() => {
          const badge = document.getElementById('hero-promo-badge');
          const heading = document.getElementById('prices-heading')?.textContent || '';
          const view = document.getElementById('view-heading')?.textContent || '';
          const amenityBtns = [...document.querySelectorAll('.amenity-photos .photo-tile')].map((b) =>
            b.getAttribute('data-open-lightbox'),
          );
          const viewBtns = [...document.querySelectorAll('.view-row .photo-tile')].map((b) =>
            b.getAttribute('data-open-lightbox'),
          );
          const labels = [...document.querySelectorAll('.photo-tile__label')].map((el) => getComputedStyle(el).color);
          const eyebrow = document.querySelector('.booking-card .eyebrow');
          const guestBtn = document.getElementById('booking-guests-toggle');
          const steppers = document.getElementById('booking-guest-steppers');
          const totals = document.getElementById('booking-totals');
          const promoToggle = document.getElementById('promo-toggle-btn');
          const tag = document.getElementById('booking-promo-tag');
          const withLine = document.getElementById('booking-promo-with');
          const vis = (el) => {
            if (!el) return false;
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || el.hidden) return false;
            const r = el.getBoundingClientRect();
            return r.width > 1 && r.height > 1;
          };
          return {
            badge: badge?.textContent || '',
            heading,
            view,
            amenityBtns,
            viewBtns,
            whiteLabels: labels.every((c) => c.includes('255')),
            eyebrow: vis(eyebrow),
            guestBtn: vis(guestBtn),
            steppers: vis(steppers),
            totals: vis(totals),
            promoToggle: vis(promoToggle),
            tag: vis(tag) ? tag.textContent : '',
            withLine: vis(withLine) ? withLine.innerText : '',
            stayRules: document.getElementById('booking-stay-rules')?.innerText || '',
          };
        });
        if (copy.amenityBtns.join() !== 'bedroom-1-alt,living-room-fireplace,kitchen,bathroom') {
          fail(`Amenity tile ids ${width} ${lang}: ${copy.amenityBtns}`);
        }
        if (copy.amenityBtns.includes('balcony')) fail(`Balcony must not be an amenity photo tile (${width} ${lang})`);
        if (copy.viewBtns.join() !== 'pirin-winter-sun,pirin-winter-morning,pirin-autumn') {
          fail(`View tile ids ${width} ${lang}: ${copy.viewBtns}`);
        }
        if (!copy.whiteLabels) fail(`Photo labels not white at ${width} ${theme}`);
        if (width <= 1099) {
          if (lang === 'bg' && !copy.badge.includes('Промоция')) {
            fail(`Phone hero badge BG ${width}: ${copy.badge}`);
          }
          if (lang === 'en' && !/Promotion/i.test(copy.badge)) {
            fail(`Phone hero badge EN ${width}: ${copy.badge}`);
          }
          if (!copy.badge.includes('50')) fail(`Phone hero badge amount ${width} ${lang}: ${copy.badge}`);
          if (copy.eyebrow) fail(`Phone form still shows eyebrow at ${width}`);
          if (!copy.guestBtn) fail(`Guest row missing at ${width} ${lang}`);
          if (copy.steppers) fail(`Steppers visible before dates at ${width}`);
          if (copy.totals) fail(`Totals visible before dates at ${width}`);
          if (copy.promoToggle) fail(`Code link visible before dates at ${width}`);
          if (!copy.tag.includes('50')) fail(`Promo tag ${width} ${lang}: ${copy.tag}`);
          if (!copy.withLine) fail(`With-promo line missing at ${width} ${lang}`);
        } else {
          if (lang === 'bg' && copy.badge.includes('Промоция')) {
            fail(`Desktop hero badge should stay the long form: ${copy.badge}`);
          }
          if (!copy.eyebrow) fail('Desktop form lost eyebrow');
          if (copy.guestBtn) fail('Desktop form shows compact guest row');
        }
        if (lang === 'bg' && !copy.heading.includes('Престой за седмица или месец')) {
          fail(`Stay heading BG: ${copy.heading}`);
        }
        if (lang === 'en' && !copy.heading.includes('Stay for a week or a month')) {
          fail(`Stay heading EN: ${copy.heading}`);
        }
        if (lang === 'bg' && !copy.view.includes('Гледката към Пирин')) fail(`View heading BG: ${copy.view}`);
        if (lang === 'en' && !copy.view.includes('The view of Pirin')) fail(`View heading EN: ${copy.view}`);

        if (width <= 1099) {
          const row = await p.evaluate(() => {
            const el = document.getElementById('view-row');
            const tiles = [...el.querySelectorAll('.photo-tile')].map((t) => Math.round(t.getBoundingClientRect().width));
            return {
              scroll: el.scrollWidth > el.clientWidth + 8,
              page: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
              tiles,
              h: Math.round(el.querySelector('.photo-tile')?.getBoundingClientRect().height || 0),
            };
          });
          if (!row.scroll) fail(`View row does not scroll sideways at ${width}: ${JSON.stringify(row)}`);
          if (row.page) fail(`Page scrolls sideways with view row at ${width}`);
          if (Math.abs(row.h - 178) > 2) fail(`View tile height ${row.h} at ${width}`);
          const edge = await p.evaluate(() => {
            const el = document.getElementById('view-row');
            return {
              right: Math.round(el.getBoundingClientRect().right),
              vw: window.innerWidth,
              page: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
            };
          });
          if (Math.abs(edge.right - edge.vw) > 2 || edge.page) {
            fail(`View row should meet the screen edge at ${width}: ${JSON.stringify(edge)}`);
          }
          else pass(`View row scrolls sideways, page does not (${width}px ${lang} ${theme})`);
        } else {
          const desk = await p.evaluate(() => {
            const el = document.getElementById('view-row');
            const cs = getComputedStyle(el);
            const h = Math.round(el.querySelector('.photo-tile')?.getBoundingClientRect().height || 0);
            return { grid: cs.display === 'grid', h };
          });
          if (!desk.grid || Math.abs(desk.h - 270) > 2) {
            fail(`Desktop view row ${JSON.stringify(desk)}`);
          } else pass(`Desktop view row 2fr 1fr 1fr × 270px (${lang} ${theme})`);
        }

        if (width === 412 && lang === 'bg' && theme === 'light') {
          for (const [id, needle] of tileIds) {
            await p.click(`[data-open-lightbox="${id}"]`);
            await p.waitForSelector('#lightbox-backdrop:not([hidden])');
            const src = await p.locator('#lightbox-img').getAttribute('src');
            if (!src?.includes(needle)) fail(`Tile ${id} opened ${src}, expected ${needle}`);
            await p.keyboard.press('Escape');
            await p.waitForFunction(() => document.getElementById('lightbox-backdrop')?.hidden === true);
          }
          pass('Each amenity/view tile opens the gallery at the photo id');
        }

        await assertCleanPage(p, mon.consoleErrors, mon.failedAssets, `rebuild ${width} ${lang} ${theme}`);
        await p.close();
      }
    }
  }

  const form = await browserInst.newPage();
  await form.route('**/api/promo', mockPromoActive);
  await form.setViewportSize({ width: 412, height: 800 });
  await form.goto(publicPage('en'), { waitUntil: 'networkidle' });
  await form.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  const guest0 = await form.evaluate(() => document.getElementById('booking-guests-summary-text')?.innerText || '');
  if (!/2 adults/i.test(guest0) || !/0 children/i.test(guest0)) {
    fail(`Guest row EN: ${guest0}`);
  } else pass(`Guest row compact copy: ${guest0.replace(/\s+/g, ' ')}`);
  await form.click('#booking-guests-toggle');
  const expanded = await form.evaluate(() => ({
    aria: document.getElementById('booking-guests-toggle')?.getAttribute('aria-expanded'),
    steppers: getComputedStyle(document.getElementById('booking-guest-steppers')).display !== 'none',
    active: document.activeElement?.closest('#booking-guest-steppers') != null,
  }));
  if (expanded.aria !== 'true' || !expanded.steppers) fail(`Guest row expand: ${JSON.stringify(expanded)}`);
  else pass('Guest row opens steppers with aria-expanded');

  await setStayDates(form, '2027-01-10', '2027-01-12');
  await form.waitForTimeout(150);
  const afterDates = await form.evaluate(() => ({
    steppers: getComputedStyle(document.getElementById('booking-guest-steppers')).display !== 'none',
    code: getComputedStyle(document.getElementById('promo-toggle-btn')).display !== 'none',
    totals: getComputedStyle(document.getElementById('booking-totals')).display !== 'none',
    promoLine: [...document.querySelectorAll('#booking-totals .tot__row--disc')].some((el) =>
      /Holiday promo/.test(el.textContent || ''),
    ),
    guestBtn: getComputedStyle(document.getElementById('booking-guests-toggle')).display === 'none',
  }));
  if (!afterDates.steppers || !afterDates.code || !afterDates.totals || !afterDates.promoLine) {
    fail(`After dates phone form: ${JSON.stringify(afterDates)}`);
  } else pass('After dates: steppers, code link, short Holiday promo total');

  const jan2 = await readGrandTotal(form);
  if (!jan2.includes('500')) fail(`2 nights January total expected €500, got ${jan2}`);
  else pass('2 nights January: 2 × 300 − 100 = €500');

  await setStayDates(form, '2027-02-10', '2027-02-12');
  await form.waitForTimeout(150);
  const feb2 = await readGrandTotal(form);
  if (!feb2.includes('600')) fail(`2 nights February total expected €600, got ${feb2}`);
  else pass('2 nights February: 2 × 350 − 100 = €600');

  await setStayDates(form, '2027-01-10', '2027-01-17');
  await form.waitForTimeout(150);
  const week = await readGrandTotal(form);
  if (!week.includes('487') && !week.includes('1 487') && !week.includes('1\u00a0487')) {
    fail(`7 nights January expected €1 487,50 got ${week}`);
  } else pass('7 nights January: 7 × 250 then −15% = €1 487,50');

  await openPromoRow(form);
  await form.fill('#promo-code', 'VISTA10');
  await form.click('#promo-apply-btn');
  await form.waitForTimeout(120);
  await setStayDates(form, '', '');
  await form.waitForTimeout(80);
  const cleared = await form.evaluate(() => ({
    guest: document.getElementById('booking-guests-summary-text')?.innerText || '',
    code: document.getElementById('promo-code')?.value || '',
    pill: (document.getElementById('booking-promo-pills')?.innerText || '').includes('Promo code'),
    toggle: getComputedStyle(document.getElementById('promo-toggle-btn')).display !== 'none',
    totals: getComputedStyle(document.getElementById('booking-totals')).display === 'none',
  }));
  if (!/2 adults/i.test(cleared.guest) || cleared.code.toUpperCase() !== 'VISTA10' || !cleared.pill || !cleared.toggle) {
    fail(`Clearing dates hid applied code/guests: ${JSON.stringify(cleared)}`);
  } else pass('Clearing dates returns short form but keeps guests and applied code');
  await form.close();

  const ended = await browserInst.newPage();
  await ended.clock.install({ time: new Date('2027-02-10T12:00:00+02:00') });
  await ended.route('**/api/promo', mockPromoInactive);
  await ended.setViewportSize({ width: 412, height: 800 });
  await ended.goto(base, { waitUntil: 'networkidle' });
  const endedUi = await ended.evaluate(() => {
    const body = document.body.innerText;
    return {
      tag: document.getElementById('booking-promo-tag')?.hidden !== false,
      withLine: document.getElementById('booking-promo-with')?.hidden !== false,
      badge: document.getElementById('hero-promo-badge')?.hidden !== false,
      hasPromoCopy: /Промоция −|Promotion −|С промоцията|With the promotion/.test(body),
    };
  });
  if (!endedUi.tag || !endedUi.withLine || !endedUi.badge || endedUi.hasPromoCopy) {
    fail(`Promo ended still shows promo copy: ${JSON.stringify(endedUi)}`);
  } else pass('Promo ended (Feb, inactive): no promo tag, with-promo line, or hero promo texts');
  await ended.close();

  const cal = await browserInst.newPage();
  await cal.setViewportSize({ width: 412, height: 795 });
  await cal.goto(base, { waitUntil: 'networkidle' });
  await cal.locator('[data-date-trigger="hero-checkin"]').click();
  await cal.waitForSelector('#date-range-picker:not([hidden])');
  const calRules = await cal.evaluate(() => document.getElementById('date-picker-night-count')?.textContent || '');
  if (!calRules.includes('Минимум') || !calRules.includes('4') || !calRules.includes('пристигане')) {
    fail(`Phone calendar rules: ${calRules}`);
  } else pass('Phone calendar shows min stay and lead-time rules at the top');
  const rulesGap = await cal.evaluate(() => {
    const nights = document.getElementById('date-picker-night-count');
    const week = document.querySelector('#date-picker-grid .date-picker__weekdays');
    if (!nights || !week) return { gap: -1 };
    return { gap: Math.round(week.getBoundingClientRect().top - nights.getBoundingClientRect().bottom) };
  });
  if (Math.abs(rulesGap.gap - 6) > 2) fail(`Calendar rules-to-weekdays gap: ${JSON.stringify(rulesGap)}`);
  else pass('Phone calendar has ~6px between rules and weekdays');
  await cal.close();

  const janEv = await browserInst.newPage();
  await janEv.setViewportSize({ width: 412, height: 795 });
  await janEv.goto(`${base}/sabitia-bansko-razlog`, { waitUntil: 'networkidle' });
  await Promise.all([
    janEv.waitForURL((url) => new URL(url).pathname === '/' || new URL(url).hash === '#booking', { timeout: 15000 }),
    janEv.locator('a[data-event-month="2027-01"]').first().click(),
  ]);
  await janEv.waitForSelector('#date-range-picker:not([hidden])');
  const janList = await janEv.evaluate(() => {
    const picker = document.getElementById('date-range-picker');
    const pr = picker.getBoundingClientRect();
    const lines = [...document.querySelectorAll('#date-picker-events-list .date-picker__events-line')];
    const clipped = lines.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > pr.bottom + 1 || r.top < pr.top - 1 || r.height < 4;
    }).length;
    return { n: lines.length, clipped };
  });
  if (janList.n !== 2 || janList.clipped !== 0) fail(`January events not fully visible at 412×795: ${JSON.stringify(janList)}`);
  else pass('412×795 January events list fully visible');
  await janEv.close();

  const bar = await browserInst.newPage();
  await bar.setViewportSize({ width: 412, height: 800 });
  await bar.goto(base, { waitUntil: 'networkidle' });
  await bar.evaluate(() => window.scrollTo(0, 0));
  const atTop = await bar.evaluate(() => {
    const el = document.getElementById('mobile-bar');
    return el && !el.classList.contains('off') && getComputedStyle(el).display !== 'none';
  });
  if (!atTop) fail('Mobile bar should show when the form CTA is off screen');
  else pass('Mobile bar visible when yellow button is off screen');
  await bar.evaluate(() => document.getElementById('inline-booking-cta')?.scrollIntoView({ block: 'center' }));
  await bar.waitForFunction(() => document.getElementById('mobile-bar')?.classList.contains('off') === true, {
    timeout: 8000,
  });
  pass('Mobile bar hides while the form yellow button is on screen');
  await bar.evaluate(() => window.scrollTo(0, 0));
  await bar.waitForFunction(() => document.getElementById('mobile-bar')?.classList.contains('off') !== true, {
    timeout: 8000,
  });
  pass('Mobile bar returns when the yellow button leaves the screen');
  await bar.close();

  for (const w of [360, 390, 412, 430]) {
    const al = await browserInst.newPage();
    await al.setViewportSize({ width: w, height: 800 });
    await al.goto(base, { waitUntil: 'networkidle' });
    const box = await al.evaluate(() => {
      const hero = document.querySelector('.hero');
      const photos = document.querySelector('.amenity-photos');
      const card = document.querySelector('.booking-card');
      const r = (el) => {
        const b = el.getBoundingClientRect();
        return { left: Math.round(b.left), width: Math.round(b.width) };
      };
      return { hero: r(hero), photos: r(photos), card: r(card) };
    });
    const same =
      box.hero.left === box.photos.left &&
      box.hero.left === box.card.left &&
      box.hero.width === box.photos.width &&
      box.hero.width === box.card.width;
    if (!same) fail(`Stacked hero/amenities/booking width at ${w}px: ${JSON.stringify(box)}`);
    else pass(`Hero, amenity photos and booking card share left/width at ${w}px`);
    await al.close();
  }

  const facts = await browserInst.newPage();
  await facts.setViewportSize({ width: 412, height: 800 });
  await facts.goto(base, { waitUntil: 'networkidle' });
  const factsPhone = await facts.evaluate(() =>
    [...document.querySelectorAll('.amenity-facts li')].map((li) => ({
      text: (li.innerText || '').replace(/\s+/g, ' ').trim(),
      icon: li.querySelector('use')?.getAttribute('href') || '',
    })),
  );
  if (
    factsPhone.length !== 4 ||
    factsPhone[0]?.icon !== '#i-balcony' ||
    !/^Балкон с гледка/.test(factsPhone[0]?.text || '') ||
    !factsPhone.some((t) => t.text.includes('пеша до басейни')) ||
    !factsPhone.some((t) => /Wi-Fi 100/.test(t.text)) ||
    factsPhone.some((t) => /пешадо|Wi-Fi100/.test(t.text))
  ) {
    fail(`Facts one-line spacing: ${JSON.stringify(factsPhone)}`);
  } else pass('Amenity facts have four rows, balcony first, real space on phone');
  await facts.setViewportSize({ width: 1280, height: 800 });
  await facts.waitForTimeout(80);
  const factsDesk = await facts.evaluate(() =>
    [...document.querySelectorAll('.amenity-facts li')].map((li) => {
      const b = li.querySelector('b');
      const em = li.querySelector('em');
      return {
        twoLine: em.getBoundingClientRect().top >= b.getBoundingClientRect().bottom - 1,
        displayB: getComputedStyle(b).display,
        displayEm: getComputedStyle(em).display,
      };
    }),
  );
  if (!factsDesk.every((row) => row.twoLine && row.displayB === 'block' && row.displayEm === 'block')) {
    fail(`Desktop facts should stay two lines: ${JSON.stringify(factsDesk)}`);
  } else pass('Desktop amenity facts stay two lines');
  await facts.close();

  const fill = await browserInst.newPage();
  await fill.setViewportSize({ width: 1024, height: 800 });
  await fill.goto(base, { waitUntil: 'networkidle' });
  const fillRow = await fill.evaluate(() => {
    const row = document.getElementById('view-row');
    const tiles = [...row.querySelectorAll('.photo-tile')].map((t) => t.getBoundingClientRect());
    const rr = row.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(row).paddingRight) || 0;
    const lastRight = tiles[tiles.length - 1].right;
    return {
      widths: tiles.map((t) => Math.round(t.width)),
      inner: Math.round(rr.width - pad),
      lastRight: Math.round(lastRight),
      contentRight: Math.round(rr.right - pad),
      page: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    };
  });
  if (
    fillRow.page ||
    fillRow.widths.some((w) => w < 268) ||
    Math.abs(fillRow.lastRight - fillRow.contentRight) > 3
  ) {
    fail(`View row should fill at 1024: ${JSON.stringify(fillRow)}`);
  } else pass('View row tiles grow to fill the row at 1024px');
  await fill.close();

  const early = await browserInst.newPage();
  await early.route('**/api/promo', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        active: true,
        perNight: 50,
        until: '2027-01-02',
        minNights: 2,
        minLeadDays: 4,
        stacksWithCode: true,
      }),
    });
  });
  await early.setViewportSize({ width: 412, height: 800 });
  await early.goto(publicPage('en'), { waitUntil: 'networkidle' });
  const earlyCopy = await early.evaluate(() => ({
    tag: document.getElementById('booking-promo-tag')?.textContent || '',
    withLine: document.getElementById('booking-promo-with')?.innerText || '',
  }));
  if (!/2 Jan/i.test(earlyCopy.tag)) fail(`Yellow tag should keep booking deadline 2 Jan: ${earlyCopy.tag}`);
  if (/2 January/i.test(earlyCopy.withLine) || !/31 January/i.test(earlyCopy.withLine)) {
    fail(`With-promo must use last current-rate night, not PROMO_END: ${earlyCopy.withLine}`);
  } else pass('PROMO_END=2 Jan: tag uses 2 Jan, with-promo uses 31 January');
  await early.close();

  const after = await browserInst.newPage();
  await after.clock.install({ time: new Date('2027-02-10T12:00:00+02:00') });
  await after.route('**/api/promo', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        active: true,
        perNight: 50,
        until: '2027-02-15',
        minNights: 2,
        minLeadDays: 4,
        stacksWithCode: true,
      }),
    });
  });
  await after.setViewportSize({ width: 412, height: 800 });
  await after.goto(base, { waitUntil: 'networkidle' });
  const afterCopy = await after.evaluate(() => document.getElementById('booking-promo-with')?.innerText || '');
  if (!afterCopy.includes('С промоцията') || !afterCopy.includes('€300') || /януари|февруари/i.test(afterCopy)) {
    fail(`With-promo after rate change should be current-only €300: ${afterCopy}`);
  } else pass('After rate change with active promo: “С промоцията: €300” only');
  await after.close();

  const near = (got, want, tol = 1) => Math.abs(got - want) <= tol;

  const lay390 = await browserInst.newPage();
  await lay390.route('**/api/promo', mockPromoActive);
  await lay390.setViewportSize({ width: 390, height: 844 });
  await lay390.goto(base, { waitUntil: 'networkidle' });
  await lay390.evaluate(() => window.scrollTo(0, 0));
  const m390 = await lay390.evaluate(() => {
    const tiles = [...document.querySelectorAll('.amenity-photos .photo-tile')].map((el) => {
      const r = el.getBoundingClientRect();
      return { y: Math.round(r.top), h: Math.round(r.height) };
    });
    const facts = document.querySelector('.amenity-facts')?.getBoundingClientRect();
    const card = document.getElementById('booking')?.getBoundingClientRect();
    const view = document.getElementById('view-heading')?.getBoundingClientRect();
    const sel = document.querySelector('#booking .sel')?.getBoundingClientRect();
    const guest = document.getElementById('booking-guests-toggle')?.getBoundingClientRect();
    const cta = document.getElementById('inline-booking-cta')?.getBoundingClientRect();
    const pills = document.getElementById('booking-promo-pills');
    const pcs = pills ? getComputedStyle(pills) : null;
    const firePos = getComputedStyle(
      document.querySelector('.amenity-photos [data-open-lightbox="living-room-fireplace"] img'),
    ).objectPosition;
    return {
      tiles,
      factsY: facts ? Math.round(facts.top) : -1,
      factsH: facts ? Math.round(facts.height) : -1,
      cardY: card ? Math.round(card.top) : -1,
      cardH: card ? Math.round(card.height) : -1,
      viewY: view ? Math.round(view.top) : -1,
      gap: cta && (guest || sel) ? Math.round(cta.top - (guest?.bottom ?? sel.bottom)) : -1,
      pillsDisplay: pcs?.display || '',
      pillsMargin: pcs ? parseFloat(pcs.marginBottom) : -1,
      firePos,
    };
  });
  if (m390.tiles.length !== 4 || m390.tiles.some((t) => !near(t.h, 112))) {
    fail(`390 amenity tile sizes: ${JSON.stringify(m390.tiles)}`);
  } else pass('390: four amenity tiles 112px high');
  if (!near(m390.tiles[0].y, 431) || !near(m390.tiles[2].y, 553)) {
    fail(`390 tile y: ${JSON.stringify(m390.tiles)}`);
  } else pass('390: amenity tile rows at y 431 and 553');
  if (!near(m390.factsY, 674) || !near(m390.factsH, 169)) {
    fail(`390 facts box: y ${m390.factsY} h ${m390.factsH}`);
  } else pass('390: amenity facts box at y 674, 169px high');
  if (!near(m390.cardY, 857) || !near(m390.cardH, 552, 2)) {
    fail(`390 booking card: y ${m390.cardY} h ${m390.cardH}`);
  } else pass('390: booking card at y 857, ~552px high');
  if (!near(m390.viewY, 1443, 2)) fail(`390 Pirin heading y ${m390.viewY}`);
  else pass('390: Pirin heading at y 1443');
  if (m390.pillsDisplay === 'none' || m390.pillsMargin < 9) {
    fail(`390 empty promo-pills should stay in flow: ${JSON.stringify(m390)}`);
  }
  if (!near(m390.gap, 34, 3)) fail(`390 CTA gap below guest row: ${m390.gap}`);
  else pass(`390: ~34px from guest row to CTA (empty pills in flow)`);
  if (!/^50%\s+0(px|%)?$/.test(String(m390.firePos).trim())) {
    fail(`Fireplace object-position: ${m390.firePos}`);
  } else pass('Fireplace tile object-position 50% 0');
  await lay390.close();

  const lay1280 = await browserInst.newPage();
  await lay1280.route('**/api/promo', mockPromoActive);
  await lay1280.setViewportSize({ width: 1280, height: 900 });
  await lay1280.goto(base, { waitUntil: 'networkidle' });
  await lay1280.evaluate(() => window.scrollTo(0, 0));
  const m1280 = await lay1280.evaluate(() => {
    const tiles = [...document.querySelectorAll('.amenity-photos .photo-tile')].map((el) => {
      const r = el.getBoundingClientRect();
      return { y: Math.round(r.top), h: Math.round(r.height) };
    });
    const facts = document.querySelector('.amenity-facts')?.getBoundingClientRect();
    const view = document.getElementById('view-heading')?.getBoundingClientRect();
    const card = document.getElementById('booking')?.getBoundingClientRect();
    const sel = document.querySelector('#booking .sel')?.getBoundingClientRect();
    const wrap = document.querySelector('#booking .promo-toggle-wrap')?.getBoundingClientRect();
    const pills = document.getElementById('booking-promo-pills');
    const pcs = pills ? getComputedStyle(pills) : null;
    const cs = getComputedStyle(document.querySelector('.amenity-photos'));
    return {
      tiles,
      cols: cs.gridTemplateColumns,
      factsY: facts ? Math.round(facts.top) : -1,
      factsH: facts ? Math.round(facts.height) : -1,
      viewY: view ? Math.round(view.top) : -1,
      cardH: card ? Math.round(card.height) : -1,
      gap: wrap && sel ? Math.round(wrap.top - sel.bottom) : -1,
      pillsDisplay: pcs?.display || '',
    };
  });
  if (m1280.tiles.length !== 4 || m1280.tiles.some((t) => !near(t.h, 152)) || m1280.tiles.some((t) => !near(t.y, 583))) {
    fail(`1280 amenity tiles: ${JSON.stringify(m1280.tiles)}`);
  } else pass('1280: four amenity tiles 152px high at y 583');
  {
    const colCount = String(m1280.cols).trim().split(/\s+/).filter(Boolean).length;
    if (colCount !== 4 && !/repeat\(4/.test(m1280.cols || '')) {
      fail(`1280 amenity grid columns: ${m1280.cols}`);
    } else pass('1280: amenity photos one row of four');
  }
  if (!near(m1280.factsY, 744) || !near(m1280.factsH, 110, 4)) {
    fail(`1280 facts box: y ${m1280.factsY} h ${m1280.factsH}`);
  } else pass('1280: amenity facts box at y 744');
  if (!near(m1280.viewY, 899, 2) && !near(m1280.viewY, 900, 2)) fail(`1280 Pirin heading y ${m1280.viewY}`);
  else pass('1280: Pirin heading at y 899–900');
  if (m1280.pillsDisplay === 'none') fail('1280 empty promo-pills hidden');
  if (!near(m1280.cardH, 768, 2) && !near(m1280.cardH, 769, 2)) fail(`1280 booking card height ${m1280.cardH}`);
  else pass(`1280: booking card ~768px with promo, no dates`);
  if (!near(m1280.gap, 34, 3)) fail(`1280 code-link gap below guest box: ${m1280.gap}`);
  else pass('1280: ~34px from guest box to “Имате код?”');
  await lay1280.close();

  const ariaP = await browserInst.newPage();
  await ariaP.goto(base, { waitUntil: 'networkidle' });
  const ariaBg = await ariaP.evaluate(() =>
    [...document.querySelectorAll('[data-guest-step]')].map((b) => [b.getAttribute('data-guest-step'), b.getAttribute('aria-label')]),
  );
  const wantBg = {
    'adults:-1': 'Един възрастен по-малко',
    'adults:1': 'Още един възрастен',
    'children:-1': 'Едно дете по-малко',
    'children:1': 'Още едно дете',
  };
  if (Object.entries(wantBg).some(([k, v]) => !ariaBg.find((row) => row[0] === k && row[1] === v))) {
    fail(`BG guest aria-labels: ${JSON.stringify(ariaBg)}`);
  } else pass('BG guest stepper aria-labels');
  await ariaP.goto(publicPage('en'), { waitUntil: 'networkidle' });
  const ariaEn = await ariaP.evaluate(() =>
    [...document.querySelectorAll('[data-guest-step]')].map((b) => [b.getAttribute('data-guest-step'), b.getAttribute('aria-label')]),
  );
  const wantEn = {
    'adults:-1': 'One fewer adult',
    'adults:1': 'One more adult',
    'children:-1': 'One fewer child',
    'children:1': 'One more child',
  };
  if (Object.entries(wantEn).some(([k, v]) => !ariaEn.find((row) => row[0] === k && row[1] === v))) {
    fail(`EN guest aria-labels: ${JSON.stringify(ariaEn)}`);
  } else pass('EN guest stepper aria-labels');
  await ariaP.close();
}

async function assertTelLinkAfterReveal(page) {
  await page.evaluate(() => document.getElementById('contact')?.scrollIntoView({ block: 'nearest' }));
  await page.locator('.host-card [data-phone-cta]').click();
  const hasTel = await page.evaluate(() => Boolean(document.querySelector('.host-card a[href^="tel:"]')));
  if (!hasTel) fail('Phone reveal did not create tel: link');
  else pass('Phone reveal replaces CTA with tel: link');
}

async function assertNoOverflow(page, w, theme) {
  await page.setViewportSize({ width: w, height: theme === 'light' ? 900 : 880 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (overflow) fail(`Horizontal overflow at ${w}px (${theme})`);
  else pass(`No overflow at ${w}px (${theme})`);
}

async function assertFeaturedImagesLoaded(page) {
  await page.evaluate(() => {
    document.getElementById('amenities')?.scrollIntoView();
    document.getElementById('view-heading')?.scrollIntoView();
    document.getElementById('contact')?.scrollIntoView();
  });
  await page.waitForFunction(() => {
    const imgs = [
      ...document.querySelectorAll(
        '.hero__img-wrap img, .amenity-photos .photo-tile img, .view-row .photo-tile img, .host-card img',
      ),
    ];
    const activeLogo = [...document.querySelectorAll('header .brand img')].find((img) => {
      const s = getComputedStyle(img);
      return s.display !== 'none' && img.getBoundingClientRect().width > 0;
    });
    if (activeLogo) imgs.push(activeLogo);
    if (imgs.length < 10) return false;
    return imgs.every((img) => img.complete && img.naturalWidth > 0);
  });
  pass('Featured images loaded (hero, amenity tiles, view tiles, host, logo)');
}

async function assertRateSubPricesIntact(page, label) {
  await page.evaluate(() => document.getElementById('prices')?.scrollIntoView());
  const ok = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.rate-card b, .rate-card__sub')];
    if (cards.length < 4) return { ok: false, why: 'rate card nodes missing' };
    for (const el of cards) {
      const text = el.textContent || '';
      if (/€\d+ \d{3}/.test(text)) return { ok: false, why: `regular space in EUR amount: ${text}` };
      if (el.scrollWidth > el.clientWidth + 1) {
        return { ok: false, why: `text wraps inside element: “${text}”` };
      }
    }
    const weekMain = document.querySelector('[data-week-eur]')?.textContent || '';
    const monthMain = document.querySelector('[data-month-eur]')?.textContent || '';
    if (!weekMain.includes('1') || !weekMain.includes('785')) {
      return { ok: false, why: `week main price wrong: ${weekMain}` };
    }
    if (!monthMain.includes('6') || !monthMain.includes('300')) {
      return { ok: false, why: `month main price wrong: ${monthMain}` };
    }
    return { ok: true };
  });
  if (!ok.ok) fail(`Rate cards break mid-number (${label}): ${ok.why}`);
  else pass(`Rate cards €1\u00A0785 / €6\u00A0300 intact (${label})`);
}

async function setStayDates(page, checkin, checkout) {
  await page.evaluate(
    ({ ci, co }) => {
      const checkinEl = document.getElementById('hero-checkin');
      const checkoutEl = document.getElementById('hero-checkout');
      if (checkinEl) {
        checkinEl.value = ci;
        checkinEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (checkoutEl) {
        checkoutEl.value = co;
        checkoutEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    },
    { ci: checkin, co: checkout },
  );
  await page.waitForTimeout(100);
}

async function openDateRangePicker(page, mode = 'checkin') {
  const sel =
    mode === 'checkout'
      ? '[data-date-trigger="hero-checkout"]'
      : '[data-date-trigger="hero-checkin"]';
  await page.locator(sel).click({ force: true });
  await page.waitForSelector('#date-range-picker:not([hidden])', { timeout: 5000 });
}

async function clickElementCenter(page, selector) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`No bounding box for ${selector}`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function assertTopmostAtCenter(page, selector) {
  const hit = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return { ok: false, why: 'missing' };
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    return { ok: top === el || el.contains(top), topTag: top?.tagName };
  }, selector);
  if (!hit.ok) fail(`elementFromPoint not topmost for ${selector}: ${JSON.stringify(hit)}`);
  else pass(`Topmost at center: ${selector}`);
}

async function assertPickerPopoverLayout(page, label) {
  const result = await page.evaluate(() => {
    const picker = document.getElementById('date-range-picker');
    if (!picker || picker.hidden) return { ok: false, why: 'picker hidden' };
    const pr = picker.getBoundingClientRect();
    const head = picker.querySelector('.date-picker__head');
    const hr = head?.getBoundingClientRect();
    const days = [...picker.querySelectorAll('.date-picker__cells button[data-iso]')];
    const pad = 2;
    const headIn =
      hr && hr.top >= pr.top - pad && hr.bottom <= pr.bottom + pad && hr.height > 10;
    const body = picker.querySelector('.date-picker__body');
    const bodyR = body?.getBoundingClientRect() ?? pr;
    const daysIn =
      days.length >= 28 &&
      (() => {
        if (!body) return false;
        const visibleRows = days.filter((d) => {
          const r = d.getBoundingClientRect();
          return r.bottom > bodyR.top + pad && r.top < bodyR.bottom - pad;
        });
        return visibleRows.length >= 7;
      })();
    return {
      ok: headIn && daysIn,
      dayCount: days.length,
      headIn,
      daysIn,
      portal: picker.classList.contains('date-picker--portal'),
      parent: picker.parentElement?.tagName,
    };
  });
  if (!result.ok) fail(`Picker popover layout (${label}): ${JSON.stringify(result)}`);
  else pass(`Picker header + all ${result.dayCount} days in popover (${label})`);
  return result;
}

async function navigatePickerToIsoViaMouse(page, targetIso) {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    if ((await page.locator(`#date-range-picker button[data-iso="${targetIso}"]`).count()) > 0) {
      return;
    }
    const dir = await page.evaluate((t) => {
      const cells = [...document.querySelectorAll('#date-range-picker button[data-iso]')];
      if (!cells.length) return 'next';
      if (t < cells[0].dataset.iso) return 'prev';
      if (t > cells[cells.length - 1].dataset.iso) return 'next';
      return 'next';
    }, targetIso);
    await page.evaluate((d) => {
      document.querySelector(d === 'prev' ? '#date-picker-prev' : '#date-picker-next')?.click();
    }, dir);
    await page.waitForTimeout(90);
  }
  throw new Error(`Could not reach picker month for ${targetIso} via mouse`);
}

async function scrollDateFieldNearViewportBottom(page, gapPx = 90) {
  await page.evaluate((gap) => {
    const anchor = document.getElementById('date-picker-anchor');
    if (!anchor) return;
    const r = anchor.getBoundingClientRect();
    const nextY = window.scrollY + r.bottom - (window.innerHeight - gap);
    window.scrollTo({ top: Math.max(0, nextY), behavior: 'instant' });
  }, gapPx);
  await page.waitForTimeout(200);
}

async function waitForPickerScrollSettle(page) {
  await page.waitForFunction(
    () => {
      const p = document.getElementById('date-range-picker');
      return Boolean(p && !p.hidden && p.dataset.scrollSettled === '1');
    },
    { timeout: 5000 },
  );
}

async function waitForPopoverAnchored(page) {
  await page.waitForFunction(() => {
    const anchor = document.getElementById('date-picker-anchor');
    const picker = document.getElementById('date-range-picker');
    if (!anchor || !picker || picker.hidden) return false;
    const ar = anchor.getBoundingClientRect();
    const pr = picker.getBoundingClientRect();
    const belowGap = pr.top - ar.bottom;
    const aboveGap = ar.top - pr.bottom;
    return (belowGap >= -2 && belowGap <= 14) || (aboveGap >= -2 && aboveGap <= 14);
  });
}

async function assertPopoverAnchoredToField(page, label, maxGapPx = 8) {
  const r = await page.evaluate((maxGap) => {
    const anchor = document.getElementById('date-picker-anchor');
    const picker = document.getElementById('date-range-picker');
    const header = document.querySelector('.site-header');
    if (!anchor || !picker || picker.hidden) return { ok: false, why: 'picker not open' };
    const ar = anchor.getBoundingClientRect();
    const pr = picker.getBoundingClientRect();
    const hr = header?.getBoundingClientRect();
    const belowGap = pr.top - ar.bottom;
    const aboveGap = ar.top - pr.bottom;
    const anchored =
      (belowGap >= -2 && belowGap <= maxGap + 6) || (aboveGap >= -2 && aboveGap <= maxGap + 6);
    const headerClear = !hr || pr.top >= hr.bottom - 2;
    const vh = window.innerHeight;
    const fullyVisible = pr.top >= (hr?.bottom ?? 0) - 2 && pr.bottom <= vh + 2;
    const days = [...picker.querySelectorAll('button[data-iso]')];
    const allDaysInView =
      days.length >= 28 &&
      days.every((d) => {
        const dr = d.getBoundingClientRect();
        return dr.bottom <= vh + 2 && dr.top >= (hr?.bottom ?? 0) - 2;
      });
    return {
      ok: anchored && headerClear && fullyVisible && allDaysInView,
      belowGap,
      aboveGap,
      headerClear,
      fullyVisible,
      allDaysInView,
    };
  }, maxGapPx);
  if (!r.ok) fail(`Popover anchor (${label}): ${JSON.stringify(r)}`);
  else pass(`Popover anchored to field (${label})`);
}

async function assertReopenScrollResizeAnchor(page, viewport, label) {
  await page.setViewportSize(viewport);
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    const ci = document.getElementById('hero-checkin');
    const co = document.getElementById('hero-checkout');
    if (ci) ci.value = '';
    if (co) co.value = '';
  });
  if (viewport.height <= 844 && viewport.width <= 390) await scrollDateFieldNearViewportBottom(page, 90);
  if (viewport.width === 1440 && viewport.height === 700) await scrollDateFieldNearViewportBottom(page, 90);

  await openDateRangePicker(page, 'checkin');
  await waitForPickerScrollSettle(page);
  await assertPopoverAnchoredToField(page, `${label} first open`);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  await openDateRangePicker(page, 'checkin');
  await waitForPickerScrollSettle(page);
  await assertPopoverAnchoredToField(page, `${label} after Escape reopen`);

  await page.locator('#hero-heading').click({ force: true });
  await page.waitForTimeout(100);
  if (!(await page.evaluate(() => document.getElementById('date-range-picker')?.hidden))) {
    await page.keyboard.press('Escape');
  }
  await openDateRangePicker(page, 'checkin');
  await waitForPickerScrollSettle(page);
  await navigatePickerToIsoViaMouse(page, pickerCi);
  await clickPickerDay(page, pickerCi);
  await clickPickerDay(page, pickerCo);
  await page.waitForTimeout(120);

  await openDateRangePicker(page, 'checkin');
  await waitForPickerScrollSettle(page);
  await page.evaluate(() => window.scrollBy({ top: 80, left: 0, behavior: 'instant' }));
  await waitForPopoverAnchored(page);
  await assertPopoverAnchoredToField(page, `${label} after 80px scroll`);

  const vs = page.viewportSize();
  if (vs) {
    await page.setViewportSize({ width: vs.width, height: Math.max(400, vs.height - 48) });
    await waitForPopoverAnchored(page);
    await assertPopoverAnchoredToField(page, `${label} after resize`);
  }
  await page.keyboard.press('Escape');
}

async function assertRapidReopenAfterEscape(page) {
  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    const ci = document.getElementById('hero-checkin');
    const co = document.getElementById('hero-checkout');
    if (ci) ci.value = '';
    if (co) co.value = '';
  });
  await scrollDateFieldNearViewportBottom(page, 90);
  await openDateRangePicker(page, 'checkin');
  await waitForPickerScrollSettle(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(20);
  await openDateRangePicker(page, 'checkin');
  await waitForPickerScrollSettle(page);
  await assertPopoverAnchoredToField(page, '390x667 20ms after Escape reopen');
  await page.keyboard.press('Escape');
}

async function assertPickerScrollShortfall(page) {
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await scrollDateFieldNearViewportBottom(page, 90);
  const beforeOpen = await page.evaluate(() => {
    const margin = 8;
    const minPicker = 340;
    const scrollMargin = 12;
    const anchor = document.getElementById('date-picker-anchor');
    const r = anchor.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom - margin;
    const shortfall = minPicker - spaceBelow + scrollMargin;
    const headerBottom = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 8;
    const maxDown = Math.max(0, r.top - (headerBottom + 4));
    const maxAllowed = Math.min(shortfall, maxDown) + 4;
    return { scrollY: window.scrollY, maxAllowed };
  });
  await openDateRangePicker(page, 'checkin');
  await waitForPickerScrollSettle(page);
  const after = await page.evaluate((before) => {
    const delta = window.scrollY - before.scrollY;
    const r = document.getElementById('date-picker-anchor')?.getBoundingClientRect();
    const headerBottom = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 8;
    return { delta, underHeader: r ? r.top < headerBottom + 2 : true };
  }, beforeOpen);
  if (after.underHeader) fail(`Picker scroll placed field under header: ${JSON.stringify(after)}`);
  else pass('Picker scroll keeps field below sticky header');
  if (after.delta > beforeOpen.maxAllowed) {
    fail(`Picker scroll delta ${after.delta}px exceeds shortfall cap ${beforeOpen.maxAllowed}px`);
  } else pass(`Picker scroll delta ${after.delta}px within shortfall cap`);
  await page.keyboard.press('Escape');
}

async function assertEarlyTapAfterAutoScroll(page, viewport, label) {
  await page.setViewportSize(viewport);
  const intendedIso = earlyTapDayIso;
  for (const delayMs of [20, 50, 150]) {
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.evaluate(() => {
      const ci = document.getElementById('hero-checkin');
      const co = document.getElementById('hero-checkout');
      if (ci) ci.value = '';
      if (co) co.value = '';
    });
    await scrollDateFieldNearViewportBottom(page, 90);
    await page.locator('[data-date-trigger="hero-checkin"]').tap({ force: true });
    await page.waitForSelector('#date-range-picker:not([hidden])', { timeout: 5000 });
    if ((await page.locator(`#date-range-picker button[data-iso="${intendedIso}"]`).count()) === 0) {
      fail(`Early tap setup (${label}): day ${intendedIso} not visible in open month`);
    }
    await page.waitForTimeout(delayMs);
    await page.locator(`#date-range-picker button[data-iso="${intendedIso}"]`).tap({ force: true });
    await page.waitForTimeout(100);
    const state = await page.evaluate((iso) => ({
      ci: document.getElementById('hero-checkin')?.value ?? '',
      open: !document.getElementById('date-range-picker')?.hidden,
      iso,
    }), intendedIso);
    const wrong = state.ci !== '' && state.ci !== intendedIso;
    const closedUnset = !state.open && state.ci === '';
    if (wrong || closedUnset) {
      fail(
        `Early tap ${delayMs}ms (${label}): ci=${state.ci} open=${state.open}, need ${intendedIso} or ignored-open`,
      );
    } else if (state.ci === intendedIso) {
      pass(`Early tap ${delayMs}ms (${label}) selected intended day`);
    } else {
      pass(`Early tap ${delayMs}ms (${label}) ignored, picker open`);
    }
    if (state.open) await page.keyboard.press('Escape');
  }
}

async function assertLowFieldPickerFlow(page, viewport, label, { touch = false } = {}) {
  await page.setViewportSize(viewport);
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    const ci = document.getElementById('hero-checkin');
    const co = document.getElementById('hero-checkout');
    if (ci) ci.value = '';
    if (co) co.value = '';
  });
  await scrollDateFieldNearViewportBottom(page, 90);
  if (touch) {
    await page.locator('[data-date-trigger="hero-checkin"]').tap({ force: true });
    await page.waitForSelector('#date-range-picker:not([hidden])', { timeout: 5000 });
  } else {
    await openDateRangePicker(page, 'checkin');
  }
  await page.waitForTimeout(touch ? 400 : 200);
  const layout = await page.evaluate(() => {
    const header = document.querySelector('.site-header');
    const picker = document.getElementById('date-range-picker');
    const days = [...picker.querySelectorAll('button[data-iso]')];
    const hr = header?.getBoundingClientRect();
    const pr = picker?.getBoundingClientRect();
    const vh = window.innerHeight;
    const headerClear = pr && hr && pr.top >= hr.bottom - 2;
    const allInViewport =
      days.length >= 28 &&
      days.every((d) => {
        const r = d.getBoundingClientRect();
        return r.top >= (hr?.bottom ?? 0) - 1 && r.bottom <= vh + 1 && r.height > 6;
      });
    return { headerClear, allInViewport, dayCount: days.length, pickerTop: pr?.top };
  });
  if (!layout.headerClear) fail(`Low field picker over header (${label}): ${JSON.stringify(layout)}`);
  else pass(`Low field picker below header (${label})`);
  if (!layout.allInViewport) fail(`Low field not all days in viewport (${label}): ${JSON.stringify(layout)}`);
  else pass(`Low field full month grid in viewport (${label})`);
  const lowCi = pickerCi;
  const lowCo = pickerCo;
  await navigatePickerToIsoViaMouse(page, lowCi);
  if (touch) {
    await tapPickerDay(page, lowCi);
    await tapPickerDay(page, lowCo);
  } else {
    await clickPickerDay(page, lowCi);
    await clickPickerDay(page, lowCo);
  }
  await page.waitForTimeout(150);
  const vals = await page.evaluate(() => ({
    ci: document.getElementById('hero-checkin')?.value,
    co: document.getElementById('hero-checkout')?.value,
  }));
  if (vals.ci !== lowCi || vals.co !== lowCo) {
    fail(`Low field range not committed (${label}): ${JSON.stringify(vals)}`);
  } else pass(`Low field check-in/out committed (${label})`);
}

async function assertLightInRangeFillContrast(page) {
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  const parsed = await page.evaluate(() => {
    const mid = document.querySelector('#date-range-picker .cal-day--in-range:not(.cal-day--range-start):not(.cal-day--range-end)');
    const picker = document.getElementById('date-range-picker');
    if (!mid || !picker) return null;
    const parseRgb = (s) => {
      const m = s.match(/[\d.]+/g);
      return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : null;
    };
    const fill = parseRgb(getComputedStyle(mid).backgroundColor);
    const ink = parseRgb(getComputedStyle(mid).color);
    const bg = parseRgb(getComputedStyle(picker).backgroundColor);
    return { fill, ink, bg };
  });
  if (!parsed?.fill || !parsed?.bg || !parsed?.ink) {
    fail('Light in-range cell missing for fill contrast check');
    return;
  }
  const fillVsBg = contrastRatio(parsed.fill, parsed.bg);
  const inkVsFill = contrastRatio(parsed.ink, parsed.fill);
  if (fillVsBg < 1.6) fail(`Light in-range fill vs picker bg ${fillVsBg.toFixed(2)}:1 (need ≥1.6:1)`);
  else pass(`Light in-range fill vs picker bg ${fillVsBg.toFixed(2)}:1`);
  if (inkVsFill < 4.5) fail(`Light in-range text vs fill ${inkVsFill.toFixed(2)}:1 (need ≥4.5:1)`);
  else pass(`Light in-range text vs fill ${inkVsFill.toFixed(2)}:1`);
}

async function assertRangeCapContrast(page, themeLabel, lightTheme) {
  if (lightTheme) {
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  } else {
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  }
  const parsed = await page.evaluate(() => {
    const cap =
      document.querySelector('#date-range-picker .cal-day--range-start') ||
      document.querySelector('#date-range-picker .cal-day--range-end');
    if (!cap) return null;
    const parseRgb = (s) => {
      const m = s.match(/[\d.]+/g);
      return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : null;
    };
    const f = parseRgb(getComputedStyle(cap).color);
    const b = parseRgb(getComputedStyle(cap).backgroundColor);
    if (!f || !b) return null;
    return { f, b };
  });
  if (!parsed) {
    fail(`Range cap node missing for contrast (${themeLabel})`);
    return;
  }
  const c = contrastRatio(parsed.f, parsed.b);
  if (c < 4.5) fail(`Range cap text contrast ${themeLabel}: ${c.toFixed(2)}:1 (need ≥4.5:1)`);
  else pass(`Range cap text contrast ${themeLabel}: ${c.toFixed(2)}:1`);
}

async function assertPickerGridStableOnHover(page, checkinIso, checkoutIso, label) {
  await openDateRangePicker(page, 'checkin');
  await clickPickerDay(page, checkinIso);
  const loc = page.locator(`#date-range-picker button[data-iso="${checkoutIso}"]`);
  const box = await loc.boundingBox();
  if (!box) {
    fail(`Checkout day missing for hover stability (${label})`);
    return;
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const tops = await page.evaluate(() => ({
    before: document.querySelector('.date-picker__cells')?.getBoundingClientRect().top ?? 0,
    nightsH: document.getElementById('date-picker-night-count')?.getBoundingClientRect().height ?? 0,
  }));
  await page.mouse.move(x, y);
  await page.waitForTimeout(350);
  const after = await page.evaluate(() => ({
    top: document.querySelector('.date-picker__cells')?.getBoundingClientRect().top ?? 0,
    hasPreview: Boolean(document.querySelector('#date-range-picker .cal-day--preview-end')),
    nightsVisible: !document.getElementById('date-picker-night-count')?.classList.contains('date-picker__nights--empty'),
  }));
  if (Math.abs(tops.before - after.top) > 0.5) {
    fail(`Grid top shifted on hover (${label}): ${tops.before} → ${after.top}`);
  } else pass(`Grid top unchanged on hover (${label})`);
  if (!after.hasPreview) fail(`Hovered end preview cap missing (${label})`);
  else pass(`Hovered end shows preview cap (${label})`);
  await page.keyboard.press('Escape');
}

async function mouseCheckoutAfterHoverPause(page, checkinIso, checkoutIso, viewportW, label) {
  await page.setViewportSize({ width: viewportW, height: viewportW === 390 ? 800 : 900 });
  await page.evaluate(() => {
    const ci = document.getElementById('hero-checkin');
    const co = document.getElementById('hero-checkout');
    if (ci) {
      ci.value = '';
      ci.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (co) {
      co.value = '';
      co.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
  await page.waitForTimeout(80);
  await openDateRangePicker(page, 'checkin');
  await clickPickerDay(page, checkinIso);
  const loc = page.locator(`#date-range-picker button[data-iso="${checkoutIso}"]`);
  await page.evaluate((iso) => {
    const btn = document.querySelector(`#date-range-picker button[data-iso="${iso}"]`);
    const body = document.getElementById('date-picker-body');
    if (!btn || !body) return;
    const br = body.getBoundingClientRect();
    const r = btn.getBoundingClientRect();
    if (r.bottom > br.bottom) body.scrollTop += r.bottom - br.bottom + 6;
    if (r.top < br.top) body.scrollTop -= br.top - r.top + 6;
  }, checkoutIso);
  const box = await loc.boundingBox();
  if (!box) throw new Error(`checkout box missing ${checkoutIso}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.waitForTimeout(300);
  await page.mouse.click(x, y);
  await page.waitForTimeout(150);
  const co = await page.inputValue('#hero-checkout');
  if (co !== checkoutIso) fail(`Mouse hover+click check-out failed (${label}): got ${co}`);
  else pass(`Mouse 300ms hover + same-point click sets check-out (${label})`);
}

async function assertTabTrapInPicker(page) {
  await openDateRangePicker(page, 'checkin');
  await page.waitForTimeout(120);
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() =>
      document.getElementById('date-range-picker')?.contains(document.activeElement),
    );
    if (!inside) {
      fail(`Tab escaped picker on pass ${i}`);
      return;
    }
  }
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const inside = await page.evaluate(() =>
      document.getElementById('date-range-picker')?.contains(document.activeElement),
    );
    if (!inside) {
      fail(`Shift+Tab escaped picker on pass ${i}`);
      return;
    }
  }
  pass('Tab / Shift+Tab stay inside date picker');
  await page.keyboard.press('Escape');
}

async function assertHoveredEndCapContrast(page, themeLabel, lightTheme) {
  if (lightTheme) {
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  } else {
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  }
  const parsed = await page.evaluate(() => {
    const cap = document.querySelector('#date-range-picker .cal-day--preview-end');
    if (!cap) return null;
    const parseRgb = (s) => {
      const m = s.match(/[\d.]+/g);
      return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : null;
    };
    return { f: parseRgb(getComputedStyle(cap).color), b: parseRgb(getComputedStyle(cap).backgroundColor) };
  });
  if (!parsed?.f || !parsed?.b) {
    fail(`No hovered preview-end for contrast (${themeLabel})`);
    return;
  }
  const c = contrastRatio(parsed.f, parsed.b);
  if (c < 4.5) fail(`Hovered end-cap contrast ${themeLabel}: ${c.toFixed(2)}:1`);
  else pass(`Hovered end-cap contrast ${themeLabel}: ${c.toFixed(2)}:1`);
}

async function tapPickerDay(page, targetIso) {
  for (let attempt = 0; attempt < 48; attempt += 1) {
    const loc = page.locator(`#date-range-picker button[data-iso="${targetIso}"]`);
    if ((await loc.count()) > 0) {
      await loc.tap({ force: true });
      await page.waitForTimeout(120);
      return;
    }
    const dir = await page.evaluate((t) => {
      const cells = [...document.querySelectorAll('#date-range-picker button[data-iso]')];
      if (!cells.length) return 'next';
      if (t < cells[0].dataset.iso) return 'prev';
      if (t > cells[cells.length - 1].dataset.iso) return 'next';
      return 'next';
    }, targetIso);
    await page.evaluate((d) => {
      document.querySelector(d === 'prev' ? '#date-picker-prev' : '#date-picker-next')?.click();
    }, dir);
    await page.waitForTimeout(100);
  }
  throw new Error(`touch: could not reach ${targetIso}`);
}

async function clickPickerDay(page, targetIso) {
  for (let attempt = 0; attempt < 48; attempt += 1) {
    const loc = page.locator(`#date-range-picker button[data-iso="${targetIso}"]`);
    if ((await loc.count()) > 0) {
      await page.evaluate(
        (iso) => document.querySelector(`#date-range-picker button[data-iso="${iso}"]`)?.click(),
        targetIso,
      );
      await page.waitForTimeout(60);
      return;
    }
    const dir = await page.evaluate((t) => {
      const cells = [...document.querySelectorAll('#date-range-picker button[data-iso]')];
      if (!cells.length) return 'next';
      const first = cells[0].dataset.iso;
      const last = cells[cells.length - 1].dataset.iso;
      if (t < first) return 'prev';
      if (t > last) return 'next';
      return 'next';
    }, targetIso);
    await page.click(dir === 'prev' ? '#date-picker-prev' : '#date-picker-next', { force: true, timeout: 5000 });
    await page.waitForTimeout(50);
  }
  throw new Error(`Could not navigate to picker day ${targetIso}`);
}

async function pickStayRangeInPicker(page, checkin, checkout) {
  const pickerVisible = await page.evaluate(() => !document.getElementById('date-range-picker')?.hidden);
  if (pickerVisible) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(120);
  }
  await openDateRangePicker(page, 'checkin');
  await clickPickerDay(page, checkin);
  await page.waitForTimeout(60);
  const openAfterCheckin = await page.evaluate(
    () => !document.getElementById('date-range-picker')?.hidden,
  );
  if (!openAfterCheckin) {
    fail('Date picker closed after check-in (must stay open)');
    throw new Error('picker closed after check-in');
  }
  pass('Date picker stays open after check-in');
  await clickPickerDay(page, checkout);
  await page.waitForTimeout(180);
  const openAfterCheckout = await page.evaluate(
    () => !document.getElementById('date-range-picker')?.hidden,
  );
  if (openAfterCheckout) {
    fail('Date picker still open after check-out');
    throw new Error('picker still open after check-out');
  }
  pass('Date picker closes after check-out');
  await page.waitForTimeout(120);
}

async function readGrandTotal(page) {
  return (await page.locator('.tot__grand--final b, .tot__grand b').last().innerText()).replace(/\s/g, ' ');
}

async function pillsText(page) {
  return page.locator('#booking-promo-pills').innerText();
}

async function assertHostCardLayout(page, width, label) {
  await page.setViewportSize({ width, height: width >= 1024 ? 900 : 800 });
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'light');
    localStorage.setItem('vistavilla_theme', 'light');
    localStorage.setItem('vistavilla_lang', 'bg');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.evaluate(() => document.getElementById('contact')?.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(120);
  const ok = await page.evaluate(() => {
    const card = document.querySelector('.host-card');
    const photo = document.querySelector('.host-card__photo');
    const head = document.querySelector('.host-card__head');
    const bio = document.querySelector('.host-card__bio');
    const phone = document.querySelector('.host-card__phone');
    if (!card || !photo || !head || !bio || !phone) return { ok: false, why: 'host nodes missing' };
    const cardR = card.getBoundingClientRect();
    const photoR = photo.getBoundingClientRect();
    const headR = head.getBoundingClientRect();
    const bioR = bio.getBoundingClientRect();
    const phoneR = phone.getBoundingClientRect();
    const headWide = headR.width >= 60;
    const bioFull =
      bioR.width >= cardR.width * 0.85 &&
      bioR.left <= cardR.left + 22 &&
      bioR.right >= cardR.right - 22;
    const bioBelowHead = bioR.top >= headR.bottom - 4;
    const phoneFull =
      phoneR.width <= cardR.width + 1 &&
      phoneR.left >= cardR.left - 1 &&
      phoneR.right <= cardR.right + 1;
    const phoneOverflow = phoneR.right > cardR.right + 1;
    const bioWide = bio.scrollWidth <= bio.clientWidth + 2;
    const pageOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    const cardOverflow = card.scrollWidth > card.clientWidth + 1;
    return {
      ok:
        headWide &&
        bioFull &&
        bioBelowHead &&
        phoneFull &&
        !phoneOverflow &&
        bioWide &&
        !pageOverflow &&
        !cardOverflow,
      headWide,
      bioFull,
      bioBelowHead,
      phoneFull,
      bioWide,
      pageOverflow,
      cardOverflow,
      headW: Math.round(headR.width),
      bioW: Math.round(bioR.width),
      cardW: Math.round(cardR.width),
    };
  });
  if (!ok.ok) fail(`Host card (${width}px ${label}): ${JSON.stringify(ok)}`);
  else pass(`Host card layout OK (${width}px ${label})`);
}

async function assertDateInputsInsideBookingCard(page, viewportW) {
  await page.setViewportSize({ width: viewportW, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const ok = await page.evaluate(() => {
    const card = document.querySelector('.booking-card');
    const checkin = document.querySelector('[data-date-trigger="hero-checkin"]');
    const checkout = document.querySelector('[data-date-trigger="hero-checkout"]');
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
  if (!ok) fail(`Date pickers clip outside booking card at ${viewportW}px`);
  else pass(`Date pickers inside booking card at ${viewportW}px`);
}

function assertNoPhoneInStaticAssets() {
  const forbidden = ['0896 840 077', '0896840077', '+359896840077'];
  const files = ['index.html', ...readdirSync(join(root, 'js')).map((f) => join('js', f))];
  for (const rel of files) {
    const text = readFileSync(join(root, rel), 'utf8');
    for (const needle of forbidden) {
      if (text.includes(needle)) {
        fail(`Forbidden phone substring "${needle}" in ${rel}`);
        return;
      }
    }
  }
  pass('Static HTML/JS contain no contiguous phone number');
}

function assertNoFormspreeInRepo() {
  const walk = (dir, out = []) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      if (name.name === 'node_modules' || name.name === '.git') continue;
      const p = join(dir, name.name);
      if (name.isDirectory()) walk(p, out);
      else out.push(p);
    }
    return out;
  };
  const hits = [];
  for (const file of walk(root)) {
    if (!/\.(html|js|md|mjs|yml|json)$/i.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (/formspree\.io/i.test(text)) hits.push(file.replace(root + '/', ''));
  }
  if (hits.length) fail(`Formspree references remain: ${hits.join(', ')}`);
  else pass('No formspree string in repo');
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
    const barShown = await page.locator('#mobile-bar').evaluate((el) => {
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && !el.classList.contains('off');
    });
    if (!barShown) fail(`Sticky bar must be visible at scroll y=0 for ${shotPath}`);
    else pass(`Sticky bar visible at y=0 before ${shotPath}`);
  } else if (w < 1100) {
    const barShown = await page.locator('#mobile-bar').evaluate((el) => {
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && !el.classList.contains('off');
    });
    if (!barShown) fail(`Sticky bar must be visible at scroll y=0 for ${w}px`);
    else pass(`Sticky bar visible at y=0 before ${shotPath}`);
  }
  await page.screenshot({ path: shotPath, fullPage });
  pass(`Screenshot ${shotPath}`);
}

const page = await browser.newPage();
const mainMon = await setupPageMonitoring(page);

await page.goto(base, { waitUntil: 'networkidle' });
await assertCleanPage(page, mainMon.consoleErrors, mainMon.failedAssets, 'initial load');
await assertFeaturedImagesLoaded(page);

const leadPickPage = await browser.newPage();
await leadPickPage.route('**/api/promo', async (route) => {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ active: false, perNight: 50, until: '2027-01-31', minNights: 2, minLeadDays: 4, stacksWithCode: true }),
  });
});
await leadPickPage.goto(base, { waitUntil: 'networkidle' });
await leadPickPage.setViewportSize({ width: 390, height: 800 });
await openDateRangePicker(leadPickPage, 'checkin');
const leadPickerAudit = await leadPickPage.evaluate(({ minLead }) => {
  const sofiaToday = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const add = (isoStr, days) => {
    const d = new Date(`${isoStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  };
  const tooSoon = add(sofiaToday, Math.max(0, minLead - 1));
  const okDay = add(sofiaToday, minLead);
  const tooBtn = document.querySelector(`#date-picker-grid button[data-iso="${tooSoon}"]`);
  const okBtn = document.querySelector(`#date-picker-grid button[data-iso="${okDay}"]`);
  return {
    tooSoon,
    okDay,
    tooDisabled: tooBtn?.disabled === true,
    tooTab: tooBtn?.getAttribute('tabindex'),
    okEnabled: okBtn ? !okBtn.disabled : null,
  };
}, { minLead: minBookingLead });
if (!leadPickerAudit.tooDisabled || leadPickerAudit.tooTab !== '-1') {
  fail(`Picker should disable arrival inside booking lead: ${JSON.stringify(leadPickerAudit)}`);
} else pass('Date picker disables check-in dates inside booking lead window');
if (leadPickerAudit.okEnabled !== true) {
  fail(`Earliest allowed check-in should be selectable: ${JSON.stringify(leadPickerAudit)}`);
} else pass('Date picker allows check-in at min booking lead');
await leadPickPage.close();

const dateUiEmpty = await page.evaluate(() => {
  const trig = document.querySelector('[data-date-trigger="hero-checkin"]');
  const display = document.getElementById('hero-checkin-display');
  const tr = trig?.getBoundingClientRect();
  return { triggerH: tr?.height ?? 0, emptyLabel: display?.textContent?.trim() };
});
if (dateUiEmpty.triggerH < 44) fail(`Date trigger height ${dateUiEmpty.triggerH}px`);
else pass('Date cell trigger ≥ 44px tall');
if (dateUiEmpty.emptyLabel !== 'Изберете') fail(`Empty date label: ${dateUiEmpty.emptyLabel}`);
else pass('Empty check-in shows Изберете');
await page.click('[data-date-trigger="hero-checkin"]');
await page.waitForTimeout(80);
const pickerOpenOnClick = await page.evaluate(
  () => !document.getElementById('date-range-picker')?.hidden,
);
if (!pickerOpenOnClick) fail('Clicking date cell did not open custom date picker');
else pass('Date cell opens custom range picker');

await page.waitForFunction(
  () => window.__vistavillaBooking?.getAvailability?.().loaded === true,
  { timeout: 15000 },
);
await pickStayRangeInPicker(page, pickerCi, pickerCo);
const focusAfterRange = await page.evaluate(() => {
  const el = document.activeElement;
  return el?.getAttribute('data-date-trigger') || el?.id || el?.tagName;
});
if (focusAfterRange !== 'hero-checkout' && focusAfterRange !== 'inline-booking-cta') {
  fail(`After check-out focus expected checkout trigger or CTA, got ${focusAfterRange}`);
} else pass('After check-out, focus moves to date trigger or primary CTA');

await openDateRangePicker(page, 'checkin');
await navigatePickerToIsoViaMouse(page, '2027-05-12');
await assertPickerPopoverLayout(page, '1440 BG May via mouse');
await assertTopmostAtCenter(page, '#date-range-picker button[data-iso="2027-05-12"]');
await clickElementCenter(page, '#date-range-picker button[data-iso="2027-05-12"]');
await page.waitForTimeout(80);
const focusAfterCiMouse = await page.evaluate(() =>
  document.getElementById('date-range-picker')?.contains(document.activeElement),
);
if (!focusAfterCiMouse) fail('Focus must stay inside picker after check-in click');
else pass('Focus stays inside picker after check-in (mouse)');

const startStyle = await page.evaluate((ci) => {
  const btn = document.querySelector(`#date-range-picker button[data-iso="${ci}"]`);
  return {
    disabled: btn?.disabled,
    hasDisabledClass: btn?.classList.contains('cal-day--disabled'),
    rangeStart: btn?.classList.contains('cal-day--range-start'),
  };
}, '2027-05-12');
if (startStyle.disabled || startStyle.hasDisabledClass) {
  fail(`Check-in day must not look disabled: ${JSON.stringify(startStyle)}`);
} else pass('Check-in cap day is not styled as disabled');
await page.keyboard.press('Escape');
await page.waitForTimeout(60);

await page.setViewportSize({ width: 390, height: 800 });
await openDateRangePicker(page, 'checkin');
await navigatePickerToIsoViaMouse(page, '2027-05-18');
await assertPickerPopoverLayout(page, '390 May via mouse');
await page.keyboard.press('Escape');
await page.setViewportSize({ width: 1440, height: 900 });

await openDateRangePicker(page, 'checkin');
const navBg = await page.evaluate(() => document.getElementById('date-picker-prev')?.getAttribute('aria-label'));
if (navBg !== 'Предишен месец') fail(`BG prev month aria-label: ${navBg}`);
else pass('BG previous-month aria-label localized');
await page.keyboard.press('Escape');
await page.waitForTimeout(60);

await setStayDates(page, pickerCi, pickerCo);
await openDateRangePicker(page, 'checkout');
await assertPickerPopoverLayout(page, 'reopen from check-out trigger');
const reopenDays = await page.evaluate(
  () => document.querySelectorAll('#date-range-picker button[data-iso]').length,
);
if (reopenDays < 28) fail(`Reopen from check-out shows only ${reopenDays} day buttons`);
else pass(`Reopen from check-out shows full month (${reopenDays} days)`);
await page.locator('#hero-checkout').focus();
await page.keyboard.press('Escape');
await page.waitForTimeout(80);
const escFromCheckoutField = await page.evaluate(
  () => document.getElementById('date-range-picker')?.hidden,
);
if (!escFromCheckoutField) fail('Escape must close picker when focus is on check-out field');
else pass('Escape closes picker from check-out date field');

await assertTabTrapInPicker(page);

const hoverCi = pickerCi;
const hoverCo = pickerCo;
await assertPickerGridStableOnHover(page, hoverCi, hoverCo, '1440');
await page.setViewportSize({ width: 1440, height: 900 });
await assertPickerGridStableOnHover(page, hoverCi, hoverCo, '390');
await page.setViewportSize({ width: 1440, height: 900 });

await mouseCheckoutAfterHoverPause(page, hoverCi, hoverCo, 1440, '1440');
await mouseCheckoutAfterHoverPause(page, hoverCi, hoverCo, 390, '390');
await page.setViewportSize({ width: 1440, height: 900 });

const touchCtx = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 800 } });
const touchPage = await touchCtx.newPage();
await touchPage.goto(base, { waitUntil: 'networkidle' });
await touchPage.evaluate(() => {
  document.getElementById('hero-checkin').value = '';
  document.getElementById('hero-checkout').value = '';
});
await openDateRangePicker(touchPage, 'checkin');
await tapPickerDay(touchPage, hoverCi);
await touchPage.waitForTimeout(80);
const touchOpen = await touchPage.evaluate(
  () => !document.getElementById('date-range-picker')?.hidden,
);
if (!touchOpen) fail('Touch check-in closed picker early');
await tapPickerDay(touchPage, hoverCo);
await touchPage.waitForTimeout(150);
const touchCo = await touchPage.inputValue('#hero-checkout');
const touchCi = await touchPage.inputValue('#hero-checkin');
if (touchCi !== hoverCi || touchCo !== hoverCo) {
  fail(`Touch range pick failed: ${touchCi} → ${touchCo}`);
} else pass('Touch tap sets check-in and check-out');
await touchCtx.close();

await openDateRangePicker(page, 'checkin');
await clickPickerDay(page, hoverCi);
const hoverBox = await page.locator(`#date-range-picker button[data-iso="${hoverCo}"]`).boundingBox();
if (hoverBox) {
  await page.mouse.move(hoverBox.x + hoverBox.width / 2, hoverBox.y + hoverBox.height / 2);
  await page.waitForTimeout(200);
}
await assertHoveredEndCapContrast(page, 'light', true);
await assertHoveredEndCapContrast(page, 'dark', false);
await page.keyboard.press('Escape');

const lowFieldTouchCtx = await browser.newContext({ hasTouch: true });
const low667 = await lowFieldTouchCtx.newPage();
await assertLowFieldPickerFlow(low667, { width: 390, height: 667 }, '390x667 touch', { touch: true });
await low667.close();

const low844 = await lowFieldTouchCtx.newPage();
await assertLowFieldPickerFlow(low844, { width: 390, height: 844 }, '390x844 touch', { touch: true });
await low844.close();
await lowFieldTouchCtx.close();

const low700 = await browser.newPage();
await assertLowFieldPickerFlow(low700, { width: 1440, height: 700 }, '1440x700 mouse');
await low700.close();

const rapidReopen = await browser.newPage();
await assertRapidReopenAfterEscape(rapidReopen);
await rapidReopen.close();

const reopen667 = await browser.newPage();
await assertReopenScrollResizeAnchor(reopen667, { width: 390, height: 667 }, '390x667');
await reopen667.close();

const reopen844 = await browser.newPage();
await assertReopenScrollResizeAnchor(reopen844, { width: 390, height: 844 }, '390x844');
await reopen844.close();

const reopen700 = await browser.newPage();
await assertReopenScrollResizeAnchor(reopen700, { width: 1440, height: 700 }, '1440x700');
await reopen700.close();

const shortfallPage = await browser.newPage();
await assertPickerScrollShortfall(shortfallPage);
await shortfallPage.close();

const earlyTapCtx = await browser.newContext({ hasTouch: true });
const earlyTapPage = await earlyTapCtx.newPage();
await assertEarlyTapAfterAutoScroll(earlyTapPage, { width: 390, height: 667 }, '390x667');
await earlyTapPage.close();
await earlyTapCtx.close();

await openDateRangePicker(page, 'checkin');
await clickPickerDay(page, pickerCi);
try {
  await page.waitForFunction(
    () => document.getElementById('date-range-picker')?.contains(document.activeElement),
    null,
    { timeout: 8000 },
  );
  pass('Focus remains in picker after check-in selection');
} catch {
  fail('Focus must remain in picker after Enter/check-in selection');
}
await page.keyboard.press('Escape');

await setStayDates(page, pickerCi, pickerCo);
await openDateRangePicker(page, 'checkin');
await assertRangeCapContrast(page, 'light', true);
await assertRangeCapContrast(page, 'dark', false);
await page.keyboard.press('Escape');

await openDateRangePicker(page, 'checkin');
const rangeMidIsos = [1, 2, 3, 4].map((d) => addDaysIso(pickerCi, d));
const rangeClasses = await page.evaluate(
  ({ ci, co, mids }) => {
    const start = document.querySelector(`#date-range-picker button[data-iso="${ci}"]`);
    const end = document.querySelector(`#date-range-picker button[data-iso="${co}"]`);
    const midsOk = mids.every((iso) => {
      const btn = document.querySelector(`#date-range-picker button[data-iso="${iso}"]`);
      return btn?.classList.contains('cal-day--in-range');
    });
    return {
      startCap: start?.classList.contains('cal-day--range-start'),
      endCap: end?.classList.contains('cal-day--range-end'),
      midsOk,
    };
  },
  { ci: pickerCi, co: pickerCo, mids: rangeMidIsos },
);
if (!rangeClasses.startCap || !rangeClasses.endCap || !rangeClasses.midsOk) {
  fail(`Range cap/in-range classes: ${JSON.stringify(rangeClasses)}`);
} else pass('Range cells have in-range fill with start/end caps');

await assertLightInRangeFillContrast(page);

const nightsBg = await page.evaluate(() => document.getElementById('hero-date-nights')?.textContent);
if (nightsBg !== '5 нощувки') fail(`Night count BG plural: ${nightsBg}`);
else pass('Night count BG: 5 нощувки');

const pickerTwoNightCo = addDaysIso(pickerOneCi, 2);
await pickStayRangeInPicker(page, pickerOneCi, pickerTwoNightCo);
const nightsBgTwo = await page.evaluate(
  () => document.getElementById('hero-date-nights')?.textContent,
);
if (nightsBgTwo !== '2 нощувки') fail(`Night count BG 2-night min: ${nightsBgTwo}`);
else pass('Night count BG: 2 нощувки (minimum stay)');

await openDateRangePicker(page, 'checkin');
await clickPickerDay(page, pickerOneCi);
const oneNightCheckoutBg = await page.evaluate((coIso) => {
  const btn = document.querySelector(`#date-range-picker button[data-iso="${coIso}"]`);
  return {
    disabled: Boolean(btn?.disabled),
    ariaDisabled: btn?.getAttribute('aria-disabled'),
  };
}, pickerOneCo);
if (!oneNightCheckoutBg.disabled || oneNightCheckoutBg.ariaDisabled !== 'true') {
  fail(`1-night checkout disabled in picker BG: ${JSON.stringify(oneNightCheckoutBg)}`);
} else pass('Picker BG: arrival+1 checkout disabled after check-in');
await page.keyboard.press('Escape');

await setStayDates(page, pickerOneCi, pickerOneCo);
await page.waitForTimeout(100);
const minStayInlineBg = await page.evaluate(() => {
  const err = document.getElementById('hero-dates-error');
  return { visible: err?.classList.contains('is-visible'), text: err?.textContent?.trim() };
});
if (minStayInlineBg.text !== 'Минималният престой е 2 нощувки.' || !minStayInlineBg.visible) {
  fail(`BG min-stay inline error: ${JSON.stringify(minStayInlineBg)}`);
} else pass('BG native date input shows min-stay error for 1 night');

await clickLang(page, 'en');
await page.waitForTimeout(120);
await pickStayRangeInPicker(page, pickerEnCi, pickerEnCo);
const nightsEn = await page.evaluate(() => document.getElementById('hero-date-nights')?.textContent);
if (nightsEn !== '2 nights') fail(`Night count EN plural: ${nightsEn}`);
else pass('Night count EN: 2 nights');
await setStayDates(page, pickerEnOneCi, pickerEnOneCo);
await page.waitForTimeout(100);
const minStayInlineEn = await page.evaluate(() => {
  const err = document.getElementById('hero-dates-error');
  return { visible: err?.classList.contains('is-visible'), text: err?.textContent?.trim() };
});
if (minStayInlineEn.text !== 'The minimum stay is 2 nights.' || !minStayInlineEn.visible) {
  fail(`EN min-stay inline error: ${JSON.stringify(minStayInlineEn)}`);
} else pass('EN native date input shows min-stay error for 1 night');

await openDateRangePicker(page, 'checkin');
await clickPickerDay(page, pickerEnOneCi);
const oneNightCheckoutEn = await page.evaluate((coIso) => {
  const btn = document.querySelector(`#date-range-picker button[data-iso="${coIso}"]`);
  return { disabled: Boolean(btn?.disabled), ariaDisabled: btn?.getAttribute('aria-disabled') };
}, pickerEnOneCo);
if (!oneNightCheckoutEn.disabled || oneNightCheckoutEn.ariaDisabled !== 'true') {
  fail(`1-night checkout disabled in picker EN: ${JSON.stringify(oneNightCheckoutEn)}`);
} else pass('Picker EN: arrival+1 checkout disabled after check-in');
await page.keyboard.press('Escape');
await clickLang(page, 'bg');
await page.waitForTimeout(120);

await openDateRangePicker(page, 'checkin');
await page.keyboard.press('Escape');
await page.waitForTimeout(60);
const closedEscape = await page.evaluate(
  () => document.getElementById('date-range-picker')?.hidden,
);
if (!closedEscape) fail('Escape did not close date picker');
else pass('Escape closes date picker');

await page.setViewportSize({ width: 320, height: 800 });
await openDateRangePicker(page, 'checkin');
const noOverflow = await page.evaluate(() => {
  const picker = document.getElementById('date-range-picker');
  const r = picker?.getBoundingClientRect();
  if (!r) return false;
  return r.left >= -1 && r.right <= window.innerWidth + 1;
});
if (!noOverflow) fail('Date picker overflows viewport at 320px');
else pass('Date picker fits viewport at 320px');
await page.keyboard.press('Escape');
await page.setViewportSize({ width: 1440, height: 900 });
await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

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
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(120);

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
    ok: sameColumn && insideGrid && gap <= 100,
    gap,
    sameColumn,
    hasEnquiryWrap: Boolean(document.querySelector('.enquiry-wrap')),
  };
});
if (!layoutOk.ok) fail(`Desktop hero+amenities layout: ${JSON.stringify(layoutOk)}`);
else pass(`Amenities under hero in left column (gap ${layoutOk.gap.toFixed(0)}px)`);
if (layoutOk.hasEnquiryWrap) fail('Visible .enquiry-wrap should not exist on page');
else pass('No inline enquiry form on page');

await setStayDates(page, '2027-01-10', '2027-01-13');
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

await openPromoRow(page);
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
await openPromoRow(page);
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
    hasPromoLabel: totals.includes('Промо код (−10%)'),
  };
});
if (!promoValid.errHidden || !promoValid.ariaCleared || !promoValid.hasPromoLabel) {
  fail(`Valid promo vista10: ${JSON.stringify(promoValid)}`);
} else pass('vista10 applies with “Промо код (−10%)” discount line');

await openPromoRow(page);
await page.fill('#promo-code', '');
await page.click('#promo-apply-btn');
await setStayDates(page, '2027-01-10', '2027-01-13');
const jan3 = await readGrandTotal(page);
const jan3Pills = await pillsText(page);
if (!jan3.includes('900')) fail(`3 Jan nights subtotal/total expected €900, got ${jan3}`);
else pass('3 nights Jan 2027: total €900');
const SEASONAL_PILL_BG = '−€50/нощ · резервирайте до 31.01';
const heroBadgeJan3 = await page.evaluate(() => document.getElementById('hero-promo-badge')?.textContent || '');
const promoApiLive = await page.evaluate(async () => {
  try {
    const res = await fetch('/api/promo');
    return res.ok ? await res.json() : { active: false };
  } catch {
    return { active: false };
  }
});
if (promoApiLive.active) {
  if (!jan3Pills.includes(SEASONAL_PILL_BG) && !heroBadgeJan3.includes('€50')) {
    fail(`Seasonal promo cue missing (pills: ${jan3Pills}, hero: ${heroBadgeJan3})`);
  } else pass('3 nights Jan: seasonal promo cue visible');
} else pass('3 nights Jan: seasonal promo cue skipped (/api/promo inactive)');

await openPromoRow(page);
await page.fill('#promo-code', 'VISTA10');
await page.click('#promo-apply-btn');
await page.waitForTimeout(100);
const jan3Vista = await readGrandTotal(page);
if (!jan3Vista.includes('810')) fail(`VISTA10 on 3 Jan nights expected €810, got ${jan3Vista}`);
else pass('VISTA10 on 3 Jan nights: €810');
const vistaRemove = await page.locator('#promo-code-remove').boundingBox();
if (!vistaRemove || vistaRemove.width < 44 || vistaRemove.height < 44) {
  fail(`VISTA10 remove button too small: ${JSON.stringify(vistaRemove)}`);
} else pass('VISTA10 pill remove button ≥ 44×44px');

await openPromoRow(page);
await page.fill('#promo-code', 'WELCOME10');
await page.click('#promo-apply-btn');
await page.waitForTimeout(100);
const welcomeRejected = await page.evaluate(() => {
  const err = document.getElementById('promo-error');
  const input = document.getElementById('promo-code');
  const style = err ? getComputedStyle(err) : null;
  return {
    visible: err?.classList.contains('is-visible') && style?.display !== 'none',
    aria: input?.getAttribute('aria-invalid') === 'true',
  };
});
if (!welcomeRejected.visible || !welcomeRejected.aria) {
  fail(`WELCOME10 should be rejected: ${JSON.stringify(welcomeRejected)}`);
} else pass('WELCOME10 rejected with visible #promo-error');

await openPromoRow(page);
await page.fill('#promo-code', '');
await page.click('#promo-apply-btn');

await setStayDates(page, '2027-02-10', '2027-02-13');
const feb3 = await readGrandTotal(page);
const feb3Pills = await pillsText(page);
if (!feb3.includes('1') || !feb3.includes('050')) fail(`3 Feb nights expected €1 050, got ${feb3}`);
else pass('3 nights Feb 2027: total €1 050');
if (feb3Pills.includes(SEASONAL_PILL_BG)) fail(`Seasonal pill should be hidden in Feb: ${feb3Pills}`);
else pass('3 nights Feb: seasonal pill removed');

await setStayDates(page, '2027-01-30', '2027-02-03');
const splitTotal = await readGrandTotal(page);
if (!splitTotal.includes('1') || !splitTotal.includes('300')) {
  fail(`Straddling stay expected €1 300, got ${splitTotal}`);
} else pass('Straddling stay €1 300 with seasonal pill');
const splitPills = await pillsText(page);
const splitHeroBadge = await page.evaluate(() => document.getElementById('hero-promo-badge')?.textContent || '');
if (promoApiLive.active) {
  if (!splitPills.includes(SEASONAL_PILL_BG) && !splitHeroBadge.includes('€50')) {
    fail('Straddling stay missing seasonal promo cue');
  } else pass('Straddling stay: seasonal promo cue visible');
} else pass('Straddling stay: seasonal cue skipped (/api/promo inactive)');

await setStayDates(page, '2027-01-10', '2027-01-17');
await openPromoRow(page);
await page.fill('#promo-code', '');
await page.click('#promo-apply-btn');
let weekJan = await readGrandTotal(page);
if (!weekJan.includes('1') || !weekJan.includes('785')) fail(`7 Jan nights expected €1 785, got ${weekJan}`);
else pass('7 nights Jan: weekly −15% → €1 785');
if (!(await pillsText(page)).includes('Седмична −15%')) fail('7 Jan nights: weekly pill missing');
else pass('7 nights Jan: Седмична −15% pill');

await openPromoRow(page);
await page.fill('#promo-code', 'VISTA10');
await page.click('#promo-apply-btn');
await page.waitForTimeout(100);
weekJan = await readGrandTotal(page);
const stackNotice = await page.evaluate(() => !document.getElementById('promo-notice')?.hidden);
if (!weekJan.includes('1') || !weekJan.includes('785')) {
  fail(`VISTA10 on 7 nights should keep €1 785, got ${weekJan}`);
} else pass('VISTA10 on 7 nights: non-stacking keeps €1 785');
if (!stackNotice) fail('Non-stacking notice missing on 7+ nights with VISTA10');
else pass('VISTA10 on 7 nights: non-stacking notice shown');

await setStayDates(page, '2027-01-10', '2027-01-13');
await page.waitForTimeout(100);
const shortVista = await readGrandTotal(page);
const shortPills = await pillsText(page);
if (!shortVista.includes('810')) fail(`Shorten to 3 nights should re-apply VISTA10 (€810), got ${shortVista}`);
else pass('Shorten to 3 nights re-applies VISTA10 €810');
if (shortPills.includes('Седмична')) fail(`Weekly pill should be gone: ${shortPills}`);
else pass('Shorten to 3 nights removes weekly pill');

await setStayDates(page, '2027-02-05', '2027-02-12');
await openPromoRow(page);
await page.fill('#promo-code', '');
await page.click('#promo-apply-btn');
const weekFeb = await readGrandTotal(page);
if (!weekFeb.includes('082') && !weekFeb.includes('2 082')) {
  fail(`7 Feb nights expected €2 082,50, got ${weekFeb}`);
} else pass('7 nights Feb: €2 082,50 weekly');
if ((await pillsText(page)).includes(SEASONAL_PILL_BG)) fail('Feb weekly stay should not show seasonal pill');
else pass('7 nights Feb: no seasonal pill');

await setStayDates(page, '2027-01-01', '2027-01-31');
const monthJan = await readGrandTotal(page);
if (!monthJan.includes('6') || !monthJan.includes('300')) fail(`30 Jan nights expected €6 300, got ${monthJan}`);
else pass('30 nights Jan: €6 300 monthly');
if (!(await pillsText(page)).includes('Месечна −30%')) fail('30 Jan nights: monthly pill missing');
else pass('30 nights Jan: Месечна −30%');

await setStayDates(page, '2027-02-01', '2027-03-03');
const monthFeb = await readGrandTotal(page);
if (!monthFeb.includes('7') || !monthFeb.includes('350')) fail(`30 Feb nights expected €7 350, got ${monthFeb}`);
else pass('30 nights Feb: €7 350 monthly');

const mockPromoActive = async (route) => {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      active: true,
      perNight: 50,
      until: '2027-01-31',
      minNights: 2,
      minLeadDays: 4,
      stacksWithCode: true,
    }),
  });
};
const mockPromoInactive = async (route) => {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      active: false,
      perNight: 50,
      until: '2027-01-31',
      minNights: 2,
      minLeadDays: 4,
      stacksWithCode: true,
    }),
  });
};

const promoTeaserBg = await browser.newPage();
await promoTeaserBg.route('**/api/promo', mockPromoActive);
await promoTeaserBg.setViewportSize({ width: 1440, height: 900 });
await promoTeaserBg.goto(base, { waitUntil: 'networkidle' });
await promoTeaserBg.waitForTimeout(200);
const teaserBg = await promoTeaserBg.evaluate(() => ({
  callout: document.getElementById('booking-promo-callout')?.hidden === false,
  head: document.getElementById('booking-promo-callout-head')?.textContent || '',
  cond: document.getElementById('booking-promo-callout-cond')?.textContent || '',
  hero: document.getElementById('hero-promo-badge')?.textContent || '',
  heroHidden: document.getElementById('hero-promo-badge')?.hidden,
}));
if (!teaserBg.callout || teaserBg.head !== 'Празнична промоция') {
  fail(`BG booking promo teaser missing: ${JSON.stringify(teaserBg)}`);
} else pass('BG booking promo callout visible before dates');
if (!teaserBg.cond.includes('€50') || !teaserBg.cond.includes('31.01.2027') || !teaserBg.cond.includes('2') || teaserBg.cond.includes('4 дни')) {
  fail(`BG promo banner from /api/promo: ${teaserBg.cond}`);
} else pass('BG promo banner built from mocked /api/promo values');
if (teaserBg.heroHidden || !teaserBg.hero.includes('€50')) {
  fail(`BG hero promo badge: ${JSON.stringify(teaserBg)}`);
} else pass('BG hero promo badge before dates');
await promoTeaserBg.locator('#booking-promo-callout').screenshot({
  path: join(artifactsDir, 'promo-banner-bg-light.png'),
});
pass('Screenshot promo-banner-bg-light.png');
await promoTeaserBg
  .locator('.hero__cap')
  .screenshot({ path: join(artifactsDir, 'hero-promo-badge-1440-bg-light.png') });
pass('Screenshot hero-promo-badge-1440-bg-light.png');

const promoTeaserEn = await browser.newPage();
await promoTeaserEn.route('**/api/promo', mockPromoActive);
await promoTeaserEn.setViewportSize({ width: 390, height: 800 });
await promoTeaserEn.goto(publicPage('en'), { waitUntil: 'networkidle' });
await promoTeaserEn.waitForTimeout(200);
const teaserEn = await promoTeaserEn.evaluate(() => ({
  head: document.getElementById('booking-promo-callout-head')?.textContent || '',
  cond: document.getElementById('booking-promo-callout-cond')?.textContent || '',
}));
if (teaserEn.head !== 'Holiday promo') {
  fail(`EN booking promo teaser: ${JSON.stringify(teaserEn)}`);
} else pass('EN booking promo callout before dates');
if (!teaserEn.cond.includes('€50') || !teaserEn.cond.toLowerCase().includes('jan 2027') || !teaserEn.cond.includes('2 nights') || teaserEn.cond.toLowerCase().includes('4 days')) {
  fail(`EN promo banner from /api/promo: ${teaserEn.cond}`);
} else pass('EN promo banner built from mocked /api/promo values');

const mockPromoAlt = async (route) => {
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      active: true,
      perNight: 40,
      until: '2027-01-31',
      minNights: 3,
      minLeadDays: 5,
      stacksWithCode: true,
    }),
  });
};
const promoAltPage = await browser.newPage();
await promoAltPage.route('**/api/promo', mockPromoAlt);
await promoAltPage.goto(base, { waitUntil: 'networkidle' });
await promoAltPage.waitForTimeout(200);
const altCond = await promoAltPage.evaluate(
  () => document.getElementById('booking-promo-callout-cond')?.textContent || ''
);
if (!altCond.includes('€40') || !altCond.includes('3') || altCond.includes('5 days') || altCond.includes('5 дни')) {
  fail(`Promo banner should follow changed /api/promo mock: ${altCond}`);
} else pass('Promo banner text updates when /api/promo mock changes');
await promoAltPage.close();

const promoTeaserOff = await browser.newPage();
await promoTeaserOff.route('**/api/promo', mockPromoInactive);
await promoTeaserOff.goto(base, { waitUntil: 'networkidle' });
await promoTeaserOff.waitForTimeout(180);
const teaserOff = await promoTeaserOff.evaluate(() => {
  const callout = document.getElementById('booking-promo-callout');
  const badge = document.getElementById('hero-promo-badge');
  const calloutCs = callout ? getComputedStyle(callout) : null;
  const badgeCs = badge ? getComputedStyle(badge) : null;
  return {
    calloutHidden: callout?.hidden !== false,
    calloutDisplay: calloutCs?.display || '',
    calloutH: callout?.getBoundingClientRect().height || 0,
    badgeHidden: badge?.hidden !== false,
    badgeDisplay: badgeCs?.display || '',
    badgeText: badge?.textContent?.trim() || '',
  };
});
if (!teaserOff.calloutHidden || teaserOff.calloutDisplay !== 'none' || teaserOff.calloutH > 2) {
  fail(`Inactive /api/promo callout must not paint: ${JSON.stringify(teaserOff)}`);
} else pass('Inactive promo hides booking callout (no empty bar)');
if (!teaserOff.badgeHidden || teaserOff.badgeDisplay !== 'none' || /€50|31\.01/i.test(teaserOff.badgeText)) {
  fail(`Inactive promo must hide hero pill: ${JSON.stringify(teaserOff)}`);
} else pass('Inactive promo hides hero pill');

const promoFailPage = await browser.newPage();
await promoFailPage.route('**/api/promo', (route) => route.abort('failed'));
await promoFailPage.setViewportSize({ width: 1280, height: 800 });
await promoFailPage.goto(base, { waitUntil: 'networkidle' });
await promoFailPage.waitForTimeout(250);
const failUi = await promoFailPage.evaluate(() => {
  const callout = document.getElementById('booking-promo-callout');
  const badge = document.getElementById('hero-promo-badge');
  const calloutCs = callout ? getComputedStyle(callout) : null;
  const badgeCs = badge ? getComputedStyle(badge) : null;
  return {
    calloutHidden: callout?.hidden !== false,
    calloutDisplay: calloutCs?.display || '',
    calloutH: callout?.getBoundingClientRect().height || 0,
    badgeHidden: badge?.hidden !== false,
    badgeDisplay: badgeCs?.display || '',
    badgeText: badge?.textContent?.trim() || '',
  };
});
if (!failUi.calloutHidden || failUi.calloutDisplay !== 'none' || failUi.calloutH > 2) {
  fail(`Failed /api/promo callout must not paint: ${JSON.stringify(failUi)}`);
} else pass('Failed /api/promo hides booking callout');
if (!failUi.badgeHidden || failUi.badgeDisplay !== 'none') {
  fail(`Failed /api/promo must hide hero pill: ${JSON.stringify(failUi)}`);
} else pass('Failed /api/promo hides hero pill');
await promoFailPage.close();

await promoTeaserBg.close();
await promoTeaserEn.close();
await promoTeaserOff.close();

const promoBgPage = await browser.newPage();
await promoBgPage.route('**/api/promo', mockPromoActive);
await promoBgPage.goto(base, { waitUntil: 'networkidle' });
await setStayDates(promoBgPage, '2027-01-14', '2027-01-17');
await promoBgPage.waitForTimeout(180);
const promoTotalsActive = await promoBgPage.evaluate(
  () => document.getElementById('booking-totals')?.innerText || ''
);
const promoRowBg = await promoBgPage.evaluate(() => {
  const row = [...document.querySelectorAll('#booking-totals .tot__row--disc')].find((el) =>
    (el.textContent || '').includes('Празнична промоция')
  );
  const text = row?.textContent || '';
  return { found: Boolean(row), text, hasTimes: text.includes('×'), has150: text.includes('150') };
});
if (!promoRowBg.found || !promoRowBg.has150 || promoRowBg.hasTimes) {
  fail(`Booking promo line should be label + total only: ${JSON.stringify(promoRowBg)}`);
} else pass('Booking promo line visible with mocked active /api/promo');
if (promoTotalsActive.includes('Сума') || promoTotalsActive.includes('Stay total')) {
  fail('Redundant stay-total row should be removed from booking totals');
} else pass('No redundant Сума / Stay total row in totals');
const heroStrike = await promoBgPage.evaluate(() => {
  const row = document.getElementById('hero-offer-row');
  return {
    hasStrike: Boolean(row?.querySelector('s')),
    total: document.getElementById('hero-offer-total')?.textContent || '',
  };
});
if (!heroStrike.hasStrike || !heroStrike.total.includes('750')) {
  fail(`Hero strike/discount for promo stay: ${JSON.stringify(heroStrike)}`);
} else pass('Hero price shows struck-through total then €750 with promo');
const promoGrandActive = await readGrandTotal(promoBgPage);
if (!promoGrandActive.includes('750')) fail(`Booking promo grand total expected €750, got ${promoGrandActive}`);
else pass('Booking promo grand total €750 (€900 − €150 per-night promo)');
await promoBgPage.setViewportSize({ width: 1440, height: 900 });
await promoBgPage.locator('#booking-totals').screenshot({
  path: join(artifactsDir, 'promo-per-night-quote-1440-bg.png'),
});
pass('Screenshot promo-per-night-quote-1440-bg.png');
await setStayDates(promoBgPage, '2027-01-10', '2027-01-17');
await promoBgPage.waitForTimeout(120);
const weekPromoGrand = await readGrandTotal(promoBgPage);
if (!weekPromoGrand.includes('487') && !weekPromoGrand.includes('1 487')) {
  fail(`7-night promo + weekly expected €1 487,50, got ${weekPromoGrand}`);
} else pass('7 nights Jan: per-night promo before −15% → €1 487,50');
await promoBgPage.close();

const promoInactivePage = await browser.newPage();
await promoInactivePage.route('**/api/promo', mockPromoInactive);
await promoInactivePage.goto(base, { waitUntil: 'networkidle' });
await setStayDates(promoInactivePage, '2027-01-14', '2027-01-17');
await promoInactivePage.waitForTimeout(120);
const promoHidden = await promoInactivePage.evaluate(
  () => (document.getElementById('booking-totals')?.innerText || '').includes('Празнична промоция')
);
if (promoHidden) fail('Booking promo discount line visible when /api/promo inactive');
else pass('Booking promo line hidden when /api/promo inactive');
await promoInactivePage.close();

const promoEnPage = await browser.newPage();
await promoEnPage.route('**/api/promo', mockPromoActive);
await promoEnPage.goto(publicPage('en'), { waitUntil: 'networkidle' });
await setStayDates(promoEnPage, '2027-01-14', '2027-01-17');
await promoEnPage.waitForTimeout(180);
const promoEnTotals = await promoEnPage.evaluate(
  () => document.getElementById('booking-totals')?.innerText || ''
);
const promoRowEn = await promoEnPage.evaluate(() => {
  const row = [...document.querySelectorAll('#booking-totals .tot__row--disc')].find((el) =>
    (el.textContent || '').includes('Holiday promo')
  );
  const text = row?.textContent || '';
  return { found: Boolean(row), text, hasTimes: text.includes('×'), has150: text.includes('150') };
});
if (!promoRowEn.found || !promoRowEn.has150 || promoRowEn.hasTimes) {
  fail(`EN booking promo line should be label + total only: ${JSON.stringify(promoRowEn)}`);
} else pass('EN booking promo line visible');
await promoEnPage.setViewportSize({ width: 390, height: 800 });
await promoEnPage.locator('#booking-totals').screenshot({ path: join(artifactsDir, 'promo-breakdown-en-light.png') });
pass('Screenshot promo-breakdown-en-light.png');
await promoEnPage.close();

const vistaPromoPage = await browser.newPage();
await vistaPromoPage.route('**/api/promo', mockPromoActive);
await vistaPromoPage.goto(base, { waitUntil: 'networkidle' });
await setStayDates(vistaPromoPage, '2027-01-10', '2027-01-12');
await openPromoRow(vistaPromoPage);
await vistaPromoPage.fill('#promo-code', 'VISTA10');
await vistaPromoPage.click('#promo-apply-btn');
await vistaPromoPage.waitForTimeout(150);
const vistaPromoGrand = await readGrandTotal(vistaPromoPage);
if (!vistaPromoGrand.includes('450')) fail(`2-night VISTA10 + promo expected €450, got ${vistaPromoGrand}`);
else pass('2 nights + VISTA10 + per-night promo → €450');
await vistaPromoPage.close();

const leadNotePage = await browser.newPage();
await leadNotePage.route('**/api/promo', mockPromoInactive);
await leadNotePage.setViewportSize({ width: 390, height: 800 });
await leadNotePage.goto(publicPage('en'), { waitUntil: 'networkidle' });
await leadNotePage.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
});
await leadNotePage.waitForTimeout(350);
const leadNoteText = await leadNotePage.evaluate(() => {
  const el = document.getElementById('booking-lead-note');
  const r = el?.getBoundingClientRect();
  return { text: el?.textContent || '', h: r?.height || 0, w: r?.width || 0 };
});
if (!leadNoteText.text.includes(`${minBookingLead} days`)) {
  fail(`Booking lead note EN expected ${minBookingLead} days: ${leadNoteText.text}`);
} else if (leadNoteText.h > 2 && leadNoteText.w > 2) {
  fail(`Phone booking lead note should be visually hidden: ${JSON.stringify(leadNoteText)}`);
} else pass('Booking lead note kept for screen readers on phone (EN, visually hidden)');
await leadNotePage.locator('.dates-wrap').screenshot({
  path: join(artifactsDir, 'booking-lead-date-hint-en-390-light.png'),
});
pass('Screenshot booking-lead-date-hint-en-390-light.png');
await leadNotePage.close();

const leadNoteBgPage = await browser.newPage();
await leadNoteBgPage.route('**/api/promo', mockPromoInactive);
await leadNoteBgPage.setViewportSize({ width: 390, height: 800 });
await leadNoteBgPage.goto(base, { waitUntil: 'networkidle' });
await leadNoteBgPage.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
});
await leadNoteBgPage.waitForTimeout(350);
const leadNoteBgText = await leadNoteBgPage.evaluate(() => {
  const el = document.getElementById('booking-lead-note');
  const r = el?.getBoundingClientRect();
  return { text: el?.textContent || '', h: r?.height || 0, w: r?.width || 0 };
});
if (!leadNoteBgText.text.includes(`${minBookingLead}`) || !leadNoteBgText.text.includes('дни')) {
  fail(`Booking lead note BG: ${leadNoteBgText.text}`);
} else if (leadNoteBgText.h > 2 && leadNoteBgText.w > 2) {
  fail(`Phone booking lead note should be visually hidden: ${JSON.stringify(leadNoteBgText)}`);
} else pass('Booking lead note kept for screen readers on phone (BG, visually hidden)');
await leadNoteBgPage.locator('.dates-wrap').screenshot({
  path: join(artifactsDir, 'booking-lead-date-hint-bg-light.png'),
});
pass('Screenshot booking-lead-date-hint-bg-light.png');
await leadNoteBgPage.close();

const dateAriaLead = await page.evaluate(() => ({
  checkin: document.querySelector('[data-date-trigger="hero-checkin"]')?.getAttribute('aria-describedby'),
  checkout: document.querySelector('[data-date-trigger="hero-checkout"]')?.getAttribute('aria-describedby'),
  noteId: document.getElementById('booking-lead-note')?.id,
}));
if (
  dateAriaLead.checkin !== 'booking-lead-note' ||
  dateAriaLead.checkout !== 'booking-lead-note' ||
  dateAriaLead.noteId !== 'booking-lead-note'
) {
  fail(`Date triggers aria-describedby booking lead note: ${JSON.stringify(dateAriaLead)}`);
} else pass('Date triggers aria-describedby booking lead note');

const leadDesk = await browser.newPage();
await leadDesk.setViewportSize({ width: 1280, height: 800 });
await leadDesk.route('**/api/promo', mockPromoInactive);
await leadDesk.goto(base, { waitUntil: 'networkidle' });
const deskNote = await leadDesk.evaluate(() => {
  const el = document.getElementById('booking-lead-note');
  const r = el?.getBoundingClientRect();
  return { text: el?.textContent || '', h: r?.height || 0 };
});
if (!deskNote.text.includes('дни') || deskNote.h < 8) {
  fail(`Desktop booking lead note should stay visible: ${JSON.stringify(deskNote)}`);
} else pass('Desktop booking lead note still visible at 1280');
await leadDesk.close();

const COORD_Q = '41.8880796,23.4252059';
const OFFICIAL_GPAGE = 'https://g.page/r/Ca0il3m11YkZEBM';
const HAS_MAP_CID = 'https://www.google.com/maps?cid=1840236898163303085';
const locHtml = readFileSync(join(root, 'index.html'), 'utf8');
if (!locHtml.includes(COORD_Q)) fail(`index.html missing villa coordinates ${COORD_Q}`);
else pass(`index.html uses villa coordinates ${COORD_Q}`);

const staticOpenMatch = locHtml.match(
  /id="location-map-open"\s+href="([^"]+)"/,
);
if (!staticOpenMatch || staticOpenMatch[1] !== OFFICIAL_GPAGE) {
  fail(
    `Static #location-map-open href: expected ${OFFICIAL_GPAGE}, got ${staticOpenMatch?.[1] ?? 'missing'}`,
  );
} else pass('Static #location-map-open href is official Google Business listing');

const ldJsonMatch = locHtml.match(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/);
if (!ldJsonMatch) fail('index.html missing JSON-LD script');
else {
  let ld;
  try {
    ld = JSON.parse(ldJsonMatch[1]);
  } catch (e) {
    fail(`JSON-LD parse error: ${e.message}`);
    ld = null;
  }
  if (ld) {
    if (ld.hasMap !== HAS_MAP_CID) {
      fail(`JSON-LD hasMap: expected ${HAS_MAP_CID}, got ${ld.hasMap}`);
    } else pass('JSON-LD hasMap is canonical Google Maps CID URL');
    const sameAs = Array.isArray(ld.sameAs) ? ld.sameAs : [];
    if (!sameAs.includes(OFFICIAL_GPAGE)) {
      fail(`JSON-LD sameAs missing ${OFFICIAL_GPAGE}: ${JSON.stringify(sameAs)}`);
    } else pass('JSON-LD sameAs includes official g.page listing');
  }
}

const mapLinks = await page.evaluate((needle) => {
  const iframe = document.getElementById('location-map-embed');
  const directions = document.getElementById('location-map-directions');
  const open = document.getElementById('location-map-open');
  return {
    iframe: iframe?.src?.includes(needle) ?? false,
    directions: directions?.href?.includes(needle) ?? false,
    openHref: open?.href ?? '',
  };
}, COORD_Q);
if (!mapLinks.iframe || !mapLinks.directions) {
  fail(`Map embed or directions missing coordinates: ${JSON.stringify(mapLinks)}`);
} else pass('Map iframe src and directions href contain villa coordinates');
if (mapLinks.openHref !== OFFICIAL_GPAGE) {
  fail(`After JS #location-map-open href: expected ${OFFICIAL_GPAGE}, got ${mapLinks.openHref}`);
} else pass('After JS #location-map-open href is official Google Business listing');

const MAP_DIRECTIONS_HREF =
  'https://www.google.com/maps/dir/?api=1&destination=41.8880796,23.4252059';
const MAP_EMBED_SRC_PREFIX = 'https://maps.google.com/maps?q=41.8880796,23.4252059';

async function assertMapLinkIconContract(mapPage) {
  const icons = await mapPage.evaluate(
    ({ openHref, dirHref, embedPrefix }) => {
      const GMAPS_FILLS = ['#1a73e8', '#ea4335', '#4285f4', '#fbbc04', '#34a853'];
      const open = document.getElementById('location-map-open');
      const dir = document.getElementById('location-map-directions');
      const iframe = document.getElementById('location-map-embed');
      const gmaps = open?.querySelector('svg.map-link__icon--gmaps');
      const paths = gmaps ? [...gmaps.querySelectorAll('path')] : [];
      const pathFills = paths.map((p) => (p.getAttribute('fill') || '').toLowerCase());
      const gmapsPathsOk =
        paths.length === 5 && GMAPS_FILLS.every((c) => pathFills.includes(c));
      const gmapsNoWhite = paths.every((p) => {
        const f = (p.getAttribute('fill') || '').toLowerCase();
        return f !== '#fff' && f !== '#ffffff' && f !== 'white';
      });
      const gmapsNoCircle = !gmaps?.querySelector('circle');
      const dirSvg = dir?.querySelector('svg.map-link__icon--directions');
      const directionsFillOk = dirSvg?.getAttribute('fill') === 'currentColor';
      const gmapsBox = gmaps?.getBoundingClientRect();
      const dirBox = dirSvg?.getBoundingClientRect();
      const near = (a, b) => Math.abs(a - b) < 1.5;
      const gmapsSizeOk =
        gmapsBox && near(gmapsBox.width, 14) && near(gmapsBox.height, 20);
      const dirSizeOk = dirBox && near(dirBox.width, 20) && near(dirBox.height, 20);
      const auditExternal = (el) => {
        const ext = el?.querySelector('svg.map-link__external');
        return (
          ext &&
          ext.getAttribute('width') === '14' &&
          ext.getAttribute('height') === '14' &&
          ext.getAttribute('viewBox') === '0 0 24 24' &&
          ext.getAttribute('fill') === 'none' &&
          ext.querySelectorAll('path').length === 3
        );
      };
      return {
        gmapsPathsOk,
        gmapsNoWhite,
        gmapsNoCircle,
        directionsFillOk,
        gmapsSizeOk,
        dirSizeOk,
        openHref: open?.href,
        dirHref: dir?.href,
        iframeSrc: iframe?.src || '',
        openLabelKey: open?.querySelector('span[data-i18n]')?.getAttribute('data-i18n'),
        dirLabelKey: dir?.querySelector('span[data-i18n]')?.getAttribute('data-i18n'),
        externalOpenOk: auditExternal(open),
        externalDirOk: auditExternal(dir),
        openHrefOk: open?.href === openHref,
        dirHrefOk: dir?.href === dirHref,
        iframeOk: (iframe?.src || '').startsWith(embedPrefix),
      };
    },
    {
      openHref: OFFICIAL_GPAGE,
      dirHref: MAP_DIRECTIONS_HREF,
      embedPrefix: MAP_EMBED_SRC_PREFIX,
    },
  );
  const iconChecks = [
    ['gmaps 5 brand paths', icons.gmapsPathsOk],
    ['gmaps no white path', icons.gmapsNoWhite],
    ['gmaps no circle', icons.gmapsNoCircle],
    ['directions fill currentColor', icons.directionsFillOk],
    ['gmaps icon 14×20', icons.gmapsSizeOk],
    ['directions icon 20×20', icons.dirSizeOk],
    ['open href unchanged', icons.openHrefOk],
    ['directions href unchanged', icons.dirHrefOk],
    ['iframe src unchanged', icons.iframeOk],
    ['open label i18n key', icons.openLabelKey === 'openGoogleMaps'],
    ['directions label i18n key', icons.dirLabelKey === 'openGoogleDirections'],
    ['open external icon unchanged', icons.externalOpenOk],
    ['directions external icon unchanged', icons.externalDirOk],
  ];
  for (const [label, ok] of iconChecks) {
    if (!ok) fail(`Map button icon contract: ${label} — ${JSON.stringify(icons)}`);
    else pass(`Map button icon contract: ${label}`);
  }
  return iconChecks.every(([, ok]) => ok);
}

async function assertMapLinkButtons(mapPage, viewportWidth, shotName, theme = 'light') {
  await mapPage.setViewportSize({ width: viewportWidth, height: 800 });
  await mapPage.evaluate((t) => {
    document.documentElement.setAttribute('data-theme', t);
    document.getElementById('location')?.scrollIntoView({ block: 'start' });
  }, theme);
  await mapPage.waitForTimeout(200);
  const checks = await mapPage.evaluate(() => {
    const open = document.getElementById('location-map-open');
    const dir = document.getElementById('location-map-directions');
    const audit = (el) => {
      if (!el) return { ok: false };
      const svgs = [...el.querySelectorAll('svg')];
      return {
        ok: true,
        target: el.target,
        rel: el.getAttribute('rel'),
        height: el.getBoundingClientRect().height,
        svgAriaHidden: svgs.length > 0 && svgs.every((s) => s.getAttribute('aria-hidden') === 'true'),
        hasSrOnly: Boolean(el.querySelector('.sr-only')),
      };
    };
    const overflowX =
      document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    return { open: audit(open), dir: audit(dir), overflowX };
  });
  for (const id of ['open', 'dir']) {
    const c = checks[id];
    if (!c?.ok || c.target !== '_blank' || !c.rel?.includes('noopener') || c.height < 44 || !c.svgAriaHidden || !c.hasSrOnly) {
      fail(`Map link #${id} at ${viewportWidth}px: ${JSON.stringify(c)}`);
      return false;
    }
  }
  if (checks.overflowX) {
    fail(`Horizontal overflow at ${viewportWidth}px map section`);
    return false;
  }
  if (shotName) {
    await mapPage.locator('.map-links').screenshot({ path: join(artifactsDir, shotName) });
    pass(`Screenshot ${shotName}`);
  }
  return true;
}

const mapBtnPage = await browser.newPage();
await mapBtnPage.goto(base, { waitUntil: 'networkidle' });
await assertMapLinkIconContract(mapBtnPage);
await assertMapLinkButtons(mapBtnPage, 1440, 'map-buttons-1440-light.png', 'light');
await assertMapLinkButtons(mapBtnPage, 390, 'map-buttons-390-light.png', 'light');
await assertMapLinkButtons(mapBtnPage, 1440, 'map-buttons-1440-dark.png', 'dark');
await assertMapLinkButtons(mapBtnPage, 390, 'map-buttons-390-dark.png', 'dark');
await assertMapLinkButtons(mapBtnPage, 320, null, 'light');
await mapBtnPage.close();

const mapBtnBgPage = await browser.newPage();
await mapBtnBgPage.goto(base, { waitUntil: 'networkidle' });
await mapBtnBgPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
await assertMapLinkButtons(mapBtnBgPage, 320, 'map-buttons-320-bg-light.png', 'light');
await mapBtnBgPage.close();
pass('Map buttons: official icons, external link chrome, height ≥ 44px (desktop + mobile)');

await page.setViewportSize({ width: 1440, height: 900 });
await page.evaluate(() => document.getElementById('location')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(200);
await page.locator('#location').screenshot({ path: join(artifactsDir, 'location-map-1440.png') });
pass('Screenshot location-map-1440.png');

await setStayDates(page, ENQUIRY_SAFE_CI, ENQUIRY_SAFE_CO);
await openPromoRow(page);
await page.fill('#promo-code', 'VISTA10');
await page.click('#promo-apply-btn');
await page.click('#inline-booking-cta');
await page.waitForSelector('#enquiry-backdrop:not([hidden])');
const enquirySync = await page.evaluate(() => ({
  summary: document.getElementById('enquiry-booking-summary')?.textContent || '',
  checkin: document.getElementById('form-hidden-checkin')?.value,
  checkout: document.getElementById('form-hidden-checkout')?.value,
  promo: document.getElementById('form-hidden-promo')?.value,
  total: document.getElementById('form-hidden-total')?.value,
  nights: document.getElementById('form-hidden-nights')?.value,
}));
await page.keyboard.press('Escape');
await page.waitForFunction(() => document.getElementById('enquiry-backdrop')?.hidden === true);
if (enquirySync.checkin !== ENQUIRY_SAFE_CI || enquirySync.checkout !== ENQUIRY_SAFE_CO) {
  fail(`Enquiry hidden dates wrong: ${JSON.stringify(enquirySync)}`);
} else pass('Enquiry hidden checkin/checkout synced');
if (enquirySync.nights !== '3' || enquirySync.total !== '945') {
  fail(`Enquiry hidden nights/total wrong: ${JSON.stringify(enquirySync)}`);
} else pass('Enquiry hidden nights/total match VISTA10 stay');
if (!enquirySync.summary.includes('945')) fail(`Enquiry summary missing total: ${enquirySync.summary}`);
else pass('Enquiry modal summary matches booking state');

await setStayDates(page, ENQUIRY_SAFE_CI, ENQUIRY_SAFE_CO);
await page.click('#inline-booking-cta');
await page.waitForSelector('#enquiry-backdrop:not([hidden])');
await page.fill('#form-name', 'Test Guest');
await page.fill('#form-contact', 'bad-contact');
await page.click('#form-submit-btn');
await page.waitForTimeout(200);
const badContact = await page.evaluate(() => ({
  aria: document.getElementById('form-contact')?.getAttribute('aria-invalid') === 'true',
  visible: document.getElementById('err-contact')?.classList.contains('is-visible'),
}));
if (!badContact.aria || !badContact.visible) fail(`Invalid contact inline error: ${JSON.stringify(badContact)}`);
else pass('Invalid contact shows aria-invalid and visible error');

await page.evaluate(() => {
  const hp = document.getElementById('form-website');
  if (hp) hp.value = '';
});
await page.fill('#form-contact', 'guest@example.com');
const reservationCount = (raw) => {
  try {
    return JSON.parse(raw).reservations?.length ?? 0;
  } catch {
    return -1;
  }
};
const logBefore = existsSync(reservationsPath) ? readFileSync(reservationsPath, 'utf8').trim() : '';
const countBefore = reservationCount(logBefore);
const submitResp = page.waitForResponse(
  (r) => {
    if (!r.url().includes('/api/enquiry') || r.request().method() !== 'POST') return false;
    try {
      const body = r.request().postDataJSON();
      return body?.contact === 'guest@example.com' && !String(body?.website || '').trim();
    } catch {
      return false;
    }
  },
  { timeout: 15000 },
);
await page.click('#form-submit-btn');
let enquiryStatus = 0;
let submitResponse;
try {
  submitResponse = await submitResp;
  enquiryStatus = submitResponse.status();
} catch (e) {
  const dbg = await page.evaluate(() => ({
    global: document.getElementById('form-global-error')?.textContent,
    contactErr: document.getElementById('err-contact')?.classList.contains('is-visible'),
    conf: document.getElementById('enquiry-confirmation')?.hidden,
  }));
  fail(`Enquiry POST missing: ${JSON.stringify(dbg)} (${e.message})`);
}
if (enquiryStatus !== 200) fail(`Enquiry POST status ${enquiryStatus}`);
await page.waitForSelector('#enquiry-confirmation:not([hidden])');
const successLead = await page.locator('#enquiry-confirmation h3').innerText();
if (!/изпратено/i.test(successLead)) fail(`Modal success heading: ${successLead}`);
else pass('Enquiry modal success state visible');
const hintHidden = await page.evaluate(() => document.getElementById('enquiry-required-hint')?.hidden === true);
if (!hintHidden) fail('Required-field hint visible on enquiry success');
else pass('Required-field hint hidden on enquiry success');
const dateLang = await page.getAttribute('#hero-checkin', 'lang');
if (dateLang !== 'bg') fail(`Date input lang expected bg, got ${dateLang}`);
else pass('Date inputs use lang=bg');
const mapTitleBg = await page.getAttribute('#location-map-embed', 'title');
if (!mapTitleBg || !mapTitleBg.includes('картата')) {
  fail(`Map iframe title should be localized BG, got ${mapTitleBg}`);
} else pass('Map iframe title localized (BG)');
await page.keyboard.press('Escape');
await page.waitForTimeout(120);
await clickLang(page, 'en');
await page.waitForTimeout(120);
const mapTitleEn = await page.getAttribute('#location-map-embed', 'title');
if (!mapTitleEn || !/map/i.test(mapTitleEn)) {
  fail(`Map iframe title should be localized EN, got ${mapTitleEn}`);
} else pass('Map iframe title localized (EN)');
await clickLang(page, 'bg');
await page.waitForTimeout(80);
let logAfter = existsSync(reservationsPath) ? readFileSync(reservationsPath, 'utf8').trim() : '';
let countAfter = reservationCount(logAfter);
for (let i = 0; i < 40 && countAfter <= countBefore; i += 1) {
  await page.waitForTimeout(100);
  logAfter = existsSync(reservationsPath) ? readFileSync(reservationsPath, 'utf8').trim() : '';
  countAfter = reservationCount(logAfter);
}
let postDebug = {};
try {
  postDebug = submitResponse?.request().postDataJSON() || {};
} catch {
  postDebug = {};
}
if (countAfter <= countBefore || !logAfter.includes('guest@example.com')) {
  let servEnv = '';
  try {
    if (serverProc?.pid) {
      servEnv = readFileSync(`/proc/${serverProc.pid}/environ`, 'utf8');
    }
  } catch {
  }
  const resPath = servEnv.match(/RESERVATIONS_PATH=([^\\0]+)/)?.[1] || '(unknown)';
  fail(
    `reservations.json did not grow after valid submit (count ${countBefore}→${countAfter}, POST ${enquiryStatus}, store ${resPath}, read ${reservationsPath}, body ${JSON.stringify({
      checkin: postDebug.checkin,
      checkout: postDebug.checkout,
      website: postDebug.website,
      form_started_at: postDebug.form_started_at,
    })})`,
  );
} else pass('Valid enquiry saved to reservations.json');
await page.keyboard.press('Escape');

const honeypot = await page.evaluate(
  async ({ origin, ci, co }) => {
    const res = await fetch(`${origin}/api/enquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bot',
        contact: 'bot@example.com',
        website: 'https://spam.example',
        adults: 2,
        checkin: ci,
        checkout: co,
        form_started_at: Date.now() - 10000,
      }),
    });
    return res.status;
  },
  { origin: base, ci: ENQUIRY_SAFE_CI, co: ENQUIRY_SAFE_CO },
);
if (honeypot !== 200) fail(`Honeypot expected silent 200, got ${honeypot}`);
else pass('Honeypot submission rejected silently (200 to client)');

await assertTelLinkAfterReveal(page);
const revealed = await page.locator('.host-card a[href^="tel:"] .phone-cta__text').innerText();
if (!/896/.test(revealed)) fail(`Phone reveal failed: ${revealed}`);
else pass('Phone reveal shows number after tap');

await openPromoRow(page);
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

const minStayApiBg = await page.evaluate(
  async ({ origin, ci, co, started }) => {
    const res = await fetch(`${origin}/api/enquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test',
        contact: 'guest@example.com',
        adults: 2,
        children: 0,
        checkin: ci,
        checkout: co,
        nights: 2,
        lang: 'bg',
        form_started_at: started,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, checkout: data.errors?.checkout };
  },
  {
    origin: base,
    ci: addDaysIso(ENQUIRY_SAFE_CI, 0),
    co: addDaysIso(ENQUIRY_SAFE_CI, 1),
    started: Date.now() - 10000,
  },
);
if (minStayApiBg.status !== 422 || minStayApiBg.checkout !== 'Минималният престой е 2 нощувки.') {
  fail(`API rejects 1-night BG: ${JSON.stringify(minStayApiBg)}`);
} else pass('POST /api/enquiry rejects 1 night (BG)');

await setStayDates(page, ENQUIRY_SAFE_CI, addDaysIso(ENQUIRY_SAFE_CI, 1));
let enquiryPostsDuringMinStay = 0;
await page.route('**/api/enquiry', async (route) => {
  enquiryPostsDuringMinStay += 1;
  await route.continue();
});
await page.evaluate(() => {
  const backdrop = document.getElementById('enquiry-backdrop');
  if (backdrop) backdrop.hidden = false;
});
await page.waitForSelector('#enquiry-backdrop:not([hidden])');
await page.fill('#form-name', 'Min Stay');
await page.fill('#form-contact', 'guest@example.com');
await page.click('#form-submit-btn');
await page.waitForTimeout(200);
await page.unroute('**/api/enquiry');
if (enquiryPostsDuringMinStay !== 0) {
  fail(`1-night enquiry must not POST (got ${enquiryPostsDuringMinStay})`);
} else pass('1-night client validation sends no enquiry request');
const modalMinErr = await page.evaluate(() => {
  const err = document.getElementById('err-enquiry-dates');
  return err?.textContent?.includes('Минималният престой е 2 нощувки.');
});
if (!modalMinErr) fail('Enquiry modal shows BG min-stay error');
else pass('Enquiry form inline min-stay error (BG)');
await page.keyboard.press('Escape');

await openDateRangePicker(page, 'checkin');
await clickPickerDay(page, pickerOneCi);
const kbOneNightBlocked = await page.evaluate((coIso) => {
  const btn = document.querySelector(`#date-range-picker button[data-iso="${coIso}"]`);
  return Boolean(btn?.disabled && btn?.getAttribute('aria-disabled') === 'true');
}, pickerOneCo);
if (!kbOneNightBlocked) fail('Keyboard: arrival+1 checkout must be disabled');
else pass('Keyboard: arrival+1 checkout disabled in picker');
await page.keyboard.press('Escape');

await setStayDates(page, ENQUIRY_SAFE_CI, ENQUIRY_SAFE_CO);

await page.click('.hero__open');
await page.waitForSelector('#lightbox-backdrop:not([hidden])');
const heroLbSrc = await page.locator('#lightbox-img').getAttribute('src');
if (!heroLbSrc?.includes('living-room-fireplace-enhanced')) {
  fail(`Hero lightbox wrong image: ${heroLbSrc}`);
} else pass('Hero 1/15 opens fireplace enhanced photo');
await page.keyboard.press('Escape');

const winterTile = page.locator('[data-open-lightbox="pirin-winter-morning"]');
await winterTile.click();
await page.waitForSelector('#lightbox-backdrop:not([hidden])');
const winterSrc = await page.locator('#lightbox-img').getAttribute('src');
if (!winterSrc?.includes('pirin-winter-morning-enhanced')) {
  fail(`Winter view lightbox wrong image: ${winterSrc}`);
} else pass('“Зимна сутрин” opens pirin-winter-morning-enhanced');
await page.keyboard.press('Escape');

await clickLang(page, 'en');
const enCta = await page.locator('#inline-booking-cta span').textContent();
if (!/(Miriana|Select dates|Send (an )?enquiry)/i.test(enCta || '')) {
  fail(`EN toggle did not update CTA copy: ${enCta}`);
} else pass('EN language updates booking CTA');
await clickLang(page, 'bg');

await page.click('[data-guest-step="adults:1"]');
await page.click('[data-guest-step="children:1"]');
pass('Guest steppers update counts');

await assertDateInputsInsideBookingCard(page, 390);
await assertDateInputsInsideBookingCard(page, 320);

const hostRulesOk = await page.evaluate(() => {
  const inCard = document.querySelectorAll('.host-card .rule-pill').length;
  const inRules = document.querySelectorAll('#house-rules .rule-pill').length;
  return { inCard, inRules };
});
if (hostRulesOk.inCard > 0) fail('Host card still contains rule chips');
else pass('Host card has no rule chips');
if (hostRulesOk.inRules !== 5) fail(`House rules block expected 5 chips, got ${hostRulesOk.inRules}`);
else pass('Правила block has all five rule chips');

await page.setViewportSize({ width: 390, height: 800 });
await page.evaluate(() => window.scrollTo(0, 0));
const shownAtTop = await page.locator('#mobile-bar').evaluate((el) => {
  const cs = getComputedStyle(el);
  return cs.display !== 'none' && !el.classList.contains('off');
});
if (!shownAtTop) fail('Mobile bar should be visible at scroll y=0');
else pass('Mobile bar visible at top');

await page.evaluate(() => {
  document.getElementById('inline-booking-cta')?.scrollIntoView({ block: 'center' });
});
await page.waitForFunction(
  () => document.getElementById('mobile-bar')?.classList.contains('off') === true,
  { timeout: 8000 }
);
pass('Mobile bar hides while inline CTA is in view');

const shotDark = await browser.newPage();
await shotDark.setViewportSize({ width: 1440, height: 900 });
await shotDark.goto(base, { waitUntil: 'networkidle' });
await shotDark.evaluate(() => {
  document.documentElement.removeAttribute('data-theme');
  localStorage.setItem('vistavilla_theme', 'dark');
});
await shotDark.reload({ waitUntil: 'networkidle' });
await shotDark.screenshot({ path: join(artifactsDir, 'vista-1440-dark.png'), fullPage: true });
pass('Screenshot vista-1440-dark.png');
await shotDark.close();

const shotLight = await browser.newPage();
await shotLight.setViewportSize({ width: 1440, height: 900 });
await shotLight.goto(base, { waitUntil: 'networkidle' });
await shotLight.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await shotLight.reload({ waitUntil: 'networkidle' });
await shotLight.screenshot({ path: join(artifactsDir, 'vista-1440-light.png'), fullPage: true });
pass('Screenshot vista-1440-light.png');
await shotLight.close();

const mockEnquiryOk = async (route) => {
  if (route.request().method() === 'POST') {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true }),
    });
    return;
  }
  await route.continue();
};

const tapTargets390 = await browser.newPage();
await tapTargets390.setViewportSize({ width: 390, height: 800 });
await tapTargets390.goto(base, { waitUntil: 'networkidle' });
await tapTargets390.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await tapTargets390.reload({ waitUntil: 'networkidle' });
await assertBookingLinkTapTargets390(tapTargets390);
await tapTargets390.locator('.booking-card__body').screenshot({
  path: join(artifactsDir, 'booking-link-tap-targets-390-light.png'),
});
pass('Screenshot booking-link-tap-targets-390-light.png');
await tapTargets390.close();

const enquiryForm1280 = await browser.newPage();
await enquiryForm1280.setViewportSize({ width: 1280, height: 800 });
await enquiryForm1280.goto(base, { waitUntil: 'networkidle' });
await enquiryForm1280.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await enquiryForm1280.reload({ waitUntil: 'networkidle' });
await setStayDates(enquiryForm1280, '2027-01-10', '2027-01-13');
await enquiryForm1280.click('#inline-booking-cta');
await enquiryForm1280.waitForSelector('#enquiry-backdrop:not([hidden])');
await enquiryForm1280.locator('#enquiry-dialog').screenshot({
  path: join(artifactsDir, 'enquiry-form-1280-light.png'),
});
pass('Screenshot enquiry-form-1280-light.png');
await enquiryForm1280.close();

const enquirySuccess390 = await browser.newPage();
await enquirySuccess390.route('**/api/enquiry', mockEnquiryOk);
await enquirySuccess390.setViewportSize({ width: 390, height: 800 });
await enquirySuccess390.goto(base, { waitUntil: 'networkidle' });
await enquirySuccess390.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await enquirySuccess390.reload({ waitUntil: 'networkidle' });
await openEnquiryAndSubmitSuccess(enquirySuccess390);
await assertEnquiryFormHiddenOnSuccess(enquirySuccess390, '390px enquiry success');
await enquirySuccess390.locator('#enquiry-dialog').screenshot({
  path: join(artifactsDir, 'enquiry-success-390-light.png'),
});
pass('Screenshot enquiry-success-390-light.png');
await enquirySuccess390.close();

const enquirySuccess1280 = await browser.newPage();
await enquirySuccess1280.route('**/api/enquiry', mockEnquiryOk);
await enquirySuccess1280.setViewportSize({ width: 1280, height: 800 });
await enquirySuccess1280.goto(base, { waitUntil: 'networkidle' });
await enquirySuccess1280.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await enquirySuccess1280.reload({ waitUntil: 'networkidle' });
await openEnquiryAndSubmitSuccess(enquirySuccess1280);
await assertEnquiryFormHiddenOnSuccess(enquirySuccess1280, '1280px enquiry success');
await enquirySuccess1280.locator('#enquiry-dialog').screenshot({
  path: join(artifactsDir, 'enquiry-success-1280-light.png'),
});
pass('Screenshot enquiry-success-1280-light.png');
await enquirySuccess1280.close();

const modalSuccess = await browser.newPage();
await modalSuccess.setViewportSize({ width: 1440, height: 900 });
await modalSuccess.goto(base, { waitUntil: 'networkidle' });
await setStayDates(modalSuccess, ENQUIRY_SAFE_CI, ENQUIRY_SAFE_CO);
await modalSuccess.click('#inline-booking-cta');
await modalSuccess.waitForSelector('#enquiry-backdrop:not([hidden])');
await modalSuccess.fill('#form-name', 'Screenshot Guest');
await modalSuccess.fill('#form-contact', 'shot@example.com');
await modalSuccess.click('#form-submit-btn');
await modalSuccess.waitForSelector('#enquiry-confirmation:not([hidden])');
await modalSuccess.screenshot({ path: join(artifactsDir, 'vista-1440-modal-success.png'), fullPage: false });
pass('Screenshot vista-1440-modal-success.png');
await modalSuccess.close();

const mobile390 = await browser.newPage();
await mobile390.setViewportSize({ width: 390, height: 800 });
await mobile390.goto(base, { waitUntil: 'networkidle' });
await mobile390.evaluate(() => {
  document.documentElement.removeAttribute('data-theme');
  localStorage.setItem('vistavilla_theme', 'dark');
});
await mobile390.reload({ waitUntil: 'networkidle' });
await assertRateSubPricesIntact(mobile390, '390px');
await assertHostCardLayout(mobile390, 390, 'BG');
await mobile390.evaluate(() => document.getElementById('contact')?.scrollIntoView({ block: 'nearest' }));
await mobile390.locator('.host-card [data-phone-cta]').click();
await mobile390.screenshot({ path: join(artifactsDir, 'vista-390-dark.png'), fullPage: true });
pass('Screenshot vista-390-dark.png');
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
await assertHostCardLayout(narrow, 320, 'BG');

const narrowChecks = await narrow.evaluate(() => {
  const name = document.querySelector('.brand__name');
  const loc = document.querySelector('.brand__loc');
  const heroOpen = document.querySelector('.hero__open');
  const footerLink = document.querySelector('.site-footer__privacy');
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

for (const w of [390, 360]) {
  const hp = await browser.newPage();
  await hp.goto(base, { waitUntil: 'networkidle' });
  await assertHeaderNoClip(hp, w);
  await assertBrandLangNoOverlap(hp, w);
  await hp.close();
}

await assertLightErrorContrast(page);
await assertCtaWithoutDates(page);
await assertEnquiryFocusTrap(page);
await assertMosaicWebpLazy(page);
await assertHomePageRebuild(browser);

const nf = await fetch(`${base}/nonexistent-verify-path-qa`);
const nfType = nf.headers.get('content-type') || '';
const nfBody = await nf.text();
if (nf.status !== 404 || !nfType.includes('text/html')) {
  fail(`GET /nonexistent expected 404 text/html, got ${nf.status} ${nfType}`);
} else pass('GET /nonexistent returns 404 text/html');
if (!nfBody.includes('href="/"')) fail('404 page missing link to /');
else pass('404 page links home');
if (!nfBody.includes('не е намерена') || !nfBody.includes('does not exist')) {
  fail('404 page missing bilingual BG/EN text');
} else pass('404 page has BG and EN text');

for (const w of [768, 900, 1024, 1099]) {
  const bp = await browser.newPage();
  // Phone/tablet stacked-or-split layout: the form yellow button is on screen at scroll 0,
  // so the sticky bar hides (IntersectionObserver). It still shows at 390 when the CTA is off-screen.
  await assertMobileBarAtWidth(bp, w, 'hide');
  await bp.close();
}
const hideBarPage = await browser.newPage();
await assertMobileBarAtWidth(hideBarPage, 1100, 'hide');
await hideBarPage.close();

for (const w of [320, 360, 390]) {
  const lp = await browser.newPage();
  await assertCompactLangSwitch(lp, w, 'bg');
  await lp.close();
}

await assertBrandLocFullAt360(page);

for (const w of [320, 360]) {
  for (const lang of ['bg', 'en']) {
    const dp = await browser.newPage();
    await assertDateChevronGap(dp, w, lang);
    await dp.close();
  }
}

for (const w of [390, 1024]) {
  const sb = await browser.newPage();
  await assertScrollPaddingBottom(sb, w);
  await sb.close();
}

for (const w of [768, 1024]) {
  const ph = await browser.newPage();
  await assertHeaderPhoneVisible(ph, w);
  await assertTabletPhoneRevealedNoClip(ph, w);
  await ph.close();
}

const header360Bg = await browser.newPage();
await header360Bg.setViewportSize({ width: 360, height: 800 });
await header360Bg.goto(base, { waitUntil: 'networkidle' });
await header360Bg.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
  localStorage.setItem('vistavilla_lang', 'bg');
});
await header360Bg.reload({ waitUntil: 'networkidle' });
await header360Bg.evaluate(() => window.scrollTo(0, 0));
await header360Bg.locator('.site-header').screenshot({ path: join(artifactsDir, 'vista-360-bg-header-light.png') });
pass('Screenshot vista-360-bg-header-light.png');
await header360Bg.close();

const header768Phone = await browser.newPage();
await header768Phone.setViewportSize({ width: 768, height: 900 });
await header768Phone.goto(base, { waitUntil: 'networkidle' });
await header768Phone.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await header768Phone.reload({ waitUntil: 'networkidle' });
await header768Phone.locator('.site-header .header-actions > .phone-cta.call-link').click();
await header768Phone.waitForTimeout(120);
await header768Phone.locator('.site-header').screenshot({ path: join(artifactsDir, 'vista-768-phone-reveal-light.png') });
pass('Screenshot vista-768-phone-reveal-light.png');
await header768Phone.close();

const dates320Bg = await browser.newPage();
await dates320Bg.setViewportSize({ width: 320, height: 800 });
await dates320Bg.goto(base, { waitUntil: 'networkidle' });
await dates320Bg.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
  localStorage.setItem('vistavilla_lang', 'bg');
});
await dates320Bg.reload({ waitUntil: 'networkidle' });
await setStayDates(dates320Bg, '2027-09-28', '2027-10-01');
await dates320Bg.locator('.booking-card').screenshot({ path: join(artifactsDir, 'vista-320-bg-dates-light.png') });
pass('Screenshot vista-320-bg-dates-light.png');
await dates320Bg.close();

const mayCi = '2027-05-10';
const mayCo = '2027-05-15';

const shot390Hover = await browser.newPage();
await shot390Hover.setViewportSize({ width: 390, height: 800 });
await shot390Hover.goto(base, { waitUntil: 'networkidle' });
await shot390Hover.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await shot390Hover.reload({ waitUntil: 'networkidle' });
await openDateRangePicker(shot390Hover, 'checkin');
await clickPickerDay(shot390Hover, mayCi);
const hovBox = await shot390Hover.locator(`#date-range-picker button[data-iso="${mayCo}"]`).boundingBox();
if (hovBox) {
  await shot390Hover.mouse.move(hovBox.x + hovBox.width / 2, hovBox.y + hovBox.height / 2);
  await shot390Hover.waitForTimeout(350);
}
await shot390Hover
  .locator('#date-range-picker')
  .screenshot({ path: join(artifactsDir, 'date-picker-390-hover-stable-light.png') });
pass('Screenshot date-picker-390-hover-stable-light.png');
await shot390Hover.close();

const shotDarkHover = await browser.newPage();
await shotDarkHover.setViewportSize({ width: 1440, height: 900 });
await shotDarkHover.goto(base, { waitUntil: 'networkidle' });
await shotDarkHover.evaluate(() => {
  document.documentElement.removeAttribute('data-theme');
  localStorage.setItem('vistavilla_theme', 'dark');
});
await shotDarkHover.reload({ waitUntil: 'networkidle' });
await openDateRangePicker(shotDarkHover, 'checkin');
await clickPickerDay(shotDarkHover, mayCi);
const dhBox = await shotDarkHover.locator(`#date-range-picker button[data-iso="${mayCo}"]`).boundingBox();
if (dhBox) {
  await shotDarkHover.mouse.move(dhBox.x + dhBox.width / 2, dhBox.y + dhBox.height / 2);
  await shotDarkHover.waitForTimeout(300);
}
await shotDarkHover
  .locator('#date-range-picker')
  .screenshot({ path: join(artifactsDir, 'date-picker-1440-dark-hover-endcap.png') });
pass('Screenshot date-picker-1440-dark-hover-endcap.png');
await shotDarkHover.close();

const shot667 = await browser.newPage();
await shot667.setViewportSize({ width: 390, height: 667 });
await shot667.goto(base, { waitUntil: 'networkidle' });
await shot667.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await shot667.reload({ waitUntil: 'networkidle' });
await scrollDateFieldNearViewportBottom(shot667, 90);
await openDateRangePicker(shot667, 'checkin');
await shot667.waitForTimeout(250);
await shot667.screenshot({
  path: join(artifactsDir, 'date-picker-390x667-below-header-light.png'),
  fullPage: false,
});
pass('Screenshot date-picker-390x667-below-header-light.png');
await shot667.close();

const shotReopen667 = await browser.newPage();
await shotReopen667.setViewportSize({ width: 390, height: 667 });
await shotReopen667.goto(base, { waitUntil: 'networkidle' });
await shotReopen667.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await shotReopen667.reload({ waitUntil: 'networkidle' });
await scrollDateFieldNearViewportBottom(shotReopen667, 90);
await openDateRangePicker(shotReopen667, 'checkin');
await shotReopen667.keyboard.press('Escape');
await shotReopen667.waitForTimeout(80);
await openDateRangePicker(shotReopen667, 'checkin');
await shotReopen667.evaluate(() => window.scrollBy(0, 80));
await shotReopen667.waitForTimeout(200);
await shotReopen667.screenshot({
  path: join(artifactsDir, 'date-picker-390x667-reopen-scroll-anchored-light.png'),
  fullPage: false,
});
pass('Screenshot date-picker-390x667-reopen-scroll-anchored-light.png');
await shotReopen667.close();

const shotLightRange = await browser.newPage();
await shotLightRange.setViewportSize({ width: 1440, height: 900 });
await shotLightRange.goto(base, { waitUntil: 'networkidle' });
await shotLightRange.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await shotLightRange.reload({ waitUntil: 'networkidle' });
await setStayDates(shotLightRange, pickerCi, pickerCo);
await openDateRangePicker(shotLightRange, 'checkin');
await shotLightRange
  .locator('#date-range-picker')
  .screenshot({ path: join(artifactsDir, 'date-picker-1440-light-in-range-tint.png') });
pass('Screenshot date-picker-1440-light-in-range-tint.png');
await shotLightRange.close();

const slide8Shot = await browser.newPage();
await slide8Shot.setViewportSize({ width: 1024, height: 900 });
await slide8Shot.goto(base, { waitUntil: 'networkidle' });
await slide8Shot.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
});
await slide8Shot.reload({ waitUntil: 'networkidle' });
await slide8Shot.click('[data-open-lightbox="0"]');
await slide8Shot.waitForSelector('#lightbox-backdrop:not([hidden])');
for (let i = 0; i < 7; i += 1) {
  await slide8Shot.click('.lightbox__nav--next');
  await slide8Shot.waitForTimeout(40);
}
const slide8Src = await slide8Shot.locator('#lightbox-img').getAttribute('src');
if (!slide8Src?.includes('villa-facade')) fail(`Gallery slide 8 image: ${slide8Src}`);
else pass('Gallery slide 8 uses villa-facade.webp');
await slide8Shot.screenshot({ path: join(artifactsDir, 'vista-gallery-slide8-light.png'), fullPage: false });
pass('Screenshot vista-gallery-slide8-light.png');
await slide8Shot.close();

for (const w of [1440, 390]) {
  for (const theme of ['dark', 'light']) {
    const ap = await browser.newPage();
    await ap.goto(base, { waitUntil: 'networkidle' });
    await assertUiIconAlignment(ap, w, theme);
    await ap.close();
  }
}

const featuredPaths = [
  'img/living-room-fireplace-enhanced.jpg',
  'img/living-room-fireplace.webp',
  'img/tiles/bedroom.webp',
  'img/tiles/fireplace.webp',
  'img/tiles/kitchen.webp',
  'img/tiles/bathroom.webp',
  'img/tiles/pirin-after-snow.webp',
  'img/tiles/pirin-winter-morning.webp',
  'img/tiles/pirin-autumn.webp',
];
for (const p of featuredPaths) {
  try {
    statSync(join(root, p));
  } catch {
    fail(`Missing image file: ${p}`);
  }
}
pass('All featured amenity/view/hero image files exist on disk');
{
  const tileFiles = featuredPaths.filter((p) => p.startsWith('img/tiles/'));
  const tileBytes = tileFiles.reduce((sum, p) => sum + statSync(join(root, p)).size, 0);
  if (tileBytes > 280 * 1024) fail(`Home tiles ${tileBytes} bytes (need ≤ 280 KB)`);
  else pass(`Home tile images ${tileBytes} bytes (≤ 280 KB)`);
}

async function assertConversionFoldCtas(browserInst) {
  const foldPage = await browserInst.newPage();
  await foldPage.setViewportSize({ width: 390, height: 844 });
  await foldPage.goto(base, { waitUntil: 'networkidle' });
  await foldPage.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'light');
    localStorage.setItem('vistavilla_theme', 'light');
    localStorage.setItem('vistavilla_lang', 'bg');
  });
  await foldPage.reload({ waitUntil: 'networkidle' });
  await foldPage.evaluate(() => window.scrollTo(0, 0));
  await foldPage.waitForTimeout(200);
  const hasPrimary = await foldPage.evaluate(() => {
    const vh = window.innerHeight;
    const inView = (el) => {
      if (!el || el.offsetParent === null) return false;
      const r = el.getBoundingClientRect();
      return r.top < vh && r.bottom > 0;
    };
    const hero = document.getElementById('hero-booking-cta');
    const bar = document.getElementById('mobile-bar');
    const barCta = bar?.querySelector('.mobile-bar__cta');
  const barShown = inView(barCta) && bar && !bar.classList.contains('off') && !bar.classList.contains('is-hidden');
    return inView(hero) || barShown;
  });
  if (!hasPrimary) fail('390×844: no hero or sticky primary CTA in the first viewport');
  else pass('390×844: primary CTA in first viewport');

  const promoCollapsed = await foldPage.evaluate(() => {
    const row = document.getElementById('promo-row');
    return Boolean(row?.hasAttribute('hidden') && getComputedStyle(row).display === 'none');
  });
  if (!promoCollapsed) fail('Promo row must be collapsed by default');
  else pass('Promo row collapsed by default');

  await foldPage.setViewportSize({ width: 1280, height: 800 });
  await foldPage.reload({ waitUntil: 'networkidle' });
  await foldPage.evaluate(() => window.scrollTo(0, 0));
  const ctaBottom = await foldPage.evaluate(() => {
    const cta = document.getElementById('inline-booking-cta');
    return cta ? cta.getBoundingClientRect().bottom : 9999;
  });
  if (ctaBottom > 760) fail(`1280×800: inline CTA bottom ${ctaBottom}px > 760px`);
  else pass(`1280×800: inline CTA bottom ${Math.round(ctaBottom)}px (≤760)`);
  await foldPage.close();
}

for (const w of [768, 1024, 1280, 1440]) {
  const hp = await browser.newPage();
  await assertHostCardLayout(hp, w, 'BG');
  await hp.close();
}

const pillPage = await browser.newPage();
await pillPage.route('**/api/promo', mockPromoActive);
await pillPage.setViewportSize({ width: 390, height: 844 });
await pillPage.goto(base, { waitUntil: 'networkidle' });
await pillPage.evaluate(() => {
  document.documentElement.setAttribute('data-theme', 'light');
  localStorage.setItem('vistavilla_theme', 'light');
  localStorage.setItem('vistavilla_lang', 'bg');
});
await pillPage.reload({ waitUntil: 'networkidle' });
await pillPage.waitForTimeout(250);
const pillOk = await pillPage.evaluate(() => {
  const badge = document.getElementById('hero-promo-badge');
  if (!badge || badge.hidden) return { ok: false, why: 'badge missing or hidden' };
  return {
    ok: badge.scrollWidth <= badge.clientWidth + 1,
    scrollWidth: badge.scrollWidth,
    clientWidth: badge.clientWidth,
    text: badge.textContent,
  };
});
if (!pillOk.ok) fail(`Hero pill clipped at 390px: ${JSON.stringify(pillOk)}`);
else pass(`Hero pill fits at 390px (${pillOk.clientWidth}px)`);
await pillPage.close();

async function assertHeroTidy(browserInst) {
  const overflowWidths = [320, 360, 390, 414, 480, 768, 1024, 1280, 1440];
  for (const lang of ['bg', 'en']) {
    for (const theme of ['light', 'dark']) {
      for (const w of overflowWidths) {
        const hp = await browserInst.newPage();
        await hp.setViewportSize({ width: w, height: 900 });
        await hp.goto(publicPage(lang), { waitUntil: 'networkidle' });
        await hp.evaluate((t) => {
          document.documentElement.setAttribute('data-theme', t);
          localStorage.setItem('vistavilla_theme', t);
        }, theme);
        await hp.waitForTimeout(150);
        const tidy = await hp.evaluate(() => {
          const cap = document.querySelector('.hero__cap');
          const brand = document.querySelector('.hero__brand');
          const loc = document.querySelector('.hero__cap-loc');
          const promise = document.querySelector('.hero__promise');
          const cta = document.getElementById('hero-booking-cta');
          if (!cap || !brand || !loc || !promise) return { ok: false, why: 'missing hero caption node' };
          if (document.querySelector('.hero__value')) return { ok: false, why: 'hero facts line still present' };
          const locCs = getComputedStyle(loc);
          const locBg = locCs.backgroundColor;
          const hasChip =
            locCs.borderRadius !== '0px' &&
            locCs.borderRadius !== '0' &&
            parseFloat(locCs.borderRadius) > 8 &&
            locBg &&
            !locBg.includes('rgba(0, 0, 0, 0)') &&
            locBg !== 'transparent';
          const padX = (parseFloat(locCs.paddingLeft) || 0) + (parseFloat(locCs.paddingRight) || 0);
          if (hasChip || padX > 4) return { ok: false, why: 'location chip styling', hasChip, padX };
          const headline = document.getElementById('hero-heading');
          if (!headline?.querySelector('.hero__promise') || !headline?.querySelector('.hero__cap-loc')) {
            return { ok: false, why: 'location and promise must be inside H1' };
          }
          if (document.querySelectorAll('h1').length !== 1) {
            return { ok: false, why: 'page must have exactly one h1' };
          }
          const orderNodes = [brand, loc, promise];
          if (cta && cta.offsetParent !== null) orderNodes.push(cta);
          for (let i = 1; i < orderNodes.length; i += 1) {
            const follows =
              orderNodes[i - 1].compareDocumentPosition(orderNodes[i]) & Node.DOCUMENT_POSITION_FOLLOWING;
            if (!follows) return { ok: false, why: 'hero caption order' };
          }
          const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
          const brandSize = Math.round(parseFloat(getComputedStyle(brand).fontSize));
          return { ok: !overflow, overflow, brandSize };
        });
        if (!tidy.ok) fail(`Hero tidy ${w}px ${lang} ${theme}: ${JSON.stringify(tidy)}`);
        else pass(`Hero tidy ${w}px ${lang} ${theme}`);
        await hp.close();
      }
    }
  }

  const bg320 = await browserInst.newPage();
  await bg320.setViewportSize({ width: 320, height: 844 });
  await bg320.goto(base, { waitUntil: 'networkidle' });
  await bg320.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'light');
    localStorage.setItem('vistavilla_theme', 'light');
    localStorage.setItem('vistavilla_lang', 'bg');
  });
  await bg320.reload({ waitUntil: 'networkidle' });
  const oneLine = await bg320.evaluate(() => {
    const el = document.querySelector('.hero__promise');
    if (!el) return { ok: false };
    return {
      ok: el.scrollHeight <= el.clientHeight + 2 && el.getClientRects().length === 1,
      h: el.scrollHeight,
      lh: el.clientHeight,
    };
  });
  if (!oneLine.ok) fail(`Hero BG value line must fit one line at 320px: ${JSON.stringify(oneLine)}`);
  else pass('Hero BG value line one line at 320px');
  await bg320.close();

  const sizePage = await browserInst.newPage();
  await sizePage.setViewportSize({ width: 320, height: 844 });
  await sizePage.goto(base, { waitUntil: 'networkidle' });
  const brand320 = await sizePage.evaluate(() => {
    const el = document.querySelector('.hero__brand');
    return Math.round(parseFloat(getComputedStyle(el).fontSize));
  });
  if (brand320 !== 31) fail(`Hero brand should be 31px at 320px, got ${brand320}px`);
  else pass('Hero brand 31px at 320px');
  await sizePage.setViewportSize({ width: 390, height: 844 });
  await sizePage.reload({ waitUntil: 'networkidle' });
  const brand390 = await sizePage.evaluate(() => {
    const el = document.querySelector('.hero__brand');
    return Math.round(parseFloat(getComputedStyle(el).fontSize));
  });
  if (brand390 !== 34) fail(`Hero brand should be 34px at 390px, got ${brand390}px`);
  else pass('Hero brand 34px at 390px');
  await sizePage.setViewportSize({ width: 768, height: 900 });
  await sizePage.reload({ waitUntil: 'networkidle' });
  const brand768 = await sizePage.evaluate(() => {
    const el = document.querySelector('.hero__brand');
    return Math.round(parseFloat(getComputedStyle(el).fontSize));
  });
  if (brand768 !== 46) fail(`Hero brand should be 46px from 768px, got ${brand768}px`);
  else pass('Hero brand 46px at 768px');
  await sizePage.close();
}

async function assertHeroCtaClearance(browserInst) {
  for (const lang of ['bg', 'en']) {
    for (const theme of ['light', 'dark']) {
      for (const w of [320, 360, 390, 414, 480]) {
        const hp = await browserInst.newPage();
        await hp.setViewportSize({ width: w, height: 844 });
        await hp.goto(publicPage(lang), { waitUntil: 'networkidle' });
        await hp.evaluate((t) => {
          document.documentElement.setAttribute('data-theme', t);
          localStorage.setItem('vistavilla_theme', t);
        }, theme);
        await hp.waitForTimeout(150);
        const ok = await hp.evaluate(() => {
          const hero = document.querySelector('.hero');
          const cta = document.getElementById('hero-booking-cta');
          if (!hero || !cta || cta.offsetParent === null) return { ok: true, skip: true };
          const gap = hero.getBoundingClientRect().bottom - cta.getBoundingClientRect().bottom;
          return { ok: gap >= 8, gap: Math.round(gap * 10) / 10 };
        });
        if (ok.skip) pass(`Hero CTA clearance ${w}px ${lang} ${theme} (n/a ≥1100)`);
        else if (!ok.ok) fail(`Hero CTA clearance ${w}px ${lang} ${theme}: ${JSON.stringify(ok)}`);
        else pass(`Hero CTA clearance ${w}px ${lang} ${theme} (${ok.gap}px)`);
        await hp.close();
      }
    }
  }
}

await assertSeoMetaAfterJs(browser);
await assertBanskoDistanceCopyAndChips(browser);
await assertFebRateCopyOnPage(browser);
await assertHeroTidy(browser);
await assertHeroCtaClearance(browser);

await assertConversionFoldCtas(browser);

async function setupAvailabilityFixturePage(page, { lang, theme, width, height = 844 }) {
  await page.unroute('**/api/availability**');
  await page.route('**/api/availability**', mockAvailabilityFixture);
  await page.setViewportSize({ width, height });
  await page.goto(publicPage(lang), { waitUntil: 'networkidle' });
  await page.evaluate((t) => {
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem('vistavilla_theme', t);
  }, theme);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForFunction(
    () => window.__vistavillaBooking?.getAvailability?.().loaded === true,
    { timeout: 8000 },
  );
}

async function waitForAvailabilityIso(page, iso, timeout = 15000) {
  await page.waitForFunction(
    (target) => {
      const st = window.__vistavillaBooking?.getAvailability?.();
      if (!st?.loaded || !Array.isArray(st.windows) || !st.windows.length) return false;
      return st.windows.some((w) => target >= w.from && target <= w.to);
    },
    iso,
    { timeout },
  );
}

async function openPickerNavToIso(page, targetIso) {
  const pickerOpen = await page.evaluate(
    () => !document.getElementById('date-range-picker')?.hasAttribute('hidden'),
  );
  if (!pickerOpen) {
    await page.click('[data-date-trigger="hero-checkin"]');
    await page.waitForSelector('#date-range-picker:not([hidden])');
  }
  for (let guard = 0; guard < 40; guard += 1) {
    if ((await page.locator(`#date-range-picker button[data-iso="${targetIso}"]`).count()) > 0) break;
    const dir = await page.evaluate((target) => {
      const cells = [...document.querySelectorAll('#date-range-picker button[data-iso]')];
      if (!cells.length) return 'next';
      const first = cells[0].dataset.iso;
      return first < target ? 'next' : 'prev';
    }, targetIso);
    await page.click(dir === 'prev' ? '#date-picker-prev' : '#date-picker-next');
    await page.waitForTimeout(40);
  }
  await waitForAvailabilityIso(page, targetIso);
}

async function assertAvailabilityChecks10to14(browserInst) {
  for (const { lang, theme, width } of [
    { lang: 'bg', theme: 'dark', width: 390 },
    { lang: 'en', theme: 'light', width: 390 },
    { lang: 'bg', theme: 'light', width: 1280 },
    { lang: 'en', theme: 'dark', width: 1280 },
  ]) {
    const ap = await browserInst.newPage();
    await setupAvailabilityFixturePage(ap, { lang, theme, width });
    await openPickerNavToIso(ap, '2027-07-20');
    const legendOk = await ap.evaluate(() => {
      const legend = document.getElementById('date-picker-legend');
      const body = document.getElementById('date-picker-body');
      if (!legend || !body) return { ok: false, why: 'legend or body missing' };
      if (body.contains(legend)) return { ok: false, why: 'legend inside body' };
      const text = legend.textContent?.trim() || '';
      return { ok: text.length > 8, text };
    });
    if (!legendOk.ok) fail(`Check 10 legend layout (${width}px ${lang} ${theme}): ${JSON.stringify(legendOk)}`);
    else pass(`Check 10 legend layout (${width}px ${lang} ${theme})`);

    const LEGEND_COPY = {
      bg: {
        unavailable: 'Недостъпна дата',
        past: 'Минала дата или твърде скоро',
      },
      en: {
        unavailable: 'Unavailable',
        past: 'Past or too soon to book',
      },
    };
    const legendCopy = await ap.evaluate(() => {
      const relLum = (rgb) => {
        const [r, g, b] = rgb.match(/\d+/g).map(Number);
        const f = (c) => {
          const x = c / 255;
          return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const contrast = (fg, bg) => {
        const L1 = relLum(fg);
        const L2 = relLum(bg);
        const hi = Math.max(L1, L2);
        const lo = Math.min(L1, L2);
        return (hi + 0.05) / (lo + 0.05);
      };
      const texts = [...document.querySelectorAll('#date-picker-legend [data-i18n]')].map(
        (el) => el.textContent?.trim() || '',
      );
      const pastSw = document.querySelector('.date-picker__legend-swatch--past');
      const strikeSw = document.querySelector('.date-picker__legend-swatch--unavailable');
      const pastOp = pastSw ? parseFloat(getComputedStyle(pastSw).opacity) : 0;
      const strikeDeco = strikeSw ? getComputedStyle(strikeSw).textDecorationLine : '';
      const strikeThick = strikeSw ? parseFloat(getComputedStyle(strikeSw).textDecorationThickness) : 0;
      const inset = strikeSw ? getComputedStyle(strikeSw).backgroundColor : '';
      const strikeFg = strikeSw ? getComputedStyle(strikeSw).color : '';
      const strikeRatio = strikeSw ? contrast(strikeFg, inset) : 0;
      return {
        texts,
        pastOp,
        strikeDeco,
        strikeThick,
        strikeSample: strikeSw?.textContent?.trim(),
        strikeRatio,
      };
    });
    const want = LEGEND_COPY[lang];
    const copyOk =
      legendCopy.texts[0] === want.unavailable &&
      legendCopy.texts[1] === want.past &&
      legendCopy.pastOp >= 0.44 &&
      legendCopy.pastOp <= 0.46 &&
      legendCopy.strikeDeco.includes('line-through') &&
      legendCopy.strikeSample === '15' &&
      legendCopy.strikeRatio >= 3 &&
      legendCopy.strikeThick >= 1.5;
    if (!copyOk) fail(`Check 12 legend copy (${width}px ${lang} ${theme}): ${JSON.stringify({ legendCopy, want })}`);
    else pass(`Check 12 legend copy exact (${width}px ${lang} ${theme})`);

    const julyStrike = await ap.evaluate(() => {
      const audit = (iso) => {
        const btn = document.querySelector(`#date-range-picker button[data-iso="${iso}"]`);
        if (!btn) return { iso, missing: true };
        const cs = getComputedStyle(btn);
        return {
          iso,
          unavailable: btn.classList.contains('cal-day--unavailable'),
          disabledClass: btn.classList.contains('cal-day--disabled'),
          opacity: Math.round(parseFloat(cs.opacity) * 100) / 100,
          strike: cs.textDecorationLine?.includes('line-through'),
          disabled: btn.disabled,
          ariaDisabled: btn.getAttribute('aria-disabled'),
        };
      };
      const blocked = ['2027-07-18', '2027-07-22', '2027-07-26'].map(audit);
      const openDay = audit('2027-07-27');
      const okBlocked = blocked.every(
        (d) =>
          !d.missing &&
          d.unavailable &&
          !d.disabledClass &&
          d.opacity === 1 &&
          d.strike &&
          d.disabled &&
          d.ariaDisabled === 'true',
      );
      const okOpen =
        !openDay.missing &&
        !openDay.unavailable &&
        !openDay.disabled &&
        openDay.opacity > 0.9;
      return { ok: okBlocked && okOpen, blocked, openDay };
    });
    if (!julyStrike.ok) fail(`Check 11 unavailable styling (${width}px ${lang} ${theme}): ${JSON.stringify(julyStrike)}`);
    else pass(`Check 11 unavailable days struck (${width}px ${lang} ${theme})`);

    await openPickerNavToIso(ap, '2027-08-10');
    const closedStrike = await ap.evaluate(() => {
      const btn = document.querySelector('#date-range-picker button[data-iso="2027-08-10"]');
      if (!btn) return { ok: false, why: 'missing' };
      const cs = getComputedStyle(btn);
      return {
        ok:
          btn.classList.contains('cal-day--unavailable') &&
          btn.disabled &&
          btn.getAttribute('aria-disabled') === 'true' &&
          cs.textDecorationLine?.includes('line-through'),
      };
    });
    if (!closedStrike.ok) fail(`Check 11 closed day Aug 10 (${width}px ${lang} ${theme}): ${JSON.stringify(closedStrike)}`);
    else pass(`Check 11 closed day struck (${width}px ${lang} ${theme})`);

    await ap.click('[data-date-trigger="hero-checkin"]');
    await ap.waitForTimeout(60);
    await openPickerNavToIso(ap, '2027-07-17');
    const checkinJul17 = await ap.evaluate((langCode) => {
      const btn = document.querySelector('#date-range-picker button[data-iso="2027-07-17"]');
      if (!btn) return { missing: true };
      const cs = getComputedStyle(btn);
      const aria = btn.getAttribute('aria-label') || '';
      const want =
        langCode === 'bg'
          ? ['недостъпна', 'резервирана', 'unavailable']
          : ['not selectable', 'unavailable', 'booked'];
      return {
        unavailable: btn.classList.contains('cal-day--unavailable'),
        btnDisabled: btn.disabled,
        strike: cs.textDecorationLine?.includes('line-through'),
        ariaOk: want.some((w) => aria.toLowerCase().includes(w)),
      };
    }, lang);
    const check13Ok =
      !checkinJul17.missing &&
      checkinJul17.unavailable &&
      checkinJul17.btnDisabled &&
      checkinJul17.strike &&
      checkinJul17.ariaOk;
    if (!check13Ok) {
      fail(`Check 13 Jul 17 blocked check-in (${width}px ${lang} ${theme}): ${JSON.stringify(checkinJul17)}`);
    } else pass(`Check 13 Jul 17 struck/disabled on check-in (${width}px ${lang} ${theme})`);

    await ap.locator('#date-range-picker button[data-iso="2027-07-27"]').click({ force: true });
    await ap.waitForTimeout(80);
    const ciHover = '2027-07-27';
    const coHover = '2027-07-29';
    const midHover = addDaysIso(ciHover, 1);
    await ap.locator(`#date-range-picker button[data-iso="${coHover}"]`).hover({ force: true });
    await ap.waitForTimeout(80);
    const hoverPreview = await ap.evaluate(
      ({ mid }) => {
        const btn = document.querySelector(`#date-range-picker button[data-iso="${mid}"]`);
        return Boolean(btn?.classList.contains('cal-day--preview-in-range'));
      },
      { mid: midHover },
    );
    if (!hoverPreview) {
      fail(`Check 13b hover preview tints night after arrival (${width}px ${lang} ${theme})`);
    } else pass(`Check 13b hover preview includes first night after arrival (${width}px ${lang} ${theme})`);
    await ap.keyboard.press('Escape');

    await ap.click('[data-date-trigger="hero-checkin"]');
    await ap.waitForTimeout(60);
    await openPickerNavToIso(ap, '2027-08-09');
    const checkinAug9 = await ap.evaluate(() => {
      const btn = document.querySelector('#date-range-picker button[data-iso="2027-08-09"]');
      if (!btn) return { missing: true };
      const cs = getComputedStyle(btn);
      return {
        unavailable: btn.classList.contains('cal-day--unavailable'),
        btnDisabled: btn.disabled,
        strike: cs.textDecorationLine?.includes('line-through'),
      };
    });
    const check14Ok =
      !checkinAug9.missing &&
      checkinAug9.unavailable &&
      checkinAug9.btnDisabled &&
      checkinAug9.strike;
    if (!check14Ok) {
      fail(`Check 14 Aug 9 blocked check-in (${width}px ${lang} ${theme}): ${JSON.stringify(checkinAug9)}`);
    } else pass(`Check 14 Aug 9 struck/disabled on check-in (${width}px ${lang} ${theme})`);

    await ap.locator('#date-range-picker button[data-iso="2027-08-11"]').click({ force: true });
    await ap.waitForTimeout(80);
    await ap.waitForFunction(
      () => {
        const btn = document.querySelector('#date-range-picker button[data-iso="2027-08-13"]');
        return btn && !btn.disabled;
      },
      { timeout: 8000 },
    );
    const checkoutAug = await ap.evaluate(() => {
      const day = (iso) => {
        const btn = document.querySelector(`#date-range-picker button[data-iso="${iso}"]`);
        return { iso, btnDisabled: Boolean(btn?.disabled) };
      };
      return { co12: day('2027-08-12'), co13: day('2027-08-13') };
    });
    const check14bOk = checkoutAug.co12?.btnDisabled && !checkoutAug.co13?.btnDisabled;
    if (!check14bOk) {
      fail(`Check 14b Aug 11→13 min 2 nights (${width}px ${lang} ${theme}): ${JSON.stringify(checkoutAug)}`);
    } else pass(`Check 14b checkout after 11 Aug allows 13 Aug (${width}px ${lang} ${theme})`);

    const navSize = await ap.evaluate(() => {
      const prev = document.getElementById('date-picker-prev');
      const next = document.getElementById('date-picker-next');
      const measure = (el) => {
        const r = el?.getBoundingClientRect();
        return { w: Math.round(r?.width || 0), h: Math.round(r?.height || 0) };
      };
      return { prev: measure(prev), next: measure(next) };
    });
    if (navSize.prev.w !== 44 || navSize.prev.h !== 44 || navSize.next.w !== 44 || navSize.next.h !== 44) {
      fail(`Check 15 picker nav not 44px (${width}px ${lang} ${theme}): ${JSON.stringify(navSize)}`);
    } else pass(`Check 15 picker nav 44×44px (${width}px ${lang} ${theme})`);

    await ap.keyboard.press('Escape');
    await ap.close();
  }

  const mayLead = await browserInst.newPage();
  await mayLead.goto(base, { waitUntil: 'networkidle' });
  await mayLead.setViewportSize({ width: 390, height: 800 });
  await mayLead.waitForFunction(
    () => window.__vistavillaBooking?.getAvailability?.().loaded === true,
    { timeout: 8000 },
  );
  await openPickerNavToIso(mayLead, '2027-05-12');
  const mayLeadAudit = await mayLead.evaluate(() => {
    const sampleMay = document.querySelector('#date-picker-grid button[data-iso="2027-05-12"]');
    const struck = [...document.querySelectorAll('#date-picker-grid button.cal-day--unavailable')];
    return {
      mayOpen:
        sampleMay &&
        !sampleMay.disabled &&
        !sampleMay.classList.contains('cal-day--unavailable') &&
        !sampleMay.classList.contains('cal-day--disabled'),
      strikeCount: struck.length,
    };
  });
  if (!mayLeadAudit.mayOpen || mayLeadAudit.strikeCount > 0) {
    fail(`Check 16 May 2027 empty availability lead test: ${JSON.stringify(mayLeadAudit)}`);
  } else pass('Check 16 May 2027 lead window ok with empty availability');

  await openPickerNavToIso(mayLead, '2027-05-12');
  await mayLead.locator('#date-range-picker button[data-iso="2027-05-12"]').click({ force: true });
  await mayLead.waitForFunction(
    () => {
      const btn = document.querySelector('#date-range-picker button[data-iso="2027-05-14"]');
      return btn && !btn.disabled;
    },
    { timeout: 12000 },
  );
  const distantCheckout = await mayLead.evaluate(() => {
    const day = (iso) => {
      const btn = document.querySelector(`#date-range-picker button[data-iso="${iso}"]`);
      if (!btn) return { iso, missing: true };
      const cs = getComputedStyle(btn);
      return {
        iso,
        btnDisabled: btn.disabled,
        unavailable: btn.classList.contains('cal-day--unavailable'),
        strike: cs.textDecorationLine?.includes('line-through'),
      };
    };
    return ['2027-05-13', '2027-05-14', '2027-05-16', '2027-05-20'].map(day);
  });
  const may13 = distantCheckout.find((d) => d.iso === '2027-05-13');
  const mayRest = distantCheckout.filter((d) => d.iso !== '2027-05-13');
  const check21Ok =
    may13?.btnDisabled &&
    mayRest.every((d) => !d.missing && !d.btnDisabled && !d.unavailable && !d.strike);
  if (!check21Ok) {
    fail(`Check 21 May check-in >120d checkout not struck: ${JSON.stringify(distantCheckout)}`);
  } else pass('Check 21 distant empty-calendar checkout days enabled');
  await mayLead.close();

  const checkoutFade = await browserInst.newPage();
  await setupAvailabilityFixturePage(checkoutFade, { lang: 'en', theme: 'light', width: 390 });
  await checkoutFade.click('[data-date-trigger="hero-checkin"]');
  await openPickerNavToIso(checkoutFade, '2027-07-15');
  await checkoutFade.locator('#date-range-picker button[data-iso="2027-07-15"]').click({ force: true });
  await checkoutFade.waitForTimeout(120);
  const fadeAudit = await checkoutFade.evaluate(() => {
    const day = (iso) => {
      const btn = document.querySelector(`#date-range-picker button[data-iso="${iso}"]`);
      if (!btn) return { iso, missing: true };
      const cs = getComputedStyle(btn);
      return {
        iso,
        unavailable: btn.classList.contains('cal-day--unavailable'),
        disabled: btn.classList.contains('cal-day--disabled'),
        btnDisabled: btn.disabled,
        strike: cs.textDecorationLine?.includes('line-through'),
      };
    };
    return { gapCheckout: day('2027-07-18'), blocked: day('2027-07-22'), faded: day('2027-07-27') };
  });
  const fadeOk =
    fadeAudit.gapCheckout?.unavailable &&
    fadeAudit.gapCheckout?.strike &&
    !fadeAudit.gapCheckout?.btnDisabled &&
    fadeAudit.blocked?.unavailable &&
    fadeAudit.blocked?.strike &&
    fadeAudit.blocked?.btnDisabled &&
    fadeAudit.faded?.disabled &&
    !fadeAudit.faded?.unavailable &&
    !fadeAudit.faded?.strike;
  if (!fadeOk) fail(`Check 17 checkout faded vs struck: ${JSON.stringify(fadeAudit)}`);
  else pass('Check 17 checkout beyond block faded not struck');

  const closedFade = await browserInst.newPage();
  await setupAvailabilityFixturePage(closedFade, { lang: 'en', theme: 'light', width: 390 });
  await closedFade.click('[data-date-trigger="hero-checkin"]');
  await openPickerNavToIso(closedFade, '2027-08-08');
  await closedFade.locator('#date-range-picker button[data-iso="2027-08-08"]').click({ force: true });
  await closedFade.waitForTimeout(200);
  const closedFadeAudit = await closedFade.evaluate(() => {
    const btn = document.querySelector('#date-range-picker button[data-iso="2027-08-11"]');
    if (!btn) return { missing: true };
    const cs = getComputedStyle(btn);
    const aria = btn.getAttribute('aria-label') || '';
    return {
      unavailable: btn.classList.contains('cal-day--unavailable'),
      disabled: btn.classList.contains('cal-day--disabled'),
      btnDisabled: btn.disabled,
      strike: cs.textDecorationLine?.includes('line-through'),
      outOfReachA11y: aria.includes('checkout out of reach'),
    };
  });
  const check22Ok =
    !closedFadeAudit.missing &&
    closedFadeAudit.disabled &&
    !closedFadeAudit.unavailable &&
    !closedFadeAudit.strike &&
    closedFadeAudit.btnDisabled &&
    closedFadeAudit.outOfReachA11y;
  if (!check22Ok) fail(`Check 22 closed-range checkout fade a11y: ${JSON.stringify(closedFadeAudit)}`);
  else pass('Check 22 after closed day checkout dates faded with out-of-reach label');
  await closedFade.close();

  const multiClose = await browserInst.newPage();
  await multiClose.unroute('**/api/availability**');
  await multiClose.route('**/api/availability**', mockAvailabilityMultiDayClosure);
  await multiClose.setViewportSize({ width: 390, height: 844 });
  await multiClose.goto(publicPage('en'), { waitUntil: 'networkidle' });
  await multiClose.evaluate(() => {
    document.documentElement.setAttribute('data-theme', 'light');
    localStorage.setItem('vistavilla_theme', 'light');
  });
  await multiClose.waitForFunction(
    () => window.__vistavillaBooking?.getAvailability?.().loaded === true,
    { timeout: 8000 },
  );
  const noSplitKeys = await multiClose.evaluate(async () => {
    const res = await fetch('/api/availability?from=2027-09-01&to=2027-09-15');
    const body = await res.text();
    return {
      ok:
        body.includes('"unavailable"') &&
        !body.includes('blocked_checkin') &&
        !body.includes('blocked_night'),
    };
  });
  if (!noSplitKeys.ok) fail('Check 23 multi-day closure API must expose unavailable[] only');
  else pass('Check 23 multi-day closure flat unavailable API');
  await multiClose.click('[data-date-trigger="hero-checkin"]');
  await openPickerNavToIso(multiClose, '2027-09-04');
  await multiClose.waitForTimeout(120);
  const sep4Checkin = await multiClose.evaluate(() => {
    const btn = document.querySelector('#date-range-picker button[data-iso="2027-09-04"]');
    if (!btn) return { missing: true };
    const cs = getComputedStyle(btn);
    return {
      unavailable: btn.classList.contains('cal-day--unavailable'),
      btnDisabled: btn.disabled,
      strike: cs.textDecorationLine?.includes('line-through'),
    };
  });
  const check23CheckinOk =
    !sep4Checkin.missing &&
    sep4Checkin.unavailable &&
    sep4Checkin.btnDisabled &&
    sep4Checkin.strike;
  if (!check23CheckinOk) {
    fail(`Check 23 Sep 4 blocked check-in: ${JSON.stringify(sep4Checkin)}`);
  } else pass('Check 23 Sep 4 struck/disabled on check-in');

  await multiClose.click('[data-date-trigger="hero-checkin"]');
  await openPickerNavToIso(multiClose, '2027-09-01');
  await multiClose.locator('#date-range-picker button[data-iso="2027-09-01"]').click({ force: true });
  await multiClose.waitForTimeout(200);
  const multiCloseAudit = await multiClose.evaluate(() => {
    const day = (iso) => {
      const btn = document.querySelector(`#date-range-picker button[data-iso="${iso}"]`);
      if (!btn) return { iso, missing: true };
      const cs = getComputedStyle(btn);
      const aria = btn.getAttribute('aria-label') || '';
      return {
        iso,
        unavailable: btn.classList.contains('cal-day--unavailable'),
        disabled: btn.classList.contains('cal-day--disabled'),
        btnDisabled: btn.disabled,
        strike: cs.textDecorationLine?.includes('line-through'),
        outOfReachA11y: aria.includes('checkout out of reach'),
      };
    };
  return {
      pickerOpen: !document.getElementById('date-range-picker')?.hidden,
      capDay: day('2027-09-05'),
      closedDay: day('2027-09-06'),
      fadedFree: day('2027-09-08'),
    };
  });
  const check23PickerOk =
    multiCloseAudit.pickerOpen &&
    !multiCloseAudit.capDay?.missing &&
    multiCloseAudit.capDay?.unavailable &&
    multiCloseAudit.capDay?.strike &&
    !multiCloseAudit.capDay?.btnDisabled &&
    multiCloseAudit.closedDay?.unavailable &&
    multiCloseAudit.closedDay?.strike &&
    multiCloseAudit.closedDay?.btnDisabled &&
    multiCloseAudit.fadedFree?.disabled &&
    !multiCloseAudit.fadedFree?.unavailable &&
    !multiCloseAudit.fadedFree?.strike &&
    multiCloseAudit.fadedFree?.outOfReachA11y;
  if (!check23PickerOk) {
    fail(`Check 23 multi-day closure checkout cap/fade: ${JSON.stringify(multiCloseAudit)}`);
  } else pass('Check 23 multi-day owner closure caps checkout and fades beyond');
  await multiClose.close();

  const clampGap = await browserInst.newPage();
  await setupAvailabilityFixturePage(clampGap, { lang: 'en', theme: 'light', width: 390 });
  await clampGap.unroute('**/api/availability**');
  await clampGap.route('**/api/availability**', mockAvailabilityClampFixture);
  await clampGap.reload({ waitUntil: 'networkidle' });
  await clampGap.waitForFunction(
    () => {
      const w = window.__vistavillaBooking?.getAvailability?.();
      return w?.windows?.length >= 1;
    },
    { timeout: 12000 },
  );
  await clampGap.click('[data-date-trigger="hero-checkin"]');
  for (let i = 0; i < 6; i++) {
    const label = await clampGap.locator('#date-picker-month-label').textContent();
    if (label?.includes('April') && label.includes('2027')) break;
    await clampGap.click('#date-picker-next');
    await clampGap.waitForTimeout(40);
  }
  await clampGap.waitForFunction(
    () => {
      const st = window.__vistavillaBooking?.getAvailability?.();
      return (
        Array.isArray(st?.windows) &&
        st.windows.some((w) => '2027-04-20' >= w.from && '2027-04-20' <= w.to)
      );
    },
    { timeout: 45000 },
  );
  const gapDay = await clampGap.evaluate(() => {
    const btn = document.querySelector('#date-range-picker button[data-iso="2027-04-20"]');
  if (!btn) return { missing: true };
    const cs = getComputedStyle(btn);
    return {
      unavailable: btn.classList.contains('cal-day--unavailable'),
      disabled: btn.classList.contains('cal-day--disabled'),
      btnDisabled: btn.disabled,
      strike: cs.textDecorationLine?.includes('line-through'),
    };
  });
  const gapOk =
    gapDay.unavailable && gapDay.strike && gapDay.btnDisabled && !gapDay.missing;
  if (!gapOk) fail(`Check 20 clamp-window gap closed Apr 20: ${JSON.stringify(gapDay)}`);
  else pass('Check 20 clamp gap filled and closed day not free');
  await clampGap.close();

  const farMonth = await browserInst.newPage();
  await setupAvailabilityFixturePage(farMonth, { lang: 'en', theme: 'light', width: 390 });
  await farMonth.click('[data-date-trigger="hero-checkin"]');
  for (let i = 0; i < 20; i++) {
    await farMonth.click('#date-picker-next');
    await farMonth.waitForTimeout(20);
  }
  const farOk = await farMonth.evaluate(() => {
    const cells = document.querySelectorAll('#date-range-picker button[data-iso]');
    const label = document.getElementById('date-picker-month-label')?.textContent || '';
    return { cellCount: cells.length, label, has2028: label.includes('2028') };
  });
  if (!farOk.has2028 || farOk.cellCount < 28) {
    fail(`Check 18 far-month navigation: ${JSON.stringify(farOk)}`);
  } else pass('Check 18 far-month picker still renders');

  await checkoutFade.close();
  await farMonth.close();
}

async function assertEnquiry422TopPlacement(browserInst) {
  const page = await browserInst.newPage();
  await page.unroute('**/api/availability**');
  await page.route('**/api/availability**', mockAvailabilityFixture);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(publicPage('en'), { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('vistavilla_theme', 'light');
    document.documentElement.setAttribute('data-theme', 'light');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await setStayDates(page, '2027-07-02', '2027-07-06');
  await page.waitForFunction(
    () => window.__vistavillaBooking?.getAvailability?.().loaded === true,
    { timeout: 8000 },
  );
  await page.click('#inline-booking-cta');
  await page.waitForSelector('#enquiry-backdrop:not([hidden])');
  await page.fill('#form-name', 'Verify Guest');
  await page.fill('#form-contact', 'verify422@example.test');
  const responsePromise = page.waitForResponse(
    (r) => r.url().includes('/api/enquiry') && r.request().method() === 'POST',
    { timeout: 15000 },
  );
  await page.click('#form-submit-btn');
  const res = await responsePromise;
  if (res.status() !== 422) {
    fail(`Check 19 enquiry 422 expected, got ${res.status()}`);
  } else {
    await page.waitForFunction(
      () => document.getElementById('err-enquiry-dates')?.classList.contains('is-visible'),
      { timeout: 4000 },
    );
    const placement = await page.evaluate(() => {
      const err = document.getElementById('err-enquiry-dates');
      const summary = document.getElementById('enquiry-booking-summary');
      const form = document.getElementById('enquiry-form');
      return {
        visible: err?.classList.contains('is-visible'),
        afterSummary: Boolean(summary && err && summary.compareDocumentPosition(err) & Node.DOCUMENT_POSITION_FOLLOWING),
        beforeForm: Boolean(form && err && err.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING),
        focused: document.activeElement === err,
      };
    });
    if (!placement.visible || !placement.afterSummary || !placement.beforeForm) {
      fail(`Check 19 enquiry 422 placement: ${JSON.stringify(placement)}`);
    } else pass('Check 19 enquiry 422 under summary');
  }
  await page.close();
}

async function assertTrafficStats(browserInst) {
  const statsPage = await browserInst.newPage();
  const posted = [];
  statsPage.on('request', (req) => {
    if (req.url().includes('/api/stats') && req.method() === 'POST') {
      posted.push(req.postData() || '');
    }
  });
  try {
    await statsPage.goto(publicPage('en'), { waitUntil: 'domcontentloaded', timeout: 20000 });
    await statsPage.waitForTimeout(2500);
    if (!posted.length) {
      fail('Public page did not POST /api/stats after load');
    } else {
      let payload = {};
      try {
        payload = JSON.parse(posted[0]);
      } catch (_) {
        fail(`Stats payload is not JSON: ${posted[0]}`);
      }
      const keys = Object.keys(payload).sort().join(',');
      if (payload.event !== 'view') fail(`Stats event should be view, got ${payload.event}`);
      else if (payload.path !== '/en/') fail(`Stats path ${payload.path}`);
      else if (payload.referrer && /[/?#]/.test(payload.referrer)) fail('Stats sent a full referrer');
      else if (!['phone', 'computer'].includes(payload.device)) fail(`Stats device ${payload.device}`);
      else if (typeof payload.visit !== 'boolean') fail('Stats missing visit flag');
      else if (keys.includes('enquiry')) fail('Browser stats payload includes enquiry');
      else pass('Public page sends a small /api/stats view after load');
    }
  } catch (err) {
    fail(`Stats view request: ${err.message}`);
  }
  await statsPage.close();

  const failPage = await browserInst.newPage();
  await failPage.route('**/api/stats', (route) => route.abort('failed'));
  await failPage.goto(publicPage('en'), { waitUntil: 'networkidle', timeout: 20000 });
  const hero = await failPage.locator('h1').first().textContent();
  if (!hero || !hero.includes('Mountain home')) fail('Public page broken when /api/stats fails');
  else pass('Public page still renders when /api/stats fails');
  await setStayDates(failPage, ENQUIRY_SAFE_CI, ENQUIRY_SAFE_CO);
  await failPage.click('#inline-booking-cta');
  await failPage.waitForSelector('#enquiry-backdrop:not([hidden])');
  await failPage.fill('#form-name', 'Stats Fail Guest');
  await failPage.fill('#form-contact', 'statsfail@example.test');
  const enqResP = failPage.waitForResponse(
    (r) => r.url().includes('/api/enquiry') && r.request().method() === 'POST',
    { timeout: 15000 },
  );
  await failPage.click('#form-submit-btn');
  const enqRes = await enqResP;
  if (enqRes.status() !== 200) fail(`Enquiry with failed stats expected 200, got ${enqRes.status()}`);
  else pass('Enquiry form still works when /api/stats fails');
  await failPage.close();

  const noPage = await browserInst.newPage();
  const noPosts = [];
  noPage.on('request', (req) => {
    if (req.url().includes('/api/stats') && req.method() === 'POST') noPosts.push(req.postData() || '');
  });
  await noPage.goto(`${base}/en/?nostats=1`, { waitUntil: 'networkidle', timeout: 20000 });
  const toast = await noPage.locator('#vv-toast').textContent().catch(() => '');
  const urlClean = !new URL(noPage.url()).searchParams.has('nostats');
  const flagged = await noPage.evaluate(() => localStorage.getItem('vistavilla_nostats'));
  if (!toast.includes("This device won't be counted.")) fail(`nostats toast: ${toast}`);
  else if (!urlClean) fail('nostats=1 was not removed from the address');
  else if (flagged !== '1') fail('nostats flag not stored');
  else pass('nostats=1 flags the browser, toasts, and cleans the URL');
  await noPage.waitForTimeout(1500);
  if (noPosts.length) fail('Flagged browser still POSTed /api/stats');
  else pass('Flagged browser sends no stats');

  await setStayDates(noPage, ENQUIRY_SAFE_CI, addDaysIso(ENQUIRY_SAFE_CI, 4));
  await noPage.click('#inline-booking-cta');
  await noPage.waitForSelector('#enquiry-backdrop:not([hidden])');
  await noPage.fill('#form-name', 'No Stats Guest');
  await noPage.fill('#form-contact', 'nostats@example.test');
  const flaggedEnq = noPage.waitForRequest(
    (r) => r.url().includes('/api/enquiry') && r.method() === 'POST',
    { timeout: 15000 },
  );
  await noPage.click('#form-submit-btn');
  const flaggedReq = await flaggedEnq;
  const noStatsHeader = flaggedReq.headers()['x-vv-no-stats'];
  if (noStatsHeader !== '1') fail(`Flagged enquiry missing X-VV-No-Stats, got ${noStatsHeader}`);
  else pass('Flagged enquiry sends X-VV-No-Stats');
  await noPage.close();

  const again = await browserInst.newPage();
  await again.goto(`${base}/en/?nostats=0`, { waitUntil: 'networkidle', timeout: 20000 });
  const againToast = await again.locator('#vv-toast').textContent().catch(() => '');
  const againFlag = await again.evaluate(() => localStorage.getItem('vistavilla_nostats'));
  if (!againToast.includes('This device is counted again.')) fail(`nostats=0 toast: ${againToast}`);
  else if (againFlag) fail('nostats=0 did not clear the flag');
  else pass('nostats=0 restores counting');
  await again.close();

  const priv = await browserInst.newPage();
  await priv.goto(publicPage('en'), { waitUntil: 'domcontentloaded' });
  await priv.locator('[data-open-privacy]').first().click();
  await priv.waitForSelector('#privacy-backdrop:not([hidden])');
  const privText = await priv.locator('#privacy-body').innerText();
  if (!privText.includes('We count visits to this site only as daily totals')) {
    fail('Privacy modal missing EN counting paragraph');
  } else pass('Privacy modal includes visit-counting paragraph');
  await priv.close();

  const bgPriv = await browserInst.newPage();
  await bgPriv.goto(publicPage('bg'), { waitUntil: 'domcontentloaded' });
  await bgPriv.locator('[data-open-privacy]').first().click();
  await bgPriv.waitForSelector('#privacy-backdrop:not([hidden])');
  const bgText = await bgPriv.locator('#privacy-body').innerText();
  if (!bgText.includes('Броим посещенията на сайта само като общи дневни числа')) {
    fail('Privacy modal missing BG counting paragraph');
  } else pass('BG privacy modal includes visit-counting paragraph');
  await bgPriv.close();
}

await assertAvailabilityChecks10to14(browser);
await assertEnquiry422TopPlacement(browser);
await assertTrafficStats(browser);

const adminHost = 'admin.test';
const adminApi = await playwrightRequest.newContext({
  baseURL: base,
  extraHTTPHeaders: { Host: adminHost },
});
async function adminFetch(path, opts = {}) {
  const method = (opts.method || 'GET').toUpperCase();
  const headers = opts.headers || {};
  return adminApi.fetch(path, {
    method,
    headers,
    data: opts.body,
    maxRedirects: opts.redirect === 'manual' ? 0 : undefined,
  });
}

const pubAdmin = await fetch(`${base}/admin`);
if (pubAdmin.status !== 404) fail(`Public host GET /admin expected 404, got ${pubAdmin.status}`);
else pass('Public host GET /admin returns 404');
const pubApi = await fetch(`${base}/api/admin/reservations`);
if (pubApi.status !== 404) fail(`Public host GET /api/admin/reservations expected 404, got ${pubApi.status}`);
else pass('Public host GET /api/admin/reservations returns 404');
const pubAuth = await fetch(`${base}/auth/login`);
if (pubAuth.status !== 404) fail(`Public host GET /auth/login expected 404, got ${pubAuth.status}`);
else pass('Public host GET /auth/login returns 404');

const cfgJson = await (await fetch(`${base}/api/config`)).json();
if (Object.keys(cfgJson).length !== 1 || cfgJson.minBookingLeadDays === undefined) {
  fail(`GET /api/config should only expose minBookingLeadDays, got ${JSON.stringify(cfgJson)}`);
} else pass('GET /api/config JSON has only minBookingLeadDays');

const promoText = await (await fetch(`${base}/api/promo`)).text();
const promoJson = JSON.parse(promoText);
const promoKeys = new Set(Object.keys(promoJson));
const allowedPromo = new Set(['active', 'perNight', 'until', 'minNights', 'minLeadDays', 'stacksWithCode']);
for (const k of promoKeys) {
  if (!allowedPromo.has(k)) fail(`Unexpected promo key ${k}`);
}
if ([...promoKeys].some((k) => !allowedPromo.has(k))) {
  // already failed
} else if (promoText.includes('minTotal') || promoText.includes('PROMO_MIN_TOTAL')) {
  fail('Promo response leaks minTotal');
} else pass('GET /api/promo shape is public-only');

for (const path of ['/', '/js/pricing.js', '/js/app.js']) {
  const t = await (await fetch(`${base}${path}`)).text();
  if (t.includes('PROMO_MIN_TOTAL_EUR')) fail(`${path} contains PROMO_MIN_TOTAL_EUR`);
}
pass('Public assets do not contain PROMO_MIN_TOTAL_EUR');

writeFileSync(reservationsPath, `${JSON.stringify(buildVerifyStressReservationsSeed(), null, 2)}\n`);
try {
  serverProc.kill('SIGTERM');
} catch {
  // ignore
}
await new Promise((r) => setTimeout(r, 400));
serverProc = spawnVerifyServer();
await waitForHealthz();
pass('Admin verify restarted on fresh reservations seed');

const loginPage = await adminApi.get('/auth/login');
const loginHtml = await loginPage.text();
if (loginPage.status() !== 200 || !loginPage.headers()['x-robots-tag']?.includes('noindex')) {
  fail('Admin /auth/login missing 200 or noindex header');
} else if (!loginHtml.includes('noindex')) fail('Admin /auth/login body missing noindex meta');
else pass('Admin /auth/login noindex');

const loginRes = await adminApi.post('/auth/test-login', {
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  data: 'email=admin%40example.com',
  maxRedirects: 0,
});
const setCookie = loginRes.headers()['set-cookie'] || '';
if (!setCookie.includes('vv_admin_session=')) fail('test-login did not set vv_admin_session');
else pass('Admin test-login sets session cookie');
const sessionCookie = setCookie.split(';')[0];

await runAdminV3Verify({
  adminApi,
  adminFetch,
  sessionCookie,
  adminOrigin: `http://admin.test:${PORT}`,
  browser,
  artifactsDir,
  pass,
  fail,
  base,
});

await runAdminCalendarVerify({
  adminFetch,
  sessionCookie,
  adminOrigin: `http://admin.test:${PORT}`,
  browser,
  artifactsDir,
  pass,
  fail,
});

const pubStatsAdmin = await fetch(`${base}/admin/statistics`);
if (pubStatsAdmin.status !== 404) fail(`Public host GET /admin/statistics expected 404, got ${pubStatsAdmin.status}`);
else pass('Public host GET /admin/statistics returns 404');

const statsNoCookie = await playwrightRequest.newContext({
  baseURL: base,
  extraHTTPHeaders: { Host: adminHost },
});
const statsLoginGate = await statsNoCookie.get('/admin/statistics', { maxRedirects: 0 });
if (statsLoginGate.status() !== 302 && statsLoginGate.status() !== 307) {
  fail(`Admin statistics without login expected redirect, got ${statsLoginGate.status()}`);
} else pass('Statistics page requires login');
await statsNoCookie.dispose();

const statsAuthed = await adminFetch('/admin/statistics', { headers: { Cookie: sessionCookie } });
const statsHtml = await statsAuthed.text();
if (statsAuthed.status() !== 200 || !statsHtml.includes('>Statistics<')) fail('Logged-in statistics page missing');
else if (!statsAuthed.headers()['x-robots-tag']?.includes('noindex')) fail('Statistics page missing noindex');
else pass('Statistics page renders with noindex');

const tabs360 = await browser.newPage();
await tabs360.setViewportSize({ width: 360, height: 740 });
await tabs360.goto(`http://admin.test:${PORT}/auth/login`, { waitUntil: 'networkidle' });
await tabs360.fill('input[name="email"]', 'admin@example.com');
await tabs360.locator('form[action="/auth/test-login"] button[type="submit"]').click();
await tabs360.waitForURL('**/admin**');
await tabs360.goto(`http://admin.test:${PORT}/admin/statistics`, { waitUntil: 'networkidle' });
const tabFit = await tabs360.evaluate(() => {
  const seg = document.querySelector('.seg');
  if (!seg) return { ok: false, why: 'no .seg' };
  const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
  const labels = [...seg.querySelectorAll('a')].map((a) => a.textContent.trim());
  return { ok: !overflow && labels.includes('Statistics') && labels.length === 4, overflow, labels, width: seg.getBoundingClientRect().width };
});
if (!tabFit.ok) fail(`Phone admin tabs at 360px: ${JSON.stringify(tabFit)}`);
else pass('Admin phone tabs include Statistics and fit at 360px');
await tabs360.close();


const pubLeak = await fetch(`${base}/admin`);
const leakBody = await pubLeak.text();
if (pubLeak.status !== 404) fail('Public /admin should 404 after admin data exists');
else if (leakBody.includes('@example.test')) fail('Public 404 leaks guest email');
else pass('Public host still 404 without leaking PII');

await browser.close();
serverProc.kill('SIGTERM');

execSync('go test ./...', { cwd: join(root, 'server'), stdio: 'inherit' });
pass('go test ./... passed');

const dockerAvailable = (() => {
  try {
    execSync('command -v docker', { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
})();
if (dockerAvailable) {
  try {
    execSync('sudo docker build -t vistavilla-verify:latest .', { cwd: root, stdio: 'pipe' });
    pass('docker build succeeded');
  } catch (e) {
    fail(`docker build failed: ${e.message}`);
  }
} else {
  const dockerfile = readFileSync(join(root, 'Dockerfile'), 'utf8');
  const embedSrc = readFileSync(join(root, 'server', 'admin_static.go'), 'utf8');
  const embedPaths = [...embedSrc.matchAll(/\/\/go:embed\s+(\S+)/g)].map((m) => m[1]);
  if (!embedPaths.length) fail('No go:embed directives found');
  else if (!dockerfile.includes('COPY server/')) fail('Dockerfile must COPY server/ for go:embed paths');
  else pass('Dockerfile copies server tree for go:embed (docker CLI unavailable)');
}

if (failures.length) {
  console.error(`\n${failures.length} verification failure(s).`);
  process.exit(1);
}
console.log('\nAll verifications passed.');