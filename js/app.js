import { SITE_CONFIG } from './config.js';
import {
  addDaysIso,
  calculateStayPrice,
  formatBgnFromEur,
  formatEur,
  formatHumanDate,
  getStartingNightlyRate,
  getTodayIso,
  parseIsoDate,
} from './pricing.js';
import {
  formatGuestsSummary,
  formatNightsLabel,
  GALLERY_PHOTOS,
  TRANSLATIONS,
} from './i18n.js';

const state = {
  lang: 'bg',
  checkin: '',
  checkout: '',
  adults: SITE_CONFIG.property.defaultAdults,
  children: SITE_CONFIG.property.defaultChildren,
  mobileGalleryIdx: 0,
  lightboxIdx: 0,
  sheetOpen: false,
  sheetHistoryPushed: false,
  lastFocused: null,
};

const SVG_CHECK = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 13l4 4L19 7"/></svg>`;
const SVG_INFO = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>`;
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
  try {
    localStorage.setItem('vistavilla_lang', state.lang);
  } catch (_) {
    // Ignore storage errors in private browsing
  }

  const dict = t();
  document.title = dict.metaTitle;
  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', dict.metaDescription);

  // Update language button pressed states
  document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
    const isActive = btn.getAttribute('data-lang-btn') === state.lang;
    btn.setAttribute('aria-pressed', String(isActive));
  });

  // Update simple text elements
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (dict[key] !== undefined && typeof dict[key] === 'string') {
      el.textContent = dict[key];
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
    footerOp.textContent = state.lang === 'bg' ? SITE_CONFIG.operator.bg : SITE_CONFIG.operator.en;
  }

  // Update BGN static labels in pricing tiers
  document.querySelectorAll('[data-bgn-for]').forEach((el) => {
    const eur = Number(el.getAttribute('data-bgn-for'));
    el.textContent = SITE_CONFIG.pricing.showBgnEquivalent
      ? formatBgnFromEur(eur, state.lang)
      : '';
  });

  // Update gallery mosaic labels and alt texts
  document.querySelectorAll('[data-gallery-label]').forEach((el) => {
    const idx = Number(el.getAttribute('data-gallery-label'));
    const photo = GALLERY_PHOTOS[idx];
    if (photo) {
      el.textContent = state.lang === 'bg' ? photo.roomBg : photo.roomEn;
      const img = el.parentElement?.querySelector('img');
      if (img) img.alt = state.lang === 'bg' ? photo.captionBg : photo.captionEn;
    }
  });

  renderRooms();
  renderRulesAndDirect();
  renderLocationLists();
  renderReviews();
  renderPrivacyBody();
  renderMobileGallery();
  renderGuestsUI();
  renderPricingUI();
  if (!document.getElementById('lightbox-backdrop').hidden) {
    renderLightbox();
  }
}

function renderRooms() {
  const container = document.getElementById('rooms-grid');
  if (!container) return;
  const dict = t();

  container.innerHTML = dict.rooms
    .map((room) => {
      const photo = GALLERY_PHOTOS[room.photoIndex];
      const alt = photo
        ? state.lang === 'bg'
          ? photo.captionBg
          : photo.captionEn
        : room.title;
      const tagsHtml = room.tags
        .map((tag) => `<li class="room-card__tag">${escapeHtml(tag)}</li>`)
        .join('');

      return `
        <article class="room-card">
          <button type="button" class="room-card__media" data-open-lightbox="${room.photoIndex}" aria-label="${escapeHtml(room.title)}">
            <img src="${room.img}" alt="${escapeHtml(alt)}" width="720" height="540" loading="lazy" decoding="async">
          </button>
          <div class="room-card__body">
            <h3>${escapeHtml(room.title)}</h3>
            <p class="room-card__desc">${escapeHtml(room.desc)}</p>
            <ul class="room-card__tags">${tagsHtml}</ul>
          </div>
        </article>
      `;
    })
    .join('');
}

function renderRulesAndDirect() {
  const dict = t();
  const knownEl = document.getElementById('rules-known-list');
  const detailsEl = document.getElementById('rules-details-list');
  const directEl = document.getElementById('direct-points-list');

  if (knownEl) {
    knownEl.innerHTML = dict.rulesKnown
      .map((item) => `<li>${SVG_CHECK}<span>${escapeHtml(item)}</span></li>`)
      .join('');
  }
  if (detailsEl) {
    detailsEl.innerHTML = dict.rulesDetails
      .map((item) => `<li>${SVG_INFO}<span>${escapeHtml(item)}</span></li>`)
      .join('');
  }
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

function renderLocationLists() {
  const dict = t();
  const distEl = document.getElementById('distances-list');
  const resortEl = document.getElementById('resort-list');

  if (distEl) {
    distEl.innerHTML = dict.distances
      .map(
        (d) =>
          `<li><span>${escapeHtml(d.place)}</span><span class="distance-list__dist">${escapeHtml(d.dist)}</span></li>`
      )
      .join('');
  }

  if (resortEl) {
    resortEl.innerHTML = dict.resortItems
      .map(
        (item) => `
        <li>
          <h4>${escapeHtml(item.title)}</h4>
          <p>${escapeHtml(item.text)}</p>
        </li>`
      )
      .join('');
  }
}

function renderReviews() {
  const section = document.getElementById('reviews');
  const grid = document.getElementById('reviews-grid');
  if (!section || !grid) return;

  // Per usability review: omit Reviews section completely if no real verified reviews exist.
  if (!SITE_CONFIG.reviews || SITE_CONFIG.reviews.length === 0) {
    section.hidden = true;
    return;
  }

  section.hidden = false;
  grid.innerHTML = SITE_CONFIG.reviews
    .map((rev) => {
      const stars = '★'.repeat(Math.max(1, Math.min(5, rev.rating || 5)));
      const text = state.lang === 'bg' ? rev.textBg : rev.textEn;
      const date = state.lang === 'bg' ? rev.dateBg : rev.dateEn;
      const trip = state.lang === 'bg' ? rev.tripBg : rev.tripEn;
      return `
        <article class="review-card">
          <div class="review-card__stars" aria-label="${rev.rating || 5} / 5">${stars}</div>
          <p class="review-card__quote">“${escapeHtml(text)}”</p>
          <div class="review-card__meta"><strong>${escapeHtml(rev.author)}</strong> · ${escapeHtml(date)} · ${escapeHtml(trip)}</div>
        </article>
      `;
    })
    .join('');
}

function renderPrivacyBody() {
  const body = document.getElementById('privacy-body');
  if (!body) return;
  body.innerHTML = t().privacyBody.map((p) => `<p>${escapeHtml(p)}</p>`).join('');
}

/* ==========================================================================
   Synced Dates, Guests & Stay Price Calculations
   ========================================================================== */
function initDateConstraints() {
  const today = getTodayIso();
  document.querySelectorAll('[data-sync-date="checkin"]').forEach((input) => {
    input.min = today;
  });
  document.querySelectorAll('[data-sync-date="checkout"]').forEach((input) => {
    input.min = addDaysIso(today, 1);
  });
}

function syncDates(field, value) {
  if (field === 'checkin') {
    state.checkin = value;
    const minOut = value ? addDaysIso(value, 1) : addDaysIso(getTodayIso(), 1);
    document.querySelectorAll('[data-sync-date="checkout"]').forEach((input) => {
      input.min = minOut;
    });

    // If checkout is unset or <= checkin, suggest a 3-night stay for instant clarity
    if (value && (!state.checkout || state.checkout <= value)) {
      state.checkout = addDaysIso(value, 3);
    }
  } else if (field === 'checkout') {
    state.checkout = value;
  }

  document.querySelectorAll('[data-sync-date="checkin"]').forEach((input) => {
    if (input.value !== state.checkin) input.value = state.checkin;
  });
  document.querySelectorAll('[data-sync-date="checkout"]').forEach((input) => {
    if (input.value !== state.checkout) input.value = state.checkout;
  });

  clearFieldError('form-checkin', 'err-checkin');
  clearFieldError('form-checkout', 'err-checkout');
  renderPricingUI();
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

  const bgnLine = SITE_CONFIG.pricing.showBgnEquivalent
    ? `<span class="summary-box__bgn">${escapeHtml(formatBgnFromEur(calc.totalEur, state.lang))}</span>`
    : '';

  const splitNote = calc.isSplitRate
    ? `<p class="field__hint" style="margin-top:8px;">${escapeHtml(dict.rateSplitNote)}</p>`
    : '';

  return `
    ${rowsHtml}
    <div class="summary-box__total-row">
      <span class="summary-box__total">${escapeHtml(dict.totalLabel)} ${escapeHtml(formatEur(calc.totalEur, state.lang))}</span>
      ${bgnLine}
    </div>
    ${splitNote}
    <div class="summary-box__promise">${SVG_CLOCK}<span>${escapeHtml(dict.availabilityPromise)}</span></div>
  `;
}

function renderPricingUI() {
  const dict = t();
  const startRate = getStartingNightlyRate();
  const calc = calculateStayPrice(state.checkin, state.checkout);

  // Mobile sticky bar
  const mobileRateEl = document.getElementById('mobile-bar-rate');
  if (mobileRateEl) {
    mobileRateEl.textContent = formatEur(startRate, state.lang);
  }

  // Desktop Hero booking card right column
  const heroCaption = document.getElementById('hero-price-caption');
  const heroEur = document.getElementById('hero-price-eur');
  const heroBgn = document.getElementById('hero-price-bgn');

  if (heroCaption && heroEur && heroBgn) {
    if (calc) {
      const nLabel = formatNightsLabel(calc.nights, state.lang);
      heroCaption.textContent = `${dict.totalFor} ${nLabel}`;
      heroEur.textContent = formatEur(calc.totalEur, state.lang);
      heroBgn.textContent = SITE_CONFIG.pricing.showBgnEquivalent
        ? formatBgnFromEur(calc.totalEur, state.lang)
        : '';
    } else {
      heroCaption.textContent = dict.priceFromLabel;
      heroEur.innerHTML = `${escapeHtml(formatEur(startRate, state.lang))} <span style="font-size:16px;font-weight:400;color:var(--muted);">${escapeHtml(dict.perNightShort)}</span>`;
      heroBgn.textContent = SITE_CONFIG.pricing.showBgnEquivalent
        ? formatBgnFromEur(startRate, state.lang)
        : '';
    }
  }

  // Prices calculator summary & Bottom Sheet summary
  const summaryHtml = buildSummaryBoxHtml(calc);
  const calcSummaryEl = document.getElementById('calc-summary');
  const sheetSummaryEl = document.getElementById('sheet-summary');
  if (calcSummaryEl) calcSummaryEl.innerHTML = summaryHtml;
  if (sheetSummaryEl) sheetSummaryEl.innerHTML = summaryHtml;

  // Enquiry form live estimate
  const formEstimate = document.getElementById('form-estimate');
  if (formEstimate) {
    formEstimate.innerHTML = summaryHtml;
  }
}

/* ==========================================================================
   Mobile Gallery & Accessible Fullscreen Lightbox (All 15 Photos)
   ========================================================================== */
function renderMobileGallery() {
  const photo = GALLERY_PHOTOS[state.mobileGalleryIdx];
  if (!photo) return;
  const img = document.getElementById('mobile-gallery-img');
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
  backdrop.hidden = false;
  document.body.classList.add('no-scroll');
  updateMobileBarVisibility();
  renderLightbox();
  dialog.focus();
}

function closeLightbox() {
  const backdrop = document.getElementById('lightbox-backdrop');
  if (backdrop.hidden) return;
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

  img.src = photo.full;
  img.alt = desc;
  counter.textContent = `${state.lightboxIdx + 1} / ${GALLERY_PHOTOS.length}`;
  caption.textContent = `${room} — ${desc}`;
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

function updateMobileBarVisibility() {
  const bar = document.getElementById('mobile-bar');
  if (!bar) return;
  const lightboxOpen = !document.getElementById('lightbox-backdrop').hidden;
  const privacyOpen = !document.getElementById('privacy-backdrop').hidden;
  const shouldHide = state.sheetOpen || lightboxOpen || privacyOpen || keyboardLikelyOpen;
  bar.classList.toggle('is-hidden', shouldHide);
}

function scrollToEnquiryAndFocus() {
  const contactSection = document.getElementById('contact');
  const form = document.getElementById('enquiry-form');
  if (contactSection) {
    contactSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  setTimeout(() => {
    if (!form || form.hidden) return;
    if (!state.checkin) {
      document.getElementById('form-checkin')?.focus({ preventScroll: true });
    } else if (!state.checkout) {
      document.getElementById('form-checkout')?.focus({ preventScroll: true });
    } else {
      document.getElementById('form-name')?.focus({ preventScroll: true });
    }
  }, 350);
}

/* ==========================================================================
   Privacy Policy Modal
   ========================================================================== */
function openPrivacyModal() {
  state.lastFocused = document.activeElement;
  const backdrop = document.getElementById('privacy-backdrop');
  const dialog = document.getElementById('privacy-dialog');
  backdrop.hidden = false;
  document.body.classList.add('no-scroll');
  updateMobileBarVisibility();
  dialog.focus();
}

function closePrivacyModal() {
  const backdrop = document.getElementById('privacy-backdrop');
  if (backdrop.hidden) return;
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
  const focusables = container.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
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
   Enquiry Form Inline Validation & Submission (Formspree)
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

function validateEnquiryForm() {
  const dict = t();
  let firstInvalid = null;

  const checkinEl = document.getElementById('form-checkin');
  const checkoutEl = document.getElementById('form-checkout');
  const nameEl = document.getElementById('form-name');
  const contactEl = document.getElementById('form-contact');

  clearFieldError('form-checkin', 'err-checkin');
  clearFieldError('form-checkout', 'err-checkout');
  clearFieldError('form-name', 'err-name');
  clearFieldError('form-contact', 'err-contact');

  const today = parseIsoDate(getTodayIso());
  const inDate = parseIsoDate(checkinEl.value);
  const outDate = parseIsoDate(checkoutEl.value);

  if (!checkinEl.value) {
    setFieldError('form-checkin', 'err-checkin', dict.errCheckinRequired);
    firstInvalid = firstInvalid || checkinEl;
  } else if (inDate && today && inDate.getTime() < today.getTime()) {
    setFieldError('form-checkin', 'err-checkin', dict.errCheckinPast);
    firstInvalid = firstInvalid || checkinEl;
  }

  if (!checkoutEl.value) {
    setFieldError('form-checkout', 'err-checkout', dict.errCheckoutRequired);
    firstInvalid = firstInvalid || checkoutEl;
  } else if (inDate && outDate && outDate.getTime() <= inDate.getTime()) {
    setFieldError('form-checkout', 'err-checkout', dict.errCheckoutBefore);
    firstInvalid = firstInvalid || checkoutEl;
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
  const contactVal = document.getElementById('form-contact').value.trim();
  const nameVal = document.getElementById('form-name').value.trim();
  const msgVal = document.getElementById('form-message').value.trim();
  const optinChecked = document.getElementById('form-optin').checked;

  const payload = new FormData();
  payload.append('form_type', 'booking_enquiry');
  payload.append('name', nameVal);
  payload.append('contact', contactVal);
  if (isValidEmail(contactVal)) payload.append('email', contactVal);
  else payload.append('phone', contactVal);
  payload.append('checkin', state.checkin);
  payload.append('checkout', state.checkout);
  payload.append('nights', calc ? String(calc.nights) : '');
  payload.append('adults', String(state.adults));
  payload.append('children', String(state.children));
  payload.append('guests_summary', `${state.adults} adults, ${state.children} children`);
  payload.append('estimated_total_eur', calc ? `€${calc.totalEur}` : '');
  payload.append('message', msgVal);
  payload.append('special_offers_optin', optinChecked ? 'yes' : 'no');
  payload.append('language', state.lang);

  submitBtn.disabled = true;
  submitBtn.textContent = dict.formSubmitting;

  try {
    const res = await fetch(SITE_CONFIG.forms.enquiryEndpoint, {
      method: 'POST',
      body: payload,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      throw new Error('Request rejected');
    }

    const rangeText = `${formatHumanDate(state.checkin, state.lang)} – ${formatHumanDate(state.checkout, state.lang)}`;
    const nightsText = calc ? formatNightsLabel(calc.nights, state.lang) : '';
    const totalStr = calc ? formatEur(calc.totalEur, state.lang) : '';

    document.getElementById('confirm-summary-text').textContent = dict.confirmBody(
      rangeText,
      nightsText,
      totalStr
    );

    form.hidden = true;
    confirmation.hidden = false;
    confirmation.focus();
  } catch (_) {
    globalErr.textContent = dict.errSubmitFailed;
    globalErr.classList.add('is-visible');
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

  const payload = new FormData();
  payload.append('form_type', 'special_offers_newsletter');
  payload.append('email', email);
  payload.append('consent_double_optin_requested', 'yes');
  payload.append('language', state.lang);

  try {
    const res = await fetch(SITE_CONFIG.forms.newsletterEndpoint, {
      method: 'POST',
      body: payload,
      headers: { Accept: 'application/json' },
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
  // Language switch
  document.querySelectorAll('[data-lang-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyLanguage(btn.getAttribute('data-lang-btn'));
    });
  });

  // Synced date fields
  document.querySelectorAll('[data-sync-date]').forEach((input) => {
    input.addEventListener('change', (e) => {
      syncDates(input.getAttribute('data-sync-date'), e.target.value);
    });
  });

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
      openLightbox(Number(lbTrigger.getAttribute('data-open-lightbox')));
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

  // Unified "Провери дати" CTA behavior
  document.querySelectorAll('[data-action="check-dates"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (window.innerWidth < 768) {
        openBookingSheet();
      } else {
        scrollToEnquiryAndFocus();
      }
    });
  });

  document.querySelectorAll('[data-action="open-sheet"]').forEach((btn) => {
    btn.addEventListener('click', openBookingSheet);
  });

  document.getElementById('host-focus-form-btn')?.addEventListener('click', scrollToEnquiryAndFocus);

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
    setTimeout(scrollToEnquiryAndFocus, 230);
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
      if (!lbBackdrop.hidden) closeLightbox();
      else if (!privacyBackdrop.hidden) closePrivacyModal();
      else if (state.sheetOpen) closeBookingSheet();
      else if (guestsPopover && !guestsPopover.hidden) {
        guestsPopover.hidden = true;
        guestsTrigger?.setAttribute('aria-expanded', 'false');
        guestsTrigger?.focus();
      }
    } else if (!lbBackdrop.hidden) {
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
    document.getElementById('form-message').value = '';
    document.getElementById('form-name')?.focus();
  });

  // Newsletter form
  document.getElementById('newsletter-form')?.addEventListener('submit', handleNewsletterSubmit);
}

function bootstrap() {
  initDateConstraints();
  initEvents();
  initScrollSpy();

  // Determine initial language (default Bulgarian per review)
  let savedLang = 'bg';
  try {
    const stored = localStorage.getItem('vistavilla_lang');
    if (stored === 'bg' || stored === 'en') savedLang = stored;
  } catch (_) {
    // Ignore
  }
  applyLanguage(savedLang);
}

bootstrap();
