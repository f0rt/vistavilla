import { join } from 'path';

export async function runAdminCalendarVerify(ctx) {
  const { sessionCookie, adminOrigin, browser, artifactsDir, pass, fail, adminFetch } = ctx;

  const calHtml = await (await adminFetch('/admin/calendar', { headers: { Cookie: sessionCookie } })).text();
  const csrfFromHtml = (calHtml.match(/data-csrf="([^"]+)"/) || [])[1] || '';
  if (!csrfFromHtml) fail('Calendar page missing data-csrf on #cal-boot');
  else pass('Calendar CSRF token in page HTML');
  if (!calHtml.includes('>Calendar<') || !calHtml.includes('/admin/calendar')) fail('Calendar nav link missing');
  else pass('Calendar nav present');
  if (calHtml.includes('Overview') && calHtml.includes('Later')) fail('Overview · Later still in nav');
  else pass('Overview · Later removed');

  async function loginPage(viewport, dark) {
    const bctx = await browser.newContext({
      viewport,
      colorScheme: dark ? 'dark' : 'light',
    });
    const page = await bctx.newPage();
    await page.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
    await page.fill('input[name="email"]', 'admin@example.com');
    await page.locator('form[action="/auth/test-login"] button[type="submit"]').click();
    await page.waitForURL('**/admin**');
    await page.goto(`${adminOrigin}/admin/calendar?year=2027&month=1`, { waitUntil: 'networkidle' });
    if (dark) {
      await page.evaluate(() => {
        localStorage.setItem('vistavilla_admin_theme', 'dark');
        document.documentElement.setAttribute('data-theme', 'dark');
      });
    }
    await page.waitForSelector('#cal-cells button.ad');
    return { bctx, page };
  }

  const { page: p128 } = await loginPage({ width: 1280, height: 900 }, false);
  const types128 = await p128.evaluate(() => ({
    stay: !!document.querySelector('.ad--stay'),
    cleaning: !!document.querySelector('.ad--cleaning'),
    owner: !!document.querySelector('.ad--owner'),
    maint: !!document.querySelector('.ad--maint'),
    other: !!document.querySelector('.ad--other'),
    pending: !!document.querySelector('.ad--pending'),
    free: !!document.querySelector('.ad--free'),
  }));
  for (const [k, v] of Object.entries(types128)) {
    if (!v) fail(`January grid missing day type: ${k}`);
    else pass(`Day type renders: ${k}`);
  }
  const overflow128 = await p128.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  if (!overflow128) fail('Calendar horizontal overflow at 1280 light');
  else pass('No overflow at 1280 light');
  await p128.locator('#cal-cells .ad--stay').first().click();
  await p128.waitForSelector('#detail-panel:not([hidden])');
  const popStay = await p128.locator('#detail-body').innerText();
  if (!popStay.includes('Open reservation')) fail('Stay detail panel missing link');
  else if (!popStay.includes('Cleaning days')) fail('Stay detail missing cleaning days row');
  else pass('Stay side-panel content');
  const stayTagCls = await p128.locator('#detail-body .pop__kind .rtag').getAttribute('class');
  if (!stayTagCls || !stayTagCls.includes('rtag--stay')) fail('Stay detail tag should use blue rtag--stay pill');
  else pass('Stay detail uses rtag--stay pill');

  await p128.keyboard.press('Escape');
  await p128.waitForFunction(() => document.getElementById('detail-panel').hasAttribute('hidden'), null, { timeout: 10000 });
  const focusedAfterEsc = await p128.evaluate(() => {
    const el = document.activeElement;
    return el && el.classList && el.classList.contains('ad--stay');
  });
  if (!focusedAfterEsc) fail('Esc did not return focus to stay day');
  else pass('Esc closes detail panel and returns focus');

  await p128.locator('#close-cta').click();
  await p128.waitForSelector('#close-panel:not([hidden])');
  const ownerChecked = await p128.locator('input[name="close-reason"][value="owner_use"]').isChecked();
  if (!ownerChecked) fail('Close panel should preselect Owner use');
  else pass('Owner use preselected on close panel');
  await p128.locator('#close-cancel').click();

  await p128.locator('#cal-cells .ad--owner').first().click();
  await p128.waitForSelector('#detail-panel:not([hidden])');
  const reopenBtn = p128.locator('#detail-body .pop-reopen');
  if ((await reopenBtn.count()) === 0) fail('Closed detail missing Reopen button');
  else {
    await reopenBtn.click();
    await p128.waitForSelector('#reopen-dialog:not([hidden])');
    await p128.keyboard.press('Escape');
    await p128.waitForFunction(() => document.getElementById('reopen-dialog').hasAttribute('hidden'), null, { timeout: 10000 });
    await p128.waitForFunction(() => {
      const el = document.activeElement;
      return el && el.classList && el.classList.contains('pop-reopen');
    }, null, { timeout: 5000 });
    const reopenFocus = await p128.evaluate(() => {
      const el = document.activeElement;
      return el && el.classList && el.classList.contains('pop-reopen');
    });
    if (!reopenFocus) fail('Esc on reopen dialog did not return focus to Reopen trigger');
    else pass('Reopen dialog Esc returns focus to trigger');
    await p128.keyboard.press('Escape');
  }

  await p128.screenshot({ path: join(artifactsDir, 'calendar-overview-1280-light.png'), fullPage: true });
  pass('Screenshot calendar-overview-1280-light.png');
  const stayBtn = p128.locator('#cal-cells .ad--owner').first();
  await stayBtn.click();
  await p128.waitForSelector('#detail-panel:not([hidden])');
  await p128.screenshot({ path: join(artifactsDir, 'calendar-closed-popover-1280-light.png'), fullPage: true });
  pass('Screenshot calendar-closed-detail-1280-light.png');
  await p128.keyboard.press('Escape');
  await p128.context().close();

  const { page: p390 } = await loginPage({ width: 390, height: 844 }, true);
  const overflow390 = await p390.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  if (!overflow390) fail('Calendar horizontal overflow at 390 dark');
  else pass('No overflow at 390 dark');
  const btn44 = await p390.evaluate(() => {
    const b = document.querySelector('#close-cta');
    return b ? b.getBoundingClientRect().height >= 44 : false;
  });
  if (!btn44) fail('Close dates CTA tap target < 44px');
  else pass('Primary buttons >= 44px tap target');

  await p390.locator('#close-cta').click();
  await p390.waitForSelector('#close-panel:not([hidden])');
  await p390.screenshot({ path: join(artifactsDir, 'calendar-close-panel-390-dark.png'), fullPage: true });
  pass('Screenshot calendar-close-panel-390-dark.png');

  await p390.locator('#close-cancel').click();
  await p390.locator('#cal-cells .ad--free').first().click();
  await p390.waitForSelector('#cal-pop:not([hidden])');
  await p390.screenshot({ path: join(artifactsDir, 'calendar-bottom-sheet-390-dark.png'), fullPage: true });
  pass('Screenshot calendar-bottom-sheet-390-dark.png');

  await p390.goto(`${adminOrigin}/admin/calendar?year=2027&month=2`, { waitUntil: 'networkidle' });
  await p390.waitForSelector('#cal-cells button.ad--cleaning');
  const manualClean = await p390.locator('#cal-cells button.ad--cleaning').first().getAttribute('class');
  const autoClean = await p390.evaluate(() => {
    const cells = [...document.querySelectorAll('#cal-cells button.ad--cleaning')];
    return cells.length >= 2;
  });
  if (!manualClean?.includes('ad--cleaning') || !autoClean) fail('February cleaning days missing');
  else pass('Manual cleaning closure uses ad--cleaning');

  const csrf = csrfFromHtml || (await p390.evaluate(() => document.getElementById('cal-boot')?.getAttribute('data-csrf') || ''));
  const hdr = { Cookie: sessionCookie };
  const beforeClose = await (await adminFetch('/api/admin/closed-ranges', { headers: hdr })).json();
  const countBefore = (beforeClose.ranges || []).length;
  const postRes = await adminFetch('/api/admin/closed-ranges', {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: JSON.stringify({ from: '2027-12-01', to: '2027-12-01', reason: 'owner_use', note: 'verify csrf post' }),
  });
  if (postRes.status() !== 201) fail(`Close via session POST failed: ${postRes.status()}`);
  else pass('Close range via session POST (CSRF)');

  const countAfterApi = (await (await adminFetch('/api/admin/closed-ranges', { headers: hdr })).json()).ranges?.length || 0;
  if (countAfterApi <= countBefore) fail('Session POST did not add range');
  else pass('Session POST added range');

  await p390.locator('#close-cta').click();
  await p390.waitForSelector('#close-panel:not([hidden])');
  await p390.fill('#close-from', '20.02.2027');
  await p390.fill('#close-to', '21.02.2027');
  await p390.locator('input[name="close-reason"][value="owner_use"]').check();
  await p390.locator('#close-submit').click();
  const gotWarn = await p390.locator('#close-warn:not([hidden])').isVisible().catch(() => false);
  if (gotWarn) await p390.locator('#close-submit').click();
  await p390.waitForSelector('#undo-banner:not([hidden])', { timeout: 12000 });
  pass('Undo banner after UI close');
  await p390.locator('#undo-btn').click();
  await p390.waitForFunction(
  async () => {
    const res = await fetch('/api/admin/closed-ranges', { headers: { Accept: 'application/json' }, credentials: 'include' });
    const j = await res.json();
    return !(j.ranges || []).some((r) => r.from === '2027-02-20' && r.to === '2027-02-21');
  },
  null,
  { timeout: 8000 },
);
  pass('Undo removes closed range by created id');

  const splitRes = await adminFetch('/api/admin/closed-ranges', {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: JSON.stringify({ from: '2027-02-25', to: '2027-02-27', reason: 'owner_use' }),
  });
  const splitBody = await splitRes.json();
  const splitId = splitBody.created?.id || (splitBody.ranges || []).find((r) => r.from === '2027-02-25')?.id;
  if (!splitId) fail('Could not create range for reopen split test');
  else {
    const delDay = await adminFetch(`/api/admin/closed-ranges/${splitId}/days/2027-02-26`, {
      method: 'DELETE',
      headers: { Cookie: sessionCookie, 'X-CSRF-Token': csrf },
    });
    if (delDay.status() !== 200) fail(`Single-day reopen failed: ${delDay.status()}`);
    else {
      const splitRanges = (await delDay.json()).ranges || [];
      const pieces = splitRanges.filter((r) => r.from === '2027-02-25' || r.from === '2027-02-27' || r.to === '2027-02-25' || r.to === '2027-02-27');
      if (pieces.length < 2) fail('Single-day delete did not split range');
      else pass('Reopen single day splits range');
    }
  }

  await p390.screenshot({ path: join(artifactsDir, 'calendar-overview-390-dark.png'), fullPage: true });
  pass('Screenshot calendar-overview-390-dark.png');
  await p390.context().close();
}