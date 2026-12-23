// VP Control monitor. AWS Lambda runs it every 10 minutes (server/monitor-job.js,
// scheduled by server/deploy-lambda.sh). Two backups skip their run when it
// checked within the last 20 minutes: the laptop (vp-monitor.timer, installed by
// scripts/install-laptop-agent.sh, secret from ~/.config/vp-control/agent.json)
// and .github/workflows/monitor.yml, which GitHub only gets to every few hours.
//
// Gets the list of things to watch from the dashboard API (/api/admin/monitor,
// with MONITOR_SECRET; projects and their alert levels live in the dashboard's
// database), falling back to the host list cached from the last good run:
//   critical  (own WhatsApp message): a live project's site down or its
//             service heartbeat gone quiet, a Supabase project paused or unhealthy, a domain or certificate < 7 days
//   warning   (no message of its own): other sites down, laptop services
//             failing, disk nearly full; listed in the morning check instead
//   digest    (once a day, 9am IST): open warnings, renewals, overdue
//             invoices, contracts, low store ratings, lead follow-ups due,
//             and a PageSpeed run that notes sites whose score dropped
// Critical problems get one message when they start and one when they're
// fixed, repeated every 6 hours while open. Messages are queued at
// /api/admin/notify and the laptop agent delivers them to the WhatsApp ops
// group, so they arrive while the laptop is on. State is cached between runs.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import tls from 'node:tls'

// A failed fetch() says only "fetch failed"; the reason (ECONNRESET, a TLS or
// DNS error, a connect timeout) is in e.cause, sometimes an AggregateError of several.
const why = (e) => {
  const c = e?.cause
  if (!c) return e?.message || String(e)
  const parts = (c.errors?.length ? c.errors : [c]).map((x) => [x.code, x.message].filter(Boolean).join(' '))
  return `${e.message} (${[...new Set(parts)].join('; ')})`
}

// The laptop's agent.json supplies the secret and, with "apiBase", the admin
// API to call directly (server/lambda.js on AWS Lambda).
let agentConfig = {}
if (process.env.HOME) {
  try { agentConfig = JSON.parse(readFileSync(join(process.env.HOME, '.config', 'vp-control', 'agent.json'), 'utf8')) } catch { /* logged-only mode */ }
}
if (!process.env.MONITOR_SECRET) process.env.MONITOR_SECRET = agentConfig.secret || ''

const API = (process.env.VP_API_BASE || agentConfig.apiBase || 'https://admin.vishalpanwar.in/api/admin').replace(/\/+$/, '')
const STATE_FILE = process.env.MONITOR_STATE || '.monitor-state.json'
const TIMEOUT_MS = 10000
const REALERT_MS = 6 * 3600e3
const DIGEST_HOUR_UTC = 3 // ~9am IST
const PLATFORM = ['amazonaws.com', 'vercel.app', 'web.app', 'firebaseapp.com', 'netlify.app', 'github.io', 'pages.dev', 'onrender.com', 'run.app']
const TWO_PART = ['co.in', 'net.in', 'org.in', 'co.uk', 'com.au']
// A job's area from its id/name, for jobs whose deliver doesn't say (deliver:
// local, Media-man timers). Matches the groups their reports go to.
const areaByName = (n) => {
  n = String(n).toLowerCase()
  if (/media-man|social|sanero|tabletap|\bx_|^x_|ig_token|instagram|linkedin_post|bait/.test(n)) return 'social'
  if (/auto_apply|naukri|jobs_board|foundit|indeed|wellfound|instahyre|job_hunt/.test(n)) return 'job-hunt'
  if (/daily_work|stackyy|report_daily/.test(n)) return 'work'
  if (/inbox/.test(n)) return 'inbox'
  return ''
}

const now = Date.now()
const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : {}
state.open ||= {} // key -> { since, alertedAt, severity, text }
const days = (ts) => Math.floor((new Date(ts).getTime() - now) / 86400e3)
const dur = (ms) => (ms < 3600e3 ? `${Math.round(ms / 60e3)}m` : ms < 86400e3 ? `${(ms / 3600e3).toFixed(1)}h` : `${(ms / 86400e3).toFixed(1)}d`)
const todayKey = new Date(now + 5.5 * 3600e3).toISOString().slice(0, 10)
const digestDue = new Date(now).getUTCHours() >= DIGEST_HOUR_UTC && state.lastDigest !== todayKey

// ── what to watch ──────────────────────────────────────

async function fromApi() {
  const secret = process.env.MONITOR_SECRET
  if (!secret) return null
  // Two tries: a laptop whose Wi-Fi is reconnecting fails the first one fast.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const r = await fetch(`${API}/monitor${digestDue ? '?daily=1' : ''}`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(45000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.json()
    } catch (e) {
      if (attempt === 2) console.warn('monitor API unavailable, using the cached host list:', why(e))
      else await new Promise((r) => setTimeout(r, 8000))
    }
  }
  return null
}

const remote = await fromApi()
if (!remote && !state.hosts?.length) {
  console.error('monitor API unavailable and no cached host list yet')
  process.exit(1)
}
// Lambda is the primary; the laptop and GitHub are backups. A backup stays
// quiet while the primary ran recently, so nothing is sent twice, and when it
// can't reach the API: it can't tell, and couldn't send anything anyway.
const PRIMARY_FRESH_MS = 20 * 60e3
if (!process.env.MONITOR_PRIMARY) {
  const last = remote?.laptop?.monitor
  if (!remote || (last?.at && now - Date.parse(last.at) < PRIMARY_FRESH_MS)) {
    console.log(remote ? `monitor last ran at ${last.at}; skipping this backup run` : 'dashboard API unreachable; skipping this backup run')
    process.exit(0)
  }
}
const hosts = remote ? remote.hosts : state.hosts.map((h) => ({ ...h }))
if (remote) state.hosts = remote.hosts
for (const h of String(process.env.MONITOR_EXTRA_HOSTS || '').split(',').map((x) => x.trim()).filter(Boolean)) {
  if (!hosts.some((x) => x.host === h)) hosts.push({ host: h, project: h, critical: false })
}

// ── checks ─────────────────────────────────────────────

function certExpiry(host) {
  return new Promise((resolve) => {
    const s = tls.connect({ host, port: 443, servername: host, timeout: TIMEOUT_MS }, () => {
      const c = s.getPeerCertificate()
      s.end()
      resolve(c?.valid_to ? new Date(c.valid_to).toISOString() : null)
    })
    s.on('error', () => resolve(null))
    s.on('timeout', () => { s.destroy(); resolve(null) })
  })
}

async function probe(host) {
  try {
    // A host may carry the path to check (an API's /health): "<host>/<path>".
    const r = await fetch(`https://${host.includes('/') ? host : `${host}/`}`, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'vp-control-monitor/2.0' } })
    await r.arrayBuffer().catch(() => {})
    return { up: r.status < 500, detail: `HTTP ${r.status}` }
  } catch (e) {
    return { up: false, detail: e.name === 'TimeoutError' ? 'timeout' : String(e.cause?.code || e.message) }
  }
}

async function check(h) {
  let res = await probe(h.host)
  if (!res.up) { await new Promise((r) => setTimeout(r, 5000)); res = await probe(h.host) } // one retry against blips
  return { ...h, ...res, cert: await certExpiry(h.host.split('/')[0]) }
}

// Current problems as { key, severity, text }.
const problems = []
const results = await Promise.all(hosts.map(check))

// When (nearly) every site fails at once, it's this machine's connection,
// not the sites: say nothing and keep the previous state, so a dropped Wi-Fi
// doesn't page "21 sites down" and then "21 back up" an hour later.
const downCount = results.filter((r) => !r.up).length
if (results.length >= 4 && downCount / results.length >= 0.8) {
  const reachable = await fetch('https://www.google.com/generate_204', { signal: AbortSignal.timeout(8000) }).then((r) => r.ok || r.status === 204).catch(() => false)
  if (!reachable || !remote) {
    console.log(`${downCount}/${results.length} sites unreachable and ${remote ? 'the internet check failed' : 'the dashboard API is unreachable'}: this machine looks offline, skipping this run`)
    process.exit(0)
  }
}

for (const r of results) {
  if (!r.up) problems.push({ key: `site:${r.host}`, severity: r.critical ? 'critical' : 'warning', text: `${r.host} (${r.project}) is DOWN — ${r.detail}`, back: `${r.host} is back up`,
    head: `${r.project} is down`, sub: `${r.host} · ${r.detail}`, backHead: `${r.project} is back up`, backSub: r.host })
  if (r.cert && days(r.cert) < 7) problems.push({ key: `ssl:${r.host}`, severity: 'critical', text: `SSL for ${r.host} expires in ${days(r.cert)}d`, back: `SSL for ${r.host} renewed`,
    head: `SSL certificate expiring`, sub: `${r.host} · ${days(r.cert)} days left`, backHead: 'SSL certificate renewed', backSub: r.host })
}

const istTime = (ts) => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const laptop = remote?.laptop
if (laptop && laptop.online) {
  for (const s of laptop.services || []) {
    if (!s.ok && !s.missing) problems.push({ key: `svc:${s.unit}`, severity: 'warning', text: `Laptop: ${s.unit} is ${s.state}${s.result && s.result !== 'success' ? ` (${s.result})` : ''}`, back: `Laptop: ${s.unit} is running again` })
  }
  if (laptop.disk?.total && laptop.disk.free / laptop.disk.total < 0.05) {
    problems.push({ key: 'disk', severity: 'warning', text: `Laptop disk almost full — ${Math.round(laptop.disk.free / 1e9)} GB free`, back: 'Laptop disk has space again' })
  }

  // Job health: a scheduled job that failed, or (hermes) missed its run. One
  // message when it starts and when it's fixed, repeated daily at most.
  const nice = (n) => String(n).replace(/[_@]/g, ' ').replace(/\s+/g, ' ').trim()
  // Jobs that deliver nowhere (deliver: local) still belong to an area.
  // A job's alerts go to the same WhatsApp group as its reports: the gateway
  // routes source monitor:<area> (e.g. monitor:social → SocialMedia). Hermes jobs
  // carry their area in deliver (vpalerts:social); Media-man timers are social.
  const jobArea = (j) => (String(j.deliver || '').match(/^vpalerts:([a-z0-9_-]+)/) || [])[1]
    || areaByName(`${j.id} ${j.name}`)
  const JOB_REALERT = 24 * 3600e3
  const awakeLongEnough = (laptop.uptimeSec || 0) > 3600 // a just-woken laptop catches up on its own
  const overdue = (laptop.jobs || []).filter((j) => j.enabled && j.kind === 'hermes' && j.nextRun && now - j.nextRun > 30 * 60e3)
  if (awakeLongEnough && overdue.length >= 3) {
    // Many at once means the scheduler itself stopped, not the jobs.
    problems.push({ key: 'job:hermes-scheduler', severity: 'critical', realert: JOB_REALERT, text: `Hermes stopped running jobs (${overdue.length} overdue)`, back: 'Hermes is running jobs again',
      head: 'Hermes stopped running jobs', sub: `${overdue.length} jobs overdue, e.g. ${overdue.slice(0, 3).map((j) => nice(j.name)).join(', ')}`, backHead: 'Hermes is running jobs again', backSub: '' })
  } else if (awakeLongEnough) {
    for (const j of overdue) problems.push({ key: `job:${j.id}:late`, area: jobArea(j), severity: 'critical', realert: JOB_REALERT, text: `${nice(j.name)} missed its run`, back: `${nice(j.name)} ran again`,
      head: `${nice(j.name)} missed its run`, sub: `Was due at ${istTime(j.nextRun)} IST`, backHead: `${nice(j.name)} ran again`, backSub: '' })
  }
  for (const j of laptop.jobs || []) {
    if (!j.enabled || j.ok) continue
    problems.push({ key: `job:${j.id}`, area: jobArea(j), severity: 'critical', realert: JOB_REALERT, text: `${nice(j.name)} failed: ${j.error || j.status}`, back: `${nice(j.name)} is working again`,
      head: /^Report not delivered/.test(j.error || '') ? `${nice(j.name)}: report not delivered` : `${nice(j.name)} failed`,
      sub: [String(j.error || j.status).replace(/^Report not delivered: /, ''), j.lastRun ? `Last run ${istTime(j.lastRun)} IST` : ''].filter(Boolean).join(' · '), backHead: `${nice(j.name)} is working again`, backSub: '' })
  }
}

// Services that stopped sending their heartbeat (api/admin/_routes/heartbeat.js).
for (const h of remote?.heartbeats || []) {
  const label = `${h.projectName} ${h.service}`
  if (h.silent) problems.push({ key: `hb:${h.id}`, severity: h.critical ? 'critical' : 'warning', text: `${label} stopped sending heartbeats — last one ${dur(h.ageMs)} ago`, back: `${label} is beating again`,
    head: `${label} went quiet`, sub: `No heartbeat for ${dur(h.ageMs)} (expected every ${dur(h.every * 1000)})`, backHead: `${label} is beating again`, backSub: '' })
  else if (h.status === 'degraded') problems.push({ key: `hbd:${h.id}`, severity: 'warning', text: `${label} reports degraded${h.message ? `: ${h.message}` : ''}`, back: `${label} is healthy again` })
}

for (const p of remote?.supabase || []) {
  if (p.error || p.notConfigured) continue
  if (p.status === 'INACTIVE' || p.status === 'PAUSED') problems.push({ key: `sb:${p.ref}`, severity: 'critical', text: `Supabase ${p.name} (${p.project}) is PAUSED — restore it in the Supabase dashboard`, back: `Supabase ${p.name} is active again`,
    head: `Supabase ${p.name} is paused`, sub: `${p.project} · restore it in the Supabase dashboard`, backHead: `Supabase ${p.name} is active again`, backSub: p.project })
  else if (p.status === 'ACTIVE_UNHEALTHY' || (p.health || []).some((h) => !h.healthy)) {
    const bad = (p.health || []).filter((h) => !h.healthy).map((h) => h.name).join(', ')
    problems.push({ key: `sb:${p.ref}`, severity: 'critical', text: `Supabase ${p.name} (${p.project}) unhealthy${bad ? `: ${bad}` : ''}`, back: `Supabase ${p.name} is healthy again`,
      head: `Supabase ${p.name} is unhealthy`, sub: `${p.project}${bad ? ` · ${bad}` : ''}`, backHead: `Supabase ${p.name} is healthy again`, backSub: p.project })
  }
  if (p.dbBytes && p.dbBytes / p.free.dbBytes > 0.9) problems.push({ key: `sbdb:${p.ref}`, severity: 'warning', text: `Supabase ${p.name} database is ${Math.round((p.dbBytes / p.free.dbBytes) * 100)}% of the free 500 MB`, back: `Supabase ${p.name} database back under 90%` })
}

// ── diff against last run → messages ───────────────────

// WhatsApp messages share Media-man's post-report shape (see notify.js):
// a plain headline, then the site and the reason, then when.
const messages = []
const current = new Set(problems.map((p) => p.key))
// A site must fail two checks in a row (about 10 minutes) before it pages:
// one-off blips (a slow response, a laptop network hiccup) never reach WhatsApp.
state.pending ||= {}
for (const k of Object.keys(state.pending)) if (!current.has(k)) delete state.pending[k]
for (const p of problems) {
  const prev = state.open[p.key]
  if (!prev && p.key.startsWith('site:') && !state.pending[p.key]) {
    state.pending[p.key] = now
    continue
  }
  if (!prev) {
    delete state.pending[p.key]
    state.open[p.key] = { since: now, alertedAt: now, area: p.area, severity: p.severity, text: p.text, back: p.back, backHead: p.backHead, backSub: p.backSub }
    if (p.severity === 'critical') messages.push({ area: p.area, kind: 'critical', title: p.head || p.text, text: [p.head ? p.sub : '', `Since ${istTime(now)} IST`].filter(Boolean).join('\n') })
  } else {
    prev.text = p.text
    Object.assign(prev, { backHead: p.backHead, backSub: p.backSub })
    if (p.severity === 'critical' && now - prev.alertedAt > (p.realert || REALERT_MS)) {
      prev.alertedAt = now
      messages.push({ area: p.area, kind: 'critical', title: p.head ? p.head.replace(/ is /, ' is still ') : `Still: ${p.text}`, text: [p.head ? p.sub : '', `Down for ${dur(now - prev.since)} (since ${istTime(prev.since)} IST)`].filter(Boolean).join('\n') })
    }
  }
}
// Site and SSL checks are made from here; every other problem is reported by
// the dashboard API. A run that couldn't reach the API knows nothing about
// those, so it leaves them open instead of announcing them fixed (and then
// broken again on the next run that does reach it).
const checkedHere = (key) => key.startsWith('site:') || key.startsWith('ssl:')
// The same goes for the laptop's own problems while its last report is stale:
// just after it wakes, this can run before the agent has reported.
const fromLaptop = (key) => key === 'disk' || key.startsWith('svc:') || key.startsWith('job:')
let kept = 0
for (const [key, prev] of Object.entries(state.open)) {
  if (current.has(key)) continue
  if (!remote && !checkedHere(key)) { kept++; continue }
  if (!laptop?.online && fromLaptop(key)) { kept++; continue }
  delete state.open[key]
  if (prev.severity === 'critical') {
    messages.push({ area: prev.area || (key.startsWith('job:') ? areaByName(key) : ''), kind: 'resolved', title: prev.backHead || prev.back || `${key} resolved`, text: [prev.backHead ? prev.backSub : '', `Was down for ${dur(now - prev.since)}`].filter(Boolean).join('\n') })
  }
}

// ── morning digest ─────────────────────────────────────

if (digestDue) {
  state.lastDigest = todayKey
  const lines = []
  for (const p of problems) if (p.severity === 'warning') lines.push(`⚠️ ${p.text}`)
  for (const r of results) if (r.cert && days(r.cert) < 14 && days(r.cert) >= 7) lines.push(`🔐 SSL ${r.host}: ${days(r.cert)}d left`)
  const apex = (h) => {
    if (PLATFORM.some((s) => h === s || h.endsWith(`.${s}`))) return null
    const p = h.split('.')
    return TWO_PART.includes(p.slice(-2).join('.')) ? p.slice(-3).join('.') : p.slice(-2).join('.')
  }
  for (const d of [...new Set(hosts.map((h) => apex(h.host.split('/')[0])).filter(Boolean))]) {
    try {
      const r = await fetch(`https://rdap.org/domain/${d}`, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (!r.ok) continue
      const exp = (await r.json()).events?.find((e) => e.eventAction === 'expiration')?.eventDate
      if (exp && days(exp) < 30) lines.push(`🌐 ${d} expires in ${days(exp)}d (${exp.slice(0, 10)})`)
    } catch { /* try again tomorrow */ }
  }
  for (const i of remote?.overdue || []) lines.push(`💸 Overdue: ${i.project} · ${i.client || i.number} · ₹${i.amount} (due ${i.due})`)
  for (const c of remote?.contracts || []) lines.push(`📄 ${c.client} (${c.project}) contract ${c.days < 0 ? 'ended' : `ends in ${c.days}d`}`)
  for (const a of remote?.apps || []) if (a.published && a.rating && a.rating < 4) lines.push(`⭐ ${a.name} (${a.platform}) rated ${a.rating}`)
  for (const f of remote?.followUps || []) lines.push(`📞 Follow up with ${f.name}${f.site ? ` (${f.site})` : ''}${f.due < todayKey ? ` · due ${f.due}` : ''}`)
  if (remote?.vitalsHosts?.length) {
    try {
      const r = await fetch(`${API}/vitals`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.MONITOR_SECRET}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ hosts: remote.vitalsHosts }),
        signal: AbortSignal.timeout(180e3),
      })
      const { drops = [] } = r.ok ? await r.json() : {}
      for (const d of drops) lines.push(`⚡ ${d.host}: PageSpeed ${d.from} → ${d.to}`)
    } catch (e) {
      console.warn('PageSpeed run failed:', why(e))
    }
  }
  if (lines.length) {
    const date = new Date(now).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
    messages.push({ kind: 'digest', title: `Morning check · ${date}`, text: [`${lines.length} ${lines.length === 1 ? 'thing' : 'things'} to look at`, ...lines].join('\n') })
  }
}

state.lastRun = { at: new Date(now).toISOString(), hosts: results.length, down: results.filter((r) => !r.up).length, open: Object.keys(state.open).length, source: remote ? 'api' : 'cache' }
writeFileSync(STATE_FILE, JSON.stringify(state, null, 2))
console.log(`source: ${remote ? 'dashboard API' : 'cached host list'} · ${results.length} hosts, ${results.filter((r) => !r.up).length} down · ${problems.length} open problems${kept ? ` · ${kept} kept open until ${remote ? 'the laptop reports' : 'the API answers'}` : ''}`)

// ── send ───────────────────────────────────────────────
// Alerts the gateway couldn't take last time (it was down) go first, then
// this run's; anything that fails again waits for the next run (kept a day).

const UNSENT_MS = 24 * 3600e3
const outgoing = [...(state.unsent || []).filter((m) => now - (m.at || now) < UNSENT_MS), ...messages.map((m) => ({ ...m, at: now }))]
const unsent = []
for (const m of outgoing) {
  console.log(`[${m.kind}] ${m.title}: ${m.text.replace(/\n/g, ' · ')}${m.at < now ? ' (retry)' : ''}`)
  if (!process.env.MONITOR_SECRET) continue
  const late = now - m.at > 15 * 60e3 ? `\n_Held while the gateway was down: happened ${istTime(m.at)} IST_` : ''
  const r = await fetch(`${API}/notify`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.MONITOR_SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: m.area ? `monitor:${m.area}` : 'monitor', kind: m.kind, title: m.title, message: `${m.text}${late}`, url: 'https://admin.vishalpanwar.in/#/alerts' }),
    signal: AbortSignal.timeout(20000),
  }).catch((e) => ({ ok: false, status: why(e) }))
  if (!r.ok) { console.error('queueing message failed, retrying next run:', r.status); unsent.push(m); process.exitCode = 1 }
}
state.unsent = unsent.slice(-50)
writeFileSync(STATE_FILE, JSON.stringify(state, null, 2))
if (messages.length && !process.env.MONITOR_SECRET) console.log('No MONITOR_SECRET — alerts only logged.')
