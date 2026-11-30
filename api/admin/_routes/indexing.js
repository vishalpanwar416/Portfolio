// Gets vishalpanwar.in's pages into search engines and tracks whether they're
// indexed. POST (owner or MONITOR_SECRET; run by .github/workflows/indexing.yml
// after every production deploy and once a day):
//   1. reads https://vishalpanwar.in/sitemap.xml;
//   2. IndexNow (Bing, Yandex, Seznam, Naver…): submits URLs that are new or
//      whose <lastmod> changed since the last run (?all=1 sends every URL);
//   3. Google: resubmits the sitemap in Search Console (Google doesn't take
//      IndexNow, and its Indexing API is only for job and livestream pages);
//   4. Google URL Inspection: checks up to INSPECT_PER_RUN pages, the ones
//      checked longest ago first, and records verdict, coverage and last crawl;
//   5. saves it all to the `seo-indexing` doc in vp_sites and sends a `seo`
//      alert when a page newly gets indexed or drops out.
// GET (owner) returns the saved state.
//
// Google needs the GCP_SA_KEY service account added to the Search Console
// property: "Owner" to submit sitemaps, "Full" or "Restricted" is enough to
// inspect URLs. The IndexNow key is public by design and is served from
// public/<key>.txt.
const { requireOwner, requireOwnerOrMonitor } = require('../_auth');
const { serviceAccount, accessToken } = require('../_gcp');
const { getSite, writeSite } = require('../_firestore');
const { sendNotification } = require('./notify');

const SITE = 'https://vishalpanwar.in';
const HOST = 'vishalpanwar.in';
const SITEMAP = `${SITE}/sitemap.xml`;
const INDEXNOW_KEY = '05ab1742dc60ac729461cf55052f2a25';
const DOC = 'seo-indexing';
const INSPECT_PER_RUN = 25; // Google allows 2,000 inspections a day per property
const TIMEOUT_MS = 15000;

const sitemapUrls = (xml) => [...xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)].map((m) => ({
  url: (m[1].match(/<loc>\s*([^<\s]+)\s*<\/loc>/i) || [])[1],
  lastmod: (m[1].match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i) || [])[1] || '',
})).filter((u) => u.url && u.url.startsWith(SITE));

async function indexNow(urls) {
  if (!urls.length) return { sent: 0 };
  const r = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: HOST, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList: urls }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // 200 and 202 both mean accepted (202: key still being verified).
  if (r.status !== 200 && r.status !== 202) throw new Error(`IndexNow ${r.status}`);
  return { sent: urls.length, status: r.status };
}

/** The Search Console property that covers vishalpanwar.in, domain property first. */
async function findProperty(token) {
  const r = await fetch('https://www.googleapis.com/webmasters/v3/sites', { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Search Console ${r.status}`);
  const sites = ((await r.json()).siteEntry || []).filter((s) => s.permissionLevel !== 'siteUnverifiedUser');
  return sites.find((s) => s.siteUrl === `sc-domain:${HOST}`) || sites.find((s) => s.siteUrl === `${SITE}/`) || null;
}

async function submitSitemap(token, property) {
  const r = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(property.siteUrl)}/sitemaps/${encodeURIComponent(SITEMAP)}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (r.status === 403) throw new Error('make the service account an Owner of the Search Console property to submit sitemaps');
  if (!r.ok) throw new Error(`sitemap submit ${r.status}`);
}

async function inspect(token, property, url) {
  const r = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ inspectionUrl: url, siteUrl: property.siteUrl }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error?.message || `inspect ${r.status}`);
  const s = body.inspectionResult?.indexStatusResult || {};
  return { verdict: s.verdict || '', coverage: s.coverageState || '', lastCrawl: s.lastCrawlTime || '', canonical: s.googleCanonical || '' };
}

async function run({ all }) {
  const prev = (await getSite(DOC).catch(() => null)) || {};
  const before = Object.fromEntries((prev.urls || []).map((u) => [u.url, u]));
  const now = Date.now();
  const out = { kind: 'seo-indexing', updatedAt: now, errors: [] };

  const sm = await fetch(SITEMAP, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!sm.ok) throw new Error(`sitemap ${sm.status}`);
  const pages = sitemapUrls(await sm.text());
  const urls = pages.map((p) => ({ ...(before[p.url] || {}), url: p.url, lastmod: p.lastmod }));

  // 1. IndexNow: new or changed pages only.
  const changed = urls.filter((u) => all || !u.indexNowAt || u.indexNowLastmod !== u.lastmod);
  try {
    const r = await indexNow(changed.map((u) => u.url));
    for (const u of changed) Object.assign(u, { indexNowAt: now, indexNowLastmod: u.lastmod });
    out.indexNow = { ...r, at: now };
  } catch (e) { out.errors.push(`IndexNow: ${e.message}`); }

  // 2 + 3. Google.
  const indexedNow = [];
  const droppedNow = [];
  let sa = null;
  try { sa = serviceAccount(); } catch { sa = null; }
  if (!sa) out.errors.push('Google: GCP_SA_KEY missing on the server');
  else {
    try {
      const token = await accessToken(sa, 'https://www.googleapis.com/auth/webmasters');
      const property = await findProperty(token);
      if (!property) throw new Error(`add ${sa.client_email} as a user on the ${HOST} Search Console property`);
      out.property = property.siteUrl;
      try {
        await submitSitemap(token, property);
        out.sitemapSubmittedAt = now;
      } catch (e) { out.errors.push(`Google sitemap: ${e.message}`); out.sitemapSubmittedAt = prev.sitemapSubmittedAt || null; }

      const queue = [...urls].sort((a, b) => (a.inspectedAt || 0) - (b.inspectedAt || 0)).slice(0, INSPECT_PER_RUN);
      for (const u of queue) {
        try {
          const wasIndexed = u.verdict === 'PASS';
          Object.assign(u, await inspect(token, property, u.url), { inspectedAt: now });
          if (u.verdict === 'PASS' && !wasIndexed) indexedNow.push(u.url);
          if (u.verdict !== 'PASS' && wasIndexed) droppedNow.push(u.url);
        } catch (e) { out.errors.push(`inspect ${u.url}: ${e.message}`); break; }
      }
    } catch (e) { out.errors.push(`Google: ${e.message}`); }
  }

  out.urls = urls;
  out.indexed = urls.filter((u) => u.verdict === 'PASS').length;
  out.total = urls.length;
  await writeSite(DOC, out);

  if (indexedNow.length || droppedNow.length) {
    await sendNotification({
      source: 'seo',
      kind: droppedNow.length ? 'deindexed' : 'indexed',
      title: `Google index: ${out.indexed}/${out.total} pages of ${HOST}`,
      message: [
        indexedNow.length ? `Now indexed:\n${indexedNow.map((u) => `• ${u.replace(SITE, '') || '/'}`).join('\n')}` : '',
        droppedNow.length ? `Dropped out:\n${droppedNow.map((u) => `• ${u.replace(SITE, '') || '/'}`).join('\n')}` : '',
      ].filter(Boolean).join('\n\n'),
      url: 'https://search.google.com/search-console',
    }).catch(() => {});
  }
  return {
    total: out.total, indexed: out.indexed, indexNow: out.indexNow || null, sitemapSubmitted: out.sitemapSubmittedAt === now,
    newlyIndexed: indexedNow, dropped: droppedNow, errors: out.errors,
  };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') {
    if (!(await requireOwner(req, res))) return;
    return res.status(200).json((await getSite(DOC).catch(() => null)) || {});
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
  if (!(await requireOwnerOrMonitor(req, res))) return;
  try {
    res.status(200).json(await run({ all: req.query.all === '1' }));
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
};

module.exports.sitemapUrls = sitemapUrls;
