#!/usr/bin/env node
/**
 * Generate language HTML from index.html (the single page source).
 * Usage:
 *   node scripts/render-pages.mjs          write generated files
 *   node scripts/render-pages.mjs --check  exit 1 if committed files are stale
 *
 * Add entries to PAGES to emit more routes later (guide pages, etc.).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { SITE_CONFIG } from '../js/config.js';
import { TRANSLATIONS } from '../js/i18n.js';
import {
  EVENTS,
  EVENTS_PAGE,
  eventOpenMonth,
  eventTownDistance,
  fillDistanceTokens,
} from '../js/events-data.js';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SOURCE = 'index.html';

export const PAGES = [
  {
    id: 'home',
    lang: 'bg',
    out: 'index.html',
    canonicalPath: '/',
    source: 'index.html',
    homePath: '/',
    langPaths: { bg: '/', en: '/en/' },
  },
  {
    id: 'home',
    lang: 'en',
    out: 'en/index.html',
    canonicalPath: '/en/',
    source: 'index.html',
    homePath: '/en/',
    langPaths: { bg: '/', en: '/en/' },
  },
  {
    id: 'events',
    lang: 'bg',
    out: 'sabitia-bansko-razlog.html',
    canonicalPath: '/sabitia-bansko-razlog',
    source: 'events.html',
    homePath: '/',
    langPaths: { bg: '/sabitia-bansko-razlog', en: '/en/events-bansko-razlog' },
  },
  {
    id: 'events',
    lang: 'en',
    out: 'en/events-bansko-razlog.html',
    canonicalPath: '/en/events-bansko-razlog',
    source: 'events.html',
    homePath: '/en/',
    langPaths: { bg: '/sabitia-bansko-razlog', en: '/en/events-bansko-razlog' },
  },
];

const SITE_ORIGIN = 'https://vistavilla.estate';
const JSONLD_IMAGES = [
  '/img/living-room-fireplace-enhanced.jpg',
  '/img/living-room.webp',
  '/img/kitchen-enhanced.jpg',
  '/img/bedroom-1.webp',
  '/img/bedroom-2-enhanced.jpg',
  '/img/bathroom.webp',
  '/img/balcony-enhanced.jpg',
  '/img/villa-facade.webp',
];

const RULE_PILLS = [
  { icon: 'nopets', key: 'hostRuleNoPets' },
  { icon: 'nosmoke', key: 'hostRuleNoSmoke' },
  { icon: 'noparty', key: 'hostRuleNoParty' },
  { icon: 'snow', key: 'tileAc' },
  { icon: 'washer', key: 'factLaundryValue' },
];

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function attr(value) {
  return escapeHtml(value);
}

function absoluteUrl(path) {
  if (path.startsWith('http')) return path;
  return `${SITE_ORIGIN}${path.startsWith('/') ? path : `/${path}`}`;
}

export function buildVacationRentalJsonLd(lang) {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.bg;
  const canonical = lang === 'en' ? `${SITE_ORIGIN}/en/` : `${SITE_ORIGIN}/`;
  const coords = SITE_CONFIG.property.coordinates;
  return {
    '@context': 'https://schema.org',
    '@type': 'VacationRental',
    name: SITE_CONFIG.brandName,
    alternateName: 'Вила Виста',
    identifier: 'vistavilla-estate',
    description: dict.metaDescription,
    url: canonical,
    hasMap: 'https://www.google.com/maps?cid=1840236898163303085',
    geo: {
      '@type': 'GeoCoordinates',
      latitude: coords.lat,
      longitude: coords.lng,
    },
    address: {
      '@type': 'PostalAddress',
      addressCountry: 'BG',
    },
    image: JSONLD_IMAGES.map(absoluteUrl),
    knowsLanguage: ['bg', 'en'],
    checkinTime: '14:00:00',
    checkoutTime: '11:00:00',
    floorSize: {
      '@type': 'QuantitativeValue',
      value: SITE_CONFIG.property.areaSqm,
      unitCode: 'MTK',
    },
    containsPlace: {
      '@type': 'Accommodation',
      occupancy: { '@type': 'QuantitativeValue', value: SITE_CONFIG.property.maxGuests },
      numberOfBedrooms: SITE_CONFIG.property.bedrooms,
      petsAllowed: false,
      smokingAllowed: false,
      bed: [
        { '@type': 'BedDetails', numberOfBeds: 2, typeOfBed: 'Super king' },
        { '@type': 'BedDetails', numberOfBeds: 4, typeOfBed: "Pull-out children's bed" },
      ],
      amenityFeature: [
        { '@type': 'LocationFeatureSpecification', name: 'fireplace', value: true },
        { '@type': 'LocationFeatureSpecification', name: 'balcony', value: true },
        { '@type': 'LocationFeatureSpecification', name: 'wifi', value: true },
        { '@type': 'LocationFeatureSpecification', name: 'kitchen', value: true },
        { '@type': 'LocationFeatureSpecification', name: 'ac', value: true },
        { '@type': 'LocationFeatureSpecification', name: 'washerDryer', value: true },
        { '@type': 'LocationFeatureSpecification', name: 'petsAllowed', value: false },
        { '@type': 'LocationFeatureSpecification', name: 'smokingAllowed', value: false },
      ],
    },
    sameAs: ['https://g.page/r/Ca0il3m11YkZEBM'],
  };
}

function langSwitchInner(page) {
  const pageLang = page.lang;
  const paths = page.langPaths || { bg: '/', en: '/en/' };
  const bgCurrent = pageLang === 'bg';
  const bgLabel = 'Превключи на български';
  const enLabel = 'Switch to English';
  const bg = `<a class="lang-switch__btn${bgCurrent ? ' is-current' : ''}" href="${attr(paths.bg)}" hreflang="bg" data-lang-btn="bg"${
    bgCurrent ? ' aria-current="page"' : ` aria-label="${attr(bgLabel)}"`
  }>BG</a>`;
  const en = `<a class="lang-switch__btn${!bgCurrent ? ' is-current' : ''}" href="${attr(paths.en)}" hreflang="en" data-lang-btn="en"${
    !bgCurrent ? ' aria-current="page"' : ` aria-label="${attr(enLabel)}"`
  }>EN</a>`;
  return `${bg}\n          ${en}`;
}

function houseRulesInner(dict) {
  return RULE_PILLS.map(
    (it) =>
      `<span class="rule-pill"><i data-i="${it.icon}" class="s"></i>${escapeHtml(dict[it.key])}</span>`,
  ).join('');
}

function houseRulesListInner(dict) {
  return (dict.houseRulesList || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('');
}

function distanceChipsInner(dict) {
  return (dict.locationChips || [])
    .map(
      (d) =>
        `<span class="chip"><span>${escapeHtml(d.place)}</span> <b>${escapeHtml(d.dist)}</b></span>`,
    )
    .join('');
}

function setHtmlLang(html, lang) {
  return html.replace(/<html\b[^>]*>/, `<html lang="${lang}">`);
}

function hreflangBlock(page) {
  const paths = page.langPaths || { bg: '/', en: '/en/' };
  const xDefault = paths.en;
  return [
    `<link rel="alternate" hreflang="bg" href="${SITE_ORIGIN}${paths.bg}">`,
    `<link rel="alternate" hreflang="en" href="${SITE_ORIGIN}${paths.en}">`,
    `<link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}${xDefault}">`,
  ].join('\n  ');
}

function pageMeta(page) {
  if (page.id === 'events') {
    const copy = EVENTS_PAGE[page.lang];
    return { title: copy.titleTag, desc: copy.metaDescription };
  }
  const dict = TRANSLATIONS[page.lang];
  return { title: dict.metaTitle, desc: dict.metaDescription };
}

function replaceHeadMeta(html, lang, canonicalPath, page) {
  const { title, desc } = pageMeta(page);
  const canonical = absoluteUrl(canonicalPath);
  const ogImage = absoluteUrl('/img/og-cover.jpg');

  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`);
  html = html.replace(
    /<meta name="description" content="[^"]*">/,
    `<meta name="description" content="${attr(desc)}">`,
  );
  html = html.replace(
    /<link rel="canonical" href="[^"]*">/,
    `<link rel="canonical" href="${attr(canonical)}">`,
  );
  html = html.replace(
    /<meta property="og:url" content="[^"]*">/,
    `<meta property="og:url" content="${attr(canonical)}">`,
  );
  html = html.replace(
    /<meta property="og:title" content="[^"]*">/,
    `<meta property="og:title" content="${attr(title)}">`,
  );
  html = html.replace(
    /<meta property="og:description" content="[^"]*">/,
    `<meta property="og:description" content="${attr(desc)}">`,
  );

  const hreflang = hreflangBlock(page);

  if (/rel="alternate" hreflang=/.test(html)) {
    html = html.replace(
      /(\s*<link rel="alternate" hreflang="[^"]+" href="[^"]*">)+/,
      `\n  ${hreflang}`,
    );
  } else {
    html = html.replace(
      /<link rel="canonical" href="[^"]*">/,
      `<link rel="canonical" href="${attr(canonical)}">\n  ${hreflang}`,
    );
  }

  const twitterBlock = [
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${attr(title)}">`,
    `<meta name="twitter:description" content="${attr(desc)}">`,
    `<meta name="twitter:image" content="${attr(ogImage)}">`,
  ].join('\n  ');

  if (/name="twitter:title"/.test(html)) {
    html = html.replace(
      /<meta name="twitter:card" content="[^"]*">/,
      `<meta name="twitter:card" content="summary_large_image">`,
    );
    html = html.replace(
      /<meta name="twitter:title" content="[^"]*">/,
      `<meta name="twitter:title" content="${attr(title)}">`,
    );
    html = html.replace(
      /<meta name="twitter:description" content="[^"]*">/,
      `<meta name="twitter:description" content="${attr(desc)}">`,
    );
    html = html.replace(
      /<meta name="twitter:image" content="[^"]*">/,
      `<meta name="twitter:image" content="${attr(ogImage)}">`,
    );
  } else {
    html = html.replace(
      /<meta name="twitter:card" content="[^"]*">/,
      twitterBlock,
    );
  }

  if (page?.id !== 'home') {
    html = html.replace(/\n?\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '');
  } else if (page?.id === 'home' && /<script type="application\/ld\+json">/.test(html)) {
    const json = JSON.stringify(buildVacationRentalJsonLd(lang), null, 2)
      .split('\n')
      .map((line, i) => (i === 0 ? line : `  ${line}`))
      .join('\n');
    html = html.replace(
      /<script type="application\/ld\+json">[\s\S]*?<\/script>/,
      `<script type="application/ld+json">\n  ${json}\n  </script>`,
    );
  }

  return html;
}

function fillDataI18n(html, dict) {
  html = html.replace(
    /(<[^>]*\sdata-i18n="([^"]+)"[^>]*>)([\s\S]*?)(<\/)/g,
    (full, open, key, _inner, close) => {
      const val = dict[key];
      if (typeof val !== 'string') return full;
      return `${open}${escapeHtml(val)}${close}`;
    },
  );

  const attrMaps = [
    ['data-i18n-alt', 'alt'],
    ['data-i18n-aria-label', 'aria-label'],
    ['data-i18n-title', 'title'],
    ['data-i18n-placeholder', 'placeholder'],
  ];
  for (const [dataAttr, target] of attrMaps) {
    html = html.replace(new RegExp(`<[^>]*\\s${dataAttr}="([^"]+)"[^>]*>`, 'g'), (tag, key) => {
      const val = dict[key];
      if (typeof val !== 'string') return tag;
      if (new RegExp(`\\s${target}="`).test(tag)) {
        return tag.replace(new RegExp(`\\s${target}="[^"]*"`), ` ${target}="${attr(val)}"`);
      }
      return tag.replace(/>$/, ` ${target}="${attr(val)}">`);
    });
  }
  return html;
}

function replaceInnerById(html, id, inner) {
  const openRe = new RegExp(`(<([a-zA-Z][a-zA-Z0-9]*)\\b[^>]*\\sid="${id}"[^>]*>)`);
  const m = html.match(openRe);
  if (!m) throw new Error(`Missing #${id} in source HTML`);
  const tag = m[2];
  const start = m.index + m[1].length;
  let i = start;
  let depth = 1;
  const openTag = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
  const closeTag = new RegExp(`</${tag}>`, 'gi');
  while (i < html.length && depth > 0) {
    openTag.lastIndex = i;
    closeTag.lastIndex = i;
    const nextOpen = openTag.exec(html);
    const nextClose = closeTag.exec(html);
    if (!nextClose) throw new Error(`Unclosed #${id} in source HTML`);
    if (nextOpen && nextOpen.index < nextClose.index) {
      depth += 1;
      i = nextOpen.index + nextOpen[0].length;
    } else {
      depth -= 1;
      if (depth === 0) {
        return html.slice(0, start) + inner + html.slice(nextClose.index);
      }
      i = nextClose.index + nextClose[0].length;
    }
  }
  throw new Error(`Unclosed #${id} in source HTML`);
}

function replaceLangSwitches(html, page) {
  const inner = langSwitchInner(page);
  return html.replace(
    /(<div class="lang-switch"[^>]*>)([\s\S]*?)(<\/div>)/g,
    `$1\n          ${inner}\n        $3`,
  );
}

const EXT_LINK_ICON =
  '<svg class="events-card__ext" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6"/><path d="M10 14 21 3"/></svg>';

function eventsListInner(lang) {
  const copy = EVENTS_PAGE[lang];
  const home = lang === 'en' ? '/en/' : '/';
  const bookingHref = `${home}#booking`;
  if (!EVENTS.length) {
    return `<li class="events-list__empty">${escapeHtml(copy.empty)}</li>`;
  }
  return EVENTS.map((ev, index) => {
    const loc = ev[lang];
    const distLine = eventTownDistance(ev, lang);
    const month = eventOpenMonth(ev);
    const posClass = ev.picturePosition === 'top' ? ' events-card__media--top' : '';
    let media = '';
    if (ev.picture) {
      const full = `/img/${ev.picture}.webp`;
      const mid = `/img/${ev.picture}-800.webp`;
      const eager = index === 0;
      media = `<div class="events-card__media${posClass}">
          <img
            src="${attr(full)}"
            srcset="${attr(mid)} 800w, ${attr(full)} 1152w"
            sizes="(min-width: 760px) 280px, calc(100vw - 34px)"
            width="1152"
            height="768"
            alt="${attr(ev.alt[lang])}"
            ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}
            decoding="async"
          >
        </div>`;
    }
    return `<li class="events-card" id="${attr(ev.id)}">
        ${media}
        <div class="events-card__body">
          <p class="events-card__dates"><span class="date-range">${escapeHtml(loc.dates)}</span></p>
          <h2 class="events-card__name">${escapeHtml(loc.name)}</h2>
          <p class="events-card__place">${escapeHtml(distLine)}</p>
          <p class="events-card__text">${escapeHtml(loc.text)}</p>
          <div class="events-card__actions">
            <a class="btn-secondary events-card__stay" href="${attr(bookingHref)}" data-event-month="${attr(month)}">${escapeHtml(copy.checkDates)}</a>
            <a class="events-card__official" href="${attr(loc.url)}" target="_blank" rel="noopener">${escapeHtml(loc.linkLabel)}${EXT_LINK_ICON}<span class="sr-only"> (${escapeHtml(copy.newTab)})</span></a>
          </div>
        </div>
      </li>`;
  }).join('\n      ');
}

function fillEventsPage(html, page) {
  const lang = page.lang;
  const copy = EVENTS_PAGE[lang];
  const home = page.homePath || (lang === 'en' ? '/en/' : '/');
  html = replaceInnerById(html, 'events-heading', escapeHtml(copy.title));
  html = replaceInnerById(html, 'events-intro', escapeHtml(fillDistanceTokens(copy.intro, lang)));
  html = replaceInnerById(html, 'events-stay-note', escapeHtml(copy.stayNote));
  html = replaceInnerById(html, 'events-list', eventsListInner(lang));
  html = replaceInnerById(html, 'events-closing', escapeHtml(copy.closing));
  html = replaceInnerById(html, 'events-closing-cta', escapeHtml(copy.closingCta));
  html = replaceInnerById(html, 'events-last-checked', escapeHtml(copy.lastChecked));
  html = replaceInnerById(html, 'events-images-note', escapeHtml(copy.imagesNote));
  html = html.replace(
    /(<a class="cta-primary events-page__cta"[^>]*href=")[^"]+"/,
    `$1${home}#booking"`,
  );
  html = html.replace(/(<a class="brand" href=")[^"]+"/g, `$1${home}"`);
  html = html.replace(/href="\/#(gallery|amenities|prices|location)"/g, `href="${home}#$1"`);
  const slug = copy.slug;
  html = html.replace(/(class="events-page-link"[^>]*href=")[^"]+"/g, `$1${slug}"`);
  return html;
}

function rewriteHomeEventLinks(html, lang) {
  const slug = EVENTS_PAGE[lang].slug;
  return html.replace(/(class="events-page-link"[^>]*href=")[^"]+"/g, `$1${slug}"`);
}

function addBookingId(html) {
  if (/id="booking"/.test(html)) return html;
  return html.replace(
    /<aside class="booking-card"/,
    '<aside class="booking-card" id="booking"',
  );
}

function rootRelativeAssets(html) {
  return html
    .replace(
      /\s(href|src)="(?!\/|https?:|mailto:|tel:|#)([^"]+)"/g,
      ' $1="/$2"',
    )
    .replace(/\ssrcset="(?!\/|https?:)([^"]+)"/g, ' srcset="/$1"');
}

export function renderPageHtml(sourceHtml, page) {
  const dict = TRANSLATIONS[page.lang];
  if (!dict) throw new Error(`Unknown lang ${page.lang}`);
  let html = sourceHtml;
  html = setHtmlLang(html, page.lang);
  html = replaceHeadMeta(html, page.lang, page.canonicalPath, page);
  html = fillDataI18n(html, dict);
  html = replaceLangSwitches(html, page);
  if (page.id === 'home') {
    html = addBookingId(html);
    html = replaceInnerById(html, 'house-rules', houseRulesInner(dict));
    html = replaceInnerById(html, 'house-rules-list', houseRulesListInner(dict));
    html = replaceInnerById(html, 'distances-chips', distanceChipsInner(dict));
    html = rewriteHomeEventLinks(html, page.lang);
  }
  if (page.id === 'events') {
    html = fillEventsPage(html, page);
  }
  if (html.includes('id="footer-operator"')) {
    html = replaceInnerById(
      html,
      'footer-operator',
      escapeHtml(page.lang === 'bg' ? SITE_CONFIG.operator.bg : SITE_CONFIG.operator.en),
    );
  }
  html = rootRelativeAssets(html);
  if (!html.endsWith('\n')) html += '\n';
  return html;
}

export function renderAll() {
  const cache = new Map();
  return PAGES.map((page) => {
    const srcPath = page.source || SOURCE;
    if (!cache.has(srcPath)) {
      cache.set(srcPath, readFileSync(join(root, srcPath), 'utf8'));
    }
    return { ...page, html: renderPageHtml(cache.get(srcPath), page) };
  });
}

function writeAll(pages) {
  for (const page of pages) {
    const dest = join(root, page.out);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, page.html);
  }
}

function checkStale(pages) {
  let stale = false;
  for (const page of pages) {
    const dest = join(root, page.out);
    let onDisk;
    try {
      onDisk = readFileSync(dest, 'utf8');
    } catch {
      console.error(`missing generated page ${page.out}`);
      stale = true;
      continue;
    }
    if (onDisk !== page.html) {
      console.error(`stale generated page ${page.out} — run: node scripts/render-pages.mjs`);
      stale = true;
    }
  }
  return !stale;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const check = process.argv.includes('--check');
  const pages = renderAll();
  if (check) {
    if (!checkStale(pages)) process.exit(1);
    console.log('generated pages are up to date');
  } else {
    writeAll(pages);
    console.log(`wrote ${pages.map((p) => p.out).join(', ')}`);
  }
}
