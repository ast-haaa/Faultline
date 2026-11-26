import { useState, useEffect } from 'react'

/**
 * WorkflowSection — "Understand the entire execution."
 *
 * A single continuous animated execution diagram:
 * Trace → Diagnose → Replay
 *
 * Visually substantial custom graphical illustrations:
 * 1. Trace: Connected execution nodes with a signal traveling through them.
 * 2. Diagnose: Branching DAG where a faulty node is highlighted with a soft red pulse (#EF4444).
 * 3. Replay: Reconstructed fork showing the patch applied and successful continuation.
 * Connected by a continuous thin animated particle conduit.
 */

export function WorkflowSection() {
  const [pulseIndex, setPulseIndex] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => {
      setPulseIndex((prev) => (prev + 1) % 3)
    }, 3200)
    return () => clearInterval(timer)
  }, [])

  return (
    <section className="py-20 sm:py-24 bg-transparent relative overflow-hidden">
      <div className="max-w-6xl mx-auto px-6 lg:px-8 text-center pointer-events-auto">
        {/* Section Heading & Subtitle */}
        <h2 className="text-3xl sm:text-4xl lg:text-[40px] font-black tracking-[-0.03em] text-[#F5F5F5] mb-3 font-sans">
          Understand the entire execution.
        </h2>
        <p className="text-sm sm:text-base text-[#A1A1AA] font-normal mb-16 max-w-xl mx-auto leading-relaxed">
          From initial agent prompt to verified resolution, every step is fully observable and reproducible.
        </p>

        {/* Continuous Animated Execution Diagram */}
        <div className="relative max-w-4xl mx-auto">
          {/* Animated Connecting Particle Conduit (Desktop) */}
          <div className="hidden md:block absolute top-[68px] left-[14%] right-[14%] h-4 pointer-events-none z-0">
            <svg
              className="w-full h-full overflow-visible"
              viewBox="0 0 600 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              {/* Thin Base Coordinate Line */}
              <line
                x1="0"
                y1="8"
                x2="600"
                y2="8"
                stroke="#222222"
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />

              {/* Continuous Traveling Signal Pulse */}
              <circle r="3" fill="#F5F5F5">
                <animateMotion
                  path="M 0 8 L 600 8"
                  dur="4.8s"
                  repeatCount="indefinite"
                />
              </circle>
              <circle r="7" fill="#F5F5F5" fillOpacity="0.2">
                <animateMotion
                  path="M 0 8 L 600 8"
                  dur="4.8s"
                  repeatCount="indefinite"
                />
              </circle>
            </svg>
          </div>

          {/* Three Substantial Scientific Illustrations */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-12 md:gap-8 relative z-10 items-start">
            {/* STAGE 1: TRACE */}
            <div className="flex flex-col items-center text-center group cursor-default">
              {/* Substantial Custom Graphic: Sequential Node Stream with Traveling Signal */}
              <div className="size-36 flex items-center justify-center relative mb-5 rounded-2xl bg-[#080808]/80 border border-[#222222] shadow-[0_8px_30px_rgba(0,0,0,0.5)] transition-all duration-300 group-hover:border-neutral-600">
                <svg
                  width="110"
                  height="110"
                  viewBox="0 0 110 110"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  {/* Faint coordinate grid & concentric reference rings */}
                  <circle cx="55" cy="55" r="46" stroke="#1C1C1E" strokeWidth="1" />
                  <circle cx="55" cy="55" r="32" stroke="#262626" strokeWidth="1" strokeDasharray="2 3" />
                  <circle cx="55" cy="55" r="16" stroke="#2E2E32" strokeWidth="1" />

                  {/* Axis Crosshairs */}
                  <line x1="55" y1="8" x2="55" y2="102" stroke="#1C1C1E" strokeWidth="1" />
                  <line x1="8" y1="55" x2="102" y2="55" stroke="#1C1C1E" strokeWidth="1" />

                  {/* Serpentine Execution Path */}
                  <path
                    d="M 18 55 Q 36 32, 55 55 T 92 55"
                    stroke="#A1A1AA"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    fill="none"
                  />

                  {/* Connected Execution Nodes */}
                  <circle cx="18" cy="55" r="3.5" fill="#F5F5F5" />
                  <circle cx="36" cy="43" r="2.5" fill="#A1A1AA" />
                  <circle cx="55" cy="55" r="4.5" fill="#F5F5F5" />
                  <circle cx="74" cy="67" r="2.5" fill="#A1A1AA" />
                  <circle cx="92" cy="55" r="3.5" fill="#F5F5F5" />

                  {/* Animated Signal Pulse Travelling Through Nodes */}
                  <circle r="4" fill="#F5F5F5">
                    <animateMotion
                      path="M 18 55 Q 36 32, 55 55 T 92 55"
                      dur="3.2s"
                      repeatCount="indefinite"
                    />
                  </circle>
                  <circle r="8" fill="#F5F5F5" fillOpacity="0.25">
                    <animateMotion
                      path="M 18 55 Q 36 32, 55 55 T 92 55"
                      dur="3.2s"
                      repeatCount="indefinite"
                    />
                  </circle>
                </svg>
              </div>

              {/* Stage Title & One Concise Sentence */}
              <h3 className="text-base sm:text-lg font-semibold text-[#F5F5F5] mb-1.5 font-sans">
                Trace
              </h3>
              <p className="text-xs sm:text-[13px] text-[#A1A1AA] font-normal max-w-[210px] leading-relaxed">
                Stream agent calls, context windows, and tool invocations in real time.
              </p>
            </div>

            {/* STAGE 2: DIAGNOSE */}
            <div className="flex flex-col items-center text-center group cursor-default">
              {/* Substantial Custom Graphic: Branching DAG with Restrained Red Anomaly Pulse */}
              <div className="size-36 flex items-center justify-center relative mb-5 rounded-2xl bg-[#080808]/80 border border-[#222222] shadow-[0_8px_30px_rgba(0,0,0,0.5)] transition-all duration-300 group-hover:border-neutral-600">
                <svg
                  width="110"
                  height="110"
                  viewBox="0 0 110 110"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  {/* Coordinate Boundary Box & Grid */}
                  <rect x="14" y="14" width="82" height="82" rx="4" stroke="#1C1C1E" strokeWidth="1" />
                  <line x1="55" y1="14" x2="55" y2="96" stroke="#222222" strokeWidth="1" strokeDasharray="3 3" />
                  <line x1="14" y1="55" x2="96" y2="55" stroke="#222222" strokeWidth="1" strokeDasharray="3 3" />

                  {/* Branching Execution Tree */}
                  {/* Root to Split Node */}
                  <line x1="28" y1="36" x2="55" y2="50" stroke="#71717A" strokeWidth="1.2" />
                  {/* Successful Healthy Branch */}
                  <line x1="55" y1="50" x2="35" y2="76" stroke="#71717A" strokeWidth="1.2" />
                  {/* Faulty Divergent Branch */}
                  <line x1="55" y1="50" x2="78" y2="76" stroke="#EF4444" strokeWidth="1.4" strokeDasharray="3 2" />

                  {/* Healthy Nodes */}
                  <circle cx="28" cy="36" r="3.5" fill="#F5F5F5" />
                  <circle cx="55" cy="50" r="4.5" fill="#F5F5F5" />
                  <circle cx="35" cy="76" r="3.5" fill="#A1A1AA" />

                  {/* Faulty Node with Restrained Red Pulse (#EF4444) */}
                  <circle cx="78" cy="76" r="4" fill="#EF4444" />

                  {/* Animated Warning Reticle Ring on Fault Node */}
                  <circle cx="78" cy="76" r="10" stroke="#EF4444" strokeWidth="1.2" strokeDasharray="2 2">
                    <animate
                      attributeName="r"
                      values="6;13;6"
                      dur="2.4s"
                      repeatCount="indefinite"
                    />
                    <animate
                      attributeName="opacity"
                      values="0.9;0.2;0.9"
                      dur="2.4s"
                      repeatCount="indefinite"
                    />
                  </circle>

                  {/* Diagnosis Crosshair Indicators on Fault Node */}
                  <line x1="78" y1="62" x2="78" y2="67" stroke="#EF4444" strokeWidth="1" />
                  <line x1="78" y1="85" x2="78" y2="90" stroke="#EF4444" strokeWidth="1" />
                  <line x1="64" y1="76" x2="69" y2="76" stroke="#EF4444" strokeWidth="1" />
                  <line x1="87" y1="76" x2="92" y2="76" stroke="#EF4444" strokeWidth="1" />
                </svg>
              </div>

              {/* Stage Title & One Concise Sentence */}
              <h3 className="text-base sm:text-lg font-semibold text-[#F5F5F5] mb-1.5 font-sans">
                Diagnose
              </h3>
              <p className="text-xs sm:text-[13px] text-[#A1A1AA] font-normal max-w-[210px] leading-relaxed">
                Pinpoint the exact node, loop, or tool failure with automated root-cause analysis.
              </p>
            </div>

            {/* STAGE 3: REPLAY */}
            <div className="flex flex-col items-center text-center group cursor-default">
              {/* Substantial Custom Graphic: Corrected Route Fork & Verified Recovery */}
              <div className="size-36 flex items-center justify-center relative mb-5 rounded-2xl bg-[#080808]/80 border border-[#222222] shadow-[0_8px_30px_rgba(0,0,0,0.5)] transition-all duration-300 group-hover:border-neutral-600">
                <svg
                  width="110"
                  height="110"
                  viewBox="0 0 110 110"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  {/* Circular Replay Orbit Reference */}
                  <circle cx="55" cy="55" r="40" stroke="#1C1C1E" strokeWidth="1" />

                  {/* Original Execution Path Leading to Checkpoint */}
                  <line x1="22" y1="55" x2="48" y2="55" stroke="#71717A" strokeWidth="1.2" />

                  {/* Forked Checkpoint Node */}
                  <circle cx="22" cy="55" r="3.5" fill="#71717A" />
                  <circle cx="48" cy="55" r="5" stroke="#F5F5F5" strokeWidth="1.5" fill="#080808" />
                  <circle cx="48" cy="55" r="2.5" fill="#F5F5F5" />

                  {/* Bypassed Fault Node (faint dashed stroke showing failed original branch) */}
                  <line x1="48" y1="55" x2="84" y2="55" stroke="#333333" strokeWidth="1" strokeDasharray="2 2" />
                  <circle cx="84" cy="55" r="3" stroke="#444444" strokeWidth="1" fill="none" />

                  {/* Corrected Replay Bypass Arc (Smooth Verified Patch) */}
                  <path
                    d="M 48 55 C 48 30, 84 30, 84 55"
                    stroke="#F5F5F5"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    fill="none"
                  />

                  {/* Downstream Verified Continuation */}
                  <line x1="84" y1="55" x2="98" y2="55" stroke="#F5F5F5" strokeWidth="1.5" />
                  <circle cx="98" cy="55" r="3.5" fill="#F5F5F5" />

                  {/* Replay Arrow on the Corrected Arc */}
                  <polygon points="69,28 75,34 65,35" fill="#F5F5F5" />

                  {/* Animated Signal Flow along Corrected Patch */}
                  <circle r="3" fill="#F5F5F5">
                    <animateMotion
                      path="M 48 55 C 48 30, 84 30, 84 55 L 98 55"
                      dur="2.8s"
                      repeatCount="indefinite"
                    />
                  </circle>
                  <circle r="6" fill="#F5F5F5" fillOpacity="0.25">
                    <animateMotion
                      path="M 48 55 C 48 30, 84 30, 84 55 L 98 55"
                      dur="2.8s"
                      repeatCount="indefinite"
                    />
                  </circle>
                </svg>
              </div>

              {/* Stage Title & One Concise Sentence */}
              <h3 className="text-base sm:text-lg font-semibold text-[#F5F5F5] mb-1.5 font-sans">
                Replay
              </h3>
              <p className="text-xs sm:text-[13px] text-[#A1A1AA] font-normal max-w-[210px] leading-relaxed">
                Fork from any failure checkpoint, test the patch locally, and verify deterministic recovery.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
