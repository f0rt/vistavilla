import { addDaysIso, getTodayIso, parseIsoDate } from './pricing.js';
import { formatStayNightsLabel } from './i18n.js';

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
 * }} hooks
 */
export function createDateRangePicker(hooks) {
  const root = document.getElementById('date-range-picker');
  const grid = document.getElementById('date-picker-grid');
  const monthLabel = document.getElementById('date-picker-month-label');
  const nightCountEl = document.getElementById('date-picker-night-count');
  const prevBtn = document.getElementById('date-picker-prev');
  const nextBtn = document.getElementById('date-picker-next');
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

  function lang() {
    return hooks.getLang() === 'en' ? 'en' : 'bg';
  }

  function todayIso() {
    return getTodayIso();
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

  function isDisabled(iso) {
    if (!iso || !parseIsoDate(iso)) return true;
    if (iso < todayIso()) return true;
    const ci = phase === 'checkout' ? pendingCheckin || hooks.getCheckin() : pendingCheckin;
    if (phase === 'checkout' && ci && iso <= ci) return true;
    return false;
  }

  /** Range cannot include a day that would be unselectable (past, etc.). */
  function rangeWouldCrossDisabled(fromIso, toIso) {
    if (!fromIso || !toIso || toIso <= fromIso) return true;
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
      hoverIso > pendingCheckin &&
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
    if (isDisabled(iso)) classes.push('cal-day--disabled');
    const start = rangeStartIso();
    const end = rangeEndIso();
    if (start && end && iso > start && iso < end) classes.push('cal-day--in-range');
    if (start && iso === start) {
      classes.push('cal-day--range-start');
      if (!end || end === start) classes.push('cal-day--range-end');
    }
    if (end && iso === end && end !== start) classes.push('cal-day--range-end');
    if (
      phase === 'checkout' &&
      pendingCheckin &&
      hoverIso &&
      hoverIso > pendingCheckin &&
      !rangeWouldCrossDisabled(pendingCheckin, hoverIso)
    ) {
      if (iso > pendingCheckin && iso < hoverIso) classes.push('cal-day--preview-in-range');
      if (iso === hoverIso) classes.push('cal-day--preview-end');
    }
    if (focusIso === iso) classes.push('cal-day--focused');
    return classes.join(' ');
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
        nightCountEl.hidden = false;
        if (nightsEl) {
          nightsEl.textContent = text;
          nightsEl.hidden = false;
        }
        return;
      }
    }
    nightCountEl.hidden = true;
    nightCountEl.textContent = '';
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

  function renderGrid() {
    monthLabel.textContent = monthTitle();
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
      btn.className = dayClasses(iso);
      btn.textContent = String(d);
      btn.dataset.iso = iso;
      btn.setAttribute('role', 'gridcell');
      btn.setAttribute('tabindex', focusIso === iso ? '0' : '-1');
      if (isDisabled(iso)) btn.disabled = true;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        selectDay(iso);
      });
      btn.addEventListener('mouseenter', () => {
        if (phase === 'checkout' && pendingCheckin) {
          hoverIso = iso;
          refreshDayClasses();
        }
      });
      cells.appendChild(btn);
    }
    grid.appendChild(cells);
    updateNightCount();
  }

  function refreshDayClasses() {
    grid.querySelectorAll('button[data-iso]').forEach((btn) => {
      const iso = btn.dataset.iso;
      if (!iso) return;
      btn.className = dayClasses(iso);
      btn.setAttribute('tabindex', focusIso === iso ? '0' : '-1');
    });
    updateNightCount();
  }

  function moveFocus(delta) {
    const iso = focusIso || pendingCheckin || hooks.getCheckin() || todayIso();
    let dt = parseIsoDate(iso);
    if (!dt) dt = parseIsoDate(todayIso());
    const next = addDaysIso(iso, delta);
    if (parseIsoDate(next).getUTCMonth() !== viewMonth || parseIsoDate(next).getUTCFullYear() !== viewYear) {
      viewYear = parseIsoDate(next).getUTCFullYear();
      viewMonth = parseIsoDate(next).getUTCMonth();
    }
    focusIso = next;
    renderGrid();
    const btn = grid.querySelector(`button[data-iso="${next}"]`);
    btn?.focus();
  }

  function selectDay(iso) {
    if (isDisabled(iso)) return;
    if (phase === 'checkin') {
      pendingCheckin = iso;
      phase = 'checkout';
      focusIso = iso;
      hooks.onCheckinOnly(iso);
      hoverIso = '';
      renderGrid();
      return;
    }
    const ci = pendingCheckin || hooks.getCheckin();
    if (!ci || iso <= ci || rangeWouldCrossDisabled(ci, iso)) return;
    hooks.onCommit(ci, iso);
    closePicker(true);
    focusAfterClose();
  }

  function openPicker(mode = 'checkin') {
    lastFocus = document.activeElement;
    open = true;
    root.hidden = false;
    document.body.classList.add('date-picker-open');
    const ci = hooks.getCheckin();
    const co = hooks.getCheckout();
    pendingCheckin = mode === 'checkout' && ci ? ci : '';
    phase = pendingCheckin ? 'checkout' : 'checkin';
    hoverIso = '';
    focusIso = pendingCheckin || ci || todayIso();
    setViewFromIso(focusIso);
    renderGrid();
    const btn = grid.querySelector(`button[data-iso="${focusIso}"]`);
    if (btn && !btn.disabled) btn.focus();
    else root.querySelector('.cal-day:not([disabled])')?.focus();
  }

  function closePicker(didComplete) {
    open = false;
    root.hidden = true;
    document.body.classList.remove('date-picker-open');
    hoverIso = '';
    phase = 'checkin';
    pendingCheckin = '';
    if (!didComplete) hooks.onClose();
  }

  function focusAfterClose() {
    const guest = document.querySelector('[data-guest-step="adults:-1"]');
    if (guest) guest.focus();
    else document.getElementById('inline-booking-cta')?.focus();
  }

  prevBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    viewMonth -= 1;
    if (viewMonth < 0) {
      viewMonth = 11;
      viewYear -= 1;
    }
    renderGrid();
  });
  nextBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    viewMonth += 1;
    if (viewMonth > 11) {
      viewMonth = 0;
      viewYear += 1;
    }
    renderGrid();
  });

  root.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closePicker(false);
      (lastFocus || document.querySelector('[data-date-trigger="hero-checkin"]'))?.focus();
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
  });

  document.addEventListener('click', (e) => {
    if (!open) return;
    if (root.contains(e.target)) return;
    if (e.target.closest('[data-date-trigger]')) return;
    closePicker(false);
  });

  return {
    open: openPicker,
    close: () => closePicker(false),
    isOpen: () => open,
    focusAfterClose,
    refreshNightCount: updateNightCount,
    completeAndFocus() {
      focusAfterClose();
    },
  };
}