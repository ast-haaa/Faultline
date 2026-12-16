import { FaultlineLogo } from './FaultlineLogo'

interface LandingFooterProps {
  onLaunchDashboard: () => void
}

export function LandingFooter({ onLaunchDashboard }: LandingFooterProps) {
  return (
    <footer className="w-full border-t border-white/[0.06] py-9 bg-black/60 text-[#A1A1AA]">
      <div className="max-w-[1280px] mx-auto px-6 sm:px-10 flex flex-col sm:flex-row items-center justify-between gap-5">
        <div className="flex items-center gap-3">
          <FaultlineLogo size={18} />
          <span className="text-[12.5px] text-[#71717A]">
            v0.5.0 · AI Agent Observability &amp; Replay Sandbox
          </span>
        </div>

        <div className="flex items-center gap-6 flex-wrap justify-center">
          <code className="font-mono text-[12px] text-[#94A3B8] bg-white/[0.04] border border-white/[0.08] px-2.5 py-1 rounded">
            pip install faultline-ai
          </code>
          <a href="#features" className="text-[13px] text-[#71717A] hover:text-white transition-colors">
            Architecture
          </a>
          <a href="#demo" className="text-[13px] text-[#71717A] hover:text-white transition-colors">
            Inspector
          </a>
          <a
            href="https://github.com/ast-haaa/Faultline"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[13px] text-[#71717A] hover:text-white transition-colors"
          >
            GitHub
          </a>
          <button
            type="button"
            onClick={onLaunchDashboard}
            className="text-[13px] text-[#71717A] hover:text-white transition-colors"
          >
            Dashboard
          </button>
          <span className="text-[12px] text-[#52525B]">MIT License · Based on AgentMesh</span>
        </div>
      </div>
    </footer>
  )
}
