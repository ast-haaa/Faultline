import { useState } from 'react'
import {
  Sparkles,
  ChevronRight,
  Terminal,
  ShieldCheck,
  AlertTriangle,
  Activity,
  Layers,
  Code2,
  Lock,
  Unlock,
  CheckCircle2,
  Zap,
  ArrowRight,
  Flame,
  Search,
} from 'lucide-react'

export function HowItWorksSection() {
  const [activeCard, setActiveCard] = useState<number | null>(null)
  const [card1Tab, setCard1Tab] = useState<'python' | 'tool' | 'otel'>('python')
  const [card2View, setCard2View] = useState<'terminal' | 'flamegraph'>('terminal')
  const [card2SelectedSpan, setCard2SelectedSpan] = useState<string>('execute_transfer')
  const [card3GuardrailActive, setCard3GuardrailActive] = useState<boolean>(true)

  return (
    <section id="how-it-works" className="relative py-24 bg-[#08090D] overflow-hidden">
      {/* Subtle background glow */}
      <div
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[850px] h-[480px] bg-gradient-to-r from-amber-600/[0.04] via-orange-600/[0.05] to-red-600/[0.03] blur-[140px] pointer-events-none rounded-full"
        aria-hidden="true"
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto mb-16">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-amber-500/20 bg-amber-500/[0.07] text-[11.5px] font-mono font-medium text-amber-300 tracking-wider uppercase mb-4">
            <Sparkles className="size-3" />
            <span>Interactive Workflow Engine</span>
          </div>

          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white mb-4 font-sans">
            From execution to resolution.
          </h2>

          <p className="text-base sm:text-lg text-zinc-400">
            Connect your agents. Understand their failures. Take control.
          </p>
        </div>

        {/* 3 Terminal Cards Grid with Animated Connectors */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 relative items-stretch">
          {/* CARD 01: OBSERVE */}
          <div
            onMouseEnter={() => setActiveCard(1)}
            onMouseLeave={() => setActiveCard(null)}
            className={`group relative flex flex-col rounded-2xl border transition-all duration-300 overflow-hidden ${
              activeCard === 1
                ? 'border-amber-500/50 bg-[#0E1017] shadow-[0_12px_45px_rgba(245,158,11,0.18)]'
                : 'border-white/[0.09] bg-[#0E1017]/90 shadow-[0_8px_30px_rgba(0,0,0,0.4)] hover:border-amber-500/30'
            }`}
          >
            {/* Terminal Window Chrome with Tabs */}
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.06] bg-[#0A0C11]">
              <div className="flex items-center gap-2">
                <span className="size-2.5 rounded-full bg-[#FF5F56]/80" />
                <span className="size-2.5 rounded-full bg-[#FFBD2E]/80" />
                <span className="size-2.5 rounded-full bg-[#27C93F]/80" />
              </div>

              {/* View Switcher Tabs */}
              <div className="flex items-center gap-1 bg-black/40 p-0.5 rounded-md border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setCard1Tab('python')}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono transition-colors ${
                    card1Tab === 'python'
                      ? 'bg-amber-500/20 text-amber-300 font-semibold'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  agent.py
                </button>
                <button
                  type="button"
                  onClick={() => setCard1Tab('tool')}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono transition-colors ${
                    card1Tab === 'tool'
                      ? 'bg-amber-500/20 text-amber-300 font-semibold'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  @observe
                </button>
                <button
                  type="button"
                  onClick={() => setCard1Tab('otel')}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono transition-colors ${
                    card1Tab === 'otel'
                      ? 'bg-amber-500/20 text-amber-300 font-semibold'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  OTel OTLP
                </button>
              </div>
            </div>

            {/* Terminal Body with Code */}
            <div className="p-4 sm:p-5 font-mono text-[12px] sm:text-[12.5px] leading-relaxed bg-[#0A0C12]/80 text-zinc-300 overflow-x-auto min-h-[235px]">
              {card1Tab === 'python' ? (
                <>
                  <div className="text-zinc-500 mb-1"># Instrument Python agent in 2 lines</div>
                  <div>
                    <span className="text-amber-400 font-semibold">import</span> faultline
                  </div>
                  <div>
                    <span className="text-amber-400 font-semibold">import</span> openai
                  </div>
                  <div className="my-1.5" />
                  <div>
                    <span className="text-orange-400">faultline</span>.
                    <span className="text-amber-300 font-medium">init</span>(
                    <span className="text-emerald-400">service_name</span>=
                    <span className="text-amber-200">"payment-agent"</span>)
                  </div>
                  <div>
                    <span className="text-orange-400">faultline</span>.
                    <span className="text-amber-300 font-medium">instrument_openai</span>()
                  </div>
                  <div className="my-1.5" />
                  <div className="text-zinc-500"># Model calls & tokens captured automatically</div>
                  <div>
                    client = openai.<span className="text-amber-300">OpenAI</span>()
                  </div>
                  <div>
                    response = client.chat.completions.<span className="text-amber-300">create</span>(...)
                  </div>
                </>
              ) : card1Tab === 'tool' ? (
                <>
                  <div className="text-zinc-500 mb-1"># Observe custom agent tool invocations</div>
                  <div>
                    <span className="text-amber-400 font-semibold">import</span> faultline
                  </div>
                  <div className="my-1.5" />
                  <div>
                    <span className="text-amber-300 font-semibold">@faultline.observe</span>(
                    <span className="text-emerald-400">kind</span>=
                    <span className="text-amber-200">"tool"</span>)
                  </div>
                  <div>
                    <span className="text-amber-400 font-semibold">def</span>{' '}
                    <span className="text-white font-bold">query_wallet</span>(
                    <span className="text-zinc-300">account_id: str</span>):
                  </div>
                  <div className="pl-4 text-zinc-400"># Inputs, outputs & latency recorded</div>
                  <div className="pl-4 text-zinc-300">
                    <span className="text-amber-400">return</span> db.get_balance(account_id)
                  </div>
                  <div className="my-1.5" />
                  <div className="text-zinc-500"># Run within trace session</div>
                  <div>
                    <span className="text-amber-400">with</span> faultline.
                    <span className="text-amber-300">trace</span>(
                    <span className="text-amber-200">"payout-run"</span>):
                  </div>
                  <div className="pl-4 text-zinc-300">balance = query_wallet("acc_994")</div>
                </>
              ) : (
                <>
                  <div className="text-zinc-500 mb-1"># Standard OpenTelemetry exporter</div>
                  <div>
                    <span className="text-amber-400 font-semibold">export</span>{' '}
                    <span className="text-zinc-200">OTEL_EXPORTER_OTLP_ENDPOINT</span>=
                    <span className="text-amber-200">"http://127.0.0.1:8787"</span>
                  </div>
                  <div>
                    <span className="text-amber-400 font-semibold">export</span>{' '}
                    <span className="text-zinc-200">OTEL_EXPORTER_OTLP_PROTOCOL</span>=
                    <span className="text-amber-200">"http/protobuf"</span>
                  </div>
                  <div className="my-2" />
                  <div className="text-zinc-500"># Works out of the box with any OTel agent:</div>
                  <div className="text-zinc-300">$ python -m crewai run</div>
                  <div className="text-zinc-300">$ python -m langgraph run</div>
                  <div className="my-1.5" />
                  <div className="text-emerald-400">✓ Ingestion verified at 14,000 spans/sec</div>
                </>
              )}

              <div className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-emerald-400 bg-emerald-950/40 border border-emerald-500/20 px-2.5 py-1 rounded">
                <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                OTLP stream active · zero overhead
              </div>
            </div>

            {/* Card Content & Explanation */}
            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between border-t border-white/[0.06] bg-[#0E1017]">
              <div>
                <div className="flex items-center gap-2.5 mb-2.5">
                  <span className="inline-flex items-center justify-center size-6 rounded-full bg-amber-500/20 border border-amber-500/40 font-mono text-xs font-bold text-amber-300">
                    1
                  </span>
                  <h3 className="text-lg font-bold text-white tracking-tight">Observe</h3>
                </div>
                <p className="text-sm text-zinc-400 leading-normal">
                  Add two lines to your Python agent or point any OpenTelemetry collector. Every
                  LLM call, tool invocation, token count, and context window is captured automatically.
                </p>
              </div>
            </div>
          </div>

          {/* CARD 02: DIAGNOSE */}
          <div
            onMouseEnter={() => setActiveCard(2)}
            onMouseLeave={() => setActiveCard(null)}
            className={`group relative flex flex-col rounded-2xl border transition-all duration-300 overflow-hidden ${
              activeCard === 2
                ? 'border-red-500/50 bg-[#0E1017] shadow-[0_12px_45px_rgba(239,68,68,0.18)]'
                : 'border-white/[0.09] bg-[#0E1017]/90 shadow-[0_8px_30px_rgba(0,0,0,0.4)] hover:border-red-500/30'
            }`}
          >
            {/* Terminal Window Chrome with View Mode Switcher */}
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.06] bg-[#0A0C11]">
              <div className="flex items-center gap-2">
                <span className="size-2.5 rounded-full bg-[#FF5F56]/80" />
                <span className="size-2.5 rounded-full bg-[#FFBD2E]/80" />
                <span className="size-2.5 rounded-full bg-[#27C93F]/80" />
              </div>

              {/* View Switcher Tabs */}
              <div className="flex items-center gap-1 bg-black/40 p-0.5 rounded-md border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setCard2View('terminal')}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono transition-colors ${
                    card2View === 'terminal'
                      ? 'bg-red-500/20 text-red-300 font-semibold'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Terminal Log
                </button>
                <button
                  type="button"
                  onClick={() => setCard2View('flamegraph')}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono transition-colors ${
                    card2View === 'flamegraph'
                      ? 'bg-red-500/20 text-red-300 font-semibold'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Waterfall Spans
                </button>
              </div>
            </div>

            {/* Terminal Body with Trace Output or Waterfall Flamegraph */}
            <div className="p-4 sm:p-5 font-mono text-[12px] sm:text-[12.5px] leading-relaxed bg-[#0A0C12]/80 text-zinc-300 overflow-x-auto min-h-[235px]">
              {card2View === 'terminal' ? (
                <>
                  <div className="text-zinc-500 flex justify-between mb-2">
                    <span>Session: payment-agent</span>
                    <span className="text-amber-400">Steps: 4</span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-300 py-0.5">
                    <span className="flex items-center gap-2">
                      <span className="text-emerald-400">✓</span>
                      <span>gpt-4o reasoning</span>
                    </span>
                    <span className="text-zinc-500 text-[11px]">320ms · 156 tok</span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-300 py-0.5">
                    <span className="flex items-center gap-2">
                      <span className="text-emerald-400">✓</span>
                      <span>fetch_wallet</span>
                    </span>
                    <span className="text-zinc-500 text-[11px]">45ms · 200 OK</span>
                  </div>
                  <div className="flex items-center justify-between text-zinc-300 py-0.5">
                    <span className="flex items-center gap-2">
                      <span className="text-emerald-400">✓</span>
                      <span>gpt-4o synthesis</span>
                    </span>
                    <span className="text-zinc-500 text-[11px]">650ms · 280 tok</span>
                  </div>

                  {/* Failed step with refined subtle red pulse */}
                  <div className="relative my-1 px-2.5 py-1.5 rounded bg-red-950/60 border border-red-500/50 text-red-300 flex items-center justify-between animate-pulse">
                    <span className="flex items-center gap-2 font-medium">
                      <span className="text-red-400 font-bold">✗</span>
                      <span>execute_transfer</span>
                    </span>
                    <span className="text-[11px] font-bold text-red-400 uppercase tracking-wider">
                      ERROR 429
                    </span>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-white/[0.08] text-[11px]">
                    <div className="text-red-400 font-semibold">Root cause: Downstream rate limit</div>
                    <div className="text-zinc-400">Fix: Apply exponential backoff with jitter</div>
                  </div>
                </>
              ) : (
                /* Waterfall Flamegraph Visualizer */
                <div className="flex flex-col gap-2.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] text-zinc-500 mb-1">
                    <span>Interactive Span Flamegraph</span>
                    <span>1.09s total</span>
                  </div>

                  {/* Span 1 */}
                  <div
                    onClick={() => setCard2SelectedSpan('planner')}
                    className="cursor-pointer group/span"
                  >
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-zinc-300 group-hover/span:text-white">01. model:gpt-4o</span>
                      <span className="text-emerald-400">320ms</span>
                    </div>
                    <div className="h-2.5 w-full bg-white/[0.04] rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full w-[29%]" />
                    </div>
                  </div>

                  {/* Span 2 */}
                  <div
                    onClick={() => setCard2SelectedSpan('fetch_wallet')}
                    className="cursor-pointer group/span"
                  >
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-zinc-300 group-hover/span:text-white">02. tool:fetch_wallet</span>
                      <span className="text-emerald-400">45ms</span>
                    </div>
                    <div className="h-2.5 w-full bg-white/[0.04] rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full w-[5%] ml-[29%]" />
                    </div>
                  </div>

                  {/* Span 3 */}
                  <div
                    onClick={() => setCard2SelectedSpan('synthesis')}
                    className="cursor-pointer group/span"
                  >
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-zinc-300 group-hover/span:text-white">03. model:gpt-4o</span>
                      <span className="text-emerald-400">650ms</span>
                    </div>
                    <div className="h-2.5 w-full bg-white/[0.04] rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full w-[60%] ml-[34%]" />
                    </div>
                  </div>

                  {/* Span 4: Failed */}
                  <div
                    onClick={() => setCard2SelectedSpan('execute_transfer')}
                    className="cursor-pointer group/span"
                  >
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="text-red-300 font-bold group-hover/span:text-red-200">
                        04. tool:execute_transfer [FAIL]
                      </span>
                      <span className="text-red-400 font-bold">85ms · HTTP 429</span>
                    </div>
                    <div className="h-2.5 w-full bg-white/[0.04] rounded-full overflow-hidden">
                      <div className="h-full bg-red-500 rounded-full w-[8%] ml-[92%] animate-pulse" />
                    </div>
                  </div>

                  <div className="mt-1 text-[10.5px] text-red-400 bg-red-950/40 p-2 rounded border border-red-500/30">
                    Bottleneck isolated: Downstream payment API returned HTTP 429.
                  </div>
                </div>
              )}
            </div>

            {/* Card Content & Explanation */}
            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between border-t border-white/[0.06] bg-[#0E1017]">
              <div>
                <div className="flex items-center gap-2.5 mb-2.5">
                  <span className="inline-flex items-center justify-center size-6 rounded-full bg-red-500/20 border border-red-500/40 font-mono text-xs font-bold text-red-300">
                    2
                  </span>
                  <h3 className="text-lg font-bold text-white tracking-tight">Diagnose</h3>
                </div>
                <p className="text-sm text-zinc-400 leading-normal">
                  Pinpoint the exact failure in seconds. Pin down hallucinated arguments, tool retry
                  loops, and rate limits with visual flamegraphs and root-cause intelligence.
                </p>
              </div>
            </div>
          </div>

          {/* CARD 03: CONTROL */}
          <div
            onMouseEnter={() => setActiveCard(3)}
            onMouseLeave={() => setActiveCard(null)}
            className={`group relative flex flex-col rounded-2xl border transition-all duration-300 overflow-hidden ${
              activeCard === 3
                ? 'border-emerald-500/50 bg-[#0E1017] shadow-[0_12px_45px_rgba(16,185,129,0.18)]'
                : 'border-white/[0.09] bg-[#0E1017]/90 shadow-[0_8px_30px_rgba(0,0,0,0.4)] hover:border-emerald-500/30'
            }`}
          >
            {/* Terminal Window Chrome with Policy Toggle */}
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.06] bg-[#0A0C11]">
              <div className="flex items-center gap-2">
                <span className="size-2.5 rounded-full bg-[#FF5F56]/80" />
                <span className="size-2.5 rounded-full bg-[#FFBD2E]/80" />
                <span className="size-2.5 rounded-full bg-[#27C93F]/80" />
              </div>

              {/* Guardrail Policy Simulator Switch */}
              <button
                type="button"
                onClick={() => setCard3GuardrailActive(!card3GuardrailActive)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10.5px] font-mono transition-all ${
                  card3GuardrailActive
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold shadow-sm'
                    : 'bg-zinc-800 text-zinc-400 border border-white/[0.08]'
                }`}
              >
                {card3GuardrailActive ? (
                  <Lock className="size-3 text-emerald-400" />
                ) : (
                  <Unlock className="size-3" />
                )}
                <span>{card3GuardrailActive ? 'Guardrail Enforced' : 'Bypassed'}</span>
              </button>
            </div>

            {/* Terminal Body with Policy YAML & Intercept Status */}
            <div className="p-4 sm:p-5 font-mono text-[12px] sm:text-[12.5px] leading-relaxed bg-[#0A0C12]/80 text-zinc-300 overflow-x-auto min-h-[235px]">
              <div className="text-zinc-500 mb-1"># Runtime Guardrail Policy</div>
              <div>
                <span className="text-amber-400">policy:</span>{' '}
                <span className="text-white">payout-guardrail</span>
              </div>
              <div>
                <span className="text-amber-400">target:</span>{' '}
                <span className="text-emerald-400">tool:execute_transfer</span>
              </div>
              <div>
                <span className="text-amber-400">rules:</span>
              </div>
              <div className="pl-3">
                <span className="text-zinc-500">-</span>{' '}
                <span className="text-orange-300">max_amount:</span>{' '}
                <span className="text-amber-200">500</span>
              </div>
              <div className="pl-5">
                <span className="text-orange-300">action:</span>{' '}
                <span className="text-amber-300">require_approval</span>
              </div>
              <div className="pl-3">
                <span className="text-zinc-500">-</span>{' '}
                <span className="text-orange-300">loop_threshold:</span>{' '}
                <span className="text-amber-200">3</span>
              </div>
              <div className="pl-5">
                <span className="text-orange-300">action:</span>{' '}
                <span className="text-red-400">halt_execution</span>
              </div>

              {card3GuardrailActive ? (
                <div className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-emerald-400 bg-emerald-950/40 border border-emerald-500/20 px-2.5 py-1 rounded w-full animate-fade-in">
                  <ShieldCheck className="size-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">POLICY ENFORCED · Operation intercepted</span>
                </div>
              ) : (
                <div className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-orange-400 bg-orange-950/40 border border-orange-500/20 px-2.5 py-1 rounded w-full animate-fade-in">
                  <AlertTriangle className="size-3.5 text-orange-400 shrink-0" />
                  <span className="truncate">POLICY BYPASSED · Runaway loop risk</span>
                </div>
              )}
            </div>

            {/* Card Content & Explanation */}
            <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between border-t border-white/[0.06] bg-[#0E1017]">
              <div>
                <div className="flex items-center gap-2.5 mb-2.5">
                  <span className="inline-flex items-center justify-center size-6 rounded-full bg-emerald-500/20 border border-emerald-500/40 font-mono text-xs font-bold text-emerald-300">
                    3
                  </span>
                  <h3 className="text-lg font-bold text-white tracking-tight">Control</h3>
                </div>
                <p className="text-sm text-zinc-400 leading-normal">
                  Activate declarative policies to block rogue operations, enforce tool step limits,
                  and trigger emergency halts before bad decisions affect customers.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Dynamic Directional Laser Flow Strip between Cards (Desktop) */}
        <div className="hidden lg:flex items-center justify-around mt-8 px-12 text-zinc-600">
          <div className="flex items-center gap-3 text-xs font-mono text-zinc-400">
            <span className="size-2 rounded-full bg-amber-400 animate-ping" />
            <span>Trace Ingestion</span>
            <ChevronRight className="size-4 text-amber-500/50" />
            <ChevronRight className="size-4 text-amber-500" />
          </div>
          <div className="flex items-center gap-3 text-xs font-mono text-zinc-400">
            <span className="size-2 rounded-full bg-red-400 animate-ping" />
            <span>Anomaly Isolation</span>
            <ChevronRight className="size-4 text-orange-500/50" />
            <ChevronRight className="size-4 text-orange-500" />
          </div>
          <div className="flex items-center gap-3 text-xs font-mono text-zinc-400">
            <span className="size-2 rounded-full bg-emerald-400 animate-ping" />
            <span>Deterministic Fix</span>
          </div>
        </div>
      </div>
    </section>
  )
}
