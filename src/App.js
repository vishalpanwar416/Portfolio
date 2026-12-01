import Navbar from './components/navbar.jsx'
import Hero from './Sections/Hero'
import { lazy, Suspense, useEffect } from 'react'
import ScrollProgress from './components/ScrollProgress'
import BackToTop from './components/BackToTop'
import { PointerGlow } from './components/Interactive'
import { PortfolioProvider } from './contexts/PortfolioContext'

// Below-the-fold sections load as their own chunks right after the first
// render, so the hero paints without waiting for the whole page to mount.
const About = lazy(() => import('./Sections/About'))
const Services = lazy(() => import('./Sections/Services'))
const Skills = lazy(() => import('./Sections/Skills'))
const Certifications = lazy(() => import('./Sections/Certifications'))
const Portfolio = lazy(() => import('./Sections/Portfolio'))
const Apps = lazy(() => import('./Sections/Apps'))
const Contact = lazy(() => import('./Sections/Contacts'))
const Footer = lazy(() => import('./Sections/Footer'))

/** Mounted with the lazy sections: honours links like vishalpanwar.in/#contact. */
function ScrollToHash() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1))
    if (id) document.getElementById(id)?.scrollIntoView()
  }, [])
  return null
}

// The first-visit splash screen (components/LoadingScreen) used to hold the
// page for at least 1.2s, which pushed mobile LCP past 19s in Lighthouse.
// The page now renders straight away; the component is kept if it's wanted back.
export default function App() {
  return (
    <PortfolioProvider>
      <ScrollProgress />
      <BackToTop />
      <div className="min-h-screen bg-black relative">
        <PointerGlow />
        <Navbar />
        <Hero />
        <Suspense fallback={<div className="min-h-screen bg-black" />}>
          <About />
          <Services />
          <Skills />
          <Certifications />
          <Portfolio />
          <Apps />
          <Contact />
          <Footer />
          <ScrollToHash />
        </Suspense>
      </div>
    </PortfolioProvider>
  )
}
