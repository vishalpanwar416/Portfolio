// Key and host come from REACT_APP_POSTHOG_KEY / REACT_APP_POSTHOG_HOST
// (.env.local locally, Vercel env in production). Without them PostHog stays
// off and every call below is a no-op.
//
// posthog-js is loaded as its own chunk once the page has finished loading
// and the browser is idle, so it doesn't compete with the first render (it was
// a large share of the main bundle and of mobile Total Blocking Time). Calls
// made before then (capture, identify, reset…) are queued and replayed in
// order. Every call site is fire-and-forget, so nothing waits on a return value.
const posthogKey = process.env.REACT_APP_POSTHOG_KEY
const posthogHost = process.env.REACT_APP_POSTHOG_HOST
const isConfigured = Boolean(posthogKey && posthogHost)

// admin.vishalpanwar.in is served from this same build (see index.js).
const isAdminHost =
  typeof window !== 'undefined' &&
  (window.location.hostname.startsWith('admin.') ||
    (window.location.hostname === 'localhost' && new URLSearchParams(window.location.search).has('admin')))

if (!isConfigured && process.env.NODE_ENV !== 'production') {
  console.warn('PostHog is off: set REACT_APP_POSTHOG_KEY and REACT_APP_POSTHOG_HOST in .env.local to turn it on.')
}

let client = null
const queue = []

function start() {
  import('posthog-js')
    .then(({ default: posthog }) => {
      posthog.init(posthogKey, {
        api_host: posthogHost,
        // Pageview on load and on every client-side route change (history_change),
        // plus pageleave; autocapture and session replay at PostHog's defaults.
        defaults: '2026-08-30',
        respect_dnt: true,
        // Strips personal data (e.g. email-like query params) from captured URLs.
        mask_personal_data_properties: true,
        session_recording: { maskAllInputs: true },
        // The admin shows leads' contact details and revenue: never record it.
        disable_session_recording: isAdminHost,
        capture_exceptions: {
          capture_unhandled_errors: true,
          capture_unhandled_rejections: true,
          capture_console_errors: false,
        },
      })
      posthog.register({ app: 'portfolio', surface: isAdminHost ? 'admin' : 'site' })
      client = posthog
      for (const [method, args] of queue.splice(0)) client[method]?.(...args)
    })
    .catch(() => { /* blocked by an ad blocker or offline: stay a no-op */ })
}

if (isConfigured && typeof window !== 'undefined') {
  const whenIdle = () => (window.requestIdleCallback ? window.requestIdleCallback(start, { timeout: 4000 }) : setTimeout(start, 1500))
  if (document.readyState === 'complete') whenIdle()
  else window.addEventListener('load', whenIdle, { once: true })
}

const posthog = new Proxy({}, {
  get: (_, method) => (...args) => {
    if (!isConfigured) return undefined
    if (client) return client[method]?.(...args)
    if (queue.length < 200) queue.push([method, args])
    return undefined
  },
})

export default posthog
