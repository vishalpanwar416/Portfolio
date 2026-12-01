import posthog from './posthog'
import { smoothScrollTo } from './utils.js'

/**
 * "Start a project" buttons: log the click, pick the project type in the
 * contact form (Contacts.jsx listens for `portfolio:enquire`) and scroll there.
 */
export function startProject(source, project = '') {
  posthog.capture('hire_cta_clicked', { source, service: project, page: '/' })
  window.dispatchEvent(new CustomEvent('portfolio:enquire', { detail: { project } }))
  smoothScrollTo('contact')
}
