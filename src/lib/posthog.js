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
// Local dev servers stay out of the data (they were ~30% of all events).
const isLocalHost =
  typeof window !== 'undefined' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
const isConfigured = Boolean(posthogKey && posthogHost) && !isLocalHost

// admin.vishalpanwar.in is served from this same build (see index.js).
const isAdminHost =
  typeof window !== 'undefined' &&
  (window.location.hostname.startsWith('admin.') ||
    (window.location.hostname === 'localhost' && new URLSearchParams(window.location.search).has('admin')))

if (!(posthogKey && posthogHost) && process.env.NODE_ENV !== 'production') {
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
        session_recording: {
          maskAllInputs: true,
          // Replays record the URLs of network requests, and the Firebase SDK
          // puts its API key in them (?key=AIza…). Redact it before anything is
          // sent, along with the matching header in case header capture is on.
          maskCapturedNetworkRequestFn: (request) => {
            if (typeof request.name === 'string') request.name = request.name.replace(/([?&]key=)[^&#]*/gi, '$1REDACTED')
            if (request.requestHeaders) {
              for (const h of Object.keys(request.requestHeaders)) if (h.toLowerCase() === 'x-goog-api-key') request.requestHeaders[h] = 'REDACTED'
            }
            return request
          },
        },
        // The admin shows leads' contact details and revenue: never record it.
        disable_session_recording: isAdminHost,
        capture_exceptions: {
          capture_unhandled_errors: true,
          capture_unhandled_rejections: true,
          capture_console_errors: false,
        },
        // Firestore's listen channel cancels its own long-poll requests all the
        // time; each one surfaced as an unhandled "AbortError: signal is aborted
        // without reason" (500+ a week from the admin alone). Drop those.
        before_send: (event) => {
          if (event?.event !== '$exception') return event
          const p = event.properties || {}
          const values = [
            ...(p.$exception_list || []).map((e) => e?.value),
            ...(p.$exception_values || []),
            p.$exception_message,
          ]
          const isAbort = values.some((v) => typeof v === 'string' && v.includes('signal is aborted'))
          return isAbort ? null : event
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
