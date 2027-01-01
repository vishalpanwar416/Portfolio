// Sign-in uses the vishalpanwar-in Firebase project — the owner account there
// carries the `superAdmin` claim this dashboard requires. A named app keeps it
// separate from anything else that might initialise Firebase on the page.
import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

const app = initializeApp(
  {
    apiKey: 'AIzaSyB1aYOBER1WzSVi6JZllr0XmxaZF79jaQM',
    // Live, sign-in runs on the dashboard's own address (cloudflare/worker.js passes it on).
    authDomain: window.location.hostname === 'admin.vishalpanwar.in' ? window.location.hostname : 'vishalpanwar-in.firebaseapp.com',
    projectId: 'vishalpanwar-in',
  },
  'vp-admin'
)

export const auth = getAuth(app)
export const db = getFirestore(app)

// Notes, links and hand-added sites, one doc per site. Owner-only in
// vp-monitor's firestore.rules.
export const SITES_COLLECTION = 'vp_sites'

// Job openings for the Jobs page, one doc per opening (fp-<FAANGPlus id>).
// Same owner-only rule, kept separate so other pages don't load them.
export const JOBS_COLLECTION = 'vp_jobs'
