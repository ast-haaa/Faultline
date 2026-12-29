import { AlertTriangle, ArrowRight, ArrowUpRight, CheckCircle2, ChevronLeft, ChevronRight, Database, FileText, Lock, Search } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { ContentView } from '../components/trace/ContentView'
import { Button } from '../components/ui/Button'
import { EmptyState, KeyValue, PageHeader } from '../components/ui/Card'
import { CopyableId, JsonViewer } from '../components/ui/Code'
import { DataTable, type Column } from '../components/ui/DataTable'
import { SearchInput, Select } from '../components/ui/Field'
import { Drawer } from '../components/ui/Overlay'
import { BrandLogo } from '../components/ui/ProviderLogo'
import { StatStrip } from '../components/ui/Stat'
import { Tabs } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { MemoryOperation, MemoryRecord, RagRetrieval } from '../types'
import { formatDateTime, formatNumber, formatRelative } from '../utils/format'

type SubTab = 'retrievals' | 'operations' | 'records'
type RetrievalFilter = 'all' | 'with_chunks' | 'empty_used' | 'empty'

interface NormalizedChunk {
  index: number
  id: string
  source?: string
  score: number | null
  content: string
  metadata?: unknown
}

function chunkCountOf(r: RagRetrieval): number {
  return Math.max(
    Array.isArray(r.retrieved_documents) ? r.retrieved_documents.length : 0,
    Array.isArray(r.chunk_ids) ? r.chunk_ids.length : 0,
  )
}

function numericScores(r: RagRetrieval): number[] {
  if (!Array.isArray(r.scores))
    return []
  return r.scores
    .map(v => Number(v))
    .filter(v => Number.isFinite(v))
}

function normalizeChunks(r: RagRetrieval): NormalizedChunk[] {
  const docs = Array.isArray(r.retrieved_documents) ? r.retrieved_documents : []
  const ids = Array.isArray(r.chunk_ids) ? r.chunk_ids : []
  const scores = Array.isArray(r.scores) ? r.scores : []
  const count = Math.max(docs.length, ids.length)
  const items: NormalizedChunk[] = []

  for (let i = 0; i < count; i += 1) {
    const rawDoc = docs[i]
    const doc = rawDoc && typeof rawDoc === 'object' ? (rawDoc as Record<string, unknown>) : null
    const id = String(doc?.document_id ?? doc?.chunk_id ?? doc?.id ?? ids[i] ?? `chunk-${i + 1}`)
    const rawScore = doc?.score ?? scores[i]
    const parsedScore = rawScore !== null && rawScore !== undefined && Number.isFinite(Number(rawScore))
      ? Number(rawScore)
      : null
    const source = doc?.source ? String(doc.source) : doc?.url ? String(doc.url) : undefined
    const contentValue = doc?.content ?? doc?.text ?? doc?.page_content ?? (typeof rawDoc === 'string' ? rawDoc : i === 0 ? r.chunk_preview : '')
    const content = contentValue ? String(contentValue) : ''
    items.push({
      index: i + 1,
      id,
      source,
      score: parsedScore,
      content,
      metadata: doc?.metadata,
    })
  }
  return items
}

export function MemoryRagPage({
  memoryRecords,
  operations,
  retrievals,
  onTrace,
}: {
  memoryRecords: MemoryRecord[]
  operations: MemoryOperation[]
  retrievals: RagRetrieval[]
  onTrace: (traceId: string) => void
}) {
  const [subTab, setSubTab] = useState<SubTab>('retrievals')
  const [pipelineIndex, setPipelineIndex] = useState(0)
  const [retrievalSearch, setRetrievalSearch] = useState('')
  const [retrievalFilter, setRetrievalFilter] = useState<RetrievalFilter>('all')
  const [opSearch, setOpSearch] = useState('')
  const [opFilter, setOpFilter] = useState('')
  const [recordSearch, setRecordSearch] = useState('')
  const [namespaceFilter, setNamespaceFilter] = useState('')

  const [selectedRetrieval, setSelectedRetrieval] = useState<RagRetrieval | null>(null)
  const [selectedOperation, setSelectedOperation] = useState<MemoryOperation | null>(null)
  const [selectedRecord, setSelectedRecord] = useState<MemoryRecord | null>(null)

  const metrics = useMemo(() => {
    const emptyUsedCount = retrievals.filter(r => chunkCountOf(r) === 0 && r.used_in_answer).length
    const totalChunks = retrievals.reduce((sum, r) => sum + chunkCountOf(r), 0)
    const usedCount = retrievals.filter(r => r.used_in_answer).length
    const redactedOps = operations.filter(op => op.redacted).length
    const allScores = retrievals.flatMap(numericScores)
    const avgScore = allScores.length ? allScores.reduce((s, n) => s + n, 0) / allScores.length : null
    return {
      totalChunks,
      usedCount,
      emptyUsedCount,
      redactedOps,
      avgScore,
    }
  }, [retrievals, operations])

  const filteredRetrievals = useMemo(() => {
    const q = retrievalSearch.trim().toLowerCase()
    return retrievals.filter(r => {
      const count = chunkCountOf(r)
      if (retrievalFilter === 'with_chunks' && count === 0)
        return false
      if (retrievalFilter === 'empty_used' && !(count === 0 && r.used_in_answer))
        return false
      if (retrievalFilter === 'empty' && count > 0)
        return false
      if (!q)
        return true
      const hay = `${r.query ?? ''} ${r.agent_name ?? ''} ${r.vector_store ?? ''} ${r.embedding_model ?? ''} ${r.chunk_preview ?? ''} ${r.trace_id}`.toLowerCase()
      return hay.includes(q)
    })
  }, [retrievals, retrievalSearch, retrievalFilter])

  const safePipelineIndex = Math.min(pipelineIndex, Math.max(0, retrievals.length - 1))
  const pipelineTarget = retrievals[safePipelineIndex] ?? null
  const pipelineChunks = useMemo(() => (pipelineTarget ? normalizeChunks(pipelineTarget) : []), [pipelineTarget])

  const opTypes = useMemo(() => [...new Set(operations.map(o => o.operation).filter(Boolean))].sort(), [operations])
  const filteredOperations = useMemo(() => {
    const q = opSearch.trim().toLowerCase()
    return operations.filter(op => {
      if (opFilter && op.operation !== opFilter)
        return false
      if (!q)
        return true
      const hay = `${op.key ?? ''} ${op.agent_name ?? ''} ${op.memory_type} ${op.operation} ${op.value_preview ?? ''} ${op.trace_id}`.toLowerCase()
      return hay.includes(q)
    })
  }, [operations, opSearch, opFilter])

  const namespaces = useMemo(() => [...new Set(memoryRecords.map(r => r.namespace).filter(Boolean))].sort(), [memoryRecords])
  const filteredRecords = useMemo(() => {
    const q = recordSearch.trim().toLowerCase()
    return memoryRecords.filter(rec => {
      if (namespaceFilter && rec.namespace !== namespaceFilter)
        return false
      if (!q)
        return true
      const hay = `${rec.key} ${rec.namespace} ${rec.agent} ${JSON.stringify(rec.value ?? '')}`.toLowerCase()
      return hay.includes(q)
    })
  }, [memoryRecords, recordSearch, namespaceFilter])

  const retrievalColumns: Array<Column<RagRetrieval>> = [
    {
      label: 'Query',
      sortValue: r => r.query ?? '',
      render: r => (
        <div className="min-w-0 max-w-[320px]">
          <div className="truncate font-medium text-fg" title={r.query ?? ''}>
            {r.query ?? <span className="italic text-fg-subtle">Not captured</span>}
          </div>
          {r.chunk_preview && r.chunk_preview !== 'null' && (
            <div className="truncate text-[12px] text-fg-subtle" title={r.chunk_preview}>
              {r.chunk_preview}
            </div>
          )}
        </div>
      ),
    },
    {
      label: 'Store / Model',
      sortValue: r => r.vector_store ?? '',
      render: r => (
        <div className="flex items-center gap-2">
          <BrandLogo hint={r.vector_store ?? r.embedding_model} className="size-3.5" />
          <div className="min-w-0">
            <div className="truncate font-mono text-[12.5px] text-fg">{r.vector_store || 'unknown'}</div>
            {r.embedding_model && (
              <div className="truncate font-mono text-[11px] text-fg-subtle">{r.embedding_model}</div>
            )}
          </div>
        </div>
      ),
    },
    {
      label: 'Chunks',
      align: 'right',
      sortValue: r => chunkCountOf(r),
      render: r => {
        const count = chunkCountOf(r)
        return (
          <span className={cn('font-mono text-[12.5px] tabular-nums', count > 0 ? 'text-fg' : 'text-fg-subtle')}>
            {count}
          </span>
        )
      },
    },
    {
      label: 'Similarity',
      align: 'right',
      sortValue: r => numericScores(r)[0] ?? -1,
      render: r => {
        const scores = numericScores(r)
        if (!scores.length)
          return <span className="font-mono text-[12px] text-fg-subtle">Unavailable</span>
        const top = Math.max(...scores)
        return (
          <div className="inline-flex items-center justify-end gap-2">
            <div className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-fg/75" style={{ width: `${Math.max(4, Math.min(100, Math.round(top * 100)))}%` }} />
            </div>
            <span className="font-mono text-[12px] tabular-nums text-fg-muted">{top.toFixed(2)}</span>
          </div>
        )
      },
    },
    {
      label: 'Used in Answer',
      sortValue: r => (r.used_in_answer ? 1 : 0),
      render: r => {
        const count = chunkCountOf(r)
        if (count === 0 && r.used_in_answer) {
          return (
            <span
              className="inline-flex items-center gap-1.5 font-mono text-[12px] text-warning-text"
              title="Telemetry flagged used_in_answer=true even though 0 document chunks were recorded."
            >
              <AlertTriangle className="size-3.5 shrink-0" />
              Used (0 chunks)
            </span>
          )
        }
        return r.used_in_answer ? (
          <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-success-text">
            <CheckCircle2 className="size-3.5 shrink-0" /> Used
          </span>
        ) : (
          <span className="font-mono text-[12px] text-fg-subtle">No</span>
        )
      },
    },
    {
      label: 'Agent',
      sortValue: r => r.agent_name ?? '',
      render: r => <span className="font-mono text-[12px] text-fg-muted">{r.agent_name ?? '-'}</span>,
    },
    {
      label: 'Recorded',
      align: 'right',
      sortValue: r => r.timestamp,
      render: r => <span className="font-mono text-[12px] text-fg-subtle" title={formatDateTime(r.timestamp)}>{formatRelative(r.timestamp)}</span>,
    },
  ]

  const operationColumns: Array<Column<MemoryOperation>> = [
    {
      label: 'Operation',
      sortValue: r => r.operation,
      render: r => (
        <span className="inline-flex items-center gap-1.5 rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[12px] text-fg">
          {r.operation}
        </span>
      ),
    },
    {
      label: 'Key',
      sortValue: r => r.key ?? '',
      render: r => <span className="font-mono text-[12.5px] font-medium text-fg">{r.key ?? <span className="text-fg-subtle">-</span>}</span>,
    },
    {
      label: 'Store / Type',
      sortValue: r => r.memory_type,
      render: r => <span className="font-mono text-[12px] text-fg-muted">{r.memory_type}</span>,
    },
    {
      label: 'Agent',
      sortValue: r => r.agent_name ?? '',
      render: r => <span className="font-mono text-[12px] text-fg-muted">{r.agent_name ?? '-'}</span>,
    },
    {
      label: 'Preview',
      render: r => (
        <span className="block max-w-[260px] truncate text-[12.5px] text-fg-subtle" title={r.value_preview ?? ''}>
          {r.value_preview ?? '-'}
        </span>
      ),
    },
    {
      label: 'Privacy',
      sortValue: r => (r.redacted ? 1 : 0),
      render: r => r.redacted ? (
        <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-warning-text">
          <Lock className="size-3" /> Redacted
        </span>
      ) : (
        <span className="font-mono text-[11.5px] text-fg-subtle">Plain</span>
      ),
    },
    {
      label: 'Timestamp',
      align: 'right',
      sortValue: r => r.timestamp,
      render: r => <span className="font-mono text-[12px] text-fg-subtle">{formatRelative(r.timestamp)}</span>,
    },
  ]

  const recordColumns: Array<Column<MemoryRecord>> = [
    {
      label: 'Namespace',
      sortValue: r => r.namespace,
      render: r => <span className="rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[11.5px] text-fg-muted">{r.namespace}</span>,
    },
    {
      label: 'Key',
      sortValue: r => r.key,
      render: r => <span className="font-mono text-[12.5px] font-medium text-fg">{r.key}</span>,
    },
    {
      label: 'Agent',
      sortValue: r => r.agent,
      render: r => <span className="font-mono text-[12.5px] text-fg-muted">{r.agent}</span>,
    },
    {
      label: 'Version',
      align: 'right',
      sortValue: r => r.version,
      render: r => <span className="font-mono text-[12px] tabular-nums text-fg">v{r.version}</span>,
    },
    {
      label: 'Value Preview',
      render: r => (
        <span className="block max-w-[300px] truncate font-mono text-[12px] text-fg-subtle">
          {typeof r.value === 'string' ? r.value : JSON.stringify(r.value)}
        </span>
      ),
    },
    {
      label: 'Updated',
      align: 'right',
      sortValue: r => r.updated_at,
      render: r => <span className="font-mono text-[12px] text-fg-subtle">{formatRelative(r.updated_at)}</span>,
    },
  ]

  if (!retrievals.length && !operations.length && !memoryRecords.length) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Memory & RAG" description="Vector retrievals, retrieved chunks, memory operations, and persisted records." />
        <EmptyState
          icon={<Database />}
          title="No memory or retrieval activity yet"
          detail="Document retrievals via RetrievalEngine or OpenTelemetry retrieval spans, and memory reads/writes, appear here."
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Memory & RAG"
        description="Inspect vector retrieval pipelines, chunk similarity scores, and agent memory state mutations."
      />

      {/* Compact telemetry strip */}
      <StatStrip
        items={[
          { label: 'Retrievals', value: formatNumber(retrievals.length) },
          { label: 'Chunks Retrieved', value: formatNumber(metrics.totalChunks) },
          { label: 'Avg Similarity', value: metrics.avgScore !== null ? metrics.avgScore.toFixed(3) : 'Unavailable' },
          {
            label: '0-Chunk Flagged Used',
            value: formatNumber(metrics.emptyUsedCount),
            tone: metrics.emptyUsedCount > 0 ? 'warning' : undefined,
            onClick: metrics.emptyUsedCount > 0 ? () => { setSubTab('retrievals'); setRetrievalFilter(f => f === 'empty_used' ? 'all' : 'empty_used') } : undefined,
          },
          { label: 'Memory Operations', value: formatNumber(operations.length) },
          {
            label: 'Stored Keys',
            value: formatNumber(memoryRecords.length),
            hint: metrics.redactedOps > 0 ? `${metrics.redactedOps} redacted ops` : undefined,
          },
        ]}
      />

      <Tabs
        value={subTab}
        onChange={setSubTab}
        items={[
          { value: 'retrievals', label: 'Retrievals', count: retrievals.length },
          { value: 'operations', label: 'Memory Operations', count: operations.length },
          { value: 'records', label: 'Memory Records', count: memoryRecords.length },
        ]}
      />

      {subTab === 'retrievals' && (
        <div className="flex flex-col gap-5">
          {/* Interactive Retrieval Pipeline Visualization */}
          {pipelineTarget && (
            <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
                <div className="flex items-center gap-2 text-[13px]">
                  <span className="font-semibold text-fg">Retrieval pipeline</span>
                  <span className="text-fg-subtle">·</span>
                  <span className="font-mono text-[12px] text-fg-muted">
                    {pipelineTarget.agent_name ?? 'retriever'} · {formatRelative(pipelineTarget.timestamp)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={safePipelineIndex <= 0}
                    onClick={() => setPipelineIndex(i => Math.max(0, i - 1))}
                    icon={<ChevronLeft className="size-3.5" />}
                    aria-label="Previous retrieval"
                  />
                  <span className="font-mono text-[11.5px] tabular-nums text-fg-subtle">
                    {safePipelineIndex + 1} / {retrievals.length}
                  </span>
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={safePipelineIndex >= retrievals.length - 1}
                    onClick={() => setPipelineIndex(i => Math.min(retrievals.length - 1, i + 1))}
                    icon={<ChevronRight className="size-3.5" />}
                    aria-label="Next retrieval"
                  />
                  <Button size="xs" variant="secondary" onClick={() => setSelectedRetrieval(pipelineTarget)}>
                    Inspect entry
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 p-4 md:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr] md:items-stretch">
                <PipelineNode
                  step="01"
                  title="Query"
                  icon={<Search className="size-3.5 text-fg-muted" />}
                  primary={pipelineTarget.query ?? 'Not captured'}
                  muted={!pipelineTarget.query}
                  secondary={pipelineTarget.agent_name ?? 'Unattributed agent'}
                />
                <PipelineConnector />
                <PipelineNode
                  step="02"
                  title="Vector Store"
                  icon={<BrandLogo hint={pipelineTarget.vector_store ?? pipelineTarget.embedding_model} className="size-3.5" />}
                  primary={pipelineTarget.vector_store || 'Unknown store'}
                  secondary={pipelineTarget.embedding_model ? `embed: ${pipelineTarget.embedding_model}` : 'Embedding model not recorded'}
                />
                <PipelineConnector />
                <PipelineNode
                  step="03"
                  title="Retrieved Context"
                  icon={<FileText className="size-3.5 text-fg-muted" />}
                  primary={`${pipelineChunks.length} ${pipelineChunks.length === 1 ? 'chunk' : 'chunks'}`}
                  muted={pipelineChunks.length === 0}
                  secondary={(() => {
                    const scores = numericScores(pipelineTarget)
                    if (!scores.length)
                      return pipelineChunks.length ? 'Similarity scores unavailable' : 'No documents matched or attached'
                    const min = Math.min(...scores).toFixed(2)
                    const max = Math.max(...scores).toFixed(2)
                    return min === max ? `similarity ${max}` : `similarity ${min} – ${max}`
                  })()}
                />
                <PipelineConnector />
                <PipelineNode
                  step="04"
                  title="Answer Usage"
                  accent={
                    pipelineChunks.length === 0 && pipelineTarget.used_in_answer
                      ? 'warning'
                      : pipelineTarget.used_in_answer
                        ? 'success'
                        : undefined
                  }
                  primary={
                    pipelineChunks.length === 0 && pipelineTarget.used_in_answer
                      ? 'Flagged Used (0 chunks)'
                      : pipelineTarget.used_in_answer
                        ? 'Supplied to Answer'
                        : 'Not Marked Used'
                  }
                  secondary={
                    pipelineTarget.citation_mapping && typeof pipelineTarget.citation_mapping === 'object' && Object.keys(pipelineTarget.citation_mapping as Record<string, unknown>).length > 0
                      ? `${Object.keys(pipelineTarget.citation_mapping as Record<string, unknown>).length} citation links`
                      : pipelineChunks.length === 0 && pipelineTarget.used_in_answer
                        ? 'Upstream span defaulted or omitted chunks'
                        : 'Recorded telemetry flag'
                  }
                />
              </div>

              {pipelineChunks.length === 0 && pipelineTarget.used_in_answer && (
                <div className="flex items-start gap-2.5 border-t border-line bg-surface-2/40 px-5 py-2.5 text-[12.5px] text-fg-muted">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning-text" />
                  <span>
                    This telemetry record is marked <span className="font-mono text-fg">used_in_answer=true</span> despite having <span className="font-mono text-fg">0</span> retrieved chunks. Historical instrumentation omitted chunk payloads or defaulted usage; Faultline preserves the recorded value without synthesizing missing chunks.
                  </span>
                </div>
              )}
            </section>
          )}

          {/* Retrievals list */}
          <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <SearchInput
                  value={retrievalSearch}
                  onChange={setRetrievalSearch}
                  placeholder="Search query, store, chunk preview, trace..."
                  className="w-72 [&_input]:h-8.5 [&_input]:text-[13px]"
                />
                <Select
                  aria-label="Filter retrievals"
                  value={retrievalFilter}
                  onChange={e => setRetrievalFilter(e.target.value as RetrievalFilter)}
                  className="[&_select]:h-8.5 [&_select]:text-[13px]"
                >
                  <option value="all">All retrievals ({retrievals.length})</option>
                  <option value="with_chunks">With retrieved chunks</option>
                  <option value="empty_used">0 chunks marked used ({metrics.emptyUsedCount})</option>
                  <option value="empty">0 chunks total</option>
                </Select>
              </div>
              <span className="font-mono text-[12px] text-fg-subtle">Click a row to inspect chunks & sync pipeline</span>
            </div>

            <DataTable
              rows={filteredRetrievals}
              columns={retrievalColumns}
              onRow={row => {
                const idx = retrievals.findIndex(item => item.retrieval_id === row.retrieval_id)
                if (idx >= 0)
                  setPipelineIndex(idx)
                setSelectedRetrieval(row)
              }}
              rowClassName={row => row.retrieval_id === selectedRetrieval?.retrieval_id ? 'bg-surface-3/65' : ''}
              maxHeight="max-h-[460px]"
              empty="No retrieval records match the current filter."
            />
          </section>
        </div>
      )}

      {subTab === 'operations' && (
        <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <SearchInput
                value={opSearch}
                onChange={setOpSearch}
                placeholder="Search key, agent, value..."
                className="w-64 [&_input]:h-8.5 [&_input]:text-[13px]"
              />
              <Select
                aria-label="Filter by operation"
                value={opFilter}
                onChange={e => setOpFilter(e.target.value)}
                className="[&_select]:h-8.5 [&_select]:text-[13px]"
              >
                <option value="">All operations ({operations.length})</option>
                {opTypes.map(type => <option key={type} value={type}>{type}</option>)}
              </Select>
            </div>
            {(opSearch || opFilter) && (
              <Button size="xs" variant="ghost" onClick={() => { setOpSearch(''); setOpFilter('') }}>
                Clear filters
              </Button>
            )}
          </div>
          <DataTable
            rows={filteredOperations}
            columns={operationColumns}
            onRow={setSelectedOperation}
            maxHeight="max-h-[520px]"
            empty="No memory operations match the filter."
          />
        </section>
      )}

      {subTab === 'records' && (
        <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <SearchInput
                value={recordSearch}
                onChange={setRecordSearch}
                placeholder="Search key, namespace, agent, value..."
                className="w-64 [&_input]:h-8.5 [&_input]:text-[13px]"
              />
              <Select
                aria-label="Filter by namespace"
                value={namespaceFilter}
                onChange={e => setNamespaceFilter(e.target.value)}
                className="[&_select]:h-8.5 [&_select]:text-[13px]"
              >
                <option value="">All namespaces ({namespaces.length})</option>
                {namespaces.map(ns => <option key={ns} value={ns}>{ns}</option>)}
              </Select>
            </div>
            {(recordSearch || namespaceFilter) && (
              <Button size="xs" variant="ghost" onClick={() => { setRecordSearch(''); setNamespaceFilter('') }}>
                Clear filters
              </Button>
            )}
          </div>
          <DataTable
            rows={filteredRecords}
            columns={recordColumns}
            onRow={setSelectedRecord}
            maxHeight="max-h-[520px]"
            empty="No stored memory records match the filter."
          />
        </section>
      )}

      {/* Retrieval Drawer */}
      <Drawer
        open={Boolean(selectedRetrieval)}
        onClose={() => setSelectedRetrieval(null)}
        title="Retrieval entry"
        description={selectedRetrieval ? `${selectedRetrieval.vector_store || 'vector store'} · ${selectedRetrieval.agent_name ?? 'retriever'}` : undefined}
        width="max-w-2xl"
      >
        {selectedRetrieval && (() => {
          const chunks = normalizeChunks(selectedRetrieval)
          const hasSourceMeta = selectedRetrieval.source_metadata != null && typeof selectedRetrieval.source_metadata === 'object' && Object.keys(selectedRetrieval.source_metadata as Record<string, unknown>).length > 0
          const hasCitations = selectedRetrieval.citation_mapping != null && typeof selectedRetrieval.citation_mapping === 'object' && Object.keys(selectedRetrieval.citation_mapping as Record<string, unknown>).length > 0

          return (
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between gap-2 rounded-[8px] border border-line bg-surface-2/40 px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-[12.5px]">
                  <BrandLogo hint={selectedRetrieval.vector_store ?? selectedRetrieval.embedding_model} className="size-4" />
                  <span className="font-mono font-medium text-fg">{selectedRetrieval.vector_store || 'unknown store'}</span>
                  <span className="text-fg-subtle">·</span>
                  <span className="font-mono text-fg-muted">{chunks.length} chunks</span>
                </div>
                <Button size="xs" variant="secondary" icon={<ArrowUpRight className="size-3.5" />} onClick={() => onTrace(selectedRetrieval.trace_id)}>
                  Open trace
                </Button>
              </div>

              <KeyValue
                rows={[
                  ['Retrieval ID', <CopyableId key="rid" value={selectedRetrieval.retrieval_id} full />],
                  ['Trace ID', <CopyableId key="tid" value={selectedRetrieval.trace_id} full />],
                  ['Embedding Model', selectedRetrieval.embedding_model ?? 'Not recorded'],
                  ['Used in Answer', chunks.length === 0 && selectedRetrieval.used_in_answer ? 'Flagged true with 0 attached chunks' : selectedRetrieval.used_in_answer ? 'Yes' : 'No'],
                  ['Timestamp', formatDateTime(selectedRetrieval.timestamp)],
                ]}
              />

              <section className="flex flex-col gap-1.5">
                <h3 className="text-[12px] font-medium uppercase tracking-[0.04em] text-fg-subtle">Query</h3>
                <ContentView value={selectedRetrieval.query} emptyTitle="No query text captured" label="Query" />
              </section>

              <section className="flex flex-col gap-2">
                <h3 className="text-[12px] font-medium uppercase tracking-[0.04em] text-fg-subtle">
                  Retrieved Chunks ({chunks.length})
                </h3>
                {chunks.length === 0 ? (
                  <div className="rounded-[8px] border border-dashed border-line px-4 py-5 text-[13px] text-fg-muted">
                    No chunks or document IDs were captured in this retrieval payload.
                  </div>
                ) : (
                  <div className="divide-y divide-line overflow-hidden rounded-[8px] border border-line bg-surface-2/30">
                    {chunks.map(chunk => (
                      <div key={`${chunk.index}-${chunk.id}`} className="p-3.5">
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="font-mono text-[11px] text-fg-subtle">#{chunk.index}</span>
                            <CopyableId value={chunk.id} className="font-mono text-[12px] text-fg" />
                            {chunk.source && (
                              <span className="truncate font-mono text-[11.5px] text-fg-muted" title={chunk.source}>
                                {chunk.source}
                              </span>
                            )}
                          </div>
                          {chunk.score !== null ? (
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-3">
                                <div className="h-full rounded-full bg-fg/80" style={{ width: `${Math.max(4, Math.min(100, Math.round(chunk.score * 100)))}%` }} />
                              </div>
                              <span className="font-mono text-[11.5px] tabular-nums text-fg-muted">
                                {chunk.score.toFixed(4)}
                              </span>
                            </div>
                          ) : (
                            <span className="font-mono text-[11px] text-fg-subtle">No score</span>
                          )}
                        </div>
                        {chunk.content ? (
                          <pre className="m-0 whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-fg-muted">
                            {chunk.content}
                          </pre>
                        ) : (
                          <span className="text-[12px] italic text-fg-subtle">Chunk content not captured</span>
                        )}
                        {chunk.metadata != null && typeof chunk.metadata === 'object' && Object.keys(chunk.metadata as Record<string, unknown>).length > 0 && (
                          <div className="mt-2">
                            <JsonViewer value={chunk.metadata} label="Chunk metadata" maxHeight="max-h-36" />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {hasSourceMeta && (
                <section className="flex flex-col gap-1.5">
                  <h3 className="text-[12px] font-medium uppercase tracking-[0.04em] text-fg-subtle">Source Metadata</h3>
                  <JsonViewer value={selectedRetrieval.source_metadata} label="Source metadata" maxHeight="max-h-48" />
                </section>
              )}

              {hasCitations && (
                <section className="flex flex-col gap-1.5">
                  <h3 className="text-[12px] font-medium uppercase tracking-[0.04em] text-fg-subtle">Citation Mapping</h3>
                  <JsonViewer value={selectedRetrieval.citation_mapping} label="Citations" maxHeight="max-h-48" />
                </section>
              )}
            </div>
          )
        })()}
      </Drawer>

      {/* Memory Operation Drawer */}
      <Drawer
        open={Boolean(selectedOperation)}
        onClose={() => setSelectedOperation(null)}
        title={selectedOperation ? `Memory ${selectedOperation.operation}` : 'Memory operation'}
        description={selectedOperation?.key ?? selectedOperation?.memory_type}
      >
        {selectedOperation && (
          <div className="flex flex-col gap-5">
            {selectedOperation.trace_id && (
              <div className="flex justify-end">
                <Button size="xs" variant="secondary" icon={<ArrowUpRight className="size-3.5" />} onClick={() => onTrace(selectedOperation.trace_id)}>
                  Open trace
                </Button>
              </div>
            )}
            <KeyValue
              rows={[
                ['Operation ID', <CopyableId key="oid" value={selectedOperation.operation_id} full />],
                ['Trace ID', <CopyableId key="tid" value={selectedOperation.trace_id} full />],
                ['Type', selectedOperation.memory_type],
                ['Key', selectedOperation.key ?? '-'],
                ['Agent', selectedOperation.agent_name ?? '-'],
                ['Version', selectedOperation.version != null ? `v${selectedOperation.version}` : '-'],
                ['Redacted', selectedOperation.redacted ? 'Yes (sensitive value masked)' : 'No'],
                ['Timestamp', formatDateTime(selectedOperation.timestamp)],
              ]}
            />
            <section className="flex flex-col gap-1.5">
              <h3 className="text-[12px] font-medium uppercase tracking-[0.04em] text-fg-subtle">Value</h3>
              <ContentView value={selectedOperation.value ?? selectedOperation.value_preview} emptyTitle="No value recorded" label="Value" />
            </section>
            {selectedOperation.metadata != null && typeof selectedOperation.metadata === 'object' && Object.keys(selectedOperation.metadata as Record<string, unknown>).length > 0 && (
              <section className="flex flex-col gap-1.5">
                <h3 className="text-[12px] font-medium uppercase tracking-[0.04em] text-fg-subtle">Metadata</h3>
                <JsonViewer value={selectedOperation.metadata} label="Operation metadata" maxHeight="max-h-48" />
              </section>
            )}
          </div>
        )}
      </Drawer>

      {/* Stored Memory Record Drawer */}
      <Drawer
        open={Boolean(selectedRecord)}
        onClose={() => setSelectedRecord(null)}
        title={selectedRecord?.key ?? 'Memory record'}
        description={selectedRecord ? `${selectedRecord.namespace} · v${selectedRecord.version}` : undefined}
      >
        {selectedRecord && (
          <div className="flex flex-col gap-5">
            {selectedRecord.trace_id && (
              <div className="flex justify-end">
                <Button size="xs" variant="secondary" icon={<ArrowUpRight className="size-3.5" />} onClick={() => onTrace(selectedRecord.trace_id!)}>
                  Open trace
                </Button>
              </div>
            )}
            <KeyValue
              rows={[
                ['Namespace', selectedRecord.namespace],
                ['Key', selectedRecord.key],
                ['Agent', selectedRecord.agent],
                ['Version', `v${selectedRecord.version}`],
                ['Trace ID', selectedRecord.trace_id ? <CopyableId key="tid" value={selectedRecord.trace_id} full /> : 'Not linked'],
                ['Created', formatDateTime(selectedRecord.created_at)],
                ['Updated', formatDateTime(selectedRecord.updated_at)],
              ]}
            />
            <section className="flex flex-col gap-1.5">
              <h3 className="text-[12px] font-medium uppercase tracking-[0.04em] text-fg-subtle">Stored Value</h3>
              <ContentView value={selectedRecord.value} emptyTitle="Empty value" label="Value" />
            </section>
          </div>
        )}
      </Drawer>
    </div>
  )
}

function PipelineNode({
  step,
  title,
  primary,
  secondary,
  icon,
  muted = false,
  accent,
}: {
  step: string
  title: string
  primary: string
  secondary: string
  icon?: ReactNode
  muted?: boolean
  accent?: 'success' | 'warning'
}) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col justify-between rounded-[8px] border bg-surface-2/40 p-3.5',
        accent === 'warning'
          ? 'border-warning/35'
          : accent === 'success'
            ? 'border-success/25'
            : 'border-line',
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-[0.04em] text-fg-subtle">
        <span className="inline-flex items-center gap-1.5">
          {icon}
          {title}
        </span>
        <span className="font-mono">{step}</span>
      </div>
      <div
        className={cn(
          'truncate text-[13px] font-medium',
          accent === 'warning'
            ? 'text-warning-text'
            : accent === 'success'
              ? 'text-success-text'
              : muted
                ? 'text-fg-subtle'
                : 'text-fg',
        )}
        title={primary}
      >
        {primary}
      </div>
      <div className="mt-1 truncate font-mono text-[11.5px] text-fg-subtle" title={secondary}>
        {secondary}
      </div>
    </div>
  )
}

function PipelineConnector() {
  return (
    <div className="hidden items-center justify-center text-fg-subtle md:flex" aria-hidden="true">
      <ArrowRight className="size-3.5" />
    </div>
  )
}
