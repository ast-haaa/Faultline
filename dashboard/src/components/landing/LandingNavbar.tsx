import { useState } from 'react'
import { FaultlineLogo } from './FaultlineLogo'
import { Github, Menu, X } from 'lucide-react'

interface LandingNavbarProps {
  onLaunchDashboard: () => void
}

export function LandingNavbar({ onLaunchDashboard }: LandingNavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-black/85 backdrop-blur-md border-b border-[#222222] transition-all">
      <div className="max-w-6xl mx-auto px-6 lg:px-8 h-16 flex items-center justify-between">
        {/* Brand */}
        <a href="/" className="transition-opacity hover:opacity-85">
          <FaultlineLogo size={22} />
        </a>

        {/* Desktop Navigation Links */}
        <nav className="hidden md:flex items-center gap-8 text-[13px] font-medium text-[#A1A1AA]">
          <a
            href="https://github.com/ast-haaa/Faultline#documentation"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#F5F5F5] transition-colors"
          >
            Documentation
          </a>

          <a
            href="https://github.com/ast-haaa/Faultline"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#F5F5F5] transition-colors"
          >
            GitHub
          </a>

          <button
            type="button"
            onClick={onLaunchDashboard}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[12.5px] font-medium text-[#F5F5F5] border border-[#222222] hover:border-neutral-500 hover:bg-[#111111] transition-all"
          >
            <Github className="size-3.5" />
            <span>Sign in with GitHub</span>
          </button>
        </nav>

        {/* Mobile Menu Button */}
        <div className="flex md:hidden items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-1.5 text-[#A1A1AA] hover:text-[#F5F5F5]"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-black border-b border-neutral-900 px-6 py-5 flex flex-col gap-4 text-sm text-neutral-400">
          <a
            href="https://github.com/ast-haaa/Faultline#documentation"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-white py-1"
            onClick={() => setMobileMenuOpen(false)}
          >
            Documentation
          </a>
          <a
            href="https://github.com/ast-haaa/Faultline"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-white py-1"
            onClick={() => setMobileMenuOpen(false)}
          >
            GitHub
          </a>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false)
              onLaunchDashboard()
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-xs font-medium text-white border border-neutral-800 hover:border-neutral-600 bg-neutral-900/40"
          >
            <Github className="size-3.5" />
            <span>Sign in with GitHub</span>
          </button>
        </div>
      )}
    </header>
  )
}
