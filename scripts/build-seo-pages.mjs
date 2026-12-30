// Runs after `react-scripts build` (npm run build). The portfolio is a
// client-rendered SPA, so crawlers that don't run JavaScript see an empty
// page. This writes plain HTML that needs no JavaScript:
//   build/hire/index.html, build/hire/<service>/index.html  (services.json)
//   build/work/index.html, build/work/<case-study>/index.html
//   build/guides/index.html, build/guides/<guide>/index.html  (content/guides/*.html)
//   build/index.html: a static summary inside #root (React replaces it on load)
//   build/sitemap.xml: every crawlable page
// Each page has its own title, description, canonical, Open Graph tags,
// JSON-LD and an enquiry form that posts to /api/admin/lead, the same flow
// as the portfolio's contact form. vercel.json rewrites the clean URLs here.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BUILD = join(ROOT, 'build')
const data = JSON.parse(readFileSync(join(ROOT, 'src/data/services.json'), 'utf8'))
const SITE = data.site
const OG_IMAGE = `${SITE}/og-image.png`
const PERSON_ID = `${SITE}/#person`
const BUSINESS_ID = `${SITE}/hire#service`

// PostHog loads after the page is idle, so it never delays the first paint.
// Vercel passes REACT_APP_* to the build; locally they're in .env.local.
function env(name) {
  if (process.env[name]) return process.env[name]
  for (const f of ['.env.production.local', '.env.local', '.env.production', '.env']) {
    const p = join(ROOT, f)
    if (!existsSync(p)) continue
    const m = readFileSync(p, 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))
    if (m) return m[1].trim().replace(/^['"]|['"]$/g, '')
  }
  return ''
}
const PH_KEY = env('REACT_APP_POSTHOG_KEY')
const PH_HOST = env('REACT_APP_POSTHOG_HOST')
const GA_ID = env('REACT_APP_GA_ID')

/** Last commit date (YYYY-MM-DD) touching these paths; today when git can't say. */
function lastmod(...paths) {
  try {
    const d = execSync(`git log -1 --format=%cs -- ${paths.join(' ')}`, { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
    if (d) return d
  } catch { /* no git on this machine */ }
  return new Date().toISOString().slice(0, 10)
}
const PAGES_MOD = lastmod('src/data/services.json', 'scripts/build-seo-pages.mjs')
const HOME_MOD = lastmod('public/index.html', 'src')

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`
const svcBy = Object.fromEntries(data.services.map((s) => [s.slug, s]))
const csBy = Object.fromEntries(data.caseStudies.map((c) => [c.slug, c]))
for (const t of data.testimonials || []) {
  if (!t.quote || !t.name) throw new Error('services.json testimonials: each entry needs a quote and a name')
  for (const slug of t.services || []) if (!data.services.some((x) => x.slug === slug)) throw new Error(`services.json testimonials: unknown service "${slug}"`)
  if (t.caseStudy && !csBy[t.caseStudy]) throw new Error(`services.json testimonials: unknown case study "${t.caseStudy}"`)
}
const price = (e) => e.priceHint || 'Fixed quote after a free call'
// Core services (group "core") are the five on the home page; specialist ones
// (group "specialist") sit under a core service (`parent`) on /hire and its page.
const core = data.services.filter((s) => s.group !== 'specialist')
const specialists = data.services.filter((s) => s.group === 'specialist')
for (const s of data.services) {
  const bad = (why) => { throw new Error(`services.json ${s.slug}: ${why}`) }
  if (s.group === 'specialist' && !svcBy[s.parent]) bad(`parent "${s.parent}" is not a service`)
  for (const r of s.related || []) if (!svcBy[r]) bad(`related "${r}" is not a service`)
  for (const c of s.caseStudies) if (!csBy[c]) bad(`unknown case study "${c}"`)
  if (s.title.length > 65) bad(`title is ${s.title.length} characters (max 65)`)
  if (s.description.length > 160) bad(`description is ${s.description.length} characters (max 160)`)
}
for (const k of ['title', 'h1', 'description']) {
  const seen = new Map()
  for (const s of data.services) { if (seen.has(s[k])) throw new Error(`services ${seen.get(s[k])} and ${s.slug} share the same ${k}`); seen.set(s[k], s.slug) }
}

const personLd = { '@type': 'Person', '@id': PERSON_ID, name: 'Vishal Panwar', url: `${SITE}/` }
const breadcrumb = (items) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${path}` })),
})
const faqLd = (faq) => ({
  '@context': 'https://schema.org', '@type': 'FAQPage',
  mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
})

const CSS = `
:root{--bg:#000;--card:#0b0b0b;--line:rgba(255,255,255,.1);--text:#e5e7eb;--muted:#a3a3a3;--dim:#8f8f99;--accent:#f97316}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.65 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
a{color:inherit}a:hover{color:#fff}p a,.note a{text-decoration:underline;text-underline-offset:3px}
.wrap{max-width:1080px;margin:0 auto;padding:0 20px}
.prose p{max-width:780px;margin:0 0 14px;color:#c9c9d1;line-height:1.7}.prose h2{margin-bottom:14px}
header.top{border-bottom:1px solid var(--line);position:sticky;top:0;background:rgba(0,0,0,.85);backdrop-filter:blur(8px);z-index:5}
header.top .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;height:60px}
.brand{display:flex;align-items:center;text-decoration:none}.brand img{height:36px;width:auto;display:block}
nav.links{display:flex;gap:18px;align-items:center;font-size:14px}nav.links a{text-decoration:none;color:var(--muted)}
.btn{display:inline-flex;align-items:center;gap:8px;padding:12px 22px;border-radius:999px;background:#fff;color:#000!important;font-weight:600;font-size:15px;text-decoration:none;border:0;cursor:pointer}
.btn:hover{background:#e5e7eb}.btn.sm{padding:8px 16px;font-size:14px}
.btn.ghost{background:transparent;color:var(--text)!important;border:1px solid rgba(255,255,255,.25)}.btn.ghost:hover{background:rgba(255,255,255,.06)}
.hero{padding:72px 0 40px}.eyebrow{font-size:12px;letter-spacing:.28em;text-transform:uppercase;color:var(--dim)}
h1{font-size:clamp(2rem,5vw,3.25rem);line-height:1.1;margin:14px 0 18px;letter-spacing:-.02em;color:#fff}
h2{font-size:clamp(1.4rem,3vw,2rem);margin:0 0 18px;color:#fff;letter-spacing:-.01em}h3{margin:0 0 6px;color:#fff;font-size:1.05rem}
.lead{font-size:1.1rem;color:var(--muted);max-width:720px}
.ctas{display:flex;flex-wrap:wrap;gap:12px;margin-top:26px}
section.block{padding:44px 0;border-top:1px solid rgba(255,255,255,.06)}
.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(250px,1fr))}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px}
.card p{margin:0;color:var(--muted);font-size:15px}a.card{text-decoration:none;display:block}a.card:hover{border-color:rgba(255,255,255,.25)}
.more{display:inline-block;margin-top:10px;color:var(--accent);font-size:14px;font-weight:600}
ul.ticks{list-style:none;padding:0;margin:0;display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(280px,1fr))}
ul.ticks li{padding-left:26px;position:relative;color:var(--text)}ul.ticks li:before{content:"✓";position:absolute;left:0;color:var(--accent);font-weight:700}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;list-style:none}.chips li{font-size:13px;padding:4px 12px;border:1px solid var(--line);border-radius:999px;color:var(--muted)}
.price{margin-top:10px;font-size:13px;color:var(--text)}
ol.steps{counter-reset:s;list-style:none;padding:0;margin:0;display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
ol.steps li{counter-increment:s}ol.steps li:before{content:counter(s,decimal-leading-zero);display:block;color:var(--accent);font-weight:700;font-size:13px;margin-bottom:6px}
details{border:1px solid var(--line);border-radius:12px;padding:14px 18px;margin-bottom:10px;background:var(--card)}summary{cursor:pointer;font-weight:600;color:#fff}details p{color:var(--muted);margin:10px 0 0}
.result{font-size:1.6rem;font-weight:700;color:#fff}
form.enquiry{display:grid;gap:14px;max-width:720px}form.enquiry .row{display:grid;gap:14px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
label{display:block;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:var(--dim);margin-bottom:6px}
input,select,textarea{width:100%;padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:#0a0a0a;color:var(--text);font:inherit}
input:focus,select:focus,textarea:focus{outline:none;border-color:rgba(255,255,255,.35)}
.hp{position:absolute;left:-9999px}.note{font-size:13px;color:var(--dim)}.ok{color:#86efac}.err{color:#fca5a5}
footer.bottom{border-top:1px solid var(--line);padding:28px 0 40px;color:var(--dim);font-size:14px}footer.bottom .wrap{display:flex;flex-wrap:wrap;gap:12px 24px;justify-content:space-between}
footer.bottom a{color:var(--muted);text-decoration:none;margin-right:16px}
.article{max-width:780px}.article h2{margin:40px 0 12px}.article h3{margin:26px 0 8px}.article p,.article li{color:#c9c9d1}.article ul,.article ol{padding-left:22px}.article li{margin:6px 0}.article strong{color:#fff}
pre{background:#0b0b0b;border:1px solid var(--line);border-radius:12px;padding:16px;overflow-x:auto;font-size:13.5px;line-height:1.55;color:#d4d4d8}code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.92em}p code,li code,td code{background:#161616;padding:2px 6px;border-radius:6px}
.tablewrap{overflow-x:auto;margin:16px 0}table{width:100%;border-collapse:collapse;font-size:15px}th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top;color:#c9c9d1}th{color:#fff}
.byline{font-size:14px;color:var(--dim);margin-top:16px}.byline a{color:var(--muted)}
.starter{border:1px solid rgba(249,115,22,.35);background:rgba(249,115,22,.05);border-radius:16px;padding:26px}.starter .meta{display:flex;flex-wrap:wrap;gap:8px 22px;margin:14px 0 18px;font-size:14px;color:var(--text)}.starter .meta b{color:#fff}.starter ul.ticks{grid-template-columns:1fr;margin-bottom:18px}
figure.quote{margin:0;display:flex;flex-direction:column;gap:14px}figure.quote blockquote{margin:0;color:var(--text);font-size:15.5px;line-height:1.65}figure.quote figcaption{font-size:14px;color:var(--muted);margin-top:auto}figure.quote figcaption b{color:#fff;font-weight:600}
.cta-box{border:1px solid rgba(249,115,22,.35);background:rgba(249,115,22,.06);border-radius:16px;padding:22px;margin-top:8px}.cta-box p{margin:0 0 14px;color:var(--text)}
h2.cat{font-size:1.15rem;margin:34px 0 14px;color:var(--muted);letter-spacing:.02em}
@media (max-width:640px){nav.links a.hide-sm{display:none}.hero{padding:48px 0 28px}}
`

function posthogSnippet(surface) {
  if (!PH_KEY || !PH_HOST) return ''
  return `<script>!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="capture identify alias people.set people.set_once set_config register register_once unregister opt_out_capturing has_opted_out_capturing opt_in_capturing reset isFeatureEnabled onFeatureFlags getFeatureFlag getFeatureFlagPayload reloadFeatureFlags group onSessionId".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
(function(){function go(){posthog.init(${JSON.stringify(PH_KEY)},{api_host:${JSON.stringify(PH_HOST)},defaults:"2026-08-30",respect_dnt:true,mask_personal_data_properties:true,session_recording:{maskAllInputs:true}});posthog.register({app:"portfolio",surface:${JSON.stringify(surface)}})}
function idle(){window.requestIdleCallback?requestIdleCallback(go,{timeout:4000}):setTimeout(go,1500)}document.readyState==="complete"?idle():addEventListener("load",idle,{once:true})})();</script>`
}

// Google Analytics 4, the same tag as src/lib/gtag.js: loaded when idle, off
// for Do Not Track, and only when REACT_APP_GA_ID is set.
function gaSnippet() {
  if (!GA_ID) return ''
  return `<script>(function(){if(navigator.doNotTrack==="1"||window.doNotTrack==="1")return;function go(){window.dataLayer=window.dataLayer||[];window.gtag=function(){dataLayer.push(arguments)};gtag("js",new Date());gtag("config",${JSON.stringify(GA_ID)});var s=document.createElement("script");s.async=true;s.src="https://www.googletagmanager.com/gtag/js?id="+encodeURIComponent(${JSON.stringify(GA_ID)});document.head.appendChild(s)}
function idle(){window.requestIdleCallback?requestIdleCallback(go,{timeout:4000}):setTimeout(go,1500)}document.readyState==="complete"?idle():addEventListener("load",idle,{once:true})})();</script>`
}

// Enquiry form behaviour, shared by every page. Same lead endpoint and payload
// shape as src/Sections/Contacts.jsx; events match the SPA's hire funnel.
const FORM_JS = `<script>(function(){
var SURFACE=document.body.dataset.surface||'hire-page';
var ph=function(e,p){try{window.posthog&&window.posthog.capture&&window.posthog.capture(e,p)}catch(_){}};
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('[data-cta]');if(a)ph('hire_cta_clicked',{source:a.getAttribute('data-cta'),service:document.body.dataset.service||'',page:location.pathname});
var h=e.target.closest&&e.target.closest('a[href^="/hire"]');if(h&&SURFACE==='guide')ph('guide_to_hire_clicked',{guide:location.pathname,target:h.getAttribute('href'),source:h.getAttribute('data-cta')||'link'})});
document.addEventListener('click',function(e){var k=e.target.closest&&e.target.closest('[data-pick]');var sel=document.getElementById('f-project');if(k&&sel)sel.value=k.getAttribute('data-pick')});
var f=document.getElementById('enquiry-form');if(!f)return;var started=false,st=document.getElementById('enquiry-status');
f.addEventListener('input',function(){if(!started){started=true;ph('enquiry_form_started',{surface:SURFACE,service:document.body.dataset.service||''})}});
f.addEventListener('submit',function(e){e.preventDefault();var d=new FormData(f),q=new URLSearchParams(location.search),b=f.querySelector('button');
var project=d.get('project')||'',budget=d.get('budget')||'';
var msg=['Project: '+project,budget?'Budget: '+budget:'','',d.get('message')||''].filter(function(x,i){return x||i===2}).join('\\n').trim();
b.disabled=true;st.className='note';st.textContent='Sending…';
fetch('/api/admin/lead',{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify({name:d.get('name'),email:d.get('email'),message:msg,website:d.get('website'),site:location.hostname,page:location.pathname,referrer:document.referrer,utm:{source:q.get('utm_source')||'portfolio',medium:q.get('utm_medium')||SURFACE,campaign:q.get('utm_campaign')||''}})})
.then(function(r){return r.json().catch(function(){return{}}).then(function(j){if(!r.ok)throw new Error(j.error||'Could not send');return j})})
.then(function(){ph('enquiry_submitted',{channel:'form',surface:SURFACE,project_type:project,budget:budget,service:document.body.dataset.service||''});f.reset();st.className='ok';st.textContent='Thanks! Your message reached me. I\\'ll reply ${data.responseTime}.'})
.catch(function(err){ph('enquiry_failed',{surface:SURFACE,reason:String(err.message).slice(0,80)});st.className='err';st.textContent=err.message+'. You can also email vishalpanwar416@gmail.com.'})
.finally(function(){b.disabled=false})});
})();</script>`

function enquiryForm(defaultService) {
  const options = [...data.services.map((s) => s.name), ...(data.starter ? [data.starter.name] : []), 'Something else']
  return `<section class="block" id="enquire"><div class="wrap">
<h2>Start a project</h2>
<p class="lead" style="margin-top:-6px">Tell me what you're building. The message goes straight to my phone, and I reply ${esc(data.responseTime)}.</p>
<form class="enquiry" id="enquiry-form" novalidate>
<div class="row"><div><label for="f-name">Name</label><input id="f-name" name="name" autocomplete="name" required></div>
<div><label for="f-email">Work email</label><input id="f-email" name="email" type="email" autocomplete="email" required></div></div>
<div class="row"><div><label for="f-project">What do you need?</label><select id="f-project" name="project">${options.map((o) => `<option${o === defaultService ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></div>
<div><label for="f-budget">Budget (optional)</label><select id="f-budget" name="budget"><option value="">Not sure yet</option><option>Under ₹1.5L / $2k</option><option>₹1.5L–5L / $2k–6k</option><option>₹5L+ / $6k+</option><option>Monthly retainer</option></select></div></div>
<div><label for="f-message">Project details</label><textarea id="f-message" name="message" rows="5" placeholder="What are you building, what's the timeline, and what does done look like?"></textarea></div>
<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
<div><button class="btn" type="submit">Send enquiry</button></div>
<p id="enquiry-status" class="note" role="status" aria-live="polite">Or email <a href="mailto:vishalpanwar416@gmail.com">vishalpanwar416@gmail.com</a>.</p>
</form></div></section>`
}

function page({ path, title, description, body, jsonld = [], service = '', type = 'website', surface = 'hire-page', head = '', noindex = false }) {
  const url = `${SITE}${path}`
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex, follow">' : `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">\n<link rel="canonical" href="${url}">`}
<link rel="icon" type="image/png" href="/favicon.png">
<link rel="apple-touch-icon" href="/logo192.png">
<meta name="theme-color" content="#000000">
<meta property="og:type" content="${type}">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:site_name" content="Vishal Panwar">
<meta property="og:locale" content="en_IN">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${OG_IMAGE}">
<meta name="twitter:site" content="@vishalpanwar416">
<style>${CSS.replace(/\n/g, '')}</style>
${jsonld.map(ld).join('\n')}
${head}${posthogSnippet(surface)}${gaSnippet()}
</head>
<body data-service="${esc(service)}" data-surface="${esc(surface)}">
<header class="top"><div class="wrap">
<a class="brand" href="/" aria-label="Vishal Panwar, home"><img src="/logo-mark.png" alt="Vishal Panwar" width="44" height="36"></a>
<nav class="links" aria-label="Main"><a href="/hire" class="hide-sm">Services</a><a href="/work" class="hide-sm">Case studies</a><a href="/guides" class="hide-sm">Guides</a><a href="/" class="hide-sm">Portfolio</a><a class="btn sm" href="#enquire" data-cta="header">Start a project</a></nav>
</div></header>
<main>
${body}
</main>
<footer class="bottom"><div class="wrap">
<div><a href="/hire">Hire me</a>${core.map((s) => `<a href="/hire/${s.slug}">${esc(s.name)}</a>`).join('')}<a href="/work">Case studies</a><a href="/guides">Guides</a></div>
<div>© ${new Date().getFullYear()} Vishal Panwar · Hyderabad, India · <a href="mailto:vishalpanwar416@gmail.com">vishalpanwar416@gmail.com</a></div>
</div></footer>
${FORM_JS}
</body>
</html>
`
}

const caseCard = (c) => `<a class="card" href="/work/${c.slug}"><p class="eyebrow" style="margin-bottom:8px">${esc(c.type)}</p><h3>${esc(c.name)}</h3><p>${esc(c.tagline)}</p><span class="more">Read the case study →</span></a>`
const serviceCard = (s) => `<a class="card" href="/hire/${s.slug}"><h3>${esc(s.name)}</h3><p>${esc(s.short)}</p><span class="more">See how I work →</span></a>`
const faqBlock = (faq) => `<section class="block"><div class="wrap"><h2>Questions</h2>${faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</div></section>`
const engagementsBlock = () => `<section class="block"><div class="wrap"><h2>Ways to work together</h2><div class="grid">${data.engagements.map((e) => `<div class="card"><h3>${esc(e.name)}</h3><p>${esc(e.body)}</p><p class="price">${esc(price(e))}</p></div>`).join('')}</div></div></section>`
// The fixed-price first step (data.starter). \`focus\` is the service's own
// starterFocus; the hub page passes none.
const starterPrice = () => data.starter.priceHint || 'Fixed price, confirmed on a free call'
const starterBlock = (focus) => {
  const st = data.starter
  if (!st) return ''
  return `<section class="block" id="starter"><div class="wrap"><div class="starter"><p class="eyebrow">Start small</p>
<h2 style="margin-top:10px">${esc(st.name)}</h2><p class="lead" style="margin:0">${esc(st.tagline)}${focus ? ` I look at ${esc(focus)}.` : ''}</p>
<p class="meta"><span><b>Time:</b> ${esc(st.duration)}</span><span><b>Price:</b> ${esc(starterPrice())}</span></p>
<ul class="ticks">${st.included.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
<a class="btn" href="#enquire" data-cta="starter-offer" data-pick="${esc(st.name)}">Book the review</a>
${st.note ? `<p class="note" style="margin:14px 0 0">${esc(st.note)}</p>` : ''}</div></div></section>`
}
// Client quotes (data.testimonials). Only real ones: with none for this page
// the section is left out. An entry without \`services\` shows everywhere.
const testimonialsFor = (slug) => (data.testimonials || []).filter((t) => t.quote && t.name && (!slug || !t.services?.length || t.services.includes(slug)))
const testimonialsBlock = (slug) => {
  const list = testimonialsFor(slug)
  if (!list.length) return ''
  return `<section class="block" id="clients"><div class="wrap"><h2>What clients say</h2><div class="grid">${list.map((t) => {
    const who = [t.role, t.company].filter(Boolean).join(', ')
    const cs = t.caseStudy && csBy[t.caseStudy]
    return `<figure class="card quote"><blockquote>“${esc(t.quote)}”</blockquote><figcaption><b>${esc(t.name)}</b>${who ? `<br>${esc(who)}` : ''}${cs ? `<br><a class="more" href="/work/${cs.slug}">Read the case study →</a>` : ''}</figcaption></figure>`
  }).join('')}</div></div></section>`
}
const processBlock = () => `<section class="block"><div class="wrap"><h2>How it works</h2><ol class="steps">${data.process.map((p) => `<li><h3>${esc(p.name)}</h3><p class="note" style="font-size:15px;color:var(--muted)">${esc(p.body)}</p></li>`).join('')}</ol></div></section>`

const offerCatalog = {
  '@type': 'OfferCatalog', name: 'Freelance engineering services',
  itemListElement: data.services.map((s) => ({
    '@type': 'Offer',
    itemOffered: { '@type': 'Service', '@id': `${SITE}/hire/${s.slug}#service`, name: s.name, description: s.short, url: `${SITE}/hire/${s.slug}` },
  })),
}
const businessLd = {
  '@context': 'https://schema.org', '@type': 'ProfessionalService', '@id': BUSINESS_ID,
  name: 'Vishal Panwar: Freelance Backend, DevOps & Gen AI Engineering',
  url: `${SITE}/hire`, image: OG_IMAGE, logo: `${SITE}/logo512.png`,
  description: data.hub.description, email: 'vishalpanwar416@gmail.com',
  address: { '@type': 'PostalAddress', addressLocality: 'Hyderabad', addressRegion: 'Telangana', addressCountry: 'IN' },
  areaServed: [{ '@type': 'Country', name: 'India' }, { '@type': 'Place', name: 'Worldwide' }],
  founder: personLd, employee: personLd,
  knowsAbout: [...new Set(data.services.flatMap((s) => s.stack))],
  hasOfferCatalog: offerCatalog,
}

function write(path, html) {
  const file = join(BUILD, path, 'index.html')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, html)
}

// Guides: content/guides/<slug>.html. Each file starts with a
// <!--meta { ...json } --> comment, then the article body as plain HTML
// (h2, h3, p, ul, ol, pre><code>, table). See content/guides/README.md.
const GUIDES_DIR = join(ROOT, 'content/guides')
const CATEGORIES = ['System design', 'Backend', 'DevOps & cloud', 'Gen AI', 'Next.js & SEO']
const words = (html) => html.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length
const niceDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const guides = (existsSync(GUIDES_DIR) ? readdirSync(GUIDES_DIR) : []).filter((f) => f.endsWith('.html')).sort().map((f) => {
  const slug = f.replace(/\.html$/, '')
  const raw = readFileSync(join(GUIDES_DIR, f), 'utf8')
  const m = raw.match(/^\s*<!--meta\s*([\s\S]*?)-->/)
  if (!m) throw new Error(`content/guides/${f}: missing <!--meta {...} --> header`)
  let meta
  try { meta = JSON.parse(m[1]) } catch (e) { throw new Error(`content/guides/${f}: meta is not valid JSON (${e.message})`) }
  const body = raw.slice(m[0].length).trim().replace(/<table>/g, '<div class="tablewrap"><table>').replace(/<\/table>/g, '</table></div>')
  const bad = (why) => { throw new Error(`content/guides/${f}: ${why}`) }
  for (const k of ['title', 'description', 'h1', 'summary', 'category', 'date', 'services']) if (!meta[k] || !meta[k].length) bad(`meta.${k} is required`)
  if (!/^[a-z0-9-]+$/.test(slug)) bad('file name must be lowercase-kebab-case')
  if (meta.title.length > 65) bad(`title is ${meta.title.length} characters (max 65)`)
  if (meta.description.length > 160) bad(`description is ${meta.description.length} characters (max 160)`)
  if (!CATEGORIES.includes(meta.category)) bad(`category must be one of: ${CATEGORIES.join(', ')}`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.date)) bad('date must be YYYY-MM-DD')
  for (const s of meta.services) if (!svcBy[s]) bad(`unknown service "${s}"`)
  for (const c of meta.caseStudies || []) if (!csBy[c]) bad(`unknown case study "${c}"`)
  if (/<h1[\s>]|<script|<style/i.test(body)) bad('body must not contain h1, script or style')
  const wc = words(body)
  if (wc < 500) bad(`body is ${wc} words; a guide needs at least 500`)
  return { slug, ...meta, faq: meta.faq || [], caseStudies: meta.caseStudies || [], body, minutes: Math.max(2, Math.round(wc / 220)), mod: lastmod(`content/guides/${f}`) }
})
for (const k of ['title', 'h1']) {
  const seen = new Map()
  for (const g of guides) { if (seen.has(g[k])) throw new Error(`guides ${seen.get(g[k])} and ${g.slug} share the same ${k}`); seen.set(g[k], g.slug) }
}
// "Related guides" cards: hand-picked in content/guides/related.json, topped up from the same
// category or service, so that no guide depends on its place in the alphabet for links.
const RELATED_FILE = join(GUIDES_DIR, 'related.json')
const relatedPicks = existsSync(RELATED_FILE) ? JSON.parse(readFileSync(RELATED_FILE, 'utf8')) : {}
const guideBy = Object.fromEntries(guides.map((g) => [g.slug, g]))
for (const [slug, picks] of Object.entries(relatedPicks)) {
  for (const s of [slug, ...picks]) if (!guideBy[s]) throw new Error(`content/guides/related.json: unknown guide "${s}" (under "${slug}")`)
  if (picks.includes(slug)) throw new Error(`content/guides/related.json: "${slug}" lists itself`)
}
const relatedTo = (g) => {
  const others = guides.filter((x) => x.slug !== g.slug)
  return [...new Set([
    ...(relatedPicks[g.slug] || []).map((s) => guideBy[s]),
    ...others.filter((x) => x.category === g.category),
    ...others.filter((x) => x.services.some((s) => g.services.includes(s))),
  ])].slice(0, 3)
}
const guideCard = (g) => `<a class="card" href="/guides/${g.slug}"><p class="eyebrow" style="margin-bottom:8px">${esc(g.category)} · ${g.minutes} min</p><h3>${esc(g.h1)}</h3><p>${esc(g.summary)}</p><span class="more">Read the guide →</span></a>`
const guidesByCat = CATEGORIES.map((c) => [c, guides.filter((g) => g.category === c)]).filter(([, list]) => list.length)

// /guides
if (guides.length) write('guides', page({
  path: '/guides', surface: 'guide', title: 'Engineering Guides: System Design, Backend & DevOps',
  description: 'Practical guides on system design, Go and Node.js backends, Kubernetes, Terraform, Gen AI and SEO, from an engineer who runs them in production.',
  jsonld: [{
    '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Engineering guides', url: `${SITE}/guides`, author: personLd,
    mainEntity: { '@type': 'ItemList', itemListElement: guides.map((g, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/guides/${g.slug}`, name: g.h1 })) },
  }, breadcrumb([['Home', '/'], ['Guides', '/guides']])],
  body: `<section class="hero"><div class="wrap"><p class="eyebrow">Guides</p><h1>Engineering guides: system design, backend and DevOps</h1>
<p class="lead">How I design and run backends, infrastructure and AI features: the trade-offs, the numbers and the code. Written from production work, for founders and engineers making the same decisions.</p>
<div class="ctas"><a class="btn" href="#enquire" data-cta="guides-hero">Start a project</a><a class="btn ghost" href="/hire">Services</a></div></div></section>
<section class="block"><div class="wrap">${guidesByCat.map(([c, list]) => `<h2 class="cat">${esc(c)}</h2><div class="grid">${list.map(guideCard).join('')}</div>`).join('')}</div></section>
${enquiryForm('')}`,
}))

// /guides/<guide>
for (const g of guides) {
  const services = g.services.map((slug) => svcBy[slug])
  const cases = g.caseStudies.map((slug) => csBy[slug])
  const related = relatedTo(g)
  const url = `${SITE}/guides/${g.slug}`
  const modified = g.mod > g.date ? g.mod : g.date
  write(`guides/${g.slug}`, page({
    path: `/guides/${g.slug}`, title: g.title, description: g.description, type: 'article', surface: 'guide', service: services[0].slug,
    head: `<meta property="article:published_time" content="${g.date}">\n<meta property="article:modified_time" content="${modified}">\n<meta property="article:author" content="${SITE}/">\n<meta name="author" content="Vishal Panwar">\n`,
    jsonld: [
      {
        '@context': 'https://schema.org', '@type': 'TechArticle', '@id': `${url}#article`, headline: g.h1, description: g.description,
        url, mainEntityOfPage: url, image: OG_IMAGE, inLanguage: 'en', articleSection: g.category,
        datePublished: g.date, dateModified: modified, author: personLd, publisher: personLd,
      },
      ...(g.faq.length ? [faqLd(g.faq)] : []),
      breadcrumb([['Home', '/'], ['Guides', '/guides'], [g.h1, `/guides/${g.slug}`]]),
    ],
    body: `<article><section class="hero"><div class="wrap article"><p class="eyebrow"><a href="/guides" style="text-decoration:none">Guides</a> / ${esc(g.category)}</p>
<h1>${esc(g.h1)}</h1><p class="lead">${esc(g.summary)}</p>
<p class="byline">By <a href="/">Vishal Panwar</a>, backend and DevOps engineer · Updated <time datetime="${modified}">${niceDate(modified)}</time> · ${g.minutes} min read</p></div></section>
<section class="block"><div class="wrap article">${g.body}
<div class="cta-box" style="margin-top:40px"><p><strong>Need this built or fixed?</strong> I do this as freelance work (${esc(services.map((x) => x.name).join(', '))}), remote from India. The first 30-minute call is free.</p>
<a class="btn" href="#enquire" data-cta="guide-cta">Start a project</a> <a class="btn ghost" href="/hire/${services[0].slug}" data-cta="guide-service">${esc(services[0].name)} →</a></div>
</div></section></article>
${g.faq.length ? faqBlock(g.faq) : ''}
${cases.length ? `<section class="block"><div class="wrap"><h2>Where I've done this</h2><div class="grid">${cases.map(caseCard).join('')}</div></div></section>` : ''}
${related.length ? `<section class="block"><div class="wrap"><h2>Related guides</h2><div class="grid">${related.map(guideCard).join('')}</div></div></section>` : ''}
<section class="block"><div class="wrap"><h2>Services</h2><div class="grid">${services.map(serviceCard).join('')}</div></div></section>
${enquiryForm(services[0].name)}`,
  }))
}

// /hire
write('hire', page({
  path: '/hire', title: data.hub.title, description: data.hub.description,
  jsonld: [businessLd, faqLd(data.faq), breadcrumb([['Home', '/'], ['Hire', '/hire']])],
  body: `<section class="hero"><div class="wrap"><p class="eyebrow">Freelance · Remote · India & worldwide</p>
<h1>${esc(data.hub.h1)}</h1><p class="lead">${esc(data.hub.intro)}</p>
<div class="ctas"><a class="btn" href="#enquire" data-cta="hire-hero">Start a project</a><a class="btn ghost" href="/work" data-cta="hire-hero-work">See case studies</a></div></div></section>
<section class="block"><div class="wrap"><h2>Services</h2><div class="grid">${core.map(serviceCard).join('')}</div></div></section>
${starterBlock()}
${testimonialsBlock()}
${specialists.length ? `<section class="block"><div class="wrap"><h2>Specialist work</h2><p class="note" style="margin-bottom:16px">Focused versions of the services above, for when you already know what you need.</p><div class="grid">${specialists.map(serviceCard).join('')}</div></div></section>` : ''}
${engagementsBlock()}
<section class="block"><div class="wrap"><h2>Recent work</h2><div class="grid">${data.caseStudies.map(caseCard).join('')}</div></div></section>
${processBlock()}
${faqBlock(data.faq)}
${enquiryForm('')}`,
}))

// /hire/<service>
const sectionBlock = (x) => `<section class="block"><div class="wrap prose"><h2>${esc(x.h2)}</h2>${(x.p || []).map((t) => `<p>${esc(t)}</p>`).join('')}${x.list ? `<ul class="ticks" style="margin-top:12px">${x.list.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}</div></section>`
const fitBlock = (s) => s.goodFit ? `<section class="block"><div class="wrap"><h2>Is this a fit?</h2><div class="grid"><div class="card"><h3>A good fit if</h3><ul class="ticks" style="grid-template-columns:1fr;margin-top:10px">${s.goodFit.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>${s.notFit ? `<div class="card"><h3>Probably not a fit if</h3><ul style="margin:10px 0 0;padding-left:20px;color:var(--muted)">${s.notFit.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}</div></div></section>` : ''
const projectCard = (p) => `<div class="card"><p class="eyebrow" style="margin-bottom:8px">${esc(p.type || 'Project')}</p><h3>${esc(p.name)}</h3><p>${esc(p.text)}</p>${p.url ? `<a class="more" href="${esc(p.url)}" target="_blank" rel="noopener">Visit ↗</a>` : ''}</div>`
/** Guides for a service page: its own picks first, then guides tagged with it or its parent. */
const guidesFor = (s) => {
  const picked = (s.guides || []).map((slug) => guides.find((g) => g.slug === slug)).filter(Boolean)
  const tagged = guides.filter((g) => g.services.includes(s.slug) || (s.parent && g.services.includes(s.parent)))
  return [...new Set([...picked, ...tagged])].slice(0, 6)
}
/** Related services: its own list, then its parent and children, then the other core services. */
const relatedFor = (s) => [...new Set([...(s.related || []), s.parent, ...specialists.filter((x) => x.parent === s.slug).map((x) => x.slug), ...core.map((x) => x.slug)])]
  .filter((slug) => slug && slug !== s.slug).map((slug) => svcBy[slug]).slice(0, 6)
for (const s of data.services) {
  for (const g of s.guides || []) if (!guides.some((x) => x.slug === g)) throw new Error(`services.json ${s.slug}: unknown guide "${g}"`)
  const cases = s.caseStudies.map((slug) => csBy[slug]).filter(Boolean)
  const faq = [...s.faq, ...data.faq.slice(0, 3)]
  const sg = guidesFor(s)
  const parentCrumb = s.parent ? [[svcBy[s.parent].name, `/hire/${s.parent}`]] : []
  write(`hire/${s.slug}`, page({
    path: `/hire/${s.slug}`, title: s.title, description: s.description, service: s.slug,
    jsonld: [
      {
        '@context': 'https://schema.org', '@type': 'Service', '@id': `${SITE}/hire/${s.slug}#service`,
        name: s.name, serviceType: s.name, description: s.description, url: `${SITE}/hire/${s.slug}`,
        provider: { '@id': BUSINESS_ID, '@type': 'ProfessionalService', name: businessLd.name, url: `${SITE}/hire` },
        areaServed: businessLd.areaServed,
        offers: [...(data.starter ? [{ '@type': 'Offer', name: data.starter.name, description: `${data.starter.tagline} I look at ${s.starterFocus}.` }] : []), ...data.engagements.map((e) => ({ '@type': 'Offer', name: e.name, description: e.body }))],
      },
      faqLd(faq),
      breadcrumb([['Home', '/'], ['Hire', '/hire'], ...parentCrumb, [s.name, `/hire/${s.slug}`]]),
    ],
    body: `<section class="hero"><div class="wrap"><p class="eyebrow"><a href="/hire" style="text-decoration:none">Hire</a> / ${s.parent ? `<a href="/hire/${s.parent}" style="text-decoration:none">${esc(svcBy[s.parent].name)}</a> / ` : ''}${esc(s.name)}</p>
<h1>${esc(s.h1)}</h1><p class="lead">${esc(s.intro)}</p>
<div class="ctas"><a class="btn" href="#enquire" data-cta="service-hero">Start a project</a><a class="btn ghost" href="/hire" data-cta="service-hero-all">All services</a></div></div></section>
<section class="block"><div class="wrap"><h2>What you get</h2><ul class="ticks">${s.deliverables.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
<h3 style="margin-top:28px">Tools I use</h3><ul class="chips" style="margin-top:10px">${s.stack.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div></section>
${starterBlock(s.starterFocus)}
${(s.sections || []).map(sectionBlock).join('\n')}
${cases.length || s.projects?.length ? `<section class="block"><div class="wrap"><h2>Proof: work I've shipped</h2><div class="grid">${cases.map(caseCard).join('')}${(s.projects || []).map(projectCard).join('')}</div></div></section>` : ''}
${testimonialsBlock(s.slug)}
${fitBlock(s)}
${engagementsBlock()}
${processBlock()}
${faqBlock(faq)}
${sg.length ? `<section class="block"><div class="wrap"><h2>Guides</h2><div class="grid">${sg.map(guideCard).join('')}</div><p class="note" style="margin-top:16px"><a href="/guides">All guides →</a></p></div></section>` : ''}
<section class="block"><div class="wrap"><h2>Related services</h2><div class="grid">${relatedFor(s).map(serviceCard).join('')}</div></div></section>
${enquiryForm(s.name)}`,
  }))
}

// /work
write('work', page({
  path: '/work', title: 'Case Studies: Backend, DevOps & Gen AI | Vishal Panwar',
  description: 'Products I built and run: Table Tap, Sanero Media, Splink Pro, Aarambh and EditionTV. Go and Node.js backends, GCP, AWS, Next.js and Gen AI.',
  jsonld: [{
    '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Case studies', url: `${SITE}/work`,
    author: personLd,
    mainEntity: { '@type': 'ItemList', itemListElement: data.caseStudies.map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/work/${c.slug}`, name: c.name })) },
  }, breadcrumb([['Home', '/'], ['Case studies', '/work']])],
  body: `<section class="hero"><div class="wrap"><p class="eyebrow">Case studies</p><h1>Products I've built and run in production</h1>
<p class="lead">Backends, infrastructure, websites and AI features for my own products and for clients. Each one is live, and I can walk you through how it's built.</p>
<div class="ctas"><a class="btn" href="#enquire" data-cta="work-hero">Start a project</a><a class="btn ghost" href="/hire">Services</a></div></div></section>
<section class="block"><div class="wrap"><div class="grid">${data.caseStudies.map(caseCard).join('')}</div>
<p class="note" style="margin-top:20px">More projects, including mobile apps and client websites, are on the <a href="/#portfolio">portfolio</a>.</p></div></section>
${enquiryForm('')}`,
}))

// /work/<case-study>
for (const c of data.caseStudies) {
  const services = c.services.map((slug) => svcBy[slug]).filter(Boolean)
  write(`work/${c.slug}`, page({
    path: `/work/${c.slug}`, title: c.title, description: c.description, type: 'article', service: services[0]?.slug || '',
    jsonld: [{
      '@context': 'https://schema.org', '@type': 'CreativeWork', name: `${c.name} case study`, headline: c.tagline,
      description: c.description, url: `${SITE}/work/${c.slug}`, author: personLd, creator: personLd,
      keywords: c.stack.join(', '), dateModified: PAGES_MOD,
      about: { '@type': 'SoftwareApplication', name: c.name, url: c.live, applicationCategory: 'BusinessApplication', operatingSystem: 'Web' },
    }, breadcrumb([['Home', '/'], ['Case studies', '/work'], [c.name, `/work/${c.slug}`]])],
    body: `<section class="hero"><div class="wrap"><p class="eyebrow"><a href="/work" style="text-decoration:none">Case studies</a> / ${esc(c.type)}</p>
<h1>${esc(c.name)}: ${esc(c.tagline)}</h1>
<p class="lead">${esc(c.problem)}</p>
<div class="ctas"><a class="btn" href="#enquire" data-cta="case-hero">Build something like this</a>${c.live ? `<a class="btn ghost" href="${esc(c.live)}" target="_blank" rel="noopener" data-cta="case-live">Visit ${esc(c.name)} ↗</a>` : ''}</div></div></section>
${c.results.length ? `<section class="block"><div class="wrap"><h2>Results</h2><div class="grid">${c.results.map((r) => `<div class="card"><p class="result">${esc(r)}</p></div>`).join('')}</div></div></section>` : ''}
<section class="block"><div class="wrap"><h2>What I built</h2><ul class="ticks">${c.built.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
<h3 style="margin-top:28px">Stack</h3><ul class="chips" style="margin-top:10px">${c.stack.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div></section>
<section class="block"><div class="wrap"><h2>Need something similar?</h2><div class="grid">${services.map(serviceCard).join('')}</div></div></section>
<section class="block"><div class="wrap"><h2>More case studies</h2><div class="grid">${data.caseStudies.filter((x) => x.slug !== c.slug).slice(0, 3).map(caseCard).join('')}</div></div></section>
${enquiryForm(services[0]?.name || '')}`,
  }))
}

// 404 page. middleware.js answers unknown page URLs on vishalpanwar.in with it
// (status 404) instead of the home page, which Vercel's Create React App
// fallback would serve; Vercel also uses it for missing /static files. A wrong
// address under /hire, /work or /guides gets it from a vercel.json rewrite
// (status 200, which is why it must stay noindex).
writeFileSync(join(BUILD, '404.html'), page({
  path: '/404', noindex: true, surface: 'not-found',
  title: 'Page not found | Vishal Panwar', description: 'This page does not exist. Try the services, case studies or guides.',
  body: `<section class="hero"><div class="wrap"><p class="eyebrow">404</p><h1>This page doesn't exist</h1>
<p class="lead">The link may be old or mistyped. Here's where to go instead.</p>
<div class="ctas"><a class="btn" href="/">Portfolio</a><a class="btn ghost" href="/hire">Services</a><a class="btn ghost" href="/work">Case studies</a>${guides.length ? '<a class="btn ghost" href="/guides">Guides</a>' : ''}</div></div></section>
${enquiryForm('')}`,
}))

// Home: crawlable summary inside #root, plus the business JSON-LD.
const indexPath = join(BUILD, 'index.html')
let index = readFileSync(indexPath, 'utf8')
const homeStatic = `<div class="seo-static"><style>.seo-static{max-width:1080px;margin:0 auto;padding:120px 20px 60px;color:#e5e7eb;font:16px/1.65 Inter,system-ui,sans-serif;background:#000}.seo-static h1{font-size:clamp(2rem,5vw,3.25rem);line-height:1.1;color:#fff;margin:0 0 16px}.seo-static h2{color:#fff;margin:40px 0 12px;font-size:1.4rem}.seo-static p{color:#9ca3af;max-width:720px}.seo-static a{color:#e5e7eb}.seo-static ul{padding-left:20px;color:#9ca3af}</style>
<h1>Vishal Panwar: backend, DevOps &amp; Gen AI engineer</h1>
<p>Software engineer in Hyderabad, India, building Go and Next.js services and running them on production Kubernetes on GCP with Terraform, Helm and ArgoCD. Remote from India, working with teams in India, the US, Europe and the Gulf.</p>
<p><a href="/hire">Services</a> · <a href="/work">Case studies</a> · <a href="mailto:vishalpanwar416@gmail.com">vishalpanwar416@gmail.com</a></p>
<h2>Services</h2><ul>${data.services.map((s) => `<li><a href="/hire/${s.slug}">${esc(s.name)}</a>: ${esc(s.short)}</li>`).join('')}</ul>
<h2>Case studies</h2><ul>${data.caseStudies.map((c) => `<li><a href="/work/${c.slug}">${esc(c.name)}</a>: ${esc(c.tagline)}</li>`).join('')}</ul>
${guides.length ? `<h2><a href="/guides">Engineering guides</a></h2><ul>${guides.map((g) => `<li><a href="/guides/${g.slug}">${esc(g.h1)}</a></li>`).join('')}</ul>` : ''}
</div>`
if (!index.includes('<div id="root"></div>')) throw new Error('build/index.html: empty #root not found')
index = index.replace('<div id="root"></div>', `<div id="root">${homeStatic}</div>`)
// The home page shows the same FAQ (Services section), so it carries FAQPage too.
index = index.replace('</head>', `${ld(businessLd)}${ld(faqLd(data.faq))}</head>`)
writeFileSync(indexPath, index)

// Sitemap: every crawlable page.
const urls = [
  ['/', HOME_MOD, '1.0'],
  ['/hire', PAGES_MOD, '0.9'],
  ...data.services.map((s) => [`/hire/${s.slug}`, PAGES_MOD, '0.9']),
  ['/work', PAGES_MOD, '0.7'],
  ...data.caseStudies.map((c) => [`/work/${c.slug}`, PAGES_MOD, '0.7']),
  ...(guides.length ? [['/guides', guides.map((g) => g.mod).sort().pop(), '0.8']] : []),
  ...guides.map((g) => [`/guides/${g.slug}`, g.mod, '0.6']),
]
writeFileSync(join(BUILD, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([p, mod, pr]) => `  <url>\n    <loc>${SITE}${p}</loc>\n    <lastmod>${mod}</lastmod>\n    <priority>${pr}</priority>\n  </url>`).join('\n')}
</urlset>
`)

// llms.txt (llmstxt.org): a plain summary for AI assistants and AI search
// (ChatGPT, Perplexity, Claude…), pointing at the pages that matter.
writeFileSync(join(BUILD, 'llms.txt'), `# Vishal Panwar

> Freelance backend, DevOps/SRE and Gen AI engineer in Hyderabad, India. Builds Go and Node.js APIs, Next.js sites, Kubernetes and Terraform infrastructure on GCP and AWS, and LLM features, and runs them in production. Works remotely with clients in India, the US, Europe and the Gulf.

${data.hub.intro}

## Services

${data.services.map((s) => `- [${s.name}](${SITE}/hire/${s.slug}): ${s.short}`).join('\n')}

## Ways to work together

${data.engagements.map((e) => `- ${e.name}: ${e.body}`).join('\n')}

## Case studies

${data.caseStudies.map((c) => `- [${c.name}](${SITE}/work/${c.slug}): ${c.tagline}`).join('\n')}

## Guides

${guides.map((g) => `- [${g.h1}](${SITE}/guides/${g.slug}): ${g.summary}`).join('\n')}

## FAQ

${data.faq.map((f) => `- ${f.q} ${f.a}`).join('\n')}

## Contact

- [Start a project](${SITE}/hire#enquire): enquiry form, reply ${data.responseTime}
- Email: vishalpanwar416@gmail.com
- [Portfolio](${SITE}/)
`)

console.log(`SEO pages: ${urls.length} URLs in sitemap.xml (${data.services.length} services, ${data.caseStudies.length} case studies, ${guides.length} guides)${PH_KEY ? ', PostHog on' : ', PostHog off'}${GA_ID ? ', Google Analytics on' : ', Google Analytics off'}`)
