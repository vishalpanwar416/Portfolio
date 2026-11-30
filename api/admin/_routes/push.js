// Browser push for the admin: each device that turns notifications on (the
// bell in the admin header) stores its Web Push subscription here, and the
// alert gateway (notify.js) pushes alerts to every one of them. Works with the
// tab closed; on iPhone only from the admin added to the home screen.
//
// Owner:
//   GET                          { publicKey, devices }
//   POST { subscribe, label }    save this device's PushSubscription
//   POST { unsubscribe }         forget a device (its endpoint)
//   POST { test: true }          push a test to every device
// Keys: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT on Vercel.
// Paused from the admin sidebar: vp_sites/push_settings { paused: true } stops
// every push (all devices) until switched back on; WhatsApp and ntfy carry on.
const crypto = require('node:crypto');
const webpush = require('web-push');
const { requireOwnerOrMonitor } = require('../_auth');
const { listDocs, mergeDocs, deleteDoc, getSite } = require('../_firestore');

const SUBS = 'vp_push_subs';
const idOf = (endpoint) => crypto.createHash('sha256').update(String(endpoint)).digest('hex').slice(0, 24);
const configured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

/**
 * Push { title, body, url, tag, urgent } to every subscribed device. Never
 * throws. Devices the push service says are gone (404/410) are forgotten.
 */
async function sendPush({ title, body = '', url = '/#/alerts', tag, urgent = false }) {
  if (!configured()) return { skipped: 'push not configured' };
  try {
    // The sidebar's "Browser notifications" switch (vp_sites/push_settings).
    if ((await getSite('push_settings').catch(() => null))?.paused) return { paused: true, sent: 0 };
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://admin.vishalpanwar.in', process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
    const subs = Object.entries(await listDocs(SUBS));
    if (!subs.length) return { sent: 0 };
    const payload = JSON.stringify({ title: String(title).slice(0, 120), body: String(body).slice(0, 400), url, tag, urgent });
    let sent = 0;
    await Promise.all(subs.map(async ([id, d]) => {
      try {
        await webpush.sendNotification(d.sub, payload, { TTL: 24 * 3600, urgency: urgent ? 'high' : 'normal' });
        sent += 1;
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) await deleteDoc(SUBS, id).catch(() => {});
      }
    }));
    return { sent, devices: subs.length };
  } catch (e) {
    return { error: e.message };
  }
}

async function handler(req, res) {
  const who = await requireOwnerOrMonitor(req, res);
  if (!who) return;
  if (who !== 'owner') return res.status(403).json({ error: 'owner only' });
  if (!configured()) return res.status(503).json({ error: 'push not configured: add VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY on Vercel' });
  if (req.method === 'GET') {
    const subs = await listDocs(SUBS).catch(() => ({}));
    return res.status(200).json({ publicKey: process.env.VAPID_PUBLIC_KEY, devices: Object.keys(subs).length });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
  const body = req.body || {};
  if (body.subscribe) {
    const sub = body.subscribe;
    if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) return res.status(400).json({ error: 'not a push subscription' });
    await mergeDocs(SUBS, [{ id: idOf(sub.endpoint), data: { sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, label: String(body.label || '').slice(0, 80), at: Date.now() } }]);
    return res.status(200).json({ saved: true });
  }
  if (body.unsubscribe) {
    await deleteDoc(SUBS, idOf(body.unsubscribe)).catch(() => {});
    return res.status(200).json({ removed: true });
  }
  if (body.test) {
    return res.status(200).json(await sendPush({ title: 'Test notification', body: 'Admin notifications work on this device.', tag: 'test' }));
  }
  return res.status(400).json({ error: 'subscribe, unsubscribe or test' });
}

module.exports = handler;
module.exports.sendPush = sendPush;
