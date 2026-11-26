import { useState, useEffect, useRef, useCallback } from 'react'
import { Play, Pause, RotateCcw, Copy, Check } from 'lucide-react'

interface DemoLine {
  type: 'header' | 'output' | 'failed' | 'fix' | 'success'
  text: string
}

interface DemoStep {
  stepNum: string
  label: string
  command: string
  lines: DemoLine[]
  pauseMs: number
}

const DEMO_STEPS: DemoStep[] = [
  {
    stepNum: '01',
    label: 'Trace',
    command: 'faultline traces list',
    lines: [
      { type: 'header', text: 'ID        AGENT         STATUS     LATENCY' },
      { type: 'output', text: 'tr_8f9a   order-router  SUCCESS    320ms' },
      { type: 'failed', text: 'tr_4c2e   rag-search    FAILED     4.2s' },
      { type: 'output', text: 'tr_1b7d   sql-agent     SUCCESS    210ms' },
    ],
    pauseMs: 2800,
  },
  {
    stepNum: '02',
    label: 'Inspect',
    command: 'faultline inspect tr_4c2e',
    lines: [
      { type: 'header', text: 'Trace tr_4c2e · rag-search · 3 spans' },
      { type: 'output', text: '✓ model: gpt-4o reasoning (280ms)' },
      { type: 'output', text: '✓ tool: search_docs {"query": "auth_token"} (45ms)' },
      { type: 'failed', text: '✗ tool: fetch_chunk -> TIMEOUT (retry limit exceeded)' },
    ],
    pauseMs: 3000,
  },
  {
    stepNum: '03',
    label: 'Diagnose',
    command: 'faultline traces insights tr_4c2e',
    lines: [
      { type: 'header', text: 'Root Cause Diagnosis' },
      { type: 'failed', text: 'Anomaly:    Infinite tool retry loop detected' },
      { type: 'output', text: 'Root Cause: Gateway timeout on downstream vector DB' },
      { type: 'fix', text: 'Resolution: Set timeout = 3s & apply fallback cache' },
      { type: 'success', text: 'Status:     Guardrail verified · Replay checkpoint ready' },
    ],
    pauseMs: 3600,
  },
]

export function DynamicTerminalDemo() {
  const [activeStepIndex, setActiveStepIndex] = useState(0)
  const [typedCommand, setTypedCommand] = useState('')
  const [displayedLines, setDisplayedLines] = useState<DemoLine[]>([])
  const [isPlaying, setIsPlaying] = useState(true)
  const [isInView, setIsInView] = useState(true)
  const [copied, setCopied] = useState(false)

  const sectionRef = useRef<HTMLDivElement>(null)
  const stateRef = useRef({ isPlaying: true, isInView: true, activeStepIndex: 0 })

  useEffect(() => {
    stateRef.current = { isPlaying, isInView, activeStepIndex }
  }, [isPlaying, isInView, activeStepIndex])

  // Viewport intersection observer to pause when offscreen
  useEffect(() => {
    const el = sectionRef.current
    if (!el) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsInView(entry.isIntersecting)
      },
      { threshold: 0.15 }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Helper wait respecting play/pause and view state
  const wait = useCallback((ms: number) => {
    return new Promise<void>((resolve) => {
      const start = Date.now()
      const interval = setInterval(() => {
        if (!stateRef.current.isPlaying || !stateRef.current.isInView) {
          return
        }
        if (Date.now() - start >= ms) {
          clearInterval(interval)
          resolve()
        }
      }, 25)
    })
  }, [])

  // Main interactive typing loop
  useEffect(() => {
    let isCancelled = false

    const runLoop = async () => {
      await wait(500)

      while (!isCancelled) {
        for (let s = 0; s < DEMO_STEPS.length; s++) {
          if (isCancelled) break
          const step = DEMO_STEPS[s]
          setActiveStepIndex(s)
          setDisplayedLines([])
          setTypedCommand('')

          // 1. Type command character by character
          for (let c = 1; c <= step.command.length; c++) {
            if (isCancelled) break
            setTypedCommand(step.command.slice(0, c))
            await wait(22 + Math.random() * 16)
          }

          if (isCancelled) break
          await wait(240)

          // 2. Stream concise output lines progressively
          for (let l = 0; l < step.lines.length; l++) {
            if (isCancelled) break
            await wait(60 + Math.random() * 35)
            setDisplayedLines((prev) => [...prev, step.lines[l]])
          }

          // 3. Pause for user to read output
          if (isCancelled) break
          await wait(step.pauseMs)
        }

        if (isCancelled) break
        await wait(1600)
      }
    }

    void runLoop()

    return () => {
      isCancelled = true
    }
  }, [wait])

  const selectStep = (idx: number) => {
    setActiveStepIndex(idx)
    const step = DEMO_STEPS[idx]
    if (step) {
      setTypedCommand(step.command)
      setDisplayedLines(step.lines)
    }
  }

  const handleRestart = () => {
    setDisplayedLines([])
    setTypedCommand('')
    setActiveStepIndex(0)
    setIsPlaying(true)
  }

  const handleCopy = () => {
    const currentStep = DEMO_STEPS[activeStepIndex]
    if (currentStep) {
      void navigator.clipboard?.writeText(currentStep.command)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <section
      id="demo"
      ref={sectionRef}
      className="py-20 sm:py-24 bg-transparent relative overflow-hidden"
    >
      <div className="max-w-4xl mx-auto px-6 lg:px-8 text-center pointer-events-auto">
        {/* Section Heading & Subtitle */}
        <h2 className="text-3xl sm:text-4xl lg:text-[40px] font-black tracking-[-0.03em] text-[#F5F5F5] mb-3 font-sans">
          From failure to clarity.
        </h2>
        <p className="text-sm sm:text-base text-[#A1A1AA] font-normal mb-10 max-w-lg mx-auto leading-relaxed">
          Three commands. One complete debugging workflow.
        </p>

        {/* Minimal Text-Based Progress Tabs with Thin Animated Underline */}
        <div className="flex items-center justify-center gap-8 sm:gap-12 mb-7">
          {DEMO_STEPS.map((step, idx) => {
            const isActive = activeStepIndex === idx
            return (
              <button
                key={step.label}
                type="button"
                onClick={() => selectStep(idx)}
                className={`relative pb-2.5 text-xs sm:text-[13px] font-mono tracking-wide transition-colors ${
                  isActive ? 'text-[#F5F5F5] font-medium' : 'text-[#71717A] hover:text-[#A1A1AA]'
                }`}
              >
                <span className="opacity-50 mr-1.5">{step.stepNum}</span>
                <span>{step.label}</span>
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[#F5F5F5] transition-all duration-300" />
                )}
              </button>
            )
          })}
        </div>

        {/* Fixed-Height Monochromatic Terminal with Restrained Red Highlights */}
        <div className="rounded-xl border border-[#222222] bg-[#050505]/90 backdrop-blur-md shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden text-left">
          {/* Header Bar */}
          <div className="flex items-center justify-between px-4 py-2.5 bg-[#0A0A0A] border-b border-[#222222] select-none">
            {/* Window Dots & Name */}
            <div className="flex items-center gap-2">
              <span className="size-2.5 rounded-full bg-[#222222]" />
              <span className="size-2.5 rounded-full bg-[#222222]" />
              <span className="size-2.5 rounded-full bg-[#222222]" />
              <span className="ml-2 font-mono text-xs text-[#71717A]">faultline-cli</span>
            </div>

            {/* Simulated Demonstration Tag */}
            <div className="hidden sm:block text-[11px] font-mono tracking-wider text-[#52525B] uppercase">
              Simulated Run · Deterministic Replay
            </div>

            {/* Window Controls: Pause/Play, Restart, Copy */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsPlaying(!isPlaying)}
                className="p-1.5 rounded text-[#A1A1AA] hover:text-[#F5F5F5] hover:bg-[#111111] transition-colors"
                title={isPlaying ? 'Pause' : 'Resume'}
              >
                {isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
              </button>

              <button
                type="button"
                onClick={handleRestart}
                className="p-1.5 rounded text-[#A1A1AA] hover:text-[#F5F5F5] hover:bg-[#111111] transition-colors"
                title="Restart"
              >
                <RotateCcw className="size-3.5" />
              </button>

              <button
                type="button"
                onClick={handleCopy}
                className="p-1.5 rounded text-[#A1A1AA] hover:text-[#F5F5F5] hover:bg-[#111111] transition-colors"
                title="Copy command"
              >
                {copied ? (
                  <Check className="size-3.5 text-[#F5F5F5]" />
                ) : (
                  <Copy className="size-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Terminal Body: Strict Syntax Highlighting */}
          <div className="p-5 font-mono text-[12.5px] leading-relaxed min-h-[195px] max-h-[220px] overflow-hidden select-text">
            {/* Command Line with Prompt */}
            <div className="text-[#F5F5F5] font-medium mb-3">
              <span className="text-[#71717A] select-none">$ </span>
              <span>{typedCommand}</span>
              {typedCommand.length < (DEMO_STEPS[activeStepIndex]?.command.length ?? 0) && (
                <span className="inline-block w-2 h-4 ml-0.5 align-middle bg-[#F5F5F5] animate-pulse" />
              )}
            </div>

            {/* Output Lines with Restrained Red Highlighting for Failures */}
            <div className="space-y-1">
              {displayedLines.map((line, idx) => {
                if (line.type === 'header') {
                  return (
                    <div key={idx} className="text-[#F5F5F5] font-semibold pb-0.5">
                      {line.text}
                    </div>
                  )
                }

                if (line.type === 'failed') {
                  return (
                    <div
                      key={idx}
                      className="bg-[#EF4444]/10 border-l-2 border-[#EF4444] px-2 py-0.5 rounded-r text-[#EF4444] font-medium my-0.5 flex items-center justify-between"
                    >
                      <span>{line.text}</span>
                    </div>
                  )
                }

                if (line.type === 'fix' || line.type === 'success') {
                  return (
                    <div key={idx} className="text-[#F5F5F5] font-medium">
                      {line.text}
                    </div>
                  )
                }

                return (
                  <div key={idx} className="text-[#A1A1AA] font-normal">
                    {line.text}
                  </div>
                )
              })}
            </div>

            {/* Subtle cursor at end of output when waiting */}
            {displayedLines.length === (DEMO_STEPS[activeStepIndex]?.lines.length ?? 0) && (
              <div className="mt-2 text-[#71717A] text-xs">
                <span className="inline-block w-1.5 h-3.5 bg-[#52525B] animate-pulse" />
              </div>
            )}
          </div>
        </div>

        {/* Minimal Grounding Note */}
        <p className="mt-4 text-xs font-mono text-[#52525B]">
          Deterministic execution replay powered by local SQLite checkpoints
        </p>
      </div>
    </section>
  )
}
