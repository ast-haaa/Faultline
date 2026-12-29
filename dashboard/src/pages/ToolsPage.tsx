import { AlertCircle, ArrowUpRight, CheckCircle2, ChevronLeft, ChevronRight, Clock, ShieldAlert, Wrench, XCircle } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ContentView } from '../components/trace/ContentView'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Callout, EmptyState, KeyValue, PageHeader } from '../components/ui/Card'
import { CopyableId, JsonViewer } from '../components/ui/Code'
import { DataTable, type Column } from '../components/ui/DataTable'
import { SearchInput, Select } from '../components/ui/Field'
import { Drawer } from '../components/ui/Overlay'
import { BrandLogo } from '../components/ui/ProviderLogo'
import { StatStrip } from '../components/ui/Stat'
import { Segmented } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { ToolCallRecord, TraceSummary } from '../types'
import { formatDateTime, formatMs, formatNumber, formatPercent, formatRelative, numeric } from '../utils/format'

type OutcomeFilter = 'all' | 'succeeded' | 'failed' | 'running'
type PageSize = 10 | 25 | 50

interface ToolRollup {
  tool_name: string
  tool_type: string
  calls: number
  succeeded: number
  failed: number
  running: number
  avgDurationMs: number | null
  highRisk: number
}

function isCompleted(status: string): boolean {
  const value = status.toLowerCase()
  return value === 'succeeded' || value === 'success' || value === 'completed'
}

function isFailed(status: string): boolean {
  const value = status.toLowerCase()
  return value === 'failed' || value === 'error' || value === 'denied' || value === 'halted'
}

function isRunning(status: string): boolean {
  return status.toLowerCase() === 'running'
}

function hasLogsPayload(call: ToolCallRecord): boolean {
  if (call.stdout || call.stderr)
    return true
  if (Array.isArray(call.sandbox_logs) && call.sandbox_logs.length > 0)
    return true
  if (call.sandbox_logs && typeof call.sandbox_logs === 'object' && Object.keys(call.sandbox_logs as Record<string, unknown>).length > 0)
    return true
  return false
}

export function ToolsPage({
  toolCalls,
  traces = [],
  onTrace,
}: {
  toolCalls: ToolCallRecord[]
  traces?: TraceSummary[]
  onTrace: (traceId: string) => void
}) {
  const [search, setSearch] = useState('')
  const [toolFilter, setToolFilter] = useState('')
  const [agentFilter, setAgentFilter] = useState('')
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all')
  const [pageSize, setPageSize] = useState<PageSize>(25)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<ToolCallRecord | null>(null)

  const tracesById = useMemo(() => {
    const map = new Map<string, TraceSummary>()
    for (const trace of traces)
      map.set(trace.trace_id, trace)
    return map
  }, [traces])

  const stats = useMemo(() => {
    let succeeded = 0
    let failed = 0
    let running = 0
    let retries = 0
    let highRisk = 0
    const durations: number[] = []
    for (const call of toolCalls) {
      if (isFailed(call.status))
        failed += 1
      else if (isRunning(call.status))
        running += 1
      else
        succeeded += 1
      retries += numeric(call.retry_count)
      if ((call.risk_level ?? '').toLowerCase() === 'high')
        highRisk += 1
      if (call.duration_ms !== null && call.duration_ms !== undefined && Number.isFinite(Number(call.duration_ms)))
        durations.push(Number(call.duration_ms))
    }
    const avgDuration = durations.length ? durations.reduce((sum, v) => sum + v, 0) / durations.length : null
    const completedTotal = succeeded + failed
    const successRate = completedTotal > 0 ? succeeded / completedTotal : 0
    return { total: toolCalls.length, succeeded, failed, running, retries, highRisk, avgDuration, successRate }
  }, [toolCalls])

  const rollups = useMemo<ToolRollup[]>(() => {
    const map = new Map<string, { type: string; calls: number; succeeded: number; failed: number; running: number; durations: number[]; highRisk: number }>()
    for (const call of toolCalls) {
      const key = call.tool_name || 'unknown'
      const cur = map.get(key) ?? { type: call.tool_type || 'function', calls: 0, succeeded: 0, failed: 0, running: 0, durations: [], highRisk: 0 }
      cur.calls += 1
      if (isFailed(call.status))
        cur.failed += 1
      else if (isRunning(call.status))
        cur.running += 1
      else
        cur.succeeded += 1
      if ((call.risk_level ?? '').toLowerCase() === 'high')
        cur.highRisk += 1
      if (call.duration_ms !== null && call.duration_ms !== undefined)
        cur.durations.push(Number(call.duration_ms))
      map.set(key, cur)
    }
    return [...map.entries()]
      .map(([tool_name, entry]) => ({
        tool_name,
        tool_type: entry.type,
        calls: entry.calls,
        succeeded: entry.succeeded,
        failed: entry.failed,
        running: entry.running,
        highRisk: entry.highRisk,
        avgDurationMs: entry.durations.length ? entry.durations.reduce((s, d) => s + d, 0) / entry.durations.length : null,
      }))
      .sort((a, b) => b.calls - a.calls)
  }, [toolCalls])

  const maxToolCalls = useMemo(() => Math.max(1, ...rollups.map(r => r.calls)), [rollups])

  const toolOptions = useMemo(() => {
    const names = [...new Set(toolCalls.map(c => c.tool_name).filter(Boolean))].sort()
    return names
  }, [toolCalls])

  const agentOptions = useMemo(() => {
    const names = [...new Set(toolCalls.map(c => c.agent_name).filter((n): n is string => Boolean(n)))].sort()
    return names
  }, [toolCalls])

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase()
    return toolCalls.filter(call => {
      if (toolFilter && call.tool_name !== toolFilter)
        return false
      if (agentFilter && (call.agent_name ?? '') !== agentFilter)
        return false
      if (outcomeFilter === 'succeeded' && !isCompleted(call.status))
        return false
      if (outcomeFilter === 'failed' && !isFailed(call.status))
        return false
      if (outcomeFilter === 'running' && !isRunning(call.status))
        return false
      if (!q)
        return true
      const hay = `${call.tool_name} ${call.tool_type} ${call.agent_name ?? ''} ${call.tool_call_id} ${call.trace_id} ${call.error_type ?? ''} ${call.error_message ?? ''}`.toLowerCase()
      return hay.includes(q)
    })
  }, [toolCalls, search, toolFilter, agentFilter, outcomeFilter])

  useEffect(() => {
    setPage(1)
  }, [search, toolFilter, agentFilter, outcomeFilter, pageSize])

  const totalPages = Math.max(1, Math.ceil(filteredCalls.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedCalls = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filteredCalls.slice(start, start + pageSize)
  }, [filteredCalls, safePage, pageSize])

  const filtersActive = Boolean(search || toolFilter || agentFilter || outcomeFilter !== 'all')

  const rollupColumns: Array<Column<ToolRollup>> = [
    {
      label: 'Tool',
      sortValue: r => r.tool_name,
      render: r => (
        <div className="flex items-center gap-2">
          <BrandLogo hint={r.tool_type === 'mcp' ? 'mcp' : r.tool_name} className="size-3.5" />
          <span className="font-mono text-[13px] font-medium text-fg">{r.tool_name}</span>
          {r.tool_name === toolFilter && (
            <span className="rounded border border-line-strong bg-surface-3 px-1.5 py-0.5 text-[10.5px] font-medium text-fg">
              Filtered
            </span>
          )}
        </div>
      ),
    },
    {
      label: 'Type',
      sortValue: r => r.tool_type,
      render: r => <span className="font-mono text-[12px] text-fg-subtle">{r.tool_type}</span>,
    },
    {
      label: 'Volume',
      sortValue: r => r.calls,
      render: r => (
        <div className="flex items-center gap-3">
          <span className="w-10 font-mono text-[12.5px] tabular-nums text-fg">{formatNumber(r.calls)}</span>
          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-surface-3">
            <div
              className="h-full rounded-full bg-fg/75 transition-[width] duration-300"
              style={{ width: `${Math.max(4, Math.round((r.calls / maxToolCalls) * 100))}%` }}
            />
          </div>
        </div>
      ),
    },
    {
      label: 'Succeeded',
      align: 'right',
      sortValue: r => r.succeeded,
      render: r => <span className="font-mono text-[12.5px] tabular-nums text-success-text">{formatNumber(r.succeeded)}</span>,
    },
    {
      label: 'Failed',
      align: 'right',
      sortValue: r => r.failed,
      render: r => (
        <span className={cn('font-mono text-[12.5px] tabular-nums', r.failed > 0 ? 'text-danger-text' : 'text-fg-subtle')}>
          {formatNumber(r.failed)}
        </span>
      ),
    },
    {
      label: 'Running',
      align: 'right',
      sortValue: r => r.running,
      render: r => (
        <span className={cn('font-mono text-[12.5px] tabular-nums', r.running > 0 ? 'text-fg-muted' : 'text-fg-subtle')}>
          {formatNumber(r.running)}
        </span>
      ),
    },
    {
      label: 'Avg Duration',
      align: 'right',
      sortValue: r => r.avgDurationMs ?? -1,
      render: r => (
        <span className="font-mono text-[12.5px] tabular-nums text-fg-muted">
          {r.avgDurationMs !== null ? formatMs(r.avgDurationMs) : 'Unavailable'}
        </span>
      ),
    },
  ]

  const callColumns: Array<Column<ToolCallRecord>> = [
    {
      label: 'Tool',
      sortValue: r => r.tool_name,
      render: r => (
        <div className="flex min-w-0 items-center gap-2">
          <BrandLogo hint={r.tool_type === 'mcp' ? 'mcp' : r.tool_name} className="size-3.5" />
          <span className="truncate font-mono text-[13px] font-medium text-fg">{r.tool_name}</span>
          <span className="shrink-0 font-mono text-[11px] text-fg-subtle">{r.tool_type}</span>
        </div>
      ),
    },
    {
      label: 'Outcome',
      sortValue: r => r.status,
      render: r => {
        if (isFailed(r.status)) {
          return (
            <div className="flex flex-col">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-danger-text">
                <XCircle className="size-3.5 shrink-0" />
                {r.error_type || 'Failed'}
              </span>
              {r.error_message && (
                <span className="max-w-[200px] truncate text-[11.5px] text-fg-subtle" title={r.error_message}>
                  {r.error_message}
                </span>
              )}
            </div>
          )
        }
        if (isRunning(r.status)) {
          return (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-fg-muted" title="No completion span or end timestamp was recorded.">
              <Clock className="size-3.5 shrink-0 text-fg-subtle" />
              Running
            </span>
          )
        }
        return (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-success-text">
            <CheckCircle2 className="size-3.5 shrink-0" />
            Succeeded
          </span>
        )
      },
    },
    {
      label: 'Agent',
      sortValue: r => r.agent_name ?? '',
      render: r => <span className="font-mono text-[12.5px] text-fg-muted">{r.agent_name ?? '-'}</span>,
    },
    {
      label: 'Risk',
      sortValue: r => r.risk_level ?? '',
      render: r => {
        const risk = (r.risk_level ?? 'low').toLowerCase()
        if (risk === 'high') {
          return (
            <span className="inline-flex items-center gap-1 font-mono text-[12px] font-medium text-danger-text">
              <ShieldAlert className="size-3.5" /> high
            </span>
          )
        }
        if (risk === 'medium' || risk === 'sensitive')
          return <span className="font-mono text-[12px] text-warning-text">{risk}</span>
        return <span className="font-mono text-[12px] text-fg-subtle">{risk}</span>
      },
    },
    {
      label: 'Duration',
      align: 'right',
      sortValue: r => r.duration_ms ?? -1,
      render: r => (
        <span className="font-mono text-[12.5px] tabular-nums text-fg-muted">
          {r.duration_ms !== null && r.duration_ms !== undefined
            ? formatMs(r.duration_ms)
            : isRunning(r.status) ? 'No end record' : 'Unavailable'}
        </span>
      ),
    },
    {
      label: 'Retries',
      align: 'right',
      sortValue: r => r.retry_count,
      render: r => (
        <span className={cn('font-mono text-[12.5px] tabular-nums', r.retry_count > 0 ? 'text-warning-text' : 'text-fg-subtle')}>
          {r.retry_count}
        </span>
      ),
    },
    {
      label: 'Started',
      align: 'right',
      sortValue: r => r.started_at,
      render: r => (
        <span className="font-mono text-[12px] text-fg-subtle" title={formatDateTime(r.started_at)}>
          {formatRelative(r.started_at)}
        </span>
      ),
    },
  ]

  if (!toolCalls.length) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Tools" description="Tool invocations, arguments, outputs, and unresolved spans." />
        <EmptyState
          icon={<Wrench />}
          title="No tool calls recorded yet"
          detail="Tool calls executed inside Faultline workflows or exported via OpenTelemetry execute_tool spans appear here."
        />
      </div>
    )
  }

  const parentTrace = selected ? tracesById.get(selected.trace_id) : undefined

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Tools"
        description={`${formatNumber(toolCalls.length)} tool executions across ${formatNumber(rollups.length)} registered ${rollups.length === 1 ? 'tool' : 'tools'}.`}
      />

      {/* Compact structured metrics strip */}
      <StatStrip
        items={[
          { label: 'Total Calls', value: formatNumber(stats.total) },
          {
            label: 'Completion Rate',
            value: stats.succeeded + stats.failed > 0 ? formatPercent(stats.successRate) : 'Unavailable',
            tone: stats.succeeded + stats.failed > 0 && stats.successRate >= 0.9 ? 'success' : undefined,
          },
          {
            label: 'Failed Calls',
            value: formatNumber(stats.failed),
            tone: stats.failed > 0 ? 'danger' : undefined,
            onClick: stats.failed > 0 ? () => setOutcomeFilter(current => current === 'failed' ? 'all' : 'failed') : undefined,
          },
          {
            label: 'Running (No End)',
            value: formatNumber(stats.running),
            tone: stats.running > 0 ? 'warning' : undefined,
            hint: stats.running > 0 ? 'Unclosed spans' : undefined,
            onClick: stats.running > 0 ? () => setOutcomeFilter(current => current === 'running' ? 'all' : 'running') : undefined,
          },
          {
            label: 'Avg Duration',
            value: stats.avgDuration !== null ? formatMs(stats.avgDuration) : 'Unavailable',
          },
          {
            label: stats.highRisk > 0 ? 'High Risk' : 'Retries',
            value: formatNumber(stats.highRisk > 0 ? stats.highRisk : stats.retries),
            tone: stats.highRisk > 0 ? 'danger' : stats.retries > 0 ? 'warning' : undefined,
          },
        ]}
      />

      {/* Usage by tool */}
      <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
          <div>
            <h2 className="text-[14.5px] font-semibold text-fg">Usage by tool</h2>
            <p className="text-[12px] text-fg-subtle">Click a tool row to filter Recent Calls below.</p>
          </div>
          {toolFilter && (
            <Button size="xs" variant="ghost" onClick={() => setToolFilter('')}>
              Clear tool filter ({toolFilter})
            </Button>
          )}
        </div>
        <DataTable
          rows={rollups}
          columns={rollupColumns}
          onRow={row => setToolFilter(current => current === row.tool_name ? '' : row.tool_name)}
          rowClassName={row => row.tool_name === toolFilter ? 'bg-surface-3/70' : ''}
          maxHeight="max-h-[300px]"
        />
      </section>

      {/* Honest explanation for unresolved Running spans */}
      {stats.running > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-line bg-surface-2/50 px-4 py-2.5 text-[12.5px] text-fg-muted">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning-text" />
            <span>
              <strong className="font-medium text-fg">{formatNumber(stats.running)} historical call{stats.running === 1 ? '' : 's'} remain marked Running</strong>
              {' '}because telemetry recorded a start event (<span className="font-mono text-[11.5px]">tool.started</span> or open OTLP span) with no matching completion timestamp. Faultline preserves this unresolved state instead of fabricating completion.
            </span>
          </div>
          {outcomeFilter !== 'running' && (
            <Button size="xs" variant="secondary" onClick={() => setOutcomeFilter('running')}>
              Inspect running
            </Button>
          )}
        </div>
      )}

      {/* Recent calls with filters, sticky headers & pagination */}
      <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="mr-1 text-[14.5px] font-semibold text-fg">Recent calls</h2>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search tool, agent, error, trace..."
              className="w-64 [&_input]:h-8.5 [&_input]:text-[13px]"
            />
            <Select
              aria-label="Filter by tool"
              value={toolFilter}
              onChange={e => setToolFilter(e.target.value)}
              className="[&_select]:h-8.5 [&_select]:text-[13px]"
            >
              <option value="">All tools ({toolOptions.length})</option>
              {toolOptions.map(name => <option key={name} value={name}>{name}</option>)}
            </Select>
            <Select
              aria-label="Filter by agent"
              value={agentFilter}
              onChange={e => setAgentFilter(e.target.value)}
              className="[&_select]:h-8.5 [&_select]:text-[13px]"
            >
              <option value="">All agents ({agentOptions.length})</option>
              {agentOptions.map(name => <option key={name} value={name}>{name}</option>)}
            </Select>
            <Segmented
              value={outcomeFilter}
              onChange={setOutcomeFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'succeeded', label: 'Succeeded' },
                { value: 'failed', label: 'Failed' },
                { value: 'running', label: 'Running' },
              ]}
            />
          </div>

          {filtersActive && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setSearch('')
                setToolFilter('')
                setAgentFilter('')
                setOutcomeFilter('all')
              }}
            >
              Clear filters
            </Button>
          )}
        </div>

        <DataTable
          rows={paginatedCalls}
          columns={callColumns}
          onRow={setSelected}
          rowClassName={row => row.tool_call_id === selected?.tool_call_id ? 'bg-surface-3/65' : isFailed(row.status) ? 'border-l-2 border-l-danger' : ''}
          maxHeight="max-h-[520px]"
          empty="No tool calls match the current filters."
        />

        {/* Pagination bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface-2/30 px-5 py-2.5 text-[12.5px] text-fg-muted">
          <div className="flex items-center gap-3">
            <span className="font-mono tabular-nums">
              Showing {filteredCalls.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredCalls.length)} of {formatNumber(filteredCalls.length)}
            </span>
            <label className="inline-flex items-center gap-1.5 text-[12px] text-fg-subtle">
              <span>Rows</span>
              <Select
                aria-label="Rows per page"
                value={String(pageSize)}
                onChange={e => setPageSize(Number(e.target.value) as PageSize)}
                className="[&_select]:h-7.5 [&_select]:pr-7 [&_select]:pl-2.5 [&_select]:text-[12px]"
              >
                <option value="10">10</option>
                <option value="25">25</option>
                <option value="50">50</option>
              </Select>
            </label>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="xs"
              variant="secondary"
              disabled={safePage <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              icon={<ChevronLeft className="size-3.5" />}
            >
              Prev
            </Button>
            <span className="px-2 font-mono text-[12px] tabular-nums">
              {safePage} / {totalPages}
            </span>
            <Button
              size="xs"
              variant="secondary"
              disabled={safePage >= totalPages}
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              icon={<ChevronRight className="size-3.5" />}
            >
              Next
            </Button>
          </div>
        </div>
      </section>

      {/* Right-side inspector drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={
          selected ? (
            <span className="inline-flex items-center gap-2 font-mono">
              <BrandLogo hint={selected.tool_type === 'mcp' ? 'mcp' : selected.tool_name} className="size-4" />
              {selected.tool_name}
            </span>
          ) : 'Tool call'
        }
        description={selected ? `${selected.tool_type} · ${selected.agent_name ?? 'unattributed agent'}` : undefined}
        width="max-w-2xl"
      >
        {selected && (
          <div className="flex flex-col gap-5">
            {/* Top actions & trace navigation */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-line bg-surface-2/40 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {isFailed(selected.status) ? (
                  <Badge tone="danger">{selected.error_type || 'failed'}</Badge>
                ) : isRunning(selected.status) ? (
                  <Badge tone="warning">running · no end record</Badge>
                ) : (
                  <Badge tone="success">succeeded</Badge>
                )}
                {(selected.risk_level ?? '').toLowerCase() === 'high' && <Badge tone="danger">high risk</Badge>}
                {(selected.risk_level ?? '').toLowerCase() === 'medium' && <Badge tone="warning">medium risk</Badge>}
                {selected.approval_status && selected.approval_status !== 'not_required' && (
                  <Badge tone={selected.approval_status === 'approved' ? 'success' : selected.approval_status === 'rejected' ? 'danger' : 'warning'}>
                    approval: {selected.approval_status}
                  </Badge>
                )}
              </div>
              <Button size="xs" variant="secondary" icon={<ArrowUpRight className="size-3.5" />} onClick={() => onTrace(selected.trace_id)}>
                Open trace
              </Button>
            </div>

            {isRunning(selected.status) && (
              <Callout tone="warning" title="No completion event recorded">
                {parentTrace && !isRunning(parentTrace.status)
                  ? `The parent trace ("${parentTrace.workflow_name ?? parentTrace.name}") ended as "${parentTrace.status}", but this tool span has no ended_at timestamp or matching tool.finished/tool.failed event.`
                  : 'This tool call was recorded without an ended_at timestamp or completion event, so duration cannot be computed.'}
              </Callout>
            )}

            <KeyValue
              rows={[
                ['Tool Call ID', <CopyableId key="tc" value={selected.tool_call_id} full />],
                ['Trace ID', <CopyableId key="tr" value={selected.trace_id} full />],
                ['Span ID', <CopyableId key="sp" value={selected.span_id} full />],
                ['Agent', selected.agent_name ?? '-'],
                ['Permission', selected.permission_level ?? 'Not specified'],
                ['Started', formatDateTime(selected.started_at)],
                ['Ended', selected.ended_at ? formatDateTime(selected.ended_at) : 'No end timestamp recorded'],
                ['Duration', selected.duration_ms !== null && selected.duration_ms !== undefined ? formatMs(selected.duration_ms) : 'Unavailable'],
                ['Retries', String(selected.retry_count)],
              ]}
            />

            {(selected.error_type || selected.error_message) && (
              <section className="rounded-[8px] border border-line border-l-2 border-l-danger bg-surface-2/40 p-3.5">
                <div className="mb-1 text-[12px] font-medium uppercase tracking-wide text-danger-text">
                  {selected.error_type ?? 'Error'}
                </div>
                <pre className="m-0 whitespace-pre-wrap break-words font-mono text-[12.5px] leading-relaxed text-danger-text">
                  {selected.error_message ?? 'Execution failed without an error message.'}
                </pre>
              </section>
            )}

            <DrawerSection title="Arguments">
              <ContentView value={selected.input} emptyTitle="No recorded arguments" label="Payload" />
            </DrawerSection>

            <DrawerSection title="Output">
              <ContentView
                value={selected.output}
                emptyTitle={isRunning(selected.status) ? 'No output captured (unclosed span)' : 'No output captured'}
                label="Payload"
              />
            </DrawerSection>

            {hasLogsPayload(selected) && (
              <DrawerSection title="Logs">
                <div className="space-y-3">
                  {selected.stdout && (
                    <div>
                      <div className="mb-1 font-mono text-[11px] uppercase text-fg-subtle">stdout</div>
                      <ContentView value={selected.stdout} />
                    </div>
                  )}
                  {selected.stderr && (
                    <div>
                      <div className="mb-1 font-mono text-[11px] uppercase text-danger-text">stderr</div>
                      <ContentView value={selected.stderr} />
                    </div>
                  )}
                  {selected.sandbox_logs != null && Array.isArray(selected.sandbox_logs) && selected.sandbox_logs.length > 0 && (
                    <div>
                      <div className="mb-1 font-mono text-[11px] uppercase text-fg-subtle">sandbox logs</div>
                      <JsonViewer value={selected.sandbox_logs} label="Sandbox logs" maxHeight="max-h-56" />
                    </div>
                  )}
                </div>
              </DrawerSection>
            )}

            {selected.mcp_metadata != null && typeof selected.mcp_metadata === 'object' && Object.keys(selected.mcp_metadata as Record<string, unknown>).length > 0 && (
              <DrawerSection title="MCP Metadata">
                <JsonViewer value={selected.mcp_metadata} label="MCP metadata" maxHeight="max-h-56" />
              </DrawerSection>
            )}

            {selected.side_effects != null && Array.isArray(selected.side_effects) && selected.side_effects.length > 0 && (
              <DrawerSection title="Side Effects">
                <JsonViewer value={selected.side_effects} label="Side effects" maxHeight="max-h-56" />
              </DrawerSection>
            )}
          </div>
        )}
      </Drawer>
    </div>
  )
}

function DrawerSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[12px] font-medium uppercase tracking-[0.04em] text-fg-subtle">{title}</h3>
      {children}
    </section>
  )
}
