// Renders the Legit analysis panel injected into Amazon product pages.

const PANEL_ID = 'legit-panel';

const VERDICT_CONFIG = {
  safe:    { color: '#16a34a', bg: '#f0fdf4', label: '✓ Looks Legit' },
  caution: { color: '#d97706', bg: '#fffbeb', label: '⚠ Use Caution' },
  avoid:   { color: '#dc2626', bg: '#fef2f2', label: '✗ Likely Deceptive' }
};

// Maps per-detector verdicts to green/yellow/red
const INDICATOR = {
  // same_factory
  likely_genuine:    { color: '#16a34a', dot: 'green', label: 'Looks Genuine' },
  suspicious:        { color: '#d97706', dot: 'yellow', label: 'Suspicious' },
  likely_generic:    { color: '#dc2626', dot: 'red', label: 'Likely Generic' },
  // price_manipulation
  fair_price:        { color: '#16a34a', dot: 'green', label: 'Fair Price' },
  likely_manipulated:{ color: '#dc2626', dot: 'red', label: 'Likely Inflated' },
  // image_forensics
  looks_accurate:    { color: '#16a34a', dot: 'green', label: 'Images Look Accurate' },
  likely_deceptive:  { color: '#dc2626', dot: 'red', label: 'Images May Deceive' },
  // size_deception
  accurate:          { color: '#16a34a', dot: 'green', label: 'Size Looks Accurate' },
  likely_misleading: { color: '#dc2626', dot: 'red', label: 'Size May Mislead' },
};

export function renderPanel() {
  const existing = document.getElementById(PANEL_ID);
  if (existing) return existing;

  const panel = document.createElement('div');
  panel.id = PANEL_ID;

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

  const anchor =
    document.querySelector('#desktop_buybox') ||
    document.querySelector('#buyBoxAccordion') ||
    document.querySelector('#productTitle');

  if (anchor?.parentNode) {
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
      <span>Analyzing listing…</span>
    </div>`;
}

export function showError(panel, message) {
  body(panel).innerHTML = `
    <div class="legit-error">⚠ ${escapeHtml(message)}</div>`;
}

export function updatePanel(panel, result, productData, cached) {
  const vc = VERDICT_CONFIG[result.overall_verdict] || VERDICT_CONFIG.caution;

  body(panel).innerHTML = `
    <div class="legit-verdict" style="background:${vc.bg}; color:${vc.color}">
      <strong>${vc.label}</strong>
      <p class="legit-summary">${escapeHtml(result.overall_summary)}</p>
      ${cached ? '<small class="legit-cached">Cached result</small>' : ''}
    </div>

    <div class="legit-checks">
      ${renderCheck('Same Factory', result.same_factory)}
      ${renderCheck('Price', result.price_manipulation)}
      ${renderCheck('Images', result.image_forensics)}
      ${renderCheck('Size', result.size_deception, result.size_deception?.dimensions_plain)}
    </div>

    <div class="legit-confidence">
      Confidence: <strong>${result.data_confidence}</strong>
    </div>
  `;
}

function renderCheck(title, data, extra) {
  if (!data) return '';
  const ind = INDICATOR[data.verdict] || INDICATOR.suspicious;

  const signalsList = data.signals?.length
    ? `<ul class="legit-signals">${data.signals.slice(0, 3).map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ul>`
    : '';

  const extraNote = extra
    ? `<p class="legit-dimensions">${escapeHtml(extra)}</p>`
    : '';

  return `
    <div class="legit-check">
      <div class="legit-check-header">
        <span class="legit-dot legit-dot--${ind.dot}"></span>
        <span class="legit-check-title">${escapeHtml(title)}</span>
        <span class="legit-check-verdict" style="color:${ind.color}">${ind.label}</span>
      </div>
      <p class="legit-check-summary">${escapeHtml(data.summary)}</p>
      ${signalsList}
      ${extraNote}
    </div>`;
}

function body(panel) {
  return panel.querySelector('.legit-body');
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
