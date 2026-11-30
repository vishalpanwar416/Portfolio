import { motion } from 'framer-motion'
import { ExternalLink, Github, Lock } from 'lucide-react'
import SectionShell from '../components/SectionShell'
import SectionHeader from '../components/SectionHeader'
import { usePortfolio } from '../contexts/PortfolioContext'
import { Spotlight, useTilt } from '../components/Interactive'
import posthog from '../lib/posthog'
import services from '../data/services.json'

// Projects with a static case study page (/work/<slug>), matched by name so it
// also works for projects published from the admin.
const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const CASE_STUDY = Object.fromEntries(services.caseStudies.map((c) => [norm(c.name), c.slug]))

function ProjectCard({ project, className = '', index = 0 }) {
  const { sectionContent } = usePortfolio()
  const tilt = useTilt(5)
  const hasLive = project.live && !project.private
  const hasGithub = Boolean(project.github)

  return (
    <motion.article
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ delay: index * 0.05 }}
      className={`group relative overflow-hidden flex flex-col p-6 rounded-2xl bg-white/[0.03] border border-white/10 hover:border-white/20 transition-colors ${className}`}
      whileHover={{ y: -4 }}
      {...tilt}
    >
      <Spotlight />
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className={`${project.wideImage ? 'h-14 w-28 bg-white' : 'h-14 w-14 bg-black/50'} rounded-xl border border-white/10 flex items-center justify-center p-1 overflow-hidden transition-transform duration-500 group-hover:scale-110 group-hover:-rotate-3`}>
          {project.image && (
            <img src={project.image} alt={`${project.title} logo`} className="max-h-full max-w-full object-contain" />
          )}
        </div>
        {project.private && (
          <span className="inline-flex items-center gap-1 px-2 py-1 text-[10px] uppercase tracking-wider text-gray-500 border border-white/10 rounded-full">
            <Lock className="w-3 h-3" />
            NDA
          </span>
        )}
      </div>

      <h3 className="text-lg font-semibold text-gray-200 mb-2">{project.title}</h3>
      <p className="text-sm text-gray-400 leading-relaxed mb-4 flex-1">{project.description}</p>

      <div className="flex flex-wrap gap-1.5 mb-4">
        {project.tech.slice(0, 5).map((tech) => (
          <span
            key={tech}
            className="px-2 py-0.5 text-[10px] uppercase tracking-wide text-gray-500 border border-white/5 rounded"
          >
            {tech}
          </span>
        ))}
      </div>

      {CASE_STUDY[norm(project.title)] && (
        <a
          href={`/work/${CASE_STUDY[norm(project.title)]}`}
          className="mb-4 inline-flex w-fit items-center gap-1 text-xs font-semibold text-orange-400 hover:text-orange-300 transition-colors"
          onClick={() => posthog.capture('case_study_opened', { project: CASE_STUDY[norm(project.title)], source: 'portfolio-card' })}
        >
          Read the case study →
        </a>
      )}

      <div className="flex gap-2 mt-auto">
        {hasGithub && (
          <a
            href={project.github}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-white/10 text-gray-300 hover:bg-white/5 transition-colors"
            onClick={() => posthog.capture('project_code_opened', { project_position: index + 1 })}
          >
            <Github className="w-3.5 h-3.5" />
            {sectionContent.portfolio.viewCode}
          </a>
        )}
        {hasLive ? (
          <a
            href={project.live}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-white text-black hover:bg-gray-200 transition-colors ${hasGithub ? 'flex-1' : 'w-full'}`}
            onClick={() => posthog.capture('project_demo_opened', { project_position: index + 1 })}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {sectionContent.portfolio.viewDemo}
          </a>
        ) : project.private ? (
          <span className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs text-gray-500 border border-white/5">
            Company product
          </span>
        ) : hasGithub ? (
          <span className="flex-1 inline-flex items-center justify-center px-3 py-2 rounded-lg text-xs text-gray-500 border border-white/5">
            Private repo
          </span>
        ) : null}
      </div>
    </motion.article>
  )
}

export default function Portfolio() {
  const { projects, sectionContent } = usePortfolio()
  const featured = projects.filter((p) => p.featured)
  const rest = projects.filter((p) => !p.featured)

  return (
    <SectionShell id="portfolio">
      <SectionHeader
        label="05 / Work"
        title={sectionContent.portfolio.title}
        subtitle={sectionContent.portfolio.subtitle}
      />

      <div className="grid md:grid-cols-2 gap-6 mb-6">
        {featured.map((project, i) => (
          <ProjectCard
            key={project.title}
            project={project}
            index={i}
            className="md:min-h-[320px]"
          />
        ))}
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {rest.map((project, i) => (
          <ProjectCard key={project.title} project={project} index={i + featured.length} />
        ))}
      </div>
    </SectionShell>
  )
}
