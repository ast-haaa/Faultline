import { useState } from 'react'
import { FaultlineLogo } from './FaultlineLogo'
import { Github, Menu, X } from 'lucide-react'

interface LandingNavbarProps {
  onLaunchDashboard: () => void
}

export function LandingNavbar({ onLaunchDashboard }: LandingNavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  return (
    <header className="w-full py-6 relative z-40">
      <div className="max-w-[1280px] mx-auto px-6 sm:px-10 flex items-center justify-between gap-6">
        <a
          href="/"
          className="inline-flex items-center transition-opacity duration-150 hover:opacity-85"
        >
          <FaultlineLogo size={24} />
        </a>

        <nav className="hidden md:flex items-center gap-8 text-[13.5px] text-[#A1A1AA]">
          <a href="#features" className="hover:text-white transition-colors duration-150">
            Architecture
          </a>
          <a href="#demo" className="hover:text-white transition-colors duration-150">
            Diff Inspector
          </a>
          <a
            href="https://github.com/ast-haaa/Faultline#documentation"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-white transition-colors duration-150"
          >
            Documentation
          </a>
          <a
            href="https://github.com/ast-haaa/Faultline"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-white transition-colors duration-150"
          >
            GitHub
          </a>
          <button
            type="button"
            onClick={onLaunchDashboard}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[13px] font-medium text-white bg-white/[0.05] border border-white/[0.16] hover:bg-white/[0.12] hover:border-white/[0.28] transition-all duration-150"
          >
            <Github className="size-3.5" strokeWidth={1.7} />
            <span>Sign in with GitHub</span>
          </button>
        </nav>

        <div className="flex md:hidden">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 rounded-lg border border-white/[0.1] text-[#A1A1AA] hover:text-white"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="md:hidden mt-3 mx-6 rounded-xl bg-[#090A0D]/95 backdrop-blur-md border border-white/[0.1] p-4 flex flex-col gap-3 text-[14px] text-[#A1A1AA]">
          <a href="#features" onClick={() => setMobileMenuOpen(false)} className="hover:text-white py-1">
            Architecture
          </a>
          <a href="#demo" onClick={() => setMobileMenuOpen(false)} className="hover:text-white py-1">
            Diff Inspector
          </a>
          <a
            href="https://github.com/ast-haaa/Faultline#documentation"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMobileMenuOpen(false)}
            className="hover:text-white py-1"
          >
            Documentation
          </a>
          <a
            href="https://github.com/ast-haaa/Faultline"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setMobileMenuOpen(false)}
            className="hover:text-white py-1"
          >
            GitHub
          </a>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false)
              onLaunchDashboard()
            }}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-full text-[13px] font-medium text-white bg-white/[0.06] border border-white/[0.16]"
          >
            <Github className="size-3.5" />
            <span>Sign in with GitHub</span>
          </button>
        </div>
      )}
    </header>
  )
}
