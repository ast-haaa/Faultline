/**
 * TracesHub — consolidated Traces section.
 * Tabs: Traces | Sessions | Tools | Memory & RAG | Prompts
 * The trace list and TraceView are the default tab; others surface existing pages under sub-tabs.
 */
import { Database, MessagesSquare, Waypoints, Wrench, Code2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Tabs } from '../components/ui/Tabs'
import { MemoryRagPage } from './MemoryRagPage'
import { PromptsPage } from './PromptsPage'
import { SessionsPage } from './SessionsPage'
import { ToolsPage } from './ToolsPage'
import { TracesPage, type TraceFilters } from './TracesPage'
import { TraceView } from './TraceView'
import type {
  MemoryOperation,
  MemoryRecord,
  ModelUsage,
  PromptSummary,
  ProviderHealth,
  RagRetrieval,
  ReplayRun,
  SessionSummary,
  SpanRecord,
  ToolCallRecord,
  TraceDetail,
  TraceSummary,
  WorkflowSummary,
} from '../types'
import type { TimeRange } from '../utils/traces'

type TabId = 'traces' | 'sessions' | 'tools' | 'memory' | 'prompts'

const TAB_ITEMS = [
  { value: 'traces' as TabId, label: 'Traces', icon: <Waypoints className="size-3.5" strokeWidth={1.5} /> },
  { value: 'sessions' as TabId, label: 'Sessions', icon: <MessagesSquare className="size-3.5" strokeWidth={1.5} /> },
  { value: 'tools' as TabId, label: 'Tools', icon: <Wrench className="size-3.5" strokeWidth={1.5} /> },
  { value: 'memory' as TabId, label: 'Memory & RAG', icon: <Database className="size-3.5" strokeWidth={1.5} /> },
  { value: 'prompts' as TabId, label: 'Prompts', icon: <Code2 className="size-3.5" strokeWidth={1.5} /> },
]

export function TracesHub({
  initialTab,
  loading,
  traces,
  hasMore,
  loadingMore,
  onLoadMore,
  filters,
  onFilters,
  workflows,
  providers,
  models,
  range,
  onOpen,
  sessions,
  initialSessionId,
  onTraceSelect,
  toolCalls,
  memoryRecords,
  memoryOperations,
  ragRetrievals,
  prompts,
  // trace view props
  traceDetail,
  traceLoading,
  selectedSpan,
  traceIndex,
  allTraces,
  onSelectSpan,
  onClose,
  onPrev,
  onNext,
  onExport,
  onReplay,
  onOpenTrace,
  onValidate,
  onOpenSession,
  onOpenSwarm,
  onNotify,
  onTabChange,
}: {
  initialTab?: TabId
  loading: boolean
  traces: TraceSummary[]
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  filters: TraceFilters
  onFilters: (f: TraceFilters) => void
  workflows: WorkflowSummary[]
  providers: ProviderHealth[]
  models: ModelUsage[]
  range: TimeRange
  onOpen: (traceId: string) => void
  sessions: SessionSummary[]
  initialSessionId: string
  onTraceSelect: (traceId: string) => void
  toolCalls: ToolCallRecord[]
  memoryRecords: MemoryRecord[]
  memoryOperations: MemoryOperation[]
  ragRetrievals: RagRetrieval[]
  prompts: PromptSummary[]
  // trace view
  traceDetail: TraceDetail | null
  traceLoading: boolean
  selectedSpan: SpanRecord | null
  traceIndex: number
  allTraces: TraceSummary[]
  onSelectSpan: (span: SpanRecord | null) => void
  onClose: () => void
  onPrev?: () => void
  onNext?: () => void
  onExport: (traceId: string, format?: 'json' | 'otel-json') => void
  onReplay: (traceId: string, spanId?: string) => void
  onOpenTrace: (traceId: string) => void
  onValidate: (traceId: string) => void
  onOpenSession: (sessionId: string) => void
  onOpenSwarm: (swarmId: string) => void
  onNotify: (message: string, tone?: 'neutral' | 'danger' | 'success') => void
  onTabChange?: (tab: TabId) => void
}) {
  const [tab, setTab] = useState<TabId>(initialTab ?? 'traces')

  useEffect(() => {
    if (initialTab)
      setTab(initialTab)
  }, [initialTab])

  // If a trace is open, bypass tabs and show TraceView directly
  const selectedTraceId = traceDetail?.trace?.trace_id
  const traceOpen = Boolean(selectedTraceId) && tab === 'traces'

  const handleTabChange = (next: TabId) => {
    setTab(next)
    onTabChange?.(next)
    // Clear trace selection when switching away
    if (next !== 'traces') {
      onClose()
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-0">
      <Tabs value={tab} onChange={handleTabChange} items={TAB_ITEMS} className="mb-6" />
      {tab === 'traces' && traceOpen
        ? (
          <TraceView
            detail={traceDetail}
            loading={traceLoading}
            selectedSpan={selectedSpan}
            candidates={allTraces}
            position={traceIndex >= 0 ? { index: traceIndex, total: allTraces.length } : null}
            onSelectSpan={onSelectSpan}
            onClose={onClose}
            onPrev={onPrev}
            onNext={onNext}
            onExport={onExport}
            onReplay={onReplay}
            onOpenTrace={onOpenTrace}
            onValidate={onValidate}
            onOpenSession={onOpenSession}
            onOpenSwarm={onOpenSwarm}
            onNotify={onNotify}
          />
        )
        : tab === 'traces'
          ? (
            <TracesPage
              loading={loading}
              traces={traces}
              hasMore={hasMore}
              loadingMore={loadingMore}
              onLoadMore={onLoadMore}
              filters={filters}
              onFilters={onFilters}
              workflows={workflows}
              providers={providers}
              models={models}
              range={range}
              onOpen={onOpen}
            />
          )
          : tab === 'sessions'
            ? <SessionsPage key={initialSessionId} sessions={sessions} initialSessionId={initialSessionId} onTraceSelect={onTraceSelect} />
            : tab === 'tools'
              ? <ToolsPage toolCalls={toolCalls} traces={traces} onTrace={onTraceSelect} />
              : tab === 'memory'
                ? <MemoryRagPage memoryRecords={memoryRecords} operations={memoryOperations} retrievals={ragRetrievals} onTrace={onTraceSelect} />
                : <PromptsPage prompts={prompts} onTrace={onTraceSelect} />}
    </div>
  )
}
