# Legit — Chrome Extension

AI-powered Amazon listing deception detector.
**One click. Four checks. Plain English verdict.**

The founder's insight: I was already doing all of this manually when something felt off about a listing. Legit automates it.

**The pitch**: "Legit catches what Amazon won't tell you."

---

## Business Model
- **Free to users** — no paywall, no subscription
- **Revenue**: Amazon affiliate links embedded in alternative product recommendations when Legit flags a listing as deceptive
- **Affiliate tag**: `legit020-20` (Amazon Associates, registered)
- **Target commission**: 1–4% on redirected purchases
- **Cost center**: Anthropic API — user supplies their own key for MVP; proxy server in Phase 2
- **FTC note**: affiliate links must be disclosed clearly per FTC guidelines and Amazon Associates ToS

---

## Four Core Detectors (Phase 1)

### 1. Same Factory Detector
Identifies white-label generics sold under made-up brand names.
**Signals**: seller account age, brand registration hints, generic spec patterns, review language ("same as X", "generic quality"), missing brand presence outside Amazon.

### 2. Price Manipulation Detector
Flags fake sales — seller inflated the price artificially before marking it down.
**Signals (Week 2)**: implausible "List Price" / "Was" claims, percentage-off that doesn't match market rate.
**Signals (Week 3+)**: CamelCamelCamel API for price history — flag when "sale" is within 10% of the 90-day average.

### 3. Image Forensics
Uses Claude Vision to analyze product photos for deceptive staging.
**Signals**: no scale reference objects, heavy CGI/background editing, lifestyle shots that obscure true size, images inconsistent with stated specs.
**Implementation**: product image URLs scraped and sent as image blocks in the Claude API call.

### 4. Size Deception Detector
Extracts buried dimensions, translates to plain English, scans review text for size complaint clusters.
**Signals**: dimensions missing or metric-only, reviews consistently saying "smaller than expected" / "not as pictured".
**Output**: `dimensions_plain` field — e.g. "about the size of a paperback book".

---

## What Legit Is NOT (Phase 1)
- Not a fake review detector (crowded space; Amazon is solving this)
- Not a Reddit aggregator (Phase 2)
- Not a price tracker (we use CamelCamelCamel, we don't replace it)
- Not a review summarizer

---

## Tech Stack
- **Runtime**: Chrome Extension Manifest V3, vanilla JavaScript (ES modules)
- **AI**: Claude Sonnet 4.6 (`claude-sonnet-4-6`) via direct `fetch` — no SDK; service workers need browser-compatible HTTP
- **Vision**: Claude Vision API — product image URLs sent as `type: 'image'` content blocks in the same API call
- **Price history**: CamelCamelCamel API (Week 3, free)
- **Build**: Webpack 5 — two configs: `webworker` target for background, `web` target for content + popup
- **Landing page**: Next.js on Vercel (Phase 2)
- **Email capture**: Resend or Mailchimp (Phase 2)

---

## Project Structure
```
legit/
├── manifest.json              Chrome extension manifest (MV3) — load from project root
├── popup.html                 Copied here by webpack; Chrome resolves popup relative to manifest
├── src/
│   ├── api/
│   │   └── claude.js          Claude client — prompt caching, 4-detector schema, image support
│   ├── background/
│   │   └── service-worker.js  MV3 service worker: receives scrape, calls Claude, returns result
│   ├── content/
│   │   ├── index.js           Entry point: detects Amazon PDPs, scrapes, shows panel
│   │   └── ui.js              Renders injected panel with green/yellow/red indicators
│   ├── popup/
│   │   ├── popup.html         Settings UI source (webpack copies to root)
│   │   ├── popup.js           API key, affiliate tag, enable toggle, Test Key button
│   │   └── popup.css          Popup styles
│   └── utils/
│       ├── scraper.js         Amazon DOM scraper → ProductData (incl. images + spec table)
│       └── storage.js         chrome.storage wrappers + affiliate tag helper
├── styles/
│   └── panel.css              Injected panel styles (green/yellow/red dots, verdict banner)
├── docs/
│   ├── roadmap.md             Phase-by-phase build plan
│   └── prompts.md             All Claude prompt templates documented
└── webpack.config.js          Two-config build (background=webworker, frontend=web)
```

---

## Claude API Integration

**File**: `src/api/claude.js`
**Model**: `claude-sonnet-4-6`
**max_tokens**: 1024 — keep tight; responses are structured JSON with one-sentence summaries

### Prompt caching
System prompt sent with `cache_control: {type: "ephemeral"}`. First call writes cache (1.25x cost); subsequent calls within 5 min read from cache (~0.1x). Visible in `usage.cache_read_input_tokens`.

### Image forensics in the API call
Product image URLs are included as `type: 'image'` content blocks in the user message alongside the text data. Up to 3 images per call. Claude Vision analyzes them as part of the single request — no separate API call needed.

```js
messages: [{
  role: 'user',
  content: [
    { type: 'text', text: formattedProductData },
    { type: 'image', source: { type: 'url', url: imageUrl1 } },
    { type: 'image', source: { type: 'url', url: imageUrl2 } },
    { type: 'text', text: 'Analyze for all four types of listing deception.' }
  ]
}]
```

### Output schema (4 detectors)
```js
{
  same_factory:      { verdict, signals[], summary }
  price_manipulation:{ verdict, signals[], summary }
  image_forensics:   { verdict, signals[], summary }
  size_deception:    { verdict, signals[], summary, dimensions_plain }
  overall_verdict:   'safe' | 'caution' | 'avoid'
  overall_summary:   string  // one sentence
  data_confidence:   'low' | 'medium' | 'high'
}
```

**Verdict enums:**
- `same_factory`: `likely_genuine` | `suspicious` | `likely_generic`
- `price_manipulation`: `fair_price` | `suspicious` | `likely_manipulated`
- `image_forensics`: `looks_accurate` | `suspicious` | `likely_deceptive`
- `size_deception`: `accurate` | `suspicious` | `likely_misleading`

### Prompt design principles
- Framed as fair assessment, not problem-finding — avoids caution bias
- `safe` should be the most common verdict for legitimate listings
- Explicit calibration: requires 2+ corroborating signals before escalating
- One-sentence summaries; max 3 signals per section
- Well-known brands start with strong presumption of authenticity

---

## Data Flow
```
Amazon PDP → content/index.js
  → scrapeProductPage() [scraper.js]   — title, price, seller, specs, images[], reviews[]
  → saveCurrentProduct() [storage.js]  — persists {asin, title} for popup display
  → chrome.runtime.sendMessage(ANALYZE_PRODUCT)
  → service-worker.js
  → getCachedAnalysis(asin) [storage.js] — 24h local cache (no API cost on hit)
  → analyzeProduct(productData, apiKey) [claude.js]
      → text data + image URLs → Claude API (single request)
  → setCachedAnalysis(asin, result)
  → ui.js → updatePanel()   — 4 sections with green/yellow/red indicators
```

---

## Build
```bash
npm install
npm run dev        # watch mode — use this during development
npm run build:dev  # one-shot dev build (unminified)
npm run build      # production build (minified)
```

**Load from project root** (not `dist/`) — `manifest.json` at root references `dist/*.js` bundles.
Chrome: `chrome://extensions` → Developer mode → Load unpacked → select project root.

---

## Chrome Extension Gotchas
- MV3 service workers are **ephemeral** — terminate when idle. Never store state in module-level variables; use `chrome.storage`.
- Content scripts run in isolated world — can't access page JS variables, only DOM.
- `chrome.runtime.sendMessage` is async; listener must `return true` to keep channel open.
- CSP in MV3 bans `eval` — Webpack's default dev source maps use eval. Use `devtool: 'cheap-module-source-map'`.
- Cross-origin `fetch` requires target domain in `host_permissions` (manifest).
- Anthropic API requires header `anthropic-dangerous-direct-browser-access: 'true'` for browser-origin requests.
- 24h ASIN cache means zero API cost on repeat visits — cached results never touch the API.

---

## Amazon Scraping Notes
Amazon's DOM changes frequently. Key selectors:
- `#productTitle` — product name
- `#acrPopover` — rating
- `#acrCustomerReviewText` — review count
- `[data-hook="review"]` — review cards
- `#ASIN` hidden input — ASIN
- `.a-price .a-offscreen` — price
- `#landingImage` — main product image
- `#altImages img` — thumbnail strip (convert to full-size URLs)
- `#productDetails_techSpec_section_1 tr` — spec table rows

Scraper (`src/utils/scraper.js`) uses multiple selector fallbacks. Update this file if scraping breaks after an Amazon redesign.

**Image URL normalization**: Amazon thumbnail URLs contain size modifiers like `._AC_SY355_`. Strip these with `/\._[^.]+_\./` → `.` to get full-size images.

---

## API Key Architecture
**Current MVP**: user provides Anthropic API key, stored in `chrome.storage.sync`, sent directly to `api.anthropic.com` from the service worker. Requires technical users.

**Phase 2**: proxy server (Cloudflare Worker or Node.js backend) — developer key server-side, rate limiting per user, monetization checkpoint before calling API.

---

## Docs Index
- `docs/roadmap.md` — phase-by-phase build plan with checkboxes; update as items ship
- `docs/prompts.md` — all Claude prompt templates documented (system prompt, per-detector guidance, output schemas)
