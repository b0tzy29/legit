// Amazon product page scraper.
// Runs in the content script context (document access available).
// Returns a ProductData object for Claude analysis.

/**
 * @typedef {Object} ProductData
 * @property {string} title
 * @property {string|null} asin
 * @property {string|null} brand
 * @property {string|null} price
 * @property {string|null} listPrice   - "Was" / "List Price" shown for sale items
 * @property {string|null} category
 * @property {string|null} seller
 * @property {string|null} shipsFrom
 * @property {string|null} fulfilledBy
 * @property {number} sellerCount
 * @property {number|null} rating
 * @property {number} reviewCount
 * @property {Object|null} specTable   - key/value pairs from the product spec table
 * @property {string|null} description
 * @property {string[]} bulletPoints
 * @property {string[]} images         - full-size product image URLs (up to 4)
 * @property {Review[]} reviews
 */

/**
 * @typedef {Object} Review
 * @property {number} rating
 * @property {boolean} verified
 * @property {string} text
 */

export function scrapeProductPage() {
  return {
    title: scrapeTitle(),
    asin: scrapeAsin(),
    brand: scrapeBrand(),
    price: scrapePrice(),
    listPrice: scrapeListPrice(),
    category: scrapeBreadcrumb(),
    seller: scrapeSeller(),
    shipsFrom: scrapeShipsFrom(),
    fulfilledBy: scrapeFulfilledBy(),
    sellerCount: scrapeSellerCount(),
    rating: scrapeRating(),
    reviewCount: scrapeReviewCount(),
    specTable: scrapeSpecTable(),
    description: scrapeDescription(),
    bulletPoints: scrapeBulletPoints(),
    images: scrapeImages(),
    reviews: scrapeReviews(),
  };
}

function scrapeTitle() {
  return text('#productTitle') || text('h1.a-size-large') || document.title;
}

function scrapeAsin() {
  const el = document.querySelector('#ASIN');
  if (el) return el.value;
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

function scrapeListPrice() {
  // "Was" price / List Price shown when an item is on sale
  return (
    text('.a-text-price .a-offscreen') ||
    text('#listPrice') ||
    text('.basisPrice .a-offscreen') ||
    text('[data-a-strike="true"] .a-offscreen') ||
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
  const msg = text('.offer-display-feature-text-message');
  return msg || null;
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
    const m = (el.getAttribute('title') || '').match(/([\d.]+)/);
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

/** Scrapes the product spec/tech table — dimensions, materials, model numbers, etc. */
function scrapeSpecTable() {
  const specs = {};

  const rows = document.querySelectorAll(
    '#productDetails_techSpec_section_1 tr, ' +
    '#productDetails_techSpec_section_2 tr, ' +
    '#productDetails_db_sections tr, ' +
    '.prodDetTable tr'
  );

  rows.forEach(row => {
    const label = row.querySelector('th')?.textContent?.trim();
    const value = row.querySelector('td')?.textContent?.trim().replace(/\s+/g, ' ');
    if (label && value) specs[label] = value;
  });

  // Also pull from detail bullets (older Amazon layout)
  const bullets = document.querySelectorAll('#detail-bullets .a-list-item');
  bullets.forEach(item => {
    const parts = item.textContent.trim().split(':');
    if (parts.length >= 2) {
      const key = parts[0].trim();
      const val = parts.slice(1).join(':').trim();
      if (key && val && !specs[key]) specs[key] = val;
    }
  });

  return Object.keys(specs).length ? specs : null;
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

/**
 * Scrapes product image URLs.
 * Amazon thumbnails contain size modifiers (e.g. ._AC_SY355_) — strip them
 * to get full-size images suitable for Claude Vision.
 */
function scrapeImages() {
  const seen = new Set();
  const images = [];

  function addImage(url) {
    if (!url || url.startsWith('data:')) return;
    // Strip Amazon size/crop modifiers to get full-resolution image
    const full = url.replace(/\._[A-Za-z0-9_,]+_\./, '.');
    if (!seen.has(full)) {
      seen.add(full);
      images.push(full);
    }
  }

  // Main product image
  const main = document.querySelector('#landingImage, #imgBlkFront');
  if (main?.src) addImage(main.src);

  // High-res source from data attribute
  if (main?.dataset?.oldHires) addImage(main.dataset.oldHires);

  // Thumbnail strip
  document.querySelectorAll('#altImages .a-button-thumbnail img, #imageBlock img').forEach(img => {
    addImage(img.src || img.dataset?.src);
  });

  return images.slice(0, 4);
}

function scrapeReviews() {
  const cards = document.querySelectorAll('[data-hook="review"]');
  return Array.from(cards).map(card => {
    const ratingEl = card.querySelector('[data-hook="review-star-rating"] .a-icon-alt, .review-rating .a-icon-alt');
    const ratingMatch = (ratingEl?.textContent || '0').match(/([\d.]+)/);
    const verifiedEl = card.querySelector('[data-hook="avp-badge"]');
    const bodyEl = card.querySelector('[data-hook="review-body"] span');

    return {
      rating: ratingMatch ? parseFloat(ratingMatch[1]) : 0,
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
