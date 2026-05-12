// /api/history — Return aggregate dossier stats (for trust-building on landing page).
// Returns total dossier count and average risk score. No PII.

exports.handler = async () => {
  const TURSO_DB_URL = process.env.TURSO_DB_URL;
  const TURSO_DB_TOKEN = process.env.TURSO_DB_TOKEN;
  if (!TURSO_DB_URL || !TURSO_DB_TOKEN) {
    return { statusCode: 200, body: JSON.stringify({ count: 0, avg_score: null }) };
  }

  const httpUrl = TURSO_DB_URL.replace('libsql://', 'https://') + '/v2/pipeline';
  try {
    const res = await fetch(httpUrl, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${TURSO_DB_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            type: 'execute',
            stmt: { sql: 'SELECT COUNT(*) as count, AVG(risk_score) as avg_score FROM backburn_dossiers' },
          },
          { type: 'close' },
        ],
      }),
    });
    const json = await res.json();
    const row = json?.results?.[0]?.response?.result?.rows?.[0] || [];
    const count = row[0]?.value ? parseInt(row[0].value, 10) : 0;
    const avg = row[1]?.value ? Math.round(parseFloat(row[1].value)) : null;
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count, avg_score: avg }),
    };
  } catch (err) {
    console.error('history failed', err);
    return { statusCode: 200, body: JSON.stringify({ count: 0, avg_score: null }) };
  }
};
