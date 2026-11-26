import { useState } from 'react'
import {
  Copy,
  Check,
  Terminal,
  Cpu,
  Database,
  LayoutDashboard,
  Bot,
  ExternalLink,
  Github,
  Radio,
  BookOpen,
  ArrowRight,
} from 'lucide-react'
import { InteractiveEcosystemHub } from './InteractiveEcosystemHub'

export function DeveloperQuickstart({ onLaunchDashboard }: { onLaunchDashboard: () => void }) {
  const [activeTab, setActiveTab] = useState<'install' | 'sdk' | 'demo' | 'dashboard' | 'connect'>('install')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const copyText = (text: string, key: string) => {
    void navigator.clipboard?.writeText(text)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(null), 2000)
  }

  const tabs = [
    { id: 'install', label: '1. Install', icon: Terminal },
    { id: 'sdk', label: '2. Python SDK', icon: Cpu },
    { id: 'demo', label: '3. Seed Demo Data', icon: Database },
    { id: 'dashboard', label: '4. Start Dashboard', icon: LayoutDashboard },
    { id: 'connect', label: '5. Connect Agent', icon: Bot },
  ] as const

  const codeSnippets = {
    install: `# 1. Install Faultline via pip:
pip install faultline-ai

# Or install directly from the source repository:
pip install git+https://github.com/ast-haaa/Faultline.git

# Verify CLI installation:
faultline version`,

    sdk: `# Add 2 lines to your agent code:
import faultline
import openai

# 1. Initialize local telemetry receiver (zero config)
faultline.init(endpoint="http://127.0.0.1:8787", service_name="payment-agent")

# 2. Auto-instrument standard LLM providers
faultline.instrument_openai()      # or faultline.instrument_anthropic()

# 3. Observe any custom agent tool
@faultline.observe(kind="tool")
def transfer_funds(account_id: str, amount: float):
    return payment_gateway.charge(account_id, amount)

# Execute workflows inside a trace context
with faultline.trace("payout-flow", session_id="sess-902"):
    client = openai.OpenAI()
    client.chat.completions.create(...)`,

    demo: `# Seed realistic demo agent traces, tool loops, and guardrails:
faultline demo seed

# Or reset and re-seed clean state:
faultline demo seed --reset

# Inspect the seeded traces in your terminal:
faultline traces list`,

    dashboard: `# Start the local Faultline dashboard server:
faultline dashboard --host 127.0.0.1 --port 8787

# Serving at:
# -> Web Dashboard:        http://127.0.0.1:8787
# -> OTLP Trace Endpoint:  http://127.0.0.1:8787/v1/traces`,

    connect: `# Point any OpenTelemetry-compatible agent to Faultline:
export OTEL_EXPORTER_OTLP_ENDPOINT="http://127.0.0.1:8787"
export OTEL_EXPORTER_OTLP_PROTOCOL="http/protobuf"

# Connect Claude Code, Cursor, or any coding agent via MCP:
claude mcp add faultline -- faultline mcp --db ~/.faultline/faultline.db`,
  }

  return (
    <section id="quickstart" className="py-24 bg-[#08090D] relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Section Heading */}
        <div className="text-center max-w-3xl mx-auto mb-14">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-amber-500/20 bg-amber-500/[0.07] text-[11.5px] font-mono font-medium text-amber-300 tracking-wider uppercase mb-3.5">
            <Radio className="size-3" />
            <span>Developer Quickstart</span>
          </div>

          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white mb-4 font-sans">
            Your agents. Your infrastructure. Your control.
          </h2>

          <p className="text-base sm:text-lg text-zinc-400">
            Get up and running in under two minutes on your local machine or self-hosted cluster.
          </p>
        </div>

        {/* Large Terminal-Style Installation and Integration Panel */}
        <div className="max-w-4xl mx-auto rounded-2xl border border-white/[0.12] bg-[#0A0C12] shadow-[0_20px_50px_rgba(0,0,0,0.5)] overflow-hidden mb-16">
          {/* Tabs Navigation Header */}
          <div className="flex items-center justify-between px-3 pt-3 pb-2 bg-[#0E1119] border-b border-white/[0.08] overflow-x-auto">
            <div className="flex items-center gap-1.5 min-w-max">
              {tabs.map((tab) => {
                const Icon = tab.icon
                const isActive = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-mono font-medium transition-all ${
                      isActive
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    <Icon className="size-3.5" />
                    <span>{tab.label}</span>
                  </button>
                )
              })}
            </div>

            {/* Copy button */}
            <button
              type="button"
              onClick={() => copyText(codeSnippets[activeTab], activeTab)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium text-zinc-300 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] transition-all ml-2 shrink-0"
            >
              {copiedKey === activeTab ? (
                <>
                  <Check className="size-3.5 text-emerald-400" />
                  <span className="text-emerald-400 font-medium">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="size-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          {/* Code Body */}
          <div className="p-4 sm:p-6 bg-[#080A0F] font-mono text-[12.5px] sm:text-[13px] leading-relaxed text-zinc-300 overflow-x-auto">
            <pre className="whitespace-pre">{codeSnippets[activeTab]}</pre>
          </div>
        </div>

        {/* Interactive Dynamic Ecosystem Hub (Replaces static box grid) */}
        <InteractiveEcosystemHub />

        {/* Mission Control Launchpad Card */}
        <div className="mt-20 max-w-4xl mx-auto rounded-2xl border border-amber-500/30 bg-gradient-to-b from-[#111422] to-[#0A0C14] p-8 sm:p-12 shadow-[0_20px_60px_rgba(0,0,0,0.6)] relative overflow-hidden text-center">
          {/* Ambient warm radial glow */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[550px] h-[220px] bg-amber-500/10 blur-[90px] pointer-events-none rounded-full" />

          <div className="relative z-10">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-amber-500/30 bg-amber-500/10 text-xs font-mono text-amber-300 mb-4">
              <span className="size-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>FAULTLINE RUNTIME // SYSTEM OPERATIONAL</span>
            </div>

            <h3 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight font-sans mb-3">
              Ready to take control of your agents?
            </h3>

            <p className="text-sm sm:text-base text-zinc-300 max-w-xl mx-auto mb-8 leading-relaxed">
              Zero cloud accounts. Zero token telemetry costs. Run locally on your machine or deploy self-hosted in your own VPC.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <button
                onClick={onLaunchDashboard}
                className="group w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-7 py-3.5 rounded-xl font-bold text-sm text-zinc-950 bg-gradient-to-r from-amber-400 via-orange-400 to-amber-500 hover:from-amber-300 hover:via-orange-300 hover:to-amber-400 shadow-[0_4px_30px_rgba(245,158,11,0.35)] hover:shadow-[0_4px_40px_rgba(245,158,11,0.5)] transition-all active:scale-[0.98]"
              >
                <LayoutDashboard className="size-4" />
                <span>Launch Dashboard</span>
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
              </button>

              <a
                href="https://github.com/ast-haaa/Faultline"
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl font-semibold text-sm text-zinc-200 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] hover:border-white/[0.25] transition-all shadow-md"
              >
                <Github className="size-4" />
                <span>Star on GitHub</span>
                <span className="font-mono text-xs text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                  ★ Open Source
                </span>
              </a>
            </div>

            {/* Quick terminal launch command */}
            <div className="mt-7 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-black/60 border border-white/[0.08] font-mono text-xs text-zinc-400">
              <span className="text-amber-400 font-bold">$</span>
              <span>faultline demo seed && faultline dashboard</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
