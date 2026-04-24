# Legit — Chrome Extension

AI-powered Amazon product analyzer. Detects fake reviews, knockoffs, and size misrepresentation. Surfaces Reddit alternatives with Amazon affiliate links.

## Business Model
- **Free to users** — extension has no paywall
- **Revenue**: Amazon affiliate links when recommending alternatives found on Reddit
- **Cost center**: Anthropic API (developer-paid; users supply their own API key for MVP)
- **Long-term**: proxy server so users don't need their own API key

## Tech Stack
- **Runtime**: Chrome Extension Manifest V3
- **AI**: Claude Sonnet 4.6 via Anthropic API (direct `fetch` — no SDK; service workers need browser-compatible HTTP)
- **Build**: Webpack 5 — two configs: `webworker` target for background, `web` target for content + popup
- **Language**: Vanilla JavaScript (ES modules), no TypeScript yet

## Project Structure
```
src/
  api/
    claude.js          # Claude client — prompt caching, structured output schema
  background/
    service-worker.js  # MV3 background: receives scrape, calls Claude, returns result
  content/
    index.js           # Content script entry point; scrapes page, triggers analysis
    ui.js              # Renders Legit panel injected into Amazon product page
  popup/
    popup.html/js/css  # Extension settings UI (API key, affiliate tag)
  utils/
    scraper.js         # Amazon page DOM scraper → ProductData object
    storage.js         # chrome.storage wrappers + affiliate tag helper
styles/
  panel.css            # Styles for injected panel (copied to dist by webpack)
```

## Claude API Integration

**File**: `src/api/claude.js`

**Model**: `claude-sonnet-4-6`

**Prompt caching**: The `SYSTEM_PROMPT` is sent with `cache_control: {type: "ephemeral"}` on every request. First call writes the cache (1.25x cost); subsequent calls within 5 minutes read from cache (~0.1x). Cache hits visible in `usage.cache_read_input_tokens`.

**max_tokens**: 1024 — intentionally low to keep responses concise. Don't raise without good reason.

**Prompt design principles** (hard-won from testing):
- Framed as "fair assessment", not "find problems" — avoids bias toward caution verdicts
- Explicit verdict calibration: `safe` should be the most common outcome for legitimate products
- Well-known brands start with a strong presumption of authenticity
- Summaries locked to one sentence; signals capped at 3 per section
- Requires multiple corroborating signals before escalating verdict

**Structured output**: Uses `output_config.format` with a JSON schema (`ANALYSIS_OUTPUT_SCHEMA`) — not the deprecated `output_format`. The schema enforces three analysis dimensions + a top-level verdict:

```js
{
  fake_reviews:  { score, verdict, signals[], summary }
  knockoff:      { score, verdict, signals[], summary }
  sizing:        { has_issues, concerns[], recommendation }
  overall_verdict:  'safe' | 'caution' | 'avoid'
  overall_summary:  string
  data_confidence:  'low' | 'medium' | 'high'
}
```

**Analysis dimensions**:
1. **Fake reviews** — rating distribution anomalies, review velocity, reviewer patterns
2. **Knockoff detection** — brand/price/seller inconsistencies, review text signals
3. **Size misrepresentation** — review text patterns, dimension discrepancies

## Data Flow
```
Amazon PDP → content/index.js
  → scrapeProductPage() [content/scraper.js]
  → chrome.runtime.sendMessage(ANALYZE_PRODUCT)
  → service-worker.js
  → getCachedAnalysis(asin) [storage.js] — 24h local cache
  → analyzeProduct(productData, apiKey) [api/claude.js]
  → Claude API (anthropic.com/v1/messages)
  → setCachedAnalysis(asin, result)
  → content/ui.js → renderPanel / updatePanel
```

## Build
```bash
npm install
npm run dev        # watch mode (development)
npm run build:dev  # one-shot dev build (unminified)
npm run build      # production bundle → dist/
```

**Load the extension from the project root** — `manifest.json` lives at root and references bundles as `dist/*.js`. Webpack copies `popup.html` to root too. `dist/manifest.json` is an extra copy; ignore it.

Chrome: `chrome://extensions` → Developer mode → Load unpacked → select project root.

## Chrome Extension Gotchas
- MV3 service workers are **ephemeral** — they terminate when idle. Don't store state in module-level variables in the service worker; use `chrome.storage`.
- Content scripts run in an isolated world — can't access page JS variables, only DOM.
- `chrome.runtime.sendMessage` is async; the listener must `return true` to keep the channel open.
- CSP in MV3 is strict — no `eval`, no inline scripts. All code must be bundled.
- Webpack's default dev source maps use `eval` → banned by MV3 CSP. Use `devtool: 'cheap-module-source-map'` in webpack config.
- Cross-origin `fetch` from extension contexts requires the target domain in `host_permissions`.
- Anthropic API requires the header `anthropic-dangerous-direct-browser-access: 'true'` on all requests originating from a browser context (content scripts, service workers, popups).

## Amazon Scraping Notes
Amazon's DOM changes frequently. Key selectors to watch:
- `#productTitle` — product name
- `#acrPopover` — rating
- `#acrCustomerReviewText` — review count
- `[data-hook="review"]` — review cards
- `#ASIN` hidden input — ASIN
- `.a-price .a-offscreen` — price

The scraper (`src/utils/scraper.js`) falls back through multiple selectors. If scraping breaks after an Amazon redesign, this file needs updating.

## Reddit Alternatives (TODO)
Not yet implemented. Plan:
1. Extract product category + keywords from scraped data
2. Query Reddit's JSON API: `https://www.reddit.com/search.json?q=...&sort=top`
3. Extract Amazon links from top posts/comments
4. Append affiliate tag via `addAffiliateTag()` in `storage.js`
5. Show as a "Better Alternatives" section in the panel

Reddit's API is free for read-only use (no OAuth needed for public search).

## API Key Architecture (MVP vs Production)

**Current MVP**: User provides their own Anthropic API key, stored in `chrome.storage.sync`. Key is sent directly to `api.anthropic.com` from the service worker. This works but requires technical users.

**Future production**: 
- Proxy server (Cloudflare Worker or small Node.js backend)
- Developer's API key stored server-side
- Extension calls proxy, proxy calls Anthropic
- Rate limiting per user to control costs
- Monetization checkpoint before calling API

## Affiliate Link Implementation
`addAffiliateTag(url, tag)` in `storage.js` adds `?tag=YOURTAG` to any Amazon URL. When recommending Reddit alternatives, all Amazon URLs get this tag applied before display.

**Affiliate tag**: `legit020-20` (Amazon Associates account registered; enter this in popup settings).
Amazon Associates account is set up. Monetization activates when Reddit alternatives (Week 3) ships.

## Docs
- `docs/roadmap.md` — week-by-week build plan with checkboxes; update as each item ships
- `docs/prompts.md` — Claude prompt templates (product analysis, size check, Reddit research)

## Future Features
See `docs/roadmap.md` for the full backlog. Short version:
- [ ] Reddit alternatives panel with affiliate links (Week 3)
- [ ] Icon assets — 16/48/128px PNGs (currently using Chrome default gray icon)
- [ ] Price history chart (via CamelCamelCamel or Keepa)
- [ ] "Report" button to flag bad analyses
- [ ] Support for amazon.co.uk, amazon.ca DOM differences
- [ ] Chrome Web Store listing
- [ ] Proxy backend for developer-paid API model
