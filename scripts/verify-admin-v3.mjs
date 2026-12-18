import { join } from 'path';
import { readFileSync, statSync } from 'fs';

export function buildVerifyReservationsSeed() {
  const t = (iso) => new Date(iso).toISOString();
  const h = (entries) => entries;
  return {
    schema_version: 2,
    reservations: [
      { id: 'enq_a100000000000001', version: 1, received_at: t('2026-12-10T09:02:00Z'), status: 'received', name: 'Test Guest Alpha', contact: 'alpha.fake@example.test', contact_kind: 'email', checkin: '2027-02-12', checkout: '2027-02-15', adults: 2, children: 0, nights: 3, total_eur_text: '750', lang: 'en', reopened: true, history: h([{ at: t('2026-12-10T09:02:00Z'), action: 'received' }, { at: t('2026-12-08T10:00:00Z'), action: 'api_state_set', actor: 'api', detail: 'declined → received' }]) },
      { id: 'enq_a100000000000002', version: 1, received_at: t('2026-12-15T06:02:00Z'), status: 'received', name: 'Test Guest Bravo', contact: '+359 88 000 0001', contact_kind: 'phone', checkin: '2027-03-05', checkout: '2027-03-07', adults: 2, children: 0, nights: 2, total_eur_text: '450', lang: 'en', history: h([{ at: t('2026-12-15T06:02:00Z'), action: 'received' }]) },
      { id: 'enq_a100000000000003', version: 1, received_at: t('2026-12-10T16:00:00Z'), status: 'no_show', name: 'Test Guest Mike', contact: 'mike.fake@example.test', contact_kind: 'email', checkin: '2026-12-10', checkout: '2026-12-12', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', history: h([{ at: t('2026-12-10T16:00:00Z'), action: 'received' }, { at: t('2026-12-10T16:00:00Z'), action: 'api_state_set', actor: 'api', detail: 'upcoming → no_show' }]) },
      { id: 'enq_a100000000000004', version: 2, received_at: t('2026-12-12T09:15:00Z'), status: 'approved', name: 'Test Guest Delta', contact: 'delta.fake@example.test', contact_kind: 'email', checkin: '2027-03-19', checkout: '2027-03-22', adults: 3, children: 0, nights: 3, total_eur_text: '750', lang: 'en', deposit_paid: true, deposit_paid_at: t('2026-12-13T10:00:00Z'), history: h([{ at: t('2026-12-12T09:15:00Z'), action: 'received' }, { at: t('2026-12-13T08:00:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }, { at: t('2026-12-13T10:00:00Z'), action: 'deposit_paid', actor: 'api', detail: 'Deposit recorded.' }]) },
      { id: 'enq_a100000000000005', version: 1, received_at: t('2026-11-22T13:20:00Z'), status: 'approved', name: 'Test Guest Foxtrot', contact: 'foxtrot.fake@example.test', contact_kind: 'email', checkin: '2027-01-02', checkout: '2027-01-06', adults: 2, children: 0, nights: 4, total_eur_text: '1020', lang: 'en', deposit_paid: true, deposit_paid_at: t('2026-11-23T09:00:00Z'), history: h([{ at: t('2026-11-22T13:20:00Z'), action: 'received' }, { at: t('2026-11-23T08:00:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }, { at: t('2026-11-23T09:00:00Z'), action: 'deposit_paid', actor: 'api' }]) },
      { id: 'enq_a100000000000006', version: 1, received_at: t('2026-12-14T14:05:00Z'), status: 'approved', name: 'Test Guest Hotel', contact: 'hotel.fake@example.test', contact_kind: 'email', checkin: '2026-12-14', checkout: '2026-12-17', adults: 2, children: 0, nights: 3, total_eur_text: '750', lang: 'en', deposit_paid: true, history: h([{ at: t('2026-12-14T14:05:00Z'), action: 'received' }, { at: t('2026-12-14T15:00:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }, { at: t('2026-12-14T16:00:00Z'), action: 'deposit_paid', actor: 'api' }]) },
      { id: 'enq_a100000000000007', version: 1, received_at: t('2026-12-04T08:00:00Z'), status: 'approved', name: 'Test Guest India', contact: 'india.fake@example.test', contact_kind: 'email', checkin: '2026-12-04', checkout: '2026-12-07', adults: 2, children: 0, nights: 3, total_eur_text: '750', lang: 'en', history: h([{ at: t('2026-12-04T08:00:00Z'), action: 'received' }, { at: t('2026-12-04T09:00:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }]) },
      { id: 'enq_a100000000000008', version: 1, received_at: t('2026-12-05T10:30:00Z'), status: 'declined', name: 'Test Guest Kilo', contact: 'kilo.fake@example.test', contact_kind: 'email', checkin: '2027-02-06', checkout: '2027-02-09', adults: 2, children: 0, nights: 3, total_eur_text: '750', lang: 'en', history: h([{ at: t('2026-12-05T10:30:00Z'), action: 'received' }]) },
      { id: 'enq_a100000000000009', version: 1, received_at: t('2026-12-09T15:30:00Z'), status: 'cancelled_guest', name: 'Test Guest Lima', contact: 'lima.fake@example.test', contact_kind: 'email', checkin: '2027-01-16', checkout: '2027-01-19', adults: 2, children: 0, nights: 3, total_eur_text: '750', lang: 'en', history: h([{ at: t('2026-12-09T15:30:00Z'), action: 'received' }]) },
      { id: 'enq_a100000000000010', version: 1, received_at: t('2026-11-20T07:30:00Z'), status: 'cancelled_host', name: 'Test Guest November', contact: 'november.fake@example.test', contact_kind: 'email', checkin: '2026-11-27', checkout: '2026-11-29', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', history: h([{ at: t('2026-11-20T07:30:00Z'), action: 'received' }]) },
      { id: 'enq_a100000000000011', version: 1, received_at: t('2026-11-26T08:20:00Z'), status: 'approved', name: 'Test Guest Golf', contact: '+359 88 000 0002', contact_kind: 'phone', checkin: '2027-01-08', checkout: '2027-01-10', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', history: h([{ at: t('2026-11-26T08:20:00Z'), action: 'received' }, { at: t('2026-11-26T08:30:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }]) },
      { id: 'enq_a100000000000012', version: 1, received_at: t('2026-12-15T10:00:00Z'), status: 'approved', name: 'Test Guest Uniform', contact: 'uniform.fake@example.test', contact_kind: 'email', checkin: '2027-02-03', checkout: '2027-02-05', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', history: h([{ at: t('2026-12-15T10:00:00Z'), action: 'received' }, { at: t('2026-12-15T10:30:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }]) },
      { id: 'enq_a100000000000013', version: 1, received_at: t('2026-12-10T10:00:00Z'), status: 'approved', name: 'Test Guest Yankee', contact: 'yankee.fake@example.test', contact_kind: 'email', checkin: '2026-12-17', checkout: '2026-12-19', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', deposit_paid: true, deposit_paid_at: t('2026-12-10T11:00:00Z'), history: h([{ at: t('2026-12-10T10:00:00Z'), action: 'received' }, { at: t('2026-12-10T10:30:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }, { at: t('2026-12-10T11:00:00Z'), action: 'deposit_paid', actor: 'api' }]) },
      { id: 'enq_a100000000000014', version: 1, received_at: t('2026-12-12T08:00:00Z'), status: 'approved', name: 'Test Guest Whisky', contact: 'whisky.fake@example.test', contact_kind: 'email', checkin: '2026-12-20', checkout: '2026-12-22', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', deposit_paid: true, cleaning_booked_at: t('2026-12-14T09:00:00Z'), history: h([{ at: t('2026-12-12T08:00:00Z'), action: 'received' }, { at: t('2026-12-12T09:00:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }, { at: t('2026-12-12T10:00:00Z'), action: 'deposit_paid', actor: 'api' }, { at: t('2026-12-14T09:00:00Z'), action: 'cleaning_booked', actor: 'api' }]) },
      { id: 'enq_a100000000000015', version: 1, received_at: t('2026-12-14T18:40:00Z'), status: 'received', name: 'Test Guest Charlie', contact: 'charlie.fake@example.test', contact_kind: 'email', checkin: '2027-02-20', checkout: '2027-02-27', adults: 2, children: 0, nights: 7, total_eur_text: '1487.50', client_total_mismatch: true, client_total_eur_text: '1400', lang: 'en', history: h([{ at: t('2026-12-14T18:40:00Z'), action: 'received' }]) },
      { id: 'enq_a100000000000020', version: 1, received_at: t('2026-12-15T10:00:00Z'), status: 'approved', name: 'Test Guest Sierra', contact: 'sierra.fake@example.test', contact_kind: 'email', checkin: '2026-12-18', checkout: '2026-12-20', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', deposit_paid: true, deposit_paid_at: t('2026-12-15T11:00:00Z'), decision: { action: 'approve', actor_email: 'admin@example.com', at: t('2026-12-15T12:01:00Z'), reply_channel: 'email', delivery: 'not_sent', delivery_detail: 'SMTP unavailable in verify.' }, history: h([{ at: t('2026-12-15T10:00:00Z'), action: 'received' }, { at: t('2026-12-15T10:30:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }, { at: t('2026-12-15T11:00:00Z'), action: 'deposit_paid', actor: 'api' }]) },
      { id: 'enq_a100000000000023', version: 1, received_at: t('2026-12-13T09:45:00Z'), status: 'approved', name: 'Test Guest Echo', contact: 'echo.fake@example.test', contact_kind: 'email', checkin: '2027-03-26', checkout: '2027-03-28', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', decision: { action: 'approve', actor_email: 'admin@example.com', at: t('2026-12-13T10:00:00Z'), reply_channel: 'email', delivery: 'not_sent', delivery_detail: 'SMTP unavailable in verify.' }, history: h([{ at: t('2026-12-13T09:45:00Z'), action: 'received' }, { at: t('2026-12-13T10:00:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }]) },
      { id: 'enq_a100000000000016', version: 1, received_at: t('2026-12-15T13:00:00Z'), status: 'received', name: 'Test Guest Tango', contact: 'tango.fake@example.test', contact_kind: 'email', checkin: '2027-02-10', checkout: '2027-02-12', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en', history: h([{ at: t('2026-12-15T13:00:00Z'), action: 'received' }]) },
      { id: 'enq_a100000000000021', version: 1, received_at: t('2026-10-01T10:00:00Z'), status: 'received', name: 'Pager Guest One', contact: 'pager1.verylonglocal.fake@example.test', contact_kind: 'email', checkin: '2027-04-01', checkout: '2027-04-03', adults: 2, children: 0, nights: 2, total_eur_text: '400', lang: 'en', history: h([{ at: t('2026-10-01T10:00:00Z'), action: 'received' }]) },
      { id: 'enq_a100000000000022', version: 1, received_at: t('2026-10-02T10:00:00Z'), status: 'received', name: 'Pager Guest Two', contact: 'pager2.fake@example.test', contact_kind: 'email', checkin: '2027-04-04', checkout: '2027-04-06', adults: 2, children: 0, nights: 2, total_eur_text: '400', lang: 'en', history: h([{ at: t('2026-10-02T10:00:00Z'), action: 'received' }]) },
    ],
  };
}

/** Seed used for verify admin UI (base rows + stress rows for layout checks). */
export function buildVerifyStressReservationsSeed() {
  const base = buildVerifyReservationsSeed();
  const t = (iso) => new Date(iso).toISOString();
  const h = (entries) => entries;
  const stress = [
    {
      id: 'enq_a100000000000024', version: 1, received_at: t('2026-12-14T10:00:00Z'), status: 'approved',
      name: 'Test Guest Phone Delta', contact: '+359 88 111 0001', contact_kind: 'phone',
      checkin: '2026-12-19', checkout: '2026-12-21', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en',
      deposit_paid: true, deposit_paid_at: t('2026-12-14T11:00:00Z'),
      history: h([{ at: t('2026-12-14T10:00:00Z'), action: 'received' }, { at: t('2026-12-14T10:30:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }, { at: t('2026-12-14T11:00:00Z'), action: 'deposit_paid', actor: 'api' }]),
    },
    {
      id: 'enq_a100000000000025', version: 1, received_at: t('2026-12-13T10:00:00Z'), status: 'approved',
      name: 'Test Guest Phone Echo', contact: '+359 88 111 0002', contact_kind: 'phone',
      checkin: '2027-05-02', checkout: '2027-05-04', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en',
      deposit_paid: true, deposit_paid_at: t('2026-12-13T11:00:00Z'),
      decision: { action: 'approve', actor_email: 'admin@example.com', at: t('2026-12-13T12:00:00Z'), reply_channel: 'phone', delivery: 'not_sent', delivery_detail: 'SMS unavailable in verify.' },
      history: h([{ at: t('2026-12-13T10:00:00Z'), action: 'received' }, { at: t('2026-12-13T10:30:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }, { at: t('2026-12-13T11:00:00Z'), action: 'deposit_paid', actor: 'api' }]),
    },
    {
      id: 'enq_a100000000000026', version: 1, received_at: t('2026-12-11T10:00:00Z'), status: 'received',
      name: 'Тестов Гост Стрес Омега', contact: 'stress.cyrillic.fake@example.test', contact_kind: 'email',
      checkin: '2027-06-10', checkout: '2027-06-12', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en',
      history: h([{ at: t('2026-12-11T10:00:00Z'), action: 'received' }]),
    },
    {
      id: 'enq_a100000000000027', version: 1, received_at: t('2026-12-11T09:00:00Z'), status: 'approved',
      name: 'Test Guest With An Exceptionally Long Display Name For Stress', contact: 'longname.fake@example.test', contact_kind: 'email',
      checkin: '2027-07-01', checkout: '2027-07-05', adults: 2, children: 0, nights: 4, total_eur_text: '900', lang: 'en',
      history: h([{ at: t('2026-12-11T09:00:00Z'), action: 'received' }, { at: t('2026-12-11T09:30:00Z'), action: 'api_state_set', actor: 'api', detail: 'received → approved' }]),
    },
  ];
  for (let i = 0; i < 8; i++) {
    const n = String(i + 1).padStart(2, '0');
    stress.push({
      id: `enq_stressfill000000${n}`, version: 1, received_at: t(`2026-09-${String(10 + i).padStart(2, '0')}T10:00:00Z`), status: 'received',
      name: `Stress Filler Guest ${n}`, contact: `stress${n}.fake@example.test`, contact_kind: 'email',
      checkin: `2027-08-${String(10 + i).padStart(2, '0')}`, checkout: `2027-08-${String(12 + i).padStart(2, '0')}`, adults: 2, children: 0, nights: 2,
      total_eur_text: '400', lang: 'en', history: h([{ at: t(`2026-09-${String(10 + i).padStart(2, '0')}T10:00:00Z`), action: 'received' }]),
    });
  }
  const calPending = {
    id: 'enq_cal_pending0001', version: 1, received_at: t('2026-12-10T10:00:00Z'), status: 'received',
    name: 'Test Guest Calendar Pending', contact: 'cal.pending.fake@example.test', contact_kind: 'email',
    checkin: '2027-01-15', checkout: '2027-01-17', adults: 2, children: 0, nights: 2, total_eur_text: '500', lang: 'en',
    history: h([{ at: t('2026-12-10T10:00:00Z'), action: 'received' }]),
  };
  return {
    schema_version: 2,
    reservations: [...base.reservations, ...stress, calPending],
    closed_ranges: [
      { id: 'cr_v_owner01', from: '2027-01-18', to: '2027-01-19', reason: 'owner_use', note: 'Family visit (verify)', closed_by: 'admin session', closed_at: t('2026-12-01T10:15:00Z') },
      { id: 'cr_v_maint01', from: '2027-01-29', to: '2027-01-29', reason: 'maintenance', note: 'Boiler service (verify)', closed_by: 'admin session', closed_at: t('2026-12-01T11:00:00Z') },
      { id: 'cr_v_other01', from: '2027-01-30', to: '2027-01-31', reason: 'other', closed_by: 'admin session', closed_at: t('2026-12-01T11:30:00Z') },
      { id: 'cr_v_clean01', from: '2027-02-14', to: '2027-02-14', reason: 'cleaning', note: 'Manual cleaning (verify)', closed_by: 'admin session', closed_at: t('2026-12-01T12:00:00Z') },
    ],
  };
}

async function assertAdminHtmlPage({ adminFetch, sessionCookie, path, fail, pass, label }) {
  const res = await adminFetch(path, { headers: { Cookie: sessionCookie } });
  const html = await res.text();
  if (res.status() !== 200) fail(`${label} expected 200, got ${res.status()}`);
  if (!html.includes('</html>') || !html.trimEnd().endsWith('</html>')) fail(`${label} missing closing </html>`);
  if (!html.includes('fonts.googleapis.com') || !html.includes('Onest')) fail(`${label} missing Onest font link`);
  else pass(`${label} HTML integrity`);
  return html;
}

async function assertAdminAssets(adminFetch, sessionCookie, fail, pass) {
  for (const asset of ['/css/styles.css', '/img/logo-gold.png', '/img/logo-espresso.png', '/admin/static/panel.css']) {
    const res = await adminFetch(asset, { headers: { Cookie: sessionCookie } });
    if (res.status() !== 200) fail(`Asset ${asset} expected 200, got ${res.status()}`);
  }
  pass('Panel shared assets return 200 on admin host');
}

export async function runAdminV3Verify(ctx) {
  const {
    adminFetch, sessionCookie, adminOrigin, browser, artifactsDir, pass, fail, base,
  } = ctx;

  await assertAdminAssets(adminFetch, sessionCookie, fail, pass);

  const listHtml = await assertAdminHtmlPage({
    adminFetch, sessionCookie, path: '/admin', fail, pass, label: 'To do list',
  });
  if (!listHtml.includes('To do') || !listHtml.includes('chip--todo') || !listHtml.match(/aria-pressed="true"/)) {
    fail('Default /admin should highlight To do');
  } else pass('Default view is To do');
  if (!listHtml.includes('Waiting for') || listHtml.includes('<th scope="col">Nights</th>')) {
    fail('To do table missing Waiting-for or still has Nights column');
  } else pass('To do table columns');
  if (!listHtml.includes('Test Guest Alpha') || listHtml.includes('Verify Enquiry Guest')) {
    fail('To do list seed missing or polluted by public enquiry');
  } else pass('To do seed list');
  if (!/\s·\s/.test(listHtml) && !listHtml.includes('·')) fail('Overdue lateness should use middle dot separator');
  else pass('Overdue lateness separator');

  const overdueHtml = await assertAdminHtmlPage({
    adminFetch, sessionCookie, path: '/admin?stage=overdue', fail, pass, label: 'Overdue list',
  });
  const sierraTodoHtml = await assertAdminHtmlPage({
    adminFetch, sessionCookie, path: '/admin?q=Sierra', fail, pass, label: 'To do Sierra row',
  });
  const sierraChunk = sierraTodoHtml.split('Test Guest Sierra')[1]?.split('</tr>')[0] || '';
  if (!sierraTodoHtml.includes('Test Guest Sierra') || sierraChunk.includes('Reply not sent ·') || sierraChunk.includes('od-pill--item')) {
    fail('Sierra on To do should have quiet reply waiting for (no red pill / lateness)');
  } else pass('Sierra quiet reply on To do');
  const overdueEchoHtml = await assertAdminHtmlPage({
    adminFetch, sessionCookie, path: '/admin?stage=overdue&q=echo.fake%40example.test', fail, pass, label: 'Overdue Echo row',
  });
  if (!overdueEchoHtml.includes('Test Guest Echo') || !overdueEchoHtml.includes('Reply not sent ·')) {
    fail('Overdue list missing Echo reply-not-sent overdue');
  } else pass('Overdue filter reply overdue');
  if (overdueHtml.includes('Waiting for ·') || !overdueHtml.includes('class="res-view all-view"')) {
    fail('Overdue stage should use All-style table without Waiting-for column');
  } else pass('Overdue All-style layout');

  const allHtml = await assertAdminHtmlPage({
    adminFetch, sessionCookie, path: '/admin?stage=all', fail, pass, label: 'All list',
  });
  const pastHtml = await assertAdminHtmlPage({
    adminFetch, sessionCookie, path: '/admin?stage=past', fail, pass, label: 'Past stage',
  });
  const closedHtml = await assertAdminHtmlPage({
    adminFetch, sessionCookie, path: '/admin?stage=closed', fail, pass, label: 'Closed stage',
  });
  if (!pastHtml.includes('Test Guest India') || !closedHtml.includes('Test Guest Kilo')) fail('Past/closed stages missing Done or grey');
  else pass('All list includes Done and grey');
  if (!allHtml.includes('<th scope="col">Nights</th>') || allHtml.includes('Waiting for ·')) fail('All table layout wrong');
  else pass('All table has Nights, no Waiting-for');
  const foxRes = await adminFetch('/admin?stage=all&q=Foxtrot', { headers: { Cookie: sessionCookie } });
  if (!(await foxRes.text()).includes('€1,020')) fail('Thousands separator missing on totals');
  else pass('Euro thousands separator');

  await assertAdminHtmlPage({ adminFetch, sessionCookie, path: '/admin?stage=all&page=2', fail, pass, label: 'All page 2' });

  const detailHtml = await assertAdminHtmlPage({
    adminFetch, sessionCookie, path: '/admin/reservations/enq_a100000000000004', fail, pass, label: 'Deposit-paid detail',
  });
  if (detailHtml.includes('Confirmed by guest') || detailHtml.includes('Recorded by Ryan\'s agent')) {
    fail('Detail should not show legacy guest confirm or recorded-by lines');
  } else pass('Detail timeline copy');
  if (!detailHtml.includes('Deposit paid')) fail('Detail missing Deposit paid step');
  else pass('Deposit paid timeline step');

  const stateRowId = 'enq_a100000000000022';
  const stateRouteProbe = await adminFetch(`/api/admin/reservations/${stateRowId}/state`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (stateRouteProbe.status() === 404) {
    fail('State API route returned 404 without token (ADMIN_API_TOKEN missing on server?)');
  }
  const stateRowGet = await adminFetch(`/api/admin/reservations/${stateRowId}`, {
    headers: { Cookie: sessionCookie },
  });
  if (stateRowGet.status() !== 200) {
    fail(`State API seed row missing before state API (GET ${stateRowGet.status()})`);
  }
  const apiNo = await adminFetch(`/api/admin/reservations/${stateRowId}/state`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer verify-admin-api-token-32chars!!' },
    body: JSON.stringify({ state: 'declined', note: 'verify-api-pager-two' }),
  });
  if (apiNo.status() !== 200) {
    const apiBody = await apiNo.text();
    fail(`State API on fresh seed row expected 200, got ${apiNo.status()}: ${apiBody.slice(0, 200)}`);
  }
  else pass('State API still works on fresh seed row');

  const viewport1280 = { width: 1280, height: 900 };
  const themeKey = 'vistavilla_admin_theme';

  const setLightTheme = async (p) => {
    await p.evaluate((key) => {
      localStorage.setItem(key, 'light');
      document.documentElement.setAttribute('data-theme', 'light');
    }, themeKey);
  };

  const setDarkTheme = async (p) => {
    await p.evaluate((key) => {
      localStorage.setItem(key, 'dark');
      document.documentElement.setAttribute('data-theme', 'dark');
    }, themeKey);
  };

  const assertLightBody = async (p, label) => {
    const ok = await p.evaluate(() => {
      const theme = document.documentElement.getAttribute('data-theme');
      const bg = getComputedStyle(document.body).backgroundColor;
      return theme === 'light' && bg === 'rgb(245, 246, 248)';
    });
    if (!ok) {
      const snap = await p.evaluate(() => ({
        theme: document.documentElement.getAttribute('data-theme'),
        bg: getComputedStyle(document.body).backgroundColor,
      }));
      fail(`${label} expected light theme body, got ${JSON.stringify(snap)}`);
    } else pass(`${label} light theme body`);
  };

  const loginDesk = async () => {
    const ctx = await browser.newContext({ viewport: viewport1280, colorScheme: 'light', deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
    await setLightTheme(p);
    await p.fill('input[name="email"]', 'admin@example.com');
    await p.locator('form[action="/auth/test-login"] button[type="submit"]').click();
    await p.waitForURL('**/admin**');
    await setLightTheme(p);
    return { ctx, page: p };
  };

  const saveShot = async (p, name, fullPage = true) => {
    const path = join(artifactsDir, name);
    await p.screenshot({ path, fullPage });
    if (statSync(path).size < 5000) fail(`${name} too small`);
    else pass(`Screenshot ${name}`);
    return path;
  };

  const contactsSurfaceMode = async (p) =>
    p.evaluate(() => {
      const panel = document.querySelector('.panel');
      const table = document.querySelector('.panel > table');
      const cards = document.querySelector('.main > .cards');
      const panelVisible = !!panel && getComputedStyle(panel).display !== 'none';
      const tableVisible = panelVisible && !!table && getComputedStyle(table).display !== 'none';
      const cardsVisible = !!cards && getComputedStyle(cards).display !== 'none';
      if (tableVisible && cardsVisible) return 'both';
      if (tableVisible) return 'table';
      if (cardsVisible) return 'cards';
      return 'none';
    });

  let { ctx: desk, page } = await loginDesk();
  await page.goto(`${adminOrigin}/admin`, { waitUntil: 'networkidle' });
  await setLightTheme(page);
  await assertLightBody(page, 'todo-1280-light');
  const todoLight = await saveShot(page, 'todo-1280-light.png');
  await page.locator('.topbar .top-actions .themebtn').click();
  await page.waitForTimeout(200);
  const todoDark = await saveShot(page, 'todo-1280-dark.png');
  if (readFileSync(todoLight).equals(readFileSync(todoDark))) fail('todo light/dark screenshots must differ');
  else pass('todo light vs dark differ');
  await desk.close();

  ({ ctx: desk, page } = await loginDesk());
  await page.goto(`${adminOrigin}/admin?stage=overdue`, { waitUntil: 'networkidle' });
  await setLightTheme(page);
  await assertLightBody(page, 'overdue-1280-light');
  await saveShot(page, 'overdue-1280-light.png');
  await page.goto(`${adminOrigin}/admin?stage=all`, { waitUntil: 'networkidle' });
  await assertLightBody(page, 'all-1280-light');
  await saveShot(page, 'all-1280-light.png');
  await desk.close();

  ({ ctx: desk, page } = await loginDesk());
  await page.goto(`${adminOrigin}/admin/reservations/enq_a100000000000004`, { waitUntil: 'networkidle' });
  await setLightTheme(page);
  await assertLightBody(page, 'reservation-1280-light');
  await saveShot(page, 'reservation-1280-light.png');

  await page.goto(`${adminOrigin}/admin`, { waitUntil: 'networkidle' });
  const todoTableBox = await page.locator('table.todo-view').boundingBox();
  if (!todoTableBox || todoTableBox.width < 200) fail('todo table not visible at 1280');
  else {
    const todoGap = await page.evaluate(() => {
      const textRight = (el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return r.getBoundingClientRect().right;
      };
      const textLeft = (el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return r.getBoundingClientRect().left;
      };
      const dates = document.querySelector('table.todo-view tbody tr td.dates');
      const total = document.querySelector('table.todo-view tbody tr td.dates + td.num');
      if (!dates || !total) return null;
      return textLeft(total) - textRight(dates);
    });
    if (todoGap == null || todoGap < 19) fail(`To do dates gap ${todoGap}`);
    else pass('To do dates column spacing at 1280');
    const tableFit = await page.evaluate(() => {
      const panel = document.querySelector('.panel');
      const table = document.querySelector('table.todo-view');
      if (!panel || !table) return null;
      return table.scrollWidth <= panel.clientWidth + 1;
    });
    if (tableFit !== true) fail('To do table wider than panel at 1280');
    else pass('To do table fits panel at 1280');
  }
  await page.goto(`${adminOrigin}/admin?stage=all`, { waitUntil: 'networkidle' });
  const allGap = await page.evaluate(() => {
    const textRight = (el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return r.getBoundingClientRect().right;
    };
    const textLeft = (el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return r.getBoundingClientRect().left;
    };
    const dates = document.querySelector('table.res-view:not(.todo-view) tbody tr td.dates');
    const nights = dates?.nextElementSibling;
    if (!dates || !nights) return null;
    return textLeft(nights) - textRight(dates);
  });
  if (allGap == null || allGap < 16) fail(`All dates→nights gap ${allGap}`);
  else pass('All dates column spacing at 1280');

  await page.goto(`${adminOrigin}/admin`, { waitUntil: 'networkidle' });
  const todoCols1280 = await page.evaluate(() => {
    const table = document.querySelector('table.todo-view');
    const panel = document.querySelector('.panel');
    const row = table?.querySelector('tbody tr');
    if (!table || !row || getComputedStyle(table).display === 'none') return { skip: true };
    const guest = row.querySelector('td.guest');
    const status = row.querySelector('td:nth-child(6)');
    const tw = table.getBoundingClientRect().width;
    return {
      guestW: guest?.getBoundingClientRect().width ?? 0,
      statusW: status?.getBoundingClientRect().width ?? 0,
      tableW: tw,
      panelW: panel?.clientWidth ?? 0,
      tableFits: table.scrollWidth <= (panel?.clientWidth ?? 0) + 1,
    };
  });
  await page.goto(`${adminOrigin}/admin`, { waitUntil: 'networkidle' });
  if (todoCols1280.skip) fail('1280 todo column measure: table missing');
  else {
    if (todoCols1280.guestW < 158) fail(`1280 todo guest col ${Math.round(todoCols1280.guestW)}px < 158`);
    else pass(`1280 todo guest col ${Math.round(todoCols1280.guestW)}px`);
    if (todoCols1280.statusW > 270) fail(`1280 todo status col ${Math.round(todoCols1280.statusW)}px > 270`);
    else pass(`1280 todo status col ${Math.round(todoCols1280.statusW)}px`);
    if (!todoCols1280.tableFits) fail('1280 todo table overflow');
    else pass('1280 todo table no horizontal overflow');
  }

  const ordinaryNames = ['Yankee', 'Charlie', 'Uniform'];
  for (const fragment of ordinaryNames) {
    await page.goto(`${adminOrigin}/admin?q=${encodeURIComponent(fragment)}`, { waitUntil: 'networkidle' });
    const lines = await page.evaluate((frag) => {
      const measureGuestLine = (gn) => {
        if (!gn) return null;
        const range = document.createRange();
        range.selectNodeContents(gn);
        const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
        return tops.size;
      };
      const row = [...document.querySelectorAll('table.todo-view tbody tr')].find((r) => r.textContent?.includes(frag));
      const gn = row?.querySelector('.gn__n');
      const lines = measureGuestLine(gn);
      return { lines, missing: !gn };
    }, fragment);
    if (lines.missing) fail(`1280 guest ${fragment}: row missing`);
    else if (lines.lines > 1) fail(`1280 guest ${fragment}: name on ${lines.lines} lines`);
    else pass(`1280 guest ${fragment} single line`);
  }

  await page.goto(`${adminOrigin}/admin?stage=all`, { waitUntil: 'networkidle' });
  const allCols1280 = await page.evaluate(() => {
    const table = document.querySelector('table.all-view');
    const panel = document.querySelector('.panel');
    const row = table?.querySelector('tbody tr');
    if (!table || !row) return { skip: true };
    const guest = row.querySelector('td.guest');
    const contact = row.querySelector('td.contact');
    const status = row.querySelector('td .stcell')?.closest('td');
    const when = row.querySelector('td.when');
    const tw = table.getBoundingClientRect().width;
    const panelR = panel?.getBoundingClientRect().right ?? 0;
    let whenTextR = when?.getBoundingClientRect().left ?? 0;
    if (when) {
      const range = document.createRange();
      range.selectNodeContents(when);
      for (const rect of range.getClientRects()) whenTextR = Math.max(whenTextR, rect.right);
    }
    return {
      guestW: guest?.getBoundingClientRect().width ?? 0,
      contactW: contact?.getBoundingClientRect().width ?? 0,
      statusW: status?.getBoundingClientRect().width ?? 0,
      whenW: when?.getBoundingClientRect().width ?? 0,
      statusPct: (status?.getBoundingClientRect().width ?? 0) / tw,
      updatedPad: panelR - whenTextR,
      tableFits: table.scrollWidth <= (panel?.clientWidth ?? 0) + 1,
    };
  });
  if (allCols1280.skip) fail('1280 all column measure: table missing');
  else {
    if (allCols1280.guestW < 138) fail(`1280 all guest col ${Math.round(allCols1280.guestW)}px`);
    else pass(`1280 all guest col ${Math.round(allCols1280.guestW)}px`);
    if (allCols1280.contactW < 138) fail(`1280 all contact col ${Math.round(allCols1280.contactW)}px`);
    else pass(`1280 all contact col ${Math.round(allCols1280.contactW)}px`);
    if (allCols1280.statusPct < 0.34 || allCols1280.statusPct > 0.36) fail(`1280 all status ${(allCols1280.statusPct * 100).toFixed(1)}%`);
    else pass(`1280 all status ~${(allCols1280.statusPct * 100).toFixed(1)}%`);
    if (!allCols1280.tableFits) fail('1280 all table overflow');
    else pass('1280 all table no horizontal overflow');
  }

  await page.goto(`${adminOrigin}/admin?stage=overdue`, { waitUntil: 'networkidle' });
  const odCols1280 = await page.evaluate(() => {
    const table = document.querySelector('table.all-view');
    const panel = document.querySelector('.panel');
    const row = table?.querySelector('tbody tr');
    if (!table || !row) return { skip: true };
    const guest = row.querySelector('td.guest');
    const status = row.querySelector('td .stcell')?.closest('td');
    const tw = table.getBoundingClientRect().width;
    return {
      guestW: guest?.getBoundingClientRect().width ?? 0,
      statusPct: (status?.getBoundingClientRect().width ?? 0) / tw,
      tableFits: table.scrollWidth <= (panel?.clientWidth ?? 0) + 1,
    };
  });
  if (odCols1280.skip) fail('1280 overdue column measure: table missing');
  else {
    if (odCols1280.guestW < 138) fail(`1280 overdue guest col ${Math.round(odCols1280.guestW)}px`);
    else pass(`1280 overdue guest col ${Math.round(odCols1280.guestW)}px`);
    if (odCols1280.statusPct < 0.34 || odCols1280.statusPct > 0.36) fail(`1280 overdue status ${(odCols1280.statusPct * 100).toFixed(1)}%`);
    else pass(`1280 overdue status ~${(odCols1280.statusPct * 100).toFixed(1)}%`);
    if (!odCols1280.tableFits) fail('1280 overdue table overflow');
    else pass('1280 overdue table no horizontal overflow');
  }

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const mpage = await mobile.newPage();
  await mpage.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
  await mpage.fill('input[name="email"]', 'admin@example.com');
  await mpage.locator('form[action="/auth/test-login"] button[type="submit"]').click();
  await mpage.waitForURL('**/admin**');
  await mpage.goto(`${adminOrigin}/admin`, { waitUntil: 'networkidle' });
  await mpage.screenshot({ path: join(artifactsDir, 'todo-390-light.png'), fullPage: true });
  pass('Screenshot todo-390-light.png');
  const segVisible = await mpage.locator('.seg').isVisible();
  const sideHidden = !(await mpage.locator('.side').isVisible());
  if (!segVisible || !sideHidden) fail('390 layout: seg visible and side hidden');
  else pass('390 phone shell');
  await mobile.close();

  for (const w of [1280, 1440]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, colorScheme: 'light' });
    const p = await ctx.newPage();
    await p.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
    await p.fill('input[name="email"]', 'admin@example.com');
    await p.locator('form[action="/auth/test-login"] button[type="submit"]').click();
    await p.waitForURL('**/admin**');
    await p.goto(`${adminOrigin}/admin`, { waitUntil: 'networkidle' });
    const fits = await p.evaluate(() => {
      const panel = document.querySelector('.panel');
      const table = document.querySelector('table.todo-view');
      if (!panel || !table || getComputedStyle(table).display === 'none') return { skip: true };
      return { ok: table.scrollWidth <= panel.clientWidth + 1 };
    });
    if (fits.skip) fail(`Width ${w}: expected visible todo table`);
    else if (!fits.ok) fail(`Width ${w}: todo table wider than panel`);
    else pass(`To do table fits panel at ${w}px`);
    await ctx.close();
  }

  for (const w of [1100, 1279]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
    const p = await ctx.newPage();
    await p.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
    await p.fill('input[name="email"]', 'admin@example.com');
    await p.locator('form[action="/auth/test-login"] button[type="submit"]').click();
    await p.waitForURL('**/admin**');
    await p.goto(`${adminOrigin}/admin`, { waitUntil: 'networkidle' });
    const layout = await p.evaluate(() => {
      const table = document.querySelector('table.res-view');
      const cards = document.querySelector('.cards');
      const tableHidden = !table || getComputedStyle(table).display === 'none';
      const grid = cards ? getComputedStyle(cards).gridTemplateColumns : '';
      return { tableHidden, grid };
    });
    if (!layout.tableHidden || !layout.grid.includes(' ')) fail(`Width ${w}: expected 2-col cards, got ${JSON.stringify(layout)}`);
    else pass(`Cards grid at ${w}px`);
    await ctx.close();
  }

  const contactOverlapStages = [
    { path: '/admin?q=Pager+Guest+One', label: 'todo' },
    { path: '/admin?stage=overdue&q=Pager+Guest+One', label: 'overdue' },
    { path: '/admin?stage=all&q=Pager+Guest+One', label: 'all' },
  ];
  for (const w of [1100, 1279, 1280, 1440]) {
    for (const stage of contactOverlapStages) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, colorScheme: 'light' });
      const p = await ctx.newPage();
      await p.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
      await p.fill('input[name="email"]', 'admin@example.com');
      await p.locator('form[action="/auth/test-login"] button[type="submit"]').click();
      await p.waitForURL('**/admin**');
      await p.goto(`${adminOrigin}${stage.path}`, { waitUntil: 'networkidle' });
      const overlap = await p.evaluate(() => {
        const table = document.querySelector('table.res-view');
        if (!table || getComputedStyle(table).display === 'none') {
          return { skip: true };
        }
        const textRightIn = (el) => {
          let max = el.getBoundingClientRect().left;
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const parent = walker.currentNode.parentElement;
            if (parent && parent.tagName === 'SMALL') continue;
            const r = document.createRange();
            r.selectNodeContents(walker.currentNode);
            for (const rect of r.getClientRects()) {
              max = Math.max(max, rect.right);
            }
          }
          return max;
        };
        for (const row of table.querySelectorAll('tbody tr')) {
          const contact = row.querySelector('td.contact');
          const status = contact?.nextElementSibling;
          if (!contact || !status) continue;
          const contactBox = contact.getBoundingClientRect();
          const statusBox = status.getBoundingClientRect();
          const contentRight = textRightIn(contact);
          if (contentRight > contactBox.right + 0.5) {
            return { ok: false, reason: 'contact text past cell', contentRight, cellRight: contactBox.right };
          }
          if (contactBox.right > statusBox.left + 0.5) {
            return { ok: false, reason: 'contact cell intersects status', contactRight: contactBox.right, statusLeft: statusBox.left };
          }
          if (contentRight > statusBox.left - 0.5) {
            return { ok: false, reason: 'contact text into status column', contentRight, statusLeft: statusBox.left };
          }
        }
        return { ok: true };
      });
      if (overlap.skip) pass(`${w}px ${stage.label}: contact overlap check skipped (cards layout)`);
      else if (!overlap.ok) fail(`${w}px ${stage.label}: ${overlap.reason} ${JSON.stringify(overlap)}`);
      else pass(`${w}px ${stage.label}: contact column contained`);
      await ctx.close();
    }
  }

  const pagerHtml = await adminFetch('/admin?q=Pager+Guest+One', { headers: { Cookie: sessionCookie } }).then((r) => r.text());
  if (!pagerHtml.includes('verylonglocal.fake@<wbr>example.test')) fail('Long seed email missing @ wbr break');
  else pass('Reservation list email wbr before domain');

  const pillSingleLineStages = [
    { path: '/admin?stage=overdue&q=Sierra', label: 'overdue' },
    { path: '/admin?stage=all&q=Sierra', label: 'all' },
  ];
  for (const w of [1100, 1280, 1440]) {
    for (const stage of pillSingleLineStages) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, colorScheme: 'light' });
      const p = await ctx.newPage();
      await p.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
      await p.fill('input[name="email"]', 'admin@example.com');
      await p.locator('form[action="/auth/test-login"] button[type="submit"]').click();
      await p.waitForURL('**/admin**');
      await p.goto(`${adminOrigin}${stage.path}`, { waitUntil: 'networkidle' });
      const pills = await p.evaluate(() => {
        const table = document.querySelector('table.res-view');
        if (!table || getComputedStyle(table).display === 'none') return { skip: true };
        const bad = [];
        for (const pill of table.querySelectorAll('.stcell .st, .stcell .od-pill')) {
          const range = document.createRange();
          range.selectNodeContents(pill);
          const tops = new Set();
          for (const r of range.getClientRects()) tops.add(Math.round(r.top));
          if (tops.size > 1) {
            bad.push({ text: pill.textContent?.trim().slice(0, 48), lines: tops.size });
          }
        }
        return bad.length ? { ok: false, bad } : { ok: true };
      });
      if (pills.skip) pass(`${w}px ${stage.label}: pill line-height check skipped (cards)`);
      else if (!pills.ok) fail(`${w}px ${stage.label}: pill taller than one line ${JSON.stringify(pills.bad)}`);
      else pass(`${w}px ${stage.label}: status pills single-line`);
      await ctx.close();
    }
  }

  const guestNameStages = [
    { path: '/admin', tableSel: 'table.todo-view', label: 'todo' },
    { path: '/admin?stage=all', tableSel: 'table.all-view', label: 'all' },
    { path: '/admin?stage=overdue', tableSel: 'table.all-view', label: 'overdue' },
  ];
  for (const scheme of ['light', 'dark']) {
    for (const stage of guestNameStages) {
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 900 },
        colorScheme: scheme === 'light' ? 'light' : 'dark',
      });
      const p = await ctx.newPage();
      await p.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
      if (scheme === 'light') await setLightTheme(p);
      else await setDarkTheme(p);
      await p.fill('input[name="email"]', 'admin@example.com');
      await p.locator('form[action="/auth/test-login"] button[type="submit"]').click();
      await p.waitForURL('**/admin**');
      await p.goto(`${adminOrigin}${stage.path}`, { waitUntil: 'networkidle' });
      const guestGeom = await p.evaluate((tableSel) => {
        const table = document.querySelector(tableSel);
        if (!table || getComputedStyle(table).display === 'none') return { skip: true };
        const textRightIn = (el) => {
          let max = el.getBoundingClientRect().left;
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const parent = walker.currentNode.parentElement;
            if (parent && parent.tagName === 'SMALL') continue;
            const range = document.createRange();
            range.selectNodeContents(walker.currentNode);
            for (const rect of range.getClientRects()) max = Math.max(max, rect.right);
          }
          return max;
        };
        const textLeftIn = (el) => {
          let min = el.getBoundingClientRect().right;
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const range = document.createRange();
            range.selectNodeContents(walker.currentNode);
            for (const rect of range.getClientRects()) min = Math.min(min, rect.left);
          }
          return min;
        };
        const pastCell = [];
        const overlapDates = [];
        for (const row of table.querySelectorAll('tbody tr')) {
          const guest = row.querySelector('td.guest');
          const dates = row.querySelector('td.dates');
          if (!guest) continue;
          const guestBox = guest.getBoundingClientRect();
          const nameRight = textRightIn(guest);
          if (nameRight > guestBox.right + 0.5) {
            pastCell.push({ name: guest.textContent?.trim().slice(0, 48), nameRight, cellRight: guestBox.right });
          }
          if (dates) {
            const datesLeft = textLeftIn(dates);
            if (nameRight > datesLeft - 0.5) {
              overlapDates.push({ name: guest.textContent?.trim().slice(0, 48), nameRight, datesLeft });
            }
          }
        }
        return { pastCell, overlapDates };
      }, stage.tableSel);
      const tag = `1280 ${scheme} stress ${stage.label}`;
      if (guestGeom.skip) fail(`${tag}: table not visible`);
      else if (guestGeom.pastCell.length) fail(`${tag}: guest past cell ${JSON.stringify(guestGeom.pastCell.slice(0, 2))}`);
      else if (guestGeom.overlapDates.length) fail(`${tag}: guest overlaps dates ${JSON.stringify(guestGeom.overlapDates.slice(0, 2))}`);
      else pass(`${tag}: guest names contained`);
      await ctx.close();
    }
  }

  const sierraPillStages = [
    { path: '/admin?stage=all&q=Sierra', label: 'all' },
    { path: '/admin?stage=overdue&q=Sierra', label: 'overdue' },
  ];
  for (const w of [1280, 1440]) {
    for (const scheme of ['light', 'dark']) {
      for (const stage of sierraPillStages) {
        const ctx = await browser.newContext({
          viewport: { width: w, height: 900 },
          colorScheme: scheme === 'light' ? 'light' : 'dark',
        });
        const p = await ctx.newPage();
        await p.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
        if (scheme === 'light') await setLightTheme(p);
        else await setDarkTheme(p);
        await p.fill('input[name="email"]', 'admin@example.com');
        await p.locator('form[action="/auth/test-login"] button[type="submit"]').click();
        await p.waitForURL('**/admin**');
        await p.goto(`${adminOrigin}${stage.path}`, { waitUntil: 'networkidle' });
        const geom = await p.evaluate(() => {
          const row = [...document.querySelectorAll('table.all-view tbody tr')].find((r) =>
            r.textContent?.includes('Sierra'),
          );
          if (!row) return { missing: true };
          const statusTd = row.querySelector('td .stcell')?.closest('td');
          const when = row.querySelector('td.when');
          if (!statusTd || !when) return { missing: true };
          const statusBox = statusTd.getBoundingClientRect();
          let whenTextLeft = when.getBoundingClientRect().right;
          const range = document.createRange();
          range.selectNodeContents(when);
          for (const rect of range.getClientRects()) whenTextLeft = Math.min(whenTextLeft, rect.left);
          const pastCell = [];
          let maxPillRight = statusBox.left;
          for (const pill of statusTd.querySelectorAll('.st, .od-pill')) {
            const pr = pill.getBoundingClientRect().right;
            maxPillRight = Math.max(maxPillRight, pr);
            if (pr > statusBox.right + 0.5) {
              pastCell.push({
                text: pill.textContent?.trim().slice(0, 48),
                pillRight: pr,
                cellRight: statusBox.right,
              });
            }
          }
          return {
            pastCell,
            pillOverlapsWhen: maxPillRight > whenTextLeft - 1,
            maxPillRight,
            whenTextLeft,
          };
        });
        const tag = `${w}px ${scheme} ${stage.label} Sierra`;
        if (geom.missing) fail(`${tag}: row missing`);
        else if (geom.pastCell.length) fail(`${tag}: pill past status cell ${JSON.stringify(geom.pastCell)}`);
        else if (geom.pillOverlapsWhen) {
          fail(`${tag}: pills overlap Updated (pillRight=${geom.maxPillRight} whenLeft=${geom.whenTextLeft})`);
        } else pass(`${tag}: pills contained, Updated clear`);
        await ctx.close();
      }
    }
  }

  const phoneCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' });
  const phonePage = await phoneCtx.newPage();
  await phonePage.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
  await phonePage.fill('input[name="email"]', 'admin@example.com');
  await phonePage.locator('form[action="/auth/test-login"] button[type="submit"]').click();
  await phonePage.waitForURL('**/admin**');
  await phonePage.goto(`${adminOrigin}/admin?q=Bravo`, { waitUntil: 'networkidle' });
  const phoneWrap = await phonePage.evaluate(() => {
    const contact = document.querySelector('table.todo-view td.contact .contact__val--phone');
    if (!contact) return { missing: true };
  const lh = parseFloat(getComputedStyle(contact).lineHeight) || 16;
    return { lines: Math.round(contact.getBoundingClientRect().height / lh), nowrap: getComputedStyle(contact).whiteSpace };
  });
  if (phoneWrap.missing) fail('Phone contact nowrap check: Bravo row missing');
  else if (phoneWrap.lines > 1.2) fail(`Phone wrapped to ${phoneWrap.lines} lines at 1280`);
  else pass('To do phone number single line at 1280');
  await phoneCtx.close();

  const rm = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  const rpage = await rm.newPage();
  await rpage.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
  await rpage.fill('input[name="email"]', 'admin@example.com');
  await rpage.locator('form[action="/auth/test-login"] button[type="submit"]').click();
  await rpage.waitForURL('**/admin**');
  await rpage.goto(`${adminOrigin}/admin?stage=all&q=Hotel`, { waitUntil: 'networkidle' });
  const pulseOff = await rpage.evaluate(() => {
    const el = document.querySelector('.s7-inhouse');
    if (!el) return { missing: true };
    return getComputedStyle(el, '::before').animationName;
  });
  if (pulseOff.missing) fail('In the house pill missing on All view');
  else if (pulseOff !== 'none') fail(`Reduced motion animation-name=${pulseOff}`);
  else pass('Reduced motion disables in-house pulse');
  await rpage.screenshot({ path: join(artifactsDir, 'in-house-reduced-motion.png'), fullPage: true });
  pass('Screenshot in-house-reduced-motion.png');
  await rm.close();

  ({ ctx: desk, page } = await loginDesk());
  await page.goto(`${adminOrigin}/admin/contacts`, { waitUntil: 'networkidle' });
  await setLightTheme(page);
  await assertLightBody(page, 'contacts-1280-light');
  const contactsHtml = await page.content();
  if (contactsHtml.includes('&lt;svg')) fail('Contacts list escaped SVG in state pills');
  else pass('Contacts state icons not escaped');
  await saveShot(page, 'contacts-1280-light.png');

  for (const { w, h, expect } of [
    { w: 390, h: 844, expect: 'cards' },
    { w: 1100, h: 900, expect: 'table' },
    { w: 1280, h: 900, expect: 'table' },
  ]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: 'light' });
    const p = await ctx.newPage();
    await p.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
    await p.fill('input[name="email"]', 'admin@example.com');
    await p.locator('form[action="/auth/test-login"] button[type="submit"]').click();
    await p.waitForURL('**/admin**');
    await p.goto(`${adminOrigin}/admin/contacts`, { waitUntil: 'networkidle' });
    const mode = await contactsSurfaceMode(p);
    if (mode !== expect) fail(`Contacts ${w}px: expected ${expect} only, got ${mode}`);
    else pass(`Contacts ${w}px: ${expect} only`);
    await ctx.close();
  }

  const contacts320 = await browser.newContext({ viewport: { width: 320, height: 844 }, colorScheme: 'light' });
  const c320 = await contacts320.newPage();
  await c320.goto(`${adminOrigin}/auth/login`, { waitUntil: 'networkidle' });
  await c320.fill('input[name="email"]', 'admin@example.com');
  await c320.locator('form[action="/auth/test-login"] button[type="submit"]').click();
  await c320.waitForURL('**/admin**');
  await c320.goto(`${adminOrigin}/admin/contacts`, { waitUntil: 'networkidle' });
  const contactsOverflow = await c320.evaluate(() => {
    const card = document.querySelector('.cards .card');
    if (!card) return { skip: true };
    const cardBox = card.getBoundingClientRect();
    let overflow = false;
    for (const dd of card.querySelectorAll('dd')) {
      const r = dd.getBoundingClientRect();
      if (r.right > cardBox.right + 1) overflow = true;
    }
    return { ok: !overflow, overflow };
  });
  await c320.screenshot({ path: join(artifactsDir, 'contacts-320-light.png'), fullPage: true });
  pass('Screenshot contacts-320-light.png');
  if (contactsOverflow.skip) fail('Contacts cards missing at 320');
  else if (!contactsOverflow.ok) fail('Contacts card values overflow at 320');
  else pass('Contacts card values contained at 320');
  await contacts320.close();

  await desk.close();
}