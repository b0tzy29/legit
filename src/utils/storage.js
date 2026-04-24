// Chrome storage helpers — typed wrappers around chrome.storage.sync and .local.

const SETTINGS_KEY = 'legit_settings';
const CACHE_PREFIX = 'legit_cache_';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/** @typedef {{ apiKey: string, affiliateTag: string, enabled: boolean }} Settings */

/** Load user settings from sync storage. */
export async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.sync.get(SETTINGS_KEY, (result) => {
      resolve(result[SETTINGS_KEY] || { apiKey: '', affiliateTag: '', enabled: true });
    });
  });
}

/** Save user settings to sync storage. */
export async function saveSettings(settings) {
  return new Promise((resolve) => {
    chrome.storage.sync.set({ [SETTINGS_KEY]: settings }, resolve);
  });
}

/** Get a cached analysis result for an ASIN. Returns null if not found / expired. */
export async function getCachedAnalysis(asin) {
  const key = `${CACHE_PREFIX}${asin}`;
  return new Promise((resolve) => {
    chrome.storage.local.get(key, (result) => {
      const entry = result[key];
      if (!entry) return resolve(null);
      if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
        chrome.storage.local.remove(key);
        return resolve(null);
      }
      resolve(entry.data);
    });
  });
}

/** Cache an analysis result for an ASIN. */
export async function setCachedAnalysis(asin, data) {
  const key = `${CACHE_PREFIX}${asin}`;
  return new Promise((resolve) => {
    chrome.storage.local.set({ [key]: { data, timestamp: Date.now() } }, resolve);
  });
}

const CURRENT_PRODUCT_KEY = 'legit_current_product';

/**
 * Save the currently-viewed product's identity so the popup can display it
 * without needing the tabs permission to re-scrape the page.
 * @param {{ asin: string, title: string }} product
 */
export async function saveCurrentProduct(product) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ [CURRENT_PRODUCT_KEY]: product }, resolve);
  });
}

/** Read the last product saved by the content script. */
export async function getCurrentProduct() {
  return new Promise((resolve) => {
    chrome.storage.local.get(CURRENT_PRODUCT_KEY, (result) => {
      resolve(result[CURRENT_PRODUCT_KEY] || null);
    });
  });
}

/** Append the affiliate tag to an Amazon URL. */
export function addAffiliateTag(url, tag) {
  if (!tag || !url) return url;
  try {
    const u = new URL(url);
    u.searchParams.set('tag', tag);
    return u.toString();
  } catch {
    return url;
  }
}
