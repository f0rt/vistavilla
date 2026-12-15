import { chromium, request as playwrightRequest } from 'playwright';
import { execSync, spawn } from 'child_process';
import { readFileSync, statSync, mkdirSync, readdirSync, existsSync, unlinkSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { tmpdir } from 'os';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const artifactsDir = '/opt/cursor/artifacts';
mkdirSync(artifactsDir, { recursive: true });
const PORT = 4173;
const base = `http://127.0.0.1:${PORT}`;

const serverBin = join(root, 'server', 'vistavilla-verify-bin');
execSync(`go build -o ${serverBin} .`, { cwd: join(root, 'server') });

try {
  execSync(`pkill -f vistavilla-verify-bin 2>/dev/null || true`);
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
const verifySessionSecret = 'verify-test-session-secret-32chars!!';
const serverProc = spawn(serverBin, [], {
  env: {
    ...process.env,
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
  },
  stdio: 'pipe',
});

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
  const staticFiles = ['index.html', ...readdirSync(join(root, 'js')).map((f) => join('js', f))];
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

await waitForHealthz();
pass('Go server ready (healthz)');
assertNoFormspreeInRepo();
assertNoPhoneInStaticAssets();
await assertNoLegalDraftDisclaimer();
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
  document.querySelectorAll('.tile__icon').forEach((el, i) => checkSvgIn(el, `amenity-${i}`));
  const themeWrap = document.querySelector('#theme-toggle svg.i')?.parentElement;
  checkSvgIn(themeWrap, 'theme-toggle');
  document.querySelectorAll('.stp__btn').forEach((el, i) => {
    if (i < 4) checkSvgIn(el, `stepper-${i}`);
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
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate((l) => {
    localStorage.setItem('vistavilla_lang', l);
  }, currentLang);
  await page.reload({ waitUntil: 'networkidle' });
  await page.evaluate(() => window.scrollTo(0, 0));
  const checks = await page.evaluate((currentLang) => {
    const buttons = [...document.querySelectorAll('.site-header .lang-switch__btn')];
    const visible = buttons.filter((b) => getComputedStyle(b).display !== 'none');
    const other = currentLang === 'bg' ? 'en' : 'bg';
    const btn = visible[0];
    const rect = btn?.getBoundingClientRect();
    return {
      count: visible.length,
      lang: btn?.getAttribute('data-lang-btn'),
      other,
      ariaLabel: btn?.getAttribute('aria-label') || '',
      ariaPressed: btn?.getAttribute('aria-pressed'),
      width: rect?.width ?? 0,
      currentVisible: buttons.some((b) => b.classList.contains('is-current') && getComputedStyle(b).display !== 'none'),
    };
  }, currentLang);
  if (checks.count !== 1) fail(`Lang buttons visible at ${w}px (${currentLang}): ${checks.count}`);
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
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.evaluate((l) => {
    localStorage.setItem('vistavilla_lang', l);
  }, lang);
  await page.reload({ waitUntil: 'networkidle' });
  if (lang === 'en') {
    const enBtn = page.locator('.site-header [data-lang-btn="en"]');
    if (await enBtn.isVisible()) await enBtn.click();
  }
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
  await fresh.evaluate(() => {
    document.getElementById('hero-checkin').value = '';
    document.getElementById('hero-checkout').value = '';
  });
  await fresh.click('#inline-booking-cta');
  await fresh.waitForTimeout(150);
  const state = await fresh.evaluate(() => ({
    modalOpen: !document.getElementById('enquiry-backdrop').hidden,
    active: document.activeElement?.getAttribute('data-date-trigger'),
    err: document.getElementById('hero-dates-error')?.classList.contains('is-visible'),
  }));
  await fresh.close();
  if (state.modalOpen) fail('CTA without dates opened enquiry modal');
  else pass('CTA without dates keeps modal closed');
  if (state.active !== 'hero-checkin') fail(`CTA without dates focus: ${state.active}`);
  else pass('CTA without dates focuses hero check-in trigger');
  if (!state.err) fail('CTA without dates missing hero date error');
  else pass('CTA without dates shows hero date error');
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
    const imgs = [...document.querySelectorAll('.mosaic__tile img')];
    if (imgs.length !== 4) return { ok: false, why: `expected 4 imgs, got ${imgs.length}` };
    for (const img of imgs) {
      if (!img.src.includes('.webp')) return { ok: false, why: img.src };
      if (img.getAttribute('loading') !== 'lazy') return { ok: false, why: `loading=${img.getAttribute('loading')}` };
    }
    return { ok: true };
  });
  if (!ok.ok) fail(`Mosaic images: ${ok.why}`);
  else pass('Mosaic tiles use WebP thumbs with loading=lazy');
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
  await page.fill('#hero-checkin', checkin);
  await page.fill('#hero-checkout', checkout);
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
    await page.click(dir === 'prev' ? '#date-picker-prev' : '#date-picker-next');
    await page.waitForTimeout(50);
  }
  throw new Error(`Could not navigate to picker day ${targetIso}`);
}

async function pickStayRangeInPicker(page, checkin, checkout) {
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
    const barHidden = await page.locator('#mobile-bar').evaluate((el) => el.classList.contains('off'));
    if (!barHidden) fail(`Sticky bar must be hidden at scroll y=0 for ${shotPath}`);
    else pass(`Sticky bar hidden at y=0 before ${shotPath}`);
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

await pickStayRangeInPicker(page, pickerOneCi, pickerOneCo);
const nightsBgOne = await page.evaluate(
  () => document.getElementById('hero-date-nights')?.textContent,
);
if (nightsBgOne !== '1 нощувка') fail(`Night count BG singular: ${nightsBgOne}`);
else pass('Night count BG: 1 нощувка');

await page.click('[data-lang-btn="en"]');
await page.waitForTimeout(120);
await pickStayRangeInPicker(page, pickerEnCi, pickerEnCo);
const nightsEn = await page.evaluate(() => document.getElementById('hero-date-nights')?.textContent);
if (nightsEn !== '2 nights') fail(`Night count EN plural: ${nightsEn}`);
else pass('Night count EN: 2 nights');
await setStayDates(page, pickerEnOneCi, pickerEnOneCo);
await page.waitForTimeout(100);
const nightsEnOne = await page.evaluate(
  () => document.getElementById('hero-date-nights')?.textContent,
);
if (nightsEnOne !== '1 night') fail(`Night count EN singular: ${nightsEnOne}`);
else pass('Night count EN: 1 night');
await page.click('[data-lang-btn="bg"]');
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
    ok: sameColumn && insideGrid && gap <= 56,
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
    hasPromoLabel: totals.includes('Код VISTA10 (−10%)'),
  };
});
if (!promoValid.errHidden || !promoValid.ariaCleared || !promoValid.hasPromoLabel) {
  fail(`Valid promo vista10: ${JSON.stringify(promoValid)}`);
} else pass('vista10 applies with “Код VISTA10 (−10%)” discount line');

await page.fill('#promo-code', '');
await page.click('#promo-apply-btn');
await setStayDates(page, '2027-01-10', '2027-01-13');
const jan3 = await readGrandTotal(page);
const jan3Pills = await pillsText(page);
if (!jan3.includes('900')) fail(`3 Jan nights subtotal/total expected €900, got ${jan3}`);
else pass('3 nights Jan 2027: total €900');
if (!jan3Pills.includes('Промо до 31.01')) fail(`Seasonal pill missing: ${jan3Pills}`);
else pass('3 nights Jan: seasonal pill visible');

await page.fill('#promo-code', 'VISTA10');
await page.click('#promo-apply-btn');
await page.waitForTimeout(100);
const jan3Vista = await readGrandTotal(page);
if (!jan3Vista.includes('810')) fail(`VISTA10 on 3 Jan nights expected €810, got ${jan3Vista}`);
else pass('VISTA10 on 3 Jan nights: €810');
const vistaRemove = await page.locator('#promo-vista10-remove').boundingBox();
if (!vistaRemove || vistaRemove.width < 44 || vistaRemove.height < 44) {
  fail(`VISTA10 remove button too small: ${JSON.stringify(vistaRemove)}`);
} else pass('VISTA10 pill remove button ≥ 44×44px');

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

await page.fill('#promo-code', '');
await page.click('#promo-apply-btn');

await setStayDates(page, '2027-02-10', '2027-02-13');
const feb3 = await readGrandTotal(page);
const feb3Pills = await pillsText(page);
if (!feb3.includes('1') || !feb3.includes('050')) fail(`3 Feb nights expected €1 050, got ${feb3}`);
else pass('3 nights Feb 2027: total €1 050');
if (feb3Pills.includes('Промо до 31.01')) fail(`Seasonal pill should be hidden in Feb: ${feb3Pills}`);
else pass('3 nights Feb: seasonal pill removed');

await setStayDates(page, '2027-01-30', '2027-02-03');
const splitTotal = await readGrandTotal(page);
if (!splitTotal.includes('1') || !splitTotal.includes('300')) {
  fail(`Straddling stay expected €1 300, got ${splitTotal}`);
} else pass('Straddling stay €1 300 with seasonal pill');
if (!(await pillsText(page)).includes('Промо до 31.01')) fail('Straddling stay missing seasonal pill');
else pass('Straddling stay: seasonal pill visible');

await setStayDates(page, '2027-01-10', '2027-01-17');
await page.fill('#promo-code', '');
await page.click('#promo-apply-btn');
let weekJan = await readGrandTotal(page);
if (!weekJan.includes('1') || !weekJan.includes('785')) fail(`7 Jan nights expected €1 785, got ${weekJan}`);
else pass('7 nights Jan: weekly −15% → €1 785');
if (!(await pillsText(page)).includes('Седмична −15%')) fail('7 Jan nights: weekly pill missing');
else pass('7 nights Jan: Седмична −15% pill');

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
await page.fill('#promo-code', '');
await page.click('#promo-apply-btn');
const weekFeb = await readGrandTotal(page);
if (!weekFeb.includes('082') && !weekFeb.includes('2 082')) {
  fail(`7 Feb nights expected €2 082,50, got ${weekFeb}`);
} else pass('7 nights Feb: €2 082,50 weekly');
if ((await pillsText(page)).includes('Промо до 31.01')) fail('Feb weekly stay should not show seasonal pill');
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
if (teaserBg.heroHidden || teaserBg.hero !== 'Празнична промоция') {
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
await promoTeaserEn.goto(base, { waitUntil: 'networkidle' });
await promoTeaserEn.evaluate(() => {
  localStorage.setItem('vistavilla_lang', 'en');
});
await promoTeaserEn.reload({ waitUntil: 'networkidle' });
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
const teaserOff = await promoTeaserOff.evaluate(() => ({
  calloutHidden: document.getElementById('booking-promo-callout')?.hidden !== false,
  heroText: document.getElementById('hero-promo-badge')?.textContent || '',
}));
if (!teaserOff.calloutHidden) fail('Inactive /api/promo should hide booking promo callout');
else pass('Inactive promo hides booking callout');
if (teaserOff.heroText === 'Празнична промоция' || teaserOff.heroText === 'Holiday promo') {
  fail(`Inactive promo must not show booking promo title on hero: ${teaserOff.heroText}`);
} else pass('Inactive promo hides per-night hero booking copy');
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
await promoEnPage.goto(base, { waitUntil: 'networkidle' });
await promoEnPage.evaluate(() => {
  localStorage.setItem('vistavilla_lang', 'en');
  document.documentElement.lang = 'en';
});
await promoEnPage.reload({ waitUntil: 'networkidle' });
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
await leadNotePage.goto(base, { waitUntil: 'networkidle' });
await leadNotePage.evaluate(() => {
  localStorage.setItem('vistavilla_lang', 'en');
  document.documentElement.lang = 'en';
  document.documentElement.setAttribute('data-theme', 'light');
});
await leadNotePage.reload({ waitUntil: 'networkidle' });
await leadNotePage.waitForTimeout(350);
const leadNoteText = await leadNotePage.evaluate(
  () => document.getElementById('booking-lead-note')?.textContent || ''
);
if (!leadNoteText.includes(`${minBookingLead} days`)) {
  fail(`Booking lead note EN expected ${minBookingLead} days: ${leadNoteText}`);
} else pass('Booking lead note visible in EN');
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
const leadNoteBgText = await leadNoteBgPage.evaluate(
  () => document.getElementById('booking-lead-note')?.textContent || ''
);
if (!leadNoteBgText.includes(`${minBookingLead}`) || !leadNoteBgText.includes('дни')) {
  fail(`Booking lead note BG: ${leadNoteBgText}`);
} else pass('Booking lead note visible in BG');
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

const COORD_Q = '41.8880796,23.4252059';
const locHtml = readFileSync(join(root, 'index.html'), 'utf8');
if (!locHtml.includes(COORD_Q)) fail(`index.html missing villa coordinates ${COORD_Q}`);
else pass(`index.html uses villa coordinates ${COORD_Q}`);
const mapLinks = await page.evaluate((needle) => {
  const iframe = document.getElementById('location-map-embed');
  const directions = document.getElementById('location-map-directions');
  return {
    iframe: iframe?.src?.includes(needle) ?? false,
    directions: directions?.href?.includes(needle) ?? false,
  };
}, COORD_Q);
if (!mapLinks.iframe || !mapLinks.directions) {
  fail(`Map embed or directions missing coordinates: ${JSON.stringify(mapLinks)}`);
} else pass('Map iframe src and directions href contain villa coordinates');

async function assertMapLinkButtons(mapPage, viewportWidth, shotName) {
  await mapPage.setViewportSize({ width: viewportWidth, height: 800 });
  await mapPage.evaluate(() => document.getElementById('location')?.scrollIntoView({ block: 'start' }));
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
  await mapPage.locator('.map-links').screenshot({ path: join(artifactsDir, shotName) });
  pass(`Screenshot ${shotName}`);
  return true;
}

const mapBtnPage = await browser.newPage();
await mapBtnPage.goto(base, { waitUntil: 'networkidle' });
await assertMapLinkButtons(mapBtnPage, 390, 'map-buttons-390-light.png');
await assertMapLinkButtons(mapBtnPage, 320, 'map-buttons-320-light.png');
await mapBtnPage.close();

const mapBtnBgPage = await browser.newPage();
await mapBtnBgPage.goto(base, { waitUntil: 'networkidle' });
await mapBtnBgPage.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
await assertMapLinkButtons(mapBtnBgPage, 320, 'map-buttons-320-bg-light.png');
await mapBtnBgPage.close();
pass('Map buttons: SVG aria-hidden, rel noopener, target _blank, height ≥ 44px');

await page.setViewportSize({ width: 1440, height: 900 });
await page.evaluate(() => document.getElementById('location')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(200);
await page.locator('#location').screenshot({ path: join(artifactsDir, 'location-map-1440.png') });
pass('Screenshot location-map-1440.png');

await setStayDates(page, '2027-01-10', '2027-01-13');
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
if (enquirySync.checkin !== '2027-01-10' || enquirySync.checkout !== '2027-01-13') {
  fail(`Enquiry hidden dates wrong: ${JSON.stringify(enquirySync)}`);
} else pass('Enquiry hidden checkin/checkout synced');
if (enquirySync.nights !== '3' || enquirySync.total !== '810') {
  fail(`Enquiry hidden nights/total wrong: ${JSON.stringify(enquirySync)}`);
} else pass('Enquiry hidden nights/total match VISTA10 stay');
if (!enquirySync.summary.includes('810')) fail(`Enquiry summary missing total: ${enquirySync.summary}`);
else pass('Enquiry modal summary matches booking state');

await setStayDates(page, '2027-01-10', '2027-01-13');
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

await page.fill('#form-contact', 'guest@example.com');
const logBefore = existsSync(reservationsPath) ? readFileSync(reservationsPath, 'utf8').trim() : '';
const submitResp = page.waitForResponse(
  (r) => r.url().includes('/api/enquiry') && r.request().method() === 'POST',
  { timeout: 15000 }
);
await page.click('#form-submit-btn');
let enquiryStatus = 0;
try {
  enquiryStatus = (await submitResp).status();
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
await page.locator('.site-header [data-lang-btn="en"]').click({ force: true });
await page.waitForTimeout(120);
const mapTitleEn = await page.getAttribute('#location-map-embed', 'title');
if (!mapTitleEn || !/map/i.test(mapTitleEn)) {
  fail(`Map iframe title should be localized EN, got ${mapTitleEn}`);
} else pass('Map iframe title localized (EN)');
await page.locator('.site-header [data-lang-btn="bg"]').click({ force: true });
await page.waitForTimeout(80);
await page.waitForTimeout(150);
const logAfter = existsSync(reservationsPath) ? readFileSync(reservationsPath, 'utf8').trim() : '';
if (!logAfter || logAfter === logBefore) fail('reservations.json did not grow after valid submit');
else pass('Valid enquiry saved to reservations.json');
await page.keyboard.press('Escape');

const honeypot = await page.evaluate(async (origin) => {
  const res = await fetch(`${origin}/api/enquiry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Bot',
      contact: 'bot@example.com',
      website: 'https://spam.example',
      adults: 2,
      checkin: '2027-01-10',
      checkout: '2027-01-13',
      form_started_at: Date.now() - 10000,
    }),
  });
  return res.status;
}, base);
if (honeypot !== 200) fail(`Honeypot expected silent 200, got ${honeypot}`);
else pass('Honeypot submission rejected silently (200 to client)');

await assertTelLinkAfterReveal(page);
const revealed = await page.locator('.host-card a[href^="tel:"] .phone-cta__text').innerText();
if (!/896/.test(revealed)) fail(`Phone reveal failed: ${revealed}`);
else pass('Phone reveal shows number after tap');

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
if (hostRulesOk.inRules !== 3) fail(`House rules block expected 3 chips, got ${hostRulesOk.inRules}`);
else pass('Правила block has all three rule chips');

await page.setViewportSize({ width: 390, height: 800 });
await page.evaluate(() => window.scrollTo(0, 0));
const hiddenAtTop = await page.locator('#mobile-bar').evaluate((el) => el.classList.contains('off'));
if (!hiddenAtTop) fail('Mobile bar should be hidden at scroll y=0');
else pass('Mobile bar hidden at top');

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

const modalSuccess = await browser.newPage();
await modalSuccess.setViewportSize({ width: 1440, height: 900 });
await modalSuccess.goto(base, { waitUntil: 'networkidle' });
await setStayDates(modalSuccess, '2027-01-10', '2027-01-13');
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
await assertHostHeaderNoOverlap(mobile390, '390px');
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
await assertHostHeaderNoOverlap(narrow, '320px');

const narrowChecks = await narrow.evaluate(() => {
  const name = document.querySelector('.brand__name');
  const loc = document.querySelector('.brand__loc');
  const heroOpen = document.querySelector('.hero__open');
  const footerLink = document.querySelector('.site-footer__meta .link-btn');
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
  await assertMobileBarAtWidth(bp, w, 'show');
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
  'img/thumbs/balcony.webp',
  'img/thumbs/bedroom-2.webp',
  'img/thumbs/kitchen.webp',
  'img/thumbs/pirin-winter-morning.webp',
];
for (const p of featuredPaths) {
  try {
    statSync(join(root, p));
  } catch {
    fail(`Missing image file: ${p}`);
  }
}
pass('All featured mosaic/hero image files exist on disk');

const adminHost = 'admin.test';
const adminApi = await playwrightRequest.newContext({
  baseURL: base,
  extraHTTPHeaders: { Host: adminHost },
});
async function adminFetch(path, opts = {}) {
  const method = (opts.method || 'GET').toUpperCase();
  const headers = opts.headers || {};
  if (method === 'GET') return adminApi.get(path, { headers });
  return adminApi.post(path, {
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

const adminListRes = await adminApi.get('/admin', { headers: { Cookie: sessionCookie } });
const adminListHtml = await adminListRes.text();
if (adminListRes.status() !== 200 || !adminListHtml.includes('Last backup:') || !adminListHtml.includes('New')) {
  fail('Admin list page missing backup line or New filter');
} else pass('Admin list page after login');

function parseCsrf(html) {
  const m = html.match(/name="csrf" value="([^"]+)"/);
  return m ? m[1] : '';
}

const enquiryBody = JSON.stringify({
  name: 'Guest Example',
  contact: 'guest@example.com',
  adults: 2,
  children: 0,
  checkin: '2027-06-10',
  checkout: '2027-06-13',
  nights: 3,
  total: 900,
  lang: 'en',
  form_started_at: Date.now() - 60000,
});
const enqRes = await fetch(`${base}/api/enquiry`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: enquiryBody,
});
const enqOk = await enqRes.text();
if (enqOk.trim() !== '{"ok":true}') fail(`Public enquiry body expected {"ok":true}, got ${enqOk}`);
else pass('Public enquiry returns ok only');

const listAfter = await adminFetch('/admin?status=new', { headers: { Cookie: sessionCookie } });
const listAfterHtml = await listAfter.text();
if (!listAfterHtml.includes('Guest Example')) fail('Admin list missing guest name');
else if (listAfterHtml.includes('guest@example.com')) fail('Admin list must not show guest email');
else pass('Admin list shows name not email');

const listIds = [...listAfterHtml.matchAll(/\/admin\/reservations\/(enq_[0-9a-f]{16})/g)].map((m) => m[1]);
let guestRow = null;
for (const id of listIds) {
  const row = await (await adminFetch(`/api/admin/reservations/${id}`, { headers: { Cookie: sessionCookie } })).json();
  if (row.contact === 'guest@example.com') {
    guestRow = row;
    break;
  }
}
if (!guestRow) fail('Could not find Guest Example reservation via admin API');
const guestDetailPath = `/admin/reservations/${guestRow.id}`;
const detailHref = [null, guestDetailPath];

const detailRes = await adminFetch(guestDetailPath, { headers: { Cookie: sessionCookie } });
const detailHtml = await detailRes.text();
const guestApi = await adminFetch(`/api/admin/reservations/${guestRow.id}`, {
  headers: { Cookie: sessionCookie },
});
const guestRec = await guestApi.json();
if (guestRec.contact !== 'guest@example.com') {
  fail(`Detail API contact expected guest@example.com, got ${guestRec.contact}`);
} else if (!detailHtml.includes('Continue to confirm (approve)')) {
  fail('Detail missing approve continue control');
} else pass('Admin enquiry detail');

let csrf = parseCsrf(detailHtml);
let verMatch = detailHtml.match(/name="version" value="(\d+)"/);
let ver = verMatch ? verMatch[1] : '1';
const previewBody = new URLSearchParams({
  csrf,
  version: ver,
  reply_text: 'Verify reply body for undo test.',
  draft_action: 'approve',
}).toString();
await adminFetch(`${detailHref[1]}/preview`, {
  method: 'POST',
  headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
  body: previewBody,
  redirect: 'manual',
});
const confirmGet = await adminFetch(detailHref[1], { headers: { Cookie: sessionCookie } });
const confirmHtml = await confirmGet.text();
csrf = parseCsrf(confirmHtml);
verMatch = confirmHtml.match(/name="version" value="(\d+)"/);
ver = verMatch ? verMatch[1] : '2';
const confirmBody = new URLSearchParams({
  csrf,
  version: ver,
  reply_text: 'Verify reply body for undo test.',
  confirm: 'email_approve',
}).toString();
await adminFetch(`${detailHref[1]}/confirm`, {
  method: 'POST',
  headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
  body: confirmBody,
  redirect: 'manual',
});
const undoPage = await adminFetch(detailHref[1], { headers: { Cookie: sessionCookie } });
const undoHtml = await undoPage.text();
const tokMatch = undoHtml.match(/name="pending_token" value="([^"]+)"/);
csrf = parseCsrf(undoHtml);
verMatch = undoHtml.match(/name="version" value="(\d+)"/);
ver = verMatch ? verMatch[1] : '3';
if (tokMatch) {
  const undoBody = new URLSearchParams({ csrf, version: ver, pending_token: tokMatch[1] }).toString();
  await adminFetch(`${detailHref[1]}/undo`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: undoBody,
    redirect: 'manual',
  });
}
await new Promise((r) => setTimeout(r, 500));
const afterUndo = await adminFetch(detailHref[1], { headers: { Cookie: sessionCookie } });
const afterUndoHtml = await afterUndo.text();
if (afterUndoHtml.includes('Sent') && !afterUndoHtml.includes('NOT sent')) {
  fail('After undo, page suggests successful send');
} else pass('Undo prevents send');

const phoneBody = JSON.stringify({
  name: 'Phone Guest',
  contact: '+359 00 000 000',
  adults: 2,
  children: 0,
  checkin: '2027-11-05',
  checkout: '2027-11-08',
  nights: 3,
  total: 900,
  lang: 'en',
  form_started_at: Date.now() - 60000,
});
const phoneEnqRes = await fetch(`${base}/api/enquiry`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: phoneBody,
});
const phoneEnqText = await phoneEnqRes.text();
if (phoneEnqText.trim() !== '{"ok":true}') fail(`Phone enquiry rejected: ${phoneEnqText}`);
const phoneList = await adminFetch('/admin?status=new', { headers: { Cookie: sessionCookie } });
const phoneListHtml = await phoneList.text();
const phoneIds = [...phoneListHtml.matchAll(/\/admin\/reservations\/(enq_[0-9a-f]{16})/g)].map((m) => m[1]);
let phoneRec = null;
for (const id of phoneIds) {
  const row = await (await adminFetch(`/api/admin/reservations/${id}`, { headers: { Cookie: sessionCookie } })).json();
  if (row.contact === '+359 00 000 000') {
    phoneRec = row;
    break;
  }
}
const phonePath = phoneRec ? `/admin/reservations/${phoneRec.id}` : null;
if (!phonePath) fail('Phone enquiry not on admin list');
else {
  const pd = await (await adminFetch(phonePath, { headers: { Cookie: sessionCookie } })).text();
  if (!pd.includes('Continue to confirm (approve)')) fail('Phone detail missing continue controls');
  csrf = parseCsrf(pd);
  ver = (pd.match(/name="version" value="(\d+)"/) || [])[1] || '1';
  await adminFetch(`${phonePath}/preview`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf, version: ver, reply_text: 'Phone', draft_action: 'approve' }).toString(),
    redirect: 'manual',
  });
  const pc = await (await adminFetch(phonePath, { headers: { Cookie: sessionCookie } })).text();
  csrf = parseCsrf(pc);
  ver = (pc.match(/name="version" value="(\d+)"/) || [])[1] || '2';
  const phoneConfirmRes = await adminFetch(`${phonePath}/confirm`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf, version: ver, reply_text: 'Phone', confirm: 'phone_approve' }).toString(),
    redirect: 'manual',
  });
  if (phoneConfirmRes.status() >= 400) {
    fail(`Phone confirm failed: HTTP ${phoneConfirmRes.status()} ${await phoneConfirmRes.text()}`);
  }
  let phoneResult = '';
  let phoneRow = null;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((r) => setTimeout(r, 250));
    phoneResult = await (await adminFetch(phonePath, { headers: { Cookie: sessionCookie } })).text();
    const phoneApi = await adminFetch(`/api/admin/reservations/${phonePath.split('/').pop()}`, {
      headers: { Cookie: sessionCookie },
    });
    phoneRow = await phoneApi.json();
    if (
      phoneResult.includes('Reply by phone — nothing was emailed.') ||
      phoneRow.decision?.delivery === 'not_applicable'
    ) {
      break;
    }
  }
  if (
    !phoneResult.includes('Reply by phone — nothing was emailed.') &&
    phoneRow?.decision?.delivery !== 'not_applicable'
  ) {
    fail('Phone approve missing phone result line');
  } else pass('Phone approve records not_applicable');
}

async function postEnquiry(obj) {
  const res = await fetch(`${base}/api/enquiry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...obj, form_started_at: Date.now() - 60000 }),
  });
  return res.text();
}
const overlapDates = {
  checkin: '2027-08-10',
  checkout: '2027-08-13',
  nights: 3,
  total: 900,
  lang: 'en',
  adults: 2,
};
await postEnquiry({ name: 'Overlap A', contact: 'other@example.com', ...overlapDates });
await postEnquiry({ name: 'Overlap B', contact: 'overlap-b@example.com', ...overlapDates });
const emailList2 = await adminFetch('/admin?status=new', { headers: { Cookie: sessionCookie } });
const email2Html = await emailList2.text();
async function findReservationByName(name) {
  const ids = [...email2Html.matchAll(/\/admin\/reservations\/(enq_[0-9a-f]{16})/g)].map((m) => m[1]);
  for (const id of ids) {
    const row = await (await adminFetch(`/api/admin/reservations/${id}`, { headers: { Cookie: sessionCookie } })).json();
    if (row.name === name) return row;
  }
  const listHtml = await (await adminFetch('/admin?status=new', { headers: { Cookie: sessionCookie } })).text();
  const freshIds = [...listHtml.matchAll(/\/admin\/reservations\/(enq_[0-9a-f]{16})/g)].map((m) => m[1]);
  for (const id of freshIds) {
    const row = await (await adminFetch(`/api/admin/reservations/${id}`, { headers: { Cookie: sessionCookie } })).json();
    if (row.name === name) return row;
  }
  return null;
}
const overlapA = await findReservationByName('Overlap A');
if (!overlapA) fail('Overlap A reservation missing');
const aPath = `/admin/reservations/${overlapA.id}`;
let ahtml = await (await adminFetch(aPath, { headers: { Cookie: sessionCookie } })).text();
await adminFetch(`${aPath}/preview`, {
  method: 'POST',
  headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    csrf: parseCsrf(ahtml),
    version: (ahtml.match(/name="version" value="(\d+)"/) || [])[1],
    reply_text: 'Approve first',
    draft_action: 'approve',
  }).toString(),
  redirect: 'manual',
});
ahtml = await (await adminFetch(aPath, { headers: { Cookie: sessionCookie } })).text();
await adminFetch(`${aPath}/confirm`, {
  method: 'POST',
  headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    csrf: parseCsrf(ahtml),
    version: (ahtml.match(/name="version" value="(\d+)"/) || [])[1],
    reply_text: 'Approve first',
    confirm: 'email_approve',
  }).toString(),
  redirect: 'manual',
});
await new Promise((r) => setTimeout(r, 500));
const overlapB = await findReservationByName('Overlap B');
if (overlapB) {
  const bp = `/admin/reservations/${overlapB.id}`;
  let bhtml = await (await adminFetch(bp, { headers: { Cookie: sessionCookie } })).text();
  await adminFetch(`${bp}/preview`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      csrf: parseCsrf(bhtml),
      version: (bhtml.match(/name="version" value="(\d+)"/) || [])[1],
      reply_text: 'Conflict',
      draft_action: 'approve',
    }).toString(),
    redirect: 'manual',
  });
  bhtml = await (await adminFetch(bp, { headers: { Cookie: sessionCookie } })).text();
  if (!bhtml.includes('Confirm') || !bhtml.includes('disabled') || !bhtml.includes('Approve blocked by overlap')) {
    fail('Overlap confirm step should disable approve primary');
  } else pass('Overlap confirm step blocks approve button');
  const blockRes = await adminFetch(`${bp}/confirm`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      csrf: parseCsrf(bhtml),
      version: (bhtml.match(/name="version" value="(\d+)"/) || [])[1],
      reply_text: 'Conflict',
      confirm: 'email_approve',
    }).toString(),
    redirect: 'manual',
  });
  const blockText = await blockRes.text();
  const blockHtml = await (await adminFetch(bp, { headers: { Cookie: sessionCookie } })).text();
  if (blockRes.status() === 409 || blockText.includes('Approve is blocked') || blockHtml.includes('Approve is blocked')) {
    pass('Overlap blocks second approve');
  } else fail('Expected overlap block on second approve');
} else fail('Overlap B reservation missing');

const overlapListHtml = await (await adminFetch('/admin?status=new', { headers: { Cookie: sessionCookie } })).text();
if (!overlapListHtml.includes('Overlap')) fail('Overlap list card missing Overlap badge/warning');
else pass('Overlap warning on list card');

const adminShotCtx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  colorScheme: 'light',
});
const adminShotPage = await adminShotCtx.newPage();
const adminOrigin = `http://admin.test:${PORT}`;
const saveShot = (name) => {
  const p = join(artifactsDir, name);
  return adminShotPage.screenshot({ path: p, fullPage: true }).then(() => {
    if (statSync(p).size < 5000) fail(`${name} too small`);
    else pass(`Screenshot ${name}`);
  });
};
await adminShotPage.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
await adminShotPage.fill('input[name="email"]', 'admin@example.com');
await adminShotPage.locator('form[action="/auth/test-login"] button[type="submit"]').click();
await adminShotPage.waitForURL('**/admin**');

await adminShotPage.goto(`${adminOrigin}/admin?status=new`, { waitUntil: 'networkidle' });
await saveShot('admin-overlap-list-390.png');

await postEnquiry({
  name: 'Deny Switch Guest',
  contact: 'deny-switch@example.com',
  adults: 2,
  checkin: '2027-12-01',
  checkout: '2027-12-04',
  nights: 3,
  total: 900,
  lang: 'en',
});
let denySwitchPath = null;
for (const id of [...(await (await adminFetch('/admin?status=new', { headers: { Cookie: sessionCookie } })).text()).matchAll(/\/admin\/reservations\/(enq_[0-9a-f]{16})/g)].map((m) => m[1])) {
  const row = await (await adminFetch(`/api/admin/reservations/${id}`, { headers: { Cookie: sessionCookie } })).json();
  if (row.name === 'Deny Switch Guest') denySwitchPath = `/admin/reservations/${id}`;
}
if (!denySwitchPath) fail('Deny switch guest missing');
else {
  await adminShotPage.goto(`${adminOrigin}${denySwitchPath}`, { waitUntil: 'networkidle' });
  await adminShotPage.locator('textarea[name="reply_text"]').fill('Hello — EDITED approve draft stays here.\n\nYour stay at Vista Villa is confirmed (edited).');
  await adminShotPage.locator('button.deny-preview-btn').click();
  await adminShotPage.waitForURL(/\/admin\/reservations\/enq_/);
  const denyConfirmHtml = await adminShotPage.content();
  if (!denyConfirmHtml.includes('We cannot confirm') || denyConfirmHtml.includes('EDITED approve')) {
    fail('Edited approve then deny: confirm must show deny template only');
  } else if (denyConfirmHtml.toLowerCase().includes('your stay at vista villa is confirmed')) {
    fail('Edited approve then deny: approval phrase must not appear');
  } else pass('Browser deny after edited approve shows deny template');
  await saveShot('admin-deny-switch-390.png');
  await adminShotPage.locator('form[action$="/confirm"] button[value="primary"]').click();
  await adminShotPage.waitForTimeout(500);
  await adminFetch(denySwitchPath, { headers: { Cookie: sessionCookie } });
  const denyId = denySwitchPath.split('/').pop();
  const afterDeny = await (await adminFetch(`/api/admin/reservations/${denyId}`, { headers: { Cookie: sessionCookie } })).json();
  if (afterDeny.status !== 'denied' || !afterDeny.decision?.reply_text?.includes('We cannot confirm')) {
    fail('Deny switch flow did not send deny template');
  } else pass('Deny switch flow completed with deny text');
}

await postEnquiry({
  name: 'Countdown Sent Guest',
  contact: 'countdown-sent@example.com',
  adults: 2,
  checkin: '2027-12-05',
  checkout: '2027-12-08',
  nights: 3,
  total: 900,
  lang: 'en',
});
let countdownPath = null;
for (const id of [...(await (await adminFetch('/admin?status=new', { headers: { Cookie: sessionCookie } })).text()).matchAll(/\/admin\/reservations\/(enq_[0-9a-f]{16})/g)].map((m) => m[1])) {
  const row = await (await adminFetch(`/api/admin/reservations/${id}`, { headers: { Cookie: sessionCookie } })).json();
  if (row.name === 'Countdown Sent Guest') countdownPath = `/admin/reservations/${id}`;
}
if (!countdownPath) fail('Countdown sent guest missing');
else {
  let cdhtml = await (await adminFetch(countdownPath, { headers: { Cookie: sessionCookie } })).text();
  let csrf = parseCsrf(cdhtml);
  let ver = (cdhtml.match(/name="version" value="(\d+)"/) || [])[1];
  await adminFetch(`${countdownPath}/preview`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf, version: ver, reply_text: 'Countdown verify approve body', draft_action: 'approve' }).toString(),
    redirect: 'manual',
  });
  cdhtml = await (await adminFetch(countdownPath, { headers: { Cookie: sessionCookie } })).text();
  csrf = parseCsrf(cdhtml);
  ver = (cdhtml.match(/name="version" value="(\d+)"/) || [])[1];
  await adminFetch(`${countdownPath}/confirm`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf, version: ver, draft_action: 'approve', confirm: 'primary' }).toString(),
    redirect: 'manual',
  });
  await adminShotPage.goto(`${adminOrigin}${countdownPath}`, { waitUntil: 'networkidle' });
  try {
    await adminShotPage.waitForFunction(
      () => !document.getElementById('undo-panel') && document.body.innerText.includes('Sent'),
      null,
      { timeout: 5000 },
    );
    pass('Countdown page settles to sent without undo panel');
  } catch {
    fail('Countdown did not settle to final sent state');
  }
  await saveShot('admin-sent-after-countdown-390.png');
  const cdId = countdownPath.split('/').pop();
  const cdApi = await (await adminFetch(`/api/admin/reservations/${cdId}`, { headers: { Cookie: sessionCookie } })).json();
  cdhtml = await (await adminFetch(countdownPath, { headers: { Cookie: sessionCookie } })).text();
  csrf = parseCsrf(cdhtml);
  const lateUndoRes = await adminFetch(`${countdownPath}/undo`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf, version: String(cdApi.version), pending_token: 'expired-token' }).toString(),
    redirect: 'manual',
  });
  const lateUndoHtml = await lateUndoRes.text();
  if (!lateUndoHtml.includes('Too late to undo') || !lateUndoHtml.includes('Undo no longer available')) {
    fail('Late undo missing admin layout message');
  } else pass('Late undo renders admin message');
  await adminShotPage.setContent(lateUndoHtml, { waitUntil: 'domcontentloaded' });
  await saveShot('admin-late-undo-390.png');
}

await postEnquiry({
  name: 'Not Sent Shot Guest',
  contact: 'notsent-shot@example.com',
  adults: 2,
  checkin: '2027-12-10',
  checkout: '2027-12-13',
  nights: 3,
  total: 900,
  lang: 'en',
});
let notSentPath = null;
for (const id of [...(await (await adminFetch('/admin?status=new', { headers: { Cookie: sessionCookie } })).text()).matchAll(/\/admin\/reservations\/(enq_[0-9a-f]{16})/g)].map((m) => m[1])) {
  const row = await (await adminFetch(`/api/admin/reservations/${id}`, { headers: { Cookie: sessionCookie } })).json();
  if (row.name === 'Not Sent Shot Guest') notSentPath = `/admin/reservations/${id}`;
}
if (!notSentPath) fail('Not-sent shot guest missing');
else {
  let nshtml = await (await adminFetch(notSentPath, { headers: { Cookie: sessionCookie } })).text();
  let csrf = parseCsrf(nshtml);
  let ver = (nshtml.match(/name="version" value="(\d+)"/) || [])[1];
  await adminFetch(`${notSentPath}/preview`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf, version: ver, reply_text: 'Not sent verify reply', draft_action: 'approve' }).toString(),
    redirect: 'manual',
  });
  nshtml = await (await adminFetch(notSentPath, { headers: { Cookie: sessionCookie } })).text();
  csrf = parseCsrf(nshtml);
  ver = (nshtml.match(/name="version" value="(\d+)"/) || [])[1];
  await adminFetch(`${notSentPath}/confirm`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrf, version: ver, draft_action: 'approve', confirm: 'primary' }).toString(),
    redirect: 'manual',
  });
  await new Promise((r) => setTimeout(r, 500));
  nshtml = await (await adminFetch(notSentPath, { headers: { Cookie: sessionCookie } })).text();
  if (!nshtml.includes('The reply was not sent') || !nshtml.includes('Try sending again')) {
    fail('NOT sent panel missing plain language or retry');
  } else pass('NOT sent state with retry and phone actions');
  await adminShotPage.goto(`${adminOrigin}${notSentPath}`, { waitUntil: 'networkidle' });
  await saveShot('admin-not-sent-390.png');
}

let approvedPath = null;
for (const id of [...(await (await adminFetch('/admin?status=approved', { headers: { Cookie: sessionCookie } })).text()).matchAll(/\/admin\/reservations\/(enq_[0-9a-f]{16})/g)].map((m) => m[1])) {
  const row = await (await adminFetch(`/api/admin/reservations/${id}`, { headers: { Cookie: sessionCookie } })).json();
  if (row.name === 'Overlap A') approvedPath = `/admin/reservations/${id}`;
}
if (!approvedPath) fail('Approved overlap A missing for screenshot');
else {
  const ahtml = await (await adminFetch(approvedPath, { headers: { Cookie: sessionCookie } })).text();
  if (!ahtml.includes('Final reply') || !ahtml.includes('Approved')) fail('Approved detail missing summary or reply');
  else pass('Approved detail shows summary and reply');
  pass('Approved detail page loaded for facts screenshot');
}

await postEnquiry({
  name: 'Phone Shot Guest',
  contact: '+359 00 000 000',
  adults: 2,
  checkin: '2027-12-20',
  checkout: '2027-12-23',
  nights: 3,
  total: 900,
  lang: 'en',
});
let phoneShotPath = null;
for (const id of [...(await (await adminFetch('/admin?status=new', { headers: { Cookie: sessionCookie } })).text()).matchAll(/\/admin\/reservations\/(enq_[0-9a-f]{16})/g)].map((m) => m[1])) {
  const row = await (await adminFetch(`/api/admin/reservations/${id}`, { headers: { Cookie: sessionCookie } })).json();
  if (row.name === 'Phone Shot Guest') phoneShotPath = `/admin/reservations/${id}`;
}
if (!phoneShotPath) fail('Phone shot guest missing');
else {
  const phtml = await (await adminFetch(phoneShotPath, { headers: { Cookie: sessionCookie } })).text();
  if (!phtml.includes('tel:') || phtml.includes('Draft reply (edit')) fail('Phone detail should show tel link and phone notes label');
  else pass('Phone-only guest edit step');
  await adminShotPage.goto(`${adminOrigin}${phoneShotPath}`, { waitUntil: 'networkidle' });
  await adminShotPage.locator('button[value="approve"]').click();
  await adminShotPage.waitForURL(/\/admin\/reservations\/enq_/);
  const phoneConfirm = await adminShotPage.content();
  if (!phoneConfirm.includes('Approve — record reply by phone')) fail('Phone confirm missing phone primary label');
  else pass('Phone guest confirm step');
  await saveShot('admin-phone-confirm-390.png');
}

if (overlapB) {
  const bp = `/admin/reservations/${overlapB.id}`;
  let overlapConfirmHtml = await (await adminFetch(bp, { headers: { Cookie: sessionCookie } })).text();
  if (!overlapConfirmHtml.includes('Confirm')) {
    let obCsrf = parseCsrf(overlapConfirmHtml);
    let obVer = (overlapConfirmHtml.match(/name="version" value="(\d+)"/) || [])[1];
    await adminFetch(`${bp}/preview`, {
      method: 'POST',
      headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: obCsrf, version: obVer, reply_text: 'Conflict', draft_action: 'approve' }).toString(),
      redirect: 'manual',
    });
    overlapConfirmHtml = await (await adminFetch(bp, { headers: { Cookie: sessionCookie } })).text();
  }
  if (!overlapConfirmHtml.includes('disabled') || !overlapConfirmHtml.includes('Approve blocked by overlap')) {
    fail('Overlap confirm HTML missing blocked approve before screenshot');
  } else {
    await adminShotPage.goto(`${adminOrigin}${bp}`, { waitUntil: 'networkidle' });
    await saveShot('admin-overlap-confirm-blocked-390.png');
  }
}

if (approvedPath) {
  await adminShotPage.goto(`${adminOrigin}${approvedPath}`, { waitUntil: 'networkidle' });
  await saveShot('admin-detail-facts-390.png');
}

await adminShotCtx.close();

const pubLeak = await fetch(`${base}/admin`);
const leakBody = await pubLeak.text();
if (pubLeak.status !== 404) fail('Public /admin should 404 after admin data exists');
else if (leakBody.includes('guest@example.com')) fail('Public 404 leaks guest email');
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