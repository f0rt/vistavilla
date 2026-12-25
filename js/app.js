import { SITE_CONFIG } from './config.js';
import {
  addDaysIso,
  calculateStayPrice,
  computeStayPricing,
  formatBgnFromEur,
  formatEur,
  formatHumanDate,
  getStartingNightlyRate,
  getTodayIso,
  lastCurrentRateNightIso,
  parseIsoDate,
  sofiaTodayIso,
  sofiaAtOrAfterRateChange,
  showsSeasonalPromoBadge,
  LONG_STAY_MONTHLY_NIGHTS,
  LONG_STAY_MONTHLY_PERCENT,
  LONG_STAY_WEEKLY_NIGHTS,
  LONG_STAY_WEEKLY_PERCENT,
  RATE_CARD_MONTHLY_FEB_EUR,
  RATE_CARD_MONTHLY_JAN_EUR,
  RATE_CARD_WEEKLY_FEB_EUR,
  RATE_CARD_WEEKLY_JAN_EUR,
} from './pricing.js';
import {
  compactPromoWithParts,
  formatGuestsCompactParts,
  formatGuestsSummary,
  formatNightsLabel,
  GALLERY_PHOTOS,
  TRANSLATIONS,
} from './i18n.js';
import { initPhoneCTAs } from './phone.js';
import { createDateRangePicker } from './date-picker.js';
import {
  formatBookingCalendarRules,
  formatBookingLeadNote,
  formatBookingPromoDescription,
  formatBookingPromoLineParts,
  formatBookingPromoTitle,
  formatCompactPromoTag,
  formatHeroPromoBadgePhone,
  formatStayNightsLabel,
  formatStayRulesLine,
} from './i18n.js';

const state = {
  lang: 'bg',
  checkin: '',
  checkout: '',
  adults: SITE_CONFIG.property.defaultAdults,
  children: SITE_CONFIG.property.defaultChildren,
  promoCode: '',
  promoPercent: 0,
  mobileGalleryIdx: 0,
  lightboxIdx: 0,
  sheetOpen: false,
  sheetHistoryPushed: false,
  enquiryOpen: false,
  enquiryDatesOptional: false,
  lastFocused: null,
  guestsOpen: false,
};

const THEME_STORAGE_KEY = 'vistavilla_theme';
const STAY_STORAGE_KEY = 'vistavilla_stay';

function pageLangFromPath(pathname = window.location.pathname) {
  return pathname === '/en' || pathname === '/en/' || pathname.startsWith('/en/') ? 'en' : 'bg';
}

function langPagePath(lang) {
  return lang === 'en' ? '/en/' : '/';
}

function persistStay() {
  try {
    sessionStorage.setItem(
      STAY_STORAGE_KEY,
      JSON.stringify({
        checkin: state.checkin,
        checkout: state.checkout,
        adults: state.adults,
        children: state.children,
        promoCode: state.promoCode,
      }),
    );
  } catch (_) {
    // Ignore storage errors in private browsing
  }
}

function clampStayGuests(adults, children) {
  const { maxAdults, maxChildren, maxGuests, defaultAdults, defaultChildren } = SITE_CONFIG.property;
  let a = Number(adults);
  let c = Number(children);
  if (!Number.isFinite(a)) a = defaultAdults;
  if (!Number.isFinite(c)) c = defaultChildren;
  a = Math.max(1, Math.min(maxAdults, Math.round(a)));
  c = Math.max(0, Math.min(maxChildren, Math.round(c)));
  if (a + c > maxGuests) c = Math.max(0, maxGuests - a);
  return { adults: a, children: c };
}

function restoreStay() {
  try {
    const raw = sessionStorage.getItem(STAY_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    const guests = clampStayGuests(saved.adults, saved.children);
    state.adults = guests.adults;
    state.children = guests.children;
    if (typeof saved.promoCode === 'string') state.promoCode = saved.promoCode;
    const today = sofiaTodayIso();
    const ci = typeof saved.checkin === 'string' ? saved.checkin : '';
    const co = typeof saved.checkout === 'string' ? saved.checkout : '';
    if (ci && co && ci >= today && co > ci) {
      state.checkin = ci;
      state.checkout = co;
    } else {
      state.checkin = '';
      state.checkout = '';
    }
  } catch (_) {
    // Ignore
  }
}

/** @type {ReturnType<typeof createDateRangePicker>|null} */
let dateRangePicker = null;

/** @type {{active: boolean, perNight: number, until: string, minNights: number, minLeadDays: number}} */
let apiPromo = {
  active: false,
  perNight: 0,
  until: '',
  minNights: 2,
  minLeadDays: 4,
  stacksWithCode: true,
};

/** Minimum calendar days before arrival (from /api/config). */
let bookingLeadDays = 4;
let bookingApiReady = false;

const PHONE_BOOKING_MQ = '(max-width: 1099px)';

function isPhoneBooking() {
  return typeof window !== 'undefined' && window.matchMedia(PHONE_BOOKING_MQ).matches;
}

function galleryIndexFromTrigger(raw) {
  if (raw == null || raw === '') return -1;
  if (/^\d+$/.test(raw)) {
    const idx = Number(raw);
    return Number.isFinite(idx) ? idx : -1;
  }
  return GALLERY_PHOTOS.findIndex((photo) => photo.id === raw);
}

/** @type {{ loaded: boolean, loading: boolean, failed: boolean, unavailable: string[], from: string, to: string, windows: {from:string,to:string}[], fetchedAt: number }} */
const availabilityState = {
  loaded: false,
  loading: false,
  failed: false,
  unavailable: [],
  from: '',
  to: '',
  windows: [],
  fetchedAt: 0,
};

let availabilityInFlight = null;

const SVG_CLOCK = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>`;
const SVG_ALERT = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v5M12 16.5h.01"/></svg>`;

function t() {
  return TRANSLATIONS[state.lang];
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ==========================================================================
   Dynamic Sections Rendering & i18n
   ========================================================================== */
function applyLanguage(lang) {
  state.lang = lang === 'en' ? 'en' : 'bg';
  document.documentElement.lang = state.lang;
  const dateLang = state.lang === 'bg' ? 'bg' : 'en-GB';
  document.querySelectorAll('[data-sync-date]').forEach((input) => {
    input.setAttribute('lang', dateLang);
  });

  const dict = t();
  const keepServedMeta =
    document.body?.dataset?.page === 'events' || document.body?.dataset?.page === 'guide';
  if (!keepServedMeta) {
    document.title = dict.metaTitle;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', dict.metaDescription);
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', dict.metaTitle);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', dict.metaDescription);
  }

  const compactHeaderLang = typeof window !== 'undefined' && window.matchMedia('(max-width: 400px)').matches;
  document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
    const isActive = btn.getAttribute('data-lang-btn') === state.lang;
    const inHeader = Boolean(btn.closest('.site-header'));
    const target = btn.getAttribute('data-lang-btn');
    btn.classList.toggle('is-current', isActive);
    const rawHref = btn.getAttribute('href') || '';
    let path = rawHref;
    try {
      path = new URL(rawHref, window.location.origin).pathname;
    } catch (_) {
      // keep raw
    }
    const homeSwitch = path === '/' || path === '/en' || path === '/en/';
    if (homeSwitch) {
      btn.setAttribute('href', langPagePath(target) + window.location.hash);
    }
    btn.removeAttribute('aria-pressed');
    if (isActive) {
      btn.setAttribute('aria-current', 'page');
      btn.removeAttribute('aria-label');
    } else {
      btn.removeAttribute('aria-current');
      btn.setAttribute('aria-label', target === 'en' ? dict.langSwitchToEn : dict.langSwitchToBg);
    }
    if (inHeader && compactHeaderLang && isActive) {
      btn.removeAttribute('aria-current');
    }
  });

  // Update simple text elements
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (dict[key] !== undefined && typeof dict[key] === 'string') {
      el.textContent = dict[key];
    }
  });

  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const key = el.getAttribute('data-i18n-title');
    if (dict[key] !== undefined && typeof dict[key] === 'string') {
      el.setAttribute('title', dict[key]);
    }
  });

  document.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
    const key = el.getAttribute('data-i18n-aria-label');
    if (dict[key] !== undefined && typeof dict[key] === 'string') {
      el.setAttribute('aria-label', dict[key]);
    }
  });

  document.querySelectorAll('[data-i18n-alt]').forEach((el) => {
    const key = el.getAttribute('data-i18n-alt');
    if (dict[key] !== undefined && typeof dict[key] === 'string') {
      el.setAttribute('alt', dict[key]);
    }
  });

  // Update placeholders
  const nameInput = document.getElementById('form-name');
  const contactInput = document.getElementById('form-contact');
  const msgInput = document.getElementById('form-message');
  const newsInput = document.getElementById('newsletter-email');
  if (nameInput) nameInput.placeholder = dict.formNamePlaceholder;
  if (contactInput) contactInput.placeholder = dict.formContactPlaceholder;
  if (msgInput) msgInput.placeholder = dict.formMessagePlaceholder;
  if (newsInput) newsInput.placeholder = dict.newsletterEmailPlaceholder;

  // Footer operator
  const footerOp = document.getElementById('footer-operator');
  if (footerOp) {
    const op = SITE_CONFIG.operator[state.lang === 'bg' ? 'bg' : 'en'];
    footerOp.replaceChildren();
    footerOp.append(document.createTextNode(op.line1));
    footerOp.appendChild(document.createElement('br'));
    footerOp.append(document.createTextNode(op.line2));
  }

  // Update BGN static labels in pricing tiers
  document.querySelectorAll('[data-bgn-for]').forEach((el) => {
    const eur = Number(el.getAttribute('data-bgn-for'));
    el.textContent = SITE_CONFIG.pricing.showBgnEquivalent
      ? formatBgnFromEur(eur, state.lang)
      : '';
  });

  // Update gallery labels and alt texts
  document.querySelectorAll('[data-gallery-label]').forEach((el) => {
    const idx = Number(el.getAttribute('data-gallery-label'));
    const photo = GALLERY_PHOTOS[idx];
    if (photo) {
      el.textContent = state.lang === 'bg' ? photo.roomBg : photo.roomEn;
      const img = el.parentElement?.querySelector('img');
      if (img) img.alt = state.lang === 'bg' ? photo.captionBg : photo.captionEn;
    }
  });

  renderRulesAndDirect();
  renderDistanceChips();
  renderHostRules();
  renderHouseRulesList();
  renderPrivacyBody();
  renderMobileGallery();
  renderGuestsUI();
  updateDateDisplays();
  renderPricingUI();
  renderBookingLeadNote();
  dateRangePicker?.refreshA11y?.();
  initPhoneCTAs();

  const promoInput = document.getElementById('promo-code');
  if (promoInput) {
    promoInput.placeholder = dict.promoCodePlaceholder || '';
  }
  const themeLabel = document.querySelector('.themebtn__label');
  if (themeLabel) {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    themeLabel.textContent = isLight ? dict.themeDarkLabel : dict.themeLightLabel;
  }

  const heroCount = document.getElementById('hero-gallery-count');
  const heroOpen = document.querySelector('.hero__open[data-open-lightbox]');
  if (heroCount && heroOpen) {
    const idx = Number(heroOpen.getAttribute('data-open-lightbox')) || 0;
    heroCount.textContent = `${idx + 1} / ${GALLERY_PHOTOS.length}`;
  }
  const lightbox = document.getElementById('lightbox-backdrop');
  if (lightbox && !lightbox.hidden) {
    renderLightbox();
  }
  if (state.enquiryOpen) {
    updateEnquiryModalSummary();
  }
  updateBookingCtas();
  syncHeroPromoBadgeFromDom();
  renderCompactBookingCopy();
  syncBookingCompactUi();
}

function renderRulesAndDirect() {
  const dict = t();
  const directEl = document.getElementById('direct-points-list');

  if (directEl) {
    directEl.innerHTML = dict.directPoints
      .map(
        (pt) => `
        <li>
          <span class="direct-list__title">${escapeHtml(pt.title)}</span>
          <p class="direct-list__text">${escapeHtml(pt.text)}</p>
        </li>`
      )
      .join('');
  }
}

function renderDistanceChips() {
  const dict = t();
  const chipsEl = document.getElementById('distances-chips');
  if (!chipsEl || !dict.locationChips) return;
  chipsEl.innerHTML = dict.locationChips
    .map(
      (d) =>
        `<span class="chip"><span>${escapeHtml(d.place)}</span> <b>${escapeHtml(d.dist)}</b></span>`
    )
    .join('');
}

function renderHostRules() {
  const dict = t();
  const hostRules = document.getElementById('house-rules');
  if (!hostRules) return;
  const items = [
    { icon: 'nopets', text: dict.hostRuleNoPets },
    { icon: 'nosmoke', text: dict.hostRuleNoSmoke },
    { icon: 'noparty', text: dict.hostRuleNoParty },
    { icon: 'snow', text: dict.tileAc },
    { icon: 'washer', text: dict.factLaundryValue },
  ];
  hostRules.innerHTML = items
    .map(
      (it) =>
        `<span class="rule-pill"><i data-i="${it.icon}" class="s"></i>${escapeHtml(it.text)}</span>`
    )
    .join('');
  hydrateIcons(hostRules);
  initPhoneCTAs();
}

function houseRulesListInner(dict) {
  return (dict.houseRulesList || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('');
}

function renderHouseRulesList() {
  const el = document.getElementById('house-rules-list');
  if (!el) return;
  el.innerHTML = houseRulesListInner(t());
}

function hydrateIcons(root = document) {
  root.querySelectorAll('i[data-i]').forEach((el) => {
    const cls = el.className || '';
    const name = el.getAttribute('data-i');
    el.outerHTML = `<svg class="i ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  });
}

function clearPromoFieldError() {
  const input = document.getElementById('promo-code');
  const err = document.getElementById('promo-error');
  if (input) input.removeAttribute('aria-invalid');
  if (err) {
    err.textContent = '';
    err.classList.remove('is-visible');
  }
}

function applyPromoFromInput() {
  const dict = t();
  const input = document.getElementById('promo-code');
  const err = document.getElementById('promo-error');
  const code = (input?.value || '').trim().toUpperCase();
  clearPromoFieldError();
  if (!code) {
    state.promoCode = '';
    state.promoPercent = 0;
    renderPricingUI();
    persistStay();
    return;
  }
  const entry = SITE_CONFIG.pricing.promoCodes?.[code];
  if (!entry) {
    state.promoCode = '';
    state.promoPercent = 0;
    if (err) {
      err.textContent = dict.promoInvalid;
      err.classList.add('is-visible');
    }
    if (input) input.setAttribute('aria-invalid', 'true');
    renderPricingUI();
    persistStay();
    return;
  }
  state.promoCode = code;
  state.promoPercent = entry.percentOff;
  renderPricingUI();
  persistStay();
}

function removeVista10Promo() {
  const input = document.getElementById('promo-code');
  if (input) input.value = '';
  state.promoCode = '';
  state.promoPercent = 0;
  clearPromoFieldError();
  renderPricingUI();
  persistStay();
}

function getStayPricing() {
  return computeStayPricing(state.checkin, state.checkout, state.promoCode, apiPromo);
}

/** @deprecated name kept for call sites — returns computeStayPricing result or null */
function getAdjustedTotals(calc) {
  if (!calc) return null;
  return getStayPricing();
}

function applyTheme(light) {
  const root = document.documentElement;
  if (light) root.setAttribute('data-theme', 'light');
  else root.removeAttribute('data-theme');

  try {
    localStorage.setItem(THEME_STORAGE_KEY, light ? 'light' : 'dark');
  } catch (_) {
    // ignore
  }

  document.querySelectorAll('#theme-toggle, .themebtn').forEach((btn) => {
    btn.setAttribute('aria-pressed', light ? 'true' : 'false');
    btn.setAttribute('aria-label', light ? t().themeDarkLabel : t().themeLightLabel);
    const label = btn.querySelector('.themebtn__label');
    if (label) label.textContent = light ? t().themeDarkLabel : t().themeLightLabel;
  });

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', light ? '#FFFFFF' : '#171E26');
}

function initTheme() {
  let light = false;
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light') light = true;
    if (stored === 'dark') light = false;
  } catch (_) {
  }
  const urlTheme = new URLSearchParams(window.location.search).get('theme');
  if (urlTheme === 'light') light = true;
  applyTheme(light);

  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') !== 'light');
  });
}

function buildDiscountRow(label, amountEur) {
  if (!amountEur || amountEur <= 0) return '';
  return `<div class="tot__row tot__row--disc"><span>${escapeHtml(label)}</span><span class="num">−${escapeHtml(formatEur(amountEur, state.lang))}</span></div>`;
}

function buildBookingPromoIneligibleHtml(notes) {
  if (!notes?.length) return '';
  const dict = t();
  const minNights = apiPromo.minNights > 0 ? apiPromo.minNights : 2;
  const parts = [];
  if (notes.includes('minNights')) {
    parts.push(dict.bookingPromoNeedMinNights.replace('{nights}', String(minNights)));
  }
  return parts
    .map((text) => `<div class="tot__note tot__note--promo-hint">${escapeHtml(text)}</div>`)
    .join('');
}

function earliestCheckinIso() {
  const today = sofiaTodayIso();
  if (bookingLeadDays <= 0) return today;
  return addDaysIso(today, bookingLeadDays);
}

function renderBookingLeadNote() {
  const el = document.getElementById('booking-lead-note');
  if (!el) return;
  if (bookingLeadDays <= 0) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  if (isPhoneBooking()) {
    el.textContent = formatBookingCalendarRules(
      publicMinStayNights(),
      bookingLeadDays,
      state.lang
    );
  } else {
    el.textContent = formatBookingLeadNote(bookingLeadDays, state.lang);
  }
}

function promoStillOpen() {
  return Boolean(apiPromo?.active && apiPromo.perNight > 0 && apiPromo.until && sofiaTodayIso() <= apiPromo.until);
}

function renderCompactBookingCopy() {
  const tag = document.getElementById('booking-promo-tag');
  const withEl = document.getElementById('booking-promo-with');
  const rulesEl = document.getElementById('booking-stay-rules');
  const card = document.getElementById('booking');
  const open = promoStillOpen();
  const afterChange = sofiaAtOrAfterRateChange();

  if (rulesEl) {
    rulesEl.hidden = false;
    rulesEl.textContent = formatStayRulesLine(
      publicMinStayNights(),
      LONG_STAY_WEEKLY_NIGHTS,
      LONG_STAY_WEEKLY_PERCENT,
      LONG_STAY_MONTHLY_NIGHTS,
      LONG_STAY_MONTHLY_PERCENT,
      state.lang
    );
  }

  if (!bookingApiReady) {
    if (tag) {
      tag.hidden = true;
      tag.textContent = '';
    }
    if (withEl) {
      withEl.hidden = true;
      withEl.textContent = '';
    }
    card?.classList.remove('is-show-future-rate', 'is-promo-open');
    return;
  }

  if (open) {
    const promoRate = Math.max(0, getStartingNightlyRate() - apiPromo.perNight);
    const nextPromo = Math.max(0, SITE_CONFIG.pricing.nextTier.nightlyEur - apiPromo.perNight);
    if (tag) {
      tag.hidden = false;
      tag.textContent = formatCompactPromoTag(apiPromo.perNight, apiPromo.until, state.lang);
    }
    if (withEl) {
      const parts = compactPromoWithParts({
        promoRate,
        stayUntilIso: lastCurrentRateNightIso(),
        nextRate: nextPromo,
        fromIso: SITE_CONFIG.pricing.rateChangeDate,
        lang: state.lang,
        afterRateChange: afterChange,
      });
      if (parts?.mode === 'current-only') {
        withEl.hidden = false;
        withEl.innerHTML = `${escapeHtml(parts.lead)} <b>${escapeHtml(parts.promo)}</b>`;
      } else if (parts?.mode === 'split') {
        withEl.hidden = false;
        withEl.innerHTML = `${escapeHtml(parts.lead)} <b>${escapeHtml(parts.promo)} ${escapeHtml(parts.untilWord)} ${escapeHtml(parts.until)}</b>,<br><b>${escapeHtml(parts.next)} ${escapeHtml(parts.fromWord)} ${escapeHtml(parts.from)}</b>`;
      } else {
        withEl.hidden = true;
        withEl.textContent = '';
      }
    }
    card?.classList.add('is-promo-open');
    card?.classList.remove('is-show-future-rate');
  } else {
    if (tag) {
      tag.hidden = true;
      tag.textContent = '';
    }
    if (withEl) {
      withEl.hidden = true;
      withEl.textContent = '';
    }
    card?.classList.remove('is-promo-open');
    card?.classList.toggle('is-show-future-rate', !afterChange);
  }
}

function syncBookingCompactUi() {
  const card = document.getElementById('booking');
  if (!card) return;
  const dates = Boolean(state.checkin && state.checkout);
  if (dates) state.guestsOpen = true;
  const toggle = document.getElementById('booking-guests-toggle');
  toggle?.setAttribute('aria-expanded', String(state.guestsOpen && !dates));
  card.classList.toggle('is-dates-set', dates);
  card.classList.toggle('is-guests-open', state.guestsOpen || dates);
  card.classList.toggle('is-code-on', Boolean(state.promoCode));
  if (bookingApiReady) card.classList.add('is-rates-ready');
  else card.classList.remove('is-rates-ready');
}

function buildBookingTotalsHtml(calc) {
  const dict = t();
  const startRate = getStartingNightlyRate();
  const pricing = getStayPricing();

  if (!pricing || !calc) {
    return `<div class="tot__row tot__row--hint"><span>${escapeHtml(dict.selectDatesPrompt)}</span></div>`;
  }

  const rows = buildBreakdownLines(calc)
    .map(
      (line) =>
        `<div class="tot__row"><span>${escapeHtml(line.left)}</span><span class="num">${escapeHtml(line.right)}</span></div>`
    )
    .join('');

  let discountRows = '';
  if (pricing.longStayDiscountEur > 0) {
    const label =
      pricing.longStayKind === 'monthly' ? dict.discountMonthlyLine : dict.discountWeeklyLine;
    discountRows += buildDiscountRow(label, pricing.longStayDiscountEur);
  } else if (pricing.vistaActive) {
    discountRows += buildDiscountRow(dict.discountCodeLine, pricing.vistaDiscountEur);
  }

  const splitNote = calc.isSplitRate
    ? `<div class="tot__note">${escapeHtml(dict.rateSplitNote)}</div>`
    : '';

  const promoHint = buildBookingPromoIneligibleHtml(pricing.bookingPromoIneligibleNotes);

  let bookingPromoRow = '';
  if (pricing.bookingPromoApplied && pricing.bookingPromoDiscountEur > 0) {
    const promoParts = formatBookingPromoLineParts(
      pricing.bookingPromoDiscountEur,
      state.lang,
      isPhoneBooking()
    );
    bookingPromoRow = `<div class="tot__row tot__row--disc"><span>${escapeHtml(promoParts.left)}</span><span class="num">${escapeHtml(promoParts.right)}</span></div>`;
  }

  return `
    ${rows}
    ${bookingPromoRow}
    ${discountRows}
    <hr>
    <div class="tot__grand tot__grand--final"><span>${escapeHtml(dict.totalLabel)}</span><b class="num">${escapeHtml(formatEur(pricing.grandTotalEur, state.lang))}</b></div>
    ${promoHint}
    ${splitNote}
  `;
}

function renderBookingPromoTeaser(pricing) {
  const dict = t();
  const callout = document.getElementById('booking-promo-callout');
  const headEl = document.getElementById('booking-promo-callout-head');
  const condEl = document.getElementById('booking-promo-callout-cond');
  const heroBadge = document.getElementById('hero-promo-badge');
  const apiActive = Boolean(apiPromo?.active && apiPromo.perNight > 0 && apiPromo.until);
  const stillOpen = apiActive && sofiaTodayIso() <= apiPromo.until;

  if (stillOpen) {
    const title = formatBookingPromoTitle(state.lang);
    const desc = formatBookingPromoDescription(
      apiPromo.perNight,
      apiPromo.until,
      apiPromo.minNights,
      apiPromo.stacksWithCode,
      state.lang
    );
    if (callout && headEl && condEl) {
      callout.hidden = false;
      headEl.textContent = title;
      condEl.textContent = desc;
    }
    if (heroBadge) {
      heroBadge.hidden = false;
      setHeroPromoBadgeText(heroBadge, dict, desc);
    }
    return;
  }

  if (callout) callout.hidden = true;
  if (headEl) headEl.textContent = '';
  if (condEl) condEl.textContent = '';

  if (heroBadge) {
    heroBadge.hidden = true;
    heroBadge.textContent = '';
    heroBadge.removeAttribute('title');
  }
}

function updateBookingCtas() {
  const dict = t();
  const hasDates = Boolean(state.checkin && state.checkout && bookingDatesAreValid());
  const inlineLabel = document.getElementById('inline-booking-cta-label');
  const mobileLabel = document.getElementById('mobile-bar-cta-label');
  if (inlineLabel) {
    inlineLabel.textContent = hasDates ? dict.ctaSendEnquiryDates : dict.ctaSelectDates;
  }
  if (mobileLabel) {
    mobileLabel.textContent = hasDates ? dict.ctaMobileEnquire : dict.ctaSelectDates;
  }
}

function renderPromoPills(pricing) {
  const dict = t();
  const container = document.getElementById('booking-promo-pills');
  if (!container) return;

  const pills = [];
  if (pricing?.longStayDiscountEur > 0) {
    const label =
      pricing.longStayKind === 'monthly' ? dict.promoMonthlyPill : dict.promoWeeklyPill;
    pills.push(`<span class="promo-pill">${escapeHtml(label)}</span>`);
  }
  if (pricing?.vistaActive || (!pricing && state.promoCode && state.promoPercent)) {
    pills.push(
      `<span class="promo-pill">${escapeHtml(dict.promoCodePill)}<button type="button" class="promo-pill__remove" id="promo-code-remove" aria-label="${escapeHtml(dict.promoRemoveLabel)}">×</button></span>`
    );
  }

  container.innerHTML = pills.join('');
  document.getElementById('promo-code-remove')?.addEventListener('click', removeVista10Promo);

  const notice = document.getElementById('promo-notice');
  if (notice) {
    if (pricing?.showNonStackNotice) {
      const msg =
        pricing.longStayPercent === 30 ? dict.promoNonStackNotice30 : dict.promoNonStackNotice15;
      notice.textContent = msg;
      notice.hidden = false;
    } else {
      notice.textContent = '';
      notice.hidden = true;
    }
  }
}

function renderPrivacyBody() {
  const body = document.getElementById('privacy-body');
  if (!body) return;
  body.innerHTML = t().privacyBody.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
}

/* ==========================================================================
   Synced Dates, Guests & Stay Price Calculations
   ========================================================================== */
function formatDateCellDisplay(iso, lang) {
  if (!iso) return t().datePickPlaceholder;
  const dt = parseIsoDate(iso);
  if (!dt) return t().datePickPlaceholder;
  const locale = lang === 'bg' ? 'bg-BG' : 'en-GB';
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(dt);
}

function updateDateDisplays() {
  document.querySelectorAll('[data-date-display]').forEach((el) => {
    const field = el.getAttribute('data-date-display');
    const iso = field === 'checkin' ? state.checkin : state.checkout;
    el.textContent = formatDateCellDisplay(iso, state.lang);
    el.classList.toggle('date-cell__display--empty', !iso);
  });
  document.querySelectorAll('.date-cell__trigger').forEach((btn) => {
    const inputId = btn.getAttribute('data-date-trigger');
    const input = inputId ? document.getElementById(inputId) : null;
    const hasValue = Boolean(input?.value);
    btn.classList.toggle('is-filled', hasValue);
  });
}

function monthIsoBounds(year, month) {
  const pad = (n) => String(n).padStart(2, '0');
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return {
    start: `${year}-${pad(month + 1)}-01`,
    end: `${year}-${pad(month + 1)}-${pad(daysInMonth)}`,
  };
}

function mergeUnavailableDates(existing, incoming) {
  return [...new Set([...existing, ...incoming].filter(Boolean))].sort();
}

function mergeLoadedWindows(windows, from, to) {
  if (!from || !to || from > to) return windows;
  const next = [...windows, { from, to }].sort((a, b) => a.from.localeCompare(b.from));
  const out = [];
  for (const w of next) {
    if (!out.length || w.from > addDaysIso(out[out.length - 1].to, 1)) {
      out.push({ from: w.from, to: w.to });
    } else if (w.to > out[out.length - 1].to) {
      out[out.length - 1].to = w.to;
    }
  }
  return out;
}

function gapsInLoadedRange(from, to, windows) {
  if (!from || !to || from > to) return [];
  if (!windows.length) return [{ from, to }];
  const gaps = [];
  let cur = from;
  for (const w of windows) {
    if (w.to < cur) continue;
    if (w.from > to) break;
    if (w.from > cur) gaps.push({ from: cur, to: addDaysIso(w.from, -1) });
    const nextCur = addDaysIso(w.to, 1);
    if (nextCur > cur) cur = nextCur;
    if (cur > to) return gaps;
  }
  if (cur <= to) gaps.push({ from: cur, to });
  return gaps;
}

function isRangeFullyLoaded(from, to, windows) {
  return gapsInLoadedRange(from, to, windows).length === 0;
}

async function fillAvailabilityGaps(from, to) {
  let guard = 0;
  while (guard < 24) {
    guard += 1;
    const gaps = gapsInLoadedRange(from, to, availabilityState.windows);
    if (!gaps.length) return;
    const g = gaps[0];
    await fetchAvailabilityWindow(g.from, g.to, { force: true });
  }
}

let gapFillPromise = null;
let gapSpanFrom = '';
let gapSpanTo = '';

function scheduleAvailabilityGapFill(from, to) {
  if (!from || !to || from > to) return;
  if (!gapSpanFrom || from < gapSpanFrom) gapSpanFrom = from;
  if (!gapSpanTo || to > gapSpanTo) gapSpanTo = to;
  if (gapFillPromise) return;
  gapFillPromise = drainAvailabilityGapFills();
}

async function drainAvailabilityGapFills() {
  try {
    for (;;) {
      if (!gapSpanFrom || !gapSpanTo) break;
      const spanFrom = gapSpanFrom;
      const spanTo = gapSpanTo;
      gapSpanFrom = '';
      gapSpanTo = '';
      await fillAvailabilityGaps(spanFrom, spanTo);
    }
  } finally {
    gapFillPromise = null;
    if (gapSpanFrom && gapSpanTo) scheduleAvailabilityGapFill(gapSpanFrom, gapSpanTo);
  }
}

async function fetchAvailabilityWindow(from, to, { force = false } = {}) {
  const today = sofiaTodayIso();
  const rangeFrom = from < today ? today : from;
  const rangeTo = to;
  const fresh = Date.now() - availabilityState.fetchedAt <= 30000;
  if (
    !force &&
    availabilityState.loaded &&
    fresh &&
    isRangeFullyLoaded(rangeFrom, rangeTo, availabilityState.windows)
  ) {
    return;
  }
  if (availabilityInFlight) {
    await availabilityInFlight;
    const stillGaps = gapsInLoadedRange(rangeFrom, rangeTo, availabilityState.windows);
    if (!force && fresh && stillGaps.length === 0) return;
  }
  availabilityInFlight = (async () => {
    availabilityState.loading = true;
    availabilityState.failed = false;
    dateRangePicker?.refreshAvailability?.();
    const requestedFrom = rangeFrom;
    const requestedTo = rangeTo;
    try {
      const q = new URLSearchParams({ from: rangeFrom, to: rangeTo });
      const res = await fetch(`/api/availability?${q}`);
      if (!res.ok) throw new Error('availability HTTP');
      const data = await res.json();
      const newUnavailable = Array.isArray(data.unavailable) ? data.unavailable : [];
      const dataFrom = typeof data.from === 'string' ? data.from : rangeFrom;
      const dataTo = typeof data.to === 'string' ? data.to : rangeTo;
      if (availabilityState.loaded) {
        availabilityState.unavailable = mergeUnavailableDates(
          availabilityState.unavailable,
          newUnavailable,
        );
        availabilityState.from =
          !availabilityState.from || dataFrom < availabilityState.from ? dataFrom : availabilityState.from;
        availabilityState.to =
          !availabilityState.to || dataTo > availabilityState.to ? dataTo : availabilityState.to;
      } else {
        availabilityState.unavailable = newUnavailable;
        availabilityState.from = dataFrom;
        availabilityState.to = dataTo;
      }
      availabilityState.windows = mergeLoadedWindows(availabilityState.windows, dataFrom, dataTo);
      availabilityState.loaded = true;
      availabilityState.failed = false;
      availabilityState.fetchedAt = Date.now();
      const gaps = gapsInLoadedRange(requestedFrom, requestedTo, availabilityState.windows);
      if (gaps.length) {
        scheduleAvailabilityGapFill(requestedFrom, requestedTo);
      }
    } catch (_) {
      availabilityState.failed = true;
      if (!availabilityState.loaded) {
        availabilityState.unavailable = [];
        availabilityState.from = '';
        availabilityState.to = '';
        availabilityState.windows = [];
      }
    } finally {
      availabilityState.loading = false;
      availabilityInFlight = null;
      dateRangePicker?.refreshAvailability?.();
    }
  })();
  await availabilityInFlight;
}

function handleAvailabilityRefetch(hint) {
  const force = Boolean(hint?.force);
  const today = sofiaTodayIso();
  if (hint && typeof hint.viewYear === 'number' && typeof hint.viewMonth === 'number') {
    const { start, end } = monthIsoBounds(hint.viewYear, hint.viewMonth);
    const padFrom = addDaysIso(start, -5);
    const padTo = addDaysIso(end, 5);
    const from = padFrom < today ? today : padFrom;
    const to = padTo;
    const gaps = availabilityState.loaded
      ? gapsInLoadedRange(from, to, availabilityState.windows)
      : [{ from, to }];
    if (gaps.length === 0 && !force && Date.now() - availabilityState.fetchedAt <= 30000) return;
    for (const g of gaps.length ? gaps : [{ from, to }]) {
      void fetchAvailabilityWindow(g.from, g.to, { force });
    }
    return;
  }
  let from = availabilityState.from || today;
  let to = availabilityState.to || addDaysIso(today, 120);
  if (!force && availabilityState.loaded && Date.now() - availabilityState.fetchedAt <= 30000) {
    return;
  }
  void fetchAvailabilityWindow(from, to, { force });
}

function initDateCellTriggers() {
  dateRangePicker = createDateRangePicker({
    getLang: () => state.lang,
    getMinBookingLeadDays: () => bookingLeadDays,
    getPickerRulesText: () =>
      isPhoneBooking()
        ? formatBookingCalendarRules(publicMinStayNights(), bookingLeadDays, state.lang)
        : '',
    getCheckin: () => state.checkin,
    getCheckout: () => state.checkout,
    getAvailability: () => ({
      loaded: availabilityState.loaded,
      loading: availabilityState.loading,
      failed: availabilityState.failed,
      unavailable: availabilityState.unavailable,
      from: availabilityState.from,
      to: availabilityState.to,
      windows: availabilityState.windows,
      fetchedAt: availabilityState.fetchedAt,
    }),
    onRefetchRequest: (hint) => handleAvailabilityRefetch(hint),
    onCheckinOnly: (iso) => {
      syncDates('checkin', iso, { clearCheckout: true, skipCheckoutSuggest: true });
    },
    onCommit: (checkin, checkout) => {
      syncDates('checkin', checkin, { skipCheckoutSuggest: true });
      syncDates('checkout', checkout, { skipCheckoutSuggest: true });
    },
    onClose: () => {},
  });

  document.querySelectorAll('[data-date-trigger]').forEach((btn) => {
    let openedFromTouch = false;
    btn.addEventListener(
      'pointerdown',
      (e) => {
        openedFromTouch = e.pointerType === 'touch';
      },
      true,
    );
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-date-trigger');
      const mode = targetId === 'hero-checkout' ? 'checkout' : 'checkin';
      dateRangePicker?.open(mode, { fromTouch: openedFromTouch });
    });
  });
}

function initDateConstraints() {
  const earliest = earliestCheckinIso();
  document.querySelectorAll('[data-sync-date="checkin"]').forEach((input) => {
    input.min = earliest;
  });
  document.querySelectorAll('[data-sync-date="checkout"]').forEach((input) => {
    input.min = addDaysIso(earliest, publicMinStayNights());
  });
}

function showHeroDateError(message) {
  const err = document.getElementById('hero-dates-error');
  const checkoutInput = document.getElementById('hero-checkout');
  if (err) {
    if (message) {
      err.textContent = message;
      err.classList.add('is-visible');
    } else {
      err.textContent = '';
      err.classList.remove('is-visible');
    }
  }
  if (checkoutInput) {
    if (message) checkoutInput.setAttribute('aria-invalid', 'true');
    else checkoutInput.removeAttribute('aria-invalid');
  }
}

function publicMinStayNights() {
  const n = SITE_CONFIG.minNights;
  return typeof n === 'number' && n > 0 ? n : 2;
}

function stayNightCount(checkin, checkout) {
  const inDate = parseIsoDate(checkin);
  const outDate = parseIsoDate(checkout);
  if (!inDate || !outDate) return 0;
  return Math.round((outDate.getTime() - inDate.getTime()) / 86400000);
}

function stayMeetsMinNights(checkin, checkout) {
  return stayNightCount(checkin, checkout) >= publicMinStayNights();
}

function bookingDatesAreValid() {
  if (!state.checkin || !state.checkout) return false;
  const inDate = parseIsoDate(state.checkin);
  const outDate = parseIsoDate(state.checkout);
  if (!inDate || !outDate) return false;
  if (outDate.getTime() <= inDate.getTime()) return false;
  return stayMeetsMinNights(state.checkin, state.checkout);
}

function validateBookingDates() {
  const dict = t();
  if (state.checkin && state.checkout) {
    const inDate = parseIsoDate(state.checkin);
    const outDate = parseIsoDate(state.checkout);
    if (inDate && outDate && outDate.getTime() <= inDate.getTime()) {
      showHeroDateError(dict.errCheckoutBefore);
      return false;
    }
    if (inDate && outDate && outDate.getTime() > inDate.getTime() && !stayMeetsMinNights(state.checkin, state.checkout)) {
      showHeroDateError(dict.errMinStay);
      return false;
    }
  }
  showHeroDateError('');
  return true;
}

function syncDates(field, value, options = {}) {
  if (field === 'checkin') {
    state.checkin = value;
    if (options.clearCheckout) state.checkout = '';
    const minOut = value
      ? addDaysIso(value, publicMinStayNights())
      : addDaysIso(getTodayIso(), publicMinStayNights());
    document.querySelectorAll('[data-sync-date="checkout"]').forEach((input) => {
      input.min = minOut;
    });

    if (
      value &&
      !options.clearCheckout &&
      (!state.checkout || state.checkout <= value) &&
      !options.skipCheckoutSuggest
    ) {
      state.checkout = addDaysIso(value, 3);
    }
    if (state.checkin && state.checkout) {
      validateBookingDates();
    } else {
      showHeroDateError('');
    }
  } else if (field === 'checkout') {
    state.checkout = value;
    if (state.checkin && value) {
      validateBookingDates();
    } else {
      showHeroDateError('');
    }
  }

  document.querySelectorAll('[data-sync-date="checkin"]').forEach((input) => {
    if (input.value !== state.checkin) input.value = state.checkin;
  });
  document.querySelectorAll('[data-sync-date="checkout"]').forEach((input) => {
    if (input.value !== state.checkout) input.value = state.checkout;
  });

  if (!state.checkin && !state.checkout) {
    state.guestsOpen = false;
  }
  updateDateDisplays();
  updateHeroNightCount();
  renderPricingUI();
  updateBookingCtas();
  dateRangePicker?.refreshNightCount();
  persistStay();
  if (!options.skipStats && state.checkin && state.checkout) {
    sendTrafficEvent('dates');
  }
}

function updateHeroNightCount() {
  const el = document.getElementById('hero-date-nights');
  if (!el) return;
  if (bookingDatesAreValid()) {
    const calc = calculateStayPrice(state.checkin, state.checkout);
    if (calc?.nights) {
      el.textContent = formatStayNightsLabel(calc.nights, state.lang);
      el.hidden = false;
      return;
    }
  }
  el.hidden = true;
  el.textContent = '';
}

function syncEnquiryHiddenFields() {
  const pricing = getStayPricing();
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val ?? '';
  };
  const optionalDates = state.enquiryDatesOptional;
  setVal('form-hidden-checkin', optionalDates ? '' : state.checkin);
  setVal('form-hidden-checkout', optionalDates ? '' : state.checkout);
  setVal('form-hidden-adults', String(state.adults));
  setVal('form-hidden-children', String(state.children));
  const promoField = pricing?.vistaActive
    ? 'VISTA10'
    : pricing?.longStayKind
      ? pricing.longStayKind
      : state.promoCode || '';
  setVal('form-hidden-promo', promoField);
  setVal('form-hidden-nights', optionalDates ? '' : pricing ? String(pricing.nights) : '');
  setVal('form-hidden-total', optionalDates ? '' : pricing ? String(pricing.grandTotalEur) : '');
}

function buildEnquiryModalSummary() {
  const dict = t();
  if (state.enquiryDatesOptional) {
    return dict.formDatesNotSure;
  }
  const pricing = getStayPricing();
  if (!pricing || !bookingDatesAreValid()) {
    return dict.selectDatesPrompt;
  }
  const parts = [
    `${formatHumanDate(state.checkin, state.lang)} – ${formatHumanDate(state.checkout, state.lang)}`,
    formatGuestsSummary(state.adults, state.children, state.lang),
  ];
  if (pricing.showSeasonalBadge) parts.push(dict.formPromoSummaryChip);
  if (pricing.longStayDiscountEur > 0) {
    parts.push(
      pricing.longStayKind === 'monthly' ? dict.promoMonthlyPill : dict.promoWeeklyPill
    );
  } else if (pricing.vistaActive) {
    parts.push(dict.promoCodePill);
  }
  parts.push(
    `${formatNightsLabel(pricing.nights, state.lang)} · ${formatEur(pricing.grandTotalEur, state.lang)}`
  );
  return parts.join(' · ');
}

function updateEnquiryModalTitle() {
  const heading = document.getElementById('enquiry-modal-heading');
  if (!heading) return;
  const dict = t();
  const withDates =
    !state.enquiryDatesOptional &&
    state.checkin &&
    state.checkout &&
    bookingDatesAreValid();
  heading.textContent = withDates ? dict.formTitleWithDates : dict.formTitle;
}

function updateEnquiryModalSummary() {
  const summaryEl = document.getElementById('enquiry-booking-summary');
  if (summaryEl) summaryEl.textContent = buildEnquiryModalSummary();
  updateEnquiryModalTitle();
  syncEnquiryHiddenFields();
}

function heroPromoBadgeLabel(dict) {
  if (isPhoneBooking() && apiPromo.perNight > 0) {
    return formatHeroPromoBadgePhone(apiPromo.perNight, state.lang) || dict.heroPromoBadge;
  }
  return dict.heroPromoBadge;
}

function setHeroPromoBadgeText(heroBadge, dict, title) {
  if (!heroBadge) return;
  heroBadge.textContent = heroPromoBadgeLabel(dict);
  if (title) heroBadge.title = title;
  else heroBadge.removeAttribute('title');
}

function syncHeroPromoBadgeFromDom() {
  const heroBadge = document.getElementById('hero-promo-badge');
  if (!heroBadge || heroBadge.hidden) return;
  setHeroPromoBadgeText(heroBadge, t(), heroBadge.getAttribute('title') || undefined);
}

function clearEnquiryFormErrors() {
  clearFieldError('form-name', 'err-name');
  clearFieldError('form-contact', 'err-contact');
  const messageErr = document.getElementById('err-message');
  if (messageErr) {
    messageErr.innerHTML = '';
    messageErr.classList.remove('is-visible');
  }
  const msgInput = document.getElementById('form-message');
  if (msgInput) msgInput.removeAttribute('aria-invalid');
  setEnquiryDatesError('');
}

const CAL_MONTH_KEY = 'vistavilla_cal_month';

function consumeCalMonth() {
  try {
    const month = sessionStorage.getItem(CAL_MONTH_KEY);
    if (month) sessionStorage.removeItem(CAL_MONTH_KEY);
    return month && /^\d{4}-\d{2}$/.test(month) ? month : '';
  } catch (_) {
    return '';
  }
}

function scrollToHeroDatePicker(opts = {}) {
  showHeroDateError('');
  if (dateRangePicker) {
    dateRangePicker.open('checkin', { ...opts, pinDatesUnderHeader: true });
  }
}

function initEnquiryFormFocusScroll() {
  const form = document.getElementById('enquiry-form');
  if (!form) return;
  form.querySelectorAll('input, textarea').forEach((el) => {
    el.addEventListener('focus', () => {
      window.requestAnimationFrame(() => {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    });
  });
}

function stepGuests(type, delta) {
  const { maxAdults, maxChildren, maxGuests } = SITE_CONFIG.property;
  if (type === 'adults') {
    const next = Math.max(1, Math.min(maxAdults, state.adults + delta));
    if (next + state.children <= maxGuests) state.adults = next;
  } else if (type === 'children') {
    const next = Math.max(0, Math.min(maxChildren, state.children + delta));
    if (state.adults + next <= maxGuests) state.children = next;
  }
  renderGuestsUI();
  persistStay();
}

function renderGuestsUI() {
  const { maxAdults, maxChildren, maxGuests } = SITE_CONFIG.property;
  const total = state.adults + state.children;

  document.querySelectorAll('[data-guest-count="adults"]').forEach((el) => {
    el.textContent = String(state.adults);
  });
  document.querySelectorAll('[data-guest-count="children"]').forEach((el) => {
    el.textContent = String(state.children);
  });

  document.querySelectorAll('[data-guest-step="adults:-1"]').forEach((btn) => {
    btn.disabled = state.adults <= 1;
  });
  document.querySelectorAll('[data-guest-step="adults:1"]').forEach((btn) => {
    btn.disabled = state.adults >= maxAdults || total >= maxGuests;
  });
  document.querySelectorAll('[data-guest-step="children:-1"]').forEach((btn) => {
    btn.disabled = state.children <= 0;
  });
  document.querySelectorAll('[data-guest-step="children:1"]').forEach((btn) => {
    btn.disabled = state.children >= maxChildren || total >= maxGuests;
  });

  const summaryText = formatGuestsSummary(state.adults, state.children, state.lang);
  document.querySelectorAll('[data-guests-summary]').forEach((el) => {
    el.textContent = summaryText;
  });
  const compactEl = document.getElementById('booking-guests-summary-text');
  if (compactEl) {
    const parts = formatGuestsCompactParts(state.adults, state.children, state.lang);
    compactEl.innerHTML = `${escapeHtml(parts.adults)} <span class="booking-guests-summary__muted">· ${escapeHtml(parts.children)}</span>`;
  }
}

function buildBreakdownLines(calc) {
  const lines = [];
  if (calc.currentTierNights > 0) {
    const nLabel = formatNightsLabel(calc.currentTierNights, state.lang);
    lines.push({
      left: `${nLabel} × ${formatEur(calc.currentRate, state.lang)}`,
      right: formatEur(calc.currentTierNights * calc.currentRate, state.lang),
    });
  }
  if (calc.nextTierNights > 0) {
    const nLabel = formatNightsLabel(calc.nextTierNights, state.lang);
    lines.push({
      left: `${nLabel} × ${formatEur(calc.nextRate, state.lang)}`,
      right: formatEur(calc.nextTierNights * calc.nextRate, state.lang),
    });
  }
  return lines;
}

function buildSummaryBoxHtml(calc) {
  const dict = t();
  const startRate = getStartingNightlyRate();
  const pricing = getStayPricing();

  if (!calc) {
    const bgnLine = SITE_CONFIG.pricing.showBgnEquivalent
      ? `<span class="summary-box__bgn">${escapeHtml(formatBgnFromEur(startRate, state.lang))}</span>`
      : '';
    return `
      <div class="summary-box__row">
        <span>${escapeHtml(dict.selectDatesPrompt)}</span>
      </div>
      <div class="summary-box__total-row">
        <span class="summary-box__total">${escapeHtml(dict.priceFromLabel)} ${escapeHtml(formatEur(startRate, state.lang))} <span style="font-size:15px;font-weight:400;color:var(--muted);">${escapeHtml(dict.perNightShort)}</span></span>
        ${bgnLine}
      </div>
      <div class="summary-box__promise">${SVG_CLOCK}<span>${escapeHtml(dict.availabilityPromise)}</span></div>
    `;
  }

  const rowsHtml = buildBreakdownLines(calc)
    .map(
      (line) =>
        `<div class="summary-box__row"><span>${escapeHtml(line.left)}</span><span class="tabular">${escapeHtml(line.right)}</span></div>`
    )
    .join('');

  let pctDiscountRow = '';
  if (pricing.longStayDiscountEur > 0) {
    const label =
      pricing.longStayKind === 'monthly' ? dict.discountMonthlyLine : dict.discountWeeklyLine;
    pctDiscountRow = `<div class="summary-box__row" style="color:var(--accent-label);"><span>${escapeHtml(label)}</span><span class="tabular">−${escapeHtml(formatEur(pricing.longStayDiscountEur, state.lang))}</span></div>`;
  } else if (pricing.vistaActive) {
    pctDiscountRow = `<div class="summary-box__row" style="color:var(--accent-label);"><span>${escapeHtml(dict.discountCodeLine)}</span><span class="tabular">−${escapeHtml(formatEur(pricing.vistaDiscountEur, state.lang))}</span></div>`;
  }

  let bookingPromoRow = '';
  if (pricing.bookingPromoApplied && pricing.bookingPromoDiscountEur > 0) {
    const promoParts = formatBookingPromoLineParts(pricing.bookingPromoDiscountEur, state.lang);
    bookingPromoRow = `<div class="summary-box__row" style="color:var(--accent-label);"><span>${escapeHtml(promoParts.left)}</span><span class="tabular">${escapeHtml(promoParts.right)}</span></div>`;
  }
  const totalEur = pricing.grandTotalEur;

  const bgnLine = SITE_CONFIG.pricing.showBgnEquivalent
    ? `<span class="summary-box__bgn">${escapeHtml(formatBgnFromEur(totalEur, state.lang))}</span>`
    : '';

  const splitNote = calc.isSplitRate
    ? `<p class="field__hint" style="margin-top:8px;">${escapeHtml(dict.rateSplitNote)}</p>`
    : '';

  const promoHintNotes = buildBookingPromoIneligibleHtml(pricing.bookingPromoIneligibleNotes)
    .replace(/tot__note/g, 'field__hint')
    .replace(/tot__note--promo-hint/g, 'field__hint promo-notice');

  return `
    ${rowsHtml}
    ${bookingPromoRow}
    ${pctDiscountRow}
    <div class="summary-box__total-row">
      <span class="summary-box__total">${escapeHtml(dict.totalLabel)} ${escapeHtml(formatEur(totalEur, state.lang))}</span>
      ${bgnLine}
    </div>
    ${promoHintNotes}
    ${splitNote}
    <div class="summary-box__promise">${SVG_CLOCK}<span>${escapeHtml(dict.availabilityPromise)}</span></div>
  `;
}

function renderPricingUI() {
  const dict = t();
  const startRate = getStartingNightlyRate();
  const calc = calculateStayPrice(state.checkin, state.checkout);
  const pricing = bookingDatesAreValid() ? getStayPricing() : null;

  const nightlyEl = document.getElementById('booking-nightly-rate');
  if (nightlyEl) nightlyEl.textContent = formatEur(startRate, state.lang);

  const totalsEl = document.getElementById('booking-totals');
  if (totalsEl) totalsEl.innerHTML = buildBookingTotalsHtml(calc);

  renderPromoPills(pricing);
  renderBookingPromoTeaser(pricing);
  renderCompactBookingCopy();
  syncBookingCompactUi();

  const heroRow = document.getElementById('hero-offer-row');
  if (heroRow) {
    if (pricing) {
      heroRow.hidden = false;
      const strikeFrom = pricing.subtotalEur;
      const showStrike =
        pricing.grandTotalEur < strikeFrom - 0.005 ||
        pricing.discountEur > 0 ||
        pricing.bookingPromoApplied;
      const strike = showStrike
        ? `<s class="num">${escapeHtml(formatEur(strikeFrom, state.lang))}</s>`
        : '';
      heroRow.innerHTML = `${strike}<b class="num" id="hero-offer-total">${escapeHtml(formatEur(pricing.grandTotalEur, state.lang))}</b><span id="hero-offer-caption">${escapeHtml(formatNightsLabel(pricing.nights, state.lang))} · ${escapeHtml(dict.totalLabel.toLowerCase())}</span>`;
    } else {
      heroRow.hidden = true;
      heroRow.innerHTML = '';
    }
  }

  const afterChange = sofiaAtOrAfterRateChange();
  document.querySelectorAll('[data-week-eur]').forEach((el) => {
    el.textContent = formatEur(afterChange ? RATE_CARD_WEEKLY_FEB_EUR : RATE_CARD_WEEKLY_JAN_EUR, state.lang);
  });
  document.querySelectorAll('[data-month-eur]').forEach((el) => {
    el.textContent = formatEur(afterChange ? RATE_CARD_MONTHLY_FEB_EUR : RATE_CARD_MONTHLY_JAN_EUR, state.lang);
  });
  const futureRate = document.getElementById('booking-future-rate');
  if (futureRate) futureRate.hidden = afterChange;
  document.querySelectorAll('.rate-card__sub').forEach((el) => {
    el.hidden = afterChange;
  });

  const mobileRateEl = document.getElementById('mobile-bar-rate');
  if (mobileRateEl) {
    mobileRateEl.textContent = formatEur(startRate, state.lang);
  }
  const mobileSub = document.getElementById('mobile-bar-sub');
  if (mobileSub) {
    if (pricing) {
      mobileSub.textContent = `${formatNightsLabel(pricing.nights, state.lang)} · ${formatEur(pricing.grandTotalEur, state.lang)}`;
    } else {
      mobileSub.textContent = '';
    }
  }

  const summaryHtml = buildSummaryBoxHtml(calc);
  const sheetSummaryEl = document.getElementById('sheet-summary');
  if (sheetSummaryEl) sheetSummaryEl.innerHTML = summaryHtml;

  syncEnquiryHiddenFields();
  if (state.enquiryOpen) {
    updateEnquiryModalSummary();
  }

  syncInlineCtaMobileBar();
}

/* ==========================================================================
   Mobile Gallery & Accessible Fullscreen Lightbox (All 15 Photos)
   ========================================================================== */
function renderMobileGallery() {
  const photo = GALLERY_PHOTOS[state.mobileGalleryIdx];
  if (!photo) return;
  const img = document.getElementById('mobile-gallery-img');
  if (!img) return;
  const count = document.getElementById('mobile-gallery-count');
  const room = document.getElementById('mobile-gallery-room');

  if (img) {
    img.src = photo.thumb;
    img.alt = state.lang === 'bg' ? photo.captionBg : photo.captionEn;
  }
  if (count) {
    count.textContent = `${state.mobileGalleryIdx + 1} / ${GALLERY_PHOTOS.length}`;
  }
  if (room) {
    room.textContent = state.lang === 'bg' ? photo.roomBg : photo.roomEn;
  }
}

function stepMobileGallery(delta) {
  const len = GALLERY_PHOTOS.length;
  state.mobileGalleryIdx = (state.mobileGalleryIdx + delta + len) % len;
  renderMobileGallery();
}

function openLightbox(index) {
  state.lastFocused = document.activeElement;
  state.lightboxIdx = ((index % GALLERY_PHOTOS.length) + GALLERY_PHOTOS.length) % GALLERY_PHOTOS.length;
  const backdrop = document.getElementById('lightbox-backdrop');
  const dialog = document.getElementById('lightbox-dialog');
  if (!backdrop || !dialog) return;
  backdrop.hidden = false;
  document.body.classList.add('no-scroll');
  updateMobileBarVisibility();
  renderLightbox();
  dialog.focus();
}

function closeLightbox() {
  const backdrop = document.getElementById('lightbox-backdrop');
  if (!backdrop || backdrop.hidden) return;
  backdrop.hidden = true;
  document.body.classList.remove('no-scroll');
  updateMobileBarVisibility();
  if (state.lastFocused && typeof state.lastFocused.focus === 'function') {
    state.lastFocused.focus();
  }
}

function renderLightbox() {
  const photo = GALLERY_PHOTOS[state.lightboxIdx];
  if (!photo) return;
  const img = document.getElementById('lightbox-img');
  const counter = document.getElementById('lightbox-counter');
  const caption = document.getElementById('lightbox-caption');

  const desc = state.lang === 'bg' ? photo.captionBg : photo.captionEn;
  const room = state.lang === 'bg' ? photo.roomBg : photo.roomEn;

  if (img) {
    img.src = photo.full;
    img.alt = desc;
  }
  if (counter) counter.textContent = `${state.lightboxIdx + 1} / ${GALLERY_PHOTOS.length}`;
  if (caption) caption.textContent = `${room} — ${desc}`;
}

function stepLightbox(delta) {
  const len = GALLERY_PHOTOS.length;
  state.lightboxIdx = (state.lightboxIdx + delta + len) % len;
  renderLightbox();
}

function attachSwipe(el, onSwipeLeft, onSwipeRight) {
  if (!el) return;
  let startX = 0;
  let startY = 0;
  el.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    },
    { passive: true }
  );
  el.addEventListener(
    'touchend',
    (e) => {
      if (e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) onSwipeLeft();
        else onSwipeRight();
      }
    },
    { passive: true }
  );
}

/* ==========================================================================
   Mobile Bottom Sheet & Smart Sticky Bar Visibility
   ========================================================================== */
function openBookingSheet() {
  state.lastFocused = document.activeElement;
  state.sheetOpen = true;
  const backdrop = document.getElementById('booking-sheet-backdrop');
  const sheet = document.getElementById('booking-sheet');
  backdrop.hidden = false;
  requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
  });
  document.body.classList.add('no-scroll');
  updateMobileBarVisibility();

  // Push history entry so phone Back button closes the sheet cleanly
  try {
    history.pushState({ vistaSheet: true }, '');
    state.sheetHistoryPushed = true;
  } catch (_) {
    state.sheetHistoryPushed = false;
  }

  sheet.focus();
}

function closeBookingSheet({ fromPopstate = false } = {}) {
  if (!state.sheetOpen) return;
  state.sheetOpen = false;
  const backdrop = document.getElementById('booking-sheet-backdrop');
  backdrop.classList.remove('is-open');
  document.body.classList.remove('no-scroll');

  setTimeout(() => {
    if (!state.sheetOpen) backdrop.hidden = true;
  }, 210);

  if (!fromPopstate && state.sheetHistoryPushed) {
    state.sheetHistoryPushed = false;
    try {
      history.back();
    } catch (_) {
      // Ignore
    }
  } else {
    state.sheetHistoryPushed = false;
  }

  updateMobileBarVisibility();
  if (state.lastFocused && typeof state.lastFocused.focus === 'function') {
    state.lastFocused.focus();
  }
}

let keyboardLikelyOpen = false;
let inlineCtaObserver = null;

function syncInlineCtaMobileBar() {
  const bar = document.getElementById('mobile-bar');
  const inline = document.getElementById('inline-booking-cta');
  if (!bar || !inline || window.innerWidth >= 1100) {
    bar?.classList.remove('off');
    return;
  }
  const rect = inline.getBoundingClientRect();
  const visible = rect.top < window.innerHeight && rect.bottom > 0;
  bar.classList.toggle('off', visible);
}

function initInlineCtaObserver() {
  const bar = document.getElementById('mobile-bar');
  const inline = document.getElementById('inline-booking-cta');
  if (!bar || !inline) return;

  if (inlineCtaObserver) inlineCtaObserver.disconnect();
  inlineCtaObserver = new IntersectionObserver(
    (entries) => {
      if (window.innerWidth >= 1100) {
        bar.classList.remove('off');
        return;
      }
      const intersecting = entries.some((entry) => entry.isIntersecting);
      bar.classList.toggle('off', intersecting);
    },
    { root: null, threshold: 0, rootMargin: '0px' }
  );
  inlineCtaObserver.observe(inline);

  window.addEventListener(
    'resize',
    () => {
      syncHeroPromoBadgeFromDom();
      renderBookingLeadNote();
      renderCompactBookingCopy();
      syncBookingCompactUi();
      if (window.innerWidth >= 1100) {
        bar.classList.remove('off');
      } else {
        syncInlineCtaMobileBar();
      }
    },
    { passive: true }
  );
  syncInlineCtaMobileBar();
}

function initMobileMenu() {
  const btn = document.getElementById('mobile-menu-btn');
  const nav = document.getElementById('mobile-nav');
  if (!btn || !nav) return;
  btn.addEventListener('click', () => {
    const open = nav.classList.toggle('is-open');
    btn.setAttribute('aria-expanded', String(open));
  });
  nav.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      nav.classList.remove('is-open');
      btn.setAttribute('aria-expanded', 'false');
    });
  });
}

function updateMobileBarVisibility() {
  const bar = document.getElementById('mobile-bar');
  if (!bar) return;
  const lightboxOpen = Boolean(document.getElementById('lightbox-backdrop') && !document.getElementById('lightbox-backdrop').hidden);
  const privacyEl = document.getElementById('privacy-backdrop');
  const privacyOpen = Boolean(privacyEl && !privacyEl.hidden);
  const enquiryOpen = state.enquiryOpen || Boolean(document.getElementById('enquiry-backdrop') && !document.getElementById('enquiry-backdrop').hidden);
  const shouldHide = state.sheetOpen || enquiryOpen || lightboxOpen || privacyOpen || keyboardLikelyOpen;
  bar.classList.toggle('is-hidden', shouldHide);
  if (!shouldHide) syncInlineCtaMobileBar();
}

function setPageInert(on) {
  for (const sel of ['main', '.site-header', '.site-footer', '.mobile-bar']) {
    const el = document.querySelector(sel);
    if (!el) continue;
    if (on) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }
}

function openEnquiryModal(options = {}) {
  state.enquiryDatesOptional = Boolean(options.datesOptional);
  state.lastFocused = document.activeElement;
  state.enquiryOpen = true;
  const backdrop = document.getElementById('enquiry-backdrop');
  const dialog = document.getElementById('enquiry-dialog');
  const form = document.getElementById('enquiry-form');
  const confirmation = document.getElementById('enquiry-confirmation');
  if (form) form.hidden = false;
  if (confirmation) confirmation.hidden = true;
  const reqHint = document.getElementById('enquiry-required-hint');
  if (reqHint) reqHint.hidden = false;
  clearEnquiryFormErrors();
  if (form) form.reset();
  updateEnquiryModalSummary();
  const startedEl = document.getElementById('form-started-at');
  if (startedEl) startedEl.value = String(Date.now());
  const hp = document.getElementById('form-website');
  if (hp) hp.value = '';
  const globalErr = document.getElementById('form-global-error');
  if (globalErr) {
    globalErr.classList.remove('is-visible');
    globalErr.textContent = '';
  }
  backdrop.hidden = false;
  document.body.classList.add('no-scroll');
  setPageInert(true);
  updateMobileBarVisibility();
  dialog?.focus();
}

function closeEnquiryModal() {
  const backdrop = document.getElementById('enquiry-backdrop');
  if (!backdrop || backdrop.hidden) return;
  const confirmation = document.getElementById('enquiry-confirmation');
  const form = document.getElementById('enquiry-form');
  const hadSuccess = confirmation && !confirmation.hidden;
  state.enquiryOpen = false;
  state.enquiryDatesOptional = false;
  backdrop.hidden = true;
  document.body.classList.remove('no-scroll');
  setPageInert(false);
  if (hadSuccess && form) {
    form.reset();
    confirmation.hidden = true;
    form.hidden = false;
    const reqHint = document.getElementById('enquiry-required-hint');
    if (reqHint) reqHint.hidden = false;
  }
  updateMobileBarVisibility();
  if (state.lastFocused && typeof state.lastFocused.focus === 'function') {
    state.lastFocused.focus();
  }
}

/* ==========================================================================
   Privacy Policy Modal
   ========================================================================== */
function openPrivacyModal() {
  state.lastFocused = document.activeElement;
  const backdrop = document.getElementById('privacy-backdrop');
  const dialog = document.getElementById('privacy-dialog');
  if (!backdrop || !dialog) return;
  backdrop.hidden = false;
  document.body.classList.add('no-scroll');
  updateMobileBarVisibility();
  dialog.focus();
}

function closePrivacyModal() {
  const backdrop = document.getElementById('privacy-backdrop');
  if (!backdrop || backdrop.hidden) return;
  backdrop.hidden = true;
  document.body.classList.remove('no-scroll');
  updateMobileBarVisibility();
  if (state.lastFocused && typeof state.lastFocused.focus === 'function') {
    state.lastFocused.focus();
  }
}

/* ==========================================================================
   Focus Trap Helper for Modals / Bottom Sheet
   ========================================================================== */
function trapFocusIn(container, event) {
  if (event.key !== 'Tab') return;
  const sel =
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  const focusables = [...container.querySelectorAll(sel)].filter(
    (el) => !el.closest('[hidden]') && el.offsetParent !== null
  );
  if (focusables.length === 0) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

/* ==========================================================================
   Enquiry Form Inline Validation & Submission
   ========================================================================== */
function setFieldError(inputId, errorId, message) {
  const input = document.getElementById(inputId);
  const err = document.getElementById(errorId);
  if (input) input.setAttribute('aria-invalid', 'true');
  if (err) {
    err.innerHTML = `${SVG_ALERT}<span>${escapeHtml(message)}</span>`;
    err.classList.add('is-visible');
  }
}

function clearFieldError(inputId, errorId) {
  const input = document.getElementById(inputId);
  const err = document.getElementById(errorId);
  if (input) input.removeAttribute('aria-invalid');
  if (err) {
    err.innerHTML = '';
    err.classList.remove('is-visible');
  }
}

function isValidEmail(val) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val.trim());
}

function isValidPhone(val) {
  const cleaned = val.trim();
  if (!/^[+\d\s().\-/]{6,24}$/.test(cleaned)) return false;
  const digits = cleaned.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

function setEnquiryDatesError(message) {
  const err = document.getElementById('err-enquiry-dates');
  if (!err) return;
  if (message) {
    err.innerHTML = `${SVG_ALERT}<span>${escapeHtml(message)}</span>`;
    err.classList.add('is-visible');
    err.setAttribute('tabindex', '-1');
    err.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    err.focus({ preventScroll: true });
  } else {
    err.innerHTML = '';
    err.classList.remove('is-visible');
    err.removeAttribute('tabindex');
  }
}

function validateEnquiryForm() {
  const dict = t();
  let firstInvalid = null;

  const nameEl = document.getElementById('form-name');
  const contactEl = document.getElementById('form-contact');

  clearFieldError('form-name', 'err-name');
  clearFieldError('form-contact', 'err-contact');
  setEnquiryDatesError('');

  const datesOptional = state.enquiryDatesOptional;
  if (!datesOptional && (!state.checkin || !state.checkout)) {
    if (!state.checkin) {
      setEnquiryDatesError(dict.errCheckinRequired);
      firstInvalid = firstInvalid || document.querySelector('[data-date-trigger="hero-checkin"]');
    } else {
      setEnquiryDatesError(dict.errCheckoutRequired);
      firstInvalid = firstInvalid || document.querySelector('[data-date-trigger="hero-checkout"]');
    }
  } else if (!datesOptional && state.checkin && state.checkout) {
    const inDate = parseIsoDate(state.checkin);
    const outDate = parseIsoDate(state.checkout);
    if (inDate && outDate && outDate.getTime() <= inDate.getTime()) {
      setEnquiryDatesError(dict.errCheckoutBefore);
      firstInvalid = firstInvalid || document.getElementById('hero-checkout');
    } else if (!stayMeetsMinNights(state.checkin, state.checkout)) {
      setEnquiryDatesError(dict.errMinStay);
      firstInvalid = firstInvalid || document.getElementById('hero-checkout');
    }
  }

  const today = parseIsoDate(getTodayIso());
  const inDate = parseIsoDate(state.checkin);
  if (state.checkin && inDate && today && inDate.getTime() < today.getTime()) {
    setEnquiryDatesError(dict.errCheckinPast);
  }

  if (!nameEl.value.trim()) {
    setFieldError('form-name', 'err-name', dict.errNameRequired);
    firstInvalid = firstInvalid || nameEl;
  }

  const contactVal = contactEl.value.trim();
  if (!contactVal) {
    setFieldError('form-contact', 'err-contact', dict.errContactRequired);
    firstInvalid = firstInvalid || contactEl;
  } else if (!isValidEmail(contactVal) && !isValidPhone(contactVal)) {
    setFieldError('form-contact', 'err-contact', dict.errContactInvalid);
    firstInvalid = firstInvalid || contactEl;
  }

  if (firstInvalid) {
    firstInvalid.focus();
    return false;
  }
  return true;
}

function applyServerEnquiryErrors(errors) {
  if (!errors || typeof errors !== 'object') return;
  if (errors.name) setFieldError('form-name', 'err-name', errors.name);
  if (errors.contact) setFieldError('form-contact', 'err-contact', errors.contact);
  if (errors.checkin || errors.checkout || errors.nights) {
    setEnquiryDatesError(errors.checkin || errors.checkout || errors.nights);
  }
  if (errors.note) {
    const globalErr = document.getElementById('form-global-error');
    if (globalErr) {
      globalErr.textContent = errors.note;
      globalErr.classList.add('is-visible');
    }
  }
}

async function handleEnquirySubmit(event) {
  event.preventDefault();
  const globalErr = document.getElementById('form-global-error');
  globalErr.classList.remove('is-visible');
  globalErr.textContent = '';

  if (!validateEnquiryForm()) return;

  const dict = t();
  const submitBtn = document.getElementById('form-submit-btn');
  const form = document.getElementById('enquiry-form');
  const confirmation = document.getElementById('enquiry-confirmation');

  const calc = calculateStayPrice(state.checkin, state.checkout);
  const pricing = getStayPricing();
  const contactVal = document.getElementById('form-contact').value.trim();
  const nameVal = document.getElementById('form-name').value.trim();
  const msgVal = document.getElementById('form-message').value.trim();
  const optinChecked = document.getElementById('form-optin').checked;
  const startedAt = Number(document.getElementById('form-started-at')?.value || Date.now());

  const datesOptional = state.enquiryDatesOptional;
  const body = {
    name: nameVal,
    contact: contactVal,
    note: msgVal,
    optin: optinChecked,
    checkin: datesOptional ? '' : state.checkin,
    checkout: datesOptional ? '' : state.checkout,
    adults: state.adults,
    children: state.children,
    promo: datesOptional ? '' : state.promoCode || '',
    nights: datesOptional ? 0 : pricing?.nights ?? (calc ? calc.nights : 0),
    total: datesOptional ? 0 : pricing?.grandTotalEur ?? 0,
    lang: state.lang,
    website: document.getElementById('form-website')?.value || '',
    form_started_at: startedAt,
  };

  submitBtn.disabled = true;
  submitBtn.textContent = dict.formSubmitting;

  try {
    const enquiryHeaders = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (isNoStatsDevice()) enquiryHeaders['X-VV-No-Stats'] = '1';
    const res = await fetch('/api/enquiry', {
      method: 'POST',
      headers: enquiryHeaders,
      body: JSON.stringify(body),
    });

    if (res.status === 422) {
      const data = await res.json();
      applyServerEnquiryErrors(data.errors);
      const today = sofiaTodayIso();
      void fetchAvailabilityWindow(addDaysIso(today, -5), addDaysIso(today, 120), { force: true });
      return;
    }

    if (res.status === 429) {
      globalErr.textContent = dict.errSubmitFailed;
      globalErr.classList.add('is-visible');
      return;
    }

    if (res.status >= 500) {
      globalErr.textContent = dict.errServerFailed;
      globalErr.classList.add('is-visible');
      return;
    }

    if (!res.ok) {
      throw new Error('Request rejected');
    }

    const rangeText = `${formatHumanDate(state.checkin, state.lang)} – ${formatHumanDate(state.checkout, state.lang)}`;
    const nightsText = calc ? formatNightsLabel(calc.nights, state.lang) : '';
    const adj = getAdjustedTotals(calc);
    const totalStr = adj ? formatEur(adj.grandTotalEur, state.lang) : '';

    document.getElementById('confirm-summary-text').textContent = dict.confirmBody(
      rangeText,
      nightsText,
      totalStr
    );

    form.hidden = true;
    confirmation.hidden = false;
    const reqHint = document.getElementById('enquiry-required-hint');
    if (reqHint) reqHint.hidden = true;
    confirmation.focus();
    initPhoneCTAs();
  } catch (_) {
    globalErr.innerHTML = `<span>${escapeHtml(dict.errNetwork)}</span> <button type="button" class="link-btn" id="enquiry-retry-btn">${escapeHtml(dict.errRetryBtn)}</button>`;
    globalErr.classList.add('is-visible');
    document.getElementById('enquiry-retry-btn')?.addEventListener('click', () => {
      globalErr.classList.remove('is-visible');
      form?.requestSubmit();
    });
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = dict.sendRequestBtn;
  }
}

/* ==========================================================================
   Newsletter Sign-up (near footer, no pop-up)
   ========================================================================== */
async function handleNewsletterSubmit(event) {
  event.preventDefault();
  const dict = t();
  const emailInput = document.getElementById('newsletter-email');
  const statusEl = document.getElementById('newsletter-status');
  const btn = document.getElementById('newsletter-submit');

  const email = emailInput.value.trim();
  statusEl.className = 'newsletter-status';
  statusEl.textContent = '';
  emailInput.removeAttribute('aria-invalid');

  if (!isValidEmail(email)) {
    emailInput.setAttribute('aria-invalid', 'true');
    statusEl.className = 'newsletter-status newsletter-status--err';
    statusEl.textContent = dict.newsletterErrInvalid;
    emailInput.focus();
    return;
  }

  btn.disabled = true;
  btn.textContent = dict.formSubmitting;

  try {
    const res = await fetch('/api/newsletter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email, lang: state.lang }),
    });
    if (!res.ok) throw new Error('Newsletter error');

    emailInput.value = '';
    statusEl.className = 'newsletter-status newsletter-status--ok';
    statusEl.textContent = dict.newsletterSuccess;
  } catch (_) {
    statusEl.className = 'newsletter-status newsletter-status--err';
    statusEl.textContent = dict.errSubmitFailed;
  } finally {
    btn.disabled = false;
    btn.textContent = dict.newsletterBtn;
  }
}

/* ==========================================================================
   Scroll-Spy Active Navigation Cue
   ========================================================================== */
function initScrollSpy() {
  const navLinks = Array.from(document.querySelectorAll('.desktop-nav a[data-nav]'));
  if (!navLinks.length || !('IntersectionObserver' in window)) return;

  const sections = navLinks
    .map((a) => document.getElementById(a.getAttribute('data-nav')))
    .filter(Boolean);

  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
      if (visible.length === 0) return;
      const activeId = visible[0].target.id;
      navLinks.forEach((a) => {
        if (a.getAttribute('data-nav') === activeId) {
          a.setAttribute('aria-current', 'location');
        } else {
          a.removeAttribute('aria-current');
        }
      });
    },
    { rootMargin: '-25% 0px -55% 0px', threshold: [0.1, 0.4] }
  );

  sections.forEach((sec) => observer.observe(sec));
}

/* ==========================================================================
   Event Wiring & Bootstrap
   ========================================================================== */
function initEvents() {
  document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      persistStay();
    });
  });
  document.addEventListener('click', (e) => {
    const stay = e.target.closest('a[data-event-month]');
    if (!stay) return;
    const month = stay.getAttribute('data-event-month');
    if (!month) return;
    const plainLeft =
      e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
    if (!plainLeft) return;
    try {
      sessionStorage.setItem(CAL_MONTH_KEY, month);
    } catch (_) {
      // ignore
    }
  });
  window.addEventListener('pagehide', persistStay);

  // Synced date fields
  document.querySelectorAll('[data-sync-date]').forEach((input) => {
    input.addEventListener('change', (e) => {
      syncDates(input.getAttribute('data-sync-date'), e.target.value);
    });
  });

  document.getElementById('booking-guests-toggle')?.addEventListener('click', () => {
    state.guestsOpen = true;
    syncBookingCompactUi();
    const first = document.querySelector('#booking-guest-steppers .stp__btn:not(:disabled)');
    first?.focus({ preventScroll: true });
  });

  const viewRow = document.getElementById('view-row');
  if (viewRow) {
    viewRow.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const tiles = [...viewRow.querySelectorAll('.photo-tile')];
      const i = tiles.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const next = e.key === 'ArrowRight' ? Math.min(tiles.length - 1, i + 1) : Math.max(0, i - 1);
      tiles[next].focus();
      tiles[next].scrollIntoView({ inline: 'nearest', block: 'nearest' });
    });
    viewRow.querySelectorAll('.photo-tile').forEach((btn) => {
      btn.addEventListener('focus', () => {
        btn.scrollIntoView({ inline: 'nearest', block: 'nearest' });
      });
    });
  }

  // Guest steppers (Hero popover, Mobile sheet, Enquiry form)
  document.addEventListener('click', (e) => {
    const stepBtn = e.target.closest('[data-guest-step]');
    if (stepBtn) {
      const [type, deltaStr] = stepBtn.getAttribute('data-guest-step').split(':');
      stepGuests(type, Number(deltaStr));
      return;
    }

    const lbTrigger = e.target.closest('[data-open-lightbox]');
    if (lbTrigger) {
      const idx = galleryIndexFromTrigger(lbTrigger.getAttribute('data-open-lightbox'));
      if (idx >= 0) openLightbox(idx);
      return;
    }

    const privacyTrigger = e.target.closest('[data-open-privacy]');
    if (privacyTrigger) {
      openPrivacyModal();
    }
  });

  // Hero guests popover toggle
  const guestsTrigger = document.getElementById('hero-guests-trigger');
  const guestsPopover = document.getElementById('hero-guests-popover');
  const guestsDone = document.getElementById('hero-guests-done');

  if (guestsTrigger && guestsPopover) {
    guestsTrigger.addEventListener('click', () => {
      const isOpen = !guestsPopover.hidden;
      guestsPopover.hidden = isOpen;
      guestsTrigger.setAttribute('aria-expanded', String(!isOpen));
    });

    guestsDone?.addEventListener('click', () => {
      guestsPopover.hidden = true;
      guestsTrigger.setAttribute('aria-expanded', 'false');
      guestsTrigger.focus();
    });

    document.addEventListener('click', (e) => {
      if (
        !guestsPopover.hidden &&
        !guestsPopover.contains(e.target) &&
        !guestsTrigger.contains(e.target)
      ) {
        guestsPopover.hidden = true;
        guestsTrigger.setAttribute('aria-expanded', 'false');
      }
    });
  }

  document.getElementById('enquiry-no-dates-btn')?.addEventListener('click', () => {
    openEnquiryModal({ datesOptional: true });
  });

  document.getElementById('promo-toggle-btn')?.addEventListener('click', () => {
    const row = document.getElementById('promo-row');
    const input = document.getElementById('promo-code');
    const toggle = document.getElementById('promo-toggle-btn');
    if (!row) return;
    const show = row.hidden;
    row.hidden = !show;
    toggle?.setAttribute('aria-expanded', String(show));
    if (show) {
      input?.focus({ preventScroll: true });
    }
  });

  const openPromoFromUrl = () => {
    const code = new URLSearchParams(window.location.search).get('promo');
    if (!code) return;
    const row = document.getElementById('promo-row');
    const input = document.getElementById('promo-code');
    const toggle = document.getElementById('promo-toggle-btn');
    if (row) {
      row.hidden = false;
      toggle?.setAttribute('aria-expanded', 'true');
    }
    if (input) {
      input.value = code.trim();
      applyPromoFromInput();
    }
  };
  openPromoFromUrl();

  const handleSelectDatesClick = () => {
    const dict = t();
    if (!state.checkin || !state.checkout) {
      scrollToHeroDatePicker();
      return;
    }
    if (!bookingDatesAreValid()) {
      if (
        state.checkin &&
        state.checkout &&
        stayNightCount(state.checkin, state.checkout) > 0 &&
        stayNightCount(state.checkin, state.checkout) < publicMinStayNights()
      ) {
        showHeroDateError(dict.errMinStay);
      } else {
        showHeroDateError(dict.errCheckoutBefore);
      }
      return;
    }
    openEnquiryModal({ datesOptional: false });
  };

  document.querySelectorAll('[data-action="hero-select-dates"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!state.checkin || !state.checkout) {
        scrollToHeroDatePicker();
        return;
      }
      handleSelectDatesClick();
    });
  });

  // Booking CTA: select dates or open enquiry
  document.querySelectorAll('[data-action="check-dates"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dict = t();
      if (!state.checkin || !state.checkout) {
        scrollToHeroDatePicker();
        return;
      }
      if (!bookingDatesAreValid()) {
        if (
          state.checkin &&
          state.checkout &&
          stayNightCount(state.checkin, state.checkout) > 0 &&
          stayNightCount(state.checkin, state.checkout) < publicMinStayNights()
        ) {
          showHeroDateError(dict.errMinStay);
        } else {
          showHeroDateError(dict.errCheckoutBefore);
        }
        return;
      }
      openEnquiryModal({ datesOptional: false });
    });
  });

  document.getElementById('promo-apply-btn')?.addEventListener('click', applyPromoFromInput);
  document.getElementById('promo-code')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyPromoFromInput();
    }
  });
  document.getElementById('promo-code')?.addEventListener('input', (e) => {
    if (!(e.target.value || '').trim()) {
      clearPromoFieldError();
    }
  });

  document.querySelectorAll('[data-action="open-sheet"]').forEach((btn) => {
    btn.addEventListener('click', openBookingSheet);
  });

  document.getElementById('host-focus-form-btn')?.addEventListener('click', openEnquiryModal);

  const enquiryBackdrop = document.getElementById('enquiry-backdrop');
  const enquiryDialog = document.getElementById('enquiry-dialog');
  document.getElementById('enquiry-close')?.addEventListener('click', closeEnquiryModal);
  enquiryBackdrop?.addEventListener('click', (e) => {
    if (e.target === enquiryBackdrop) closeEnquiryModal();
  });
  enquiryDialog?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeEnquiryModal();
      return;
    }
    trapFocusIn(enquiryDialog, e);
  });

  // Mobile sheet controls
  const sheetBackdrop = document.getElementById('booking-sheet-backdrop');
  const sheetDialog = document.getElementById('booking-sheet');

  document.getElementById('sheet-close-btn')?.addEventListener('click', () => closeBookingSheet());
  sheetBackdrop?.addEventListener('click', (e) => {
    if (e.target === sheetBackdrop) closeBookingSheet();
  });
  sheetDialog?.addEventListener('keydown', (e) => trapFocusIn(sheetDialog, e));

  document.getElementById('sheet-continue-btn')?.addEventListener('click', () => {
    closeBookingSheet();
    setTimeout(openEnquiryModal, 230);
  });

  window.addEventListener('popstate', () => {
    if (state.sheetOpen) {
      closeBookingSheet({ fromPopstate: true });
    }
  });

  // Mobile gallery controls + touch swipe
  document.getElementById('mobile-gallery-prev')?.addEventListener('click', () => stepMobileGallery(-1));
  document.getElementById('mobile-gallery-next')?.addEventListener('click', () => stepMobileGallery(1));
  document.getElementById('mobile-gallery-open')?.addEventListener('click', () => {
    openLightbox(state.mobileGalleryIdx);
  });
  attachSwipe(
    document.getElementById('mobile-gallery'),
    () => stepMobileGallery(1),
    () => stepMobileGallery(-1)
  );

  // Lightbox controls + keyboard + swipe
  const lbBackdrop = document.getElementById('lightbox-backdrop');
  const lbDialog = document.getElementById('lightbox-dialog');
  document.getElementById('lightbox-close')?.addEventListener('click', closeLightbox);
  document.getElementById('lightbox-prev')?.addEventListener('click', () => stepLightbox(-1));
  document.getElementById('lightbox-next')?.addEventListener('click', () => stepLightbox(1));
  lbBackdrop?.addEventListener('click', (e) => {
    if (e.target === lbBackdrop) closeLightbox();
  });
  lbDialog?.addEventListener('keydown', (e) => trapFocusIn(lbDialog, e));
  attachSwipe(
    document.getElementById('lightbox-stage'),
    () => stepLightbox(1),
    () => stepLightbox(-1)
  );

  // Privacy modal controls
  const privacyBackdrop = document.getElementById('privacy-backdrop');
  const privacyDialog = document.getElementById('privacy-dialog');
  document.getElementById('privacy-close')?.addEventListener('click', closePrivacyModal);
  document.getElementById('privacy-close-bottom')?.addEventListener('click', closePrivacyModal);
  privacyBackdrop?.addEventListener('click', (e) => {
    if (e.target === privacyBackdrop) closePrivacyModal();
  });
  privacyDialog?.addEventListener('keydown', (e) => trapFocusIn(privacyDialog, e));

  // Global keyboard shortcuts (Escape, Lightbox arrows)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (lbBackdrop && !lbBackdrop.hidden) closeLightbox();
      else if (document.getElementById('enquiry-backdrop') && !document.getElementById('enquiry-backdrop').hidden) closeEnquiryModal();
      else if (privacyBackdrop && !privacyBackdrop.hidden) closePrivacyModal();
      else if (state.sheetOpen) closeBookingSheet();
      else if (guestsPopover && !guestsPopover.hidden) {
        guestsPopover.hidden = true;
        guestsTrigger?.setAttribute('aria-expanded', 'false');
        guestsTrigger?.focus();
      }
    } else if (lbBackdrop && !lbBackdrop.hidden) {
      if (e.key === 'ArrowLeft') stepLightbox(-1);
      else if (e.key === 'ArrowRight') stepLightbox(1);
    }
  });

  // Hide mobile sticky bar while typing (virtual keyboard open)
  document.addEventListener('focusin', (e) => {
    if (e.target.matches('input, textarea, select')) {
      keyboardLikelyOpen = true;
      updateMobileBarVisibility();
    }
  });
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      const active = document.activeElement;
      keyboardLikelyOpen = Boolean(active && active.matches('input, textarea, select'));
      updateMobileBarVisibility();
    }, 120);
  });

  // Enquiry form & live error clearing
  const form = document.getElementById('enquiry-form');
  form?.addEventListener('submit', handleEnquirySubmit);
  document.getElementById('form-name')?.addEventListener('input', () => clearFieldError('form-name', 'err-name'));
  document.getElementById('form-contact')?.addEventListener('input', () => clearFieldError('form-contact', 'err-contact'));

  document.getElementById('confirm-reset-btn')?.addEventListener('click', () => {
    document.getElementById('enquiry-confirmation').hidden = true;
    form.hidden = false;
    const reqHint = document.getElementById('enquiry-required-hint');
    if (reqHint) reqHint.hidden = false;
    document.getElementById('form-message').value = '';
    document.getElementById('form-name')?.focus();
  });

  // Newsletter form
  document.getElementById('newsletter-form')?.addEventListener('submit', handleNewsletterSubmit);
}

async function loadBookingApi() {
  const loadPromo = (async () => {
    try {
      const res = await fetch('/api/promo');
      if (res.ok) {
        const data = await res.json();
        apiPromo = {
          active: Boolean(data.active),
          perNight: Number(data.perNight) || 0,
          until: typeof data.until === 'string' ? data.until : '',
          minNights: Number(data.minNights) > 0 ? Number(data.minNights) : 2,
          minLeadDays: Number(data.minLeadDays) >= 0 ? Number(data.minLeadDays) : 4,
          stacksWithCode: data.stacksWithCode !== false,
        };
      } else {
        apiPromo = {
          active: false,
          perNight: 0,
          until: '',
          minNights: 2,
          minLeadDays: 4,
          stacksWithCode: true,
        };
      }
    } catch (_) {
      apiPromo = {
        active: false,
        perNight: 0,
        until: '',
        minNights: 2,
        minLeadDays: 4,
        stacksWithCode: true,
      };
    }
  })();
  const loadConfig = (async () => {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        const data = await res.json();
        if (Number(data.minBookingLeadDays) >= 0) {
          bookingLeadDays = Number(data.minBookingLeadDays);
        }
      }
    } catch (_) {
      // default bookingLeadDays
    }
  })();
  const loadAvailability = (async () => {
    const today = sofiaTodayIso();
    await fetchAvailabilityWindow(today, addDaysIso(today, 540), { force: true });
  })();
  await Promise.all([loadPromo, loadConfig, loadAvailability]);
  bookingApiReady = true;
  initDateConstraints();
  renderBookingLeadNote();
  renderPricingUI();
}

function initLocationMap() {
  const { coordQuery, googleMapsSearchUrl, googleMapsDirectionsUrl, mapEmbedUrl } =
    SITE_CONFIG.property;
  const iframe = document.getElementById('location-map-embed');
  if (iframe && mapEmbedUrl) iframe.src = mapEmbedUrl;
  const open = document.getElementById('location-map-open');
  if (open && googleMapsSearchUrl) open.href = googleMapsSearchUrl;
  const directions = document.getElementById('location-map-directions');
  if (directions && googleMapsDirectionsUrl) directions.href = googleMapsDirectionsUrl;
  if (iframe && coordQuery && !iframe.src.includes(coordQuery)) {
    iframe.src = `https://maps.google.com/maps?q=${coordQuery}&z=15&output=embed`;
  }
}

function bootstrap() {
  initTheme();
  initLocationMap();
  initDateConstraints();
  initDateCellTriggers();
  initEvents();
  initScrollSpy();
  initInlineCtaObserver();
  initEnquiryFormFocusScroll();
  initMobileMenu();
  const hasBooking = Boolean(document.getElementById('booking'));
  if (hasBooking) {
    void loadBookingApi();
  }

  const calMonth = consumeCalMonth();
  restoreStay();
  if (calMonth) {
    state.checkin = '';
    state.checkout = '';
  }
  if (state.promoCode) {
    const promoInput = document.getElementById('promo-code');
    if (promoInput) promoInput.value = state.promoCode;
    const entry = SITE_CONFIG.pricing.promoCodes?.[state.promoCode];
    state.promoPercent = entry ? entry.percentOff : 0;
  }
  applyLanguage(pageLangFromPath());
  if (state.checkin) {
    const ci = state.checkin;
    const co = state.checkout;
    syncDates('checkin', ci, { skipCheckoutSuggest: true, skipStats: true });
    if (co) syncDates('checkout', co, { skipCheckoutSuggest: true, skipStats: true });
  } else if (calMonth) {
    syncDates('checkin', '', { clearCheckout: true, skipCheckoutSuggest: true, skipStats: true });
  }
  if (hasBooking && calMonth) {
    window.requestAnimationFrame(() => {
      scrollToHeroDatePicker({ month: calMonth });
    });
  }
  initTrafficStats();
}

const NOSTATS_KEY = 'vistavilla_nostats';
const trafficOnce = { dates: false, phone: false };

function isNoStatsDevice() {
  try {
    return localStorage.getItem(NOSTATS_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function showSiteToast(message) {
  if (!message) return;
  document.getElementById('vv-toast')?.remove();
  const el = document.createElement('div');
  el.id = 'vv-toast';
  el.className = 'vv-toast';
  el.setAttribute('role', 'status');
  el.textContent = message;
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 5000);
}

function applyNoStatsParam() {
  let params;
  try {
    params = new URLSearchParams(window.location.search);
  } catch (_) {
    return;
  }
  if (!params.has('nostats')) return;
  const v = params.get('nostats');
  const lang = pageLangFromPath();
  let msg = '';
  if (v === '1') {
    let saved = false;
    try {
      localStorage.setItem(NOSTATS_KEY, '1');
      saved = localStorage.getItem(NOSTATS_KEY) === '1';
    } catch (_) {
      saved = false;
    }
    if (saved) {
      msg = lang === 'bg' ? 'Това устройство няма да се брои.' : "This device won't be counted.";
    } else {
      msg = lang === 'bg' ? 'Настройката не можа да се запази в този браузър.' : "The setting couldn't be saved in this browser.";
    }
  } else if (v === '0') {
    try {
      localStorage.removeItem(NOSTATS_KEY);
    } catch (_) {
      // storage blocked
    }
    msg = lang === 'bg' ? 'Това устройство отново се брои.' : 'This device is counted again.';
  }
  params.delete('nostats');
  const q = params.toString();
  const next = `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash}`;
  try {
    window.history.replaceState(null, '', next);
  } catch (_) {
    // ignore
  }
  if (msg) showSiteToast(msg);
}

function referrerDomain() {
  const ref = document.referrer;
  if (!ref) return '';
  try {
    return new URL(ref).hostname;
  } catch (_) {
    return '';
  }
}

function utmSourceValue() {
  try {
    return new URLSearchParams(window.location.search).get('utm_source') || '';
  } catch (_) {
    return '';
  }
}

function trafficDevice() {
  try {
    if (navigator.userAgentData && typeof navigator.userAgentData.mobile === 'boolean') {
      return navigator.userAgentData.mobile ? 'phone' : 'computer';
    }
  } catch (_) {
    // ignore
  }
  return /Mobi|Android|iPhone|iPod|iPad|webOS|BlackBerry|IEMobile/i.test(navigator.userAgent)
    ? 'phone'
    : 'computer';
}

function isExternalVisit() {
  let type = 'navigate';
  try {
    const nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (nav && nav.type) type = nav.type;
  } catch (_) {
    // ignore
  }
  if (type !== 'navigate') return false;
  const ref = document.referrer;
  if (!ref) return true;
  try {
    return new URL(ref).host !== window.location.host;
  } catch (_) {
    return true;
  }
}

function postTraffic(payload) {
  const body = JSON.stringify(payload);
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon('/api/stats', blob)) return;
    }
  } catch (_) {
    // fall through
  }
  try {
    fetch('/api/stats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch (_) {
    // silent
  }
}

function sendTrafficEvent(eventName, extra = {}) {
  if (isNoStatsDevice()) return;
  if (eventName === 'dates') {
    if (trafficOnce.dates) return;
    trafficOnce.dates = true;
  }
  if (eventName === 'phone') {
    if (trafficOnce.phone) return;
    trafficOnce.phone = true;
  }
  const payload = {
    path: window.location.pathname || '/',
    event: eventName,
    referrer: referrerDomain(),
    device: trafficDevice(),
    visit: eventName === 'view' ? isExternalVisit() : false,
  };
  const utm = utmSourceValue();
  if (utm) payload.utm_source = utm;
  Object.assign(payload, extra);
  postTraffic(payload);
}

function whenIdleAfterLoad(fn) {
  const run = () => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => fn(), { timeout: 2500 });
    } else {
      window.setTimeout(fn, 0);
    }
  };
  if (document.readyState === 'complete') run();
  else window.addEventListener('load', run, { once: true });
}

function initTrafficStats() {
  applyNoStatsParam();
  window.addEventListener('vv-phone-cta', () => sendTrafficEvent('phone'));
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="tel:"]') : null;
    if (a) sendTrafficEvent('phone');
  });
  whenIdleAfterLoad(() => sendTrafficEvent('view'));
}

if (typeof window !== 'undefined') {
  window.__vistavillaBooking = {
    getAvailability: () => ({
      loaded: availabilityState.loaded,
      loading: availabilityState.loading,
      failed: availabilityState.failed,
      unavailable: availabilityState.unavailable,
      from: availabilityState.from,
      to: availabilityState.to,
      windows: availabilityState.windows,
      fetchedAt: availabilityState.fetchedAt,
    }),
  };
}

bootstrap();
