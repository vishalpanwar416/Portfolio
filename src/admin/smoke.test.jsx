import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import projectsJson from './__fixtures__/projects.json' // test data only; the app reads projects from Firestore
import OverviewView from './OverviewView'
import ProjectsView from './ProjectsView'
import AlertsView from './AlertsView'
import AppsView from './AppsView'
import InfraView from './InfraView'
import MoneyView from './MoneyView'
import ProjectView from './ProjectView'
import SettingsView from './SettingsView'
import MarketingView, { followUpDue, indexingRows, replyText, seoIssues, utmUrl } from './MarketingView'
import PortfolioEditor, { builtInContent } from './PortfolioEditor'
import { mergeContent } from '../contexts/PortfolioContext'
import LinkedInView from './LinkedInView'
import JobsView from './JobsView'
import { alertLevel, campaignMonths, costIn, leadProject, leadsFrom } from './data'
import { bestTimes, followerSeries, formatStats, relativePosts, slotOf } from './InstagramInsights'
import { matchPlan, plansFrom } from './CalendarView'

jest.mock('./firebase', () => ({ auth: { currentUser: { getIdToken: async () => 't' } }, db: {}, SITES_COLLECTION: 'vp_sites', JOBS_COLLECTION: 'vp_jobs' }))
// Pipeline posts (PostsView) arrive through onSnapshot; one sample per brand.
// Saved openings (JobsView) also arrive through onSnapshot, as vp-monitor's jobs route stores them.
const JOBS = () => require('./__fixtures__/jobs.json').map((j, i) => ({ id: `fp-${j.sourceId}`, data: () => ({ ...j, ...(i === 3 ? { status: 'applied', appliedOn: '2026-11-14', notes: 'Referral from Riya' } : {}) }) }))
const POST = (brand) => ({ id: `${brand}-1`, postId: `${brand}-1`, title: `${brand} sample post`, caption: 'caption', pillar: 'product', state: 'published', createdAt: '2026-11-13T10:00:00.000Z', publishedAt: '2026-11-13T12:00:00.000Z', permalink: 'https://instagram.com/p/x', metrics: { likes: 12, comments: 3, reach: 400 } })
// Pipeline run records (LogsView): one full slot-run log and one failed prepare per brand.
const RUNS = (name) => [
  { id: `${name}-r1`, step: 'run', ok: true, postId: `${name}-reel`, summary: `✅ ${name} posted`, log: `brand: ${name}\nPublished! IG media id: 1`, durationS: 12.4, at: '2026-11-20T06:01:00.000Z' },
  { id: `${name}-r2`, step: 'prepare', ok: false, error: 'all image hosts failed', summary: `Prepare failed: ${name} hosts down`, log: '[imagehost] uguu failed, trying next: fetch failed', at: '2026-11-20T05:00:00.000Z' },
]
jest.mock('firebase/firestore', () => ({
  collection: (_, name) => ({ name }), doc: () => ({}), query: (c) => c, orderBy: () => ({}), limit: () => ({}),
  onSnapshot: (ref, ok) => { if (ref?.name === 'vp_jobs') ok({ docs: JOBS() }); return () => {} },
  setDoc: async () => {}, deleteDoc: async () => {},
}))
global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({}) }))

const EMPTY = { summary: '', stack: [], domains: [], repos: [], vercel: [], firebase: [], stacky: [], cloud: [], apps: [], payments: [], supabase: [], services: [], revenue: [], invoices: [], expenses: [], clients: [], updates: [], links: [], notes: '' }
const m = new Date().toISOString().slice(0, 7)
const projects = projectsJson.filter((p) => !p.hidden).map((p) => ({ ...EMPTY, ...p, id: `proj-${p.slug}`, vercelProjects: [],
  autoRevenue: { [m]: 1200 }, invoices: p.slug === 'aarambh' ? [{ id: 'i1', number: 'AARA-1', client: 'X', month: m, amount: 5000, status: 'sent', due: '2020-01-01' }] : [],
  clients: p.slug === 'aarambh' ? [{ id: 'c1', name: 'Gym', monthly: 5000, status: 'active', contractEnd: '2020-01-05' }] : [] }))
const ok = (data) => ({ data, error: null, loading: false, notConfigured: false, reload: () => {} })
const nowS = Math.round(Date.now() / 1000)
const hist = { points: Array.from({ length: 50 }, (_, i) => ({ t: nowS - (50 - i) * 120, l: 0.3, m: 40 + i / 5, d: 70, b: 80, x: i % 5 ? [] : ['media-man@sanero.service'] })) }
const data = {
  projects, vercel: [], docs: { [`laptop-h-${new Date().toISOString().slice(0, 10)}`]: hist, laptop: { at: new Date().toISOString(), host: 'lap', services: [{ unit: 'media-man@sanero.service', project: 'media-man', state: 'failed', result: 'exit-code', ok: false }, { unit: 'hermes-gateway.service', project: 'hermes', state: 'active', ok: true }], disk: { total: 5e11, free: 1e11 }, memory: { total: 16e9, available: 8e9 }, load: [1, 1, 1], docker: { state: 'active', ok: true, containers: [{ name: 'splink-postgres', image: 'postgres', status: 'Up 2h', running: true }] }, processes: [{ name: 'cursor', cpu: 60, mem: 1.4 }], cpus: 16, battery: { percent: 80, status: 'Charging' }, uptimeSec: 3600 } },
  docsReady: true, checks: { 'editiontv.com': { host: 'editiontv.com', up: false, error: 'ENOTFOUND' }, 'sanero.in': { host: 'sanero.in', up: true, status: 200, ms: 100, certValidTo: new Date(Date.now() + 5 * 864e5).toISOString() } },
  checking: false, lastChecked: new Date(), refresh: () => {}, settings: { monthlyGoal: 100000, pinned: ['aarambh'] },
  domains: ok({ domains: [{ domain: 'sanero.in', expiresAt: new Date(Date.now() + 20 * 864e5).toISOString(), registrar: 'GoDaddy' }] }),
  integrations: ok({ vercel: true, monitor: { conclusion: 'success', at: new Date().toISOString() } }),
  traffic: ok({ projects: {} }), stacky: { ...ok(null), notConfigured: true, error: 'x' }, hiddenProjects: [],
  payments: ok({ sources: [{ source: 'razorpay:tabletap', months: [{ month: m, gross: 1500, net: 1200, fees: 300, refunds: 0, count: 3 }], last: { at: new Date().toISOString(), amount: 500, method: 'upi' } }, { source: 'razorpay:aarambh', error: 'missing', notConfigured: true }] }),
  apps: ok({ apps: [{ spec: 'play:com.reignactive.aarambh', platform: 'android', published: true, name: 'Aarambh', rating: 3.5, reviews: '7', downloads: '100+', updated: '22 Oct 2026', vitals: { crashRate: 0.02, anrRate: 0.001 } }, { spec: 'ios:Com.Aarambh.Fitness', platform: 'ios', published: false, id: 'Com.Aarambh.Fitness' }] }),
  supabase: ok({ projects: [{ spec: 'tabletap:vogixryubhpqziivspks', ref: 'vogixryubhpqziivspks', name: 'tt', status: 'INACTIVE', free: { dbBytes: 5e8, storageBytes: 1e9 } }, { spec: 'splink:altpnwfozryqufjbarti', ref: 'a', name: 'sp', status: 'ACTIVE_HEALTHY', health: [{ name: 'db', healthy: true }], dbBytes: 4.8e8, storageBytes: 1e7, requests24h: 1000, free: { dbBytes: 524288000, storageBytes: 1e9 } }] }),
}
const go = () => {}
const beatHour = Math.floor(Date.now() / 3600e3)
data.docs['hb-aarambh--api'] = { kind: 'heartbeat', project: 'aarambh', service: 'api', type: 'backend', source: 'server', env: 'production', every: 60, status: 'ok', version: 'a1b2c3d', host: 'render', meta: { p95: 120 }, at: new Date().toISOString(), firstAt: new Date(Date.now() - 5 * 3600e3).toISOString(), beats: 300, hours: { [beatHour - 1]: 60, [beatHour - 2]: 30 } }
data.docs['hb-aarambh--worker'] = { kind: 'heartbeat', project: 'aarambh', service: 'worker', type: 'worker', source: 'server', env: 'production', every: 60, status: 'ok', at: new Date(Date.now() - 3600e3).toISOString(), firstAt: new Date(Date.now() - 86400e3).toISOString(), beats: 40, hours: {} }
data.docs['hb-sanero--web'] = { kind: 'heartbeat', project: 'sanero', service: 'web', type: 'frontend', source: 'browser', env: 'production', every: 300, status: 'ok', host: 'sanero.in', at: new Date(Date.now() - 7200e3).toISOString(), firstAt: new Date(Date.now() - 86400e3).toISOString(), beats: 12, hours: {} }
data.docs['lead-1'] = { kind: 'lead', status: 'new', name: 'Asha', email: 'a@x.in', site: 'sanero.in', message: 'Need a site', utm: { source: 'google', campaign: 'diwali' }, createdAt: Date.now() }
projects.find((p) => p.slug === 'sanero').campaigns = [{ id: 'c1', name: 'Diwali', channel: 'Meta Ads', start: `${m}-01`, end: null, budget: 5000, spent: 3000, utm: 'diwali' }]

test.each([
  ['overview', <OverviewView data={data} go={go} />],
  ['projects', <ProjectsView data={data} go={go} />],
  ['alerts', <AlertsView data={data} go={go} />],
  ['apps', <AppsView data={data} go={go} />],
  ['money', <MoneyView data={data} go={go} />],
  ['settings', <SettingsView data={data} install={null} />],
  ...['uptime', 'heartbeats', 'renewals', 'cloud', 'data', 'laptop'].map((t) => [`infra ${t}`, <InfraView data={data} go={go} tab={t} />]),
  ...['traffic', 'instagram', 'posts', 'calendar', 'seo', 'search', 'speed', 'campaigns', 'leads'].map((t) => [`marketing ${t}`, <MarketingView data={data} go={go} tab={t} />]),
  ...['profile', 'projects', 'skills', 'experience', 'education', 'certifications'].map((t) => [`portfolio ${t}`, <PortfolioEditor data={data} go={go} tab={t} />]),
  ...['aarambh', 'table-tap', 'media-man', 'splinkpro'].map((s) => [`project ${s}`, <ProjectView project={projects.find((p) => p.slug === s)} data={data} go={go} />]),
])('%s renders', (name, el) => {
  const { container } = render(el)
  expect(container.textContent.length).toBeGreaterThan(20)
})

test('alerts are computed', () => {
  const { computeAlerts } = require('./alerts')
  const a = computeAlerts(data)
  const titles = a.map((x) => `${x.severity}:${x.title}`)
  console.log(titles.join('\n'))
  expect(titles.some((t) => t.startsWith('critical:Supabase tt is paused'))).toBe(true)
  expect(titles.some((t) => t.includes('editiontv.com is down'))).toBe(true)
})

test('heartbeats: a quiet server alerts, a quiet browser does not', () => {
  const { computeAlerts, heartbeats, heartbeatHours } = require('./alerts')
  const state = Object.fromEntries(heartbeats(data.docs).map((h) => [h.id, h.state]))
  expect(state).toEqual({ 'hb-aarambh--api': 'up', 'hb-aarambh--worker': 'silent', 'hb-sanero--web': 'idle' })
  const hb = computeAlerts(data).filter((x) => x.kind === 'heartbeat')
  expect(hb.map((x) => x.title)).toEqual([expect.stringMatching(/worker stopped sending heartbeats/)])
  const { cells, uptime } = heartbeatHours(heartbeats(data.docs).find((h) => h.id === 'hb-aarambh--api'))
  expect(cells).toHaveLength(24)
  expect(uptime).toBeGreaterThan(0)
  expect(uptime).toBeLessThan(100)
  render(<InfraView data={data} go={go} tab="heartbeats" />)
  expect(screen.getByText('went quiet · 1h ago')).toBeTruthy()
})

test('campaign spend counts as a cost, spread over its months', () => {
  expect(campaignMonths({ start: '2026-10-20', end: '2026-12-05' })).toEqual(['2026-10', '2026-11', '2026-12'])
  expect(campaignMonths({ start: '2026-10-20' })).toEqual(['2026-10'])
  const p = { expenses: [], campaigns: [{ start: '2026-10-01', end: '2026-11-30', spent: 2000 }] }
  expect(costIn(p, '2026-10')).toBe(1000)
  expect(costIn(p, '2026-12')).toBe(0)
})

test('leads are matched to projects by site', () => {
  const [lead] = leadsFrom(data.docs)
  expect(leadProject(lead, projects)?.slug).toBe('sanero')
  expect(leadProject({ site: 'www.sanero.in' }, projects)?.slug).toBe('sanero')
  expect(leadProject({ site: 'unknown.example' }, projects)).toBeNull()
})

test('tracked links carry clean utm tags', () => {
  expect(utmUrl({ host: 'sanero.in', path: 'offers', source: 'Instagram', medium: 'social', campaign: 'Diwali Offer!', content: '' }))
    .toBe('https://sanero.in/offers?utm_source=instagram&utm_medium=social&utm_campaign=diwali-offer')
  expect(utmUrl({ host: '' })).toBe('')
})

test('follow-ups are due on or after their date, only while the lead is open', () => {
  expect(followUpDue({ status: 'contacted', followUp: '2026-11-10' }, '2026-11-15')).toBe(true)
  expect(followUpDue({ status: 'new', followUp: '2026-11-15' }, '2026-11-15')).toBe(true)
  expect(followUpDue({ status: 'new', followUp: '2026-11-16' }, '2026-11-15')).toBe(false)
  expect(followUpDue({ status: 'won', followUp: '2026-11-10' }, '2026-11-15')).toBe(false)
  expect(replyText({ name: 'Asha Rao' }, { name: 'Sanero' })).toMatch(/^Hi Asha, thanks for getting in touch about Sanero\./)
})

test('leads tab flags an overdue follow-up and offers a prefilled reply', () => {
  const docs = { ...data.docs, 'lead-2': { kind: 'lead', status: 'contacted', name: 'Ravi', phone: '9876543210', site: 'sanero.in', followUp: '2020-01-01', createdAt: Date.now() - 1000 } }
  render(<MarketingView data={{ ...data, docs }} go={go} tab="leads" />)
  expect(screen.getByText('Follow up · 2020-01-01')).toBeTruthy()
  fireEvent.click(screen.getByText('Ravi'))
  expect(screen.getByText('Reply on WhatsApp').closest('a').getAttribute('href')).toMatch(/^https:\/\/wa\.me\/919876543210\?text=Hi%20Ravi/)
})

test('speed tab shows saved PageSpeed runs with the change since last time', () => {
  const runs = [{ at: Date.now() - 864e5, performance: 90 }, { at: Date.now(), performance: 72, seo: 100, accessibility: 95, bestPractices: 100, lcp: 3100, cls: 0.02, tbt: 120, field: null }]
  render(<MarketingView data={{ ...data, docs: { ...data.docs, vitals: { kind: 'vitals', sites: [{ host: 'sanero.in', runs }] } } }} go={go} tab="speed" />)
  expect(screen.getByText('72')).toBeTruthy()
  expect(screen.getByText(/-18/)).toBeTruthy()
  expect(screen.getByText('3.1s')).toBeTruthy()
})

test('seo issues flag the basics', () => {
  const titles = seoIssues({ status: 200, robots: 'noindex', title: null, description: 'x'.repeat(200) }).map((i) => i.text)
  expect(titles).toEqual(expect.arrayContaining(['Home page is noindex', 'No <title>', 'Description is 200 chars (keep ≤ 160)', 'No sitemap.xml']))
  expect(seoIssues({ error: 'timeout' })[0].tone).toBe('red')
})

test('linkedin page shows replies, both campaigns and request caps', () => {
  // As vp-monitor's linkedin route stores it, with its sample day moved to today.
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
  const li = JSON.parse(JSON.stringify(require('./__fixtures__/linkedin.json')).replaceAll('2026-01-15', day))
  render(<LinkedInView data={{ ...data, docs: { ...data.docs, linkedin: li } }} />)
  expect(screen.getByText('Needs your reply · 2')).toBeTruthy()
  expect(screen.getByText('Please send your CV')).toBeTruthy()
  expect(screen.getByText('visa and location??')).toBeTruthy()
  expect(screen.getByText('4 / 15')).toBeTruthy()
  expect(screen.getByText('Old campaign · not accepted · 1')).toBeTruthy()
  render(<LinkedInView data={{ ...data, docs: {} }} />)
  expect(screen.getByText(/No LinkedIn data yet/)).toBeTruthy()
})

test('instagram tab shows the account and its posts', async () => {
  const account = {
    account: 'tabletap', username: 'tabletap.in', followers: 1200, follows: 10, mediaCount: 40, insights: { reach: 5000 },
    posts: [{ id: '1', caption: 'Menu QR launch', type: 'REEL', permalink: 'https://instagram.com/p/1', at: '2026-11-01T10:00:00Z', likes: 50, comments: 4, reach: 900 }],
  }
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ accounts: [account, { account: 'sanero', notConfigured: true }] }) }))
  render(<MarketingView data={data} go={go} tab="instagram" />)
  expect(await screen.findByText('@tabletap.in')).toBeTruthy()
  expect(screen.getAllByText('Menu QR launch').length).toBe(2)
  expect(screen.getByText('4.5%')).toBeTruthy()
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({}) }))
})

test('portfolio content round-trips through the public endpoint into the site', () => {
  const draft = builtInContent()
  expect(draft.projects.length).toBeGreaterThan(5)
  expect(draft.certifications[0].icon).toBe('award')
  draft.projects[0] = { ...draft.projects[0], title: 'New thing', live: null, hidden: false }
  draft.projects[1] = { ...draft.projects[1], hidden: true }
  draft.skills = [{ category: 'Go stack', skills: ['Go', 'gRPC'] }]
  draft.profile.title = 'SRE | Platform'
  const site = mergeContent(JSON.parse(JSON.stringify(draft)))
  expect(site.projects[0].title).toBe('New thing')
  expect(site.projects[0].live).toBeNull()
  expect(site.projects).toHaveLength(draft.projects.length - 1)
  expect(site.skillCategories).toEqual([{ category: 'Go stack', skills: ['Go', 'gRPC'] }])
  expect(site.personalInfo.title).toBe('SRE | Platform')
  expect(site.personalInfo.name.full).toBe('Vishal Panwar')
  expect(typeof site.certifications[0].icon).not.toBe('string')
  // Nothing published: the built-in data, unchanged.
  const fallback = mergeContent({})
  expect(fallback.projects.length).toBe(builtInContent().projects.length)
  expect(fallback.workExperience[0].company).toBe('Bluecopa')
})

test('portfolio editor explains a Firestore read failure instead of loading forever', () => {
  render(<PortfolioEditor data={{ ...data, docsReady: true, docsError: 'permission-denied' }} go={go} tab="projects" />)
  expect(screen.getByText(/can't load or save/)).toBeTruthy()
})

// The admin API's answer for one pipeline collection.
const pipelineApi = () => {
  global.fetch = jest.fn(async (url) => {
    const name = new URL(url, 'https://x').searchParams.get('name') || ''
    return { ok: true, json: async () => ({ rows: name.endsWith('_posts') ? [POST(name)] : name.endsWith('_runs') ? RUNS(name) : [], next: null }) }
  })
}

test('posts tab lists pipeline posts from both brands', async () => {
  pipelineApi()
  render(<MarketingView data={data} go={go} tab="posts" />)
  expect(await screen.findByText('tabletap_posts sample post')).toBeTruthy()
  expect(await screen.findByText('media_posts sample post')).toBeTruthy()
})

test('posts tab shows the first posts while older ones load, and totals once all are in', async () => {
  let release
  const gate = new Promise((r) => { release = r })
  global.fetch = jest.fn(async (url) => {
    const p = new URL(url, 'https://x').searchParams
    const name = p.get('name') || ''
    if (!name.endsWith('_posts')) return { ok: true, json: async () => ({ rows: [] }) }
    if (!p.get('page')) return { ok: true, json: async () => ({ rows: [POST(name)], next: 'two' }) }
    await gate
    return { ok: true, json: async () => ({ rows: [{ ...POST(name), id: `${name}-2`, title: `${name} older post` }], next: null }) }
  })
  render(<MarketingView data={data} go={go} tab="posts" />)
  expect(screen.getByRole('status').textContent).toBe('Loading posts…')
  expect(await screen.findByText('tabletap_posts sample post')).toBeTruthy()
  expect(await screen.findByText(/2 so far/)).toBeTruthy()
  expect(screen.queryByText('media_posts older post')).toBeNull()
  release()
  expect(await screen.findByText('media_posts older post')).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
})

test('posts tab asks for a picture only when its card comes into view', async () => {
  const real = global.IntersectionObserver
  const cards = []
  global.IntersectionObserver = class { constructor(cb) { this.cb = cb } observe(el) { cards.push({ el, show: () => this.cb([{ isIntersecting: true }]) }) } unobserve() {} disconnect() {} }
  const asked = []
  global.fetch = jest.fn(async (url) => {
    const p = new URL(url, 'https://x').searchParams
    const name = p.get('name') || ''
    if (p.get('thumbs')) { if (p.get('thumbs').includes('-pic')) asked.push(`${name}:${p.get('thumbs')}`); return { ok: true, json: async () => ({ thumbs: { [p.get('thumbs')]: 'data:image/webp;base64,AA' } }) } }
    return { ok: true, json: async () => ({ rows: name.endsWith('_posts') ? [{ ...POST(name), id: `${name}-pic` }] : [], next: null }) }
  })
  try {
    const { container } = render(<MarketingView data={data} go={go} tab="posts" />)
    await screen.findByText('media_posts sample post')
    await screen.findByText('tabletap_posts sample post')
    await new Promise((r) => setTimeout(r, 120))
    expect(asked).toEqual([])
    cards.find((c) => c.el.textContent.includes('media_posts sample post')).show()
    await waitFor(() => expect(container.querySelectorAll('img[src^="data:image/webp"]').length).toBe(1))
    expect(asked).toEqual(['media_posts:media_posts-pic'])
  } finally { global.IntersectionObserver = real }
})

test('logs tab lists run records from both brands and opens a full log', async () => {
  pipelineApi()
  render(<MarketingView data={data} go={go} tab="logs" />)
  expect(await screen.findByText('✅ tabletap_runs posted')).toBeTruthy()
  expect(screen.getByText('Prepare failed: media_runs hosts down')).toBeTruthy()
  fireEvent.click(screen.getByText('Failures only'))
  expect(screen.queryByText('✅ tabletap_runs posted')).toBeNull()
  fireEvent.click(screen.getByText('Prepare failed: media_runs hosts down'))
  expect(screen.getByText('[imagehost] uguu failed, trying next: fetch failed')).toBeTruthy()
})

test('best time groups posts by IST day and 3-hour block, and needs two posts to pick a winner', () => {
  // 2026-11-16 is a Monday; 13:00Z is 6:30pm IST.
  expect(slotOf('2026-11-16T13:00:00Z')).toEqual({ day: 0, block: 18 })
  const posts = [
    { at: '2026-11-16T13:00:00Z', likes: 40, comments: 10, type: 'REEL' },
    { at: '2026-11-23T13:30:00Z', likes: 30, comments: 0, type: 'REEL' },
    { at: '2026-11-18T04:00:00Z', likes: 500, comments: 0, type: 'IMAGE' }, // one viral Wednesday morning post
    { at: '2026-11-19T04:00:00Z', likes: 5, comments: 1, type: 'IMAGE' },
  ]
  const t = bestTimes(posts)
  expect(t.bestSlot).toMatchObject({ key: '0-18', n: 2, avg: 40 })
  expect(t.grid['2-9']).toEqual({ avg: 500, n: 1 })
  expect(t.bestBlock.key).toBe('9') // Wed + Thu mornings average 253
  expect(formatStats(posts).map((f) => f.label)).toEqual(['Post', 'Reel'])
})

test('combined heatmap weighs each post against its own account', () => {
  const at = '2026-11-16T13:00:00Z'
  const rel = relativePosts([
    { key: 'big', label: 'Big', posts: [{ at, likes: 1000 }, { at, likes: 3000 }] },
    { key: 'small', label: 'Small', posts: [{ at, likes: 10 }, { at, likes: 30 }] },
  ])
  expect(rel.map((p) => p.rel)).toEqual([0.5, 1.5, 0.5, 1.5])
  expect(relativePosts([{ key: 'none', label: 'None', posts: [{ at, likes: 0 }] }])).toEqual([])
})

test('instagram tab opens on the combined heatmap when two accounts load', async () => {
  const posts = (n, base) => Array.from({ length: n }, (_, i) => ({ id: `${base}${i}`, type: i % 2 ? 'REEL' : 'IMAGE', permalink: 'https://instagram.com/p/x', at: `2026-11-${10 + i}T13:00:00Z`, likes: base + i, comments: 1 }))
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ accounts: [
    { account: 'tabletap', username: 'table_tap.in', followers: 1200, posts: posts(6, 100) },
    { account: 'sanero', username: 'saneromedia', followers: 300, posts: posts(5, 10) },
  ] }) }))
  render(<MarketingView data={data} go={go} tab="instagram" />)
  expect(await screen.findByText(/all accounts · 11 posts/)).toBeTruthy()
  expect(screen.getByText('vs account average')).toBeTruthy()
  fireEvent.click(screen.getByText('Table Tap'))
  expect(await screen.findByText('@table_tap.in')).toBeTruthy()
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({}) }))
})

test('follower series keeps the window and reports the change', () => {
  const day = (n) => new Date(Date.now() + 5.5 * 3600e3 - n * 86400e3).toISOString().slice(0, 10)
  const s = followerSeries({ [day(100)]: 800, [day(20)]: 1000, [day(10)]: 1040, [day(0)]: 1100 }, 30)
  expect(s.points.map((p) => p.n)).toEqual([1000, 1040, 1100])
  expect(s.change).toBe(100)
  expect(followerSeries({ [day(0)]: 5 }, 30).change).toBe(null)
})

test('plans link to the published post they became', () => {
  const post = (id, brandKey, publishedAt, title) => ({ id, brandKey, state: 'published', publishedAt, title, caption: '' })
  const posts = [
    post('a', 'sanero', '2026-11-13T12:00:00Z', 'Five creator contracts every D2C brand needs'),
    post('b', 'tabletap', '2026-11-13T12:00:00Z', 'Sold out dilemma'),
    post('c', 'sanero', '2026-11-14T12:00:00Z', 'Something unrelated entirely'),
  ]
  const plan = { brand: 'sanero', date: '2026-11-13', title: 'creator contracts', caption: '' }
  expect(matchPlan(plan, posts, new Set())?.id).toBe('a')
  expect(matchPlan(plan, posts, new Set(['a']))).toBe(null) // a day off needs similar captions
  expect(matchPlan({ ...plan, date: '2026-11-12' }, posts, new Set())?.id).toBe('a')
  expect(plansFrom({ 'plan-1': { kind: 'plan', date: '2026-12-01' }, 'plan-0': { kind: 'plan', date: '2026-11-01' }, 'lead-1': { kind: 'lead' } }).map((p) => p.id)).toEqual(['plan-0', 'plan-1'])
})

test('calendar shows a plan and marks it posted', () => {
  const d = { ...data, docs: { ...data.docs, 'plan-x': { kind: 'plan', brand: 'sanero', date: new Date().toISOString().slice(0, 10), title: 'Contracts carousel', caption: 'draft', postId: 'media_posts-1' } } }
  render(<MarketingView data={d} go={go} tab="calendar" />)
  expect(screen.getAllByText(/Contracts carousel/).length).toBeGreaterThan(0)
  expect(screen.getByText('Posted as planned')).toBeTruthy()
})

test('jobs are listed SDE-at-multinationals first', () => {
  render(<JobsView />)
  expect(screen.getByText('Staff Software Engineer, Search Evals')).toBeTruthy()
  expect(screen.getByText('Software Developer - Confluent')).toBeTruthy()
  expect(screen.getByText('6+ yrs')).toBeTruthy()
  expect(screen.queryByText('Support Escalation Engineer - CSP')).toBeNull()
  expect(screen.queryByText('Software Engineer, Backend (3-5 years)')).toBeNull()
  fireEvent.click(screen.getByText('All openings'))
  expect(screen.getByText('Support Escalation Engineer - CSP')).toBeTruthy()
  fireEvent.click(screen.getByText('Software Developer - Confluent'))
  expect(screen.getByDisplayValue('Referral from Riya')).toBeTruthy()
  expect(screen.getByText('Apply on Confluent')).toBeTruthy()
})

test('alert level per project decides how a down site is reported', () => {
  const { computeAlerts } = require('./alerts')
  expect(alertLevel({ status: 'live' })).toBe('critical')
  expect(alertLevel({ status: 'building' })).toBe('digest')
  expect(alertLevel({ status: 'live', alerts: 'off' })).toBe('off')
  const down = { 'a.test': { host: 'a.test', up: false, error: 'ENOTFOUND' } }
  const base = { ...data, checks: down }
  const sev = (p) => computeAlerts({ ...base, projects: [{ ...p, slug: 'a', name: 'A', domains: ['a.test'] }] }).find((x) => x.kind === 'site')?.severity
  expect(sev({ status: 'live' })).toBe('critical')
  expect(sev({ status: 'live', alerts: 'digest' })).toBe('warning')
  expect(sev({ status: 'building', alerts: 'critical' })).toBe('critical')
  expect(sev({ status: 'live', alerts: 'off' })).toBeUndefined()
})

test('contact details, links and page text round-trip through published content', () => {
  const { socialLinks, contactLinks, sectionContent, personalInfo } = require('../data')
  const fromDb = mergeContent(JSON.parse(JSON.stringify(builtInContent())))
  expect(fromDb.socialLinks.map((l) => l.url)).toEqual(socialLinks.map((l) => l.url))
  expect(fromDb.contactLinks.map((l) => l.link).sort()).toEqual(contactLinks.map((l) => l.link).sort())
  expect(fromDb.sectionContent.about.content).toEqual(sectionContent.about.content)
  expect(fromDb.personalInfo.contact.email).toBe(personalInfo.contact.email)
  const edited = mergeContent({
    contact: { email: 'new@x.test', phone: '+1 555 0100' },
    links: [{ kind: 'github', label: 'GitHub', url: 'https://github.com/new', social: true, contact: false }],
    text: { heroDescription: 'Hello', about: ['One', 'Two'] },
  })
  expect(edited.personalInfo.contact.phoneLink).toBe('tel:+15550100')
  expect(edited.socialLinks).toHaveLength(1)
  expect(edited.contactLinks).toHaveLength(0)
  expect(edited.externalLinks.github).toBe('https://github.com/new')
  expect(edited.sectionContent.hero.description).toBe('Hello')
  expect(edited.sectionContent.about.content).toEqual(['One', 'Two'])
  expect(edited.sectionContent.skills.title).toBe(sectionContent.skills.title)
})

test('footer links my apps, from published content or the built-in list', () => {
  const Footer = require('../Sections/Footer').default
  render(<Footer />)
  for (const [name, url] of [['Learn', 'https://learn.vishalpanwar.in'], ['Docs', 'https://docs.vishalpanwar.in'], ['Stacky', 'https://stacky.vishalpanwar.in']]) {
    expect(screen.getByText(name).closest('a').getAttribute('href')).toBe(url)
  }
  expect(mergeContent({ apps: [{ label: 'X', url: 'https://x.test', note: '' }] }).appLinks).toHaveLength(1)
})

test('Apps section invites visitors to use each app', () => {
  // framer-motion's whileInView needs IntersectionObserver, which jsdom lacks
  global.IntersectionObserver ||= class { observe() {} unobserve() {} disconnect() {} }
  const Apps = require('../Sections/Apps').default
  render(<Apps />)
  expect(document.getElementById('apps').textContent).toMatch(/Try\s*My\s*Apps/)
  expect(screen.getByText('Start learning').closest('a').getAttribute('href')).toBe('https://learn.vishalpanwar.in')
  expect(screen.getByText('Open Docs').closest('a').getAttribute('href')).toBe('https://docs.vishalpanwar.in')
  expect(screen.getByText('Try Stacky').closest('a').getAttribute('href')).toBe('https://stacky.vishalpanwar.in')
})

test('project logos: own URL, built-in file, or initials', () => {
  const { ProjectLogo } = require('./ui')
  const { container: a } = render(<ProjectLogo project={{ slug: 'table-tap', name: 'Table Tap', status: 'live' }} />)
  expect(a.querySelector('img').getAttribute('src')).toBe('/logos/table-tap.png')
  const { container: b } = render(<ProjectLogo project={{ slug: 'x', name: 'X', logo: 'https://x.test/l.png' }} />)
  expect(b.querySelector('img').getAttribute('src')).toBe('https://x.test/l.png')
  const { container: c } = render(<ProjectLogo project={{ slug: 'media-man', name: 'Media man' }} />)
  expect(c.querySelector('img')).toBeNull()
  expect(c.textContent).toBe('MM')
})

test('docs admin: people with access, and the Docs page renders', async () => {
  const docsData = {
    site: 'https://docs.vishalpanwar.in',
    docs: [{ slug: 'plan', title: 'Plan', visibility: 'protected', workspace: 'team', sharedWith: ['c@x.com'], url: 'https://docs.vishalpanwar.in/plan', photos: 1, files: 0, bytes: 0 },
      { slug: 'faq', title: 'FAQ', visibility: 'public', workspace: '', sharedWith: [], url: 'https://docs.vishalpanwar.in/faq', photos: 0, files: 0, bytes: 0 }],
    workspaces: [{ id: 'team', name: 'Team', description: '', members: ['a@b.com', '@acme.io'], docs: ['plan'], link: 'https://docs.vishalpanwar.in/#team' }],
    storage: { photos: 1, files: 0, fileBytes: 0 },
    access: { locked: false, blocked: ['z@q.com'] },
    users: { total: 2, owners: [{ email: 'me@x.com', name: 'Me Owner', role: 'owner', createdAt: 1, lastLoginAt: Date.now() }], withoutAccess: [{ email: 'v@x.com', name: 'Visitor', photo: '', createdAt: 1, lastLoginAt: Date.now(), blocked: false, role: 'admin', apps: ['Sanero admin', 'Learn'], learn: { done: 12 } }] },
  }
  docsData.people = [
    { who: '@acme.io', kind: 'domain', workspaces: ['team'], docs: [] },
    { who: 'a@b.com', kind: 'person', workspaces: ['team'], docs: [] },
    { who: 'c@x.com', kind: 'person', workspaces: [], docs: ['plan'] },
  ]
  const dataModule = require('./data')
  const spy = jest.spyOn(dataModule, 'api').mockResolvedValue(docsData)
  const DocsView = require('./DocsView').default
  render(<DocsView go={() => {}} tab="people" />)
  expect(await screen.findByText('c@x.com')).toBeTruthy()
  expect(screen.getByText('whole company')).toBeTruthy()
  expect(screen.getByText('Lock all sharing')).toBeTruthy()
  expect(screen.getByText('z@q.com')).toBeTruthy()
  expect(screen.getByText('Visitor')).toBeTruthy()
  expect(screen.getByText('Me Owner')).toBeTruthy()
  expect(screen.getByText('Owner · full access')).toBeTruthy()
  expect(screen.getAllByText('Block from Docs').length).toBeGreaterThan(0)
  expect(screen.getByText('Sanero admin')).toBeTruthy()
  expect(screen.getByText('Learn · 12 done')).toBeTruthy()
  spy.mockRestore()
})

test('Jobs section shows failed and late jobs first', () => {
  const { JobHealth } = require('./AlertRouting')
  const now = Date.now()
  const laptop = { at: new Date().toISOString(), jobs: [
    { id: 'hermes:a', name: 'naukri_auto_apply', kind: 'hermes', enabled: true, ok: false, error: 'login expired', lastRun: now - 60e3, nextRun: now + 3600e3 },
    { id: 'hermes:b', name: 'x_daily_review', kind: 'hermes', enabled: true, ok: true, lastRun: now - 86400e3, nextRun: now - 3 * 3600e3 },
    { id: 'timer:c', name: 'media-man@sanero', kind: 'systemd', enabled: true, ok: true, lastRun: now - 3600e3, nextRun: now + 3600e3 },
  ] }
  render(<JobHealth laptop={laptop} />)
  expect(screen.getByText('failed')).toBeTruthy()
  expect(screen.getByText('late')).toBeTruthy()
  expect(screen.getByText('login expired')).toBeTruthy()
  expect(screen.queryByText(/media-man sanero/)).toBeNull()
})

test('Reminders card shows each dose with her reply', () => {
  const { Reminders } = require('./AlertRouting')
  const now = Date.now()
  const laptop = { at: new Date().toISOString(), reminders: [{ name: 'Medicines', to: '919000000000', enabled: true, days: [
    { date: '2026-11-29', rows: [
      { slot: '10:00', title: 'White tablet (morning)', state: 'taken', sentAt: now - 4e6, reply: 'done', replyAt: now - 3.9e6 },
      { slot: '12:00', title: 'Red tablet (morning)', state: 'no reply', sentAt: now - 2e6, reply: '', replyAt: null },
      { slot: '13:00', title: 'Syrup (afternoon)', state: 'not taken', sentAt: now - 1e6, reply: 'baad me', replyAt: now - 9e5 },
      { slot: '21:00', title: 'White tablet (night)', state: 'later', sentAt: null, reply: '', replyAt: null },
      { slot: '23:00', title: 'Red tablet (night)', state: 'waiting', sentAt: now - 1e6, nudges: 2, reply: '', replyAt: null },
    ] },
    { date: '2026-11-28', rows: [{ slot: '10:00', title: 'White tablet (morning)', state: 'not sent', sentAt: null, reply: '', replyAt: null }] },
  ] }] }
  render(<Reminders laptop={laptop} />)
  expect(screen.getByText('Reminders · Medicines')).toBeTruthy()
  expect(screen.getByText('1 of 4 confirmed')).toBeTruthy()
  expect(screen.getByText('waiting')).toBeTruthy()
  expect(screen.getByText(/2 nudges/)).toBeTruthy()
  expect(screen.getByText(/^“done” ·/)).toBeTruthy()
  expect(screen.getByText('not taken')).toBeTruthy()
  expect(screen.queryByText('Yesterday')).toBeNull() // nothing was sent that day
})

test('Reminders card is absent without reminder data', () => {
  const { Reminders } = require('./AlertRouting')
  const { container } = render(<Reminders laptop={{ at: new Date().toISOString() }} />)
  expect(container.innerHTML).toBe('')
})

test('Indexing panel lists pages, not-indexed first', () => {
  const doc = { kind: 'seo-indexing', updatedAt: Date.now(), total: 3, indexed: 1, sitemapSubmittedAt: Date.now(), indexNow: { sent: 3, at: Date.now() }, errors: [],
    urls: [
      { url: 'https://vishalpanwar.in/', verdict: 'PASS', inspectedAt: Date.now() },
      { url: 'https://vishalpanwar.in/hire', verdict: 'NEUTRAL', coverage: 'Discovered - currently not indexed', inspectedAt: Date.now() },
      { url: 'https://vishalpanwar.in/work' },
    ] }
  expect(indexingRows(doc).map((r) => [r.path, r.label])).toEqual([['/work', 'Not checked yet'], ['/hire', 'Not indexed'], ['/', 'Indexed']])
  expect(indexingRows(null)).toEqual([])
  render(<MarketingView data={{ ...data, docs: { ...data.docs, 'seo-indexing': doc } }} go={go} tab="seo" />)
  screen.getByText('Indexing · vishalpanwar.in')
  screen.getByText('1/3')
  screen.getByText('Discovered - currently not indexed')
})

test('page views are matched to a project by its domains', () => {
  const { trafficFor } = require('./IntegrationSections')
  const day = new Date().toISOString().slice(0, 10)
  const traffic = { data: { projects: { prj_1: { daily: { [day]: 2 } } }, hosts: { 'site.in': { daily: { [day]: 5 } }, 'other.in': { daily: { [day]: 9 } } } } }
  const t = trafficFor({ domains: ['Site.in', 'www.site.in'], vercelProjects: [{ id: 'prj_1' }] }, traffic)
  expect([t.total, t.tracked, t.daily[29]]).toEqual([7, true, 7])
  expect(trafficFor({ domains: ['none.in'], vercelProjects: [] }, traffic).tracked).toBe(false)
})
