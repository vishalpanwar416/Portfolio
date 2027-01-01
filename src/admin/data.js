// Shared state for the admin dashboard: Vercel projects, the vp_sites
// Firestore collection (site notes *and* project records) and uptime checks.
//
// Project records live in vp_sites as `proj-<slug>` docs with kind:'project'
// so they fall under the existing owner-only rule in vp-monitor's
// firestore.rules. They are the only copy: add, edit, hide and remove
// projects from the dashboard (the server reads the same docs).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { collection, deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore'
import { auth, db, SITES_COLLECTION } from './firebase'

export const VERCEL_TEAM_SLUG = 'vishal-panwars-projects'
export const CHECK_EVERY_MS = 5 * 60e3
export const SSL_WARN_DAYS = 14
const CHECK_BATCH = 40 // vp-monitor/api/admin/check.js caps a request at 40 hosts

export const STATUSES = {
  live: { label: 'Live', dot: 'bg-emerald-400', text: 'text-emerald-300' },
  building: { label: 'Building', dot: 'bg-sky-400', text: 'text-sky-300' },
  maintenance: { label: 'Maintenance', dot: 'bg-amber-400', text: 'text-amber-300' },
  paused: { label: 'Paused', dot: 'bg-zinc-400', text: 'text-zinc-300' },
  decommissioned: { label: 'Decommissioned', dot: 'bg-red-500/70', text: 'text-red-300/80' },
}

export const CATEGORIES = ['Client', 'Employment', 'Freelance', 'Product', 'Personal', 'Utility', 'Automation']

// Sidebar groups, in order. Decommissioned projects get their own group
// whatever their category.
export const GROUPS = [
  { title: 'Clients & work', categories: ['Client', 'Employment', 'Freelance'] },
  { title: 'Products', categories: ['Product', 'Personal'] },
  { title: 'Utilities & automation', categories: ['Utility', 'Automation'] },
]

// Uptime alert level per project: 'critical' messages you straight away,
// 'digest' waits for the 9am check, 'off' isn't watched. Default: critical
// for live projects. Same rule as alertLevel() in vp-monitor/api/admin/_firestore.js.
export const ALERT_LEVELS = {
  critical: { label: 'Message me', hint: 'WhatsApp as soon as a site goes down' },
  digest: { label: 'Morning check', hint: 'Listed in the 9am digest' },
  off: { label: 'Off', hint: 'Not watched' },
}
export const alertLevel = (p) => (ALERT_LEVELS[p?.alerts] ? p.alerts : p?.status === 'live' ? 'critical' : 'digest')

const EMPTY = {
  summary: '', stack: [], domains: [], repos: [], vercel: [], firebase: [], stacky: [], cloud: [],
  apps: [], payments: [], supabase: [], services: [], instagram: [],
  revenue: [], invoices: [], expenses: [], campaigns: [], clients: [], updates: [], links: [], notes: '',
}

export const projectDocId = (slug) => `proj-${slug}`

// Logos shipped with the site (public/logos), used when a project has no
// `logo` URL of its own (Edit details → Logo).
const BUILTIN_LOGOS = {
  aarambh: '/logos/aarambh.png', 'edition-tv': '/logos/edition-tv.png', 'tsp-certification': '/logos/tsp.png',
  splinkpro: '/logos/splinkpro.png', sarai: '/logos/sarai.png', sanero: '/logos/sanero.png', 'table-tap': '/logos/table-tap.png',
  stacky: '/logos/stacky.png', portfolio: '/logos/portfolio.png', 'panwar-travels': '/logos/panwar-travels.svg',
}
export const projectLogo = (p) => (p?.logo || BUILTIN_LOGOS[p?.slug] || null)
export const slugify = (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

// ── formatting ─────────────────────────────────────────

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
export const money = (n) => inr.format(Number(n) || 0)
export const moneyShort = (n) => {
  const v = Number(n) || 0
  if (Math.abs(v) >= 1e7) return `₹${(v / 1e7).toFixed(1)}Cr`
  if (Math.abs(v) >= 1e5) return `₹${(v / 1e5).toFixed(1)}L`
  if (Math.abs(v) >= 1e3) return `₹${(v / 1e3).toFixed(1)}k`
  return `₹${v}`
}

export function timeAgo(ts) {
  if (!ts) return '—'
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 86400 * 60) return `${Math.floor(s / 86400)}d ago`
  return `${Math.floor(s / (86400 * 30))}mo ago`
}

export const daysUntil = (ts) => (ts ? Math.floor((new Date(ts).getTime() - Date.now()) / 86400e3) : null)

export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

/** The last `n` month keys, oldest first. */
export function lastMonths(n) {
  const out = []
  const d = new Date()
  d.setDate(1)
  for (let i = n - 1; i >= 0; i--) out.push(monthKey(new Date(d.getFullYear(), d.getMonth() - i, 1)))
  return out
}

export const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'short' })
}

// www.* is almost always a redirect to the apex, so it isn't checked separately.
export const checkable = (hosts) => (hosts || []).filter((h) => !h.startsWith('www.'))

// A project's hostnames as the traffic and deploy routes key them: PostHog
// page views and Cloudflare deploys are looked up by host, not by project.
export const siteHosts = (p) => [...new Set(checkable(p.domains).map((h) => String(h).trim().toLowerCase()).filter(Boolean))]

// ── money ──────────────────────────────────────────────
//
// Revenue for a month = hand-logged revenue entries + invoices marked paid
// (counted in the month they were paid). Costs come from expenses: monthly
// ones every month in range, yearly ones spread over 12 months, one-offs in
// their month — plus marketing campaign spend, spread evenly over the months
// the campaign ran.

// Local date, not UTC — in India UTC is still yesterday until 5:30am.
export const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 10)
export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export const INVOICE_STATUSES = ['draft', 'sent', 'paid']
export const invoiceState = (inv) =>
  inv.status === 'sent' && inv.due && inv.due < today() ? 'overdue' : inv.status || 'draft'
const paidMonth = (inv) => (inv.paidOn || '').slice(0, 7) || inv.month

export function revenueIn(p, month) {
  // Razorpay takings land here automatically when the project's payments are
  // your income (your own products), not a client's money.
  const auto = p.paymentsIncome ? Number(p.autoRevenue?.[month]) || 0 : 0
  const logged = auto + (p.revenue || []).filter((r) => r.month === month).reduce((t, r) => t + (Number(r.amount) || 0), 0)
  const paid = (p.invoices || []).filter((i) => i.status === 'paid' && paidMonth(i) === month).reduce((t, i) => t + (Number(i.amount) || 0), 0)
  return logged + paid
}

export function costIn(p, month) {
  let total = 0
  for (const e of p.expenses || []) {
    const amount = Number(e.amount) || 0
    const start = e.start || '0000-00'
    if (e.cycle === 'once') { if (start === month) total += amount; continue }
    if (month < start || (e.end && month > e.end)) continue
    total += e.cycle === 'yearly' ? amount / 12 : amount
  }
  for (const c of p.campaigns || []) {
    const months = campaignMonths(c)
    if (months.includes(month)) total += (Number(c.spent) || 0) / months.length
  }
  return Math.round(total)
}

// ── marketing ──────────────────────────────────────────

export const CHANNELS = ['Google Ads', 'Meta Ads', 'Instagram', 'LinkedIn', 'YouTube', 'Email', 'WhatsApp', 'SEO / content', 'Referral', 'Offline', 'Other']
export const LEAD_STATUSES = ['new', 'contacted', 'won', 'lost']

/** Month keys a campaign ran in, start to end (just the start month if open-ended). */
export function campaignMonths(c) {
  const start = (c.start || '').slice(0, 7)
  if (!start) return []
  const end = (c.end || c.start).slice(0, 7)
  const out = []
  let [y, m] = start.split('-').map(Number)
  for (let i = 0; i < 36; i++) {
    const key = `${y}-${String(m).padStart(2, '0')}`
    if (key > end) break
    out.push(key)
    if (++m > 12) { m = 1; y++ }
  }
  return out.length ? out : [start]
}

/** Lead docs from vp_sites, newest first. */
export const leadsFrom = (docs) => Object.entries(docs || {})
  .filter(([id, d]) => id.startsWith('lead-') && d.kind === 'lead')
  .map(([id, d]) => ({ ...d, id }))
  .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))

/** The project a lead belongs to: picked by hand, or the one whose domain sent it. */
export function leadProject(lead, projects) {
  if (lead.project) return projects.find((p) => p.slug === lead.project) || null
  const site = String(lead.site || '').replace(/^www\./, '')
  if (!site) return null
  return projects.find((p) => (p.domains || []).some((h) => h.replace(/^www\./, '') === site)) ||
    projects.find((p) => (p.domains || []).some((h) => apexDomain(h) && apexDomain(h) === apexDomain(site))) || null
}

/** Leads credited to a campaign: tagged by hand, or arriving with its utm_campaign. */
export const campaignLeads = (c, leads) => leads.filter((l) =>
  l.campaign === c.id || (c.utm && l.utm?.campaign && l.utm.campaign.toLowerCase() === c.utm.toLowerCase()))

export const monthlyCost = (p) => costIn(p, monthKey())

export function outstanding(p) {
  const open = (p.invoices || []).filter((i) => i.status === 'sent')
  const overdue = open.filter((i) => invoiceState(i) === 'overdue')
  const sum = (l) => l.reduce((t, i) => t + (Number(i.amount) || 0), 0)
  return { amount: sum(open), count: open.length, overdueAmount: sum(overdue), overdueCount: overdue.length }
}

// ── per-project numbers ────────────────────────────────

export function projectStats(p, checks = {}) {
  const thisMonth = monthKey()
  const clients = p.clients || []
  const active = clients.filter((c) => c.status !== 'past')
  const hostChecks = checkable(p.domains).map((h) => checks[h]).filter(Boolean)
  const months = new Set([
    ...Object.keys(p.paymentsIncome ? p.autoRevenue || {} : {}),
    ...(p.revenue || []).map((r) => r.month),
    ...(p.invoices || []).filter((i) => i.status === 'paid').map(paidMonth),
  ])
  const monthRevenue = revenueIn(p, thisMonth)
  const monthCost = costIn(p, thisMonth)
  return {
    monthRevenue,
    monthCost,
    monthProfit: monthRevenue - monthCost,
    totalRevenue: [...months].reduce((t, m) => t + revenueIn(p, m), 0),
    mrr: active.reduce((s, c) => s + (Number(c.monthly) || 0), 0),
    activeClients: active.length,
    totalClients: clients.length,
    hostsUp: hostChecks.filter((c) => c.up).length,
    hostsChecked: hostChecks.length,
    down: hostChecks.filter((c) => !c.up).length,
    owed: outstanding(p),
  }
}

export function revenueByMonth(projects, months) {
  return months.map((m) => {
    const amount = projects.reduce((t, p) => t + revenueIn(p, m), 0)
    const cost = projects.reduce((t, p) => t + costIn(p, m), 0)
    return { month: m, amount, cost, profit: amount - cost }
  })
}

// ── renewals: client contracts, domains, SSL ───────────

export const RENEWAL_WARN_DAYS = 30

export function clientRenewals(projects, withinDays = RENEWAL_WARN_DAYS) {
  return projects.flatMap((p) => (p.clients || [])
    .filter((c) => c.status !== 'past' && c.contractEnd)
    .map((c) => ({ project: p, client: c, days: daysUntil(c.contractEnd) }))
    .filter((r) => r.days !== null && r.days <= withinDays))
    .sort((a, b) => a.days - b.days)
}

// Registrable domain for a host: sanero.in for admin.sanero.in. Hosting
// platform subdomains (x.vercel.app, x.web.app) have nothing to renew.
const TWO_PART_SUFFIXES = ['co.in', 'net.in', 'org.in', 'firm.in', 'gen.in', 'ind.in', 'co.uk', 'org.uk', 'com.au', 'co.nz', 'com.br']
const PLATFORM_SUFFIXES = ['vercel.app', 'web.app', 'firebaseapp.com', 'netlify.app', 'github.io', 'pages.dev', 'onrender.com', 'herokuapp.com', 'run.app']
export function apexDomain(host) {
  const h = String(host || '').toLowerCase()
  if (PLATFORM_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`))) return null
  const parts = h.split('.')
  if (parts.length < 2) return null
  const lastTwo = parts.slice(-2).join('.')
  return TWO_PART_SUFFIXES.includes(lastTwo) ? parts.slice(-3).join('.') : lastTwo
}

// ── CSV export ─────────────────────────────────────────

export function downloadCsv(filename, rows) {
  if (!rows.length) return
  const cols = Object.keys(rows[0])
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  a.click()
  URL.revokeObjectURL(url)
}

// ── API ────────────────────────────────────────────────

// The AWS account runs 10 function calls at once, shared with Sanero's lead
// alerts and portals, and answers 429 beyond that. So the dashboard keeps to 6
// and queues the rest.
const MAX_CALLS = 6
let calls = 0
const queue = []
const nextCall = () => { if (calls < MAX_CALLS && queue.length) { calls += 1; queue.shift()() } }
async function inTurn(run, first) {
  await new Promise((go) => { queue[first ? 'unshift' : 'push'](go); nextCall() })
  try { return await run() } finally { calls -= 1; nextCall() }
}
const pause = (t) => new Promise((done) => { setTimeout(done, t) })

/** Call the admin API. `first` puts it ahead of what is already queued: for what the open page is waiting on. */
export async function api(path, { first, ...options } = {}) {
  const token = await auth.currentUser.getIdToken()
  const send = () => inTurn(() => fetch(path, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...options.headers },
  }), first)
  let res = await send()
  // 429 comes before the function runs, so sending it again can't do anything twice.
  for (let tries = 1; res.status === 429 && tries <= 3; tries += 1) {
    await pause(tries * 700 + Math.random() * 300)
    res = await send()
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(body.error || `HTTP ${res.status}`), { status: res.status })
  return body
}

export const saveDoc = (id, patch) =>
  setDoc(doc(db, SITES_COLLECTION, id), { ...patch, updatedAt: Date.now() }, { merge: true })
export const removeDoc = (id) => deleteDoc(doc(db, SITES_COLLECTION, id))

/**
 * GET an admin API path; `path` null skips the call. A 503 means the
 * integration isn't configured yet, which pages show as a "connect" hint
 * rather than an error.
 */
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: !!path, notConfigured: false })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!path) { setState({ data: null, error: null, loading: false, notConfigured: false }); return }
    let live = true
    setState((s) => ({ ...s, loading: true }))
    api(path)
      .then((data) => live && setState({ data, error: null, loading: false, notConfigured: false }))
      .catch((e) => live && setState({ data: null, error: e.message, loading: false, notConfigured: e.status === 503 }))
    return () => { live = false }
  }, [path, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...state, reload }
}

// ── the one hook the shell uses ────────────────────────

export function useAdminData() {
  const [vercel, setVercel] = useState([])
  const [vercelError, setVercelError] = useState(null)
  const [docs, setDocs] = useState({})
  const [docsReady, setDocsReady] = useState(false)
  const [docsError, setDocsError] = useState(null)
  const [checks, setChecks] = useState({})
  const [checking, setChecking] = useState(false)
  const [lastChecked, setLastChecked] = useState(null)

  const loadVercel = useCallback(async () => {
    try {
      setVercel((await api('/api/admin/projects')).projects)
      setVercelError(null)
    } catch (e) {
      // 503 means the server has no Vercel token: Vercel is simply not
      // connected, which is fine now that the sites run elsewhere. The
      // dashboard carries on with the projects saved in vp_sites.
      if (e.status === 503) { setVercel([]); setVercelError(null) } else setVercelError(e.message)
    }
  }, [])

  useEffect(() => { loadVercel() }, [loadVercel])

  useEffect(
    () => onSnapshot(
      collection(db, SITES_COLLECTION),
      (snap) => {
        const next = {}
        snap.forEach((d) => { next[d.id] = d.data() })
        setDocs(next)
        setDocsReady(true)
        setDocsError(null)
      },
      // Most likely permission-denied: the vp_sites rule isn't deployed on
      // vishalpanwar-in. Say so rather than leaving pages on "Loading…".
      (e) => { setDocsError(e.code || e.message); setDocsReady(true) }
    ),
    []
  )

  // Every project doc, in sidebar order.
  const allProjects = useMemo(() => {
    const vercelByName = Object.fromEntries(vercel.map((v) => [v.name, v]))
    return Object.entries(docs)
      .filter(([id, d]) => d.kind === 'project' && id.startsWith('proj-') && !d.deleted)
      .map(([id, d]) => {
        const p = { ...EMPTY, name: id.slice(5), category: 'Product', status: 'building', ...d, slug: id.slice(5), id }
        p.vercelProjects = (p.vercel || []).map((n) => vercelByName[n]).filter(Boolean)
        return p
      })
      .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.name.localeCompare(b.name))
  }, [docs, vercel])
  // Hidden projects stay in data (and can be shown again from Settings) but
  // are left out of every page, total and alert.
  const visible = useMemo(() => allProjects.filter((p) => !p.hidden), [allProjects])
  const hiddenProjects = useMemo(() => allProjects.filter((p) => p.hidden), [allProjects])

  // One request each for every project's payments, apps and databases.
  const joined = (k) => [...new Set(visible.flatMap((p) => p[k] || []))].sort().join(',')
  const paymentKey = joined('payments')
  const appKey = joined('apps')
  const supabaseKey = joined('supabase')
  const payments = useApi(paymentKey ? `/api/admin/payments?sources=${encodeURIComponent(paymentKey)}` : null)
  const apps = useApi(appKey ? `/api/admin/apps?apps=${encodeURIComponent(appKey)}` : null)
  const supabase = useApi(supabaseKey ? `/api/admin/supabase?refs=${encodeURIComponent(supabaseKey)}` : null)

  const projects = useMemo(() => {
    const bySource = Object.fromEntries((payments.data?.sources || []).map((s) => [s.source, s]))
    return visible.map((p) => {
      if (!(p.payments || []).length) return p
      const autoRevenue = {}
      for (const src of p.payments) for (const m of bySource[src]?.months || []) autoRevenue[m.month] = (autoRevenue[m.month] || 0) + m.net
      return { ...p, autoRevenue }
    })
  }, [visible, payments.data])

  const settings = docs.settings || {}

  // Registrable domains behind every project and Vercel domain, for renewals.
  const apexKey = useMemo(() => {
    const set = new Set()
    projects.forEach((p) => (p.domains || []).forEach((h) => { const a = apexDomain(h); if (a) set.add(a) }))
    vercel.forEach((v) => (v.domains || []).forEach((h) => { const a = apexDomain(h); if (a) set.add(a) }))
    return [...set].sort().join(',')
  }, [projects, vercel])
  const domains = useApi(apexKey ? `/api/admin/domains?domains=${encodeURIComponent(apexKey)}` : null)
  const integrations = useApi('/api/admin/status')
  const traffic = useApi('/api/admin/traffic')
  const stacky = useApi('/api/admin/stacky')

  // Everything worth pinging: project domains plus Vercel custom domains and
  // hand-added sites from the Sites view.
  const hostKey = useMemo(() => {
    const hosts = new Set()
    projects.forEach((p) => checkable(p.domains).forEach((h) => hosts.add(h)))
    vercel.forEach((v) => checkable(v.domains).forEach((h) => hosts.add(h)))
    Object.values(docs).forEach((d) => d.manual && checkable(d.hosts).forEach((h) => hosts.add(h)))
    return [...hosts].sort().join(',')
  }, [projects, vercel, docs])

  const runChecks = useCallback(async () => {
    const hosts = hostKey ? hostKey.split(',') : []
    if (!hosts.length) return
    setChecking(true)
    try {
      const batches = []
      for (let i = 0; i < hosts.length; i += CHECK_BATCH) batches.push(hosts.slice(i, i + CHECK_BATCH))
      const results = (await Promise.all(
        batches.map((b) => api('/api/admin/check', { method: 'POST', body: JSON.stringify({ hosts: b }) }))
      )).flatMap((r) => r.results)
      setChecks((prev) => ({ ...prev, ...Object.fromEntries(results.map((r) => [r.host, r])) }))
      setLastChecked(new Date())
    } catch (e) {
      console.error('uptime check failed', e)
    } finally {
      setChecking(false)
    }
  }, [hostKey])

  useEffect(() => {
    runChecks()
    const t = setInterval(runChecks, CHECK_EVERY_MS)
    return () => clearInterval(t)
  }, [runChecks])

  const { reload: reloadDomains } = domains
  const { reload: reloadTraffic } = traffic
  const { reload: reloadStacky } = stacky
  const { reload: reloadPayments } = payments
  const { reload: reloadApps } = apps
  const { reload: reloadSupabase } = supabase
  const refresh = useCallback(() => {
    loadVercel(); runChecks(); reloadDomains(); reloadTraffic(); reloadStacky(); reloadPayments(); reloadApps(); reloadSupabase()
  }, [loadVercel, runChecks, reloadDomains, reloadTraffic, reloadStacky, reloadPayments, reloadApps, reloadSupabase])

  return {
    projects, vercel, vercelError, docs, docsReady, docsError, checks, checking, lastChecked, refresh,
    settings, domains, integrations, traffic, stacky, hiddenProjects, payments, apps, supabase,
  }
}
