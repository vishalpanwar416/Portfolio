// Service worker for admin.vishalpanwar.in: shows the alert gateway's pushes
// (vp-monitor/api/admin/_routes/push.js) as notifications, even with the admin closed,
// and opens the admin on a tap. Registered by the bell in the admin header.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let d = {}
  try { d = event.data ? event.data.json() : {} } catch { d = { title: 'Admin alert', body: event.data && event.data.text() } }
  event.waitUntil(self.registration.showNotification(d.title || 'Admin alert', {
    body: d.body || '',
    icon: '/admin-icon-192.png',
    badge: '/admin-icon-192.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    requireInteraction: !!d.urgent,
    data: { url: d.url || '/#/alerts' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/#/alerts', self.location.origin).href
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) {
        await w.focus()
        return w.navigate(url).catch(() => {})
      }
    }
    return self.clients.openWindow(url)
  })())
})
