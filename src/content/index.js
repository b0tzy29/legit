// Content script — entry point.
// Injected on Amazon product pages. Scrapes the page and triggers analysis.

import { scrapeProductPage } from '../utils/scraper.js';
import { saveCurrentProduct } from '../utils/storage.js';
import { renderPanel, updatePanel, showError, showLoading } from './ui.js';

let panelMounted = false;

async function init() {
  // Only run on product detail pages
  if (!isProductPage()) return;

  if (panelMounted) return;
  panelMounted = true;

  const panel = renderPanel();

  showLoading(panel);

  const productData = scrapeProductPage();

  // Persist identity so popup can show the current product without re-scraping
  if (productData.asin) {
    saveCurrentProduct({ asin: productData.asin, title: productData.title });
  }

  // Pass scraped data to the background service worker for Claude analysis
  chrome.runtime.sendMessage(
    { type: 'ANALYZE_PRODUCT', payload: { productData } },
    (response) => {
      if (chrome.runtime.lastError) {
        showError(panel, 'Extension error: ' + chrome.runtime.lastError.message);
        return;
      }
      if (!response.ok) {
        showError(panel, response.message);
        return;
      }
      updatePanel(panel, response.data, productData, response.cached);
    }
  );
}

function isProductPage() {
  return (
    /\/dp\/[A-Z0-9]{10}/.test(location.pathname) ||
    /\/gp\/product\/[A-Z0-9]{10}/.test(location.pathname)
  );
}

// Run on page load, and again if Amazon's SPA swaps the product
init();
document.addEventListener('legit:navigate', init);

// Watch for Amazon's client-side navigation (rare but possible)
const observer = new MutationObserver(() => {
  if (isProductPage() && !panelMounted) init();
});
observer.observe(document.body, { childList: true, subtree: false });
