// /api/subscribe — Capture email into Turso subscribers table.
// Zero npm dependencies.

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'POST only' }) };
  }

  let body;
  try { body = JSON.parse(event.body || '{}'); }
  catch { return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON' }) }; }

  const email = (body.email || '').trim().toLowerCase();
  const source = body.source || 'tool_email_form';
  const slug = process.env.IDEA_SLUG || 'backburn';

  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { statusCode: 400, body: JSON.stringify({ error: 'Valid email required' }) };
  }

  const TURSO_DB_URL = process.env.TURSO_DB_URL;
  const TURSO_DB_TOKEN = process.env.TURSO_DB_TOKEN;
  if (!TURSO_DB_URL || !TURSO_DB_TOKEN) {
    return { statusCode: 500, body: JSON.stringify({ error: 'Database not configured' }) };
  }

  const httpUrl = TURSO_DB_URL.replace('libsql://', 'https://') + '/v2/pipeline';
  const nowIso = new Date().toISOString();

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
            stmt: {
              sql: `INSERT OR IGNORE INTO subscribers (email, source, idea_slug, created_at) VALUES (?,?,?,?)`,
              args: [
                { type: 'text', value: email },
                { type: 'text', value: source },
                { type: 'text', value: slug },
                { type: 'text', value: nowIso },
              ],
            },
          },
          { type: 'close' },
        ],
      }),
    });
    const json = await res.json();
    if (json?.results?.[0]?.type === 'error') {
      console.error('Turso error:', json.results[0].error);
      return { statusCode: 500, body: JSON.stringify({ error: 'Could not save email' }) };
    }
    return { statusCode: 200, body: JSON.stringify({ ok: true, email }) };
  } catch (err) {
    console.error('subscribe failed', err);
    return { statusCode: 500, body: JSON.stringify({ error: 'Internal error' }) };
  }
};
