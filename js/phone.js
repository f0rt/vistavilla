/** Host phone — obfuscated; assembled only after user interaction. */

const REV_DIGITS = [55, 55, 48, 48, 52, 56, 54, 57, 56, 48];

function nationalDigits() {
  const rev = REV_DIGITS.map((c) => String.fromCharCode(c)).join('');
  return rev.split('').reverse().join('');
}

export function formatHostPhoneDisplay() {
  const d = nationalDigits();
  return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
}

export function hostTelHref() {
  const cc = String.fromCharCode(43, 51, 53, 57);
  return `tel:${cc}${nationalDigits().replace(/^0/, '')}`;
}

export function initPhoneCTAs() {
  const live = document.getElementById('phone-reveal-live');
  document.querySelectorAll('[data-phone-cta]').forEach((btn) => {
    if (btn.dataset.phoneBound === '1') return;
    btn.dataset.phoneBound = '1';
    btn.addEventListener('click', (e) => {
      if (btn.classList.contains('is-revealed')) {
        window.location.href = hostTelHref();
        return;
      }
      e.preventDefault();
      btn.classList.add('is-revealed');
      const label = btn.querySelector('.phone-cta__text');
      if (label) label.textContent = formatHostPhoneDisplay();
      btn.setAttribute('aria-label', formatHostPhoneDisplay());
      if (live) live.textContent = formatHostPhoneDisplay();
    });
  });
}