/**
 * Vista Villa — Site Configuration
 *
 * Single place for owner-confirmed details, pricing tiers, form endpoints,
 * and optional real guest reviews. Update values here once open items from
 * the usability review are confirmed by the owner.
 */
export const SITE_CONFIG = {
  brandName: 'Vista Villa',
  siteUrl: 'https://vistavilla.estate/',

  // Minimum stay for public booking enquiries (separate from API promo minNights).
  minNights: 2,

  // Contact & direct booking
  host: {
    nameBg: 'Миряна',
    nameEn: 'Miriana',
    email: '', // Optional: add direct email if the owner wants it shown in footer
    replyTimeBg: 'до 2 часа', // Owner to confirm exact promised reply time
    replyTimeEn: 'within 2 hours',
    languagesBg: 'български, английски', // Owner to confirm spoken languages
    languagesEn: 'Bulgarian, English',
  },

  // Operator & legal footer info (Owner to fill legal name, address, ID/VAT)
  operator: {
    bg: 'Vista Villa · Катарино, община Разлог · Частна вила · Директни резервации',
    en: 'Vista Villa · Katarino, Razlog municipality · Private villa · Direct bookings',
  },

  // Property specs
  property: {
    areaSqm: 100, // Owner to confirm: 100 m² on current site vs 90 m² in ads
    bedrooms: 2,
    maxGuests: 8,
    maxAdults: 4,
    maxChildren: 4,
    defaultAdults: 2,
    defaultChildren: 0,
    coordinates: {
      lat: 41.8880796,
      lng: 23.4252059,
    },
    coordQuery: '41.8880796,23.4252059',
    googleMapsSearchUrl: 'https://g.page/r/Ca0il3m11YkZEBM',
    googleMapsDirectionsUrl:
      'https://www.google.com/maps/dir/?api=1&destination=41.8880796,23.4252059',
    mapEmbedUrl: 'https://maps.google.com/maps?q=41.8880796,23.4252059&z=15&output=embed',
  },

  // Pricing schedule; public picker loads GET /api/availability (single unavailable[] list — no guest names).
  // EUR first; BGN equivalent uses Bulgaria's fixed EUR conversion rate (1 EUR = 1.95583 BGN).
  pricing: {
    eurToBgn: 1.95583,
    showBgnEquivalent: true,
    rateChangeDate: '2027-02-01', // YYYY-MM-DD (inclusive start of higher rate)
    currentTier: {
      nightlyEur: 300,
      weeklyEur: 2100,
      monthlyEur: 9000,
      validUntilIso: '2027-01-31',
    },
    nextTier: {
      nightlyEur: 350,
      weeklyEur: 2450,
      monthlyEur: 10500,
      validFromIso: '2027-02-01',
    },
    // Optional direct-booking promo codes (percent off stay subtotal).
    promoCodes: {
      VISTA10: { percentOff: 10 },
    },
  },

  // Real guest reviews ONLY (with explicit guest permission).
  // Leave empty to omit the Reviews section completely (no placeholder reviews).
  // Shape: { author: 'Елена', dateBg: 'Февруари 2026', dateEn: 'February 2026',
  //          tripBg: 'Семейна ски почивка', tripEn: 'Family ski trip',
  //          rating: 5, textBg: '...', textEn: '...' }
  reviews: [],
};
