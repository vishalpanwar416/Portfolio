// Service heartbeats: every backend, worker, job and frontend that reports to
// /api/admin/heartbeat, grouped by project. The docs arrive live from
// Firestore; a timer re-renders so "2m ago" and "went quiet" stay true while
// the page is open.
import { useEffect, useState } from 'react'
import { Activity, BellOff, Check, Copy, HeartPulse, Trash2, TriangleAlert } from 'lucide-react'
import { heartbeatHours, heartbeats } from './alerts'
import { removeDoc, saveDoc, timeAgo } from './data'
import { Badge, ConnectHint, Empty, ProjectLogo, Section, cx } from './ui'

const ENDPOINT = 'https://admin.vishalpanwar.in/api/admin/heartbeat'

const STATE = {
  up: { label: 'beating', dot: 'bg-emerald-400', text: 'text-emerald-300' },
  degraded: { label: 'degraded', dot: 'bg-amber-400', text: 'text-amber-300' },
  silent: { label: 'went quiet', dot: 'bg-red-500', text: 'text-red-300' },
  idle: { label: 'no visitors', dot: 'bg-zinc-600', text: 'text-zinc-500' },
}

const interval = (s) => (s < 120 ? `${s}s` : s < 7200 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)}h`)

function useTick(ms = 30e3) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), ms)
    return () => clearInterval(t)
  }, [ms])
}

/** 24 cells, one per hour: green on time, amber patchy, red missed. */
function HourStrip({ hb }) {
  const { cells } = heartbeatHours(hb)
  const missed = hb.source === 'server' ? 'bg-red-500/60' : 'bg-white/[0.06]'
  return (
    <div className="flex h-4 w-full gap-[2px]" aria-label="Beats per hour over the last 24 hours">
      {cells.map((c) => (
        <div
          key={c.t}
          title={`${new Date(c.t).toLocaleString('en-IN', { weekday: 'short', hour: 'numeric' })}: ${c.share === null && !c.n ? 'not reporting yet' : `${c.n} ${c.n === 1 ? 'beat' : 'beats'}`}`}
          className={cx('flex-1 rounded-[2px]', c.share === null ? 'bg-white/[0.04]' : c.share >= 0.9 ? 'bg-emerald-400/70' : c.share > 0 ? 'bg-amber-400/60' : missed)}
        />
      ))}
    </div>
  )
}

function Row({ hb, compact }) {
  const st = STATE[hb.state]
  const { uptime } = heartbeatHours(hb)
  const meta = Object.entries(hb.meta || {})
  const remove = () => {
    if (window.confirm(`Stop tracking ${hb.project} ${hb.service}? It comes back if the service beats again.`)) removeDoc(hb.id)
  }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className={cx('h-2 w-2 shrink-0 rounded-full', st.dot, hb.state === 'up' && 'shadow-[0_0_8px_rgba(52,211,153,0.7)]')} />
        <span className="min-w-0 truncate font-medium text-zinc-100">{hb.name || hb.service}</span>
        <Badge>{hb.type}</Badge>
        {hb.env && hb.env !== 'production' && <Badge tone="sky">{hb.env}</Badge>}
        {hb.muted && <Badge tone="zinc">alerts off</Badge>}
        <span className={cx('ml-auto shrink-0 text-xs', st.text)}>{st.label} · {timeAgo(hb.at)}</span>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <div className="min-w-0 flex-1"><HourStrip hb={hb} /></div>
        <span className={cx('w-14 shrink-0 text-right text-xs tabular-nums', uptime !== null && uptime < 95 ? 'text-amber-300' : 'text-zinc-400')}>{uptime === null ? '—' : `${uptime}%`}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
        <span>every {interval(hb.every)}</span>
        {hb.source === 'browser' && <span>from visitors’ browsers</span>}
        {hb.host && <span className="truncate">{hb.host}</span>}
        {hb.version && <code className="text-zinc-400">{hb.version}</code>}
        {meta.map(([k, v]) => <span key={k}>{k} <span className="tabular-nums text-zinc-300">{v}</span></span>)}
        {hb.message && <span className={hb.state === 'degraded' ? 'text-amber-300' : ''}>{hb.message}</span>}
        {!compact && (
          <span className="ml-auto flex items-center gap-1">
            {hb.source === 'server' && (
              <button onClick={() => saveDoc(hb.id, { muted: !hb.muted })} className="rounded-md p-1 text-zinc-600 hover:bg-white/[0.06] hover:text-zinc-200" title={hb.muted ? 'Alert me again when this goes quiet' : 'Don’t alert me about this one'} aria-label={hb.muted ? 'Turn alerts on' : 'Turn alerts off'}>
                <BellOff size={13} className={hb.muted ? 'text-amber-300' : ''} />
              </button>
            )}
            <button onClick={remove} className="rounded-md p-1 text-zinc-600 hover:bg-white/[0.06] hover:text-red-300" title="Stop tracking" aria-label={`Stop tracking ${hb.service}`}><Trash2 size={13} /></button>
          </span>
        )}
      </div>
    </li>
  )
}

// ── how to send one ────────────────────────────────────

const snippets = (project) => ({
  curl: `curl -fsS -X POST ${ENDPOINT} \\
  -H "Authorization: Bearer $HEARTBEAT_SECRET" \\
  -H "Content-Type: application/json" \\
  -d '{"project":"${project}","service":"api","type":"backend","every":300}'`,
  node: `// heartbeat.js — call startHeartbeat() once when the server boots.
const URL = '${ENDPOINT}'

export function startHeartbeat({ project = '${project}', service = 'api', type = 'backend', every = 300, check } = {}) {
  const beat = async () => {
    let health = {}
    try { health = (await check?.()) || {} } catch (e) { health = { status: 'degraded', message: String(e.message || e) } }
    try {
      await fetch(URL, {
        method: 'POST',
        headers: { Authorization: \`Bearer \${process.env.HEARTBEAT_SECRET}\`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ project, service, type, every, env: process.env.NODE_ENV, version: process.env.GIT_SHA, ...health }),
        signal: AbortSignal.timeout(10000),
      })
    } catch { /* the dashboard being down must never hurt the app */ }
  }
  beat()
  setInterval(beat, every * 1000).unref()
}

// check() is optional: return { status: 'degraded', message } when a
// dependency is failing, and { meta: { p95: 120, queue: 3 } } to show numbers.`,
  browser: `// For a frontend with no server of its own. No secret: the dashboard
// accepts it only from a page on one of the project's domains.
const KEY = 'hb:${project}:web'
function beat() {
  if (document.visibilityState !== 'visible') return
  if (Date.now() - Number(localStorage.getItem(KEY) || 0) < 5 * 60e3) return
  localStorage.setItem(KEY, String(Date.now()))
  navigator.sendBeacon('${ENDPOINT}', JSON.stringify({ project: '${project}', service: 'web', every: 300 }))
}
beat()
setInterval(beat, 60e3)`,
})

const TABS = [['curl', 'curl / cron'], ['node', 'Node backend'], ['browser', 'Browser']]

function HowTo({ projects, configured, open: startOpen }) {
  const [open, setOpen] = useState(startOpen)
  const [tab, setTab] = useState('curl')
  const [project, setProject] = useState(projects[0]?.slug || 'my-project')
  const [copied, setCopied] = useState(false)
  const code = snippets(project)[tab]
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* clipboard blocked */ }
  }
  return (
    <Section
      title="Add a heartbeat to a service"
      action={<button onClick={() => setOpen((o) => !o)} className="text-xs text-zinc-500 hover:text-zinc-200">{open ? 'Hide' : 'Show how'}</button>}
    >
      {!open ? (
        <p className="text-sm text-zinc-500">A service calls one URL on a timer. It shows up here on its first beat, and you get a message when it stops.</p>
      ) : (
        <div className="space-y-3">
          {configured === false && (
            <ConnectHint>
              Servers sign their beats with a shared secret that isn’t set yet. Add <code>HEARTBEAT_SECRET</code> (any long random string) to this project on Vercel and redeploy, then give each service the same value.
            </ConnectHint>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-lg border border-white/[0.08] p-0.5">
              {TABS.map(([k, label]) => (
                <button key={k} onClick={() => setTab(k)} className={cx('rounded-md px-2.5 py-1 text-xs', tab === k ? 'bg-white/[0.1] text-white' : 'text-zinc-500 hover:text-zinc-200')}>{label}</button>
              ))}
            </div>
            <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project" className="rounded-lg border border-white/[0.08] bg-black/40 px-2 py-1 text-xs text-zinc-300">
              {projects.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
            </select>
            <button onClick={copy} className="ml-auto flex items-center gap-1.5 rounded-lg border border-white/[0.08] px-2.5 py-1 text-xs text-zinc-300 hover:bg-white/[0.06]">
              {copied ? <Check size={12} /> : <Copy size={12} />}{copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="max-h-80 overflow-auto rounded-xl bg-black/50 p-3 font-mono text-[11.5px] leading-relaxed text-zinc-300">{code}</pre>
          <ul className="space-y-1 text-xs text-zinc-500">
            <li><code className="text-zinc-400">project</code> is the project’s slug here; <code className="text-zinc-400">service</code> is any name (api, worker, web). One row per pair.</li>
            <li><code className="text-zinc-400">every</code> is seconds between beats. Miss two and a half of them and it counts as quiet. Five minutes is a good default: every beat is one database write.</li>
            <li>For a cron job, send one beat when it finishes, with <code className="text-zinc-400">every</code> set to how often it runs.</li>
            <li>Browser beats only say “someone had the page open”, so they never alert.</li>
          </ul>
        </div>
      )}
    </Section>
  )
}

// ── page ───────────────────────────────────────────────

export default function HeartbeatsView({ data, go }) {
  useTick()
  const list = heartbeats(data.docs)
  const projects = Object.fromEntries(data.projects.map((p) => [p.slug, p]))
  const groups = {}
  for (const h of list) (groups[h.project] ||= []).push(h)
  // Projects with something wrong first.
  const order = Object.keys(groups).sort((a, b) => {
    const bad = (k) => (groups[k].some((h) => h.state === 'silent') ? 0 : groups[k].some((h) => h.state === 'degraded') ? 1 : 2)
    return bad(a) - bad(b) || (projects[a]?.name || a).localeCompare(projects[b]?.name || b)
  })
  const count = (s) => list.filter((h) => h.state === s).length
  const silent = count('silent')
  const configured = data.integrations.data ? !!data.integrations.data.heartbeatSecret : null
  const cards = [
    { icon: HeartPulse, label: 'Services reporting', value: list.length, sub: `${Object.keys(groups).length} ${Object.keys(groups).length === 1 ? 'project' : 'projects'}` },
    { icon: Activity, label: 'Beating now', value: count('up'), sub: count('idle') ? `${count('idle')} frontend${count('idle') === 1 ? '' : 's'} with no visitors` : 'on time', tone: 'text-emerald-300' },
    { icon: TriangleAlert, label: 'Went quiet', value: silent, sub: silent ? 'stopped beating' : 'none', tone: silent ? 'text-red-300' : 'text-zinc-50' },
    { icon: TriangleAlert, label: 'Degraded', value: count('degraded'), sub: count('degraded') ? 'up, but reporting a problem' : 'none', tone: count('degraded') ? 'text-amber-300' : 'text-zinc-50' },
  ]

  return (
    <div className="space-y-5">
      {list.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {cards.map((c) => (
            <div key={c.label} className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4 backdrop-blur-xl">
              <div className="flex items-center justify-between text-xs text-zinc-500"><span className="truncate">{c.label}</span><c.icon size={14} className="text-zinc-600" /></div>
              <div className={cx('mt-2 text-2xl font-semibold tabular-nums', c.tone || 'text-zinc-50')}>{c.value}</div>
              <div className="mt-1 truncate text-xs text-zinc-500">{c.sub}</div>
            </div>
          ))}
        </div>
      )}

      {list.length === 0 ? (
        <Section title="Heartbeats"><Empty>No service has sent a heartbeat yet. Add one below and it appears here on its first beat.</Empty></Section>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {order.map((slug) => {
            const p = projects[slug]
            const mine = groups[slug]
            const bad = mine.filter((h) => h.state === 'silent').length
            return (
              <Section
                key={slug}
                title={(
                  <button onClick={() => p && go(`/p/${slug}`)} className={cx('flex items-center gap-2 normal-case tracking-normal', p ? 'text-zinc-200 hover:text-white' : 'cursor-default text-zinc-400')}>
                    {p && <ProjectLogo project={p} size="sm" status={false} />}
                    <span className="text-sm font-medium">{p?.name || slug}</span>
                    {!p && <span className="text-xs font-normal text-zinc-600">not a project here</span>}
                  </button>
                )}
                action={<span className={cx('text-[11px]', bad ? 'text-red-300' : 'text-zinc-600')}>{bad ? `${bad} quiet` : 'last 24 hours'}</span>}
              >
                <ul className="-my-3 divide-y divide-white/[0.05]">{mine.map((h) => <Row key={h.id} hb={h} />)}</ul>
              </Section>
            )
          })}
        </div>
      )}

      <HowTo projects={data.projects} configured={configured} open={list.length === 0} />
    </div>
  )
}

/** A project's own services, on its page. Nothing until one has reported. */
export function ProjectHeartbeats({ p, docs, go }) {
  useTick()
  const mine = heartbeats(docs).filter((h) => h.project === p.slug)
  if (!mine.length) return null
  return (
    <Section title="Heartbeats" action={<button onClick={() => go('/infra/heartbeats')} className="text-[11px] text-zinc-500 hover:text-zinc-200">All services →</button>}>
      <ul className="-my-3 divide-y divide-white/[0.05]">{mine.map((h) => <Row key={h.id} hb={h} compact />)}</ul>
    </Section>
  )
}
