// Cloudflare Worker in front of the static build (see wrangler.jsonc).
//
// It does what vercel.json and middleware.js did on Vercel and that static
// hosting alone can't: per-host redirects, the learn subdomain, the admin
// API and response headers. Pages and files themselves come from the build
// folder through env.ASSETS, which also gives the /hire (no slash) addresses
// and a real 404 with build/404.html for anything unknown. Requests under
// /static and /logos never reach this Worker.
const APEX = 'https://vishalpanwar.in'
const TO_HOME = new Set(['status.vishalpanwar.in'])
// Short addresses for sharing. Nothing is published on them: a subdomain ranks
// as its own site, so the guides stay on the main address.
const BLOG = 'blog.vishalpanwar.in'
const RESUME = 'resume.vishalpanwar.in'

const withHeaders = (res, extra) => {
  const out = new Response(res.body, res)
  out.headers.set('X-Content-Type-Options', 'nosniff')
  out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  out.headers.set('X-Frame-Options', 'DENY')
  for (const [k, v] of Object.entries(extra || {})) out.headers.set(k, v)
  return out
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const host = url.hostname
    const path = url.pathname

    if (host === 'www.vishalpanwar.in') return Response.redirect(APEX + path + url.search, 301)
    if (TO_HOME.has(host)) return Response.redirect(APEX + '/', 302)
    // blog.vishalpanwar.in/<slug> opens that guide; the root opens the list.
    if (host === BLOG) {
      const slug = path.replace(/^\/(guides\/?)?/, '').replace(/\/+$/, '')
      return Response.redirect(APEX + '/guides' + (slug ? '/' + slug : '') + url.search, 301)
    }
    if (host === RESUME) return Response.redirect(APEX + '/resume/Vishal_Panwar_Resume.pdf', 302)

    // Everything below serves content, so only over https. The redirects above
    // already go to https in one hop. Preview workers.dev and localhost as they are.
    if (url.protocol === 'http:' && host.endsWith('vishalpanwar.in')) return Response.redirect(`https://${host}${path}${url.search}`, 301)

    // Google sign-in for the admin and the study pages runs on the page's own
    // address (authDomain), passed on to Firebase here. Run on firebaseapp.com
    // instead, a full-page sign-in comes back signed out: browsers keep the two
    // sites' storage apart. Sent as is: the page opens one of these in a frame.
    if (/^\/__\/(auth|firebase)\//.test(path)) {
      const headers = new Headers(request.headers)
      for (const name of ['host', 'cookie', 'authorization']) headers.delete(name)
      const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body
      return fetch('https://vishalpanwar-in.firebaseapp.com' + path + url.search, { method: request.method, headers, body, redirect: 'manual' })
    }

    // The admin API runs on AWS Lambda (the vp-monitor repo). The dashboard calls
    // it on its own origin, so pass those requests straight through.
    if (path.startsWith('/api/')) {
      if (!path.startsWith('/api/admin/')) return new Response('{"error":"not found"}', { status: 404, headers: { 'content-type': 'application/json' } })
      const target = new URL(path + url.search, env.ADMIN_API)
      const headers = new Headers(request.headers)
      headers.delete('host')
      const body = request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body
      return fetch(target, { method: request.method, headers, body, redirect: 'manual' })
    }

    // learn.vishalpanwar.in is the study checklist (build/sdc) at its root.
    if (host === 'learn.vishalpanwar.in') {
      if (path === '/sdc' || path.startsWith('/sdc/')) return Response.redirect(`https://${host}/`, 301)
      if (path === '/') return withHeaders(await env.ASSETS.fetch(new Request(new URL('/sdc', url), request)))
      // The site's own pages belong to the main address. Served here too they
      // showed up in Google as second copies (learn.…/guides/…) and split the
      // ranking of the real ones.
      if (/^\/(guides|hire|work)(\/|$)/.test(path)) return Response.redirect(APEX + path.replace(/\/+$/, '') + url.search, 301)
    }

    // Permanent, as on Vercel; the assets layer alone answers /hire/ with a 307.
    if (path.length > 1 && path.endsWith('/')) return Response.redirect(url.origin + path.replace(/\/+$/, '') + url.search, 301)

    let res = await env.ASSETS.fetch(request)
    const extra = {}
    // The workers.dev address is a copy of the site: keep it out of search.
    if (host.endsWith('.workers.dev')) extra['X-Robots-Tag'] = 'noindex, nofollow'

    if (host.startsWith('admin.')) {
      // The dashboard is a single-page app: any page address is index.html.
      if (res.status === 404 && !path.split('/').pop().includes('.')) res = await env.ASSETS.fetch(new Request(new URL('/', url), request))
      extra['X-Robots-Tag'] = 'noindex, nofollow'
      extra['Cache-Control'] = 'no-store'
    } else if (path === '/og-image.png') {
      extra['Cache-Control'] = 'public, max-age=86400, stale-while-revalidate=604800'
    } else if (path === '/sitemap.xml') {
      extra['Cache-Control'] = 'public, max-age=3600'
    }
    return withHeaders(res, extra)
  },
}
