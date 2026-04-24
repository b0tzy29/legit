// MV3 background service worker.
// Receives scrape payloads from content scripts, calls Claude, returns results.

import { analyzeProduct, ClaudeApiError } from '../api/claude.js';
import { getSettings, getCachedAnalysis, setCachedAnalysis } from '../utils/storage.js';

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'ANALYZE_PRODUCT') {
    handleAnalysis(message.payload).then(sendResponse);
    return true; // keeps the message channel open for async response
  }
});

async function handleAnalysis({ productData }) {
  const asin = productData.asin;

  // Serve from cache when available to avoid unnecessary API calls
  if (asin) {
    const cached = await getCachedAnalysis(asin);
    if (cached) {
      console.debug('[Legit] Serving cached analysis for', asin);
      return { ok: true, data: cached, cached: true };
    }
  }

  const { apiKey } = await getSettings();
  if (!apiKey) {
    return { ok: false, error: 'NO_API_KEY', message: 'Add your Anthropic API key in the Legit settings.' };
  }

  try {
    const result = await analyzeProduct(productData, apiKey);

    if (asin) {
      await setCachedAnalysis(asin, result);
    }

    return { ok: true, data: result, cached: false };
  } catch (err) {
    if (err instanceof ClaudeApiError) {
      if (err.status === 401) {
        return { ok: false, error: 'INVALID_KEY', message: 'API key is invalid. Check your Legit settings.' };
      }
      if (err.status === 429) {
        return { ok: false, error: 'RATE_LIMIT', message: 'Rate limited by Claude API. Try again in a moment.' };
      }
    }
    console.error('[Legit] Analysis failed:', err);
    return { ok: false, error: 'UNKNOWN', message: err.message };
  }
}
