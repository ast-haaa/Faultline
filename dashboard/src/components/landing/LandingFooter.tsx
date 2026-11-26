import { FaultlineLogo } from './FaultlineLogo'

interface LandingFooterProps {
  onLaunchDashboard: () => void
}

export function LandingFooter({ onLaunchDashboard }: LandingFooterProps) {
  return (
    <footer className="border-t border-[#222222] bg-transparent py-8 text-[#A1A1AA] pointer-events-auto">
      <div className="max-w-6xl mx-auto px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <FaultlineLogo size={18} />
          <span className="text-xs text-[#52525B] font-mono">v0.5.0</span>
        </div>

        {/* Links */}
        <div className="flex items-center gap-6 text-xs text-[#A1A1AA]">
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
            className="hover:text-[#F5F5F5] transition-colors"
          >
            Dashboard
          </button>
        </div>

        {/* Attribution & License */}
        <div className="text-xs text-[#52525B] font-mono">
          <span>MIT Licensed · Open Source</span>
        </div>
      </div>
    </footer>
  )
}
