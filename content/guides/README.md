# Guides

Each `*.html` file here becomes `/guides/<file-name>` at build time
(`scripts/build-seo-pages.mjs`), and is added to `/guides`, the sitemap, `llms.txt`, the
matching `/hire/*` pages and the home page's static summary. The build fails with a clear
message if a file breaks the rules below.

## File format

```html
<!--meta
{
  "title": "Page title for Google, at most 60 characters",
  "description": "Meta description, at most 155 characters, says what the reader gets.",
  "h1": "The headline shown on the page",
  "summary": "One or two sentences shown under the headline and on cards.",
  "category": "System design | Backend | DevOps & cloud | Gen AI | Next.js & SEO",
  "date": "2026-12-01",
  "services": ["backend-developer"],
  "caseStudies": ["table-tap"],
  "faq": [{ "q": "A question people search for?", "a": "A direct answer in 1 to 3 sentences." }]
}
-->
<p>Opening paragraph…</p>
<h2>First section</h2>
```

- `services`: 1 or 2 slugs from `src/data/services.json` (core: `backend-developer`,
  `devops-engineer`, `nextjs-developer`, `go-developer`, `ai-developer`; specialist:
  `mvp-developer`, `saas-developer`, `aws-consultant`, `kubernetes-consultant`,
  `whatsapp-automation-developer`, `qr-ordering-system-developer`). The first one is the
  page's main call to action, so use the most specific service that fits.
- `caseStudies` (optional): slugs from `services.json`, only when the guide is really about
  that kind of system.
- `faq` (optional): 2 or 3 questions; shown on the page and as FAQPage structured data.
- Body: plain HTML with `h2`, `h3`, `p`, `ul`, `ol`, `table`, `pre><code>`, `strong`, `a`.
  No `h1`, no scripts or styles. Escape `<`, `>` and `&` inside code.

## Related guides

`related.json` lists the three guides shown under "Related guides" on each page. When you add a
guide, give it an entry and add it to the entries of 2 or 3 guides on nearby topics, so other
pages link to it. A guide without an entry gets the first ones from its category.

## Writing rules

- One search intent per guide, and no two guides answering the same question. A page that
  only rewords another one hurts the whole site.
- 800 to 1,400 words. Open with the answer, then explain. Use numbers, a table or code where
  they carry the point.
- Be accurate: commands, config and code must be valid. Say when something depends on
  workload instead of giving a made-up figure.
- First person is fine for opinions ("I'd start with…"). Claims about my own work must match
  what the site already says (see `src/data/services.json` and `src/data/experience.js`);
  don't invent clients, metrics or incidents.
- Link to 1 to 3 other guides or `/hire/*` pages inside the text where it helps the reader.
