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

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SOURCE = 'index.html';

export const PAGES = [
  { id: 'home', lang: 'bg', out: 'index.html', canonicalPath: '/', source: 'index.html' },
  { id: 'home', lang: 'en', out: 'en/index.html', canonicalPath: '/en/', source: 'index.html' },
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

function langSwitchInner(pageLang) {
  const bgCurrent = pageLang === 'bg';
  const bgLabel = 'Превключи на български';
  const enLabel = 'Switch to English';
  const bg = `<a class="lang-switch__btn${bgCurrent ? ' is-current' : ''}" href="/" hreflang="bg" data-lang-btn="bg"${
    bgCurrent ? ' aria-current="page"' : ` aria-label="${attr(bgLabel)}"`
  }>BG</a>`;
  const en = `<a class="lang-switch__btn${!bgCurrent ? ' is-current' : ''}" href="/en/" hreflang="en" data-lang-btn="en"${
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

function replaceHeadMeta(html, lang, canonicalPath, page) {
  const dict = TRANSLATIONS[lang];
  const canonical = absoluteUrl(canonicalPath);
  const title = dict.metaTitle;
  const desc = dict.metaDescription;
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

  const hreflang = [
    `<link rel="alternate" hreflang="bg" href="${SITE_ORIGIN}/">`,
    `<link rel="alternate" hreflang="en" href="${SITE_ORIGIN}/en/">`,
    `<link rel="alternate" hreflang="x-default" href="${SITE_ORIGIN}/en/">`,
  ].join('\n  ');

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

  if (page?.id === 'home' && /<script type="application\/ld\+json">/.test(html)) {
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

function replaceLangSwitches(html, lang) {
  const inner = langSwitchInner(lang);
  return html.replace(
    /(<div class="lang-switch"[^>]*>)([\s\S]*?)(<\/div>)/g,
    `$1\n          ${inner}\n        $3`,
  );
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
  html = replaceLangSwitches(html, page.lang);
  if (page.id === 'home') {
    html = addBookingId(html);
    html = replaceInnerById(html, 'house-rules', houseRulesInner(dict));
    html = replaceInnerById(html, 'house-rules-list', houseRulesListInner(dict));
    html = replaceInnerById(html, 'distances-chips', distanceChipsInner(dict));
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
