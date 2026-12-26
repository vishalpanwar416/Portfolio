# SEO and freelance enquiries

Goal: clients searching "freelance backend developer India", "hire DevOps / SRE freelancer",
"Next.js / Go developer for hire" find vishalpanwar.in and send an enquiry.

## How it fits together

- **`src/data/services.json`**: the freelance offer (services, engagement types, process, FAQ,
  case studies). It is the single source for both:
  - the **Services** section on the home page (`src/Sections/Services.jsx`);
  - the static pages built by **`scripts/build-seo-pages.mjs`**, which runs after
    `react-scripts build` (`npm run build`).
- **Static pages** (plain HTML, crawlable without JavaScript, each with its own title,
  description, canonical, OG/Twitter tags, JSON-LD and an enquiry form):
  - `/hire`: services hub (ProfessionalService + OfferCatalog, FAQPage, BreadcrumbList)
  - `/hire/backend-developer`, `/hire/devops-engineer`, `/hire/nextjs-developer`,
    `/hire/go-developer`, `/hire/ai-developer` (Service, FAQPage, BreadcrumbList)
  - `/work`, `/work/table-tap`, `/work/sanero`, `/work/splink-pro`, `/work/aarambh`,
    `/work/editiontv`, `/work/ays-developers`, `/work/a-one-movers`, `/work/panwar-travels`
    (case studies; portfolio cards link to them by project name)
  - `/guides` and `/guides/<slug>`: technical and system design guides, one file each in
    `content/guides/*.html` (format and writing rules in `content/guides/README.md`). Each has
    TechArticle, FAQPage and BreadcrumbList data, links to its `/hire/*` service and case
    studies, related guides and the enquiry form. `/hire/*` pages list their guides.
  - `vercel.json` rewrites the clean URLs to `<path>/index.html` and redirects trailing slashes.
- **Home page**: the build also puts a static summary (services and case-study links) inside
  `#root`, so non-JS crawlers see real content; React replaces it on load.
- **Sitemap**: `build/sitemap.xml` is generated with every page (67 URLs with 50 guides); `lastmod` comes from the git
  date of the content (`public/sitemap.xml` is a copy for reference).
- **Leads**: the static pages' forms and the home contact form post to `/api/admin/lead`,
  the same flow as before (admin Leads list, phone push, Leads WhatsApp group). The message
  starts with `Project: …` (and `Budget: …` on the static pages). UTM medium is
  `hire-page`, `guide` or `contact-form`.

## Indexing job

`vp-monitor/api/admin/_routes/indexing.js`, run by `.github/workflows/indexing.yml` after every successful
production deploy, every day at 9:30 IST, and on demand (Actions → "Submit pages for indexing").

1. Reads the live sitemap.
2. **IndexNow** (Bing, Yandex, Seznam, Naver…): submits new or changed URLs. The key file is
   `public/05ab1742dc60ac729461cf55052f2a25.txt` (public by design).
3. **Google**: resubmits the sitemap in Search Console. Google doesn't support IndexNow, and its
   Indexing API is only allowed for job-posting and livestream pages, so the sitemap is the
   supported route.
4. **URL Inspection**: checks up to 25 pages per run (oldest check first) and records verdict,
   coverage and last crawl in the `seo-indexing` doc in `vp_sites`. Sends a `seo` alert when
   a page newly gets indexed or drops out. `GET /api/admin/indexing` returns the state.

Needs: the `GCP_SA_KEY` service account added to the `vishalpanwar.in` Search Console
property as **Owner** (sitemap submit needs Owner; inspection works with Full/Restricted),
and the existing `MONITOR_SECRET` repo secret.

## Conversion funnel (PostHog events)

| Event | Where | Properties |
|---|---|---|
| `hire_cta_clicked` | Hero "Start a Project", nav, Services cards, static-page buttons | `source`, `service`, `page` |
| `enquiry_form_started` | first keystroke in a form | `surface` (`home` / `hire-page` / `guide`), `service` |
| `enquiry_submitted` | lead saved (`channel: form`) or WhatsApp opened (`channel: whatsapp`) | `project_type`, `budget`, `surface` |
| `enquiry_failed` | lead API error | `reason` |
| `case_study_opened` | "Read the case study" on a portfolio card | `project`, `source` |

Existing events (`whatsapp_enquiry_started`, `contact_link_opened`, `resume_downloaded`,
`meeting_booking_opened`) are unchanged. Suggested PostHog funnel: `$pageview` (path starts
with `/hire` or `/`) → `hire_cta_clicked` → `enquiry_form_started` → `enquiry_submitted`.

PostHog now loads after the page is idle on both the SPA (`src/lib/posthog.js`, calls are
queued until then) and the static pages.

## Before / after (2026-12-01)

### Titles and descriptions

| | Before | After |
|---|---|---|
| Home title | Vishal Panwar \| Software Engineer \| Backend · DevOps · SRE | Vishal Panwar \| Freelance Backend & DevOps Engineer in India (Go, Next.js, Kubernetes) |
| Home description | job-seeking ("open to remote and hybrid roles") | hire intent: services, stack, "free 30-minute call" |
| Other pages | none (one URL) | 12 static pages with intent-specific titles, e.g. "Hire a Freelance DevOps / SRE Engineer (Kubernetes, Terraform, GCP, AWS)" |

### Structured data

| Before | After |
|---|---|
| Person, WebSite, ProfilePage on `/` | Same, Person now `makesOffer` → ProfessionalService; plus ProfessionalService with an OfferCatalog of 5 Services on `/` and `/hire`; Service + FAQPage + BreadcrumbList on each `/hire/*`; CreativeWork + BreadcrumbList on each `/work/*`; CollectionPage on `/work` |

FAQ rich results are only shown for a few authoritative sites now, but FAQPage still describes
the visible FAQ.

### Crawlability

| Before | After |
|---|---|
| `#root` empty without JS; a one-paragraph `<noscript>` | Static summary in `#root` + 12 static pages; `/api/` disallowed in robots.txt |
| sitemap: 1 URL, lastmod 2026-07-19; never submitted to Search Console | 13 URLs, git-dated lastmod; submitted in Search Console on 2026-12-01; resubmitted by the job |

### Lighthouse (local production build, python static server, median of 3 runs)

| | Perf | SEO | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|---|
| Home, mobile, before | 26 | 100 | 5.9 s | 23.5 s | 3,827 ms | 0 |
| Home, mobile, after | 48 | 100 | 1.5 s | 5.6 s | 3,178 ms | 0.027 |
| Home, desktop, before | 41 | 100 | 1.4 s | 4.4 s | 638 ms | 0.001 |
| Home, desktop, after | 70 | 100 | 0.8 s | 1.8 s | 573 ms | 0.002 |
| `/hire/backend-developer`, mobile | 93 | 100 | 0.9 s | 0.9 s | 320 ms | 0 |

Live site before (single run, Vercel): mobile perf 34 (LCP 19.7 s), desktop 71, SEO 100.
The machine was under load during the local runs, so TBT is inflated in both columns; compare
the columns with each other rather than with field data.

Second pass (2026-12-01), same setup, median of 3:

| | Perf | LCP | TBT | Speed Index |
|---|---|---|---|---|
| Home, mobile, before | 47 | 5.7 s | 2,946 ms | 4.2 s |
| Home, mobile, after | 66 | 4.6 s | 699 ms | 2.2 s |
| Home, desktop, before | 70 | 1.8 s | 573 ms | — |
| Home, desktop, after | 92 | 1.8 s | 46 ms | — |

- The `.noise-texture` grain (an SVG turbulence filter on every section) no longer animates.
  It jittered 5 times a second forever at 1.5–2.5% opacity, re-rendering the filter and
  roughly tripling style/layout work.
- About and Services are lazy-loaded like the other below-the-fold sections;
  `startProject` moved to `src/lib/startProject.js` so the hero doesn't pull Services in.

What changed for performance:
- removed the first-visit splash screen (it held the page for ≥1.2 s and was the main LCP cost);
- PostHog loaded on idle instead of in the main bundle (main.js 266 KB → 134 KB gzipped);
- below-the-fold sections lazy-loaded; the hero's LCP paragraph no longer starts invisible;
- fonts: one `<link>` with the 7 weights in use instead of three chained CSS `@import`s
  (4 families, 27 weights);
- `logo.png` / `favicon.png` were 1024 px, 1.3 MB each (loaded twice): now 160–512 px, 2–18 KB.

### Search Console baseline (29 Aug – 28 Nov 2026)

13 clicks, 466 impressions, CTR 2.8%, average position 5.7. Queries: only branded
("vishal panwar" 212 impressions / 8 clicks, "credaihomes", "stacky"). No non-branded
hire-intent queries yet: that's what the new pages target. Check again 4–8 weeks after deploy.

## Guides (2026-12-01)

First batch: 25 guides (7 system design, 6 backend, 6 DevOps & cloud, 3 Gen AI, 3 Next.js & SEO),
900 to 1,400 words each. The Go code was compiled, the SQL run on PostgreSQL 16 and the
Terraform validated; the rest of the code was written carefully but not executed. Worth a
read-through before relying on a guide in a client conversation.

Second batch (2026-12-02): 25 more (5 per category: URL shortener, chat, feed, file upload,
multi-tenant SaaS; ECS Fargate vs EKS, ECS Fargate with Terraform, Aurora vs RDS, AWS vs GCP,
Docker images; Go vs Node.js, Postgres full-text search, idempotency keys, JWT vs sessions,
Redis caching; LLM tool calling, LLM evals, pgvector vs vector DBs, structured extraction,
Flutter backends; INP, self-hosted Next.js, structured data, leaving CRA, incident response).
SQL ran on PostgreSQL 17, Go compiled and tested, Terraform validated against aws provider 6,
Dockerfiles built, TypeScript type-checked. Not run: Redis commands, pgvector SQL, real cloud
APIs. Sitemap: 67 URLs.

The target is about 300 pages. Add them in batches of 20 to 30 and check Search Console
(Pages and Queries) two to four weeks after each batch: if guides sit in "Crawled, currently
not indexed", improve the ones that are live before adding more. Google's scaled-content
policy penalises pages mass-produced to rank, and a young domain is the most exposed, so
every guide needs its own search intent and real substance. The build rejects guides under
500 words and duplicate titles.

Baseline before the guides went live, read on 2026-12-01:
- Search Console, last 28 days: 3 clicks, 103 impressions, position 6.3; queries only
  "vishal panwar", "stacky", "credaihomes". URL Inspection: 15 of 16 pages indexed.
- PostHog (installed 2026-11-30, project shared with Sanero and other sites): 30 visitors,
  79 page views, 3 visitors from organic search.

## Next ideas

- Next guide batches: more system design (URL shortener, chat, feed, search, file upload),
  AWS (ECS Fargate, Aurora, Cognito), Flutter backends, Node.js/TypeScript APIs, comparisons
  ("X vs Y") and cost questions, which carry the most hire intent.
- Links from outside: a "Built by Vishal Panwar" footer link on client and own sites to the
  matching `/work/*` page, and the guides shared on LinkedIn and dev.to (canonical to this site).
  Content alone ranks slowly on a domain with few links.
- Unknown URLs return the home page with status 200 (the Create React App fallback on Vercel)
  instead of a 404.

- Tighten titles to ~60 characters and descriptions to ~155 where Google truncates them.
- More case studies (AYS Developers, A One Movers, Discovr.ai) and one page per city/region
  only if Search Console shows demand.
- Short technical write-ups (e.g. "Terraform for Cloud Run", "Go API p95 latency") linking to
  the matching `/hire/*` page.
- Show the `seo-indexing` doc in the admin Marketing → SEO view.

## Check on 2026-12-26

- Search Console, last 28 days: 23 clicks, 4,081 impressions, CTR 0.6%, average position 30.8
  (28 days to 2026-12-01: 3 clicks, 103 impressions). URL Inspection: 71 of 73 pages indexed.
- Closest to page one are the comparison guides: `go-vs-nodejs-for-backend` (position 8.0,
  133 impressions), `cloud-run-vs-kubernetes` (8.9), `aws-vs-gcp-for-startups` (9.8),
  `ecs-fargate-vs-eks` (12.7), `aurora-vs-rds-postgresql` (18.8). Most other guides sit at
  positions 20 to 45. Non-branded queries seen: "vite to next.js conversion", "aurora postgresql
  vs rds postgresql", "hire rag developers", "aws consultant", "qr ordering system".
- `learn.vishalpanwar.in` was serving every `/guides`, `/hire` and `/work` page as a second
  copy, and Google listed about 30 of them separately. They now 301 to the main address
  (`cloudflare/worker.js`).
- Google Analytics 4 added (property "vishalpanwar.in", `REACT_APP_GA_ID`), next to PostHog.
- PostHog, last 28 days: 135 page views, 17 sessions from Google; a good share of the "direct"
  sessions are zero-second, one-page visits that look automated.
