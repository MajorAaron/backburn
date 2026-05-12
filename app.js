// Backburn — Wildfire Insurance Defense Dossier
// Client-side logic: analyze form, render dossier preview, capture email

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const form = $('#dossier-form');
const submitBtn = $('#submit-btn');
const btnLabel = submitBtn.querySelector('.btn-label');
const btnSpinner = submitBtn.querySelector('.btn-spinner');
const errorBanner = $('#error-banner');
const resultsSection = $('#results');
const emailForm = $('#email-form');
const emailStatus = $('#email-status');

let lastDossier = null;

function setLoading(loading) {
  submitBtn.disabled = loading;
  btnLabel.hidden = loading;
  btnSpinner.hidden = !loading;
}

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.hidden = false;
  setTimeout(() => { errorBanner.hidden = true; }, 8000);
}

function fmtTime() {
  const d = new Date();
  return d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorBanner.hidden = true;
  setLoading(true);

  const data = Object.fromEntries(new FormData(form).entries());

  try {
    if (typeof posthog !== 'undefined') {
      posthog.capture('dossier_requested', { zip: data.zip });
    }

    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Server returned ${res.status}: ${errBody.slice(0, 120)}`);
    }

    const dossier = await res.json();
    lastDossier = dossier;
    renderResults(data, dossier);
  } catch (err) {
    console.error(err);
    showError(`Couldn't generate the dossier right now: ${err.message}. Try again or email hello@majorsolutions.studio.`);
  } finally {
    setLoading(false);
  }
});

function renderResults(input, dossier) {
  $('#generated-time').textContent = fmtTime();
  $('#results-address').textContent = input.address;

  const score = dossier.risk_score ?? '—';
  $('#risk-score').textContent = score;
  $('#risk-category').textContent = dossier.risk_category || 'Risk score';

  const hazardsList = $('#hazards-list');
  hazardsList.innerHTML = '';
  (dossier.hazards || []).forEach(h => {
    const li = document.createElement('li');
    li.innerHTML = `<strong>${escapeHtml(h.title || '')}</strong>${escapeHtml(h.detail || '')}`;
    hazardsList.appendChild(li);
  });

  const mitList = $('#mitigations-list');
  mitList.innerHTML = '';
  (dossier.mitigations || []).forEach(m => {
    const li = document.createElement('li');
    const cost = m.cost_estimate ? ` <span class="mit-cost">${escapeHtml(m.cost_estimate)}</span>` : '';
    li.innerHTML = `<strong>${escapeHtml(m.action || '')}${cost}</strong>${escapeHtml(m.detail || '')}`;
    mitList.appendChild(li);
  });

  $('#premium-estimate').textContent = dossier.premium_estimate || 'Unknown';
  $('#fair-plan-eligibility').textContent = dossier.fair_plan_eligibility || 'Unknown';
  $('#negotiation-paragraph').textContent = dossier.negotiation_paragraph || '—';

  resultsSection.hidden = false;
  resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

  if (typeof posthog !== 'undefined') {
    posthog.capture('dossier_generated', { score, category: dossier.risk_category });
  }
}

emailForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  emailStatus.hidden = true;

  const email = $('#email').value.trim();
  if (!email || !email.includes('@')) {
    showEmailStatus('Please enter a valid email.', 'error');
    return;
  }

  try {
    const payload = {
      email,
      dossier_id: lastDossier?.dossier_id || null,
      source: 'tool_email_form',
    };
    const res = await fetch('/api/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('Subscribe failed');

    showEmailStatus("Got it — your full dossier will arrive within 5 minutes. Check your inbox.", 'success');
    emailForm.reset();

    if (typeof posthog !== 'undefined') {
      posthog.identify(email);
      posthog.capture('dossier_email_captured');
    }
  } catch (err) {
    showEmailStatus("Couldn't save your email right now. Try again in a moment.", 'error');
  }
});

function showEmailStatus(msg, kind) {
  emailStatus.textContent = msg;
  emailStatus.className = `email-status ${kind}`;
  emailStatus.hidden = false;
}

function escapeHtml(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
