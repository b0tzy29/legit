import './popup.css';
import { getSettings, saveSettings, getCurrentProduct, getCachedAnalysis } from '../utils/storage.js';

const apiKeyInput = document.getElementById('apiKey');
const affiliateTagInput = document.getElementById('affiliateTag');
const enabledInput = document.getElementById('enabled');
const saveBtn = document.getElementById('save');
const testBtn = document.getElementById('test-key');
const statusEl = document.getElementById('status');

async function init() {
  const [settings] = await Promise.all([getSettings(), loadCurrentProduct()]);
  apiKeyInput.value = settings.apiKey || '';
  affiliateTagInput.value = settings.affiliateTag || '';
  enabledInput.checked = settings.enabled !== false;
}

// --- current page panel ---

const VERDICT_LABELS = { safe: '✓ Looks Legit', caution: '⚠ Use Caution', avoid: '✗ Avoid' };
const VERDICT_COLORS = { safe: '#16a34a', caution: '#d97706', avoid: '#dc2626' };

async function loadCurrentProduct() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url) return;

  const asin = extractAsin(tab.url);
  if (!asin) return;

  document.getElementById('current-page').style.display = 'block';

  const product = await getCurrentProduct();
  const titleEl = document.getElementById('current-title');
  if (product?.asin === asin && product.title) {
    titleEl.textContent = product.title;
  } else {
    titleEl.textContent = `ASIN ${asin}`;
  }

  const verdictEl = document.getElementById('current-verdict');
  const analysis = await getCachedAnalysis(asin);
  if (analysis) {
    verdictEl.textContent = VERDICT_LABELS[analysis.overall_verdict] || analysis.overall_verdict;
    verdictEl.style.color = VERDICT_COLORS[analysis.overall_verdict] || '#374151';
  } else {
    verdictEl.textContent = 'Analyzing…';
    verdictEl.style.color = '#6b7280';
  }
}

function extractAsin(url) {
  const m = url.match(/\/dp\/([A-Z0-9]{10})/);
  return m ? m[1] : null;
}

// --- settings save ---

saveBtn.addEventListener('click', async () => {
  const apiKey = apiKeyInput.value.trim();
  if (apiKey && !apiKey.startsWith('sk-ant-')) {
    showStatus('API key should start with sk-ant-', 'error');
    return;
  }

  await saveSettings({
    apiKey,
    affiliateTag: affiliateTagInput.value.trim(),
    enabled: enabledInput.checked
  });

  showStatus('Settings saved!', 'success');
});

// --- test key ---
// Makes the simplest possible API call (no output_config, no system prompt)
// so we can tell whether the key itself is bad vs. the full request format.
testBtn.addEventListener('click', async () => {
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) { showStatus('Enter a key first', 'error'); return; }

  testBtn.textContent = 'Testing…';
  testBtn.disabled = true;

  try {
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5',
        max_tokens: 10,
        messages: [{ role: 'user', content: 'Reply with the word OK.' }]
      })
    });

    const data = await resp.json();

    if (resp.ok) {
      showStatus('✓ Key is valid!', 'success');
    } else {
      // Show the raw API error so we can see exactly what's wrong
      const msg = data?.error?.message || resp.statusText;
      showStatus(`${resp.status}: ${msg}`, 'error');
    }
  } catch (err) {
    showStatus(`Network error: ${err.message}`, 'error');
  } finally {
    testBtn.textContent = 'Test Key';
    testBtn.disabled = false;
  }
});

function showStatus(msg, type) {
  statusEl.textContent = msg;
  statusEl.className = `status status-${type}`;
  setTimeout(() => { statusEl.textContent = ''; statusEl.className = 'status'; }, 4000);
}

init();
