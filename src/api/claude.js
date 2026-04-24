// Claude API client for Legit extension.
// Uses fetch directly (browser/service-worker compatible — no Node SDK needed).
// Prompt caching is applied to the system prompt, which is static and expensive.

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';
const MAX_TOKENS = 1024;

// Static system prompt — cached on first request, re-used on subsequent calls
// to the same endpoint within the 5-minute cache TTL.
const SYSTEM_PROMPT = `You are Legit, a fair and accurate Amazon product analyst. \
Your job is to give shoppers an honest assessment — most products from established \
brands are fine, and you should say so clearly. Only flag real problems.

## Verdict calibration
- "safe" — established brand, normal review pattern, no red flags. This should be \
  the most common verdict. Give it freely when the data supports it.
- "caution" — specific, concrete concerns that a shopper should know about before \
  buying. Requires at least two corroborating signals.
- "avoid" — clear evidence of fake reviews, counterfeit product, or systematic \
  misrepresentation. High bar. Don't use it lightly.

## What actually matters for fake reviews
Only flag when you see MULTIPLE of these together — one alone is not enough:
- Spike of 5★ reviews with almost no 1-4★ (J-curve), especially on a new listing
- Hundreds of reviews appearing within days of listing
- Reviews that are generic and never mention the specific product
- Many reviewers with zero other reviews or only 5★ histories

## What actually matters for knockoffs
- Price far below the brand's normal market rate AND sold by unknown third-party
- Reviews explicitly saying "fake", "not the real brand", or "received wrong item"
- Brand name only in the title; seller name is unrelated

## What actually matters for sizing
- Consistent pattern across many reviews (not one or two outliers)
- Clear discrepancy between stated dimensions and what reviewers describe

## Rules
- Keep every summary to one short sentence.
- Keep signals lists to the 2-3 most important points only.
- Well-known brands (Stanley, Nike, Apple, etc.) sold at normal prices start with \
  a strong presumption of authenticity — don't invent concerns.
- If data is thin, report low confidence but don't inflate the risk verdict.`;

// JSON schema for structured analysis output.
// Using output_config.format instead of deprecated output_format.
const ANALYSIS_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    fake_reviews: {
      type: 'object',
      properties: {
        score: {
          type: 'number',
          description: '0-100 risk score. 0 = clearly genuine, 100 = clearly fake.'
        },
        verdict: {
          type: 'string',
          enum: ['likely_genuine', 'suspicious', 'likely_fake']
        },
        signals: {
          type: 'array',
          items: { type: 'string' },
          description: 'Up to 3 specific signals — red flags or notable positives'
        },
        summary: { type: 'string', description: 'One sentence.' }
      },
      required: ['score', 'verdict', 'signals', 'summary'],
      additionalProperties: false
    },
    knockoff: {
      type: 'object',
      properties: {
        score: {
          type: 'number',
          description: '0-100 risk score. 0 = clearly authentic, 100 = clearly knockoff.'
        },
        verdict: {
          type: 'string',
          enum: ['likely_genuine', 'suspicious', 'likely_knockoff']
        },
        signals: {
          type: 'array',
          items: { type: 'string' },
          description: 'Up to 3 specific signals'
        },
        summary: { type: 'string', description: 'One sentence.' }
      },
      required: ['score', 'verdict', 'signals', 'summary'],
      additionalProperties: false
    },
    sizing: {
      type: 'object',
      properties: {
        has_issues: { type: 'boolean' },
        concerns: {
          type: 'array',
          items: { type: 'string' }
        },
        recommendation: { type: 'string' }
      },
      required: ['has_issues', 'concerns', 'recommendation'],
      additionalProperties: false
    },
    overall_verdict: {
      type: 'string',
      enum: ['safe', 'caution', 'avoid'],
      description: 'Top-line recommendation shown prominently in the UI'
    },
    overall_summary: {
      type: 'string',
      description: 'One plain-English sentence explaining the verdict.'
    },
    data_confidence: {
      type: 'string',
      enum: ['low', 'medium', 'high'],
      description: 'How much data was available to make a reliable assessment'
    }
  },
  required: [
    'fake_reviews',
    'knockoff',
    'sizing',
    'overall_verdict',
    'overall_summary',
    'data_confidence'
  ],
  additionalProperties: false
};

/**
 * Analyze an Amazon product for quality signals.
 *
 * @param {import('../utils/scraper').ProductData} productData
 * @param {string} apiKey - Anthropic API key from extension settings
 * @returns {Promise<AnalysisResult>}
 */
export async function analyzeProduct(productData, apiKey) {
  const body = {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: [
      {
        type: 'text',
        text: SYSTEM_PROMPT,
        // Cache the system prompt — it never changes between requests.
        // First call writes the cache (1.25x cost), subsequent calls within
        // 5 minutes read from cache (~0.1x cost). See shared/prompt-caching.md.
        cache_control: { type: 'ephemeral' }
      }
    ],
    output_config: {
      format: {
        type: 'json_schema',
        schema: ANALYSIS_OUTPUT_SCHEMA
      }
    },
    messages: [
      {
        role: 'user',
        content: formatProductForAnalysis(productData)
      }
    ]
  };

  const response = await fetch(ANTHROPIC_API_URL, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
      'content-type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    const msg = errBody?.error?.message || response.statusText;
    throw new ClaudeApiError(response.status, msg);
  }

  const data = await response.json();

  // Log cache hit rate to help debug caching behavior
  if (data.usage) {
    console.debug('[Legit] Claude usage:', {
      input: data.usage.input_tokens,
      cacheWrite: data.usage.cache_creation_input_tokens,
      cacheRead: data.usage.cache_read_input_tokens,
      output: data.usage.output_tokens
    });
  }

  const textBlock = data.content?.find(b => b.type === 'text');
  if (!textBlock?.text) {
    throw new Error('Unexpected response shape from Claude API');
  }

  return JSON.parse(textBlock.text);
}

/** Formats scraped product data into a structured prompt for Claude. */
function formatProductForAnalysis(p) {
  const reviewSample = (p.reviews || [])
    .slice(0, 15)
    .map(r => `  ★${r.rating} | ${r.date} | ${r.verified ? 'VP' : 'non-VP'} | "${r.text.slice(0, 250)}"`)
    .join('\n');

  const breakdown = p.ratingBreakdown
    ? Object.entries(p.ratingBreakdown)
        .map(([stars, pct]) => `${stars}★: ${pct}`)
        .join(', ')
    : 'unknown';

  return `Analyze this Amazon product listing:

**Title**: ${p.title}
**ASIN**: ${p.asin || 'unknown'}
**Brand**: ${p.brand || 'unknown'}
**Price**: ${p.price || 'unknown'}
**Category**: ${p.category || 'unknown'}
**Seller**: ${p.seller || 'unknown'}
**Ships from**: ${p.shipsFrom || 'unknown'}
**Fulfilled by**: ${p.fulfilledBy || 'unknown'}
**Number of sellers**: ${p.sellerCount || 1}

**Overall rating**: ${p.rating || 'unknown'} / 5 from ${p.reviewCount || 0} reviews
**Rating breakdown**: ${breakdown}

**Product description**:
${p.description || '(none provided)'}

**Key features / bullets**:
${(p.bulletPoints || []).map(b => `- ${b}`).join('\n') || '(none)'}

**Review sample** (${Math.min(p.reviews?.length || 0, 15)} of ${p.reviewCount || 0} total):
${reviewSample || '(no reviews available)'}`;
}

export class ClaudeApiError extends Error {
  constructor(status, message) {
    super(`Claude API ${status}: ${message}`);
    this.status = status;
    this.name = 'ClaudeApiError';
  }
}
