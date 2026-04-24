// Claude API client for Legit extension.
// Uses fetch directly (browser/service-worker compatible — no Node SDK needed).
// Prompt caching is applied to the system prompt, which is static and expensive.

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';
const MAX_TOKENS = 2048;

// Static system prompt — cached on first request, re-used on subsequent calls
// to the same endpoint within the 5-minute cache TTL.
// cache_control breakpoint placed at the end of this block so Claude caches
// the entire tools→system prefix automatically.
const SYSTEM_PROMPT = `You are Legit, an expert Amazon marketplace analyst. \
You analyze product listings to protect consumers from bad purchases. \
You have deep expertise in e-commerce fraud patterns and marketplace dynamics.

## Fake Review Detection
Examine review data for manipulation signals:
- Unnatural rating distributions (sharp J-curve spike at 5★ with few 1-4★)
- Review velocity anomalies (hundreds of reviews posted in days)
- Reviewer profile patterns: newly created accounts, identical phrasing, \
  reviewers with only 5-star histories across unrelated categories
- Generic, formulaic praise that avoids product-specific details
- Verified Purchase ratio unusually high for a new product
- "Incentivized review" language patterns even if disclaimer removed
- Review text and product category mismatch

## Knockoff / Counterfeit Detection
Look for authenticity red flags:
- Price dramatically below market value for the claimed brand
- Brand name appears only in the title, not in seller name or product details
- Seller has a history of switching products or is a new account
- Product images look generic, watermarked, or inconsistent
- Reviews mentioning "received wrong item", "not as described", or "fake"
- Fulfilled by third-party seller claiming to be a major brand
- ASIN has had its listing hijacked (reviews reference different products)
- Vague descriptions that never state model numbers or certifications

## Size / Dimension Misrepresentation
Identify sizing and measurement issues:
- Multiple reviews consistently saying "runs small", "runs large", or "not true to size"
- Stated dimensions don't match reviews describing the physical product
- Metric-only measurements on products sold in US markets without conversion
- Clothing: missing size chart, no country of manufacture hint
- Electronics/furniture: suspiciously compact dimensions relative to photos
- Reviews with photos showing size discrepancy from listing

## Analysis Standards
- Be conservative: only flag issues when you see multiple corroborating signals
- Distinguish between low-data uncertainty and actual red flags
- Your analysis affects real purchasing decisions — accuracy matters
- If data is insufficient for a dimension, say so explicitly in that section`;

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
          description: 'Specific red flags or green flags observed'
        },
        summary: { type: 'string' }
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
          items: { type: 'string' }
        },
        summary: { type: 'string' }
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
      description: '2-3 sentence plain-English explanation for the overall verdict'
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
