// Vercel Routing Middleware. Every run is a function invocation, so the
// matcher keeps it to the two cases that can't be done in vercel.json:
//
// 1. learn.vishalpanwar.in serves the study checklist (public/sdc/index.html)
//    at its root. A vercel.json rewrite can't do this: the portfolio's own
//    index.html already answers "/", and files win over rewrites.
// 2. Real 404s on the portfolio. The Create React App preset sends every
//    unknown URL to index.html with status 200, so a mistyped link looked like
//    a duplicate of the home page to Google (a "soft 404"). Every real page is
//    "/" or lives under /hire, /work, /guides, /docs or /sdc, so any other
//    page URL gets build/404.html with status 404.
//
// The matcher skips those five sections (their pages are plain files, and
// vercel.json sends a wrong address under /hire, /work or /guides to
// 404.html), the API, Vercel internals and anything with a file extension
// (assets, sitemap.xml, robots.txt, llms.txt…). A new top-level section needs
// adding here, or its pages will answer 404.
export const config = { matcher: ['/', '/((?!api/|_vercel/|(?:hire|work|guides|docs|sdc)(?:/|$)|.*\\.).*)'] }

const MAIN_HOSTS = new Set(['vishalpanwar.in', 'www.vishalpanwar.in'])

const next = () => new Response(null, { headers: { 'x-middleware-next': '1' } })

export default async function middleware(request) {
  const url = new URL(request.url)

  if (url.hostname === 'learn.vishalpanwar.in') {
    if (url.pathname !== '/') return next()
    return new Response(null, { headers: { 'x-middleware-rewrite': new URL('/sdc/index.html', url).toString() } })
  }

  // Previews (*.vercel.app) behave like the live site so this can be tested.
  const isPortfolio = MAIN_HOSTS.has(url.hostname) || url.hostname.endsWith('.vercel.app')
  if (!isPortfolio || url.pathname === '/') return next()

  // Protected previews: pass the visitor's own access along to our fetch.
  const headers = {}
  if (url.hostname.endsWith('.vercel.app')) {
    for (const h of ['cookie', 'x-vercel-protection-bypass']) if (request.headers.get(h)) headers[h] = request.headers.get(h)
  }
  try {
    const page = await fetch(`${url.origin}/404.html`, { headers })
    return new Response(page.ok ? page.body : 'Page not found', {
      status: 404,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate' },
    })
  } catch {
    return next()
  }
}
