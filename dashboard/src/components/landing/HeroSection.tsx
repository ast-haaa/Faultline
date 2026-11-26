import { Faultline3DCanvas } from './Faultline3DCanvas'
import { ArrowRight, ArrowDown } from 'lucide-react'

interface HeroSectionProps {
  onLaunchDashboard: () => void
}

export function HeroSection({ onLaunchDashboard }: HeroSectionProps) {
  return (
    <section className="relative min-h-[88vh] flex items-center bg-transparent pt-24 pb-16 overflow-hidden">
      <div className="max-w-6xl mx-auto px-6 lg:px-8 w-full relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          {/* LEFT SIDE: Refined, editorial typography moved slightly inward */}
          <div className="lg:col-span-6 flex flex-col justify-center text-left pl-0 lg:pl-4 pointer-events-auto">
            {/* Main Headline: Reduced size by 10-15%, perfectly kerned, muted closing line */}
            <h1 className="text-4xl sm:text-5xl lg:text-[54px] xl:text-[60px] font-black tracking-[-0.03em] leading-[1.08] mb-5 font-sans">
              <span className="block hero-reveal-1 text-[#F5F5F5]">
                Every failure leaves a trace.
              </span>
              <span className="block hero-reveal-2 text-[#A1A1AA] font-extrabold mt-1 sm:mt-1.5">
                Find yours.
              </span>
            </h1>

            {/* Short Supporting Description: Regular font weight, soft secondary text */}
            <p className="hero-reveal-desc text-sm sm:text-base text-[#A1A1AA] font-normal leading-relaxed max-w-lg mb-8">
              Faultline brings deep execution visibility, failure diagnosis, and debugging to AI agents. Understand what went wrong and build more reliable AI systems.
            </p>

            {/* Action Buttons: Clean rounded pill buttons with unified palette */}
            <div className="hero-reveal-cta flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={onLaunchDashboard}
                className="inline-flex items-center justify-center gap-2 px-6 sm:px-7 py-3 sm:py-3.5 rounded-full text-[13.5px] font-semibold text-black bg-[#F5F5F5] hover:bg-neutral-200 hover:shadow-[0_0_20px_rgba(245,245,245,0.15)] transition-all duration-300 active:scale-[0.98]"
              >
                <span>Get Started</span>
                <ArrowRight className="size-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  document.getElementById('demo')?.scrollIntoView({ behavior: 'smooth' })
                }}
                className="inline-flex items-center justify-center gap-2 px-6 sm:px-7 py-3 sm:py-3.5 rounded-full text-[13.5px] font-medium text-[#F5F5F5] bg-[#0A0A0A] border border-[#222222] hover:border-neutral-600 hover:bg-[#111111] transition-all duration-300"
              >
                <span>Explore Demo</span>
                <ArrowDown className="size-4" />
              </button>
            </div>
          </div>

          {/* RIGHT SIDE: Signature Orbital Anomaly Visualization positioned towards right edge */}
          <div className="lg:col-span-6 relative w-full flex items-center justify-center lg:justify-end pr-0 lg:pr-4 pointer-events-auto">
            <Faultline3DCanvas />
          </div>
        </div>
      </div>
    </section>
  )
}

