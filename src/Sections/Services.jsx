import { motion } from 'framer-motion'
import { ArrowUpRight, Server, Cloud, Globe, Cpu, Sparkles } from 'lucide-react'
import SectionShell from '../components/SectionShell'
import SectionHeader from '../components/SectionHeader'
import { smoothScrollTo } from '../lib/utils.js'
import posthog from '../lib/posthog'
import services from '../data/services.json'

const ICONS = { 'backend-developer': Server, 'devops-engineer': Cloud, 'nextjs-developer': Globe, 'go-developer': Cpu, 'ai-developer': Sparkles }

/** Scrolls to the contact form with this project type picked (Contacts.jsx listens). */
export function startProject(source, project = '') {
  posthog.capture('hire_cta_clicked', { source, service: project, page: '/' })
  window.dispatchEvent(new CustomEvent('portfolio:enquire', { detail: { project } }))
  smoothScrollTo('contact')
}

// The freelance offer, from src/data/services.json. The same file builds the
// static /hire and /work pages (scripts/build-seo-pages.mjs); the links here
// go to them, so search engines find them from the home page too.
export default function Services() {
  return (
    <SectionShell id="services">
      <SectionHeader
        label="02 / Services"
        title="Hire Me for Your Project"
        subtitle="Freelance backend, DevOps and Gen AI engineering for startups and small teams. One engineer who designs it, builds it, ships it and keeps it running."
      />

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {services.services.map((s, i) => {
          const Icon = ICONS[s.slug] || Server
          return (
            <motion.div
              key={s.slug}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.05 }}
              className="group flex flex-col p-6 rounded-2xl bg-white/[0.03] border border-white/10 hover:border-white/25 transition-colors"
            >
              <div className="p-2.5 w-fit rounded-lg bg-black/40 border border-white/10 mb-4">
                <Icon className="w-5 h-5 text-orange-500" />
              </div>
              <h3 className="text-lg font-semibold text-white">{s.name}</h3>
              <p className="mt-2 text-sm text-gray-400 leading-relaxed flex-1">{s.short}</p>
              <div className="mt-5 flex items-center gap-4 text-sm">
                <button
                  type="button"
                  onClick={() => startProject('services-card', s.name)}
                  className="font-semibold text-white hover:text-orange-400 transition-colors"
                >
                  Start a project
                </button>
                <a
                  href={`/hire/${s.slug}`}
                  className="inline-flex items-center gap-1 text-gray-500 hover:text-gray-200 transition-colors"
                  onClick={() => posthog.capture('hire_cta_clicked', { source: 'services-details', service: s.slug, page: '/' })}
                >
                  Details <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </div>
            </motion.div>
          )
        })}

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          className="flex flex-col justify-between p-6 rounded-2xl bg-orange-500/[0.07] border border-orange-500/25"
        >
          <div>
            <p className="text-xs uppercase tracking-[0.28em] text-orange-400/80">Ways to work together</p>
            <ul className="mt-4 space-y-3">
              {services.engagements.map((e) => (
                <li key={e.name}>
                  <p className="text-sm font-semibold text-white">{e.name}</p>
                  <p className="text-xs text-gray-400 leading-relaxed">{e.priceHint || e.body}</p>
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={() => startProject('services-engagements')}
            className="mt-6 w-full py-3 rounded-xl bg-white text-black text-sm font-semibold hover:bg-gray-200 transition-colors"
          >
            Get a free quote
          </button>
        </motion.div>
      </div>

      <div className="mt-10 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-gray-500">
        <span className="text-xs uppercase tracking-[0.28em] text-gray-600">Case studies</span>
        {services.caseStudies.map((c) => (
          <a key={c.slug} href={`/work/${c.slug}`} className="text-gray-400 hover:text-white transition-colors">
            {c.name}
          </a>
        ))}
        <a href="/hire" className="inline-flex items-center gap-1 text-orange-400 hover:text-orange-300 transition-colors">
          How I work <ArrowUpRight className="w-3.5 h-3.5" />
        </a>
      </div>

      {/* Same questions as /hire; the build adds FAQPage structured data for them. */}
      <div className="mt-12 max-w-3xl">
        <h3 className="text-xs uppercase tracking-[0.28em] text-gray-500 mb-4">Questions clients ask</h3>
        <div className="space-y-2">
          {services.faq.map((f) => (
            <details key={f.q} className="group rounded-xl border border-white/10 bg-white/[0.02] px-5 py-4 open:border-white/20">
              <summary className="cursor-pointer list-none text-sm font-medium text-gray-200 flex items-center justify-between gap-4">
                {f.q}
                <span className="text-gray-500 transition-transform group-open:rotate-45" aria-hidden>+</span>
              </summary>
              <p className="mt-3 text-sm text-gray-400 leading-relaxed">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </SectionShell>
  )
}
