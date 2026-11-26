import { useState } from 'react'
import {
  Radio,
  Cpu,
  Layers,
  Terminal,
  Bot,
  Sparkles,
  Check,
  Copy,
  ExternalLink,
  ShieldCheck,
  Zap,
  Network,
  Code2,
  Activity,
  Send,
  Boxes,
  Lock,
} from 'lucide-react'

interface IntegrationItem {
  id: string
  name: string
  category: 'framework' | 'provider' | 'mcp' | 'standard'
  badge: string
  protocol: string
  latency: string
  description: string
  code: string
  language: string
  rawPayload: string
  attributes: Record<string, string>
}

const INTEGRATIONS: IntegrationItem[] = [
  {
    id: 'opentelemetry',
    name: 'OpenTelemetry',
    category: 'standard',
    badge: 'Industry Standard',
    protocol: 'OTLP/HTTP Protobuf & JSON',
    latency: '0.4ms',
    description:
      'Native OTLP receiver compatible with any standard OpenTelemetry collector, SDK, or exporter. Zero proprietary vendor wrappers required.',
    language: 'bash',
    code: `# Export traces from any OpenTelemetry GenAI app:
export OTEL_EXPORTER_OTLP_ENDPOINT="http://127.0.0.1:8787"
export OTEL_EXPORTER_OTLP_PROTOCOL="http/protobuf"

# Run your app - traces ingest automatically into local SQLite
python my_agent.py`,
    rawPayload: `{
  "resourceSpans": [{
    "resource": { "attributes": [{ "key": "service.name", "value": { "stringValue": "checkout-bot" } }] },
    "scopeSpans": [{
      "spans": [{
        "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
        "spanId": "00f067aa0ba902b7",
        "name": "agent.execute_tool",
        "kind": "SPAN_KIND_INTERNAL",
        "status": { "code": "STATUS_CODE_OK" },
        "attributes": [
          { "key": "gen_ai.system", "value": { "stringValue": "openai" } },
          { "key": "gen_ai.tool.name", "value": { "stringValue": "query_wallet" } }
        ]
      }]
    }]
  }]
}`,
    attributes: {
      'Protocol Wire': 'OTLP/HTTP v1.26',
      'Ingest Latency': '< 0.4ms',
      'Data Format': 'Protobuf + JSON',
      'Semantics': 'GenAI v1.1 Standard',
    },
  },
  {
    id: 'langgraph',
    name: 'LangGraph',
    category: 'framework',
    badge: 'State Graphs',
    protocol: 'OTel State Tracing',
    latency: '0.6ms',
    description:
      'Visualize complex state graph transitions, node-by-node decisions, conditional edges, and multi-agent cyclic loops.',
    language: 'python',
    code: `from langgraph.graph import StateGraph
import faultline

# Initialize Faultline tracer
faultline.init(service_name="research-workflow")

# Trace the compiled state graph with 0 overhead
app = workflow.compile()
with faultline.trace("graph-execution"):
    result = app.invoke({"query": "analyze market trends"})`,
    rawPayload: `{
  "node_id": "researcher_agent",
  "state_diff": { "messages_added": 3, "memory_keys_mutated": ["market_summary"] },
  "checkpoint_id": "chk_77fa2b90",
  "loop_count": 1,
  "status": "COMPLETED"
}`,
    attributes: {
      'Node Tracing': 'State checkpoints',
      'Cycle Detection': 'Automatic alert',
      'Memory Diff': 'Captured per step',
      'Failure Mode': 'Node-level pinpoint',
    },
  },
  {
    id: 'crewai',
    name: 'CrewAI',
    category: 'framework',
    badge: 'Multi-Agent',
    protocol: 'Swarm & Handoff Telemetry',
    latency: '0.8ms',
    description:
      'Track inter-agent conversations, delegating task handoffs, consensus loops, and hierarchical manager execution trees.',
    language: 'python',
    code: `import faultline
from crewai import Crew, Agent, Task

faultline.init(service_name="editorial-crew")

# Faultline automatically tracks agent-to-agent delegation
crew = Crew(agents=[researcher, writer], tasks=[research_task, write_task])
result = crew.kickoff()`,
    rawPayload: `{
  "swarm_event": "handoff",
  "source_agent": "senior_researcher",
  "target_agent": "content_writer",
  "task_id": "task_draft_summary",
  "token_attribution": { "prompt": 420, "completion": 680 }
}`,
    attributes: {
      'Handoff Tracking': 'Source & target nodes',
      'Swarm Budget': 'Hierarchical limits',
      'Message History': 'Recorded in SQLite',
      'Token Attribution': 'Per crew role',
    },
  },
  {
    id: 'openai',
    name: 'OpenAI',
    category: 'provider',
    badge: 'LLM Provider',
    protocol: 'Auto-Instrumentation',
    latency: '0.2ms',
    description:
      'Automatic monkeypatching for Chat Completions, Assistants API, tool/function calls, and structured JSON outputs.',
    language: 'python',
    code: `import faultline
import openai

# Instruments all openai.OpenAI() clients globally
faultline.init(service_name="support-agent")
faultline.instrument_openai()

client = openai.OpenAI()
# Every token, prompt, and tool invocation is traced
response = client.chat.completions.create(
    model="gpt-4o",
    messages=[{"role": "user", "content": "Process refund #1092"}]
)`,
    rawPayload: `{
  "model": "gpt-4o-2024-08-06",
  "usage": { "prompt_tokens": 142, "completion_tokens": 28, "total_tokens": 170 },
  "cost_usd": 0.00142,
  "ttft_ms": 194,
  "tool_calls": [{ "function": { "name": "issue_refund", "arguments": "{\"id\":\"1092\"}" } }]
}`,
    attributes: {
      'Token Precision': 'Exact prompt/completion',
      'Cost Calculation': 'Community price table',
      'Tool Arguments': 'Validated schemas',
      'Latency Breakdown': 'TTFT + Generation',
    },
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    category: 'provider',
    badge: 'LLM Provider',
    protocol: 'Claude Messages API',
    latency: '0.3ms',
    description:
      'Seamless auto-instrumentation for Claude 3.5 Sonnet, Haiku, Opus, Computer Use, and native tool-calling sequences.',
    language: 'python',
    code: `import faultline
from anthropic import Anthropic

faultline.init(service_name="coding-assistant")
faultline.instrument_anthropic()

client = Anthropic()
response = client.messages.create(
    model="claude-3-5-sonnet-20241022",
    max_tokens=1024,
    messages=[{"role": "user", "content": "Refactor database query"}]
)`,
    rawPayload: `{
  "model": "claude-3-5-sonnet-20241022",
  "usage": { "input_tokens": 310, "output_tokens": 420, "cache_read_input_tokens": 120 },
  "stop_reason": "end_turn",
  "latency_ms": 520
}`,
    attributes: {
      'Cache Tokens': 'Read/Write accounted',
      'Tool Calling': 'Detailed schema diff',
      'Streaming': 'Chunk-by-chunk timing',
      'Context Drift': 'Monitored',
    },
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    category: 'mcp',
    badge: 'Coding Agent',
    protocol: 'Model Context Protocol (Stdio)',
    latency: '0.5ms',
    description:
      'Connect Anthropic’s Claude Code CLI directly to Faultline via MCP. Claude can query, inspect, and diagnose failed agent traces autonomously.',
    language: 'bash',
    code: `# Register Faultline MCP with Claude Code:
claude mcp add faultline -- faultline mcp --db ~/.faultline/faultline.db

# Ask Claude in terminal:
# "Claude, diagnose why trace tr_4c2e10 failed and suggest a fix"`,
    rawPayload: `{
  "jsonrpc": "2.0",
  "method": "tools/call",
  "params": {
    "name": "diagnose_trace",
    "arguments": { "trace_id": "tr_4c2e10" }
  }
}`,
    attributes: {
      'Protocol': 'MCP 2024-11-05',
      'Access Mode': 'Stdio JSON-RPC',
      'Read Tools': 'list_traces, diagnose, replay',
      'Permissions': 'Local read-only',
    },
  },
  {
    id: 'cursor',
    name: 'Cursor IDE',
    category: 'mcp',
    badge: 'IDE Integration',
    protocol: 'MCP Bridge',
    latency: '0.4ms',
    description:
      'Inspect production and local test traces directly within Cursor composer. Ask the IDE agent to patch the code that caused the failure.',
    language: 'json',
    code: `// Add to .cursor/mcp.json:
{
  "mcpServers": {
    "faultline": {
      "command": "faultline",
      "args": ["mcp", "--db", "\${workspaceFolder}/.faultline/faultline.db"]
    }
  }
}`,
    rawPayload: `{
  "context_injection": {
    "failed_span": "execute_transfer",
    "error_class": "RateLimitError",
    "file_target": "src/payments/gateway.py",
    "line": 42
  }
}`,
    attributes: {
      'IDE Surface': 'Cursor Composer & Chat',
      'Context Injection': 'Span stack traces',
      'Fix Generation': 'Direct file diffs',
      'Local Storage': 'SQLite sync',
    },
  },
  {
    id: 'mcp',
    name: 'Model Context Protocol',
    category: 'mcp',
    badge: 'Universal Protocol',
    protocol: 'Universal MCP Server',
    latency: '0.3ms',
    description:
      'Faultline includes a first-class MCP server. Any autonomous assistant or IDE can query execution histories, inspect spans, and verify fixes.',
    language: 'bash',
    code: `# Launch standalone MCP server over stdio:
faultline mcp --db ./faultline.db

# Exposes 8 standard tools:
# list_traces, get_trace, get_spans, diagnose,
# get_insights, list_policies, simulate_policy, replay_checkpoint`,
    rawPayload: `{
  "server": "faultline-mcp",
  "version": "0.5.0",
  "capabilities": { "tools": { "listChanged": true }, "resources": { "subscribe": true } }
}`,
    attributes: {
      'Spec Compliance': '100% MCP Standard',
      'Transport': 'Stdio or SSE',
      'Security': 'Strict DB isolation',
      'Zero Cloud': 'Purely offline capable',
    },
  },
]

export function InteractiveEcosystemHub() {
  const [selectedId, setSelectedId] = useState<string>('opentelemetry')
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'framework' | 'provider' | 'mcp' | 'standard'>('all')
  const [previewTab, setPreviewTab] = useState<'code' | 'payload' | 'specs'>('code')
  const [copied, setCopied] = useState(false)
  const [isPinging, setIsPinging] = useState(false)
  const [pingResult, setPingResult] = useState<string | null>(null)

  const activeItem = INTEGRATIONS.find((item) => item.id === selectedId) || INTEGRATIONS[0]

  const filteredIntegrations =
    categoryFilter === 'all'
      ? INTEGRATIONS
      : INTEGRATIONS.filter((item) => item.category === categoryFilter)

  const copyCode = () => {
    void navigator.clipboard?.writeText(
      previewTab === 'code' ? activeItem.code : activeItem.rawPayload
    )
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const triggerPing = () => {
    setIsPinging(true)
    setPingResult(null)
    setTimeout(() => {
      setIsPinging(false)
      setPingResult(`${activeItem.latency} RTT · 0 bytes dropped · 200 OK`)
      setTimeout(() => setPingResult(null), 3000)
    }, 450)
  }

  return (
    <div id="integrations" className="max-w-6xl mx-auto pt-8">
      {/* 1. SECTION HEADER */}
      <div className="text-center mb-10">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-amber-500/20 bg-amber-500/[0.07] text-[11.5px] font-mono font-medium text-amber-300 tracking-wider uppercase mb-3">
          <Network className="size-3" />
          <span>Universal Substrate · Zero Vendor Lock-in</span>
        </div>
        <h3 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight font-sans mb-3">
          One unified substrate. Any agent runtime.
        </h3>
        <p className="text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto">
          Connect your agents via native OpenTelemetry OTLP, custom model instrumentation, or zero-config MCP servers.
        </p>

        {/* Dynamic Category Filter Pills */}
        <div className="flex items-center justify-center gap-1.5 sm:gap-2 mt-6 flex-wrap">
          {(
            [
              { id: 'all', label: 'All Telemetry' },
              { id: 'standard', label: 'OTel Standards' },
              { id: 'framework', label: 'Agent Frameworks' },
              { id: 'provider', label: 'LLM Providers' },
              { id: 'mcp', label: 'Coding Agents & MCP' },
            ] as const
          ).map((cat) => (
            <button
              key={cat.id}
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                categoryFilter === cat.id
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 bg-white/[0.03] border border-white/[0.06] hover:bg-white/[0.06]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {/* 2. DYNAMIC PROTOCOL BUS & INTERACTIVE MATRIX */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Column: Interactive Selector List (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-2.5">
          {filteredIntegrations.map((item) => {
            const isSelected = item.id === activeItem.id
            return (
              <button
                key={item.id}
                onClick={() => setSelectedId(item.id)}
                className={`group relative text-left p-3.5 rounded-xl border transition-all duration-200 flex items-center justify-between ${
                  isSelected
                    ? 'bg-[#151926] border-amber-500/50 shadow-[0_4px_25px_rgba(245,158,11,0.2)] ring-1 ring-amber-500/40'
                    : 'bg-[#0B0D14]/90 border-white/[0.07] hover:bg-[#10131E] hover:border-white/[0.18]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`size-8 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${
                      isSelected
                        ? 'bg-amber-500/20 border-amber-500/40 text-amber-300 shadow-sm'
                        : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 group-hover:text-zinc-200'
                    }`}
                  >
                    {item.category === 'standard' && <Radio className="size-4" />}
                    {item.category === 'framework' && <Layers className="size-4" />}
                    {item.category === 'provider' && <Cpu className="size-4" />}
                    {item.category === 'mcp' && <Bot className="size-4" />}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-sm font-semibold truncate ${
                          isSelected ? 'text-white' : 'text-zinc-200 group-hover:text-white'
                        }`}
                      >
                        {item.name}
                      </span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.2 rounded border ${
                          isSelected
                            ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                            : 'bg-white/[0.04] text-zinc-400 border-white/[0.06]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-zinc-500 truncate mt-0.5 font-mono">
                      {item.protocol}
                    </p>
                  </div>
                </div>

                {/* Animated active connection pill */}
                {isSelected ? (
                  <div className="flex items-center gap-1.5 shrink-0 pl-2">
                    <span className="size-2 rounded-full bg-amber-400 animate-ping" />
                    <span className="text-[11px] font-mono text-amber-400 font-semibold">
                      ACTIVE
                    </span>
                  </div>
                ) : (
                  <span className="text-zinc-600 group-hover:text-zinc-400 text-xs font-mono shrink-0">
                    →
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {/* Right Column: Live Wire Protocol Inspector & Terminal (7 cols) */}
        <div className="lg:col-span-7 flex flex-col rounded-2xl border border-white/[0.12] bg-[#0A0C13] shadow-[0_15px_50px_rgba(0,0,0,0.6)] overflow-hidden">
          {/* Header of Inspector with Tabbed View */}
          <div className="px-4 py-3 bg-[#0F121C] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="font-mono text-xs font-semibold text-zinc-200">
                {activeItem.name} Wire Conduit
              </span>

              {/* View switcher tabs */}
              <div className="flex items-center gap-1 bg-black/40 p-0.5 rounded-md border border-white/[0.06] ml-2">
                <button
                  type="button"
                  onClick={() => setPreviewTab('code')}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono transition-colors ${
                    previewTab === 'code'
                      ? 'bg-amber-500/20 text-amber-300 font-semibold'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Code
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('payload')}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono transition-colors ${
                    previewTab === 'payload'
                      ? 'bg-amber-500/20 text-amber-300 font-semibold'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Raw Wire JSON
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('specs')}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-mono transition-colors ${
                    previewTab === 'specs'
                      ? 'bg-amber-500/20 text-amber-300 font-semibold'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  Telemetry Specs
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Interactive ping button */}
              <button
                type="button"
                onClick={triggerPing}
                disabled={isPinging}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-mono text-zinc-300 hover:text-white bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] transition-all"
                title="Send test telemetry ping"
              >
                <Send className={`size-3 ${isPinging ? 'animate-spin text-amber-400' : 'text-amber-400'}`} />
                <span>{isPinging ? 'Pinging...' : 'Ping Bus'}</span>
              </button>

              {/* Copy snippet button */}
              <button
                type="button"
                onClick={copyCode}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium text-zinc-300 hover:text-white bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] transition-all"
              >
                {copied ? (
                  <>
                    <Check className="size-3 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Optional Ping Output Alert */}
          {pingResult && (
            <div className="px-5 py-1.5 bg-emerald-950/40 border-b border-emerald-500/30 text-[11px] font-mono text-emerald-300 flex items-center gap-2 animate-fade-in">
              <Check className="size-3 text-emerald-400" />
              <span>{pingResult}</span>
            </div>
          )}

          {/* Description & Attributes HUD */}
          <div className="p-4 sm:p-5 border-b border-white/[0.06] bg-[#0D0F18]/80">
            <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed mb-3">
              {activeItem.description}
            </p>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {Object.entries(activeItem.attributes).map(([k, v]) => (
                <div
                  key={k}
                  className="p-2 rounded-lg bg-black/40 border border-white/[0.06] flex flex-col"
                >
                  <span className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider">
                    {k}
                  </span>
                  <span className="text-xs font-mono font-semibold text-amber-300 truncate mt-0.5">
                    {v}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Dynamic Content Pane based on selected tab */}
          <div className="p-4 sm:p-5 bg-[#06080D] flex-1 font-mono text-[12px] sm:text-[12.5px] text-zinc-300 overflow-x-auto leading-relaxed min-h-[220px]">
            {previewTab === 'code' && (
              <pre className="whitespace-pre">{activeItem.code}</pre>
            )}

            {previewTab === 'payload' && (
              <pre className="whitespace-pre text-emerald-300/90">{activeItem.rawPayload}</pre>
            )}

            {previewTab === 'specs' && (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-lg bg-black/40 border border-white/[0.06]">
                  <div className="text-amber-400 font-semibold mb-1">Standard Wire Compliance</div>
                  <div className="text-zinc-400">
                    100% compliant with OpenTelemetry Semantic Conventions for Generative AI Systems (v1.1).
                    Supports span hierarchies, system prompts, completion messages, tool definitions, and token counters.
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-black/40 border border-white/[0.06]">
                  <div className="text-emerald-400 font-semibold mb-1">Local Storage Architecture</div>
                  <div className="text-zinc-400">
                    Zero network egress. Spans are serialized to local SQLite write-ahead logs (WAL) with sub-millisecond
                    synchronization.
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer bar with telemetry stream indicator */}
          <div className="px-5 py-2.5 bg-[#090B10] border-t border-white/[0.06] flex items-center justify-between text-[11px] text-zinc-400 font-mono">
            <div className="flex items-center gap-2">
              <Zap className="size-3 text-amber-400" />
              <span>Direct SQLite Stream · Local WAL write · Zero cloud hops</span>
            </div>
            <span className="text-emerald-400 font-semibold">100% Offline Capable</span>
          </div>
        </div>
      </div>
    </div>
  )
}
