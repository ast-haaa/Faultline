interface WorkflowSectionProps {
  onLaunchDashboard?: () => void
}

const CARDS = [
  {
    index: '01 // TRACE',
    title: 'Zero-Config Agent Recorder',
    description:
      'Drop @faultline.observe into any Python agent or OTLP workflow. Captures model calls, tool outputs, tokens, and costs into SQLite or PostgreSQL.',
    cta: 'Inspect Traces',
    demoStep: 0,
    icon: 'pyramid',
  },
  {
    index: '02 // DIAGNOSE',
    title: 'Automated Fault Diagnosis',
    description:
      'Pinpoint the deepest failing span, repeated tool loops, context growth, and retry cascades from recorded execution timelines.',
    cta: 'Explore Diagnosis',
    demoStep: 2,
    icon: 'orbits-ortho',
  },
  {
    index: '03 // REPLAY',
    title: 'Deterministic Replay Sandbox',
    description:
      'Replay captured multi-step runs offline with side effects disabled. Inspect checkpoints and branch memory states safely without live calls.',
    cta: 'Try Replay',
    demoStep: 3,
    icon: 'orbits-cross',
  },
] as const

export function WorkflowSection(_props: WorkflowSectionProps) {
  const jumpToDemoStage = (stepIdx: number) => {
    window.dispatchEvent(new CustomEvent('faultline:demo-step', { detail: stepIdx }))
    document.getElementById('demo')?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <section
      id="features"
      className="w-full py-16 sm:py-20 bg-transparent relative scroll-mt-10"
      aria-label="Faultline capabilities"
    >
      <div className="max-w-[1280px] mx-auto px-6 sm:px-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-7">
          {CARDS.map((card) => (
            <article
              key={card.index}
              className="group rounded-2xl border border-white/[0.08] bg-[#0B0C10]/90 hover:border-white/[0.24] hover:bg-[#111319]/95 transition-all duration-200 p-8 flex flex-col justify-between min-h-[420px]"
            >
              <div>
                <div className="font-mono text-[11px] tracking-[0.12em] text-[#71717A] uppercase">
                  {card.index}
                </div>
                <h3 className="mt-2.5 text-[21px] font-bold tracking-[-0.02em] text-white">
                  {card.title}
                </h3>
              </div>

              {/* Minimal Geometric Wireframe Illustration matching TraceForge card rhythm */}
              <div className="my-8 flex items-center justify-center h-[112px]">
                {card.icon === 'pyramid' && (
                  <svg
                    viewBox="0 0 120 96"
                    className="w-[116px] h-[92px] overflow-visible"
                    fill="none"
                    aria-hidden="true"
                  >
                    <polygon
                      points="60,12 22,84 98,84"
                      stroke="rgba(255,255,255,0.68)"
                      strokeWidth="1.3"
                      strokeLinejoin="round"
                    />
                    <line
                      x1="60"
                      y1="12"
                      x2="60"
                      y2="84"
                      stroke="rgba(255,255,255,0.34)"
                      strokeWidth="1.2"
                      strokeDasharray="3 3"
                    />
                    <circle cx="60" cy="12" r="4" fill="#FFFFFF" />
                    <circle
                      cx="60"
                      cy="12"
                      r="9"
                      fill="#FFFFFF"
                      fillOpacity="0.12"
                      className="transition-opacity duration-200 group-hover:fill-opacity-25"
                    />
                  </svg>
                )}

                {card.icon === 'orbits-ortho' && (
                  <svg
                    viewBox="0 0 120 96"
                    className="w-[116px] h-[92px]"
                    fill="none"
                    aria-hidden="true"
                  >
                    <ellipse
                      cx="60"
                      cy="48"
                      rx="42"
                      ry="18"
                      stroke="rgba(255,255,255,0.65)"
                      strokeWidth="1.25"
                    />
                    <ellipse
                      cx="60"
                      cy="48"
                      rx="18"
                      ry="40"
                      stroke="rgba(255,255,255,0.42)"
                      strokeWidth="1.2"
                    />
                    <circle cx="60" cy="48" r="3.8" fill="#FFFFFF" />
                    <circle
                      cx="60"
                      cy="48"
                      r="8.5"
                      fill="#FFFFFF"
                      fillOpacity="0.12"
                      className="transition-opacity duration-200 group-hover:fill-opacity-25"
                    />
                  </svg>
                )}

                {card.icon === 'orbits-cross' && (
                  <svg
                    viewBox="0 0 120 96"
                    className="w-[116px] h-[92px]"
                    fill="none"
                    aria-hidden="true"
                  >
                    <ellipse
                      cx="60"
                      cy="48"
                      rx="42"
                      ry="17"
                      transform="rotate(34 60 48)"
                      stroke="rgba(255,255,255,0.65)"
                      strokeWidth="1.25"
                    />
                    <ellipse
                      cx="60"
                      cy="48"
                      rx="42"
                      ry="17"
                      transform="rotate(-34 60 48)"
                      stroke="rgba(255,255,255,0.52)"
                      strokeWidth="1.25"
                    />
                    <circle cx="60" cy="48" r="3.8" fill="#FFFFFF" />
                    <circle
                      cx="60"
                      cy="48"
                      r="8.5"
                      fill="#FFFFFF"
                      fillOpacity="0.12"
                      className="transition-opacity duration-200 group-hover:fill-opacity-25"
                    />
                  </svg>
                )}
              </div>

              <div>
                <p className="text-[13.5px] leading-[1.6] text-[#94A3B8] mb-6">
                  {card.description}
                </p>

                <button
                  type="button"
                  onClick={() => jumpToDemoStage(card.demoStep)}
                  className="inline-flex items-center px-5 py-2 rounded-full bg-white/[0.06] border border-white/[0.1] hover:bg-white/[0.14] hover:border-white/[0.24] text-[12.5px] font-semibold text-white transition-all duration-150"
                >
                  {card.cta}
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
