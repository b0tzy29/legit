# Legit

Chrome extension that analyzes Amazon product pages for fake reviews, knockoffs, and size misrepresentation — and surfaces Reddit-recommended alternatives with affiliate links.

## What it does

- **Fake review detection** — rating distribution anomalies, velocity spikes, reviewer patterns
- **Knockoff detection** — brand/price/seller inconsistencies, listing hijack signals
- **Size misrepresentation** — review consensus on fit/dimensions vs. stated specs
- **Reddit alternatives** *(Week 3)* — surfaces community-recommended products with Amazon affiliate links

**Status:** Weeks 1 & 2 complete — extension loads, scrapes, calls Claude, and renders analysis on live Amazon pages. Prompt tuning in progress; Reddit alternatives next.

## Quick start (development)

```bash
npm install
npm run dev        # webpack watch mode
```

Then load the extension in Chrome:
1. Go to `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** → select the **project root** (where `manifest.json` lives)

> The compiled bundles land in `dist/`. The root `manifest.json` references them as `dist/*.js`. Load from root, not from `dist/`.

## First run

1. Click the Legit icon in the Chrome toolbar
2. Enter your [Anthropic API key](https://console.anthropic.com) — stored locally, never logged
3. Navigate to any Amazon product page
4. The Legit panel appears below the buy box automatically

## Project layout

```
manifest.json          Chrome extension manifest (MV3)
popup.html             Extension popup (copied from src/popup/ by webpack)
src/
  api/claude.js        Claude API client — fetch-based, prompt caching, structured output
  background/
    service-worker.js  MV3 service worker: receives scrape, calls Claude, caches result
  content/
    index.js           Content script: detects Amazon PDPs, scrapes, shows panel
    ui.js              Injects and renders the Legit analysis panel
  popup/
    popup.html/js/css  Settings UI: API key, affiliate tag, enable toggle
  utils/
    scraper.js         Amazon DOM scraper → ProductData
    storage.js         chrome.storage wrappers + affiliate tag helper
styles/
  panel.css            Injected panel styles (copied to dist/ by webpack)
docs/
  roadmap.md           Week-by-week build plan and progress tracker
  prompts.md           Claude prompt templates for all analysis types
dist/                  Webpack output — do not edit directly
```

## Build commands

| Command | What it does |
|---|---|
| `npm run dev` | Watch mode — rebuilds on save |
| `npm run build:dev` | One-shot development build (unminified) |
| `npm run build` | Production build (minified) |

## Tech stack

- **Chrome Extension Manifest V3** — service worker background, content scripts, popup
- **Claude API** (`claude-sonnet-4-6`) — direct `fetch` calls (no SDK; service workers need browser-compatible HTTP)
- **Webpack 5** — two configs: `webworker` target for background, `web` target for content + popup
- **Vanilla JavaScript** — no framework, no TypeScript yet

## API key security

Your Anthropic API key is stored in `chrome.storage.sync` and sent only to `api.anthropic.com`. It is never logged, never transmitted to a third party, and never hardcoded. See `src/utils/storage.js` for implementation.

## Roadmap

See [docs/roadmap.md](docs/roadmap.md) for the full week-by-week plan.

## Contributing

This is a solo project for now. File issues if you spot Amazon DOM changes that break the scraper (`src/utils/scraper.js`).
