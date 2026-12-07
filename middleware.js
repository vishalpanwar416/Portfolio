// Vercel Routing Middleware.
//
// 1. learn.vishalpanwar.in serves the study checklist (public/sdc/index.html)
//    at its root. A vercel.json rewrite can't do this: the portfolio's own
//    index.html already answers "/", and files win over rewrites.
// 2. Real 404s on the portfolio. The Create React App preset sends every
//    unknown URL to index.html with status 200, so a mistyped link looked like
//    a duplicate of the home page to Google (a "soft 404"). The sitemap lists
//    every real page, so a page URL that isn't in it (or under /docs, /sdc)
//    gets build/404.html with status 404. If the sitemap can't be read, the
//    request goes through unchanged, so a real page is never turned away.
//
// The matcher skips the API, Vercel internals and anything with a file
// extension (assets, sitemap.xml, robots.txt, llms.txt…).
export const config = { matcher: ['/', '/((?!api/|_vercel/|.*\\.).*)'] }

const MAIN_HOSTS = new Set(['vishalpanwar.in', 'www.vishalpanwar.in'])
const ALWAYS = /^\/(?:docs|sdc)(?:\/|$)/
const SITEMAP_TTL_MS = 10 * 60e3

let cached = { paths: null, at: 0 }

async function sitemapPaths(origin, headers) {
  if (cached.paths && Date.now() - cached.at < SITEMAP_TTL_MS) return cached.paths
  const r = await fetch(`${origin}/sitemap.xml`, { headers })
  if (!r.ok) throw new Error(`sitemap ${r.status}`)
  const xml = await r.text()
  const paths = new Set([...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => new URL(m[1]).pathname))
  if (!paths.size) throw new Error('empty sitemap')
  cached = { paths, at: Date.now() }
  return paths
}

const next = () => new Response(null, { headers: { 'x-middleware-next': '1' } })

export default async function middleware(request) {
  const url = new URL(request.url)

  if (url.hostname === 'learn.vishalpanwar.in') {
    if (url.pathname !== '/') return next()
    return new Response(null, { headers: { 'x-middleware-rewrite': new URL('/sdc/index.html', url).toString() } })
  }

  // Previews (*.vercel.app) behave like the live site so this can be tested.
  const isPortfolio = MAIN_HOSTS.has(url.hostname) || url.hostname.endsWith('.vercel.app')
  if (!isPortfolio || url.pathname === '/' || ALWAYS.test(url.pathname)) return next()

  // vercel.json redirects /hire/ → /hire etc., so compare without the slash.
  const path = url.pathname.replace(/\/+$/, '') || '/'
  // Protected previews: pass the visitor's own access along to our fetches.
  const headers = {}
  if (url.hostname.endsWith('.vercel.app')) {
    for (const h of ['cookie', 'x-vercel-protection-bypass']) if (request.headers.get(h)) headers[h] = request.headers.get(h)
  }
  try {
    if ((await sitemapPaths(url.origin, headers)).has(path)) return next()
    const page = await fetch(`${url.origin}/404.html`, { headers })
    return new Response(page.ok ? page.body : 'Page not found', {
      status: 404,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate' },
    })
  } catch {
    return next()
  }
}
