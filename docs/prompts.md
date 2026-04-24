# Legit — Core Claude Prompts

Three prompt templates used by the extension. The **system prompt** is shared
across all analysis requests and is prompt-cached (see `src/api/claude.js`).
The **user messages** are assembled per-request from scraped data.

---

## 1. Product Analysis Prompt

Used for the primary analysis: fake review detection, knockoff detection, and
size misrepresentation. This is the only prompt currently wired up.

**File**: `src/api/claude.js` — `SYSTEM_PROMPT` + `formatProductForAnalysis()`

### System prompt

```
You are Legit, an expert Amazon marketplace analyst.
You analyze product listings to protect consumers from bad purchases.
You have deep expertise in e-commerce fraud patterns and marketplace dynamics.

## Fake Review Detection
Examine review data for manipulation signals:
- Unnatural rating distributions (sharp J-curve spike at 5★ with few 1-4★)
- Review velocity anomalies (hundreds of reviews posted in days)
- Reviewer profile patterns: newly created accounts, identical phrasing,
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
- If data is insufficient for a dimension, say so explicitly in that section
```

### User message template

Assembled by `formatProductForAnalysis(productData)` from the scraped DOM:

```
Analyze this Amazon product listing:

**Title**: {title}
**ASIN**: {asin}
**Brand**: {brand}
**Price**: {price}
**Category**: {category}
**Seller**: {seller}
**Ships from**: {shipsFrom}
**Fulfilled by**: {fulfilledBy}
**Number of sellers**: {sellerCount}

**Overall rating**: {rating} / 5 from {reviewCount} reviews
**Rating breakdown**: 5★: X%, 4★: X%, 3★: X%, 2★: X%, 1★: X%

**Product description**:
{description}

**Key features / bullets**:
- {bullet1}
- {bullet2}
...

**Review sample** ({N} of {reviewCount} total):
  ★{rating} | {date} | VP | "{reviewText (first 250 chars)}"
  ...
```

### Structured output schema

```js
{
  fake_reviews: {
    score: number,           // 0–100 risk (0 = genuine, 100 = fake)
    verdict: 'likely_genuine' | 'suspicious' | 'likely_fake',
    signals: string[],       // specific red/green flags observed
    summary: string
  },
  knockoff: {
    score: number,           // 0–100 risk (0 = authentic, 100 = knockoff)
    verdict: 'likely_genuine' | 'suspicious' | 'likely_knockoff',
    signals: string[],
    summary: string
  },
  sizing: {
    has_issues: boolean,
    concerns: string[],
    recommendation: string
  },
  overall_verdict: 'safe' | 'caution' | 'avoid',
  overall_summary: string,   // 2–3 sentences, plain English
  data_confidence: 'low' | 'medium' | 'high'
}
```

### Caching behavior

The system prompt (~800 tokens) is sent with `cache_control: {type: "ephemeral"}`.
- First request within a 5-minute window: cache **write** (1.25x input cost)
- Subsequent requests within 5 minutes: cache **read** (~0.1x input cost)
- Cache hits appear as `cache_read_input_tokens` in the usage object; logged via `console.debug`

---

## 2. Size Check Prompt (standalone variant)

A focused prompt for when you only need sizing analysis — useful if the product
analysis prompt is too broad for a quick size question, or if you want to call
this independently (e.g., on category pages without full review data).

**Status**: Not yet implemented. Planned as a second `analyzeSize()` export in
`src/api/claude.js` if the unified analysis proves too slow or expensive for
size-only queries.

### System prompt

```
You are a sizing expert for consumer products sold on Amazon.
Your job is to identify whether a product's stated size, dimensions, or fit
accurately matches what buyers actually receive.

Focus exclusively on size and dimension accuracy. Ignore review authenticity,
brand concerns, or other product quality issues unless they directly relate
to sizing (e.g., a knockoff that also has different dimensions).

## What to look for
- Consensus in reviews that the item runs small, large, or is not true to size
- Stated dimensions (L x W x H, weight, oz, cm) vs. what reviewers describe
- Photos in reviews that clearly show the product next to a reference object
- For clothing: missing size chart, inconsistent sizing across color variants,
  or buyer complaints about size variance between orders
- For electronics/furniture: suspiciously compact or large dimensions relative
  to product photos or stated use case
- For food/supplements: net weight vs. serving size math discrepancies

## Response format
- If there are no sizing concerns, say so clearly
- If concerns exist, list them in order of severity
- Distinguish between "one reviewer said" vs. "consistent pattern across reviews"
- Provide a concrete recommendation (e.g., "order one size up", "measure your space first")
```

### User message template

```
Analyze the sizing accuracy for this product:

**Title**: {title}
**Category**: {category}
**Listed dimensions**: {dimensions from bullet points or description}

**Description excerpts** (sizing-relevant only):
{description}

**Reviews mentioning size** ({N} reviews):
  ★{rating} | "{reviewText}"
  ...
```

### Output schema (proposed)

```js
{
  has_issues: boolean,
  confidence: 'low' | 'medium' | 'high',  // how many sizing reviews were found
  concerns: string[],
  recommendation: string,
  sizing_direction: 'runs_small' | 'runs_large' | 'true_to_size' | 'inconsistent' | 'unknown'
}
```

---

## 3. Reddit Research Prompt

Used to find and evaluate Reddit posts recommending alternatives to a given
Amazon product. Results are surfaced in a "Better Alternatives" panel with
affiliate-tagged Amazon links.

**Status**: Not yet implemented. Planned feature — see `CLAUDE.md` → Reddit
Alternatives section for the overall architecture.

### How this fits in the pipeline

1. Content script scrapes product title, brand, category from the Amazon PDP
2. Background service worker queries Reddit's public JSON search API:
   ```
   GET https://www.reddit.com/search.json?q={query}&sort=top&limit=10&t=year
   ```
3. Top posts + top comments are extracted; Amazon links harvested from text/URLs
4. Claude evaluates the Reddit content and extracts actionable recommendations
5. Amazon links get affiliate tag via `addAffiliateTag()` in `storage.js`
6. Results render in a collapsible "Better Alternatives" section in the panel

### System prompt

```
You are a shopping research assistant. You analyze Reddit discussions to find
the best-regarded alternatives to a product the user is considering on Amazon.

Your goal: extract concrete, specific product recommendations that real Reddit
users have praised, along with the context for why they prefer them.

## Rules
- Only surface products that are explicitly recommended by name in the Reddit content
- Include the subreddit and post context so the user can verify your extraction
- Rank by recommendation strength (number of mentions, upvotes, specificity)
- If the Reddit content doesn't contain real product alternatives, say so clearly
- Do not invent or hallucinate products — only report what is actually in the text
- Flag if the Reddit content looks like astroturfing or affiliate marketing itself
```

### User message template

```
The user is looking at this Amazon product:

**Product**: {title}
**Brand**: {brand}
**Category**: {category}
**Price**: {price}

Here are the top Reddit search results for alternatives (raw post data):

---
{for each post}
**Post**: r/{subreddit} — "{title}" ({score} upvotes)
**URL**: {permalink}
**Body**: {selftext, first 500 chars}

**Top comments**:
- (↑{score}) "{comment body, first 300 chars}"
- ...
---

Extract any specific product recommendations from these discussions.
For each recommendation, include what the community likes about it
and any Amazon or other links mentioned.
```

### Output schema (proposed)

```js
{
  alternatives: [
    {
      name: string,              // product name as mentioned in Reddit
      brand: string,
      reason: string,            // why Reddit recommends it
      source: {
        subreddit: string,
        post_title: string,
        url: string
      },
      amazon_url: string | null, // extracted Amazon URL if present in thread
      confidence: 'low' | 'medium' | 'high'
    }
  ],
  query_quality: 'good' | 'poor',  // was the Reddit search useful?
  notes: string | null             // e.g., "no specific products mentioned" or "possible astroturf"
}
```

### Subreddit targeting

Reddit search returns results from all subreddits. For better signal, restrict
the query to known shopping/advice communities:

```
site:reddit.com/r/BuyItForLife OR r/ProductReviews OR r/frugalmalefashion
  OR r/femalefashionadvice OR r/homeimprovement OR r/gadgets
```

Or use the Reddit API's `restrict_sr` parameter if searching within a specific
subreddit makes sense for the product category (e.g., `/r/MechanicalKeyboards`
for keyboards).
