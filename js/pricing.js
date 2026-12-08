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
 * Format Euro amount cleanly without trailing .00.
 * @param {number} amount
 * @param {'bg'|'en'} lang
 * @returns {string}
 */
export function formatEur(amount, lang = 'bg') {
  const formatted = new Intl.NumberFormat(lang === 'bg' ? 'bg-BG' : 'en-IE', {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
  return `€${formatted}`;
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
