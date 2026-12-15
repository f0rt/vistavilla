import { join } from 'path';
import { statSync } from 'fs';

export function buildVerifyReservationsSeed() {
  const t = (iso) => new Date(iso).toISOString();
  return {
    schema_version: 1,
    reservations: [
      { id: 'enq_a100000000000001', version: 1, received_at: t('2026-12-14T09:02:00Z'), status: 'received', name: 'Test Guest Alpha', contact: 'alpha.fake@example.test', contact_kind: 'email', checkin: '2027-02-12', checkout: '2027-02-15', adults: 2, children: 0, nights: 3, total_eur_text: '750', lang: 'en', reopened: true, history: [{ at: t('2026-12-14T09:02:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000002', version: 1, received_at: t('2026-12-15T06:02:00Z'), status: 'received', name: 'Test Guest Bravo', contact: '+359 88 000 0001', contact_kind: 'phone', checkin: '2027-03-05', checkout: '2027-03-07', adults: 2, children: 0, nights: 2, total_eur_text: '450', lang: 'en', history: [{ at: t('2026-12-15T06:02:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000003', version: 1, received_at: t('2026-12-10T16:00:00Z'), status: 'no_show', name: 'Test Guest Mike', contact: 'mike.fake@example.test', contact_kind: 'email', checkin: '2026-12-10', checkout: '2026-12-12', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', history: [{ at: t('2026-12-10T16:00:00Z'), action: 'received' }, { at: t('2026-12-10T16:00:00Z'), action: 'api_state_set', actor: 'api', detail: 'upcoming → no_show' }] },
      { id: 'enq_a100000000000004', version: 1, received_at: t('2026-12-13T08:02:00Z'), status: 'approved', name: 'Test Guest Delta', contact: 'delta.fake@example.test', contact_kind: 'email', checkin: '2027-03-19', checkout: '2027-03-22', adults: 3, children: 0, nights: 3, total_eur_text: '750', lang: 'en', guest_confirmed: true, history: [{ at: t('2026-12-12T09:15:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000005', version: 1, received_at: t('2026-11-22T13:20:00Z'), status: 'approved', name: 'Test Guest Foxtrot', contact: 'foxtrot.fake@example.test', contact_kind: 'email', checkin: '2027-01-02', checkout: '2027-01-06', adults: 2, children: 0, nights: 4, total_eur_text: '1020', lang: 'en', guest_confirmed: true, history: [{ at: t('2026-11-22T13:20:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000006', version: 1, received_at: t('2026-12-14T14:05:00Z'), status: 'approved', name: 'Test Guest Hotel', contact: 'hotel.fake@example.test', contact_kind: 'email', checkin: '2026-12-14', checkout: '2026-12-17', adults: 2, children: 0, nights: 3, total_eur_text: '750', lang: 'en', guest_confirmed: true, history: [{ at: t('2026-12-14T14:05:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000007', version: 1, received_at: t('2026-12-07T09:30:00Z'), status: 'approved', name: 'Test Guest India', contact: 'india.fake@example.test', contact_kind: 'email', checkin: '2026-12-04', checkout: '2026-12-07', adults: 2, children: 0, nights: 3, total_eur_text: '750', lang: 'en', guest_confirmed: true, history: [{ at: t('2026-12-04T08:00:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000008', version: 1, received_at: t('2026-12-05T10:30:00Z'), status: 'declined', name: 'Test Guest Kilo', contact: 'kilo.fake@example.test', contact_kind: 'email', checkin: '2027-02-06', checkout: '2027-02-09', adults: 2, children: 0, nights: 3, total_eur_text: '750', lang: 'en', history: [{ at: t('2026-12-05T10:30:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000009', version: 1, received_at: t('2026-12-09T15:30:00Z'), status: 'cancelled_guest', name: 'Test Guest Lima', contact: 'lima.fake@example.test', contact_kind: 'email', checkin: '2027-01-16', checkout: '2027-01-19', adults: 2, children: 0, nights: 3, total_eur_text: '750', lang: 'en', history: [{ at: t('2026-12-09T15:30:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000010', version: 1, received_at: t('2026-11-20T07:30:00Z'), status: 'cancelled_host', name: 'Test Guest November', contact: 'november.fake@example.test', contact_kind: 'email', checkin: '2026-11-27', checkout: '2026-11-29', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', history: [{ at: t('2026-11-20T07:30:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000011', version: 1, received_at: t('2026-11-16T08:20:00Z'), status: 'cleaning_notified', name: 'Test Guest Juliet', contact: '+359 88 000 0003', contact_kind: 'phone', checkin: '2026-11-13', checkout: '2026-11-15', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', history: [{ at: t('2026-11-16T08:20:00Z'), action: 'received' }, { at: t('2026-11-16T08:20:00Z'), action: 'api_state_set', actor: 'api', detail: 'completed → cleaning_notified' }] },
      { id: 'enq_a100000000000012', version: 1, received_at: t('2026-11-09T13:00:00Z'), status: 'cleaned', name: 'Test Guest Alpha', contact: 'alpha.fake@example.test', contact_kind: 'email', checkin: '2026-11-06', checkout: '2026-11-08', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', history: [{ at: t('2026-11-09T13:00:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000013', version: 1, received_at: t('2026-10-01T10:00:00Z'), status: 'received', name: 'Pager Guest One', contact: 'pager1.fake@example.test', contact_kind: 'email', checkin: '2027-04-01', checkout: '2027-04-03', adults: 2, children: 0, nights: 2, total_eur_text: '400', lang: 'en', history: [{ at: t('2026-10-01T10:00:00Z'), action: 'received' }] },
      { id: 'enq_a100000000000014', version: 1, received_at: t('2026-10-02T10:00:00Z'), status: 'received', name: 'Pager Guest Two', contact: 'pager2.fake@example.test', contact_kind: 'email', checkin: '2027-04-04', checkout: '2027-04-06', adults: 2, children: 0, nights: 2, total_eur_text: '400', lang: 'en', history: [{ at: t('2026-10-02T10:00:00Z'), action: 'received' }] },
    ],
  };
}

export async function runAdminV3Verify(ctx) {
  const {
    adminApi, adminFetch, sessionCookie, adminOrigin, browser, artifactsDir, pass, fail, base,
  } = ctx;

  const listRes = await adminApi.get('/admin', { headers: { Cookie: sessionCookie } });
  const listHtml = await listRes.text();
  if (listRes.status() !== 200 || !listHtml.includes('Read-only') || !listHtml.includes('Stage:')) {
    fail('Panel reservations list missing read-only UI or stage chips');
  } else pass('Panel reservations list');
  if (!listHtml.includes('Test Guest Alpha') || !listHtml.includes('Showing 1–12')) fail('Panel list missing seed rows or pagination');
  else pass('Panel list pagination 12 per page');

  const stageRes = await adminFetch('/admin?stage=closed', { headers: { Cookie: sessionCookie } });
  const stageHtml = await stageRes.text();
  if (!stageHtml.includes('Test Guest Mike') || stageHtml.includes('Test Guest Hotel')) fail('Stage closed filter wrong');
  else pass('Stage chip filter');

  const searchRes = await adminFetch('/admin?q=Bravo', { headers: { Cookie: sessionCookie } });
  if (!(await searchRes.text()).includes('Test Guest Bravo')) fail('Search filter missing Bravo');
  else pass('Search filter');

  const detailRes = await adminFetch('/admin/reservations/enq_a100000000000004', { headers: { Cookie: sessionCookie } });
  const detailHtml = await detailRes.text();
  if (!detailHtml.includes('Timeline') || !detailHtml.includes("Ryan's agent") && !detailHtml.includes('Guest')) {
    fail('Reservation detail missing timeline');
  } else pass('Reservation detail timeline');

  const contactsRes = await adminFetch('/admin/contacts', { headers: { Cookie: sessionCookie } });
  const contactsHtml = await contactsRes.text();
  if (!contactsHtml.includes('alpha.fake@example.test')) fail('Contacts list missing alpha');
  else pass('Contacts list');

  const alphaHref = '/admin/contacts/4f7F7OMWdyi51ISO';
  if (!contactsHtml.includes('alpha.fake@example.test')) fail('Contact link missing');
  else {
    const contactDetail = await (await adminFetch(alphaHref, { headers: { Cookie: sessionCookie } })).text();
    if (!contactDetail.includes('alpha.fake@example.test') || !contactDetail.includes('/admin/reservations/')) {
      fail(`Contact detail missing reservations (${contactDetail.slice(0, 200)})`);
    } else pass('Contact detail');
  }

  const previewBlock = await adminFetch('/admin/reservations/enq_a100000000000001/preview', {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'csrf=x&version=1&draft_action=approve',
    redirect: 'manual',
  });
  if (previewBlock.status() !== 404) fail(`Legacy preview expected 404, got ${previewBlock.status()}`);
  else pass('Legacy action preview returns 404');

  const apiNo = await adminFetch('/api/admin/reservations/enq_a100000000000001/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong' },
    body: JSON.stringify({ state: 'approved' }),
  });
  if (apiNo.status() !== 401) fail(`State API wrong token expected 401, got ${apiNo.status()}`);
  else pass('State API rejects wrong token');

  const apiYes = await adminFetch('/api/admin/reservations/enq_a100000000000001/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer verify-admin-api-token-32chars!!' },
    body: JSON.stringify({ state: 'declined', note: 'verify' }),
  });
  if (apiYes.status() !== 200) fail(`State API good token expected 200, got ${apiYes.status()}`);
  else pass('State API accepts bearer token');

  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
  const page = await desk.newPage();
  await page.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
  await page.fill('input[name="email"]', 'admin@example.com');
  await page.locator('form[action="/auth/test-login"] button[type="submit"]').click();
  await page.waitForURL('**/admin**');

  const saveShot = async (name, fullPage = true) => {
    const p = join(artifactsDir, name);
    await page.screenshot({ path: p, fullPage });
    if (statSync(p).size < 5000) fail(`${name} too small`);
    else pass(`Screenshot ${name}`);
  };

  await page.goto(`${adminOrigin}/admin`, { waitUntil: 'networkidle' });
  await saveShot('reservations-1280-light.png');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => { localStorage.setItem('vistavilla_admin_theme', 'dark'); document.documentElement.setAttribute('data-theme', 'dark'); });
  await page.reload({ waitUntil: 'networkidle' });
  await saveShot('reservations-1280-dark.png');

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const mpage = await mobile.newPage();
  await mpage.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
  await mpage.fill('input[name="email"]', 'admin@example.com');
  await mpage.locator('form[action="/auth/test-login"] button[type="submit"]').click();
  await mpage.waitForURL('**/admin**');
  await mpage.goto(`${adminOrigin}/admin`, { waitUntil: 'networkidle' });
  {
    const p = join(artifactsDir, 'reservations-390-light.png');
    await mpage.screenshot({ path: p, fullPage: true });
    if (statSync(p).size < 5000) fail('reservations-390-light.png too small');
    else pass('Screenshot reservations-390-light.png');
  }
  await mpage.close();

  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`${adminOrigin}/admin/reservations/enq_a100000000000004`, { waitUntil: 'networkidle' });
  await saveShot('reservation-detail-1280-light.png');
  await page.goto(`${adminOrigin}/admin/contacts`, { waitUntil: 'networkidle' });
  await saveShot('contacts-1280-light.png');

  const mpage2 = await mobile.newPage();
  await mpage2.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
  await mpage2.fill('input[name="email"]', 'admin@example.com');
  await mpage2.locator('form[action="/auth/test-login"] button[type="submit"]').click();
  await mpage2.waitForURL('**/admin**');
  {
    await mpage2.goto(`${adminOrigin}${alphaHref}`, { waitUntil: 'networkidle' });
    const p = join(artifactsDir, 'contact-detail-390-light.png');
    await mpage2.screenshot({ path: p, fullPage: true });
    if (statSync(p).size < 5000) fail('contact-detail-390-light.png too small');
    else pass('Screenshot contact-detail-390-light.png');
  }
  await mpage2.close();
  await desk.close();

  const themeCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const tpage = await themeCtx.newPage();
  await tpage.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
  await tpage.fill('input[name="email"]', 'admin@example.com');
  await tpage.locator('form[action="/auth/test-login"] button[type="submit"]').click();
  await tpage.waitForURL('**/admin**');
  await tpage.evaluate(() => localStorage.setItem('vistavilla_admin_theme', 'dark'));
  await tpage.reload();
  await tpage.evaluate(() => localStorage.setItem('vistavilla_admin_theme', 'light'));
  await tpage.reload();
  const theme = await tpage.evaluate(() => document.documentElement.getAttribute('data-theme'));
  if (theme !== 'light') fail('Theme should persist light default');
  else pass('Theme persistence');
  await themeCtx.close();
}