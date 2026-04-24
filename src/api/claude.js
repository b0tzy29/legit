// Claude API client for Legit extension.
// Uses fetch directly (browser/service-worker compatible — no Node SDK needed).
// Prompt caching applied to the static system prompt.

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';
const MAX_TOKENS = 1024;

const SYSTEM_PROMPT = `You are Legit, a listing deception detector for Amazon shoppers.
You identify four types of deception. Be accurate and fair — most listings are not deceptive.

## 1. Same Factory Detector
Identify if this is a white-label generic sold under a made-up brand name.
Red flags (need 2+ to flag):
- Brand name is generic-sounding or appears only in the title, not verifiable elsewhere
- Seller account appears new or unestablished
- Product description is heavily templated / copy-paste generic
- Specs are identical to well-known generic product patterns
- Reviews mention "same as X brand" or "generic quality"
Safe signals: established brand with verifiable presence, sold by the brand directly.

## 2. Price Manipulation Detector
Flag when a "sale" appears artificially constructed.
Red flags:
- "List Price" or "Was" price is dramatically higher than realistic market rate for this category
- Percentage-off claim seems implausible (e.g., 70% off a commodity item)
- The "sale" price is obviously the normal retail price and the "original" is invented
If price history data is provided: flag when current price is within 10% of the 90-day average.

## 3. Image Forensics
Analyze the product images provided for deceptive staging.
Red flags:
- No scale reference objects anywhere (no hands, coins, or common objects to judge actual size)
- Heavy CGI rendering or background removal that hides product texture or quality
- Only lifestyle/mood shots — product never shown clearly on its own
- Images appear inconsistent with stated dimensions or specs
Safe signals: multiple clear product shots from different angles, scale references visible.

## 4. Size Deception Detector
Identify when dimensions are buried or presented to mislead.
Tasks:
- Extract stated dimensions and translate to a plain English comparison a human can picture
  (e.g. "about the size of a paperback book", "roughly a soda can", "fits in a shirt pocket")
- Scan review text for size complaint patterns
Red flags:
- Dimensions missing entirely from the listing
- Metric-only measurements in a US-market listing with no inch conversion
- Reviews consistently mention "smaller than expected", "not as pictured", "misleading photos"

## Verdict calibration
- "safe" / "fair_price" / "looks_accurate" / "accurate": no meaningful concerns. Default for legitimate listings.
- "suspicious": 1-2 genuine concerns worth knowing before buying.
- "likely_generic" / "likely_manipulated" / "likely_deceptive" / "likely_misleading": clear pattern of deception.

## Rules
- One sentence per summary. Max 3 signals per section.
- Do not invent concerns for well-known brands at normal prices.
- If data is missing for a dimension, say so briefly — do not inflate the verdict.`;

const ANALYSIS_OUTPUT_SCHEMA = {
  type: 'object',
  properties: {
    same_factory: {
      type: 'object',
      properties: {
        verdict: { type: 'string', enum: ['likely_genuine', 'suspicious', 'likely_generic'] },
        signals: { type: 'array', items: { type: 'string' }, description: 'Up to 3 signals' },
        summary: { type: 'string', description: 'One sentence.' }
      },
      required: ['verdict', 'signals', 'summary'],
      additionalProperties: false
    },
    price_manipulation: {
      type: 'object',
      properties: {
        verdict: { type: 'string', enum: ['fair_price', 'suspicious', 'likely_manipulated'] },
        signals: { type: 'array', items: { type: 'string' }, description: 'Up to 3 signals' },
        summary: { type: 'string', description: 'One sentence.' }
      },
      required: ['verdict', 'signals', 'summary'],
      additionalProperties: false
    },
    image_forensics: {
      type: 'object',
      properties: {
        verdict: { type: 'string', enum: ['looks_accurate', 'suspicious', 'likely_deceptive'] },
        signals: { type: 'array', items: { type: 'string' }, description: 'Up to 3 signals' },
        summary: { type: 'string', description: 'One sentence.' }
      },
      required: ['verdict', 'signals', 'summary'],
      additionalProperties: false
    },
    size_deception: {
      type: 'object',
      properties: {
        verdict: { type: 'string', enum: ['accurate', 'suspicious', 'likely_misleading'] },
        signals: { type: 'array', items: { type: 'string' }, description: 'Up to 3 signals' },
        summary: { type: 'string', description: 'One sentence.' },
        dimensions_plain: {
          type: 'string',
          description: 'Dimensions in plain English (e.g. "about the size of a paperback book"). Empty string if no dimension data.'
        }
      },
      required: ['verdict', 'signals', 'summary', 'dimensions_plain'],
      additionalProperties: false
    },
    overall_verdict: {
      type: 'string',
      enum: ['safe', 'caution', 'avoid'],
      description: 'Top-line verdict shown in the panel header'
    },
    overall_summary: {
      type: 'string',
      description: 'One plain-English sentence explaining the overall verdict.'
    },
    data_confidence: {
      type: 'string',
      enum: ['low', 'medium', 'high'],
      description: 'How much data was available to make a reliable assessment'
    }
  },
  required: ['same_factory', 'price_manipulation', 'image_forensics', 'size_deception', 'overall_verdict', 'overall_summary', 'data_confidence'],
  additionalProperties: false
};

/**
 * Analyze an Amazon product for listing deception.
 * @param {import('../utils/scraper').ProductData} productData
 * @param {string} apiKey
 * @returns {Promise<object>}
 */
export async function analyzeProduct(productData, apiKey) {
  const body = {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: [
      {
        type: 'text',
        text: SYSTEM_PROMPT,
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
        content: buildUserContent(productData)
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

  if (data.usage) {
    console.debug('[Legit] Claude usage:', {
      input: data.usage.input_tokens,
      cacheWrite: data.usage.cache_creation_input_tokens,
      cacheRead: data.usage.cache_read_input_tokens,
      output: data.usage.output_tokens
    });
  }

  const textBlock = data.content?.find(b => b.type === 'text');
  if (!textBlock?.text) throw new Error('Unexpected response shape from Claude API');

  return JSON.parse(textBlock.text);
}

/**
 * Build the user message content array — text data + product images.
 * Images are sent as URL-type image blocks so Claude Vision can analyze them.
 */
function buildUserContent(p) {
  const content = [];

  content.push({ type: 'text', text: formatProductText(p) });

  // Include up to 3 product images for image forensics
  (p.images || []).slice(0, 3).forEach(url => {
    content.push({ type: 'image', source: { type: 'url', url } });
  });

  content.push({
    type: 'text',
    text: 'Analyze this listing for all four types of deception described above.'
  });

  return content;
}

function formatProductText(p) {
  const reviewSample = (p.reviews || [])
    .slice(0, 12)
    .map(r => `  ★${r.rating} | ${r.verified ? 'VP' : 'non-VP'} | "${r.text.slice(0, 200)}"`)
    .join('\n');

  const specs = p.specTable && Object.keys(p.specTable).length
    ? Object.entries(p.specTable).map(([k, v]) => `  ${k}: ${v}`).join('\n')
    : '(none)';

  return `Amazon product listing to analyze:

**Title**: ${p.title}
**ASIN**: ${p.asin || 'unknown'}
**Brand**: ${p.brand || 'unknown'}
**Price**: ${p.price || 'unknown'}
**List/Was price**: ${p.listPrice || 'not shown'}
**Category**: ${p.category || 'unknown'}
**Seller**: ${p.seller || 'unknown'}
**Ships from**: ${p.shipsFrom || 'unknown'}
**Fulfilled by**: ${p.fulfilledBy || 'unknown'}
**Number of sellers on this listing**: ${p.sellerCount || 1}

**Rating**: ${p.rating || 'unknown'} / 5 from ${p.reviewCount || 0} reviews

**Product specs / dimensions**:
${specs}

**Bullet points**:
${(p.bulletPoints || []).map(b => `- ${b}`).join('\n') || '(none)'}

**Description**:
${p.description || '(none)'}

**Review sample** (${Math.min(p.reviews?.length || 0, 12)} shown):
${reviewSample || '(no reviews available)'}`;
}

export class ClaudeApiError extends Error {
  constructor(status, message) {
    super(`Claude API ${status}: ${message}`);
    this.status = status;
    this.name = 'ClaudeApiError';
  }
}
