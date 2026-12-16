import { useEffect, useRef, useState } from 'react'

interface InspectorMetric {
  label: string
  value: string
  pct: number
  tone: 'emerald' | 'lavender' | 'coral' | 'muted'
  caption: string
}

interface CodeLineSpec {
  text: string
  highlight?: 'emerald' | 'coral' | 'lavender'
}

interface InspectorStep {
  num: string
  tabLabel: string
  windowTitle: string
  rightBadge: string
  filePath: string
  stepTag: string
  progressPct: number
  codeLines: CodeLineSpec[]
  stepBadge: string
  metrics: InspectorMetric[]
  summaryTitle: string
  summaryText: string
  summaryTone: 'emerald' | 'coral' | 'lavender'
}

const INSPECTOR_STEPS: InspectorStep[] = [
  {
    num: '01',
    tabLabel: 'Instrument',
    windowTitle: 'support_agent #ord_904 · Step 1 Agent Instrumentation',
    rightBadge: '01/04 RECORDING SPANS',
    filePath: '// agent.py',
    stepTag: 'Step 1 SDK Instrumentation',
    progressPct: 25,
    stepBadge: 'STEP 1 TRACE',
    summaryTitle: 'agent.py',
    summaryText: 'Simulated output · Trace context & OTLP exporter initialized locally',
    summaryTone: 'emerald',
    codeLines: [
      { text: 'import faultline' },
      { text: '' },
      { text: 'faultline.init(service_name="support-agent")', highlight: 'emerald' },
      { text: '' },
      { text: '@faultline.observe(kind="tool")', highlight: 'emerald' },
      { text: 'def fetch_order(order_id: str) -> dict:' },
      { text: '    return billing_api.get(order_id)' },
    ],
    metrics: [
      {
        label: 'Span Instrumentation',
        value: '2 Decorators Active',
        pct: 100,
        tone: 'emerald',
        caption: 'Captures agent, tool, and model spans automatically',
      },
      {
        label: 'Local Storage Target',
        value: 'SQLite · Ready',
        pct: 75,
        tone: 'lavender',
        caption: 'Zero external SaaS dependency required',
      },
      {
        label: 'Telemetry Overhead',
        value: '< 1 ms Async Queue',
        pct: 12,
        tone: 'muted',
        caption: 'Background non-blocking span export',
      },
    ],
  },
  {
    num: '02',
    tabLabel: 'Fault Run',
    windowTitle: 'support_agent #ord_904 · Step 2 Runtime Timeout Captured',
    rightBadge: '02/04 FAILURE CAPTURED',
    filePath: '// agent.py',
    stepTag: 'Step 2 Fault Capture',
    progressPct: 50,
    stepBadge: 'STEP 2 FAULT',
    summaryTitle: 'fetch_order("ord_904")',
    summaryText: 'Simulated output · TimeoutError recorded with pre-failure checkpoint',
    summaryTone: 'coral',
    codeLines: [
      { text: 'with faultline.trace("refund-check"):' },
      { text: '    try:' },
      { text: '        support_agent("ord_904")' },
      { text: '    except TimeoutError:' },
      { text: '        raise TimeoutError("gateway timeout (30s)")', highlight: 'coral' },
      { text: '        faultline.score("resolved", False)', highlight: 'coral' },
    ],
    metrics: [
      {
        label: 'Failing Span Status',
        value: 'TimeoutError (30.0s)',
        pct: 100,
        tone: 'coral',
        caption: 'Leaf tool span exceeded downstream timeout threshold',
      },
      {
        label: 'Checkpoint Snapshot',
        value: 'Saved Before Crash',
        pct: 88,
        tone: 'lavender',
        caption: 'Pre-failure agent state preserved for inspection',
      },
      {
        label: 'Retries Recorded',
        value: '1 Retry Scheduled',
        pct: 35,
        tone: 'muted',
        caption: 'Full execution tree flushed to local database',
      },
    ],
  },
  {
    num: '03',
    tabLabel: 'Diagnose',
    windowTitle: 'faultline diagnose · Step 3 Root-Cause Isolation',
    rightBadge: '03/04 ROOT CAUSE ISOLATED',
    filePath: '// faultline_diagnose.py',
    stepTag: 'Step 3 Analysis Insights',
    progressPct: 75,
    stepBadge: 'STEP 3 DIAGNOSE',
    summaryTitle: 'trace_insights("refund-check")',
    summaryText: 'Simulated output · Isolated leaf span fetch_order without noisy wrappers',
    summaryTone: 'lavender',
    codeLines: [
      { text: '$ faultline diagnose trace_c9548734' },
      { text: '' },
      { text: 'path: ["workflow.started", "agent.started", "fetch_order"]' },
      { text: 'root_cause: "TimeoutError: gateway timeout (30s)"', highlight: 'lavender' },
      { text: 'failed_span: "span_78619071 (kind=tool)"', highlight: 'lavender' },
      { text: 'checkpoint_ready: true' },
    ],
    metrics: [
      {
        label: 'Root-Cause Span',
        value: 'fetch_order (Leaf)',
        pct: 100,
        tone: 'lavender',
        caption: 'Deepest failing node isolated from outer call stack',
      },
      {
        label: 'Diagnostic Signal',
        value: 'timeout_error · High',
        pct: 92,
        tone: 'emerald',
        caption: 'Analyzed via trace_insights and FailedRunDiagnosis',
      },
      {
        label: 'Token / Cost Impact',
        value: '$0.00 Waste Avoided',
        pct: 18,
        tone: 'muted',
        caption: 'Loops, retries, and context growth flagged automatically',
      },
    ],
  },
  {
    num: '04',
    tabLabel: 'Replay Mock',
    windowTitle: 'support_agent #ord_904 · Step 4 Deterministic Replay',
    rightBadge: '04/04 DETERMINISTIC SANDBOX',
    filePath: '// replay_sandbox.py',
    stepTag: 'Step 4 Replay Sandbox',
    progressPct: 100,
    stepBadge: 'STEP 4 REPLAY',
    summaryTitle: 'replay_sandbox.py',
    summaryText: 'Simulated output · Replay inspected across 5 recorded execution nodes',
    summaryTone: 'emerald',
    codeLines: [
      { text: '$ faultline replay trace_c9548734 --mode deterministic' },
      { text: '' },
      { text: 'mode = "deterministic"' },
      { text: 'side_effects_disabled = True', highlight: 'emerald' },
      { text: 'assert recorded_outputs == replay.outputs', highlight: 'emerald' },
    ],
    metrics: [
      {
        label: 'Sandbox Egress',
        value: '0 Live API Calls',
        pct: 100,
        tone: 'emerald',
        caption: 'External side effects disabled during deterministic replay',
      },
      {
        label: 'Checkpoint Fidelity',
        value: '100% Reproducible',
        pct: 100,
        tone: 'lavender',
        caption: 'Uses recorded model responses and tool payloads',
      },
      {
        label: 'Sandbox Mutations',
        value: '0 State Changes',
        pct: 0,
        tone: 'muted',
        caption: 'Original trace and database preserved intact',
      },
    ],
  },
]

export function DynamicTerminalDemo() {
  const sectionRef = useRef<HTMLElement>(null)
  const [stepIdx, setStepIdx] = useState(0)
  const [isPlaying, setIsPlaying] = useState(true)
  const [isInView, setIsInView] = useState(false)
  const [typedLines, setTypedLines] = useState(0)
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )

  const step = INSPECTOR_STEPS[stepIdx]

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Allow Feature Card buttons to jump cleanly to any Inspector step
  useEffect(() => {
    const onSelectStep = (event: Event) => {
      const idx = Number((event as CustomEvent).detail)
      if (!Number.isNaN(idx) && idx >= 0 && idx < INSPECTOR_STEPS.length) {
        setStepIdx(idx)
        setIsPlaying(false)
      }
    }
    window.addEventListener('faultline:demo-step', onSelectStep)
    return () => window.removeEventListener('faultline:demo-step', onSelectStep)
  }, [])

  useEffect(() => {
    const el = sectionRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsInView(true)
      return
    }
    const obs = new IntersectionObserver(
      ([entry]) => setIsInView(entry.isIntersecting),
      { threshold: 0.18 }
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  // Progressive reveal of active code lines
  useEffect(() => {
    if (prefersReducedMotion) {
      setTypedLines(step.codeLines.length)
      return
    }
    setTypedLines(0)
    const start = performance.now()
    const total = step.codeLines.length
    const id = window.setInterval(() => {
      const shown = Math.min(total, Math.floor((performance.now() - start) / 140) + 1)
      setTypedLines(shown)
      if (shown >= total) window.clearInterval(id)
    }, 45)
    return () => window.clearInterval(id)
  }, [stepIdx, step.codeLines.length, prefersReducedMotion])

  // Auto-cycle steps while Playing & visible
  useEffect(() => {
    if (!isPlaying || !isInView || prefersReducedMotion) return
    const timer = window.setInterval(() => {
      setStepIdx((prev) => (prev + 1) % INSPECTOR_STEPS.length)
    }, 4600)
    return () => window.clearInterval(timer)
  }, [isPlaying, isInView, prefersReducedMotion])

  const getMetricBarColor = (tone: InspectorMetric['tone']) => {
    if (tone === 'emerald') return 'bg-[#00F59B]'
    if (tone === 'lavender') return 'bg-[#B497CF]'
    if (tone === 'coral') return 'bg-[#FF4D6D]'
    return 'bg-[#52525B]'
  }

  const getMetricValueColor = (tone: InspectorMetric['tone']) => {
    if (tone === 'emerald') return 'text-[#00F59B]'
    if (tone === 'lavender') return 'text-[#C4B5FD]'
    if (tone === 'coral') return 'text-[#FF4D6D]'
    return 'text-[#D4D4D8]'
  }

  return (
    <section
      id="demo"
      ref={sectionRef}
      className="w-full py-16 sm:py-24 bg-transparent relative scroll-mt-10"
      aria-labelledby="inspector-title"
    >
      <div className="max-w-[1280px] mx-auto px-6 sm:px-10">
        {/* Top Title & Concise Description */}
        <div className="text-left mb-7">
          <h2
            id="inspector-title"
            className="text-[32px] sm:text-[40px] font-extrabold tracking-[-0.035em] leading-[1.12] text-white"
          >
            Time-Travel Replay &amp; Fault Inspector
          </h2>
          <p className="mt-2.5 text-[15.5px] text-[#94A3B8] font-normal max-w-2xl">
            Autonomous execution ledger with real-time root-cause diagnosis and deterministic checkpoint replay.
          </p>
        </div>

        {/* Stage Switcher Pills + Emerald Play Toggle (Exact TraceForge Style) */}
        <div className="flex flex-wrap items-center gap-2.5 mb-6" role="tablist" aria-label="Execution inspector stages">
          {INSPECTOR_STEPS.map((item, idx) => {
            const active = idx === stepIdx
            return (
              <button
                key={item.num}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setStepIdx(idx)
                  setIsPlaying(false)
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[12.5px] font-mono transition-all duration-150 ${
                  active
                    ? 'bg-white text-black font-semibold shadow-[0_0_22px_rgba(255,255,255,0.28)]'
                    : 'bg-white/[0.04] border border-white/[0.08] text-[#71717A] hover:text-white hover:border-white/[0.2]'
                }`}
              >
                <span className={active ? 'text-[#52525B]' : 'text-[#52525B]'}>{item.num}</span>
                <span>{item.tabLabel}</span>
              </button>
            )
          })}

          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? 'Pause stage playback' : 'Play stage sequence'}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[12.5px] font-mono border transition-all duration-150 ${
              isPlaying
                ? 'border-[#00F59B]/35 bg-[#00F59B]/10 text-[#00F59B]'
                : 'border-white/[0.14] bg-white/[0.04] text-[#D4D4D8] hover:text-white'
            }`}
          >
            <span>{isPlaying ? 'II Playing' : '▶ Play'}</span>
          </button>
        </div>

        {/* Single Unified Dual-Pane Inspector Frame */}
        <div className="rounded-2xl border border-white/[0.1] bg-[#07080C]/95 shadow-[0_32px_90px_rgba(0,0,0,0.85)] overflow-hidden">
          {/* Top macOS Window Header */}
          <div className="h-11 px-5 bg-[#0C0E13] border-b border-white/[0.08] flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 shrink-0" aria-hidden="true">
              <span className="size-3 rounded-full bg-[#FF5F56]" />
              <span className="size-3 rounded-full bg-[#FFBD2E]" />
              <span className="size-3 rounded-full bg-[#27C93F]" />
            </div>

            <div className="font-mono text-[12px] text-[#E4E4E7] truncate">
              {step.windowTitle}
            </div>

            <div className="hidden sm:flex items-center gap-2 font-mono text-[11px] tracking-[0.08em] text-[#94A3B8] shrink-0">
              <span
                className={`size-2 rounded-full ${
                  step.summaryTone === 'coral'
                    ? 'bg-[#FF4D6D]'
                    : step.summaryTone === 'lavender'
                      ? 'bg-[#B497CF]'
                      : 'bg-[#00F59B]'
                }`}
                aria-hidden="true"
              />
              <span>{step.rightBadge}</span>
            </div>
          </div>

          {/* Sleek 2px Emerald-to-Lavender Progress Line */}
          <div className="w-full h-[2px] bg-white/[0.04]" aria-hidden="true">
            <div
              className="h-full bg-gradient-to-r from-[#00F59B] to-[#B497CF] transition-all duration-300"
              style={{ width: `${step.progressPct}%` }}
            />
          </div>

          {/* Dual Panes inside unified container */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 p-5">
            {/* Left Code / CLI View Pane */}
            <div className="lg:col-span-6 rounded-xl border border-white/[0.07] bg-[#030406] p-5 relative overflow-hidden min-h-[300px] flex flex-col justify-center">
              {/* Left colored hairline bar matching active stage */}
              <span
                aria-hidden="true"
                className={`absolute left-0 top-4 bottom-4 w-[2px] rounded-full ${
                  step.summaryTone === 'coral'
                    ? 'bg-[#FF4D6D]'
                    : step.summaryTone === 'lavender'
                      ? 'bg-[#B497CF]'
                      : 'bg-[#00F59B]'
                }`}
              />

              <div className="flex items-center justify-between gap-4 font-mono text-[12px] mb-5 pl-2">
                <span className="text-[#E4E4E7]">{step.filePath}</span>
                <span className="text-[#B497CF]">{step.stepTag}</span>
              </div>

              <div className="space-y-1.5 font-mono text-[12.5px] leading-[1.65] overflow-x-auto pl-2">
                {step.codeLines.map((line, i) => {
                  const visible = i < typedLines
                  const isEmerald = line.highlight === 'emerald'
                  const isCoral = line.highlight === 'coral'
                  const isLavender = line.highlight === 'lavender'

                  return (
                    <div
                      key={`${step.num}-${i}`}
                      className={`flex items-center gap-4 px-2.5 py-0.5 rounded transition-all duration-200 whitespace-pre ${
                        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1'
                      } ${
                        isEmerald
                          ? 'bg-[#00F59B]/10 text-[#6EE7B7]'
                          : isCoral
                            ? 'bg-[#FF4D6D]/12 text-[#FDA4AF]'
                            : isLavender
                              ? 'bg-[#B497CF]/12 text-[#DDD6FE]'
                              : 'text-[#D4D4D8]'
                      }`}
                    >
                      <span className="w-4 text-right text-[11px] text-[#52525B] select-none shrink-0">
                        {i + 1}
                      </span>
                      <span>{line.text || ' '}</span>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Right Pane: Telemetry Observatory */}
            <div
              className="lg:col-span-6 rounded-xl border border-white/[0.07] bg-[#0B0D12] p-5 flex flex-col justify-between min-h-[300px]"
              role="region"
              aria-label="Simulated Telemetry Observatory"
            >
              <div>
                <div className="flex items-center justify-between gap-3 mb-5">
                  <span className="font-mono text-[11px] tracking-[0.12em] uppercase text-[#94A3B8]">
                    TELEMETRY OBSERVATORY
                  </span>
                  <span className="font-mono text-[10.5px] px-2.5 py-1 rounded border border-[#B497CF]/35 bg-[#B497CF]/10 text-[#C4B5FD]">
                    {step.stepBadge}
                  </span>
                </div>

                <div className="space-y-4">
                  {step.metrics.map((m) => (
                    <div key={m.label}>
                      <div className="flex items-center justify-between text-[12.5px] mb-1.5">
                        <span className="text-[#E4E4E7] font-medium">{m.label}</span>
                        <span className={`font-mono font-semibold ${getMetricValueColor(m.tone)}`}>
                          {m.value}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${getMetricBarColor(m.tone)}`}
                          style={{ width: `${m.pct}%` }}
                        />
                      </div>
                      <p className="mt-1.5 text-[11.5px] text-[#71717A]">
                        {m.caption}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Illuminated Bottom Status Box */}
              <div
                className={`mt-5 rounded-lg border px-4 py-3 ${
                  step.summaryTone === 'coral'
                    ? 'border-[#FF4D6D]/25 bg-[#FF4D6D]/[0.06]'
                    : step.summaryTone === 'lavender'
                      ? 'border-[#B497CF]/25 bg-[#B497CF]/[0.06]'
                      : 'border-[#00F59B]/25 bg-[#00F59B]/[0.05]'
                }`}
              >
                <div className="flex items-center gap-2 font-mono text-[12px] text-white font-medium">
                  <span
                    className={`size-2 rounded-sm ${
                      step.summaryTone === 'coral'
                        ? 'bg-[#FF4D6D]'
                        : step.summaryTone === 'lavender'
                          ? 'bg-[#B497CF]'
                          : 'bg-[#00F59B]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{step.summaryTitle}</span>
                </div>
                <p className="mt-1 text-[11.5px] text-[#94A3B8]">
                  {step.summaryText}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
