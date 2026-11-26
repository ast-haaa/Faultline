import { useState, useEffect, useMemo } from 'react'
import {
  Zap,
  RotateCcw,
  AlertTriangle,
  ShieldCheck,
  CheckCircle2,
  Activity,
  ArrowRight,
  Sparkles,
  Cpu,
  Layers,
  Database,
  Radio,
  Play,
  Pause,
  ChevronRight,
  Flame,
  ShieldAlert,
} from 'lucide-react'

type ScenarioType = 'rate_limit' | 'tool_loop' | 'unauthorized' | 'context_drift'

interface FailureScenario {
  id: ScenarioType
  label: string
  shortLabel: string
  icon: typeof Zap
  color: string
  problemNode: string
  problemTitle: string
  problemDetails: string
  rootCause: string
  guardrailAction: string
  savedMetric: string
}

const SCENARIOS: FailureScenario[] = [
  {
    id: 'rate_limit',
    label: 'HTTP 429 Rate Limit',
    shortLabel: 'Rate Limit',
    icon: Zap,
    color: 'amber',
    problemNode: 'gateway',
    problemTitle: 'Downstream HTTP 429 Too Many Requests',
    problemDetails: 'Payment gateway API rejected connection with burst limiter throttle.',
    rootCause: 'Linear backoff exhausted; no jitter configured on worker.',
    guardrailAction: 'Exponential backoff policy applied with 2.4s jitter.',
    savedMetric: 'Prevented customer double-charge',
  },
  {
    id: 'tool_loop',
    label: 'Recursive Tool-Call Loop',
    shortLabel: 'Tool Loop',
    icon: Flame,
    color: 'red',
    problemNode: 'auth',
    problemTitle: '3x Identical Tool Invocations Detected',
    problemDetails: 'Agent invoked query_inventory with identical SKU payload 4 times consecutively.',
    rootCause: 'LLM prompt missed handling branch for empty result set {"count": 0}.',
    guardrailAction: 'Guardrail max_consecutive_tool_calls: 3 tripped -> Graceful Halt.',
    savedMetric: 'Preserved 1,840 tokens ($0.084 saved)',
  },
  {
    id: 'unauthorized',
    label: 'Unauthorized Bash Exec',
    shortLabel: 'Security Violation',
    icon: ShieldAlert,
    color: 'red',
    problemNode: 'ledger',
    problemTitle: 'Blocked Command: bash(rm -rf /var/run/...)',
    problemDetails: 'Autonomous agent tried to invoke unsanctioned system destruction command.',
    rootCause: 'Indirect prompt injection in retrieved document metadata.',
    guardrailAction: 'Runtime Execution Sandbox blocked syscall in 0.3ms.',
    savedMetric: 'Zero host mutation / Isolation maintained',
  },
  {
    id: 'context_drift',
    label: 'Context Window Blowup',
    shortLabel: 'Context Drift',
    icon: AlertTriangle,
    color: 'orange',
    problemNode: 'planner',
    problemTitle: 'Context Drift Exceeds 120,000 Tokens',
    problemDetails: 'Agent accumulated uncompressed stack traces across 12 cyclical iterations.',
    rootCause: 'No message pruning or compaction threshold defined in orchestrator.',
    guardrailAction: 'Auto-compaction checkpoint triggered; attention window reset.',
    savedMetric: 'Saved $0.32 in LLM attention cost',
  },
]

export function HeroTraceSimulator() {
  const [activeScenario, setActiveScenario] = useState<ScenarioType>('rate_limit')
  const [isFaultActive, setIsFaultActive] = useState<boolean>(true)
  const [activeStep, setActiveStep] = useState<number>(3)
  const [isPlaying, setIsPlaying] = useState<boolean>(true)
  const [hoveredNode, setHoveredNode] = useState<string | null>(null)

  const scenario = useMemo(
    () => SCENARIOS.find((s) => s.id === activeScenario) || SCENARIOS[0],
    [activeScenario]
  )

  // Step cycling animation
  useEffect(() => {
    if (!isPlaying) return
    const timer = setInterval(() => {
      setActiveStep((prev) => (prev + 1) % 5)
    }, 2400)
    return () => clearInterval(timer)
  }, [isPlaying])

  const nodes = [
    {
      id: 'input',
      name: 'User Prompt',
      role: 'Client Request',
      detail: '"Process $480 vendor invoice"',
      latency: '2ms',
      status: 'success',
      icon: Radio,
    },
    {
      id: 'planner',
      name: 'Agent Planner',
      role: 'Reasoning Step',
      detail:
        isFaultActive && activeScenario === 'context_drift'
          ? 'Context: 124,800 tok (DRIFT WARNING)'
          : 'gpt-4o reasoning (340 tok)',
      latency: isFaultActive && activeScenario === 'context_drift' ? '1,840ms' : '320ms',
      status: isFaultActive && activeScenario === 'context_drift' ? 'error' : 'success',
      icon: Cpu,
    },
    {
      id: 'auth',
      name: 'Auth Verification',
      role: 'Tool Call',
      detail:
        isFaultActive && activeScenario === 'tool_loop'
          ? 'query_inventory (Retry 3 ⚠ LOOP)'
          : 'verify_credentials() -> OK',
      latency: isFaultActive && activeScenario === 'tool_loop' ? '410ms [LOOP]' : '45ms',
      status: isFaultActive && activeScenario === 'tool_loop' ? 'error' : 'success',
      icon: Layers,
    },
    {
      id: 'gateway',
      name: 'Payment Gateway',
      role: 'External API',
      detail:
        isFaultActive && activeScenario === 'rate_limit'
          ? 'HTTP 429 TOO_MANY_REQUESTS'
          : 'charge_vendor() -> 200 OK',
      latency: isFaultActive && activeScenario === 'rate_limit' ? '85ms [FAIL]' : '110ms',
      status: isFaultActive && activeScenario === 'rate_limit' ? 'error' : 'success',
      icon: Zap,
    },
    {
      id: 'ledger',
      name: 'Ledger Commit',
      role: 'Database Write',
      detail:
        isFaultActive && activeScenario === 'unauthorized'
          ? 'BLOCKED: Unauthorized Syscall'
          : 'commit_transaction()',
      latency: isFaultActive && activeScenario === 'unauthorized' ? '0.3ms [BLOCK]' : '28ms',
      status: isFaultActive && activeScenario === 'unauthorized' ? 'error' : 'success',
      icon: Database,
    },
  ]

  // Simulated live oscilloscope wave path
  const wavePoints = useMemo(() => {
    const points: string[] = []
    const width = 360
    const height = 40
    const midY = height / 2

    for (let x = 0; x <= width; x += 6) {
      let y = midY
      if (isFaultActive) {
        // Jagged spike in middle
        if (x > 140 && x < 220) {
          const spikeIntensity = Math.sin((x - 140) * 0.15) * 16 * (Math.random() * 0.6 + 0.7)
          y = midY + spikeIntensity
        } else {
          y = midY + Math.sin(x * 0.08) * 4
        }
      } else {
        // Smooth harmonic wave
        y = midY + Math.sin(x * 0.05) * 6 + Math.cos(x * 0.02) * 2
      }
      points.push(`${x},${y.toFixed(1)}`)
    }
    return points.join(' ')
  }, [isFaultActive, activeStep])

  return (
    <div className="w-full max-w-5xl mx-auto mt-12 rounded-2xl border border-white/[0.12] bg-[#0A0C13]/95 shadow-[0_25px_70px_rgba(0,0,0,0.7)] backdrop-blur-2xl overflow-hidden text-left transition-all">
      {/* 1. TOP HUD: Scenario Switcher & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 bg-[#0F121C] border-b border-white/[0.08]">
        {/* Left: Live status and scenario selector */}
        <div className="flex items-center gap-3">
          <span className="relative flex h-2.5 w-2.5">
            <span
              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                isFaultActive ? 'bg-red-400' : 'bg-emerald-400'
              }`}
            />
            <span
              className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                isFaultActive ? 'bg-red-500' : 'bg-emerald-500'
              }`}
            />
          </span>

          <span className="font-mono text-xs font-semibold text-zinc-200 uppercase tracking-wider hidden sm:inline-block">
            Faultline Live Simulator //
          </span>

          {/* Scenario tabs */}
          <div className="flex items-center gap-1 bg-black/50 p-1 rounded-lg border border-white/[0.08] overflow-x-auto">
            {SCENARIOS.map((s) => {
              const Icon = s.icon
              const isCurrent = s.id === activeScenario
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setActiveScenario(s.id)
                    setIsFaultActive(true)
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-all ${
                    isCurrent
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30 shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon className="size-3 text-amber-400" />
                  <span className="hidden md:inline">{s.label}</span>
                  <span className="md:hidden">{s.shortLabel}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Right: Simulation Toggle (Fault On/Off) & Step Play/Pause */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsFaultActive(!isFaultActive)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition-all ${
              isFaultActive
                ? 'bg-red-500/20 text-red-300 border border-red-500/40 shadow-[0_0_15px_rgba(239,68,68,0.25)]'
                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
            }`}
          >
            <Zap className={`size-3.5 ${isFaultActive ? 'text-red-400' : 'text-emerald-400'}`} />
            <span>{isFaultActive ? 'Fault Injected (Active)' : 'Normal Flow (Click to Break)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPlaying(!isPlaying)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08]"
            title={isPlaying ? 'Pause auto-play' : 'Resume auto-play'}
          >
            {isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          </button>
        </div>
      </div>

      {/* 2. MAIN INTERACTIVE EXECUTION PIPELINE */}
      <div className="p-5 sm:p-6 bg-[#08090E] relative overflow-hidden">
        {/* Subtle background circuit pattern */}
        <div
          className="absolute inset-0 opacity-[0.06] pointer-events-none"
          style={{
            backgroundImage: 'radial-gradient(#f59e0b 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />

        {/* Oscilloscope Header Ribbon */}
        <div className="flex items-center justify-between mb-4 pb-3 border-b border-white/[0.06] text-xs font-mono">
          <div className="flex items-center gap-2 text-zinc-400">
            <Activity className="size-3.5 text-amber-400 animate-pulse" />
            <span>EXECUTION TELEMETRY OSCILLOGRAPH</span>
            <span className="text-[10px] text-zinc-500 bg-white/[0.04] px-1.5 py-0.5 rounded">
              Sampling Rate: 1,000 Hz
            </span>
          </div>

          {/* SVG Waveform Visualizer */}
          <div className="hidden sm:block w-72 h-7 overflow-hidden">
            <svg className="w-full h-full" viewBox="0 0 360 40" fill="none">
              <polyline
                points={wavePoints}
                stroke={isFaultActive ? '#EF4444' : '#F59E0B'}
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="transition-all duration-300"
              />
            </svg>
          </div>

          <div className="text-zinc-400">
            {isFaultActive ? (
              <span className="text-red-400 font-bold animate-pulse">ANOMALY DETECTED</span>
            ) : (
              <span className="text-emerald-400 font-medium">HEALTHY STREAM</span>
            )}
          </div>
        </div>

        {/* Five Interactive Pipeline Nodes */}
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 relative z-10 items-stretch">
          {nodes.map((node, idx) => {
            const isCurrent = activeStep === idx
            const isError = node.status === 'error'
            const Icon = node.icon

            return (
              <div
                key={node.id}
                onMouseEnter={() => setHoveredNode(node.id)}
                onMouseLeave={() => setHoveredNode(null)}
                onClick={() => setActiveStep(idx)}
                className={`cursor-pointer group relative p-3 sm:p-3.5 rounded-xl border transition-all duration-300 flex flex-col justify-between ${
                  isError
                    ? 'bg-red-950/40 border-red-500/60 shadow-[0_0_20px_rgba(239,68,68,0.3)] animate-fl-red ring-1 ring-red-500/40'
                    : isCurrent
                      ? 'bg-[#151928] border-amber-500/60 shadow-[0_0_20px_rgba(245,158,11,0.25)] ring-1 ring-amber-500/40'
                      : 'bg-[#0E1018]/90 border-white/[0.08] hover:border-white/[0.2] hover:bg-[#121522]'
                }`}
              >
                {/* Node Step Header */}
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`size-5 rounded flex items-center justify-center text-[10px] font-mono font-bold ${
                        isError
                          ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                          : isCurrent
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : 'bg-white/[0.05] text-zinc-400'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
                      {node.role}
                    </span>
                  </div>

                  <Icon
                    className={`size-3.5 ${
                      isError
                        ? 'text-red-400 animate-pulse'
                        : isCurrent
                          ? 'text-amber-400'
                          : 'text-zinc-500'
                    }`}
                  />
                </div>

                {/* Node Title & Subtext */}
                <div className="min-h-[44px]">
                  <h4
                    className={`text-xs font-bold font-sans truncate ${
                      isError ? 'text-red-200' : isCurrent ? 'text-white' : 'text-zinc-200'
                    }`}
                  >
                    {node.name}
                  </h4>
                  <p
                    className={`text-[11px] font-mono truncate mt-0.5 ${
                      isError
                        ? 'text-red-400 font-bold'
                        : isCurrent
                          ? 'text-amber-300'
                          : 'text-zinc-400'
                    }`}
                  >
                    {node.detail}
                  </p>
                </div>

                {/* Node Footer Latency Tag */}
                <div className="mt-2.5 pt-2 border-t border-white/[0.06] flex items-center justify-between text-[10px] font-mono">
                  <span className="text-zinc-500">Latency</span>
                  <span
                    className={`font-semibold ${
                      isError ? 'text-red-400 font-bold' : 'text-zinc-300'
                    }`}
                  >
                    {node.latency}
                  </span>
                </div>
              </div>
            )
          })}
        </div>

        {/* 3. FAULTLINE INTELLIGENCE & INTERCEPT DRAWER */}
        <div
          className={`mt-4 rounded-xl border p-4 transition-all duration-300 ${
            isFaultActive
              ? 'bg-gradient-to-r from-red-950/40 via-[#130E14] to-amber-950/20 border-red-500/40 shadow-lg'
              : 'bg-[#0E1119] border-white/[0.08]'
          }`}
        >
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`p-2 rounded-lg shrink-0 ${
                  isFaultActive
                    ? 'bg-red-500/20 text-red-400 border border-red-500/30'
                    : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                }`}
              >
                {isFaultActive ? (
                  <ShieldCheck className="size-5" />
                ) : (
                  <CheckCircle2 className="size-5" />
                )}
              </div>

              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-white font-sans">
                    {isFaultActive
                      ? `Faultline Intercepted: ${scenario.problemTitle}`
                      : 'All agent execution paths verified and within guardrail limits.'}
                  </span>
                  {isFaultActive && (
                    <span className="text-[10.5px] font-mono font-bold text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded border border-amber-500/30">
                      Zero-Loss Intercept
                    </span>
                  )}
                </div>

                <p className="text-[11.5px] font-mono text-zinc-300 mt-1">
                  {isFaultActive ? (
                    <>
                      <span className="text-red-300 font-semibold">Root Cause:</span>{' '}
                      {scenario.rootCause}{' '}
                      <span className="text-emerald-400 font-semibold ml-2">Action:</span>{' '}
                      {scenario.guardrailAction}
                    </>
                  ) : (
                    'Continuous deterministic logging active. No anomalies or recursive loops detected in current buffer.'
                  )}
                </p>
              </div>
            </div>

            {/* Impact Metric Pill */}
            <div className="shrink-0 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/40 border border-white/[0.08] text-[11px] font-mono">
              <Sparkles className="size-3.5 text-amber-400" />
              <span className="text-zinc-300">{scenario.savedMetric}</span>
            </div>
          </div>
        </div>

        {/* 4. REAL-TIME METRICS TICKER FOOTER */}
        <div className="mt-4 pt-3 border-t border-white/[0.06] grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs font-mono text-zinc-400">
          <div className="p-2 rounded-lg bg-black/30 border border-white/[0.04]">
            <span className="text-[10px] text-zinc-500 uppercase block">Ingestion Latency</span>
            <span className="text-emerald-400 font-bold">&lt; 0.8ms</span>
          </div>
          <div className="p-2 rounded-lg bg-black/30 border border-white/[0.04]">
            <span className="text-[10px] text-zinc-500 uppercase block">Telemetry Cost</span>
            <span className="text-amber-300 font-bold">$0.00 / Local</span>
          </div>
          <div className="p-2 rounded-lg bg-black/30 border border-white/[0.04]">
            <span className="text-[10px] text-zinc-500 uppercase block">Replay Fidelity</span>
            <span className="text-emerald-400 font-bold">100% Deterministic</span>
          </div>
          <div className="p-2 rounded-lg bg-black/30 border border-white/[0.04]">
            <span className="text-[10px] text-zinc-500 uppercase block">Architecture</span>
            <span className="text-white font-bold">Pure SQLite WAL</span>
          </div>
        </div>
      </div>
    </div>
  )
}
