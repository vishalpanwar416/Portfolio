// The bell in the admin header: recent alerts with an unread count, and the
// switch that turns browser push on for this device (public/admin-sw.js shows
// them; vp-monitor/api/admin/_routes/push.js stores the device and the gateway pushes).
import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, BellOff, BellRing, Send, X } from 'lucide-react'
import { api, timeAgo } from './data'
import { Button, Glass, cx } from './ui'

const SEEN_KEY = 'vp_alerts_seen'
// The Test button only when running locally, not on the live admin.
const SHOW_TESTS = process.env.NODE_ENV !== 'production'
const SHOWN = 25
const REFRESH_MS = 120e3
const DOT = { critical: 'bg-red-500', resolved: 'bg-emerald-400', lead: 'bg-sky-400', digest: 'bg-zinc-400', jobs: 'bg-violet-400', test: 'bg-zinc-600', info: 'bg-zinc-500' }

const readSeen = () => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0 } catch { return 0 } }
const writeSeen = (t) => { try { localStorage.setItem(SEEN_KEY, String(t)) } catch { /* private mode */ } }

const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true

function keyBytes(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

const deviceLabel = () => {
  const ua = navigator.userAgent
  const os = /android/i.test(ua) ? 'Android' : isIos() ? 'iPhone' : /mac/i.test(ua) ? 'Mac' : /windows/i.test(ua) ? 'Windows' : /linux/i.test(ua) ? 'Linux' : 'Device'
  const br = /edg\//i.test(ua) ? 'Edge' : /chrome\//i.test(ua) ? 'Chrome' : /firefox\//i.test(ua) ? 'Firefox' : /safari\//i.test(ua) ? 'Safari' : 'browser'
  return `${os} · ${br}`
}

/** This device's push state: unsupported | ios-home | blocked | off | on. */
function usePush() {
  const [state, setState] = useState('off')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const synced = useRef(false)

  const refresh = useCallback(async () => {
    if (!pushSupported()) return setState(isIos() && !standalone() ? 'ios-home' : 'unsupported')
    if (Notification.permission === 'denied') return setState('blocked')
    const reg = await navigator.serviceWorker.getRegistration('/')
    const sub = reg && await reg.pushManager.getSubscription()
    setState(sub ? 'on' : 'off')
    // Keep the server's copy current (it forgets devices the push service drops).
    if (sub && !synced.current) {
      synced.current = true
      api('/api/admin/push', { method: 'POST', body: JSON.stringify({ subscribe: sub.toJSON(), label: deviceLabel() }) }).catch(() => {})
    }
  }, [])
  useEffect(() => { refresh().catch(() => {}) }, [refresh])

  const enable = async () => {
    setBusy(true); setNote('')
    try {
      const reg = await navigator.serviceWorker.register('/admin-sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      if (await Notification.requestPermission() !== 'granted') { setState('blocked'); return }
      const { publicKey } = await api('/api/admin/push')
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
      await api('/api/admin/push', { method: 'POST', body: JSON.stringify({ subscribe: sub.toJSON(), label: deviceLabel() }) })
      setState('on'); setNote('Notifications are on for this device.')
    } catch (e) {
      setNote(`Couldn't turn on: ${e.message}`)
    } finally { setBusy(false) }
  }
  const disable = async () => {
    setBusy(true); setNote('')
    try {
      const reg = await navigator.serviceWorker.getRegistration('/')
      const sub = reg && await reg.pushManager.getSubscription()
      if (sub) {
        await api('/api/admin/push', { method: 'POST', body: JSON.stringify({ unsubscribe: sub.endpoint }) }).catch(() => {})
        await sub.unsubscribe()
      }
      setState('off'); setNote('Notifications are off for this device.')
    } catch (e) { setNote(`Couldn't turn off: ${e.message}`) } finally { setBusy(false) }
  }
  const test = async () => {
    setBusy(true); setNote('')
    try {
      const r = await api('/api/admin/push', { method: 'POST', body: JSON.stringify({ test: true }) })
      setNote(`Test sent to ${r.sent} of ${r.devices ?? r.sent} device${(r.devices ?? r.sent) === 1 ? '' : 's'}.`)
    } catch (e) { setNote(`Test failed: ${e.message}`) } finally { setBusy(false) }
  }
  return { state, busy, note, enable, disable, test }
}

/**
 * Recent alerts from the gateway's history, refreshed every 2 minutes while the
 * tab is visible. Every alert fetched is a billed Firestore read, so ask only
 * for what's shown, and switching back to the tab reloads only a stale list.
 */
function useRecent() {
  const [items, setItems] = useState([])
  const loadedAt = useRef(0)
  const load = useCallback(async () => {
    if (document.visibilityState === 'hidden') return
    loadedAt.current = Date.now()
    try { const r = await api(`/api/admin/notify?history=1&limit=${SHOWN}`); setItems((r.items || []).slice(0, SHOWN)) } catch { /* keep the last list */ }
  }, [])
  useEffect(() => {
    load()
    const t = setInterval(load, REFRESH_MS)
    const back = () => { if (Date.now() - loadedAt.current >= REFRESH_MS) load() }
    document.addEventListener('visibilitychange', back)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back) }
  }, [load])
  return [items, load]
}

export default function NotificationBell({ go, paused = false }) {
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(readSeen)
  const [items, reload] = useRecent()
  const push = usePush()
  const box = useRef(null)

  const unread = items.filter((i) => i.at > seen).length
  const latest = items[0]?.at || 0

  useEffect(() => {
    if (!open) return undefined
    if (latest > seen) { writeSeen(latest); setSeen(latest) }
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open, latest, seen])

  const hint = {
    unsupported: "This browser can't show push notifications.",
    'ios-home': 'On iPhone: Share → Add to Home Screen, open the admin from there, then turn notifications on.',
    blocked: 'Notifications are blocked for this site. Allow them in the browser\'s site settings, then reload.',
  }[push.state]

  return (
    <div ref={box} className="relative">
      <Button variant="glass" onClick={() => { setOpen((o) => !o); if (!open) reload() }} aria-label={unread ? `${unread} new notifications` : 'Notifications'} className="relative">
        {paused ? <BellOff size={14} /> : push.state === 'on' ? <BellRing size={14} /> : <Bell size={14} />}
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">{unread > 9 ? '9+' : unread}</span>
        )}
      </Button>
      {open && (
        <div className="fixed inset-x-3 top-16 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96">
          <Glass className="overflow-hidden bg-zinc-950/90">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5">
              <span className="text-sm font-medium text-white">Notifications</span>
              <button onClick={() => setOpen(false)} className="text-zinc-500 hover:text-white" aria-label="Close"><X size={16} /></button>
            </div>
            <div className="border-b border-white/[0.06] px-4 py-3 text-xs text-zinc-400">
              {push.state === 'on' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex-1 text-emerald-300">Push is on for this device.</span>
                  {SHOW_TESTS && <Button variant="glass" onClick={push.test} disabled={push.busy}><Send size={12} /> Test</Button>}
                  <Button onClick={push.disable} disabled={push.busy}><BellOff size={12} /> Turn off</Button>
                </div>
              ) : push.state === 'off' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex-1">Get critical alerts, new leads and recoveries as notifications here, even with the admin closed.</span>
                  <Button variant="primary" onClick={push.enable} disabled={push.busy}><BellRing size={12} /> Turn on</Button>
                </div>
              ) : <span className="text-amber-300/90">{hint}</span>}
              {paused && <div className="mt-2 text-amber-300/90">Paused on all devices. Switch Notifications back on in the sidebar.</div>}
              {push.note && <div className="mt-2 text-zinc-500">{push.note}</div>}
            </div>
            <ul className="max-h-[60vh] overflow-y-auto">
              {items.length === 0 && <li className="px-4 py-6 text-center text-xs text-zinc-500">No alerts yet.</li>}
              {items.map((i) => (
                <li key={i.id}>
                  <button
                    onClick={() => { setOpen(false); go('/alerts') }}
                    className={cx('flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-white/[0.04]', i.at > seen && 'bg-white/[0.03]')}
                  >
                    <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', DOT[i.severity] || 'bg-zinc-500')} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-zinc-100">{i.title}</span>
                      {i.message && <span className="block truncate text-xs text-zinc-500">{i.message.split('\n')[0]}</span>}
                      <span className="block text-[11px] text-zinc-600">{i.source ? `${i.source} · ` : ''}{timeAgo(i.at)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <button onClick={() => { setOpen(false); go('/alerts') }} className="block w-full border-t border-white/[0.06] px-4 py-2.5 text-center text-xs text-zinc-400 hover:text-white">
              Open Alerts
            </button>
          </Glass>
        </div>
      )}
    </div>
  )
}
