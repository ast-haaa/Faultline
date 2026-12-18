import {
  ChevronDown,
  Download,
  SlidersHorizontal,
  Waypoints,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts'
import { Badge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, PageHeader, Skeleton } from '../components/ui/Card'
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

  const set = useCallback((patch: TraceFilters) => {
    const next = { ...filters, ...patch }
    for (const key of Object.keys(next) as Array<keyof TraceFilters>) {
      if (!next[key])
        delete next[key]
    }
    onFilters(next)
  }, [filters, onFilters])

  useEffect(() => {
    setSearch(filters.q ?? '')
  }, [filters.q])

  // Search debounce
  useEffect(() => {
    if ((filters.q ?? '') === search)
      return
    const timer = window.setTimeout(() => set({ q: search }), 300)
    return () => window.clearTimeout(timer)
  }, [search, filters.q, set])

  const series = useMemo(() => buildSeries(traces, range), [traces, range])
  const maxDuration = Math.max(...traces.map(traceDuration), 1)
  const errors = traces.filter(trace => trace.status === 'failed').length
  const activeKeys = (['workflow', 'provider', 'model', 'agent', 'tool', 'error_type', 'session_id'] as const).filter(
    key => filters[key],
  )
  const rangeTitle = TIME_RANGES.find(item => item.value === range)?.title ?? ''
  const modelOptions = [...new Set(models.map(model => model.model))]

  return (
    <div className="flex flex-col gap-5 animate-fade-in">
      <PageHeader
        title="Execution Traces"
        badge={errors > 0 ? <Badge tone="danger">{formatNumber(errors)} failed</Badge> : undefined}
        description={`${formatNumber(traces.length)}${hasMore ? '+' : ''} recorded agent executions across ${rangeTitle.toLowerCase()}. Click any execution row to inspect spans and payloads.`}
        actions={(
          <Button
            size="sm"
            variant="secondary"
            icon={<Download />}
            disabled={traces.length === 0}
            onClick={() => downloadCsv(traces)}
            title="Export visible traces as CSV"
          >
            Export CSV
          </Button>
        )}
      />

      <Card flush>
        {/* Filter Toolbar */}
        <div className="flex flex-col gap-3 border-b border-line bg-surface-2/35 p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <SearchInput
              className="w-full sm:w-72"
              value={search}
              onChange={setSearch}
              onSubmit={() => set({ q: search })}
              placeholder="Search traces, workflows, errors..."
            />

            <Segmented
              size="sm"
              value={filters.status ?? ''}
              onChange={value => set({ status: value })}
              options={STATUS_OPTIONS}
            />

            <Select
              aria-label="Workflow"
              className="hidden w-44 text-[13.5px] md:inline-flex"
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

            <div className="ml-auto flex items-center gap-2">
              {(activeKeys.length > 0 || filters.status || filters.q) && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<X />}
                  onClick={() => {
                    setSearch('')
                    onFilters({})
                  }}
                >
                  Reset
                </Button>
              )}

              <Button
                size="sm"
                variant={activeKeys.length > 0 || filterDrawerOpen ? 'secondary' : 'ghost'}
                icon={<SlidersHorizontal strokeWidth={1.6} />}
                onClick={() => setFilterDrawerOpen(v => !v)}
              >
                <span>Filters</span>
                {activeKeys.length > 0 && (
                  <span className="ml-1 rounded-full bg-accent px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent-fg">
                    {activeKeys.length}
                  </span>
                )}
                <ChevronDown
                  className={cn('size-3.5 transition-transform duration-150', filterDrawerOpen && 'rotate-180')}
                />
              </Button>
            </div>
          </div>

          {/* Contextual Advanced Filters */}
          {filterDrawerOpen && (
            <div className="animate-fade-in grid grid-cols-1 gap-3 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-fg-muted">Model</label>
                <Select
                  aria-label="Model"
                  className="w-full"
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
                <label className="mb-1.5 block text-[12px] font-medium text-fg-muted">Provider</label>
                <Select
                  aria-label="Provider"
                  className="w-full"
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
                <label className="mb-1.5 block text-[12px] font-medium text-fg-muted">Agent</label>
                <FilterInput
                  label="Agent"
                  placeholder="Filter by agent..."
                  value={filters.agent ?? ''}
                  onCommit={value => set({ agent: value })}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-fg-muted">Tool</label>
                <FilterInput
                  label="Tool"
                  placeholder="Filter by tool..."
                  value={filters.tool ?? ''}
                  onCommit={value => set({ tool: value })}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-fg-muted">Error Type</label>
                <FilterInput
                  label="Error type"
                  placeholder="e.g. rate_limit"
                  value={filters.error_type ?? ''}
                  onCommit={value => set({ error_type: value })}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-fg-muted">Session ID</label>
                <FilterInput
                  label="Session"
                  placeholder="e.g. chat-104"
                  value={filters.session_id ?? ''}
                  onCommit={value => set({ session_id: value })}
                />
              </div>
            </div>
          )}

          {activeKeys.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {activeKeys.map(key => (
                <button
                  key={key}
                  type="button"
                  className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-[12px] text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
                  onClick={() => set({ [key]: '' })}
                  title={`Remove ${key} filter`}
                >
                  <span className="text-fg-subtle">{key.replace('_', ' ')}:</span>
                  <span className="font-medium text-fg">{filters[key]}</span>
                  <X className="size-3 text-fg-subtle" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Mini Activity Spark Timeline */}
        {traces.length > 0 && (
          <div className="h-14 border-b border-line bg-surface-2/20 px-4 pt-1.5">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} barCategoryGap={2} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
                <XAxis dataKey="label" {...axisProps} fontSize={11} height={16} tickMargin={2} interval="preserveStartEnd" minTickGap={60} />
                <Tooltip cursor={{ fill: 'var(--surface-2)' }} content={<ChartTooltip />} />
                <Bar dataKey="ok" name="Success" stackId="a" fill="var(--chart-1)" maxBarSize={20} />
                <Bar dataKey="errors" name="Failed" stackId="a" fill="var(--danger)" radius={[2, 2, 0, 0]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Execution Table */}
        {loading ? (
          <div className="flex flex-col gap-2.5 p-5">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : (
          <DataTable
            rows={traces}
            rowKey={row => row.trace_id}
            onRow={row => onOpen(row.trace_id)}
            minWidth={860}
            empty={
              activeKeys.length > 0 || filters.status || filters.q ? (
                <div className="px-6 py-14 text-center">
                  <Waypoints className="mx-auto mb-3 size-7 text-fg-subtle" strokeWidth={1.6} />
                  <p className="text-[16px] font-semibold text-fg">No traces match your filters</p>
                  <p className="mt-1 text-[14px] text-fg-muted">Try adjusting your search query or resetting active filters.</p>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="mt-4"
                    onClick={() => {
                      setSearch('')
                      onFilters({})
                    }}
                  >
                    Reset filters
                  </Button>
                </div>
              ) : (
                <div className="px-6 py-14 text-center">
                  <Waypoints className="mx-auto mb-3 size-7 text-fg-subtle" strokeWidth={1.6} />
                  <p className="text-[16px] font-semibold text-fg">No traces in {rangeTitle.toLowerCase()}</p>
                  <p className="mt-1 text-[14px] text-fg-muted">
                    Instrument your agent via Python SDK, TypeScript SDK, or OpenTelemetry to record execution traces.
                  </p>
                </div>
              )
            }
            rowClassName={row =>
              cn(
                row.status === 'failed' && 'shadow-[inset_3px_0_0_var(--danger)] bg-danger-soft/5',
              )
            }
            columns={[
              {
                label: 'Execution',
                sortValue: row => row.workflow_name ?? row.name,
                render: row => (
                  <div className="flex min-w-0 items-center gap-3 py-0.5">
                    <StatusDot status={row.status} pulse={row.status === 'running'} />
                    <div className="min-w-0">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-[14px] font-medium text-fg">
                          {row.workflow_name ?? row.name}
                        </span>
                        {row.session_id && <Badge outline>session</Badge>}
                        {row.is_demo && <Badge tone="warning">demo</Badge>}
                      </div>
                      <div className="mt-0.5 flex min-w-0 items-center gap-2.5 text-[12.5px]">
                        <CopyableId value={row.trace_id} />
                        {row.error_message && (
                          <span className="max-w-sm truncate text-danger-text">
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
                          <div className="flex flex-col">
                            <span className="text-[13.5px] font-medium text-fg">{row.model}</span>
                            {row.provider && <span className="text-[12px] text-fg-subtle">{row.provider}</span>}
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
                  <span className="font-mono text-[13px] text-fg-muted">{formatNumber(row.span_count)}</span>
                ),
              },
              {
                label: 'Tokens',
                align: 'right',
                sortValue: row => numeric(row.total_tokens),
                render: row => (
                  <span className="font-mono text-[13px] text-fg-muted">
                    {numeric(row.total_tokens) ? formatCompact(row.total_tokens) : '-'}
                  </span>
                ),
              },
              {
                label: 'Cost',
                align: 'right',
                sortValue: row => numeric(row.estimated_cost),
                render: row => (
                  <span className="font-mono text-[13.5px] font-medium text-fg">
                    {numeric(row.estimated_cost) ? formatMoney(row.estimated_cost) : '-'}
                  </span>
                ),
              },
              {
                label: 'Duration',
                align: 'right',
                width: '180px',
                sortValue: row => traceDuration(row),
                render: row => (
                  <div className="flex items-center justify-end gap-2.5">
                    <span className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-surface-3 md:block">
                      <span
                        className={cn('block h-full rounded-full transition-all', row.status === 'failed' ? 'bg-danger' : 'bg-fg')}
                        style={{ width: `${Math.max((traceDuration(row) / maxDuration) * 100, 3)}%` }}
                      />
                    </span>
                    <span className="tabular w-16 text-right font-mono text-[13px] text-fg">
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
                    className="whitespace-nowrap text-[13px] text-fg-muted"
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
          <div className="flex items-center justify-between gap-3 border-t border-line bg-surface-2/30 px-5 py-3 text-[13px] text-fg-muted">
            <span>Showing the latest {formatNumber(traces.length)} traces.</span>
            <Button size="sm" variant="secondary" disabled={loadingMore} onClick={onLoadMore}>
              {loadingMore ? 'Loading...' : 'Load older traces'}
            </Button>
          </div>
        )}
      </Card>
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
      value={text}
      onChange={event => setText(event.target.value)}
    />
  )
}
