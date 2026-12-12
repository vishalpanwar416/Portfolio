// The admin API as a plain Node server, for running it outside Vercel or
// locally. In production it runs on AWS Lambda through server/lambda.js.
//
// On Vercel every /api/admin/<route> call is a function invocation, and the
// laptop agent (every 2 minutes) and the uptime monitor (every 10) made most
// of them: enough function CPU to pass the Hobby plan's limit and get every
// site on the account paused. This runs the same handlers (api/admin/_routes,
// through the same dispatcher) as one long-lived process, so those calls cost
// nothing on Vercel. The dashboard itself can stay on Vercel: both read and
// write the same Firestore documents.
//
//   node server/admin-api.js        PORT (default 3990), same env vars as Vercel
//
// It gives handlers the parts of Vercel's req/res they use: req.query,
// req.body (JSON parsed for application/json, a string otherwise) and
// res.status().json() / .send() / .end().
const http = require('node:http');
const dispatch = require('../api/admin/[route].js');

const PORT = Number(process.env.PORT) || 3990;
const MAX_BODY = 2 * 1024 * 1024; // the laptop snapshot with a backfill is well under this

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let chunks = [];
    req.on('data', (c) => {
      size += c.length;
      // Too large: stop keeping it, and answer once so the caller sees the 413.
      if (size > MAX_BODY) { if (chunks) { chunks = null; reject(Object.assign(new Error('body too large'), { status: 413 })); } return; }
      chunks.push(c);
    });
    req.on('end', () => { if (chunks) resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', reject);
  });
}

function parseBody(raw, contentType) {
  if (!raw) return undefined;
  const type = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (type === 'application/json') return JSON.parse(raw); // throws on bad JSON: answered with 400
  if (type === 'application/x-www-form-urlencoded') return Object.fromEntries(new URLSearchParams(raw));
  return raw;
}

function decorate(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => {
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
    return res;
  };
  res.send = (body) => {
    if (body !== null && typeof body === 'object' && !Buffer.isBuffer(body)) return res.json(body);
    res.end(body === undefined || body === null ? undefined : body);
    return res;
  };
  return res;
}

const server = http.createServer(async (req, res) => {
  decorate(res);
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return res.status(400).json({ error: 'bad url' }); }

  if (url.pathname === '/' || url.pathname === '/healthz') return res.status(200).json({ ok: true, service: 'vp-admin-api' });

  const m = /^\/api\/admin\/([a-z0-9-]+)\/?$/.exec(url.pathname);
  if (!m) return res.status(404).json({ error: 'not found' });

  try {
    // Repeated keys become arrays, as on Vercel.
    const query = {};
    for (const [k, v] of url.searchParams) query[k] = k in query ? [].concat(query[k], v) : v;
    req.query = { ...query, route: m[1] };
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      const raw = await readBody(req);
      try { req.body = parseBody(raw, req.headers['content-type']); } catch { return res.status(400).json({ error: 'invalid JSON body' }); }
    }
    await dispatch(req, res);
    if (!res.writableEnded) res.end();
  } catch (e) {
    if (!e.status) console.error(`[admin-api] ${req.method} ${url.pathname}:`, e);
    if (e.status === 413) res.setHeader('Connection', 'close');
    if (!res.headersSent) res.status(e.status || 500).json({ error: e.status ? String(e.message) : 'server error' });
    else res.end();
  }
});

// server/lambda.js reuses parseBody, so only listen when run directly.
if (require.main === module) {
  server.listen(PORT, () => console.log(`[admin-api] listening on :${PORT}`));
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}

module.exports = { parseBody };
