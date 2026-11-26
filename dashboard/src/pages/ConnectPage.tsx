import {
  ArrowUpRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Circle,
  Code2,
  FileCode,
  KeyRound,
  Radio,
  Search,
  Server,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '../components/ui/Badge'
import { Card, PageHeader } from '../components/ui/Card'
import { CodeBlock, CopyableId } from '../components/ui/Code'
import { SearchInput } from '../components/ui/Field'
import { cn } from '../lib/utils'
import type { IntegrationInfo } from '../types'

interface IntegrationItem {
  id: string
  name: string
  category: 'sdk' | 'standards' | 'framework' | 'mcp'
  tag: string
  description: string
  installCommand?: string
  codeSnippet: string
  language: string
  docsNote?: string
}

export function ConnectPage({
  integrations,
  hasTraces,
}: {
  integrations: IntegrationInfo | null
  hasTraces: boolean
}) {
  const [selectedId, setSelectedId] = useState<string>('python')
  const [query, setQuery] = useState('')

  const base = integrations?.otlp_base_endpoint ?? window.location.origin
  const endpoint = integrations?.otlp_traces_endpoint ?? `${base}/v1/traces`
  const auth = integrations?.auth_mode === 'api_key'
  const header = auth ? '\nexport OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer%20$FAULTLINE_API_KEY"' : ''

  const integrationList: IntegrationItem[] = useMemo(() => [
    {
      id: 'python',
      name: 'Python SDK',
      category: 'sdk',
      tag: 'Python',
      description: 'Native Python SDK for function instrumentation, tool observation, session tracking, and automatic OpenAI / Anthropic tracing.',
      installCommand: 'pip install "agentmesh-ai[otlp]"',
      language: 'python',
      docsNote: 'The agentmesh-ai package provides the faultline runtime, CLI, and OTLP protobuf decoders.',
      codeSnippet: `import faultline

faultline.init(
    endpoint="${base}",
    service_name="my-agent"${auth ? ',\n    api_key="YOUR_FAULTLINE_API_KEY"' : ''}
)
faultline.instrument_openai()  # or instrument_anthropic()

@faultline.observe(kind="tool")
def search(query: str) -> list[str]:
    return ["result 1", "result 2"]

with faultline.trace("support", session_id="chat-42", user_id="u-7"):
    answer = run_agent("Where is my order?")
    faultline.score("resolved", True)`,
    },
    {
      id: 'typescript',
      name: 'TypeScript / Node.js',
      category: 'sdk',
      tag: 'Node.js',
      description: 'Official TypeScript / JavaScript SDK for Node.js backends and serverless runtimes.',
      installCommand: 'npm install agentmesh-sdk',
      language: 'typescript',
      docsNote: 'Supports ESM and CommonJS. Automatically captures model tokens, costs, and span hierarchies.',
      codeSnippet: `import OpenAI from "openai"
import { init, instrumentOpenAI, observe, trace } from "agentmesh-sdk"

init({
  endpoint: "${base}",
  serviceName: "my-agent"${auth ? ',\n  apiKey: process.env.FAULTLINE_API_KEY' : ''}
})
const openai = instrumentOpenAI(new OpenAI())

const search = observe(async (query: string) => ["order details"], {
  name: "search",
  kind: "tool"
})

await trace("support", { sessionId: "chat-42" }, async () => {
  await search("Where is my order?")
})`,
    },
    {
      id: 'otel',
      name: 'OpenTelemetry (Generic)',
      category: 'standards',
      tag: 'Zero-code',
      description: 'Standard OTLP/HTTP exporter configuration for any runtime, agent, or service emitting GenAI spans.',
      language: 'shell',
      docsNote: 'Works with any standard OpenTelemetry SDK or collector. Appends /v1/traces automatically.',
      codeSnippet: `# Export standard OpenTelemetry environment variables in your environment
export OTEL_EXPORTER_OTLP_ENDPOINT="${base}"
export OTEL_EXPORTER_OTLP_PROTOCOL="http/protobuf"
export OTEL_SERVICE_NAME="my-agent"${header}`,
    },
    {
      id: 'openai-agents',
      name: 'OpenAI Agents SDK',
      category: 'framework',
      tag: 'OpenAI',
      description: 'Zero-code OpenInference instrumentation for OpenAI Agents SDK multi-agent routines and handoffs.',
      installCommand: 'pip install openinference-instrumentation-openai-agents opentelemetry-sdk opentelemetry-exporter-otlp-proto-http',
      language: 'python',
      codeSnippet: `from openinference.instrumentation.openai_agents import OpenAIAgentsInstrumentor
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

provider = TracerProvider()
provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint="${endpoint}")))
OpenAIAgentsInstrumentor().instrument(tracer_provider=provider)`,
    },
    {
      id: 'pydantic-ai',
      name: 'Pydantic AI',
      category: 'framework',
      tag: 'Pydantic',
      description: 'Structured agents, dependency injection, and model validation instrumented via OpenTelemetry.',
      installCommand: 'pip install opentelemetry-sdk opentelemetry-exporter-otlp-proto-http pydantic-ai',
      language: 'python',
      codeSnippet: `from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.trace import set_tracer_provider
from pydantic_ai import Agent

provider = TracerProvider()
provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint="${endpoint}")))
set_tracer_provider(provider)

Agent.instrument_all()`,
    },
    {
      id: 'langgraph',
      name: 'LangGraph & LangChain',
      category: 'framework',
      tag: 'LangGraph',
      description: 'Export graph state transitions, tool nodes, and LLM calls from LangGraph workflows.',
      installCommand: 'pip install openinference-instrumentation-langchain opentelemetry-sdk opentelemetry-exporter-otlp-proto-http',
      language: 'python',
      codeSnippet: `from openinference.instrumentation.langchain import LangChainInstrumentor
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

provider = TracerProvider()
provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint="${endpoint}")))
LangChainInstrumentor().instrument(tracer_provider=provider)`,
    },
    {
      id: 'claude-code',
      name: 'Claude Code (MCP)',
      category: 'mcp',
      tag: 'MCP',
      description: 'Connect Anthropic Claude Code CLI to Faultline as an MCP server to debug live agent runs and query traces directly in conversation.',
      installCommand: 'pip install agentmesh-ai',
      language: 'shell',
      docsNote: 'Uses local stdio transport to query sqlite or postgres records.',
      codeSnippet: `# Register Faultline MCP with Claude Code
claude mcp add faultline -- faultline mcp --db /absolute/path/to/faultline.db`,
    },
    {
      id: 'cursor',
      name: 'Cursor IDE (MCP)',
      category: 'mcp',
      tag: 'MCP',
      description: 'Add Faultline as a Model Context Protocol tool in Cursor to inspect execution traces and prompt regressions from the editor.',
      language: 'json',
      docsNote: 'Add this configuration to .cursor/mcp.json or in Cursor Settings → Features → MCP.',
      codeSnippet: `{
  "mcpServers": {
    "faultline": {
      "command": "faultline",
      "args": ["mcp", "--db", "/absolute/path/to/faultline.db"]
    }
  }
}`,
    },
  ], [auth, base, endpoint, header])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q)
      return integrationList
    return integrationList.filter(
      item => item.name.toLowerCase().includes(q)
        || item.tag.toLowerCase().includes(q)
        || item.description.toLowerCase().includes(q)
        || item.category.toLowerCase().includes(q),
    )
  }, [integrationList, query])

  const selected = integrationList.find(item => item.id === selectedId) ?? integrationList[0]

  return (
    <>
      <PageHeader
        title="Connect"
        description="Developer-first onboarding for SDKs, OpenTelemetry exporters, and MCP clients."
      />

      {/* Top Connection & Server Endpoint Strip */}
      <div className="mb-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        <EndpointCard
          icon={<Radio className="size-4 text-fg-muted" />}
          label="OTLP traces endpoint"
          value={<CopyableId value={endpoint} full className="text-xs font-mono text-fg" />}
        />
        <EndpointCard
          icon={<ShieldCheck className="size-4 text-fg-muted" />}
          label="Protobuf ingestion"
          value={
            integrations?.protobuf_supported
              ? <Badge tone="success" dot>Protobuf + JSON</Badge>
              : <span className="text-xs text-fg-subtle">JSON only</span>
          }
        />
        <EndpointCard
          icon={<KeyRound className="size-4 text-fg-muted" />}
          label="Authentication"
          value={
            auth
              ? <Badge tone="warning">API key required</Badge>
              : <Badge outline>Open (local)</Badge>
          }
        />
        <EndpointCard
          icon={<BookOpen className="size-4 text-fg-muted" />}
          label="Content capture"
          value={
            integrations?.capture_content === 'false'
              ? <Badge outline>Disabled</Badge>
              : <Badge tone="neutral" dot>Active</Badge>
          }
        />
      </div>

      {/* Main Integration Split View */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)_300px]">
        
        {/* Left Column: Integration Selector */}
        <Card flush title="Integrations" className="overflow-hidden">
          <div className="border-b border-line p-2.5">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search SDKs, frameworks, MCP..."
              className="w-full text-xs"
            />
          </div>

          <div className="max-h-[640px] overflow-y-auto divide-y divide-line/40">
            {filtered.length === 0 ? (
              <div className="p-4 text-center text-xs text-fg-subtle">
                No integrations matching "{query}"
              </div>
            ) : (
              filtered.map((item) => {
                const isSelected = item.id === selected.id
                return (
                  <button
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      'flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition-colors',
                      isSelected
                        ? 'bg-surface-2 border-l-2 border-fg text-fg'
                        : 'text-fg-muted hover:bg-surface-2/50 hover:text-fg border-l-2 border-transparent',
                    )}
                  >
                    <div className="mt-0.5 shrink-0">
                      {item.category === 'sdk' && <Code2 className="size-4 text-fg-subtle" />}
                      {item.category === 'standards' && <Zap className="size-4 text-fg-subtle" />}
                      {item.category === 'framework' && <FileCode className="size-4 text-fg-subtle" />}
                      {item.category === 'mcp' && <Bot className="size-4 text-fg-subtle" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className={cn('text-xs font-medium truncate', isSelected ? 'text-fg' : 'text-fg')}>
                          {item.name}
                        </span>
                        <span className="font-mono text-[10px] text-fg-subtle shrink-0">
                          {item.tag}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-fg-subtle">
                        {item.description}
                      </p>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </Card>

        {/* Center Column: Step-by-Step Instructions for Selected Integration Only */}
        <div className="flex min-w-0 flex-col gap-4">
          <Card
            flush
            title={
              <div className="flex items-center gap-2">
                <span className="font-semibold text-fg">{selected.name}</span>
                <Badge outline>{selected.tag}</Badge>
              </div>
            }
            description={selected.description}
          >
            <div className="flex flex-col gap-5 p-4">
              {/* Step 1: Install if available */}
              {selected.installCommand && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-fg">
                    <span className="flex size-5 items-center justify-center rounded-full border border-line bg-surface-2 text-[11px] font-semibold">1</span>
                    <span>Install package</span>
                  </div>
                  <CodeBlock
                    code={selected.installCommand}
                    language="shell"
                    className="border-line/70"
                  />
                </div>
              )}

              {/* Step 2: Configuration / Code */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-fg">
                  <span className="flex size-5 items-center justify-center rounded-full border border-line bg-surface-2 text-[11px] font-semibold">
                    {selected.installCommand ? '2' : '1'}
                  </span>
                  <span>
                    {selected.category === 'mcp' ? 'Configure MCP client' : selected.category === 'standards' ? 'Set environment variables' : 'Configure client & wrap functions'}
                  </span>
                </div>
                <CodeBlock
                  code={selected.codeSnippet}
                  language={selected.language}
                  maxHeight="max-h-[380px]"
                  className="border-line/70"
                />
              </div>

              {/* Notes */}
              {selected.docsNote && (
                <div className="rounded-lg border border-line bg-surface-2/40 px-3 py-2 text-xs text-fg-subtle">
                  <span className="font-medium text-fg-muted mr-1">Note:</span>
                  {selected.docsNote}
                </div>
              )}

              {/* Step 3: Run & Observe */}
              <div className="flex flex-col gap-1.5 border-t border-line/60 pt-4">
                <div className="flex items-center gap-2 text-xs font-medium text-fg">
                  <span className="flex size-5 items-center justify-center rounded-full border border-line bg-surface-2 text-[11px] font-semibold">
                    {selected.installCommand ? '3' : '2'}
                  </span>
                  <span>Run and verify</span>
                </div>
                <p className="text-xs text-fg-muted">
                  Execute your agent workflow or query. Traces, spans, tokens, and errors will automatically stream into the dashboard within seconds.
                </p>
              </div>
            </div>
          </Card>
        </div>

        {/* Right Column: Connection Checklist */}
        <div className="lg:sticky lg:top-20 flex flex-col gap-4">
          <Card flush title="Connection checklist" description="Live status from server and ingest pipeline">
            <div className="flex flex-col gap-3.5 p-4 text-xs">
              
              {/* Server Status */}
              <ChecklistRow
                done={Boolean(integrations)}
                title="Server running"
                detail={`Faultline ${integrations?.version ?? '0.5.0'}`}
              />

              {/* Ingest Receiver */}
              <ChecklistRow
                done={Boolean(integrations)}
                title="OTLP receiver ready"
                detail={`Accepting /v1/traces (${integrations?.protobuf_supported ? 'protobuf + json' : 'json'})`}
              />

              {/* Auth Mode */}
              <ChecklistRow
                done={true}
                title={auth ? 'API key active' : 'Local authentication'}
                detail={auth ? 'Send Authorization: Bearer <key>' : 'Open mode for local development'}
              />

              {/* First Trace Received */}
              <ChecklistRow
                done={hasTraces}
                title="First trace received"
                detail={
                  hasTraces
                    ? 'Execution traces received and indexed'
                    : 'Awaiting first trace from your instrumented agent'
                }
              />

              {/* Animated Live Status Feedback */}
              <div className="mt-2 border-t border-line/60 pt-3">
                {hasTraces ? (
                  <div className="flex items-center gap-2 rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-xs text-success-text transition-all duration-300">
                    <CheckCircle2 className="size-4 shrink-0 text-success" />
                    <div>
                      <span className="font-semibold">Pipeline connected</span>
                      <div className="text-[11px] opacity-90">Traces streaming successfully</div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2/40 px-3 py-2 text-xs text-fg-subtle">
                    <Circle className="size-3.5 shrink-0 animate-pulse text-fg-subtle" />
                    <span>Listening for trace traffic...</span>
                  </div>
                )}
              </div>
            </div>
          </Card>
        </div>

      </div>
    </>
  )
}

function EndpointCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: React.ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-line bg-surface p-3.5 shadow-card">
      <div className="flex items-center gap-2 text-xs text-fg-subtle">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className="min-w-0 truncate">{value}</div>
    </div>
  )
}

function ChecklistRow({
  done,
  title,
  detail,
}: {
  done: boolean
  title: string
  detail: string
}) {
  return (
    <div className="flex items-start gap-2.5">
      <div className="mt-0.5 shrink-0">
        {done ? (
          <CheckCircle2 className="size-4 text-success transition-transform duration-300 scale-100" />
        ) : (
          <Circle className="size-4 text-fg-subtle" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn('font-medium', done ? 'text-fg' : 'text-fg-muted')}>
          {title}
        </div>
        <div className="text-[11px] text-fg-subtle leading-snug">
          {detail}
        </div>
      </div>
    </div>
  )
}
