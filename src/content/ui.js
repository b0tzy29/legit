// Renders the Legit analysis panel injected into Amazon product pages.

const PANEL_ID = 'legit-panel';

const VERDICT_CONFIG = {
  safe:    { color: '#16a34a', bg: '#f0fdf4', label: '✓ Looks Legit' },
  caution: { color: '#d97706', bg: '#fffbeb', label: '⚠ Proceed with Caution' },
  avoid:   { color: '#dc2626', bg: '#fef2f2', label: '✗ Avoid This Product' }
};

/** Mount and return the panel container element. */
export function renderPanel() {
  const existing = document.getElementById(PANEL_ID);
  if (existing) return existing;

  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.className = 'legit-panel';

  panel.innerHTML = `
    <div class="legit-header">
      <span class="legit-logo">Legit</span>
      <button class="legit-close" aria-label="Close">×</button>
    </div>
    <div class="legit-body"></div>
  `;

  panel.querySelector('.legit-close').addEventListener('click', () => {
    panel.style.display = 'none';
  });

  // Inject after the buy box if possible, otherwise after the title
  const anchor =
    document.querySelector('#desktop_buybox') ||
    document.querySelector('#buyBoxAccordion') ||
    document.querySelector('#productTitle');

  if (anchor && anchor.parentNode) {
    anchor.parentNode.insertBefore(panel, anchor.nextSibling);
  } else {
    document.body.appendChild(panel);
  }

  return panel;
}

export function showLoading(panel) {
  body(panel).innerHTML = `
    <div class="legit-loading">
      <div class="legit-spinner"></div>
      <p>Analyzing product…</p>
    </div>`;
}

export function showError(panel, message) {
  body(panel).innerHTML = `
    <div class="legit-error">
      <p>⚠ ${escapeHtml(message)}</p>
    </div>`;
}

/**
 * Render the full analysis result.
 * @param {HTMLElement} panel
 * @param {import('../api/claude').AnalysisResult} result
 * @param {import('../utils/scraper').ProductData} productData
 * @param {boolean} cached
 */
export function updatePanel(panel, result, productData, cached) {
  const vc = VERDICT_CONFIG[result.overall_verdict] || VERDICT_CONFIG.caution;

  body(panel).innerHTML = `
    <div class="legit-verdict" style="background:${vc.bg}; color:${vc.color}">
      <strong>${vc.label}</strong>
      <p class="legit-summary">${escapeHtml(result.overall_summary)}</p>
      ${cached ? '<small class="legit-cached">Cached result</small>' : ''}
    </div>

    ${renderSection('Review Authenticity', result.fake_reviews)}
    ${renderSection('Product Authenticity', result.knockoff)}
    ${renderSizingSection(result.sizing)}

    <div class="legit-confidence">
      Data confidence: <strong>${result.data_confidence}</strong>
    </div>
  `;
}

function renderSection(title, data) {
  const colors = { likely_genuine: '#16a34a', suspicious: '#d97706', likely_fake: '#dc2626', likely_knockoff: '#dc2626' };
  const color = colors[data.verdict] || '#374151';
  const scoreBar = Math.min(100, Math.max(0, data.score));

  return `
    <div class="legit-section">
      <h4>${escapeHtml(title)}</h4>
      <div class="legit-score-row">
        <div class="legit-score-bar-bg">
          <div class="legit-score-bar" style="width:${scoreBar}%; background:${color}"></div>
        </div>
        <span class="legit-verdict-badge" style="color:${color}">${formatVerdict(data.verdict)}</span>
      </div>
      <p class="legit-section-summary">${escapeHtml(data.summary)}</p>
      ${data.signals?.length ? `<ul class="legit-signals">${data.signals.slice(0, 4).map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ul>` : ''}
    </div>`;
}

function renderSizingSection(sizing) {
  if (!sizing.has_issues && !sizing.concerns?.length) {
    return `
      <div class="legit-section">
        <h4>Sizing</h4>
        <p style="color:#16a34a">✓ No sizing issues detected</p>
      </div>`;
  }
  return `
    <div class="legit-section">
      <h4>Sizing ⚠</h4>
      ${sizing.concerns?.length ? `<ul class="legit-signals">${sizing.concerns.slice(0, 3).map(c => `<li>${escapeHtml(c)}</li>`).join('')}</ul>` : ''}
      <p class="legit-section-summary">${escapeHtml(sizing.recommendation)}</p>
    </div>`;
}

function formatVerdict(v) {
  return v.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function body(panel) {
  return panel.querySelector('.legit-body');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
