import {
  AlertOctagon,
  ChevronDown,
  Download,
  Filter,
  SlidersHorizontal,
  Waypoints,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { Badge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, EmptyState, Skeleton } from '../components/ui/Card'
import { axisProps, ChartTooltip } from '../components/ui/Chart'
import { CopyableId } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { Input, SearchInput, Select } from '../components/ui/Field'
import { Segmented } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { ModelUsage, ProviderHealth, TraceSummary, WorkflowSummary } from '../types'
import {
  formatCompact,
  formatMoney,
  formatMs,
  formatNumber,
  formatRelative,
  numeric,
} from '../utils/format'
import { buildSeries, TIME_RANGES, traceDuration, type TimeRange } from '../utils/traces'

export interface TraceFilters {
  q?: string
  status?: string
  workflow?: string
  provider?: string
  model?: string
  agent?: string
  tool?: string
  error_type?: string
  session_id?: string
}

const STATUS_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'failed', label: 'Errors' },
  { value: 'succeeded', label: 'Success' },
  { value: 'running', label: 'Running' },
]

export function TracesPage({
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
}: {
  loading: boolean
  traces: TraceSummary[]
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  filters: TraceFilters
  onFilters: (filters: TraceFilters) => void
  workflows: WorkflowSummary[]
  providers: ProviderHealth[]
  models: ModelUsage[]
  range: TimeRange
  onOpen: (traceId: string) => void
}) {
  const [search, setSearch] = useState(filters.q ?? '')
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false)
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null)

  const set = (patch: TraceFilters) => {
    const next = { ...filters, ...patch }
    for (const key of Object.keys(next) as Array<keyof TraceFilters>) {
      if (!next[key])
        delete next[key]
    }
    onFilters(next)
  }

  // Search debounce
  useEffect(() => {
    if ((filters.q ?? '') === search)
      return
    const timer = window.setTimeout(() => set({ q: search }), 300)
    return () => window.clearTimeout(timer)
  })

  const series = useMemo(() => buildSeries(traces, range), [traces, range])
  const maxDuration = Math.max(...traces.map(traceDuration), 1)
  const errors = traces.filter(trace => trace.status === 'failed').length
  const activeKeys = (['workflow', 'provider', 'model', 'agent', 'tool', 'error_type', 'session_id'] as const).filter(
    key => filters[key],
  )
  const rangeTitle = TIME_RANGES.find(item => item.value === range)?.title ?? ''
  const modelOptions = [...new Set(models.map(model => model.model))]

  return (
    <div className="flex flex-col gap-4 animate-fade-in">
      {/* Top Header Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-fg-subtle">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-fg text-sm tracking-tight">Execution Traces</span>
          <span>·</span>
          <span>{formatNumber(traces.length)}{hasMore ? '+' : ''} runs</span>
          {errors > 0 && (
            <>
              <span>·</span>
              <span className="font-medium text-danger-text">{formatNumber(errors)} failed</span>
            </>
          )}
          <span>·</span>
          <span>{rangeTitle.toLowerCase()}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="xs"
            variant="ghost"
            icon={<Download className="size-3.5" />}
            disabled={traces.length === 0}
            onClick={() => downloadCsv(traces)}
            title="Export shown traces as CSV"
          >
            Export CSV
          </Button>
        </div>
      </div>

      {/* Main Execution Container */}
      <div className="rounded-xl border border-line/60 bg-surface/30 overflow-hidden">
        {/* Streamlined Filter Toolbar */}
        <div className="flex flex-col gap-2.5 p-3 border-b border-line/60 bg-surface/40">
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Input */}
            <SearchInput
              className="w-full sm:w-64 h-8 text-xs"
              value={search}
              onChange={setSearch}
              onSubmit={() => set({ q: search })}
              placeholder="Search traces, workflows, errors..."
            />

            {/* Status Segmented */}
            <Segmented
              size="sm"
              value={filters.status ?? ''}
              onChange={value => set({ status: value })}
              options={STATUS_OPTIONS}
            />

            {/* Quick Workflow filter */}
            <Select
              aria-label="Workflow"
              className="w-36 sm:w-40 text-xs hidden md:inline-flex"
              value={filters.workflow ?? ''}
              onChange={event => set({ workflow: event.target.value })}
            >
              <option value="">All workflows</option>
              {workflows.map(wf => (
                <option key={wf.workflow_id} value={wf.workflow_name}>
                  {wf.workflow_name}
                </option>
              ))}
            </Select>

            {/* Advanced Filters Button */}
            <Button
              size="sm"
              variant={activeKeys.length > 0 || filterDrawerOpen ? 'secondary' : 'ghost'}
              icon={<SlidersHorizontal className="size-3.5" strokeWidth={1.5} />}
              onClick={() => setFilterDrawerOpen(v => !v)}
              className="text-xs ml-auto"
            >
              Filters
              {activeKeys.length > 0 && (
                <span className="ml-1 rounded-full bg-fg px-1.5 py-0.2 text-[10px] font-mono text-canvas">
                  {activeKeys.length}
                </span>
              )}
              <ChevronDown
                className={cn('size-3 ml-0.5 transition-transform duration-150', filterDrawerOpen && 'rotate-180')}
              />
            </Button>

            {/* Clear Filters */}
            {(activeKeys.length > 0 || filters.status || filters.q) && (
              <Button
                size="sm"
                variant="ghost"
                icon={<X className="size-3" />}
                onClick={() => {
                  setSearch('')
                  onFilters({})
                }}
                className="text-xs text-fg-subtle hover:text-fg"
              >
                Reset
              </Button>
            )}
          </div>

          {/* Contextual Expandable Filter Drawer */}
          {filterDrawerOpen && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-line/40 animate-fade-in text-xs">
              <div>
                <label className="block text-[11px] font-medium text-fg-subtle mb-1">Model</label>
                <Select
                  aria-label="Model"
                  className="w-full text-xs"
                  value={filters.model ?? ''}
                  onChange={event => set({ model: event.target.value })}
                >
                  <option value="">All models</option>
                  {modelOptions.map(m => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-fg-subtle mb-1">Provider</label>
                <Select
                  aria-label="Provider"
                  className="w-full text-xs"
                  value={filters.provider ?? ''}
                  onChange={event => set({ provider: event.target.value })}
                >
                  <option value="">All providers</option>
                  {providers
                    .filter(p => p.calls > 0)
                    .map(p => (
                      <option key={p.provider} value={p.provider}>
                        {p.display_name}
                      </option>
                    ))}
                </Select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-fg-subtle mb-1">Agent</label>
                <FilterInput
                  label="Agent"
                  placeholder="Filter by agent..."
                  value={filters.agent ?? ''}
                  onCommit={value => set({ agent: value })}
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-fg-subtle mb-1">Tool</label>
                <FilterInput
                  label="Tool"
                  placeholder="Filter by tool..."
                  value={filters.tool ?? ''}
                  onCommit={value => set({ tool: value })}
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-fg-subtle mb-1">Error Type</label>
                <FilterInput
                  label="Error type"
                  placeholder="e.g. rate_limit, context_overflow"
                  value={filters.error_type ?? ''}
                  onCommit={value => set({ error_type: value })}
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-fg-subtle mb-1">Session ID</label>
                <FilterInput
                  label="Session"
                  placeholder="e.g. chat-104"
                  value={filters.session_id ?? ''}
                  onCommit={value => set({ session_id: value })}
                />
              </div>
            </div>
          )}

          {/* Active Filter Pills */}
          {activeKeys.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {activeKeys.map(key => (
                <button
                  key={key}
                  className="inline-flex h-5.5 items-center gap-1 rounded border border-line bg-surface-2/60 px-2 text-[11px] text-fg-muted hover:border-line-strong hover:text-fg transition-colors"
                  onClick={() => set({ [key]: '' })}
                  title={`Remove ${key} filter`}
                >
                  <span className="text-fg-subtle">{key.replace('_', ' ')}:</span>
                  <span className="font-medium text-fg">{filters[key]}</span>
                  <X className="size-2.5 ml-0.5 text-fg-subtle" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Compact Spark Timeline (if traces exist) */}
        {traces.length > 0 && (
          <div className="h-12 border-b border-line/40 px-3 pt-1 bg-surface-2/20">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} barCategoryGap={1} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
                <XAxis dataKey="label" {...axisProps} height={14} tickMargin={2} interval="preserveStartEnd" minTickGap={60} />
                <Tooltip cursor={{ fill: 'rgba(255, 255, 255, 0.05)' }} content={<ChartTooltip />} />
                <Bar dataKey="ok" name="Success" stackId="a" fill="#F5F5F5" maxBarSize={18} />
                <Bar dataKey="errors" name="Failed" stackId="a" fill="#EF4444" radius={[2, 2, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Execution Table */}
        {loading ? (
          <div className="flex flex-col gap-2 p-4">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-9 w-full" />
            ))}
          </div>
        ) : (
          <DataTable
            rows={traces}
            rowKey={row => row.trace_id}
            onRow={row => onOpen(row.trace_id)}
            minWidth={840}
            empty={
              activeKeys.length > 0 || filters.status || filters.q ? (
                <div className="py-12 text-center">
                  <Waypoints className="mx-auto size-6 text-fg-subtle/50 mb-2" strokeWidth={1.5} />
                  <p className="text-xs font-medium text-fg">No traces match the applied filters</p>
                  <p className="text-[11px] text-fg-subtle mt-0.5">Try widening your search terms or clearing filters.</p>
                  <Button
                    size="xs"
                    variant="ghost"
                    className="mt-3 text-xs"
                    onClick={() => {
                      setSearch('')
                      onFilters({})
                    }}
                  >
                    Reset all filters
                  </Button>
                </div>
              ) : (
                <div className="py-12 text-center">
                  <Waypoints className="mx-auto size-6 text-fg-subtle/50 mb-2" strokeWidth={1.5} />
                  <p className="text-xs font-medium text-fg">No traces in {rangeTitle.toLowerCase()}</p>
                  <p className="text-[11px] text-fg-subtle mt-0.5">
                    Connect an agent via Python SDK, TypeScript SDK, or OpenTelemetry to start tracing.
                  </p>
                </div>
              )
            }
            rowClassName={row =>
              cn(
                'group hover:bg-surface-2/40 cursor-pointer transition-colors',
                row.status === 'failed' && 'shadow-[inset_2px_0_0_#EF4444]',
              )
            }
            columns={[
              {
                label: 'Execution',
                sortValue: row => row.workflow_name ?? row.name,
                render: row => (
                  <div className="flex min-w-0 items-center gap-3 py-1">
                    <StatusDot status={row.status} pulse={row.status === 'running'} />
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium text-[13px] text-fg group-hover:text-white">
                          {row.workflow_name ?? row.name}
                        </span>
                        {row.session_id && (
                          <span className="rounded bg-surface-3 px-1 py-0.2 font-mono text-[10px] text-fg-subtle">
                            session
                          </span>
                        )}
                        {row.is_demo && <Badge outline>demo</Badge>}
                      </div>
                      <div className="flex min-w-0 items-center gap-2 text-xs">
                        <CopyableId value={row.trace_id} />
                        {row.error_message && (
                          <span className="max-w-sm truncate text-danger-text text-[11px]">
                            {row.error_type ? `${row.error_type}: ` : ''}{row.error_message}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ),
              },
              ...(traces.some(trace => trace.model)
                ? [
                    {
                      label: 'Model',
                      sortValue: (row: TraceSummary) => row.model ?? '',
                      render: (row: TraceSummary) =>
                        row.model ? (
                          <div className="flex flex-col text-xs">
                            <span className="text-fg font-medium">{row.model}</span>
                            <span className="text-[10.5px] text-fg-subtle">{row.provider}</span>
                          </div>
                        ) : (
                          <span className="text-fg-subtle">-</span>
                        ),
                    },
                  ]
                : []),
              {
                label: 'Spans',
                align: 'right',
                sortValue: row => numeric(row.span_count),
                render: row => (
                  <span className="font-mono text-xs text-fg-muted">{formatNumber(row.span_count)}</span>
                ),
              },
              {
                label: 'Tokens',
                align: 'right',
                sortValue: row => numeric(row.total_tokens),
                render: row => (
                  <span className="font-mono text-xs text-fg-muted">
                    {numeric(row.total_tokens) ? formatCompact(row.total_tokens) : '-'}
                  </span>
                ),
              },
              {
                label: 'Cost',
                align: 'right',
                sortValue: row => numeric(row.estimated_cost),
                render: row => (
                  <span className="font-mono text-xs text-fg-muted">
                    {numeric(row.estimated_cost) ? formatMoney(row.estimated_cost) : '-'}
                  </span>
                ),
              },
              {
                label: 'Duration',
                align: 'right',
                width: '160px',
                sortValue: row => traceDuration(row),
                render: row => (
                  <div className="flex items-center justify-end gap-2 text-xs">
                    <span className="hidden h-1 w-16 overflow-hidden rounded-full bg-surface-3 md:block">
                      <span
                        className={cn('block h-full rounded-full', row.status === 'failed' ? 'bg-danger' : 'bg-fg')}
                        style={{ width: `${Math.max((traceDuration(row) / maxDuration) * 100, 3)}%` }}
                      />
                    </span>
                    <span className="tabular font-mono text-xs w-14 text-right text-fg">
                      {formatMs(traceDuration(row))}
                    </span>
                  </div>
                ),
              },
              {
                label: 'Started',
                align: 'right',
                sortValue: row => Date.parse(row.started_at),
                render: row => (
                  <span
                    className="whitespace-nowrap text-xs text-fg-subtle"
                    title={new Date(row.started_at).toLocaleString()}
                  >
                    {formatRelative(row.started_at)}
                  </span>
                ),
              },
            ]}
          />
        )}

        {hasMore && !loading && (
          <div className="flex items-center justify-between gap-3 border-t border-line/60 px-4 py-2 text-xs text-fg-subtle bg-surface/30">
            <span>Showing the latest {formatNumber(traces.length)} traces.</span>
            <Button size="xs" variant="secondary" disabled={loadingMore} onClick={onLoadMore}>
              {loadingMore ? 'Loading...' : 'Load older traces'}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

const CSV_COLUMNS: Array<[string, (trace: TraceSummary) => unknown]> = [
  ['trace_id', trace => trace.trace_id],
  ['name', trace => trace.workflow_name ?? trace.name],
  ['status', trace => trace.status],
  ['started_at', trace => trace.started_at],
  ['duration_ms', trace => traceDuration(trace)],
  ['spans', trace => trace.span_count],
  ['total_tokens', trace => trace.total_tokens],
  ['estimated_cost_usd', trace => trace.estimated_cost],
  ['error_type', trace => trace.error_type],
  ['error_message', trace => trace.error_message],
  ['session_id', trace => trace.session_id],
  ['user_id', trace => trace.user_id],
  ['source', trace => trace.source],
  ['environment', trace => trace.environment],
]

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

function downloadCsv(traces: TraceSummary[]) {
  const lines = [
    CSV_COLUMNS.map(([name]) => name).join(','),
    ...traces.map(trace => CSV_COLUMNS.map(([, get]) => csvCell(get(trace))).join(',')),
  ]
  const url = URL.createObjectURL(new Blob([`${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `faultline-traces-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

function FilterInput({
  label,
  placeholder,
  value,
  onCommit,
}: {
  label: string
  placeholder: string
  value: string
  onCommit: (value: string) => void
}) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  useEffect(() => {
    if (text === value)
      return
    const timer = window.setTimeout(() => onCommit(text.trim()), 400)
    return () => window.clearTimeout(timer)
  }, [text, value, onCommit])
  return (
    <Input
      aria-label={label}
      placeholder={placeholder}
      className="h-8 text-xs"
      value={text}
      onChange={event => setText(event.target.value)}
    />
  )
}


