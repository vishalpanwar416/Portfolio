// Alert gateway: every app and job sends its alerts here; this decides which
// WhatsApp group each one goes to (routing rules), formats it, logs it, and
// queues it. The WhatsApp bridge only listens on the laptop, so nothing here
// sends directly: messages wait in the server-only vp_outbox collection with
// their group, and the laptop agent (scripts/laptop-agent.mjs, every 2
// minutes) delivers them. While the laptop is off they wait, and arrive later
// with their time.
//
// Sending (any app or job):
//   POST { source, kind, title, lines | message, url }
//     Authorization: Bearer vpk_<id>_<secret>   a sender key, made on the
//     Alerts page; the key decides `source` (a body source of "<key's
//     source>:<part>" narrows it, e.g. media-man:sanero). MONITOR_SECRET or the owner's
//     sign-in also work, with `source` from the body.
//     kind: critical | resolved | digest | lead | jobs | test | info
//
// Senders that had to skip the gateway (it was unreachable) and sent
// straight to WhatsApp report it afterwards, so History stays complete:
//   POST { record: true, source, kind, title, lines, chatId, sentAt }
//   → logged as "sent-direct", never queued or resent.
//
// Laptop agent (MONITOR_SECRET):
//   GET                       messages waiting, oldest first, with their chatId
//                             (also returned by POST /api/admin/laptop, which
//                             is how the agent normally gets them)
//   POST { ack: [ids] }       these were delivered (+ discard: true = dropped)
//   POST { groups: [...] }    the WhatsApp groups the bridge can send to
//
// Owner (Alerts page):
//   GET ?history=1            every alert of the last 120 days, newest first
//   GET ?keys=1               sender keys (never the secrets)
//   POST { action: 'createKey', source, label } → the key, shown once
//   POST { action: 'revokeKey', id }
// Routing rules live in vp_sites/alert_routes, edited on the Alerts page:
//   { defaultChat, rules: [{ source, kind, chatId }], quiet: { enabled, start, end } }
//   — first matching rule wins.
// Before queuing: the same alert from the same sender within 10 minutes is
// merged (logged, not resent); during quiet hours anything but critical is
// held until they end; and while WhatsApp is stalled (the laptop, the only
// WhatsApp sender, offline 10+ minutes, or a message waiting 10+ minutes
// because hermes is down) a critical alert also goes as a phone push
// (NTFY_TOPIC) and by email (RESEND_API_KEY + ALERT_EMAIL_TO), whichever are set.
const crypto = require('node:crypto');
const { requireOwnerOrMonitor } = require('../_auth');
const { listDocs, mergeDocs, deleteDoc, writeSite, getSite, getSecret, putSecret, getDoc } = require('../_firestore');
// Loaded when an alert is actually pushed: web-push is the slowest module here
// to load, and the laptop agent's two-minute report comes through this file.
const sendPush = (...args) => require('./push').sendPush(...args);

const OUTBOX = 'vp_outbox';
const MAX_WAITING = 200;
// Permanent record of every alert (the outbox forgets a message once sent).
const LOG = 'vp_alert_log';
const KEEP_MS = 120 * 86400e3;
// "Admin Updates": where everything went before routing rules existed.
const FALLBACK_CHAT = '120363411809952493@g.us';
const CHAT_RE = /^[0-9]{6,30}@(g\.us|s\.whatsapp\.net)$/;
const SOURCE_RE = /^[a-z0-9][a-z0-9:_.-]{0,59}$/;

/** critical | resolved | digest | lead | jobs | test | info — given by the caller, else guessed from the title. */
const KINDS = ['critical', 'resolved', 'digest', 'lead', 'jobs', 'test', 'info'];
// These also go to the admin's browser push (the bell); the rest only to WhatsApp and History.
const PUSH_KINDS = ['critical', 'resolved', 'lead'];
function classify(title, kind) {
  if (KINDS.includes(kind)) return kind;
  const t = String(title);
  if (/critical|is down/i.test(t)) return 'critical';
  if (/resolved|back up/i.test(t)) return 'resolved';
  if (/morning check/i.test(t)) return 'digest';
  if (/test/i.test(t)) return 'test';
  return 'info';
}

/** The first host name mentioned, so history can be filtered by site. */
const siteOf = (text) => (String(text).match(/\b((?:[a-z0-9-]+\.)+(?:in|com|app|ai|ae|ca|tv|io|dev|co|net|org))\b/i) || [])[1]?.toLowerCase() || '';

// Every WhatsApp alert has the same shape as Media-man's post reports:
//   <icon> *<headline>*      what happened, in plain words
//   <detail lines>           which site / who / why, one fact per line
//   <link>                   where to act
const ICONS = { critical: '🔴', resolved: '✅', digest: '☀️', lead: '📩', jobs: '💼', test: '🧪', info: 'ℹ️' };

// ── routing ────────────────────────────────────────────

let routeCache = { at: 0, value: null };
async function routes() {
  if (routeCache.value && Date.now() - routeCache.at < 60e3) return routeCache.value;
  let doc = null;
  try { doc = await getSite('alert_routes'); } catch { doc = null; }
  routeCache = { at: Date.now(), value: doc || {} };
  return routeCache.value;
}

/** `source` matches a rule's source exactly, or by prefix when the rule ends in "*". */
const sourceMatches = (rule, source) => !rule.source || rule.source === '*'
  || (rule.source.endsWith('*') ? source.startsWith(rule.source.slice(0, -1)) : rule.source === source);

async function routeFor(source, kind) {
  const r = await routes();
  const find = (src) => (r.rules || []).find((x) => x && CHAT_RE.test(x.chatId || '') && sourceMatches(x, src) && (!x.kind || x.kind === kind));
  // The monitor's alert about a job (monitor:<area>) goes where that job's own
  // reports go (hermes:<area>) unless a rule says otherwise, so one job's news
  // doesn't land in two groups.
  const area = (source.match(/^monitor:([a-z0-9_-]+)$/) || [])[1];
  const rule = find(source) || (area ? find(`hermes:${area}`) : null);
  return rule?.chatId || (CHAT_RE.test(r.defaultChat || '') ? r.defaultChat : FALLBACK_CHAT);
}

// ── merge, quiet hours, email ──────────────────────────

const RECENT = 'vp_alert_recent';
const MERGE_MS = 10 * 60e3;
const IST_MS = 5.5 * 3600e3;

/** Same sender, headline and details within 10 minutes → true (and remember this one). */
async function seenRecently(source, head, body, at) {
  const id = crypto.createHash('sha1').update(`${source}|${head}|${body}`).digest('hex').slice(0, 32);
  const prev = await getDoc(RECENT, id).catch(() => null);
  if (prev && at - (prev.at || 0) < MERGE_MS) return true;
  await mergeDocs(RECENT, [{ id, data: { at } }]).catch(() => {});
  // Now and then, forget entries older than a day.
  if (Math.random() < 0.05) {
    listDocs(RECENT).then((d) => Promise.all(Object.entries(d).filter(([, v]) => at - (v.at || 0) > 86400e3).slice(0, 100).map(([k]) => deleteDoc(RECENT, k)))).catch(() => {});
  }
  return false;
}

/** "HH:MM" → minutes after midnight, IST. */
const minutes = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** When quiet hours are on and `at` falls inside them, the time they end; else 0. */
function quietUntil(quiet, at) {
  if (!quiet?.enabled) return 0;
  const start = minutes(quiet.start); const end = minutes(quiet.end);
  if (start === null || end === null || start === end) return 0;
  const ist = new Date(at + IST_MS);
  const now = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const inside = start < end ? now >= start && now < end : now >= start || now < end;
  if (!inside) return 0;
  const minsLeft = ((end - now) + 1440) % 1440 || 1440;
  return at + minsLeft * 60e3 - ist.getUTCSeconds() * 1000;
}

/**
 * WhatsApp is stalled when the laptop (the only sender) hasn't reported for 10+
 * minutes, or a message due for delivery has waited 10+ minutes (hermes or its
 * bridge is down while the laptop is on).
 */
async function whatsappStalled() {
  const laptop = await getSite('laptop').catch(() => null);
  if (!laptop?.at || Date.now() - Date.parse(laptop.at) >= 10 * 60e3) return 'the laptop that sends WhatsApp alerts is offline';
  const oldest = (await waiting().catch(() => []))[0];
  if (oldest && Date.now() - oldest.at >= 10 * 60e3) return 'WhatsApp delivery is stuck (hermes or its bridge is down)';
  return '';
}

/** Phone push (ntfy, NTFY_TOPIC) and email (Resend) for a critical alert while WhatsApp is stalled. Best-effort. */
async function outsideWhatsApp(head, body, url) {
  const topic = process.env.NTFY_TOPIC;
  const canEmail = process.env.RESEND_API_KEY && process.env.ALERT_EMAIL_TO;
  if (!topic && !canEmail) return null;
  const why = await whatsappStalled();
  if (!why) return null; // WhatsApp will get it
  const out = {};
  if (topic) {
    const r = await fetch('https://ntfy.sh/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic, title: head, message: `${body}\n\n(Pushed because ${why}.)`.trim(), priority: 5, tags: ['rotating_light'], click: url || 'https://admin.vishalpanwar.in/#/alerts' }),
      signal: AbortSignal.timeout(10000),
    }).catch((e) => ({ ok: false, status: e.message }));
    Object.assign(out, r.ok ? { pushedAt: Date.now() } : { pushError: String(r.status).slice(0, 120) });
  }
  if (canEmail) Object.assign(out, await emailAlert(head, body, url, why));
  return out;
}

async function emailAlert(head, body, url, why) {
  const key = process.env.RESEND_API_KEY; const to = process.env.ALERT_EMAIL_TO;
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.ALERT_EMAIL_FROM || 'Alerts <onboarding@resend.dev>', to: to.split(',').map((x) => x.trim()),
      subject: `🔴 ${head}`,
      html: `<div style="font:15px/1.5 -apple-system,Segoe UI,sans-serif"><h2 style="margin:0 0 8px">${esc(head)}</h2><p style="white-space:pre-line;margin:0 0 12px">${esc(body)}</p>${url ? `<a href="${esc(url)}">Open the Alerts page</a>` : ''}<p style="color:#888;font-size:12px">Sent by email because ${esc(why)}.</p></div>`,
    }),
  }).catch((e) => ({ ok: false, status: e.message }));
  return r.ok ? { emailedAt: Date.now() } : { emailError: String(r.status).slice(0, 120) };
}

/**
 * Queue a WhatsApp message through the gateway. Never throws: an alert must
 * not break its caller. `lines` (array) or `message` (text) carry the details.
 */
async function sendNotification({ title, message, lines, url, kind, icon, source = 'admin', pushOnly = false }) {
  const id = `${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
  const severity = classify(title, kind);
  const head = String(title || 'Alert').slice(0, 120).trim();
  const body = Array.isArray(lines) ? lines.map((l) => String(l)).filter(Boolean).join('\n') : String(message || '');
  const mark = icon || (/^\p{Extended_Pictographic}/u.test(head) ? '' : ICONS[severity] || '');
  const text = [`${mark ? `${mark} ` : ''}*${head}*`, body.trim().slice(0, 3000), url].filter(Boolean).join('\n');
  const at = Date.now();
  const src = SOURCE_RE.test(source) ? source : 'admin';
  try {
    const chatId = await routeFor(src, severity);
    const entry = { title: head, message: body.slice(0, 3000), url: url || '', severity, site: siteOf(`${head} ${body}`), source: src, chatId, at };
    if (severity !== 'test' && await seenRecently(src, head, body, at)) {
      await mergeDocs(LOG, [{ id, data: { ...entry, status: 'merged' } }]).catch(() => {});
      return { merged: true, id };
    }
    // pushOnly (the laptop's "Hermes is down"): WhatsApp is the thing that's broken, so only push and log.
    if (pushOnly) {
      const p = await sendPush({ title: `${mark ? `${mark} ` : ''}${head}`, body: body.slice(0, 400), url: url || '/#/alerts', tag: `${src}:${head}`.slice(0, 64), urgent: severity === 'critical' });
      await mergeDocs(LOG, [{ id, data: { ...entry, chatId: '', status: 'pushed', ...(p?.sent ? { browserPushed: p.sent } : {}), ...(p?.paused ? { pushPaused: true } : {}) } }]).catch(() => {});
      return { pushed: p?.sent || 0, id };
    }
    const holdUntil = severity === 'critical' ? 0 : quietUntil((await routes()).quiet, at);
    await mergeDocs(OUTBOX, [{ id, data: { text, at, chatId, source: src, ...(holdUntil ? { holdUntil } : {}) } }]);
    const email = severity === 'critical' ? await outsideWhatsApp(head, body, url).catch(() => null) : null;
    // Browser push to every device that turned admin notifications on.
    const pushed = PUSH_KINDS.includes(severity) && !holdUntil
      ? await sendPush({ title: `${mark ? `${mark} ` : ''}${head}`, body: body.slice(0, 400), url: url || '/#/alerts', tag: `${src}:${head}`.slice(0, 64), urgent: severity === 'critical' })
      : null;
    // The history entry is best-effort: losing it must not lose the alert.
    await mergeDocs(LOG, [{ id, data: { ...entry, status: holdUntil ? 'held' : 'queued', ...(holdUntil ? { holdUntil } : {}), ...(email || {}), ...(pushed?.sent ? { browserPushed: pushed.sent } : {}), ...(pushed?.paused ? { pushPaused: true } : {}) } }]).catch(() => {});
    return { queued: id, chatId, ...(holdUntil ? { holdUntil } : {}), ...(email?.emailedAt ? { emailed: true } : {}), ...(email?.pushedAt ? { pushed: true } : {}) };
  } catch (e) {
    return { error: e.message };
  }
}

/** Log an alert a sender already delivered itself while the gateway was down. */
async function recordDirect(b, source) {
  const now = Date.now();
  const sentAt = Number(b.sentAt);
  const at = Number.isFinite(sentAt) && sentAt > now - 7 * 86400e3 && sentAt <= now + 60e3 ? sentAt : now;
  const head = String(b.title || 'Alert').slice(0, 120).trim();
  const body = Array.isArray(b.lines) ? b.lines.map(String).filter(Boolean).join('\n') : String(b.message || '');
  const id = `${at.toString(36)}${crypto.randomBytes(3).toString('hex')}`;
  await mergeDocs(LOG, [{ id, data: {
    title: head, message: body.slice(0, 3000), url: b.url || '', severity: classify(head, b.kind),
    site: siteOf(`${head} ${body}`), source, chatId: CHAT_RE.test(b.chatId || '') ? b.chatId : '', at,
    status: 'sent-direct', deliveredAt: at, recordedAt: now,
  } }]);
  return { recorded: id };
}

// ── sender keys ────────────────────────────────────────

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/**
 * `vpk_<id>_<secret>` → { id, source } when valid, null when the key is
 * unknown or revoked. A failed lookup (Firestore hiccup) is tried once more and
 * then throws, so the caller answers 503 and the sender retries, instead of a
 * 401 that the senders treat as final.
 */
async function senderFromKey(bearer) {
  const m = /^vpk_([a-z0-9]{8})_([A-Za-z0-9_-]{24,})$/.exec(bearer || '');
  if (!m) return null;
  const id = `alertkey-${m[1]}`;
  const k = await getSecret(id).catch(() => new Promise((r) => setTimeout(r, 400)).then(() => getSecret(id)));
  if (!k || k.revoked || k.hash !== sha(m[2])) return null;
  putSecret(id, { ...k, lastUsedAt: Date.now() }).catch(() => {});
  return { id: m[1], source: k.source };
}

async function listKeys() {
  const docs = await listDocs('vp_secrets');
  return Object.entries(docs).filter(([id]) => id.startsWith('alertkey-'))
    .map(([id, k]) => ({ id: id.slice(9), source: k.source, label: k.label || '', createdAt: k.createdAt || null, lastUsedAt: k.lastUsedAt || null, revoked: !!k.revoked }))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

// ── reads ──────────────────────────────────────────────

async function history() {
  const docs = await listDocs(LOG);
  const cutoff = Date.now() - KEEP_MS;
  const all = Object.entries(docs).map(([id, d]) => ({ id, ...d }));
  // Trim entries past the keep window, a few per call.
  for (const old of all.filter((d) => (d.at || 0) < cutoff).slice(0, 50)) await deleteDoc(LOG, old.id).catch(() => {});
  // An ack for a message queued before the log existed leaves a stub without a title: skip it.
  return all.filter((d) => d.title && (d.at || 0) >= cutoff).sort((a, b) => b.at - a.at);
}

async function waiting() {
  const docs = await listDocs(OUTBOX);
  const now = Date.now();
  // Held for quiet hours: not due yet.
  return Object.entries(docs).filter(([, d]) => !d.holdUntil || d.holdUntil <= now)
    .map(([id, d]) => ({ id, text: d.text, at: d.at, chatId: d.chatId || FALLBACK_CHAT, ...(d.holdUntil ? { holdUntil: d.holdUntil } : {}) })).sort((a, b) => a.at - b.at);
}

/** What the laptop should deliver now, oldest first, trimmed to MAX_WAITING. */
async function waitingForLaptop() {
  const items = await waiting();
  // A laptop off for weeks shouldn't come back to hundreds of messages.
  for (const old of items.slice(0, Math.max(0, items.length - MAX_WAITING))) await deleteDoc(OUTBOX, old.id);
  return { items: items.slice(-MAX_WAITING), gateway: true };
}

// ── handler ────────────────────────────────────────────

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  // A sender key can only send.
  if (bearer.startsWith('vpk_')) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'sender keys can only POST alerts' });
    let sender;
    try { sender = await senderFromKey(bearer); } catch (e) {
      console.error('[notify] sender key lookup failed:', e.message);
      return res.status(503).json({ error: 'could not check the sender key right now, retry' });
    }
    if (!sender) return res.status(401).json({ error: 'unknown or revoked sender key' });
    const b = req.body || {};
    // A key may narrow its source (media-man → media-man:sanero) but never change it.
    const sub = typeof b.source === 'string' ? b.source.trim().toLowerCase() : '';
    const source = sub.startsWith(`${sender.source}:`) && SOURCE_RE.test(sub) ? sub : sender.source;
    if (b.record === true) {
      try { return res.status(200).json(await recordDirect(b, source)); } catch (e) { return res.status(502).json({ error: e.message }); }
    }
    const icon = typeof b.icon === 'string' && b.icon.length <= 4 ? b.icon : undefined;
    const r = await sendNotification({ title: b.title, message: b.message, lines: b.lines, url: b.url, kind: b.kind, icon, source });
    return r.error ? res.status(502).json(r) : res.status(200).json(r);
  }

  const who = await requireOwnerOrMonitor(req, res);
  if (!who) return;
  try {
    if (req.method === 'GET' && req.query?.history === '1') {
      return res.status(200).json({ items: await history(), keepDays: KEEP_MS / 86400e3 });
    }
    if (req.method === 'GET' && req.query?.keys === '1') {
      if (who !== 'owner') return res.status(403).json({ error: 'owner only' });
      return res.status(200).json({ keys: await listKeys() });
    }
    if (req.method === 'GET') {
      return res.status(200).json(await waitingForLaptop());
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
    const body = req.body || {};

    if (Array.isArray(body.ack)) {
      if (who !== 'monitor') return res.status(403).json({ error: 'agent only' });
      const ids = body.ack.map(String).filter((id) => /^[a-z0-9]{6,40}$/.test(id)).slice(0, 100);
      await Promise.all(ids.map((id) => deleteDoc(OUTBOX, id)));
      if (ids.length && !body.discard) await writeSite('whatsapp', { kind: 'whatsapp', deliveredAt: Date.now(), delivered: ids.length });
      const now = Date.now();
      if (ids.length) {
        await mergeDocs(LOG, ids.map((id) => ({ id, data: body.discard ? { status: 'discarded', discardedAt: now } : { status: 'delivered', deliveredAt: now } }))).catch(() => {});
      }
      return res.status(200).json({ removed: ids.length, discarded: !!body.discard });
    }

    if (Array.isArray(body.groups)) {
      if (who !== 'monitor') return res.status(403).json({ error: 'agent only' });
      const groups = body.groups.filter((g) => g && CHAT_RE.test(g.id || '')).slice(0, 100)
        .map((g) => ({ id: g.id, name: String(g.name || g.id).slice(0, 100) }));
      await writeSite('whatsapp_groups', { kind: 'whatsapp_groups', groups, at: Date.now() });
      return res.status(200).json({ saved: groups.length });
    }

    if (body.record === true) {
      const src = typeof body.source === 'string' && SOURCE_RE.test(body.source) ? body.source : 'monitor';
      return res.status(200).json(await recordDirect(body, src));
    }

    if (body.action === 'createKey' || body.action === 'revokeKey') {
      if (who !== 'owner') return res.status(403).json({ error: 'owner only' });
      if (body.action === 'revokeKey') {
        const id = String(body.id || '');
        const k = /^[a-z0-9]{8}$/.test(id) ? await getSecret(`alertkey-${id}`) : null;
        if (!k) return res.status(404).json({ error: 'no such key' });
        await putSecret(`alertkey-${id}`, { ...k, revoked: true, revokedAt: Date.now() });
        return res.status(200).json({ revoked: id });
      }
      const source = String(body.source || '').trim().toLowerCase();
      if (!SOURCE_RE.test(source)) return res.status(400).json({ error: 'source: lowercase letters, numbers and - _ . : (e.g. media-man or hermes:social)' });
      const id = crypto.randomBytes(6).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').padEnd(8, '0').slice(0, 8);
      const secret = crypto.randomBytes(24).toString('base64url');
      await putSecret(`alertkey-${id}`, { source, label: String(body.label || '').slice(0, 80), hash: sha(secret), createdAt: Date.now(), revoked: false });
      return res.status(200).json({ id, source, key: `vpk_${id}_${secret}` });
    }

    const { title = 'Admin test', message, lines, url, kind, icon, source, pushOnly } = body;
    const r = await sendNotification({
      title, message: message ?? (lines ? undefined : 'Test message: alerts will look like this.'), lines, url,
      kind: typeof kind === 'string' ? kind : undefined, icon: typeof icon === 'string' ? icon.slice(0, 4) : undefined,
      source: typeof source === 'string' ? source : (who === 'owner' ? 'admin' : 'monitor'),
      pushOnly: pushOnly === true,
    });
    return r.error ? res.status(502).json(r) : res.status(200).json(r);
  } catch (e) {
    return res.status(e.status || 502).json({ error: e.message });
  }
};
module.exports.sendNotification = sendNotification;
module.exports.waitingForLaptop = waitingForLaptop;
module.exports.routeFor = routeFor;
module.exports.sourceMatches = sourceMatches;
module.exports.quietUntil = quietUntil;
