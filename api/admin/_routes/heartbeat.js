// Heartbeats from every project's services. A backend, worker, cron job or
// frontend POSTs here on a timer; the dashboard shows who is still beating and
// the monitor messages you when one goes quiet.
//
//   POST /api/admin/heartbeat
//   { project, service, type, every, status, message, env, version, host, meta }
//
//   project  the dashboard project slug ("table-tap")
//   service  a name for this process ("api", "worker", "web")
//   type     backend | frontend | worker | job        (default backend)
//   every    seconds between beats                    (default 300)
//   status   ok | degraded                            (default ok)
//   meta     up to 8 small numbers/strings to show next to it (p95, queue…)
//
// Two ways in:
//   server   Authorization: Bearer <HEARTBEAT_SECRET>. Trusted: a missed beat
//            is an alert.
//   browser  no secret (it would be public anyway). Accepted only from a page
//            on one of the project's own domains, stored at most once every
//            few minutes, and never alerts: no visitors means no beats.
//            Sent as text/plain (navigator.sendBeacon) to skip the preflight.
//
// Stored as one `hb-<project>--<service>` doc in vp_sites, which the dashboard
// reads live. `hours` counts beats per hour for the last 72 hours.
// GET (owner or monitor) lists them with their age.
const crypto = require('node:crypto');
const { requireOwnerOrMonitor } = require('../_auth');
const { readSites, getSite, writeSite, alertLevel } = require('../_firestore');

const TYPES = ['backend', 'frontend', 'worker', 'job'];
const KEEP_HOURS = 72;
const BROWSER_MIN_GAP_MS = 4 * 60e3;
const DOMAINS_TTL_MS = 10 * 60e3;

const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const slug = (v, n = 60) => clip(v, n).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const heartbeatId = (project, service) => `hb-${project}--${service}`;

/** Quiet for this long = missed. Two and a half intervals, plus a minute for slow starts. */
const graceMs = (every) => (Number(every) || 300) * 2500 + 60e3;

function hasSecret(req) {
  const secret = process.env.HEARTBEAT_SECRET;
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return !!secret && bearer.length === secret.length && crypto.timingSafeEqual(Buffer.from(bearer), Buffer.from(secret));
}

// Per warm instance: a project's domains, and when each browser beat was last stored.
const domainCache = new Map();
const lastStored = new Map();

async function projectDomains(project) {
  const hit = domainCache.get(project);
  if (hit && Date.now() - hit.at < DOMAINS_TTL_MS) return hit.domains;
  const p = await getSite(`proj-${project}`);
  const domains = p && p.kind === 'project' && !p.deleted ? (p.domains || []).map((h) => String(h).split('/')[0].toLowerCase()) : null;
  if (domainCache.size > 500) domainCache.clear();
  domainCache.set(project, { domains, at: Date.now() });
  return domains;
}

function originHost(req) {
  try { return new URL(String(req.headers.origin || req.headers.referer || '')).hostname.toLowerCase(); } catch { return ''; }
}

function cleanMeta(meta) {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return {};
  const out = {};
  for (const [k, v] of Object.entries(meta).slice(0, 8)) {
    const key = clip(k, 30).replace(/[^\w .%-]/g, '');
    if (!key) continue;
    out[key] = typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : clip(v, 60);
  }
  return out;
}

async function beat(req, res) {
  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const project = slug(body.project);
  const service = slug(body.service);
  if (!project || !service) return res.status(400).json({ error: 'project and service are required' });

  const trusted = hasSecret(req);
  const id = heartbeatId(project, service);
  const now = Date.now();
  if (!trusted) {
    if (String(req.headers.authorization || '')) return res.status(401).json({ error: 'wrong secret' });
    const host = originHost(req);
    if (!host) return res.status(401).json({ error: 'send the secret, or call from a page on the project’s domain' });
    if (now - (lastStored.get(id) || 0) < BROWSER_MIN_GAP_MS) return res.status(200).json({ ok: true, stored: false });
    let domains;
    try { domains = await projectDomains(project); } catch (e) { return res.status(e.status || 502).json({ error: String(e.message || e) }); }
    if (!domains || !domains.includes(host)) return res.status(403).json({ error: `${host} is not a domain of ${project}` });
  }

  try {
    const prev = await getSite(id);
    if (!trusted) {
      if (prev && prev.source === 'server') return res.status(403).json({ error: 'this service reports with the secret' });
      if (lastStored.size > 2000) lastStored.clear();
      if (prev?.at && now - Date.parse(prev.at) < BROWSER_MIN_GAP_MS) {
        lastStored.set(id, Date.parse(prev.at));
        return res.status(200).json({ ok: true, stored: false });
      }
      lastStored.set(id, now);
    }
    const hour = Math.floor(now / 3600e3);
    const hours = {};
    for (const [h, n] of Object.entries(prev?.hours || {})) if (Number(h) > hour - KEEP_HOURS) hours[h] = Number(n) || 0;
    hours[hour] = (hours[hour] || 0) + 1;
    const every = Math.min(86400, Math.max(30, Math.round(Number(body.every) || prev?.every || 300)));
    await writeSite(id, {
      kind: 'heartbeat',
      project,
      service,
      name: clip(body.name, 60) || prev?.name || '',
      type: trusted ? (TYPES.includes(body.type) ? body.type : prev?.type || 'backend') : 'frontend',
      source: trusted ? 'server' : 'browser',
      every: trusted ? every : Math.max(300, every),
      status: body.status === 'degraded' ? 'degraded' : 'ok',
      message: clip(body.message, 200),
      env: clip(body.env, 20) || 'production',
      version: clip(body.version, 40),
      host: trusted ? clip(body.host, 80) : originHost(req),
      meta: trusted ? cleanMeta(body.meta) : {},
      at: new Date(now).toISOString(),
      firstAt: prev?.firstAt || new Date(now).toISOString(),
      beats: (Number(prev?.beats) || 0) + 1,
      muted: !!prev?.muted, // set from the dashboard: keep tracking, don't alert
      hours,
    });
    return res.status(200).json({ ok: true, stored: true });
  } catch (e) {
    return res.status(e.status || 502).json({ error: String(e.message || e) });
  }
}

/**
 * Heartbeat docs as a list with age and whether they've gone quiet.
 * `critical` follows the project's alert level, like its sites.
 */
function heartbeatsFrom(docs) {
  const now = Date.now();
  return Object.entries(docs || {})
    .filter(([id, d]) => id.startsWith('hb-') && d.kind === 'heartbeat' && d.at)
    .map(([id, d]) => {
      const p = docs[`proj-${d.project}`];
      const watched = d.source === 'server' && !d.muted && !(p && (p.status === 'decommissioned' || p.hidden || p.deleted || alertLevel(p) === 'off'));
      const ageMs = now - Date.parse(d.at);
      return {
        id, project: d.project, projectName: p?.name || d.project, service: d.service, type: d.type, source: d.source, env: d.env,
        every: d.every, status: d.status, message: d.message, at: d.at, ageMs,
        watched,
        silent: watched && ageMs > graceMs(d.every),
        critical: !!p && alertLevel(p) === 'critical' && d.env === 'production',
      };
    });
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method === 'POST') return beat(req, res);
  if (!(await requireOwnerOrMonitor(req, res))) return;
  let docs = null;
  try { docs = await readSites(); } catch { docs = null; }
  if (!docs) return res.status(503).json({ error: 'GCP_SA_KEY missing or cannot read Firestore' });
  res.status(200).json({ configured: !!process.env.HEARTBEAT_SECRET, heartbeats: heartbeatsFrom(docs) });
};
module.exports.heartbeatsFrom = heartbeatsFrom;
module.exports.graceMs = graceMs;
