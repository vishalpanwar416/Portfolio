// Single entry point for every /api/admin/<route> call. Vercel's Hobby plan
// allows 12 functions per deployment, so the handlers live in _routes/
// (underscore = not deployed on their own) and this file dispatches.
//
// Each handler is required on first use, not at start-up: a cold start for the
// laptop agent's report then loads laptop.js and what it needs instead of all
// thirty routes (and web-push), which is function CPU the Hobby plan meters.
// The paths stay literal so Vercel's file tracing still bundles every route.
const routes = {
  apps: () => require('./_routes/apps'),
  check: () => require('./_routes/check'),
  cloud: () => require('./_routes/cloud'),
  deploys: () => require('./_routes/deploys'),
  docs: () => require('./_routes/docs'),
  domains: () => require('./_routes/domains'),
  firebase: () => require('./_routes/firebase'),
  github: () => require('./_routes/github'),
  heartbeat: () => require('./_routes/heartbeat'),
  indexing: () => require('./_routes/indexing'),
  instagram: () => require('./_routes/instagram'),
  jobs: () => require('./_routes/jobs'),
  laptop: () => require('./_routes/laptop'),
  lead: () => require('./_routes/lead'),
  linkedin: () => require('./_routes/linkedin'),
  marketing: () => require('./_routes/marketing'),
  monitor: () => require('./_routes/monitor'),
  notify: () => require('./_routes/notify'),
  payments: () => require('./_routes/payments'),
  portfolio: () => require('./_routes/portfolio'),
  projects: () => require('./_routes/projects'),
  push: () => require('./_routes/push'),
  registry: () => require('./_routes/registry'),
  searchconsole: () => require('./_routes/searchconsole'),
  seo: () => require('./_routes/seo'),
  stacky: () => require('./_routes/stacky'),
  status: () => require('./_routes/status'),
  supabase: () => require('./_routes/supabase'),
  traffic: () => require('./_routes/traffic'),
  vitals: () => require('./_routes/vitals'),
};

module.exports = async (req, res) => {
  const name = String(req.query.route || '');
  if (!Object.hasOwn(routes, name)) return res.status(404).json({ error: 'not found' });
  return routes[name]()(req, res);
};
