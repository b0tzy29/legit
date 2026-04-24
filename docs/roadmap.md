# Legit — Build Roadmap

Week-by-week plan. Check off items as they ship. Each week builds on the last; nothing is designed speculatively.

---

## Week 1 — Foundation ✅

Goal: loadable extension that can scrape a product page and show scraped data. No AI yet.

- [x] Scaffold Chrome extension with `manifest.json` (Manifest V3)
- [x] Build popup UI — settings panel accessible from the extension icon
  - API key input (password field, stored in `chrome.storage.sync`)
  - Amazon affiliate tag input
  - Enable/disable toggle
  - Current-page product status card (shows title + verdict when on Amazon PDP)
- [x] Content script that detects when you're on an Amazon product page
  - Regex: `/\/dp\/[A-Z0-9]{10}/` and `/\/gp\/product\/[A-Z0-9]{10}/`
  - Manifest `matches` patterns cover amazon.com, amazon.co.uk, amazon.ca
- [x] Extract product data from the page (`src/utils/scraper.js`)
  - Title, ASIN, brand, price, listPrice (Was/sale price), category (breadcrumb)
  - Seller, ships-from, fulfilled-by, seller count
  - Rating, review count
  - Product description, bullet points (up to 8), spec/tech table (key-value)
  - Review cards (up to 15), product images (up to 4 full-size URLs)
  - Multiple selector fallbacks per field for Amazon DOM instability
- [x] Pass scraped data from content script to service worker
  - `chrome.runtime.sendMessage({ type: 'ANALYZE_PRODUCT', payload: { productData } })`
  - Service worker returns async response; listener uses `return true` to keep channel open
  - Content script also writes `{ asin, title }` to `chrome.storage.local` for popup access
- [x] Anthropic API key handling
  - Stored in `chrome.storage.sync` — syncs across user's Chrome installs
  - Never hardcoded; retrieved at analysis time by service worker
  - Validated in popup UI (must start with `sk-ant-`)

**Files introduced this week:**
- `manifest.json` — MV3 manifest
- `src/background/service-worker.js` — message handler
- `src/content/index.js` + `ui.js` — content script + panel renderer
- `src/utils/scraper.js` + `storage.js` — scraper + storage wrappers
- `src/popup/popup.html` + `popup.js` + `popup.css` — settings UI
- `src/api/claude.js` — Claude client (used from Week 2)
- `styles/panel.css` — injected panel styles
- `webpack.config.js` — two-config build (webworker + web targets)

---

## Week 2 — Claude Analysis ✅

Goal: wire up Claude API end-to-end. Real AI analysis on real Amazon pages.

**New detector model (scope pivot at end of Week 2):**
Replaced the original 3-detector model (fake reviews, knockoff, sizing) with four listing
deception detectors focused on what actually harms shoppers:

1. **Same Factory** — is this a white-label generic sold under a made-up brand?
2. **Price Manipulation** — is the "sale" price artificially inflated?
3. **Image Forensics** — do product images deceive? (analyzed via Claude Vision)
4. **Size Deception** — are dimensions buried or misleading?

- [x] Connect service worker to Claude API via `src/api/claude.js`
  - Structured output with `output_config.format` JSON schema (4 detectors)
  - Prompt caching on the static system prompt (saves ~90% token cost on repeated calls)
  - Typed error handling: 401 → `INVALID_KEY`, 429 → `RATE_LIMIT`
  - `anthropic-dangerous-direct-browser-access: true` header required for browser-origin requests
- [x] Claude Vision integration — product images analyzed in the same API call
  - Up to 3 image URLs sent as `{type: 'image', source: {type: 'url', url}}` content blocks
  - Amazon thumbnail URLs normalized to full-size by stripping size modifiers
- [x] Render analysis results in the injected panel (`src/content/ui.js`)
  - Overall verdict banner: Safe / Caution / Avoid with color coding (green/yellow/red)
  - Four check rows with colored indicator dot + title + verdict label + summary + signals
  - Size section shows `dimensions_plain` — human-readable size comparison
  - Data confidence indicator
  - Loading spinner while analysis runs
- [x] 24-hour ASIN cache in `chrome.storage.local`
  - Avoids re-calling Claude for the same product within 24 hours
  - Cache hit shows "Cached result" label in panel; no API cost
- [x] Error states in the panel
  - No API key → prompt user to open settings
  - Invalid key → clear error message
  - Rate limit → ask user to wait and retry
- [x] Extension loading and end-to-end flow verified on live Amazon pages

**Bugs fixed during Week 2:**
- Webpack dev mode used `eval` source maps → banned by MV3 CSP → fixed with `devtool: cheap-module-source-map`
- `api.anthropic.com` missing from `host_permissions` → CORS block → added to manifest
- Anthropic requires `anthropic-dangerous-direct-browser-access: true` header for browser-origin fetches
- Icon references in manifest pointed to non-existent files → removed
- `dist/popup.css` not generated (nothing imported it) → added `import './popup.css'` to `popup.js`
- Added **Test Key** button to popup for diagnosing API key issues independently of full analysis flow

**Prompt tuning (end of Week 2):**
- Original prompt was biased toward "caution" — reframed as fair assessment, not problem-finding
- Explicit verdict calibration: `safe` / `fair_price` / `looks_accurate` / `accurate` are the expected defaults for legitimate listings
- Well-known brands get explicit benefit of the doubt
- `max_tokens` reduced 2048 → 1024 to enforce concise output
- Summaries locked to one sentence; signals capped at 3 per dimension
- Needs more real-world testing across product categories before Week 3

**Business setup completed:**
- Amazon Associates account registered; affiliate tag `legit020-20` ready
- GitHub repo live: https://github.com/b0tzy29/legit

---

## Week 3 — Reddit Alternatives + Prompt Polish

Goal: surface real Reddit product recommendations with affiliate-tagged links, and dial in the analysis quality across more product categories.

- [ ] Additional prompt tuning based on real-world testing (carry-over from Week 2)
- [ ] Reddit search integration
  - Query `reddit.com/search.json?q={keywords}&sort=top&t=year&limit=10`
  - No OAuth needed for public search
  - Extract Amazon links from post bodies and top comments
- [ ] Claude extraction prompt for Reddit results
  - See `docs/prompts.md` → Reddit Research Prompt for schema
  - Output: `alternatives[]` with name, brand, reason, source, amazon_url, confidence
- [ ] Affiliate tag injection
  - `addAffiliateTag(url, tag)` in `storage.js` already handles URL manipulation
  - Apply to all Amazon URLs before displaying
- [ ] "Better Alternatives" panel section in `ui.js`
  - Collapsible section below the four analysis checks
  - Each alternative: product name, why Reddit likes it, link to original Reddit thread, Amazon link with tag
- [ ] Subreddit targeting by product category
  - Map breadcrumb category to relevant subreddits for tighter signal
  - e.g., keyboards → r/MechanicalKeyboards; clothing → r/femalefashionadvice

**Files to modify / add:**
- `src/api/claude.js` — add `findRedditAlternatives(productData, apiKey)`
- `src/background/service-worker.js` — call Reddit search + Claude extraction
- `src/content/ui.js` — render alternatives section
- `src/utils/storage.js` — cache Reddit results separately (shorter TTL?)

---

## Week 4 — Polish & Reliability

Goal: extension that feels finished and handles edge cases gracefully.

- [ ] Icon design — 16px, 48px, 128px PNGs (currently using Chrome default)
- [ ] Support Amazon SPA navigation (rare, but back/forward between PDPs can re-trigger)
- [ ] Handle `amazon.co.uk` / `amazon.ca` DOM differences in scraper
- [ ] Rate limiting UX — show countdown timer when hitting Claude 429
- [ ] Panel re-analysis button — clears 24h cache and re-runs Claude
- [x] Popup shows analysis verdict for current page (done Week 1/2)
- [ ] `manifest.json` version bump to 0.2.0
- [ ] Test on 20+ real products across categories

---

## Week 5 — Chrome Web Store Prep

Goal: publishable extension.

- [ ] Privacy policy page (required by Chrome Web Store)
- [ ] Store listing assets: screenshots (1280x800), promotional tile (440x280)
- [ ] Store description copy
- [ ] Remove all `console.log` / `console.debug` from production builds
- [ ] Content Security Policy review
- [ ] Submit to Chrome Web Store review (1-7 day review window)

---

## Backlog (no timeline)

- [ ] Price history chart via CamelCamelCamel API or Keepa
- [ ] "Report bad analysis" button — flag incorrect verdicts
- [ ] Firefox Add-ons port (MV3 support landed in Firefox 109)
- [ ] Proxy backend — developer-paid API model so users don't need their own key
  - Cloudflare Worker or Node.js backend
  - Rate limiting per user to control costs
  - Monetization checkpoint before calling API
- [ ] Analytics on affiliate link clicks (privacy-preserving, aggregate only)
- [ ] i18n for amazon.de, amazon.fr, amazon.co.jp
