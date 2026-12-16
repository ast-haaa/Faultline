import { Faultline3DCanvas } from './Faultline3DCanvas'

interface HeroSectionProps {
  onLaunchDashboard: () => void
}

export function HeroSection({ onLaunchDashboard }: HeroSectionProps) {
  return (
    <section className="w-full pt-8 pb-16 sm:pt-10 sm:pb-20 overflow-hidden">
      <div className="max-w-[1280px] mx-auto px-6 sm:px-10">
        <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] items-center gap-10 lg:gap-16">
          {/* Left Hero Column */}
          <div className="flex flex-col justify-center items-start text-left">
            <h1 className="text-[44px] sm:text-[58px] lg:text-[72px] font-extrabold tracking-[-0.04em] leading-[1.06] text-white mb-6 font-sans hero-reveal-1">
              Debug beyond
              <br />
              the surface.
            </h1>

            <p className="hero-reveal-desc text-[16px] sm:text-[17px] text-[#A1A1AA] font-normal leading-[1.65] max-w-[520px] mb-9">
              Faultline captures non-deterministic AI agent trajectories step-by-step. Replay offline from any checkpoint, isolate failing spans, and trace every tool call cleanly.
            </p>

            <div className="hero-reveal-cta flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onLaunchDashboard}
                className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-white text-black font-bold text-[14px] hover:bg-[#E4E4E7] hover:-translate-y-0.5 hover:shadow-[0_0_25px_rgba(255,255,255,0.42)] transition-all duration-200"
              >
                <span>Get Started →</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  document.getElementById('demo')?.scrollIntoView({ behavior: 'smooth' })
                }}
                className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-full bg-white/[0.05] border border-white/[0.2] text-white font-semibold text-[14px] hover:bg-white/[0.12] hover:-translate-y-0.5 transition-all duration-200"
              >
                <span>Explore Demo ↓</span>
              </button>
            </div>
          </div>

          {/* Right Hero Column: Luminous 3D Fibonacci Globe */}
          <div className="flex items-center justify-center lg:justify-end hero-reveal-visual">
            <Faultline3DCanvas />
          </div>
        </div>
      </div>
    </section>
  )
}
