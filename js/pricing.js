import { SITE_CONFIG } from './config.js';

/**
 * Parse a YYYY-MM-DD string into a UTC Date at midnight to avoid timezone DST bugs.
 * @param {string} iso
 * @returns {Date|null}
 */
export function parseIsoDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt;
}

/**
 * Format a local Date object as YYYY-MM-DD.
 * @param {Date} date
 * @returns {string}
 */
export function toIsoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Add days to a YYYY-MM-DD date string.
 * @param {string} iso
 * @param {number} days
 * @returns {string}
 */
export function addDaysIso(iso, days) {
  const dt = parseIsoDate(iso);
  if (!dt) return '';
  dt.setUTCDate(dt.getUTCDate() + days);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Return today's date in YYYY-MM-DD (local time).
 * @returns {string}
 */
export function getTodayIso() {
  return toIsoDate(new Date());
}

/** Today as YYYY-MM-DD in Europe/Sofia (booking date for promo lead time). */
export function sofiaTodayIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Calendar days from booking ISO to arrival ISO (both YYYY-MM-DD).
 * @param {string} bookingIso
 * @param {string} arrivalIso
 */
/** Calendar-day difference (YYYY-MM-DD), independent of DST. */
export function promoLeadDays(bookingIso, arrivalIso) {
  const b = parseIsoDate(bookingIso);
  const a = parseIsoDate(arrivalIso);
  if (!b || !a) return null;
  const t1 = Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate());
  const t2 = Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate());
  return Math.round((t2 - t1) / 86400000);
}

/**
 * Format an ISO date nicely for BG or EN display (e.g. "12 яну 2027" / "12 Jan 2027").
 * @param {string} iso
 * @param {'bg'|'en'} lang
 * @returns {string}
 */
export function formatHumanDate(iso, lang = 'bg') {
  const dt = parseIsoDate(iso);
  if (!dt) return '';
  const locale = lang === 'bg' ? 'bg-BG' : 'en-GB';
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

/**
 * Round money to nearest cent (half euros supported).
 * @param {number} amount
 * @returns {number}
 */
export function roundMoney(amount) {
  return Math.round(amount * 100) / 100;
}

/**
 * Format Euro amount cleanly without trailing .00; uses non-breaking spaces in the amount.
 * @param {number} amount
 * @param {'bg'|'en'} lang
 * @returns {string}
 */
export function formatEur(amount, lang = 'bg') {
  const rounded = roundMoney(amount);
  const centsPart = Math.round(Math.abs(rounded) * 100) % 100;
  const hasCents = centsPart !== 0;
  const sign = rounded < 0 ? '−' : '';
  const abs = Math.abs(rounded);

  if (lang === 'bg') {
    const whole = Math.floor(abs);
    const wholeGrouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
    const body = hasCents
      ? `${wholeGrouped},${String(centsPart).padStart(2, '0')}`
      : wholeGrouped;
    return `${sign}€${body}`;
  }

  let formatted = new Intl.NumberFormat('en-IE', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(abs);
  formatted = formatted.replace(/ /g, '\u00A0');
  return `${sign}€${formatted}`;
}

/**
 * Format approximate BGN amount from EUR using the fixed peg (1 EUR = 1.95583 BGN).
 * @param {number} eurAmount
 * @param {'bg'|'en'} lang
 * @returns {string}
 */
export function formatBgnFromEur(eurAmount, lang = 'bg') {
  const bgn = Math.round(eurAmount * SITE_CONFIG.pricing.eurToBgn);
  const formatted = new Intl.NumberFormat(lang === 'bg' ? 'bg-BG' : 'en-IE', {
    maximumFractionDigits: 0,
  }).format(bgn);
  return lang === 'bg' ? `≈ ${formatted} лв.` : `≈ ${formatted} BGN`;
}

/**
 * Calculate stay cost night-by-night across the Feb 1, 2027 rate boundary.
 * Returns null if dates are missing or departure <= arrival.
 * @param {string} checkinIso
 * @param {string} checkoutIso
 */
export function calculateStayPrice(checkinIso, checkoutIso) {
  const start = parseIsoDate(checkinIso);
  const end = parseIsoDate(checkoutIso);
  if (!start || !end) return null;

  const diffMs = end.getTime() - start.getTime();
  const nights = Math.round(diffMs / 86400000);
  if (nights <= 0 || nights > 365) return null;

  const { rateChangeDate, currentTier, nextTier } = SITE_CONFIG.pricing;
  const changeDt = parseIsoDate(rateChangeDate);

  let currentTierNights = 0;
  let nextTierNights = 0;

  for (let i = 0; i < nights; i += 1) {
    const cursor = new Date(start.getTime() + i * 86400000);
    if (cursor.getTime() < changeDt.getTime()) {
      currentTierNights += 1;
    } else {
      nextTierNights += 1;
    }
  }

  const totalEur =
    currentTierNights * currentTier.nightlyEur +
    nextTierNights * nextTier.nightlyEur;

  return {
    nights,
    currentTierNights,
    nextTierNights,
    currentRate: currentTier.nightlyEur,
    nextRate: nextTier.nightlyEur,
    totalEur,
    isSplitRate: currentTierNights > 0 && nextTierNights > 0,
  };
}

/**
 * Get the active starting nightly rate for today's date.
 * @returns {number}
 */
export function getStartingNightlyRate() {
  const today = parseIsoDate(getTodayIso());
  const changeDt = parseIsoDate(SITE_CONFIG.pricing.rateChangeDate);
  if (today && changeDt && today.getTime() >= changeDt.getTime()) {
    return SITE_CONFIG.pricing.nextTier.nightlyEur;
  }
  return SITE_CONFIG.pricing.currentTier.nightlyEur;
}

/**
 * Whether to show the seasonal “Promo until Jan 31” badge (any selected night ≤ 2027-01-31,
 * or no dates yet and today is still before the rate change).
 * @param {string} checkinIso
 * @param {string} checkoutIso
 */
export function showsSeasonalPromoBadge(checkinIso, checkoutIso) {
  const changeDt = parseIsoDate(SITE_CONFIG.pricing.rateChangeDate);
  if (!changeDt) return false;

  if (!checkinIso || !checkoutIso) {
    const today = parseIsoDate(getTodayIso());
    return Boolean(today && today.getTime() < changeDt.getTime());
  }

  const calc = calculateStayPrice(checkinIso, checkoutIso);
  if (!calc) return false;
  return calc.currentTierNights > 0;
}

/**
 * @param {number} nights
 * @returns {'weekly'|'monthly'|null}
 */
export function getLongStayTier(nights) {
  if (nights >= 30) return 'monthly';
  if (nights >= 7) return 'weekly';
  return null;
}

/**
 * Full pricing: seasonal subtotal, automatic long-stay tiers, optional VISTA10 (non-stacking).
 * @param {string} checkinIso
 * @param {string} checkoutIso
 * @param {string} promoCode
 */
/**
 * @param {{active?: boolean, amount?: number, until?: string, minNights?: number}|null} apiPromo
 */
/**
 * @returns {{ left: string, right: string }}
 */
export function reducedSubtotalWithPerNightPromo(checkinIso, checkoutIso, perNightOff) {
  const start = parseIsoDate(checkinIso);
  const end = parseIsoDate(checkoutIso);
  if (!start || !end) return null;
  const nights = Math.round((end.getTime() - start.getTime()) / 86400000);
  if (nights <= 0) return null;
  const { rateChangeDate, currentTier, nextTier } = SITE_CONFIG.pricing;
  const changeDt = parseIsoDate(rateChangeDate);
  let sum = 0;
  for (let i = 0; i < nights; i += 1) {
    const cursor = new Date(start.getTime() + i * 86400000);
    const rate = cursor.getTime() < changeDt.getTime() ? currentTier.nightlyEur : nextTier.nightlyEur;
    sum += Math.max(0, rate - perNightOff);
  }
  return roundMoney(sum);
}

/** @returns {{ left: string, right: string }} */
export function bookingPromoLineParts(perNightEur, nights, discountEur, lang = 'bg') {
  const totalStr = formatEur(discountEur, lang);
  const right = `−${totalStr}`;
  if (lang === 'bg') {
    const perWhole = Number.isInteger(perNightEur) ? String(perNightEur) : String(perNightEur).replace('.', ',');
    return { left: `−${perWhole} €/нощ × ${nights} =`, right };
  }
  const perStr = formatEur(perNightEur, lang);
  return { left: `−${perStr}/night × ${nights} =`, right };
}

/**
 * @param {{active?: boolean, amount?: number, until?: string, minNights?: number, minLeadDays?: number}|null} apiPromo
 * @param {string} checkinIso
 */
export function evaluateBookingPromo(apiPromo, checkinIso, checkoutIso, nights, vistaEntered) {
  const empty = { applied: false, bookingPromoIneligibleNotes: [] };
  if (!apiPromo?.active || !(apiPromo.perNight > 0) || !checkinIso || !checkoutIso) {
    return empty;
  }
  const minNights = apiPromo.minNights > 0 ? apiPromo.minNights : 2;
  const minLead = apiPromo.minLeadDays >= 0 ? apiPromo.minLeadDays : 4;
  const bookingIso = sofiaTodayIso();
  const lead = promoLeadDays(bookingIso, checkinIso);
  const nightsFail = nights < minNights;
  const leadFail = lead === null || lead < minLead;
  const vistaActive = vistaEntered && nights < 7;
  if (vistaActive && apiPromo.stacksWithCode === false) {
    return empty;
  }

  if (nightsFail || leadFail) {
    const notes = [];
    if (leadFail && !nightsFail) notes.push('leadTime');
    else if (nightsFail && !leadFail) notes.push('minNights');
    else {
      notes.push('leadTime', 'minNights');
    }
    return { ...empty, bookingPromoIneligibleNotes: notes };
  }

  const reduced = reducedSubtotalWithPerNightPromo(checkinIso, checkoutIso, apiPromo.perNight);
  if (reduced === null) return empty;
  return {
    applied: true,
    reducedSubtotalEur: reduced,
    bookingPromoPerNightEur: apiPromo.perNight,
    bookingPromoIneligibleNotes: [],
  };
}

/**
 * @param {{active?: boolean, amount?: number, until?: string, minNights?: number}|null} apiPromo
 */
export function computeStayPricing(checkinIso, checkoutIso, promoCode = '', apiPromo = null) {
  const calc = calculateStayPrice(checkinIso, checkoutIso);
  if (!calc) return null;

  const subtotalEur = calc.totalEur;
  const longStayKind = getLongStayTier(calc.nights);
  const code = (promoCode || '').trim().toUpperCase();
  const vistaKnown = Boolean(SITE_CONFIG.pricing.promoCodes?.VISTA10);
  const vistaEntered = code === 'VISTA10' && vistaKnown;

  const booking = evaluateBookingPromo(apiPromo, checkinIso, checkoutIso, calc.nights, vistaEntered);
  let subForPct = subtotalEur;
  let bookingPromoDiscountEur = 0;
  let bookingPromoPerNightEur = 0;
  let reducedSubtotalEur = subtotalEur;
  if (booking.applied) {
    bookingPromoPerNightEur = booking.bookingPromoPerNightEur;
    reducedSubtotalEur = booking.reducedSubtotalEur;
    bookingPromoDiscountEur = roundMoney(subtotalEur - reducedSubtotalEur);
    subForPct = reducedSubtotalEur;
  }

  let longStayPercent = 0;
  if (longStayKind === 'weekly') longStayPercent = 15;
  if (longStayKind === 'monthly') longStayPercent = 30;

  const longStayDiscountEur =
    longStayPercent > 0 ? roundMoney((subForPct * longStayPercent) / 100) : 0;

  const vistaActive = vistaEntered && calc.nights < 7;
  const vistaDiscountEur = vistaActive ? roundMoney(subForPct * 0.1) : 0;

  const discountEur = longStayDiscountEur > 0 ? longStayDiscountEur : vistaDiscountEur;
  const grandTotalEur = roundMoney(Math.max(0, subForPct - discountEur));

  return {
    ...calc,
    subtotalEur,
    reducedSubtotalEur,
    longStayKind,
    longStayPercent,
    longStayDiscountEur,
    vistaEntered,
    vistaActive,
    vistaDiscountEur,
    discountEur,
    prePromoTotalEur: subtotalEur,
    bookingPromoApplied: booking.applied,
    bookingPromoPerNightEur,
    bookingPromoDiscountEur,
    bookingPromoIneligibleNotes: booking.bookingPromoIneligibleNotes || [],
    grandTotalEur,
    showSeasonalBadge: showsSeasonalPromoBadge(checkinIso, checkoutIso),
    showNonStackNotice: vistaEntered && calc.nights >= 7 && longStayPercent > 0,
  };
}

/** Display totals for rate cards (7 nights Jan / Feb tiers with long-stay discount). */
export const RATE_CARD_WEEKLY_JAN_EUR = 1785;
export const RATE_CARD_WEEKLY_FEB_EUR = 2082.5;
export const RATE_CARD_MONTHLY_JAN_EUR = 6300;
export const RATE_CARD_MONTHLY_FEB_EUR = 7350;