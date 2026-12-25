import { SITE_CONFIG } from './config.js';
import { addDaysIso, parseIsoDate, promoLeadDays, sofiaTodayIso } from './pricing.js';
import { formatStayNightsLabel, TRANSLATIONS } from './i18n.js';
import { EVENTS_PAGE, eventsInMonth } from './events-data.js';

const WEEKDAYS_BG = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const WEEKDAYS_EN = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/**
 * @param {{
 *   getLang: () => 'bg'|'en',
 *   getCheckin: () => string,
 *   getCheckout: () => string,
 *   onCommit: (checkin: string, checkout: string) => void,
 *   onCheckinOnly: (checkin: string) => void,
 *   onClose: () => void,
 *   getMinBookingLeadDays: () => number,
 *   getAvailability: () => { loaded: boolean, loading?: boolean, failed?: boolean, unavailable: string[], from: string, to: string, windows?: {from:string,to:string}[] },
 *   onRefetchRequest?: (hint?: { viewYear: number, viewMonth: number }) => void,
 * }} hooks
 */
export function createDateRangePicker(hooks) {
  const root = document.getElementById('date-range-picker');
  const grid = document.getElementById('date-picker-grid');
  const monthLabel = document.getElementById('date-picker-month-label');
  const nightCountEl = document.getElementById('date-picker-night-count');
  const prevBtn = document.getElementById('date-picker-prev');
  const nextBtn = document.getElementById('date-picker-next');
  const anchor = document.getElementById('date-picker-anchor');
  const loadErrorEl = document.getElementById('date-picker-load-error');
  const legendEl = document.getElementById('date-picker-legend');
  const eventsBox = document.getElementById('date-picker-events');
  const eventsList = document.getElementById('date-picker-events-list');
  const eventsHeading = document.getElementById('date-picker-events-heading');
  const southEl = document.getElementById('date-picker-south');
  if (!root || !grid || !monthLabel) {
    return { open: () => {}, close: () => {}, isOpen: () => false };
  }

  let open = false;
  let viewYear = 0;
  let viewMonth = 0;
  let phase = 'checkin';
  let pendingCheckin = '';
  let hoverIso = '';
  let focusIso = '';
  let lastFocus = null;
  /** @type {{ checkin: string, cap: string, lastLegalCheckout: string, firstOutOfReach: string }|null} */
  let checkoutCtx = null;
  let openRefetchTimer = null;

  function lang() {
    return hooks.getLang() === 'en' ? 'en' : 'bg';
  }

  function dict() {
    return TRANSLATIONS[lang()];
  }

  function todayIso() {
    return sofiaTodayIso();
  }

  function minBookingLeadDays() {
    const n = hooks.getMinBookingLeadDays?.();
    return typeof n === 'number' && n >= 0 ? n : 0;
  }

  function minStayNights() {
    const n = SITE_CONFIG.minNights;
    return typeof n === 'number' && n > 0 ? n : 2;
  }

  function earliestCheckoutIso(checkinIso) {
    return addDaysIso(checkinIso, minStayNights());
  }

  function availability() {
    const raw = hooks.getAvailability?.();
    if (!raw) {
      return { loaded: false, unavailable: [], from: '', to: '' };
    }
    return {
      loaded: Boolean(raw.loaded),
      loading: Boolean(raw.loading),
      failed: Boolean(raw.failed),
      unavailable: Array.isArray(raw.unavailable) ? raw.unavailable : [],
      from: typeof raw.from === 'string' ? raw.from : '',
      to: typeof raw.to === 'string' ? raw.to : '',
      windows: Array.isArray(raw.windows) ? raw.windows : [],
    };
  }

  function unavailableSet() {
    return new Set(availability().unavailable);
  }

  function availabilityLoaded() {
    return availability().loaded;
  }

  function isUnavailableCheckinDay(iso) {
    if (!availabilityLoaded()) return false;
    return unavailableSet().has(iso);
  }

  function checkinHasLegalMinStay(iso) {
    if (!iso || !availabilityLoaded() || isPastOrLeadBlocked(iso) || isOutsideLoadedData(iso)) {
      return false;
    }
    if (unavailableSet().has(iso)) return false;
    const ctx = computeCheckoutContext(iso);
    return Boolean(ctx.lastLegalCheckout);
  }

  function isNoLegalMinStayCheckin(iso) {
    if (phase !== 'checkin' || !availabilityLoaded()) return false;
    if (isPastOrLeadBlocked(iso) || isOutsideLoadedData(iso)) return false;
    if (unavailableSet().has(iso)) return false;
    return !checkinHasLegalMinStay(iso);
  }

  function maxCheckoutIso(checkinIso) {
    if (!checkinIso || !availabilityLoaded()) return checkinIso;
    let cap = addDaysIso(checkinIso, 365);
    for (const d of availability().unavailable) {
      if (d >= checkinIso) {
        cap = d;
        break;
      }
    }
    let horizonEnd = '';
    const windows = availability().windows;
    if (windows.length) {
      for (const w of windows) {
        if (!horizonEnd || w.to > horizonEnd) horizonEnd = w.to;
      }
    } else {
      horizonEnd = availability().to;
    }
    if (horizonEnd) {
      const horizon = addDaysIso(horizonEnd, 1);
      if (horizon < cap) cap = horizon;
    }
    return cap;
  }

  function isIsoInLoadedWindows(iso) {
    if (!iso || !availabilityLoaded()) return false;
    const windows = availability().windows;
    if (windows.length) {
      return windows.some((w) => iso >= w.from && iso <= w.to);
    }
    const av = availability();
    return Boolean(av.from && av.to && iso >= av.from && iso <= av.to);
  }

  function isOutsideLoadedData(iso) {
    if (!iso || isPastOrLeadBlocked(iso)) return false;
    if (!availabilityLoaded()) return iso >= todayIso();
    return !isIsoInLoadedWindows(iso);
  }

  function computeCheckoutContext(checkinIso) {
    const cap = maxCheckoutIso(checkinIso);
    let lastLegalCheckout = '';
    let cur = earliestCheckoutIso(checkinIso);
    while (cur <= cap) {
      if (stayWouldConflict(checkinIso, cur)) break;
      lastLegalCheckout = cur;
      cur = addDaysIso(cur, 1);
    }
    const firstOutOfReach = lastLegalCheckout ? addDaysIso(lastLegalCheckout, 1) : addDaysIso(checkinIso, 1);
    return { cap, lastLegalCheckout, firstOutOfReach };
  }

  function ensureCheckoutCtx() {
    const ci = checkoutMinIso();
    if (phase === 'checkout' && ci && availabilityLoaded()) {
      if (!checkoutCtx || checkoutCtx.checkin !== ci) {
        checkoutCtx = { checkin: ci, ...computeCheckoutContext(ci) };
      }
    } else {
      checkoutCtx = null;
    }
  }

  function stayWouldConflict(ci, co) {
    if (!ci || !co || co < earliestCheckoutIso(ci) || !availabilityLoaded()) return true;
    for (const d of availability().unavailable) {
      if (ci <= d && d < co) return true;
    }
    return false;
  }

  function isCalendarBlockedDay(iso) {
    if (!iso || !availabilityLoaded()) return false;
    return unavailableSet().has(iso);
  }

  function isFadedOutOfReachCheckout(iso, checkinIso) {
    if (!iso || !checkinIso || iso < earliestCheckoutIso(checkinIso) || !availabilityLoaded()) return false;
    if (isLegalCheckoutDay(iso, checkinIso)) return false;
    if (unavailableSet().has(iso)) return false;
    const cap = maxCheckoutIso(checkinIso);
    return iso > cap;
  }

  function isBlockedCheckoutDay(iso, checkinIso) {
    if (!iso || !checkinIso || iso < earliestCheckoutIso(checkinIso)) return false;
    if (isLegalCheckoutDay(iso, checkinIso)) return false;
    if (isFadedOutOfReachCheckout(iso, checkinIso)) return false;
    ensureCheckoutCtx();
    const ctx = checkoutCtx;
    if (!ctx || ctx.checkin !== checkinIso || iso <= ctx.lastLegalCheckout) return false;
    return true;
  }

  function isOutOfReachCheckout(iso, checkinIso) {
    return isFadedOutOfReachCheckout(iso, checkinIso);
  }

  function isLegalCheckoutDay(iso, checkinIso) {
    if (!iso || !checkinIso || iso < earliestCheckoutIso(checkinIso) || !availabilityLoaded()) return false;
    if (isPastOrLeadBlocked(iso) || isOutsideLoadedData(iso)) return false;
    ensureCheckoutCtx();
    const ctx = checkoutCtx;
    if (!ctx || ctx.checkin !== checkinIso) return false;
    return iso <= ctx.lastLegalCheckout;
  }

  function checkinTooSoon(iso) {
    const minLead = minBookingLeadDays();
    if (minLead <= 0) return false;
    const lead = promoLeadDays(todayIso(), iso);
    return lead === null || lead < minLead;
  }

  function isoFromParts(y, m, d) {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function setViewFromIso(iso) {
    const dt = parseIsoDate(iso || todayIso());
    if (!dt) return;
    viewYear = dt.getUTCFullYear();
    viewMonth = dt.getUTCMonth();
  }

  function checkoutMinIso() {
    if (phase === 'checkout') return pendingCheckin || hooks.getCheckin();
    return pendingCheckin;
  }

  function isPastOrLeadBlocked(iso) {
    if (!iso || !parseIsoDate(iso)) return true;
    if (iso < todayIso()) return true;
    if (phase === 'checkin' && checkinTooSoon(iso)) return true;
    return false;
  }

  function isDisabled(iso) {
    if (isPastOrLeadBlocked(iso)) return true;
    if (isOutsideLoadedData(iso)) return true;
    if (!availabilityLoaded()) {
      return iso >= todayIso();
    }
    const ci = checkoutMinIso();
    if (phase === 'checkout' && ci && iso < earliestCheckoutIso(ci)) return true;
    if (phase === 'checkin' && (isUnavailableCheckinDay(iso) || isNoLegalMinStayCheckin(iso))) {
      return true;
    }
    if (phase === 'checkout' && ci) {
      if (isLegalCheckoutDay(iso, ci)) return false;
      if (isFadedOutOfReachCheckout(iso, ci)) return true;
      if (isBlockedCheckoutDay(iso, ci)) return true;
    }
    return false;
  }

  function isUnavailableStyled(iso) {
    if (!availabilityLoaded() || isPastOrLeadBlocked(iso)) return false;
    if (isNoLegalMinStayCheckin(iso)) return true;
    return isCalendarBlockedDay(iso);
  }

  function rangeWouldCrossDisabled(fromIso, toIso) {
    if (!fromIso || !toIso || toIso < earliestCheckoutIso(fromIso)) return true;
    if (!availabilityLoaded()) return true;
    if (stayWouldConflict(fromIso, toIso)) return true;
    const cap = maxCheckoutIso(fromIso);
    if (toIso > cap) return true;
    let cur = addDaysIso(fromIso, 1);
    while (cur < toIso) {
      if (cur < todayIso()) return true;
      cur = addDaysIso(cur, 1);
    }
    return false;
  }

  function rangeEndIso() {
    const co = hooks.getCheckout();
    if (
      phase === 'checkout' &&
      hoverIso &&
      pendingCheckin &&
      hoverIso >= earliestCheckoutIso(pendingCheckin) &&
      !rangeWouldCrossDisabled(pendingCheckin, hoverIso)
    ) {
      return hoverIso;
    }
    if (co && hooks.getCheckin() && co > hooks.getCheckin()) return co;
    return '';
  }

  function rangeStartIso() {
    if (pendingCheckin) return pendingCheckin;
    return hooks.getCheckin();
  }

  function dayClasses(iso) {
    const classes = ['cal-day'];
    const start = rangeStartIso();
    const end = rangeEndIso();
    const isStart = start && iso === start;
    const ci = checkoutMinIso();
    const fadedReach = phase === 'checkout' && ci && isFadedOutOfReachCheckout(iso, ci);
    const blockedCo = phase === 'checkout' && ci && isBlockedCheckoutDay(iso, ci);
    const showStrike = (isUnavailableStyled(iso) || blockedCo) && !isStart && !fadedReach;
    const unavailable = showStrike;
    if (unavailable) classes.push('cal-day--unavailable');
    else if ((isDisabled(iso) || fadedReach) && !isStart) classes.push('cal-day--disabled');
    if (start && end && iso > start && iso < end) classes.push('cal-day--in-range');
    if (isStart) {
      classes.push('cal-day--range-start');
      if (!end || end === start) classes.push('cal-day--range-end');
    }
    if (end && iso === end && end !== start) classes.push('cal-day--range-end');
    if (
      phase === 'checkout' &&
      pendingCheckin &&
      hoverIso &&
      hoverIso >= earliestCheckoutIso(pendingCheckin) &&
      !rangeWouldCrossDisabled(pendingCheckin, hoverIso)
    ) {
      if (iso > pendingCheckin && iso < hoverIso) {
        classes.push('cal-day--preview-in-range');
      }
      if (iso === hoverIso) {
        classes.push('cal-day--preview-end');
        classes.push('cal-day--range-end');
      }
    }
    if (focusIso === iso) classes.push('cal-day--focused');
    return classes.join(' ');
  }

  function dayAriaLabel(iso, dayNum) {
    const t = dict();
    const bits = [String(dayNum)];
    const ci = checkoutMinIso();
    const start = rangeStartIso();
    const blockedCo = phase === 'checkout' && ci && isBlockedCheckoutDay(iso, ci);
    const unavailable = isUnavailableStyled(iso) || blockedCo;
    if (phase === 'checkout' && start && iso === start) {
      bits.push(
        t.datePickerDaySelectedArrival || (lang() === 'bg' ? 'избрано пристигане' : 'selected arrival'),
      );
      return bits.join(', ');
    }
    if (unavailable) {
      bits.push(t.datePickerDayUnavailable || (lang() === 'bg' ? 'недостъпна' : 'unavailable'));
      return bits.join(', ');
    }
    if (phase === 'checkout' && start && iso === addDaysIso(start, 1)) {
      bits.push(
        t.datePickerDayMinStay || (lang() === 'bg' ? 'минимум 2 нощувки' : '2-night minimum'),
      );
      return bits.join(', ');
    }
    if (phase === 'checkout' && ci && isFadedOutOfReachCheckout(iso, ci)) {
      bits.push(t.datePickerDayOutOfReach || (lang() === 'bg' ? 'извън обхват' : 'checkout out of reach'));
    } else if (isDisabled(iso)) {
      if (isOutsideLoadedData(iso) && availabilityLoaded()) {
        bits.push(t.datePickerLoading || (lang() === 'bg' ? 'зареждане' : 'loading'));
      } else {
        bits.push(t.datePickerDayPast || (lang() === 'bg' ? 'недостъпна' : 'not selectable'));
      }
    }
    return bits.join(', ');
  }

  function updateLegendCopy() {
    if (!legendEl) return;
    const t = dict();
    legendEl.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key && typeof t[key] === 'string') el.textContent = t[key];
    });
  }

  function availabilityMeta() {
    return hooks.getAvailability?.() || {};
  }

  function updateLoadError() {
    if (!loadErrorEl) return;
    const t = dict();
    if (!open) {
      loadErrorEl.textContent = '';
      loadErrorEl.hidden = true;
      loadErrorEl.querySelector?.('[data-load-retry]')?.remove();
      return;
    }
    const meta = availabilityMeta();
    if (meta.loading) {
      loadErrorEl.textContent = t.datePickerLoading || 'Loading…';
      loadErrorEl.hidden = false;
      return;
    }
    if (availabilityLoaded()) {
      loadErrorEl.textContent = '';
      loadErrorEl.hidden = true;
      return;
    }
    if (meta.failed) {
      loadErrorEl.innerHTML = '';
      const span = document.createElement('span');
      span.textContent = t.datePickerLoadError || '';
      loadErrorEl.appendChild(span);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'date-picker__retry link-btn';
      btn.dataset.loadRetry = '1';
      btn.textContent = t.datePickerRetry || 'Try again';
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        hooks.onRefetchRequest?.({ viewYear, viewMonth, force: true });
      });
      loadErrorEl.appendChild(document.createTextNode(' '));
      loadErrorEl.appendChild(btn);
      loadErrorEl.hidden = false;
      return;
    }
    loadErrorEl.textContent = t.datePickerLoading || 'Loading…';
    loadErrorEl.hidden = false;
  }

  function updateNavLabels() {
    const t = dict();
    if (prevBtn) prevBtn.setAttribute('aria-label', t.datePickerPrevMonth || 'Previous month');
    if (nextBtn) nextBtn.setAttribute('aria-label', t.datePickerNextMonth || 'Next month');
    updateLegendCopy();
    updateLoadError();
    grid.querySelectorAll('button[data-iso]').forEach((btn) => {
      const iso = btn.dataset.iso;
      if (!iso) return;
      btn.setAttribute('aria-label', dayAriaLabel(iso, parseInt(iso.slice(-2), 10)));
    });
  }

  function updateNightCount() {
    const start = rangeStartIso();
    const end = rangeEndIso();
    const nightsEl = document.getElementById('hero-date-nights');
    if (!nightCountEl) return;
    if (start && end) {
      const n = Math.round((parseIsoDate(end).getTime() - parseIsoDate(start).getTime()) / 86400000);
      if (n > 0) {
        const text = formatStayNightsLabel(n, lang());
        nightCountEl.textContent = text;
        nightCountEl.classList.remove('date-picker__nights--empty');
        nightCountEl.setAttribute('aria-hidden', 'false');
        if (nightsEl) {
          nightsEl.textContent = text;
          nightsEl.hidden = false;
        }
        return;
      }
    }
    const rules = hooks.getPickerRulesText?.() || '';
    if (rules) {
      nightCountEl.textContent = rules;
      nightCountEl.classList.remove('date-picker__nights--empty');
      nightCountEl.setAttribute('aria-hidden', 'false');
      if (nightsEl && !hooks.getCheckout()) {
        nightsEl.hidden = true;
        nightsEl.textContent = '';
      }
      return;
    }
    nightCountEl.textContent = '\u00a0';
    nightCountEl.classList.add('date-picker__nights--empty');
    nightCountEl.setAttribute('aria-hidden', 'true');
    if (nightsEl && !hooks.getCheckout()) {
      nightsEl.hidden = true;
      nightsEl.textContent = '';
    }
  }

  function monthTitle() {
    const dt = new Date(Date.UTC(viewYear, viewMonth, 1));
    const locale = lang() === 'bg' ? 'bg-BG' : 'en-GB';
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(dt);
  }

  function ensureDayInScrollView(iso) {
    const bodyEl = document.getElementById('date-picker-body');
    const btn = grid.querySelector(`button[data-iso="${iso}"]`);
    if (!bodyEl || !btn) return;
    const bodyR = bodyEl.getBoundingClientRect();
    const r = btn.getBoundingClientRect();
    if (r.bottom > bodyR.bottom) bodyEl.scrollTop += r.bottom - bodyR.bottom + 4;
    if (r.top < bodyR.top) bodyEl.scrollTop -= bodyR.top - r.top + 4;
  }

  function syncDayButtonState(btn, iso) {
    btn.className = dayClasses(iso);
    btn.setAttribute('tabindex', focusIso === iso ? '0' : '-1');
    const start = rangeStartIso();
    const ci = checkoutMinIso();
    const legalCheckout = phase === 'checkout' && ci && isLegalCheckoutDay(iso, ci);
    const disable = isDisabled(iso) && !legalCheckout && !(start && iso === start);
    btn.disabled = disable;
    if (disable) btn.setAttribute('aria-disabled', 'true');
    else btn.removeAttribute('aria-disabled');
    const dayNum = parseInt(iso.slice(-2), 10);
    btn.setAttribute('aria-label', dayAriaLabel(iso, dayNum));
  }

  function renderGrid() {
    ensureCheckoutCtx();
    monthLabel.textContent = monthTitle();
    updateNavLabels();
    grid.innerHTML = '';
    const weekdays = lang() === 'bg' ? WEEKDAYS_BG : WEEKDAYS_EN;
    const head = document.createElement('div');
    head.className = 'date-picker__weekdays';
    head.setAttribute('aria-hidden', 'true');
    head.innerHTML = weekdays.map((d) => `<span>${d}</span>`).join('');
    grid.appendChild(head);

    const cells = document.createElement('div');
    cells.className = 'date-picker__cells';
    cells.setAttribute('role', 'grid');
    cells.setAttribute('aria-label', monthTitle());

    const first = new Date(Date.UTC(viewYear, viewMonth, 1));
    const startPad = (first.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();

    for (let i = 0; i < startPad; i += 1) {
      const spacer = document.createElement('span');
      spacer.className = 'cal-day cal-day--pad';
      spacer.setAttribute('aria-hidden', 'true');
      cells.appendChild(spacer);
    }

    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = isoFromParts(viewYear, viewMonth, d);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = String(d);
      btn.dataset.iso = iso;
      btn.setAttribute('role', 'gridcell');
      syncDayButtonState(btn, iso);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        selectDay(iso);
      });
      btn.addEventListener('mouseenter', () => {
        if (phase === 'checkout' && pendingCheckin) {
          hoverIso = iso;
          ensureDayInScrollView(iso);
          refreshDayClasses();
        }
      });
      cells.appendChild(btn);
    }
    cells.addEventListener('mouseleave', (e) => {
      if (e.relatedTarget && cells.contains(e.relatedTarget)) return;
      if (phase === 'checkout' && hoverIso) {
        hoverIso = '';
        refreshDayClasses();
      }
    });
    grid.appendChild(cells);
    updateNightCount();
    updateLoadError();
    renderMonthEvents();
  }

  function renderMonthEvents() {
    if (!eventsBox || !eventsList) return;
    const arrivalPicked = Boolean(hooks.getCheckin() || pendingCheckin);
    if (arrivalPicked) {
      eventsBox.hidden = true;
      eventsList.replaceChildren();
      return;
    }
    const items = eventsInMonth(viewYear, viewMonth);
    if (!items.length) {
      eventsBox.hidden = true;
      eventsList.replaceChildren();
      return;
    }
    if (eventsHeading) {
      eventsHeading.textContent = EVENTS_PAGE[lang()].calendarHeading;
    }
    eventsList.replaceChildren();
    for (const ev of items) {
      const line = ev[lang()].calendarLine;
      const p = document.createElement('p');
      p.className = 'date-picker__events-line';
      const colon = line.indexOf(':');
      if (colon > 0) {
        const dateSpan = document.createElement('span');
        dateSpan.className = 'date-range';
        dateSpan.textContent = line.slice(0, colon);
        p.appendChild(dateSpan);
        p.appendChild(document.createTextNode(line.slice(colon)));
      } else {
        p.textContent = line;
      }
      eventsList.appendChild(p);
    }
    eventsBox.hidden = false;
  }

  function refreshDayClasses() {
    ensureCheckoutCtx();
    grid.querySelectorAll('button[data-iso]').forEach((btn) => {
      const iso = btn.dataset.iso;
      if (!iso) return;
      syncDayButtonState(btn, iso);
    });
    updateNightCount();
  }

  function focusDayButton(iso) {
    if (iso) focusIso = iso;
    requestAnimationFrame(() => {
      let btn = focusIso ? grid.querySelector(`button[data-iso="${focusIso}"]`) : null;
      if (!btn || btn.disabled) {
        btn = grid.querySelector('.date-picker__cells button[data-iso]:not([disabled])');
      }
      btn?.focus({ preventScroll: true });
    });
  }

  function firstFocusableInPicker() {
    const days = grid.querySelector('.date-picker__cells button[data-iso]:not([disabled])');
    return days || prevBtn || nextBtn;
  }

  function focusablesInPicker() {
    return [...root.querySelectorAll('button')].filter((el) => {
      if (el.disabled) return false;
      if (el.getAttribute('tabindex') === '-1') return false;
      return true;
    });
  }

  function moveFocus(delta) {
    const iso = focusIso || pendingCheckin || hooks.getCheckin() || todayIso();
    const next = addDaysIso(iso, delta);
    if (parseIsoDate(next).getUTCMonth() !== viewMonth || parseIsoDate(next).getUTCFullYear() !== viewYear) {
      viewYear = parseIsoDate(next).getUTCFullYear();
      viewMonth = parseIsoDate(next).getUTCMonth();
    }
    focusIso = next;
    renderGrid();
    focusDayButton(focusIso);
  }

  function preferFocusAfterCheckin(iso) {
    const next = earliestCheckoutIso(iso);
    focusIso = !isDisabled(next) ? next : iso;
  }

  function selectDay(iso) {
    if (!pickerPointerReady) return;
    const ci = checkoutMinIso();
    const legalCheckout = phase === 'checkout' && ci && isLegalCheckoutDay(iso, ci);
    if (isDisabled(iso) && !(pendingCheckin && iso === pendingCheckin) && !legalCheckout) return;
    if (phase === 'checkin') {
      pendingCheckin = iso;
      phase = 'checkout';
      hooks.onCheckinOnly(iso);
      hoverIso = '';
      preferFocusAfterCheckin(iso);
      renderGrid();
      focusDayButton(focusIso);
      return;
    }
    const checkinIso = pendingCheckin || hooks.getCheckin();
    if (!checkinIso || iso < earliestCheckoutIso(checkinIso) || rangeWouldCrossDisabled(checkinIso, iso)) {
      return;
    }
    hooks.onCommit(checkinIso, iso);
    closePicker(true);
    focusAfterClose();
  }

  const MIN_PICKER_VIEW_PX = 340;
  const PICKER_SCROLL_MARGIN_PX = 12;

  const SCROLL_SETTLE_MAX_MS = 400;
  let pickerPointerReady = true;
  let scrollSettleGen = 0;
  let pinDatesUnderHeader = false;
  let lastPointerType = 'mouse';
  let touchGestureUntil = 0;
  /** On touch, a focus ring on a day looks like a chosen date, so focus stays on the date field. */
  let openedByTouch = false;

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') {
        lastPointerType = 'touch';
        touchGestureUntil = Date.now() + 1000;
      } else if (Date.now() > touchGestureUntil) {
        lastPointerType = e.pointerType || 'mouse';
      }
    },
    true,
  );

  function headerBottomPx() {
    return document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 8;
  }

  function isCoarsePointer() {
    return Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);
  }

  function firstPickableIsoInView() {
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const start = rangeStartIso();
    const ci = checkoutMinIso();
    for (let d = 1; d <= daysInMonth; d += 1) {
      const iso = isoFromParts(viewYear, viewMonth, d);
      const legalCheckout = phase === 'checkout' && ci && isLegalCheckoutDay(iso, ci);
      const disable = isDisabled(iso) && !legalCheckout && !(start && iso === start);
      if (!disable) return iso;
    }
    return '';
  }

  function preferredFocusIso() {
    const chosen = pendingCheckin || hooks.getCheckin();
    if (chosen) return chosen;
    return firstPickableIsoInView() || todayIso();
  }

  /** Put the date fields just under the sticky header so the open calendar has room. */
  function scrollDatesUnderHeader() {
    if (!anchor) return false;
    const minFieldTop = headerBottomPx() + 4;
    const rect = anchor.getBoundingClientRect();
    const delta = rect.top - minFieldTop;
    if (Math.abs(delta) <= 1) return false;
    scrollWindowNow(window.scrollY + delta);
    return true;
  }

  function scrollWindowNow(top) {
    const rootEl = document.documentElement;
    const prev = rootEl.style.scrollBehavior;
    rootEl.style.scrollBehavior = 'auto';
    window.scrollTo({ top, behavior: 'auto' });
    rootEl.style.scrollBehavior = prev;
  }

  /** Scroll the window (never .sel) only by the shortfall below the anchor; never under the header. */
  function scrollWindowForPickerRoom() {
    if (!anchor) return false;
    const margin = 8;
    const rect = anchor.getBoundingClientRect();
    const needH = Math.max(MIN_PICKER_VIEW_PX, root.offsetHeight || 0);
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    if (spaceBelow >= needH) return false;
    const shortfall = needH - spaceBelow + PICKER_SCROLL_MARGIN_PX;
    const minFieldTop = headerBottomPx() + 4;
    let scrollDelta = shortfall;
    const maxDown = Math.max(0, rect.top - minFieldTop);
    if (scrollDelta > maxDown) scrollDelta = maxDown;
    if (scrollDelta <= 1) return false;
    scrollWindowNow(window.scrollY + scrollDelta);
    return true;
  }

  function markPickerNotReady() {
    pickerPointerReady = false;
    root.style.pointerEvents = 'none';
    root.dataset.scrollSettled = '0';
  }

  function markPickerReady() {
    positionPortal();
    pickerPointerReady = true;
    root.style.pointerEvents = '';
    root.dataset.scrollSettled = '1';
  }

  /** Wait until window scroll finishes (scrollend, or scrollY stable 2 frames, max 400ms). */
  function afterWindowScrollSettles(callback) {
    const gen = (scrollSettleGen += 1);
    const startedY = window.scrollY;
    let done = false;
    let stableFrames = 0;
    let lastY = window.scrollY;
    let rafId = 0;
    let maxTimer = 0;

    const finish = () => {
      if (done || gen !== scrollSettleGen) return;
      done = true;
      window.removeEventListener('scrollend', onScrollEnd);
      if (maxTimer) window.clearTimeout(maxTimer);
      if (rafId) cancelAnimationFrame(rafId);
      callback();
    };

    const onScrollEnd = () => finish();

    const poll = () => {
      if (done || gen !== scrollSettleGen) return;
      const y = window.scrollY;
      if (y === lastY) {
        stableFrames += 1;
        if (stableFrames >= 2) {
          finish();
          return;
        }
      } else {
        stableFrames = 0;
        lastY = y;
      }
      rafId = requestAnimationFrame(poll);
    };

    if (typeof window.onscrollend !== 'undefined') {
      window.addEventListener('scrollend', onScrollEnd, { once: true });
    }
    maxTimer = window.setTimeout(finish, SCROLL_SETTLE_MAX_MS);
    rafId = requestAnimationFrame(poll);
  }

  function beginOpenPositioning(didScroll, focusIsoAfter, skipFocus) {
    markPickerNotReady();
    const finish = () => {
      markPickerReady();
      if (!skipFocus) focusDayButton(focusIsoAfter);
    };
    if (!didScroll) {
      finish();
      return;
    }
    afterWindowScrollSettles(finish);
  }

  function positionPortal() {
    if (!anchor || !root.classList.contains('date-picker--portal')) return;
    const bodyEl = document.getElementById('date-picker-body');
    const headEl = root.querySelector('.date-picker__head');
    const margin = 8;
    const minTop = Math.max(margin, headerBottomPx() + 4);
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(rect.width, window.innerWidth - margin * 2);
    let left = rect.left;
    if (left + width > window.innerWidth - margin) left = window.innerWidth - margin - width;
    if (left < margin) left = margin;
    root.style.width = `${width}px`;
    root.style.left = `${left}px`;

    const topBelow = Math.max(rect.bottom + 4, minTop);
    root.style.top = `${topBelow}px`;
    const pickerH = root.offsetHeight || MIN_PICKER_VIEW_PX;
    const needH = Math.min(pickerH, MIN_PICKER_VIEW_PX);
    const spaceBelow = window.innerHeight - margin - topBelow;
    const spaceAbove = rect.top - minTop - 4;

    let top = topBelow;
    if (spaceBelow < needH && spaceAbove > spaceBelow && spaceAbove >= needH) {
      top = Math.max(minTop, rect.top - 4 - pickerH);
    }
    root.style.top = `${top}px`;
    const maxRootH = Math.ceil(window.innerHeight - margin - top);
    const headH = headEl?.offsetHeight ?? 0;
    const loadErrH = loadErrorEl && !loadErrorEl.hidden ? loadErrorEl.offsetHeight + 8 : 0;
    const pad = 16;
    if (bodyEl) {
      bodyEl.style.maxHeight = '';
      bodyEl.style.overflow = 'visible';
    }
    if (southEl) {
      southEl.style.maxHeight = '';
      southEl.style.minHeight = '';
      southEl.style.flexShrink = '0';
      southEl.style.overflowY = 'hidden';
    }
    root.style.maxHeight = 'none';
    const pickerNatural = root.scrollHeight;
    const bodyH = bodyEl?.offsetHeight ?? 0;
    const southBudget = Math.max(0, Math.ceil(maxRootH - headH - bodyH - loadErrH - pad));
    const southNatural = southEl?.scrollHeight ?? 0;
    const slack = pad;
    const canScrollSouth = southBudget >= Math.min(southNatural, 64);
    if (pickerNatural > maxRootH + slack) {
      root.style.maxHeight = `${maxRootH}px`;
      if (southEl && canScrollSouth) {
        southEl.style.flexShrink = '1';
        southEl.style.maxHeight = `${southBudget}px`;
        southEl.style.overflowY = 'auto';
      } else if (southEl) {
        southEl.style.minHeight = `${southNatural}px`;
      }
    } else {
      root.style.maxHeight = `${Math.max(maxRootH, pickerNatural)}px`;
      if (southEl) southEl.style.minHeight = `${southNatural}px`;
    }
  }

  let portalListenersAttached = false;

  function attachPortal() {
    if (root.parentElement !== document.body) document.body.appendChild(root);
    root.classList.add('date-picker--portal');
    if (!portalListenersAttached) {
      window.addEventListener('scroll', positionPortal, true);
      window.addEventListener('resize', positionPortal);
      portalListenersAttached = true;
    }
  }

  function detachPortalListeners() {
    window.removeEventListener('scroll', positionPortal, true);
    window.removeEventListener('resize', positionPortal);
    portalListenersAttached = false;
  }

  function monthOutsideAvailabilityWindow() {
    if (!availabilityLoaded()) return true;
    const monthStart = isoFromParts(viewYear, viewMonth, 1);
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    let monthEnd = isoFromParts(viewYear, viewMonth, daysInMonth);
    const today = todayIso();
    const from = monthStart < today ? today : monthStart;
    if (from > monthEnd) return false;
    let cur = from;
    while (cur <= monthEnd) {
      if (!isIsoInLoadedWindows(cur)) return true;
      cur = addDaysIso(cur, 1);
    }
    return false;
  }

  function clearOpenRefetchTimer() {
    if (openRefetchTimer) {
      clearInterval(openRefetchTimer);
      openRefetchTimer = null;
    }
  }

  function startOpenRefetchTimer() {
    clearOpenRefetchTimer();
    openRefetchTimer = setInterval(() => {
      if (open) requestAvailabilityIfNeeded(true);
    }, 30000);
  }

  function requestAvailabilityIfNeeded(force = false) {
    const meta = availabilityMeta();
    if (meta.loading && !force) return;
    const staleMs = Date.now() - (meta.fetchedAt || 0);
    const stale = force || !availabilityLoaded() || staleMs > 30000;
    if (!stale && !monthOutsideAvailabilityWindow()) return;
    hooks.onRefetchRequest?.({ viewYear, viewMonth, force });
  }

  function openPicker(mode = 'checkin', opts = {}) {
    lastFocus = document.activeElement;
    open = true;
    attachPortal();
    root.hidden = false;
    document.body.classList.add('date-picker-open');
    const ci = hooks.getCheckin();
    const co = hooks.getCheckout();
    pendingCheckin = mode === 'checkout' && ci ? ci : '';
    phase = pendingCheckin ? 'checkout' : 'checkin';
    hoverIso = '';
    pinDatesUnderHeader = Boolean(opts.pinDatesUnderHeader);
    const month = typeof opts.month === 'string' ? opts.month : '';
    if (/^\d{4}-\d{2}$/.test(month)) {
      viewYear = Number(month.slice(0, 4));
      viewMonth = Number(month.slice(5, 7)) - 1;
    } else {
      setViewFromIso(pendingCheckin || ci || todayIso());
    }
    focusIso = preferredFocusIso();
    requestAvailabilityIfNeeded(false);
    startOpenRefetchTimer();
    renderGrid();
    updateNightCount();
    const focusAfterOpen = preferredFocusIso();
    focusIso = focusAfterOpen;
    let didScroll = false;
    const fromTouch =
      Boolean(opts.fromTouch) ||
      lastPointerType === 'touch' ||
      Date.now() < touchGestureUntil ||
      isCoarsePointer();
    openedByTouch = fromTouch;
    const skipWindowScroll = fromTouch && !pinDatesUnderHeader;
    if (pinDatesUnderHeader) {
      didScroll = scrollDatesUnderHeader();
    } else if (!skipWindowScroll) {
      didScroll = scrollWindowForPickerRoom();
    }
    if (fromTouch && pinDatesUnderHeader) {
      document.querySelector('[data-date-trigger="hero-checkin"]')?.focus({ preventScroll: true });
    }
    beginOpenPositioning(didScroll, focusAfterOpen, fromTouch);
  }

  function closePicker(didComplete) {
    scrollSettleGen += 1;
    clearOpenRefetchTimer();
    open = false;
    root.hidden = true;
    document.body.classList.remove('date-picker-open');
    root.dataset.scrollSettled = '0';
    detachPortalListeners();
    hoverIso = '';
    phase = 'checkin';
    pendingCheckin = '';
    pinDatesUnderHeader = false;
    if (!didComplete) hooks.onClose();
  }

  function focusAfterClose() {
    const checkoutTrig = document.querySelector('[data-date-trigger="hero-checkout"]');
    const checkinTrig = document.querySelector('[data-date-trigger="hero-checkin"]');
    const cta = document.getElementById('inline-booking-cta');
    const target = checkoutTrig || checkinTrig || cta;
    target?.focus({ preventScroll: true });
  }

  function handlePickerKeydown(e) {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closePicker(false);
      const field =
        lastFocus?.matches?.('[data-date-trigger]')
          ? lastFocus
          : document.querySelector('[data-date-trigger="hero-checkin"]');
      field?.focus({ preventScroll: true });
      return;
    }
    if (e.key === 'Tab') {
      const items = focusablesInPicker();
      if (items.length === 0 || !root.contains(document.activeElement)) return;
      let idx = items.indexOf(document.activeElement);
      if (idx < 0) {
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0]).focus({ preventScroll: true });
        return;
      }
      if (e.shiftKey) {
        if (idx === 0) {
          e.preventDefault();
          items[items.length - 1].focus({ preventScroll: true });
        }
      } else if (idx === items.length - 1) {
        e.preventDefault();
        items[0].focus({ preventScroll: true });
      }
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      moveFocus(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      moveFocus(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveFocus(-7);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveFocus(7);
    } else if (e.key === 'Enter' || e.key === ' ') {
      const t = e.target;
      if (t?.dataset?.iso) {
        e.preventDefault();
        selectDay(t.dataset.iso);
      }
    }
  }

  document.addEventListener('keydown', handlePickerKeydown, true);

  prevBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    viewMonth -= 1;
    if (viewMonth < 0) {
      viewMonth = 11;
      viewYear -= 1;
    }
    if (monthOutsideAvailabilityWindow()) requestAvailabilityIfNeeded();
    renderGrid();
    positionPortal();
    (firstFocusableInPicker() || prevBtn)?.focus({ preventScroll: true });
  });
  nextBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    viewMonth += 1;
    if (viewMonth > 11) {
      viewMonth = 0;
      viewYear += 1;
    }
    if (monthOutsideAvailabilityWindow()) requestAvailabilityIfNeeded();
    renderGrid();
    positionPortal();
    (firstFocusableInPicker() || nextBtn)?.focus({ preventScroll: true });
  });

  function shouldIgnoreOutsideDismiss(e) {
    if (!open || !pickerPointerReady) return true;
    if (root.contains(e.target)) return true;
    if (e.target.closest('[data-date-trigger]')) return true;
    return false;
  }

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!open || pickerPointerReady) return;
      if (root.contains(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.target.closest('[data-date-trigger]')) return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );

  loadErrorEl?.addEventListener('click', (e) => {
    if (e.target?.closest?.('[data-load-retry]')) {
      e.stopPropagation();
    }
  });

  document.addEventListener('click', (e) => {
    if (shouldIgnoreOutsideDismiss(e)) return;
    if (e.target?.closest?.('[data-load-retry]')) return;
    closePicker(false);
  });

  return {
    open: openPicker,
    close: () => closePicker(false),
    isOpen: () => open,
    focusAfterClose,
    refreshNightCount: updateNightCount,
    refreshA11y: () => {
      updateNavLabels();
      updateNightCount();
    },
    refreshAvailability() {
      if (open) {
        renderGrid();
        if (pinDatesUnderHeader) scrollDatesUnderHeader();
        positionPortal();
        const activeIso = document.activeElement?.dataset?.iso;
        if (!activeIso && !openedByTouch) {
          const next = preferredFocusIso();
          if (next) focusDayButton(next);
        }
      } else {
        updateLoadError();
      }
    },
    completeAndFocus() {
      focusAfterClose();
    },
  };
}