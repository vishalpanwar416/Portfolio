// Google Analytics 4, alongside PostHog. The measurement ID comes from
// REACT_APP_GA_ID (.env.local, read at build time); without it nothing loads.
// The static pages get the same tag from scripts/build-seo-pages.mjs.
//
// Like PostHog it loads once the page is idle, stays off on local dev servers
// and on admin.vishalpanwar.in, and respects Do Not Track. GA4's enhanced
// measurement counts client-side route changes on its own.
const gaId = process.env.REACT_APP_GA_ID

function start() {
  window.dataLayer = window.dataLayer || []
  window.gtag = function gtag() { window.dataLayer.push(arguments) }
  window.gtag('js', new Date())
  window.gtag('config', gaId)
  const s = document.createElement('script')
  s.async = true
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`
  document.head.appendChild(s)
}

if (gaId && typeof window !== 'undefined') {
  const host = window.location.hostname
  const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(host)
  const doNotTrack = navigator.doNotTrack === '1' || window.doNotTrack === '1'
  if (!isLocalHost && !host.startsWith('admin.') && !doNotTrack) {
    const whenIdle = () => (window.requestIdleCallback ? window.requestIdleCallback(start, { timeout: 4000 }) : setTimeout(start, 1500))
    if (document.readyState === 'complete') whenIdle()
    else window.addEventListener('load', whenIdle, { once: true })
  }
}
