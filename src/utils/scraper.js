// Amazon product page scraper.
// Runs in the content script context (document access available).
// Returns a ProductData object for Claude analysis.

/**
 * @typedef {Object} ProductData
 * @property {string} title
 * @property {string|null} asin
 * @property {string|null} brand
 * @property {string|null} price
 * @property {string|null} category
 * @property {string|null} seller
 * @property {string|null} shipsFrom
 * @property {string|null} fulfilledBy
 * @property {number} sellerCount
 * @property {number|null} rating
 * @property {number} reviewCount
 * @property {Object|null} ratingBreakdown
 * @property {string|null} description
 * @property {string[]} bulletPoints
 * @property {Review[]} reviews
 */

/**
 * @typedef {Object} Review
 * @property {number} rating
 * @property {string} date
 * @property {boolean} verified
 * @property {string} text
 */

/** Scrape all available product data from the current Amazon PDP. */
export function scrapeProductPage() {
  return {
    title: scrapeTitle(),
    asin: scrapeAsin(),
    brand: scrapeBrand(),
    price: scrapePrice(),
    category: scrapeBreadcrumb(),
    seller: scrapeSeller(),
    shipsFrom: scrapeShipsFrom(),
    fulfilledBy: scrapeFulfilledBy(),
    sellerCount: scrapeSellerCount(),
    rating: scrapeRating(),
    reviewCount: scrapeReviewCount(),
    ratingBreakdown: scrapeRatingBreakdown(),
    description: scrapeDescription(),
    bulletPoints: scrapeBulletPoints(),
    reviews: scrapeReviews(),
  };
}

function scrapeTitle() {
  return text('#productTitle') || text('h1.a-size-large') || document.title;
}

function scrapeAsin() {
  // Try the canonical ASIN field first
  const el = document.querySelector('#ASIN');
  if (el) return el.value;

  // Fall back to URL parsing
  const m = location.pathname.match(/\/dp\/([A-Z0-9]{10})/);
  return m ? m[1] : null;
}

function scrapeBrand() {
  return (
    text('#bylineInfo') ||
    text('#brand') ||
    attr('[data-feature-name="bylineInfo"] a', 'textContent') ||
    null
  );
}

function scrapePrice() {
  return (
    text('.a-price .a-offscreen') ||
    text('#priceblock_ourprice') ||
    text('#priceblock_dealprice') ||
    text('.a-price-whole') ||
    null
  );
}

function scrapeBreadcrumb() {
  const crumbs = document.querySelectorAll('#wayfinding-breadcrumbs_feature_div a');
  if (crumbs.length) {
    return Array.from(crumbs).map(el => el.textContent.trim()).join(' > ');
  }
  return null;
}

function scrapeSeller() {
  return (
    text('#sellerProfileTriggerId') ||
    text('#merchant-info a') ||
    text('.tabular-buybox-text[tabindex="0"]') ||
    null
  );
}

function scrapeShipsFrom() {
  const rows = document.querySelectorAll('#tabular-buybox tr, .tabular-buybox-container tr');
  for (const row of rows) {
    if (row.textContent.toLowerCase().includes('ships from')) {
      const td = row.querySelector('td:last-child, span.a-color-base');
      if (td) return td.textContent.trim();
    }
  }
  return null;
}

function scrapeFulfilledBy() {
  const rows = document.querySelectorAll('#tabular-buybox tr, .tabular-buybox-container tr');
  for (const row of rows) {
    if (row.textContent.toLowerCase().includes('fulfilled') || row.textContent.toLowerCase().includes('sold by')) {
      const td = row.querySelector('td:last-child, span.a-color-base');
      if (td) return td.textContent.trim();
    }
  }

  // Amazon fulfillment badge
  if (document.querySelector('.offer-display-feature-text-message')) {
    const msg = text('.offer-display-feature-text-message');
    if (msg) return msg;
  }

  return null;
}

function scrapeSellerCount() {
  const el = document.querySelector('#buybox-see-all-buying-choices-announce, #aod-open-link');
  if (!el) return 1;
  const m = el.textContent.match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 1;
}

function scrapeRating() {
  const el = document.querySelector('#acrPopover');
  if (el) {
    const title = el.getAttribute('title') || '';
    const m = title.match(/([\d.]+)/);
    if (m) return parseFloat(m[1]);
  }
  const span = document.querySelector('.a-icon-alt');
  if (span) {
    const m = span.textContent.match(/([\d.]+)/);
    if (m) return parseFloat(m[1]);
  }
  return null;
}

function scrapeReviewCount() {
  const el = document.querySelector('#acrCustomerReviewText');
  if (!el) return 0;
  const m = el.textContent.replace(/,/g, '').match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
}

function scrapeRatingBreakdown() {
  const rows = document.querySelectorAll('.histogram-rating-table-row, [data-hook="rating-histogram-row"]');
  if (!rows.length) return null;

  const breakdown = {};
  rows.forEach(row => {
    const label = row.querySelector('.a-text-left, [data-hook="rating-histogram-cell"]');
    const pct = row.querySelector('.a-text-right a, [data-hook="percentage"]');
    if (label && pct) {
      const stars = label.textContent.trim().replace(' star', '');
      breakdown[stars] = pct.textContent.trim();
    }
  });

  return Object.keys(breakdown).length ? breakdown : null;
}

function scrapeDescription() {
  return (
    text('#productDescription p') ||
    text('#productDescription') ||
    text('#aplus-feature-div .aplus-module-wrapper') ||
    null
  );
}

function scrapeBulletPoints() {
  const els = document.querySelectorAll('#feature-bullets .a-list-item, #featurebullets_feature_div .a-list-item');
  return Array.from(els)
    .map(el => el.textContent.trim())
    .filter(t => t.length > 0 && !t.includes('Make sure this fits'))
    .slice(0, 8);
}

/** Scrapes the visible review cards on the product page (typically 8-10). */
function scrapeReviews() {
  const cards = document.querySelectorAll('[data-hook="review"]');
  return Array.from(cards).map(card => {
    const ratingEl = card.querySelector('[data-hook="review-star-rating"] .a-icon-alt, .review-rating .a-icon-alt');
    const ratingText = ratingEl ? ratingEl.textContent : '0';
    const ratingMatch = ratingText.match(/([\d.]+)/);

    const dateEl = card.querySelector('[data-hook="review-date"]');
    const verifiedEl = card.querySelector('[data-hook="avp-badge"]');
    const bodyEl = card.querySelector('[data-hook="review-body"] span');

    return {
      rating: ratingMatch ? parseFloat(ratingMatch[1]) : 0,
      date: dateEl ? dateEl.textContent.replace('Reviewed in', '').trim() : 'unknown',
      verified: !!verifiedEl,
      text: bodyEl ? bodyEl.textContent.trim() : ''
    };
  }).filter(r => r.text.length > 0);
}

// --- helpers ---

function text(selector) {
  const el = document.querySelector(selector);
  return el ? el.textContent.trim() : null;
}

function attr(selector, attrName) {
  const el = document.querySelector(selector);
  return el ? el[attrName]?.trim() : null;
}
