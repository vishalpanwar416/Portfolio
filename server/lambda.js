// The admin API as an AWS Lambda function behind a Function URL.
//
// Same handlers and dispatcher as Vercel (api/admin) and server/admin-api.js;
// this only translates a Function URL event (payload format 2.0) into the
// req/res the handlers use, and the result back. Build and deploy with
// server/deploy-lambda.sh. The same function also runs the uptime monitor every
// 10 minutes (server/monitor-job.js).
const dispatch = require('../api/admin/[route].js');
const { parseBody } = require('./admin-api.js');

const reply = (statusCode, body, headers = {}) => ({
  statusCode,
  headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  body: JSON.stringify(body),
});

exports.handler = async (event) => {
  // The monitor's schedule. Function URL requests always carry requestContext,
  // so nobody can start a run from the internet.
  if (event.vpJob === 'monitor' && !event.requestContext) return require('./monitor-job.js')({ apiBase: event.apiBase, state: event.state });

  const method = event.requestContext?.http?.method || 'GET';
  const path = event.rawPath || '/';

  if (path === '/' || path === '/healthz') return reply(200, { ok: true, service: 'vp-admin-api' });
  const m = /^\/api\/admin\/([a-z0-9-]+)\/?$/.exec(path);
  if (!m) return reply(404, { error: 'not found' });

  // Repeated keys become arrays, as on Vercel.
  const query = {};
  for (const [k, v] of new URLSearchParams(event.rawQueryString || '')) query[k] = k in query ? [].concat(query[k], v) : v;

  const req = { method, url: path, headers: event.headers || {}, query: { ...query, route: m[1] } };
  if (event.body && method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
    try { req.body = parseBody(raw, req.headers['content-type']); } catch { return reply(400, { error: 'invalid JSON body' }); }
  }

  // The response the handlers write to: status(), setHeader(), json(), send(), end().
  const out = { statusCode: 200, headers: {}, body: '' };
  const res = {
    headersSent: false,
    status(code) { out.statusCode = code; return res; },
    setHeader(name, value) { out.headers[String(name).toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value); return res; },
    getHeader(name) { return out.headers[String(name).toLowerCase()]; },
    json(body) {
      if (!out.headers['content-type']) out.headers['content-type'] = 'application/json; charset=utf-8';
      return res.end(JSON.stringify(body));
    },
    send(body) {
      if (body !== null && typeof body === 'object' && !Buffer.isBuffer(body)) return res.json(body);
      return res.end(body);
    },
    end(body) {
      if (Buffer.isBuffer(body)) { out.body = body.toString('base64'); out.isBase64Encoded = true; }
      else if (body !== undefined && body !== null) out.body = String(body);
      res.headersSent = true;
      return res;
    },
  };
  Object.defineProperty(res, 'statusCode', { get: () => out.statusCode, set: (v) => { out.statusCode = v; } });

  try {
    await dispatch(req, res);
  } catch (e) {
    console.error(`[admin-api] ${method} ${path}:`, e);
    return reply(500, { error: 'server error' });
  }
  return out;
};
