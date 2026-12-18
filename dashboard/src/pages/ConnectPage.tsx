import {
  AlertTriangle,
  BookOpen,
  Bot,
  CheckCircle2,
  Circle,
  Code2,
  FileCode,
  KeyRound,
  Radio,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type { ConnectionState } from '../appTypes'
import { WorkspaceApiKeyManager } from '../components/settings/WorkspaceApiKeyManager'
import { Badge } from '../components/ui/Badge'
import { Card, PageHeader } from '../components/ui/Card'
import { CodeBlock, CopyableId } from '../components/ui/Code'
import { SearchInput } from '../components/ui/Field'
import { cn } from '../lib/utils'
import type { AuthMe, IntegrationInfo } from '../types'
import { formatDateTime, formatRelative } from '../utils/format'

interface IntegrationItem {
  id: string
  name: string
  category: 'sdk' | 'standards' | 'framework' | 'mcp'
  tag: string
  description: string
  installCommand?: string
  envSnippet?: string
  codeSnippet: string
  language: string
  docsNote?: string
}

export function ConnectPage({
  integrations,
  hasTraces,
  authMe,
  connection,
  error,
}: {
  integrations: IntegrationInfo | null
  hasTraces: boolean
  authMe?: AuthMe | null
  connection?: ConnectionState
  error?: string
}) {
  const [selectedId, setSelectedId] = useState<string>('python')
  const [query, setQuery] = useState('')

  const base = integrations?.otlp_base_endpoint ?? window.location.origin
  const endpoint = integrations?.otlp_traces_endpoint ?? `${base}/v1/traces`
  const serverAuthMode = integrations?.auth_mode ?? authMe?.auth_mode ?? 'none'
  const auth = Boolean(serverAuthMode && serverAuthMode !== 'none')
  const oauthMode = serverAuthMode === 'oauth' || serverAuthMode === 'github'
  const header = auth ? '\nexport OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer%20$FAULTLINE_API_KEY"' : ''
  const activeWorkspace = authMe?.authenticated ? authMe.workspace : null
  const activeError = error || (connection?.backendStatus === 'failed' ? connection.lastError : null)
  const serverReachable = Boolean(integrations) && connection?.backendStatus !== 'failed' && !error
  const cloudIngestDisabled = integrations?.mode === 'cloud' && integrations?.cloud_ingest_enabled === false
  const telemetryConnected = integrations ? Boolean(integrations.telemetry_connected) : hasTraces
  const externalIngestConnected = Boolean(integrations?.external_ingest_connected)
  const realCount = integrations?.ingested_trace_count ?? 0
  const externalCount = integrations?.external_trace_count ?? 0
  const demoCount = integrations?.demo_trace_count ?? 0
  const lastIngestedAt = integrations?.last_ingested_at ?? null

  const integrationList: IntegrationItem[] = useMemo(() => [
    {
      id: 'python',
      name: 'Python SDK',
      category: 'sdk',
      tag: 'Python',
      description: 'Native Python SDK for function instrumentation, tool observation, session tracking, and automatic OpenAI / Anthropic tracing.',
      installCommand: 'pip install -e ".[otlp]"',
      envSnippet: `export FAULTLINE_ENDPOINT="${base}"${auth ? '\nexport FAULTLINE_API_KEY="YOUR_FAULTLINE_API_KEY"' : ''}
export FAULTLINE_SERVICE_NAME="my-ai-agent"
export FAULTLINE_ENVIRONMENT="development"`,
      language: 'python',
      docsNote: 'Install from your local Faultline checkout (package name faultline-ai; not yet published to PyPI). Use pip install -e . for JSON-only transport without protobuf dependencies.',
      codeSnippet: `import faultline

faultline.init(
    endpoint="${base}",${auth ? '\n    api_key="YOUR_FAULTLINE_API_KEY",' : ''}
    service_name="my-ai-agent",
    environment="development",
)
faultline.instrument_openai()  # or instrument_anthropic()

@faultline.observe(kind="tool")
def search(query: str) -> list[str]:
    return ["result 1", "result 2"]

with faultline.trace("support", session_id="chat-42", user_id="u-7"):
    results = search("Where is my order?")
    faultline.score("resolved", True)

faultline.shutdown()`,
    },
    {
      id: 'typescript',
      name: 'TypeScript / Node.js',
      category: 'sdk',
      tag: 'Node.js',
      description: 'Official TypeScript / JavaScript SDK for Node.js backends and serverless runtimes.',
      installCommand: 'cd sdks/typescript && npm install && npm run build',
      envSnippet: `export FAULTLINE_ENDPOINT="${base}"${auth ? '\nexport FAULTLINE_API_KEY="YOUR_FAULTLINE_API_KEY"' : ''}
export FAULTLINE_SERVICE_NAME="my-ai-agent"
export FAULTLINE_ENVIRONMENT="development"`,
      language: 'typescript',
      docsNote: 'Bundled in sdks/typescript in this repository (not yet published to npm; target package name faultline-sdk). Captures model tokens, costs, and span hierarchies automatically.',
      codeSnippet: `import OpenAI from "openai"
import { init, instrumentOpenAI, observe, trace } from "faultline-sdk"

init({
  endpoint: "${base}",
  serviceName: "my-ai-agent"${auth ? ',\n  apiKey: process.env.FAULTLINE_API_KEY' : ''}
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
      codeSnippet: `import os
from openinference.instrumentation.openai_agents import OpenAIAgentsInstrumentor
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

provider = TracerProvider()
exporter = OTLPSpanExporter(
    endpoint="${endpoint}",${auth ? '\n    headers={"Authorization": f"Bearer {os.environ[\'FAULTLINE_API_KEY\']}"},' : ''}
)
provider.add_span_processor(BatchSpanProcessor(exporter))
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
      codeSnippet: `import os
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.trace import set_tracer_provider
from pydantic_ai import Agent

provider = TracerProvider()
exporter = OTLPSpanExporter(
    endpoint="${endpoint}",${auth ? '\n    headers={"Authorization": f"Bearer {os.environ[\'FAULTLINE_API_KEY\']}"},' : ''}
)
provider.add_span_processor(BatchSpanProcessor(exporter))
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
      codeSnippet: `import os
from openinference.instrumentation.langchain import LangChainInstrumentor
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

provider = TracerProvider()
exporter = OTLPSpanExporter(
    endpoint="${endpoint}",${auth ? '\n    headers={"Authorization": f"Bearer {os.environ[\'FAULTLINE_API_KEY\']}"},' : ''}
)
provider.add_span_processor(BatchSpanProcessor(exporter))
LangChainInstrumentor().instrument(tracer_provider=provider)`,
    },
    {
      id: 'claude-code',
      name: 'Claude Code (MCP)',
      category: 'mcp',
      tag: 'MCP',
      description: 'Connect Anthropic Claude Code CLI to Faultline as an MCP server to inspect runs directly from your terminal.',
      installCommand: 'pip install -e .',
      language: 'shell',
      docsNote: 'Uses local stdio transport to query SQLite or PostgreSQL execution records.',
      codeSnippet: `# Register Faultline MCP with Claude Code
claude mcp add faultline -- faultline mcp --db /absolute/path/to/faultline.db`,
    },
    {
      id: 'cursor',
      name: 'Cursor IDE (MCP)',
      category: 'mcp',
      tag: 'MCP',
      description: 'Configure Faultline as an MCP server in Cursor to debug agent failures and prompt regressions from the editor.',
      language: 'json',
      docsNote: 'Add this configuration to .cursor/mcp.json or in Cursor Settings -> Features -> MCP.',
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
    <div className="flex flex-col gap-6 animate-fade-in">
      <PageHeader
        title="Connect"
        description="Developer-first instrumentation guides for Python, TypeScript, OpenTelemetry exporters, and MCP clients."
      />

      {/* Endpoint & Capabilities Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_0.9fr]">
        <EndpointCard
          icon={<Radio className="size-4 text-fg-muted" />}
          label="OTLP Traces Endpoint"
          value={<CopyableId value={endpoint} full className="font-mono text-[12.5px] text-fg" />}
        />
        <EndpointCard
          icon={<ShieldCheck className="size-4 text-fg-muted" />}
          label="Protobuf Ingestion"
          value={
            integrations?.protobuf_supported
              ? <Badge tone="success" dot>Protobuf + JSON</Badge>
              : <span className="text-[13.5px] text-fg-muted">JSON only</span>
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
          label="Payload Capture"
          value={
            integrations?.capture_content === 'false'
              ? <Badge outline>Redacted</Badge>
              : <Badge tone="success" dot>Active</Badge>
          }
        />
      </div>

      {/* Workspace API Key Management */}
      {activeWorkspace ? (
        <Card
          flush
          title={`API Keys · ${activeWorkspace.name}`}
          description="Generate scoped keys for your external agents and manage existing credentials."
        >
          <div className="p-5">
            <WorkspaceApiKeyManager
              workspaceId={activeWorkspace.workspace_id}
              workspaceName={activeWorkspace.name}
            />
          </div>
        </Card>
      ) : auth ? (
        <div className="rounded-xl border border-line bg-surface px-4 py-3 text-[13.5px] text-fg-muted">
          {oauthMode
            ? 'Sign in with GitHub to create and manage scoped workspace API keys.'
            : 'Static API key mode is active. Send your configured FAULTLINE_API_KEY in Authorization: Bearer <token> or manage the browser token in Settings.'}
        </div>
      ) : null}

      {/* Integration Workspace */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_270px]">
        <Card flush title="Integrations">
          <div className="border-b border-line p-3">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search SDKs, OTel, MCP..."
              className="w-full"
            />
          </div>

          <div className="max-h-[640px] divide-y divide-line/60 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-6 text-center text-[13.5px] text-fg-subtle">
                No integrations matching "{query}"
              </div>
            ) : (
              filtered.map((item) => {
                const isSelected = item.id === selected.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      'flex w-full cursor-pointer items-start gap-3 px-4 py-3.5 text-left transition-colors',
                      isSelected
                        ? 'bg-surface-2 shadow-[inset_3px_0_0_var(--accent)] text-fg'
                        : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg',
                    )}
                  >
                    <div className="mt-0.5 shrink-0 text-fg-subtle">
                      {item.category === 'sdk' && <Code2 className="size-4.5" />}
                      {item.category === 'standards' && <Zap className="size-4.5" />}
                      {item.category === 'framework' && <FileCode className="size-4.5" />}
                      {item.category === 'mcp' && <Bot className="size-4.5" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn('truncate text-[14px]', isSelected ? 'font-semibold text-fg' : 'font-medium text-fg')}>
                          {item.name}
                        </span>
                        <span className="shrink-0 font-mono text-[11.5px] text-fg-subtle">
                          {item.tag}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[12.5px] text-fg-subtle">
                        {item.description}
                      </p>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </Card>

        {/* Active Setup Guide */}
        <Card
          flush
          title={
            <span className="flex items-center gap-2.5">
              <span>{selected.name}</span>
              <Badge outline>{selected.tag}</Badge>
            </span>
          }
          description={selected.description}
        >
          <div className="flex flex-col gap-6 p-5">
            {selected.installCommand && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center gap-2.5 text-[14px] font-semibold text-fg">
                  <span className="flex size-6 items-center justify-center rounded-full border border-line bg-surface-2 font-mono text-[12px]">1</span>
                  <span>Install package</span>
                </div>
                <CodeBlock code={selected.installCommand} language="shell" />
              </div>
            )}

            {selected.envSnippet && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center gap-2.5 text-[14px] font-semibold text-fg">
                  <span className="flex size-6 items-center justify-center rounded-full border border-line bg-surface-2 font-mono text-[12px]">
                    {selected.installCommand ? '2' : '1'}
                  </span>
                  <span>Environment variables</span>
                </div>
                <CodeBlock code={selected.envSnippet} language="shell" />
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2.5 text-[14px] font-semibold text-fg">
                <span className="flex size-6 items-center justify-center rounded-full border border-line bg-surface-2 font-mono text-[12px]">
                  {1 + (selected.installCommand ? 1 : 0) + (selected.envSnippet ? 1 : 0)}
                </span>
                <span>
                  {selected.category === 'mcp' ? 'Configure MCP client' : selected.category === 'standards' ? 'Set environment variables' : 'Instrument client & functions'}
                </span>
              </div>
              <CodeBlock code={selected.codeSnippet} language={selected.language} maxHeight="max-h-[400px]" />
            </div>

            {selected.docsNote && (
              <div className="rounded-xl border border-line bg-surface-2/50 px-4 py-3 text-[13.5px] leading-relaxed text-fg-muted">
                <span className="mr-1.5 font-semibold text-fg">Note:</span>
                {selected.docsNote}
              </div>
            )}

            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <div className="flex items-center gap-2.5 text-[14px] font-semibold text-fg">
                <span className="flex size-6 items-center justify-center rounded-full border border-line bg-surface-2 font-mono text-[12px]">
                  {2 + (selected.installCommand ? 1 : 0) + (selected.envSnippet ? 1 : 0)}
                </span>
                <span>Execute & observe live stream</span>
              </div>
              <p className="text-[13.5px] leading-relaxed text-fg-muted">
                Run your agent workflow or tool call. Traces, tokens, costs, and diagnostics stream into the Overview and Traces views within seconds.
              </p>
            </div>
          </div>
        </Card>

        {/* Connection Checklist */}
        <div className="flex flex-col gap-5 lg:col-span-2 xl:sticky xl:top-20 xl:col-span-1">
          <Card flush title="Verification Checklist" description="Live server & ingest status">
            <div className="flex flex-col gap-4 p-5 text-[13.5px]">
              <ChecklistRow
                done={serverReachable}
                title="Faultline server reachable"
                detail={
                  activeError
                    ? activeError
                    : `Version ${integrations?.version ?? '0.5.0'}${integrations?.workspace_name ? ` · ${integrations.workspace_name}` : ''}`
                }
              />
              <ChecklistRow
                done={serverReachable && !cloudIngestDisabled}
                title="OTLP trace receiver ready"
                detail={
                  cloudIngestDisabled
                    ? 'Disabled (FAULTLINE_CLOUD_INGEST_ENABLED=false)'
                    : `POST /v1/traces (${integrations?.protobuf_supported ? 'protobuf + json' : 'json'})`
                }
              />
              <ChecklistRow
                done={serverReachable && (!oauthMode || Boolean(activeWorkspace))}
                title={
                  oauthMode
                    ? 'Workspace API key enforcement active'
                    : auth
                      ? 'API key enforcement enabled'
                      : 'Open local development mode'
                }
                detail={
                  oauthMode
                    ? (activeWorkspace ? 'Create a workspace key above and pass Authorization: Bearer <key>' : 'Sign in to issue workspace API keys')
                    : auth
                      ? 'Send Authorization: Bearer <api_key>'
                      : 'Requests accepted without token'
                }
              />
              <ChecklistRow
                done={telemetryConnected}
                title="Execution telemetry ingested"
                detail={
                  telemetryConnected
                    ? `${externalIngestConnected ? `${externalCount} external` : `${realCount} real`} trace${(externalIngestConnected ? externalCount : realCount) === 1 ? '' : 's'} recorded${lastIngestedAt ? ` · last ${formatRelative(lastIngestedAt)}` : ''}`
                    : demoCount > 0
                      ? `Only demo runs (${demoCount}) present · waiting for real trace`
                      : 'Waiting for first real agent run'
                }
              />

              <div className="mt-1 border-t border-line pt-4">
                {activeError ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-danger/35 bg-danger-soft px-4 py-3 text-[13px] text-danger-text">
                    <AlertTriangle className="mt-0.5 size-4.5 shrink-0 text-danger" />
                    <div>
                      <div className="font-semibold">Connection error</div>
                      <div className="mt-0.5 break-words text-[12px] opacity-90">{activeError}</div>
                    </div>
                  </div>
                ) : cloudIngestDisabled ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning-soft px-4 py-3 text-[13px] text-warning-text">
                    <AlertTriangle className="mt-0.5 size-4.5 shrink-0 text-warning" />
                    <div>
                      <div className="font-semibold">Cloud ingestion disabled</div>
                      <div className="mt-0.5 text-[12px] opacity-90">
                        Enable FAULTLINE_CLOUD_INGEST_ENABLED=true on the server to accept remote SDK traffic.
                      </div>
                    </div>
                  </div>
                ) : telemetryConnected ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-success/35 bg-success-soft px-4 py-3 text-[13.5px] text-success-text transition-all">
                    <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-success" />
                    <div>
                      <div className="font-semibold">Ingestion pipeline verified</div>
                      <div className="text-[12px] opacity-90">
                        {lastIngestedAt
                          ? `Last ingested ${formatDateTime(lastIngestedAt)} (${formatRelative(lastIngestedAt)})`
                          : `${realCount} trace${realCount === 1 ? '' : 's'} persisted`}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-2/50 px-4 py-3 text-[13px] text-fg-muted">
                    <Circle className="mt-0.5 size-4 shrink-0 animate-pulse text-fg-subtle" />
                    <div>
                      <div>Listening for real incoming trace spans...</div>
                      {demoCount > 0 && (
                        <div className="mt-0.5 text-[12px] text-fg-subtle">
                          Demo runs do not count as SDK ingestion.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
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
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-4 shadow-card">
      <div className="flex items-center gap-2 text-[12.5px] font-medium text-fg-muted">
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
    <div className="flex items-start gap-3">
      <div className="mt-0.5 shrink-0">
        {done ? (
          <CheckCircle2 className="size-4.5 text-success transition-transform duration-300" />
        ) : (
          <Circle className="size-4.5 text-fg-subtle" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className={cn('font-medium', done ? 'text-fg' : 'text-fg-muted')}>
          {title}
        </div>
        <div className="mt-0.5 text-[12.5px] leading-snug text-fg-subtle">
          {detail}
        </div>
      </div>
    </div>
  )
}
