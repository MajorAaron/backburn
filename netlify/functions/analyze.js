// /api/analyze — Generate wildfire defense dossier via Gemini, persist to Turso.
// Zero npm dependencies — uses fetch() and the Turso HTTP API.

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'POST only' }) };
  }

  let input;
  try {
    input = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON' }) };
  }

  const { address, zip, year_built, roof_material, siding_material, deck_material, tree_distance, defensible_space } = input;
  if (!address || !zip) {
    return { statusCode: 400, body: JSON.stringify({ error: 'address and zip are required' }) };
  }

  const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
  if (!GEMINI_API_KEY) {
    return { statusCode: 500, body: JSON.stringify({ error: 'GEMINI_API_KEY not configured' }) };
  }

  const prompt = buildPrompt({ address, zip, year_built, roof_material, siding_material, deck_material, tree_distance, defensible_space });

  let dossier;
  try {
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 2048,
            responseMimeType: 'application/json',
          },
        }),
      }
    );
    if (!resp.ok) {
      const errText = await resp.text();
      console.error('Gemini error:', resp.status, errText);
      return { statusCode: 502, body: JSON.stringify({ error: 'AI service unavailable. Try again in a moment.' }) };
    }
    const data = await resp.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    dossier = JSON.parse(raw);
  } catch (err) {
    console.error('Analyze failed:', err);
    return { statusCode: 502, body: JSON.stringify({ error: 'AI response could not be parsed' }) };
  }

  // Persist to Turso (non-blocking — log failure but still return dossier)
  const dossierId = await persistDossier({ input, dossier }).catch((e) => {
    console.error('Turso persist failed:', e);
    return null;
  });

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...dossier, dossier_id: dossierId }),
  };
};

function buildPrompt({ address, zip, year_built, roof_material, siding_material, deck_material, tree_distance, defensible_space }) {
  return `You are a Colorado wildfire mitigation analyst trained on NFPA 1144, IBHS Wildfire Prepared Home criteria, and the Colorado FAIR Plan eligibility rules. Generate an insurance-grade dossier preview for the following property. Be specific, cite real mitigations, and use the homeowner's exact home details.

PROPERTY:
- Address: ${address}
- ZIP: ${zip}
- Year built: ${year_built || 'unknown'}
- Roof: ${roof_material || 'unknown'}
- Siding: ${siding_material || 'unknown'}
- Deck: ${deck_material || 'unknown'}
- Closest tree to home: ${tree_distance || 'unknown'}
- Defensible space already done: ${defensible_space || 'unknown'}

RULES:
1. Risk score 0-100 (higher = more risk). Consider WUI zones typical of the ZIP, roof/siding flammability, and tree proximity.
2. Risk category: "Low", "Moderate", "Elevated", "High", or "Extreme".
3. Return EXACTLY 4 hazards, each with a short title (3-6 words) and a one-sentence detail.
4. Return EXACTLY 5 mitigations, ordered by priority. Each has an "action" (short imperative), "detail" (one sentence), and "cost_estimate" (a realistic $ range like "$200-$500" or "$2,500-$5,000" or "DIY").
5. premium_estimate: a realistic premium-reduction range like "5-12% with full mitigation" or "Unlikely to reduce without roof replacement". Be honest.
6. fair_plan_eligibility: one of "Likely qualifies", "Conditional - requires Zone 1 work", "Unlikely without major mitigation", or "Already meets baseline".
7. negotiation_paragraph: A first-person paragraph the homeowner could paste into a letter to their insurer. Reference SPECIFIC mitigations from the list above. 3-4 sentences.

OUTPUT JSON SCHEMA (return ONLY this JSON, no markdown fence):
{
  "risk_score": <integer 0-100>,
  "risk_category": "<string>",
  "hazards": [
    {"title": "<string>", "detail": "<string>"}
  ],
  "mitigations": [
    {"action": "<string>", "detail": "<string>", "cost_estimate": "<string>"}
  ],
  "premium_estimate": "<string>",
  "fair_plan_eligibility": "<string>",
  "negotiation_paragraph": "<string>"
}`;
}

async function persistDossier({ input, dossier }) {
  const TURSO_DB_URL = process.env.TURSO_DB_URL;
  const TURSO_DB_TOKEN = process.env.TURSO_DB_TOKEN;
  if (!TURSO_DB_URL || !TURSO_DB_TOKEN) return null;

  const httpUrl = TURSO_DB_URL.replace('libsql://', 'https://') + '/v2/pipeline';
  const nowIso = new Date().toISOString();

  const body = {
    requests: [
      {
        type: 'execute',
        stmt: {
          sql: `INSERT INTO backburn_dossiers
            (created_at, address, zip, year_built, roof_material, siding_material, deck_material, tree_distance, defensible_space,
             risk_score, risk_category, hazards_json, mitigations_json, premium_estimate, fair_plan_eligibility, negotiation_paragraph, full_analysis)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          args: [
            { type: 'text', value: nowIso },
            { type: 'text', value: input.address || '' },
            { type: 'text', value: input.zip || '' },
            input.year_built ? { type: 'integer', value: String(parseInt(input.year_built, 10)) } : { type: 'null' },
            { type: 'text', value: input.roof_material || '' },
            { type: 'text', value: input.siding_material || '' },
            { type: 'text', value: input.deck_material || '' },
            { type: 'text', value: input.tree_distance || '' },
            { type: 'text', value: input.defensible_space || '' },
            { type: 'integer', value: String(dossier.risk_score || 0) },
            { type: 'text', value: dossier.risk_category || '' },
            { type: 'text', value: JSON.stringify(dossier.hazards || []) },
            { type: 'text', value: JSON.stringify(dossier.mitigations || []) },
            { type: 'text', value: dossier.premium_estimate || '' },
            { type: 'text', value: dossier.fair_plan_eligibility || '' },
            { type: 'text', value: dossier.negotiation_paragraph || '' },
            { type: 'text', value: JSON.stringify(dossier) },
          ],
        },
      },
      { type: 'close' },
    ],
  };

  const res = await fetch(httpUrl, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${TURSO_DB_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  const lastId = json?.results?.[0]?.response?.result?.last_insert_rowid;
  return lastId ? String(lastId) : null;
}
