import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cpu,
  Layers,
  RefreshCw,
  Server,
  Wrench,
  XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { listAgentMessages, listAgentRuns } from '../api'
import { Button } from '../components/ui/Button'
import { Callout, EmptyState, KeyValue, PageHeader, Skeleton } from '../components/ui/Card'
import { axisProps, ChartTooltip, gridProps } from '../components/ui/Chart'
import { CopyableId, JsonViewer } from '../components/ui/Code'
import { DataTable, type Column } from '../components/ui/DataTable'
import { SearchInput, Select } from '../components/ui/Field'
import { BrandLogo } from '../components/ui/ProviderLogo'
import { StatStrip } from '../components/ui/Stat'
import { Segmented, Tabs } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { AgentSummary, ModelCallRecord, SpanRecord, ToolCallRecord, TraceSummary } from '../types'
import {
  formatCompact,
  formatDateTime,
  formatMoney,
  formatMs,
  formatNumber,
  formatPercent,
  formatRelative,
  formatTime,
  numeric,
} from '../utils/format'

type HealthState = 'active' | 'healthy' | 'warning' | 'failed' | 'idle'
type StatusFilter = 'all' | 'active' | 'healthy' | 'attention' | 'idle'
type SortKey = 'last_activity' | 'executions' | 'failures' | 'latency' | 'name'
type SortDir = 'desc' | 'asc'
type DetailTab = 'history' | 'failures' | 'resources' | 'sessions'
type TrendMetric = 'latency' | 'tokens'

interface NormalizedAgent {
  raw: AgentSummary
  executions: number
  failedExecutions: number
  runningExecutions: number
  successRate: number | null
  failureRate: number | null
  avgLatencyMs: number | null
  models: string[]
  providers: string[]
  framework: string | null
  lastActivityAt: string | null
  health: HealthState
}

function getFailureCount(agent: AgentSummary): number {
  if (agent.failed_executions !== undefined)
    return agent.failed_executions
  return agent.failures ?? 0
}

function getExecutionCount(agent: AgentSummary): number {
  if (agent.executions !== undefined && agent.executions > 0)
    return agent.executions
  if (agent.model_calls > 0)
    return agent.model_calls
  return agent.tool_calls ?? agent.tools_available ?? 0
}

function normalizeAgent(agent: AgentSummary): NormalizedAgent {
  const executions = getExecutionCount(agent)
  const failedExecutions = getFailureCount(agent)
  const runningExecutions = agent.running_executions ?? (agent.status === 'running' ? 1 : 0)
  const completedCount = Math.max(0, executions - runningExecutions)
  const hasTelemetry = executions > 0 || agent.model_calls > 0 || (agent.tool_calls ?? agent.tools_available ?? 0) > 0
  const successRate = hasTelemetry && completedCount > 0 ? agent.success_rate : null
  const failureRate = hasTelemetry && completedCount > 0 ? agent.failure_rate : null
  const avgLatencyMs = agent.avg_latency_ms > 0 ? agent.avg_latency_ms : null

  const models = agent.models && agent.models.length > 0
    ? agent.models
    : (agent.model && agent.model !== 'unknown' ? [agent.model] : [])
  const providers = agent.providers && agent.providers.length > 0
    ? agent.providers
    : (agent.provider && agent.provider !== 'unknown' ? [agent.provider] : [])

  const toolFailures = agent.tool_failures ?? 0
  const modelFailures = agent.model_failures ?? agent.failures ?? 0
  const anyFailure = failedExecutions > 0 || toolFailures > 0 || modelFailures > 0

  let health: HealthState
  if (agent.status === 'running' || runningExecutions > 0) {
    health = 'active'
  }
  else if (agent.status === 'failed' || (successRate !== null && successRate < 0.7)) {
    health = 'failed'
  }
  else if (anyFailure || (successRate !== null && successRate < 0.95)) {
    health = 'warning'
  }
  else if (!hasTelemetry) {
    health = 'idle'
  }
  else {
    health = 'healthy'
  }

  return {
    raw: agent,
    executions,
    failedExecutions,
    runningExecutions,
    successRate,
    failureRate,
    avgLatencyMs,
    models,
    providers,
    framework: agent.framework ?? null,
    lastActivityAt: agent.last_execution_at ?? agent.updated_at ?? null,
    health,
  }
}

function HealthLabel({ health }: { health: HealthState }) {
  switch (health) {
    case 'active':
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-success-text">
          <Activity className="size-3.5 shrink-0" />
          Active
        </span>
      )
    case 'healthy':
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-success-text">
          <CheckCircle2 className="size-3.5 shrink-0" />
          Healthy
        </span>
      )
    case 'warning':
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-warning-text">
          <AlertTriangle className="size-3.5 shrink-0" />
          Warning
        </span>
      )
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-danger-text">
          <XCircle className="size-3.5 shrink-0" />
          Failed
        </span>
      )
    case 'idle':
      return (
        <span className="inline-flex items-center gap-1.5 text-[12.5px] text-fg-subtle">
          <Clock className="size-3.5 shrink-0" />
          Idle
        </span>
      )
  }
}

function readAgentParam(): string {
  if (typeof window === 'undefined')
    return ''
  return new URLSearchParams(window.location.search).get('agent') ?? ''
}

function writeAgentParam(agentId: string) {
  if (typeof window === 'undefined')
    return
  const url = new URL(window.location.href)
  if (agentId)
    url.searchParams.set('agent', agentId)
  else
    url.searchParams.delete('agent')
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
}

export function AgentsPage({
  agents,
  traces,
  modelCalls,
  toolCalls,
  onTrace,
  onOpenSession,
}: {
  agents: AgentSummary[]
  traces: TraceSummary[]
  modelCalls: ModelCallRecord[]
  toolCalls: ToolCallRecord[]
  onTrace: (traceId: string) => void
  onOpenSession?: (sessionId: string) => void
}) {
  const [selectedAgentId, setSelectedAgentId] = useState<string>(readAgentParam)
  const [search, setSearch] = useState('')
  const [frameworkFilter, setFrameworkFilter] = useState('')
  const [providerFilter, setProviderFilter] = useState('')
  const [modelFilter, setModelFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('last_activity')
  const [sortDir, setSortDir] = useState<SortDir>('desc')

  const normalized = useMemo(() => agents.map(normalizeAgent), [agents])

  const selectedEntry = useMemo(
    () => (selectedAgentId ? normalized.find(a => a.raw.agent_id === selectedAgentId) ?? null : null),
    [normalized, selectedAgentId],
  )

  const openAgent = useCallback((agentId: string) => {
    setSelectedAgentId(agentId)
    writeAgentParam(agentId)
  }, [])

  const closeAgent = useCallback(() => {
    setSelectedAgentId('')
    writeAgentParam('')
  }, [])

  const overviewStats = useMemo(() => {
    let activeCount = 0
    let failedExecutions = 0
    const latencies: number[] = []
    for (const item of normalized) {
      if (item.health === 'active')
        activeCount += 1
      failedExecutions += item.failedExecutions
      if (item.avgLatencyMs !== null)
        latencies.push(item.avgLatencyMs)
    }
    const avgLatency = latencies.length > 0 ? latencies.reduce((s, n) => s + n, 0) / latencies.length : null
    return {
      total: normalized.length,
      activeCount,
      failedExecutions,
      avgLatency,
    }
  }, [normalized])

  const filterOptions = useMemo(() => {
    const frameworks = new Set<string>()
    const providers = new Set<string>()
    const models = new Set<string>()
    for (const item of normalized) {
      if (item.framework)
        frameworks.add(item.framework)
      for (const p of item.providers)
        providers.add(p)
      for (const m of item.models)
        models.add(m)
    }
    return {
      frameworks: [...frameworks].sort(),
      providers: [...providers].sort(),
      models: [...models].sort(),
    }
  }, [normalized])

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matches = normalized.filter(item => {
      if (frameworkFilter && (item.framework ?? '') !== frameworkFilter)
        return false
      if (providerFilter && !item.providers.includes(providerFilter))
        return false
      if (modelFilter && !item.models.includes(modelFilter))
        return false
      if (statusFilter === 'active' && item.health !== 'active')
        return false
      if (statusFilter === 'healthy' && item.health !== 'healthy' && item.health !== 'active')
        return false
      if (statusFilter === 'attention' && item.health !== 'failed' && item.health !== 'warning')
        return false
      if (statusFilter === 'idle' && item.health !== 'idle')
        return false
      if (!q)
        return true
      const hay = `${item.raw.agent_name} ${item.raw.agent_id} ${item.raw.role ?? ''} ${(item.raw.services ?? []).join(' ')} ${item.models.join(' ')}`.toLowerCase()
      return hay.includes(q)
    })

    const dir = sortDir === 'asc' ? 1 : -1
    return [...matches].sort((a, b) => {
      switch (sortKey) {
        case 'name':
          return dir * a.raw.agent_name.localeCompare(b.raw.agent_name)
        case 'executions':
          return dir * (a.executions - b.executions)
        case 'failures':
          return dir * (a.failedExecutions - b.failedExecutions)
        case 'latency':
          return dir * ((a.avgLatencyMs ?? -1) - (b.avgLatencyMs ?? -1))
        case 'last_activity':
        default: {
          const ta = Date.parse(a.lastActivityAt ?? '') || 0
          const tb = Date.parse(b.lastActivityAt ?? '') || 0
          return dir * (ta - tb)
        }
      }
    })
  }, [normalized, search, frameworkFilter, providerFilter, modelFilter, statusFilter, sortKey, sortDir])

  const filtersActive = Boolean(search || frameworkFilter || providerFilter || modelFilter || statusFilter !== 'all')

  const toggleSort = (key: SortKey) => {
    if (sortKey === key)
      setSortDir(d => (d === 'desc' ? 'asc' : 'desc'))
    else {
      setSortKey(key)
      setSortDir(key === 'name' ? 'asc' : 'desc')
    }
  }

  if (selectedEntry) {
    return (
      <AgentDetailView
        entry={selectedEntry}
        traces={traces}
        modelCalls={modelCalls}
        toolCalls={toolCalls}
        onBack={closeAgent}
        onTrace={onTrace}
        onOpenSession={onOpenSession}
      />
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Agents"
        description={`${formatNumber(agents.length)} registered ${agents.length === 1 ? 'agent' : 'agents'} · Execution reliability, latency, and resource consumption from recorded telemetry.`}
      />

      {/* Compact summary metrics strip */}
      <StatStrip
        items={[
          { label: 'Total Agents', value: formatNumber(overviewStats.total) },
          {
            label: 'Active Agents',
            value: formatNumber(overviewStats.activeCount),
            tone: overviewStats.activeCount > 0 ? 'success' : undefined,
            hint: overviewStats.activeCount > 0 ? 'Running now' : 'None executing',
            onClick: overviewStats.activeCount > 0 ? () => setStatusFilter(s => (s === 'active' ? 'all' : 'active')) : undefined,
          },
          {
            label: 'Failed Executions',
            value: formatNumber(overviewStats.failedExecutions),
            tone: overviewStats.failedExecutions > 0 ? 'danger' : undefined,
            onClick: overviewStats.failedExecutions > 0 ? () => setStatusFilter(s => (s === 'attention' ? 'all' : 'attention')) : undefined,
          },
          {
            label: 'Average Latency',
            value: overviewStats.avgLatency !== null ? formatMs(overviewStats.avgLatency) : 'Unavailable',
          },
        ]}
      />

      {agents.length === 0 ? (
        <EmptyState
          icon={<Bot />}
          title="No agents recorded yet"
          detail="Agents appear automatically when spans include gen_ai.agent.name or when Faultline SDK workflows execute."
        />
      ) : (
        <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
          {/* Search, facet filters, and sort toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Search agent name or ID..."
                className="w-60 [&_input]:h-8.5 [&_input]:text-[13px]"
              />
              <Select
                aria-label="Filter by framework"
                value={frameworkFilter}
                onChange={e => setFrameworkFilter(e.target.value)}
                className="[&_select]:h-8.5 [&_select]:text-[13px]"
              >
                <option value="">All frameworks ({filterOptions.frameworks.length})</option>
                {filterOptions.frameworks.map(fw => <option key={fw} value={fw}>{fw}</option>)}
              </Select>
              <Select
                aria-label="Filter by provider"
                value={providerFilter}
                onChange={e => setProviderFilter(e.target.value)}
                className="[&_select]:h-8.5 [&_select]:text-[13px]"
              >
                <option value="">All providers ({filterOptions.providers.length})</option>
                {filterOptions.providers.map(p => <option key={p} value={p}>{p}</option>)}
              </Select>
              <Select
                aria-label="Filter by model"
                value={modelFilter}
                onChange={e => setModelFilter(e.target.value)}
                className="[&_select]:h-8.5 [&_select]:text-[13px]"
              >
                <option value="">All models ({filterOptions.models.length})</option>
                {filterOptions.models.map(m => <option key={m} value={m}>{m}</option>)}
              </Select>
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as StatusFilter)}
                className="[&_select]:h-8.5 [&_select]:text-[13px]"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="healthy">Healthy</option>
                <option value="attention">Needs attention</option>
                <option value="idle">Idle</option>
              </Select>
            </div>

            <div className="flex items-center gap-2">
              {filtersActive && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setSearch('')
                    setFrameworkFilter('')
                    setProviderFilter('')
                    setModelFilter('')
                    setStatusFilter('all')
                  }}
                >
                  Clear filters
                </Button>
              )}
              <Select
                aria-label="Sort agents"
                value={sortKey}
                onChange={e => setSortKey(e.target.value as SortKey)}
                className="[&_select]:h-8.5 [&_select]:text-[13px]"
              >
                <option value="last_activity">Sort: Last activity</option>
                <option value="executions">Sort: Executions</option>
                <option value="failures">Sort: Failures</option>
                <option value="latency">Sort: Latency</option>
                <option value="name">Sort: Name</option>
              </Select>
              <Button
                size="icon-sm"
                variant="secondary"
                aria-label={`Sort direction: ${sortDir === 'desc' ? 'descending' : 'ascending'}`}
                title={sortDir === 'desc' ? 'Descending (click to reverse)' : 'Ascending (click to reverse)'}
                onClick={() => setSortDir(d => (d === 'desc' ? 'asc' : 'desc'))}
                icon={sortDir === 'desc' ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" />}
              />
            </div>
          </div>

          {/* Agent inventory table */}
          {filteredAndSorted.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
              <p className="text-[14px] font-medium text-fg">No agents match your filters</p>
              <p className="text-[12.5px] text-fg-muted">Adjust search criteria or clear active filters to inspect all recorded agents.</p>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  setSearch('')
                  setFrameworkFilter('')
                  setProviderFilter('')
                  setModelFilter('')
                  setStatusFilter('all')
                }}
              >
                Reset filters
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] border-collapse text-left text-[13.5px]">
                <thead className="sticky top-0 z-10 bg-surface-2/40">
                  <tr className="border-b border-line text-[11.5px] font-medium uppercase tracking-[0.04em] text-fg-subtle">
                    <SortableTh label="Agent" active={sortKey === 'name'} dir={sortDir} onClick={() => toggleSort('name')} />
                    <th className="h-10 px-4 whitespace-nowrap">Framework</th>
                    <th className="h-10 px-4 whitespace-nowrap">Model & Provider</th>
                    <SortableTh label="Executions" align="right" active={sortKey === 'executions'} dir={sortDir} onClick={() => toggleSort('executions')} />
                    <SortableTh label="Success / Fail" align="right" active={sortKey === 'failures'} dir={sortDir} onClick={() => toggleSort('failures')} />
                    <SortableTh label="Avg Latency" align="right" active={sortKey === 'latency'} dir={sortDir} onClick={() => toggleSort('latency')} />
                    <th className="h-10 px-4 text-right whitespace-nowrap">Tokens & Cost</th>
                    <SortableTh label="Last Execution" align="right" active={sortKey === 'last_activity'} dir={sortDir} onClick={() => toggleSort('last_activity')} />
                    <th className="h-10 px-4 whitespace-nowrap">Health</th>
                    <th className="h-10 w-8 pr-4" aria-label="Open" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredAndSorted.map(item => {
                    const { raw } = item
                    const primaryModel = item.models[0] ?? null
                    const primaryProvider = item.providers[0] ?? primaryModel
                    const extraModels = Math.max(0, item.models.length - 1)
                    return (
                      <tr
                        key={raw.agent_id}
                        tabIndex={0}
                        onClick={() => openAgent(raw.agent_id)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            openAgent(raw.agent_id)
                          }
                        }}
                        className={cn(
                          'group cursor-pointer transition-colors hover:bg-surface-2/60 focus-visible:bg-surface-2/60 focus-visible:outline-none',
                          item.health === 'failed' && 'border-l-2 border-l-danger',
                        )}
                      >
                        <td className="px-4 py-3 align-middle">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-fg">{raw.agent_name}</div>
                            <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-fg-subtle">
                              <span className="truncate font-mono">{raw.agent_id}</span>
                              {raw.role && raw.role !== raw.agent_name && (
                                <>
                                  <span>·</span>
                                  <span className="truncate font-sans">{raw.role}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          {item.framework ? (
                            <span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-fg-muted">
                              <BrandLogo hint={item.framework} className="size-3.5" />
                              {item.framework}
                            </span>
                          ) : (
                            <span className="text-[12px] text-fg-subtle">Unavailable</span>
                          )}
                        </td>
                        <td className="px-4 py-3 align-middle">
                          {primaryModel || primaryProvider ? (
                            <div className="flex items-center gap-2">
                              <BrandLogo hint={primaryProvider ?? primaryModel} className="size-3.5" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 font-mono text-[12.5px] text-fg">
                                  <span className="truncate">{primaryModel ?? primaryProvider}</span>
                                  {extraModels > 0 && (
                                    <span className="rounded border border-line bg-surface-2 px-1 py-0.5 text-[10.5px] text-fg-muted">
                                      +{extraModels}
                                    </span>
                                  )}
                                </div>
                                {primaryProvider && primaryModel && primaryProvider !== primaryModel && (
                                  <div className="truncate font-mono text-[11px] text-fg-subtle">{primaryProvider}</div>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[12px] text-fg-subtle">No model recorded</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono tabular-nums">
                          <div className="text-[13px] font-medium text-fg">{formatNumber(item.executions)}</div>
                          <div className="text-[11px] text-fg-subtle">
                            {formatNumber(raw.model_calls)} llm · {formatNumber(raw.tool_calls ?? raw.tools_available)} tools
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono tabular-nums">
                          {item.successRate !== null ? (
                            <div className="inline-flex flex-col items-end gap-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    'text-[12.5px] font-medium',
                                    item.health === 'failed'
                                      ? 'text-danger-text'
                                      : item.health === 'warning'
                                        ? 'text-warning-text'
                                        : 'text-fg',
                                  )}
                                >
                                  {formatPercent(item.successRate)}
                                </span>
                                <div className="h-1.5 w-14 overflow-hidden rounded-full bg-surface-3">
                                  <div
                                    className={cn(
                                      'h-full rounded-full transition-[width] duration-300',
                                      item.health === 'failed'
                                        ? 'bg-danger'
                                        : item.health === 'warning'
                                          ? 'bg-warning'
                                          : 'bg-fg/80',
                                    )}
                                    style={{ width: `${Math.max(4, Math.round(item.successRate * 100))}%` }}
                                  />
                                </div>
                              </div>
                              <div className={cn('text-[11px]', item.failedExecutions > 0 ? 'text-danger-text' : 'text-fg-subtle')}>
                                {item.failedExecutions > 0
                                  ? `${formatNumber(item.failedExecutions)} failed (${formatPercent(item.failureRate ?? 0)})`
                                  : '0% failed'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[12px] text-fg-subtle">Unavailable</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono tabular-nums text-[12.5px] text-fg-muted">
                          {item.avgLatencyMs !== null ? formatMs(item.avgLatencyMs) : <span className="text-fg-subtle">Unavailable</span>}
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono tabular-nums">
                          <div className="text-[12.5px] text-fg">{formatCompact(raw.total_tokens)} tok</div>
                          <div className="text-[11px] text-fg-subtle">
                            {numeric(raw.total_cost) > 0 ? formatMoney(raw.total_cost) : 'No cost'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono text-[12px] text-fg-subtle" title={formatDateTime(item.lastActivityAt)}>
                          {formatRelative(item.lastActivityAt)}
                        </td>
                        <td className="px-4 py-3 align-middle whitespace-nowrap">
                          <HealthLabel health={item.health} />
                        </td>
                        <td className="pr-4 text-right align-middle">
                          <ChevronRight className="inline size-4 text-fg-subtle opacity-40 transition-opacity group-hover:opacity-100" />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

function SortableTh({
  label,
  align = 'left',
  active,
  dir,
  onClick,
}: {
  label: string
  align?: 'left' | 'right'
  active: boolean
  dir: SortDir
  onClick: () => void
}) {
  return (
    <th className={cn('h-10 px-4 whitespace-nowrap', align === 'right' && 'text-right')}>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          'inline-flex cursor-pointer items-center gap-1 font-medium uppercase tracking-[0.04em] transition-colors hover:text-fg',
          active ? 'text-fg' : 'text-fg-subtle',
          align === 'right' && 'flex-row-reverse',
        )}
      >
        <span>{label}</span>
        {active ? (dir === 'desc' ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />) : <ArrowUpDown className="size-3 opacity-40" />}
      </button>
    </th>
  )
}

interface FailureRecord {
  id: string
  source: 'Execution' | 'Model Call' | 'Tool Call'
  subject: string
  errorType: string
  errorMessage: string
  timestamp: string
  traceId: string
}

function AgentDetailView({
  entry,
  traces,
  modelCalls,
  toolCalls,
  onBack,
  onTrace,
  onOpenSession,
}: {
  entry: NormalizedAgent
  traces: TraceSummary[]
  modelCalls: ModelCallRecord[]
  toolCalls: ToolCallRecord[]
  onBack: () => void
  onTrace: (traceId: string) => void
  onOpenSession?: (sessionId: string) => void
}) {
  const { raw } = entry
  const [runs, setRuns] = useState<TraceSummary[] | null>(null)
  const [messages, setMessages] = useState<SpanRecord[]>([])
  const [detailLoading, setDetailLoading] = useState(true)
  const [detailError, setDetailError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)
  const [detailTab, setDetailTab] = useState<DetailTab>('history')
  const [trendMetric, setTrendMetric] = useState<TrendMetric>('latency')

  useEffect(() => {
    let active = true
    setDetailLoading(true)
    setDetailError('')
    Promise.all([
      listAgentRuns(raw.agent_id),
      listAgentMessages(raw.agent_id),
    ])
      .then(([loadedRuns, loadedMessages]) => {
        if (!active)
          return
        setRuns(loadedRuns)
        setMessages(loadedMessages)
      })
      .catch(caught => {
        if (!active)
          return
        setDetailError(caught instanceof Error ? caught.message : 'Failed to load agent execution history.')
      })
      .finally(() => {
        if (active)
          setDetailLoading(false)
      })
    return () => { active = false }
  }, [raw.agent_id, reloadTick])

  const agentModelCalls = useMemo(
    () => modelCalls.filter(c => c.agent_name === raw.agent_name),
    [modelCalls, raw.agent_name],
  )
  const agentToolCalls = useMemo(
    () => toolCalls.filter(c => c.agent_name === raw.agent_name),
    [toolCalls, raw.agent_name],
  )

  const effectiveRuns = useMemo(() => {
    if (runs !== null)
      return runs
    const matchingIds = new Set([...agentModelCalls, ...agentToolCalls].map(c => c.trace_id))
    return traces.filter(t => matchingIds.has(t.trace_id))
  }, [runs, traces, agentModelCalls, agentToolCalls])

  // Chronological trend points strictly from real recorded executions / model calls.
  const trendData = useMemo(() => {
    const runPoints = [...effectiveRuns]
      .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))
      .slice(-30)
      .map(r => ({
        id: r.trace_id,
        label: formatTime(r.started_at),
        name: r.workflow_name ?? r.name,
        status: r.status,
        latency: numeric(r.duration_ms ?? r.max_latency_ms),
        tokens: numeric(r.total_tokens),
      }))
    if (runPoints.length >= 2)
      return runPoints
    const callPoints = [...agentModelCalls]
      .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))
      .slice(-30)
      .map(c => ({
        id: c.model_call_id,
        label: formatTime(c.started_at),
        name: c.model ?? 'LLM call',
        status: c.status,
        latency: numeric(c.duration_ms),
        tokens: numeric(c.total_tokens),
      }))
    return callPoints
  }, [effectiveRuns, agentModelCalls])

  const environments = useMemo(() => {
    const set = new Set(raw.environments ?? [])
    for (const r of effectiveRuns) {
      if (r.environment)
        set.add(r.environment)
    }
    return [...set].sort()
  }, [raw.environments, effectiveRuns])

  const services = useMemo(() => {
    const set = new Set(raw.services ?? [])
    for (const r of effectiveRuns) {
      if (r.service_name)
        set.add(r.service_name)
    }
    return [...set].sort()
  }, [raw.services, effectiveRuns])

  const modelBreakdown = useMemo(() => {
    const map = new Map<string, { provider: string; model: string; calls: number; failed: number; promptTok: number; completionTok: number; totalTok: number; latencies: number[]; cost: number }>()
    for (const c of agentModelCalls) {
      const provider = c.provider || 'unknown'
      const model = c.model || 'unknown'
      const key = `${provider}::${model}`
      const cur = map.get(key) ?? { provider, model, calls: 0, failed: 0, promptTok: 0, completionTok: 0, totalTok: 0, latencies: [], cost: 0 }
      cur.calls += 1
      if (c.status === 'failed')
        cur.failed += 1
      cur.promptTok += numeric(c.prompt_tokens)
      cur.completionTok += numeric(c.completion_tokens)
      cur.totalTok += numeric(c.total_tokens)
      cur.cost += numeric(c.estimated_cost)
      if (c.duration_ms !== null && c.duration_ms !== undefined)
        cur.latencies.push(Number(c.duration_ms))
      map.set(key, cur)
    }
    return [...map.values()]
      .map(item => ({
        ...item,
        avgLatency: item.latencies.length ? item.latencies.reduce((s, n) => s + n, 0) / item.latencies.length : null,
      }))
      .sort((a, b) => b.calls - a.calls)
  }, [agentModelCalls])

  const toolBreakdown = useMemo(() => {
    const map = new Map<string, { tool_name: string; tool_type: string; calls: number; failed: number; running: number; latencies: number[] }>()
    for (const t of raw.tools ?? []) {
      map.set(t.tool_name, {
        tool_name: t.tool_name,
        tool_type: 'recorded',
        calls: t.calls,
        failed: t.failed,
        running: 0,
        latencies: [],
      })
    }
    for (const c of agentToolCalls) {
      const cur = map.get(c.tool_name) ?? { tool_name: c.tool_name, tool_type: c.tool_type, calls: 0, failed: 0, running: 0, latencies: [] }
      if (!raw.tools?.some(rt => rt.tool_name === c.tool_name)) {
        cur.calls += 1
        if (c.status === 'failed')
          cur.failed += 1
      }
      cur.tool_type = c.tool_type || cur.tool_type
      if (c.status === 'running')
        cur.running += 1
      if (c.duration_ms !== null && c.duration_ms !== undefined)
        cur.latencies.push(Number(c.duration_ms))
      map.set(c.tool_name, cur)
    }
    return [...map.values()]
      .map(item => ({
        ...item,
        avgDuration: item.latencies.length ? item.latencies.reduce((s, n) => s + n, 0) / item.latencies.length : null,
      }))
      .sort((a, b) => b.calls - a.calls)
  }, [raw.tools, agentToolCalls])

  const failureHistory = useMemo<FailureRecord[]>(() => {
    const list: FailureRecord[] = []
    for (const r of effectiveRuns) {
      if (r.status === 'failed') {
        list.push({
          id: `run_${r.trace_id}`,
          source: 'Execution',
          subject: r.workflow_name ?? r.name,
          errorType: r.error_type ?? 'ExecutionError',
          errorMessage: r.error_message ?? 'Trace ended with failed status.',
          timestamp: r.ended_at ?? r.started_at,
          traceId: r.trace_id,
        })
      }
    }
    for (const c of agentModelCalls) {
      if (c.status === 'failed') {
        list.push({
          id: `mc_${c.model_call_id}`,
          source: 'Model Call',
          subject: c.model ?? c.provider ?? 'Model',
          errorType: c.error_type ?? 'ModelError',
          errorMessage: c.error_message ?? 'Model invocation failed.',
          timestamp: c.ended_at ?? c.started_at,
          traceId: c.trace_id,
        })
      }
    }
    for (const t of agentToolCalls) {
      if (t.status === 'failed') {
        list.push({
          id: `tc_${t.tool_call_id}`,
          source: 'Tool Call',
          subject: t.tool_name,
          errorType: t.error_type ?? 'ToolError',
          errorMessage: t.error_message ?? 'Tool invocation failed.',
          timestamp: t.ended_at ?? t.started_at,
          traceId: t.trace_id,
        })
      }
    }
    return list.sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
  }, [effectiveRuns, agentModelCalls, agentToolCalls])

  const sessionsForAgent = useMemo(() => {
    const bySession = new Map<string, { session_id: string; runs: number; failed: number; cost: number; lastAt: string }>()
    for (const r of effectiveRuns) {
      if (!r.session_id)
        continue
      const cur = bySession.get(r.session_id) ?? { session_id: r.session_id, runs: 0, failed: 0, cost: 0, lastAt: r.started_at }
      cur.runs += 1
      if (r.status === 'failed')
        cur.failed += 1
      cur.cost += numeric(r.estimated_cost)
      if (r.started_at > cur.lastAt)
        cur.lastAt = r.started_at
      bySession.set(r.session_id, cur)
    }
    return [...bySession.values()].sort((a, b) => (Date.parse(b.lastAt) || 0) - (Date.parse(a.lastAt) || 0))
  }, [effectiveRuns])

  const runColumns: Array<Column<TraceSummary>> = [
    {
      label: 'Workflow / Trace',
      sortValue: r => r.workflow_name ?? r.name,
      render: r => (
        <div className="min-w-0">
          <div className="truncate font-medium text-fg">{r.workflow_name ?? r.name}</div>
          <div className="mt-0.5 font-mono text-[11.5px] text-fg-subtle">{r.trace_id}</div>
        </div>
      ),
    },
    {
      label: 'Status',
      sortValue: r => r.status,
      render: r => {
        if (r.status === 'failed') {
          return (
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-danger-text">
                <XCircle className="size-3.5 shrink-0" />
                {r.error_type ?? 'Failed'}
              </span>
              {r.error_message && (
                <div className="max-w-[240px] truncate text-[11.5px] text-fg-subtle" title={r.error_message}>
                  {r.error_message}
                </div>
              )}
            </div>
          )
        }
        if (r.status === 'running') {
          return (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] text-success-text">
              <Activity className="size-3.5 shrink-0" /> Running
            </span>
          )
        }
        return (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-success-text">
            <CheckCircle2 className="size-3.5 shrink-0" /> Succeeded
          </span>
        )
      },
    },
    {
      label: 'Service / Env',
      sortValue: r => r.service_name ?? r.environment ?? '',
      render: r => (
        <div className="font-mono text-[12px] text-fg-muted">
          <div>{r.service_name ?? '-'}</div>
          {r.environment && <div className="text-[11px] text-fg-subtle">{r.environment}</div>}
        </div>
      ),
    },
    {
      label: 'Latency',
      align: 'right',
      sortValue: r => numeric(r.duration_ms ?? r.max_latency_ms),
      render: r => <span className="font-mono text-[12.5px] tabular-nums text-fg-muted">{formatMs(r.duration_ms ?? r.max_latency_ms)}</span>,
    },
    {
      label: 'Tokens / Cost',
      align: 'right',
      sortValue: r => numeric(r.total_tokens),
      render: r => (
        <div className="font-mono text-[12.5px] tabular-nums">
          <div className="text-fg">{formatCompact(r.total_tokens)}</div>
          <div className="text-[11px] text-fg-subtle">{numeric(r.estimated_cost) > 0 ? formatMoney(r.estimated_cost) : '-'}</div>
        </div>
      ),
    },
    {
      label: 'Started',
      align: 'right',
      sortValue: r => r.started_at,
      render: r => <span className="font-mono text-[12px] text-fg-subtle" title={formatDateTime(r.started_at)}>{formatRelative(r.started_at)}</span>,
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      {/* Header & back breadcrumb */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="mb-2 inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] font-medium text-fg-muted transition-colors hover:text-fg"
          >
            <ArrowLeft className="size-3.5" />
            All agents
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[24px] font-semibold tracking-tight text-fg">{raw.agent_name}</h1>
            <HealthLabel health={entry.health} />
            {entry.framework && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-[11.5px] text-fg-muted">
                <BrandLogo hint={entry.framework} className="size-3" />
                {entry.framework}
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[12.5px] text-fg-muted">
            <CopyableId value={raw.agent_id} full />
            {raw.role && <span>· {raw.role}</span>}
            <span>· Last execution <span className="font-mono text-fg">{formatRelative(entry.lastActivityAt)}</span></span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {entry.models.map((model, idx) => (
            <span
              key={model}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 font-mono text-[12px] text-fg"
            >
              <BrandLogo hint={entry.providers[idx] ?? entry.providers[0] ?? model} className="size-3.5" />
              {model}
            </span>
          ))}
        </div>
      </div>

      {detailError && (
        <Callout
          tone="danger"
          title="Could not refresh agent runs"
          actions={(
            <Button size="xs" variant="secondary" icon={<RefreshCw className="size-3.5" />} onClick={() => setReloadTick(t => t + 1)}>
              Retry
            </Button>
          )}
        >
          {detailError}
        </Callout>
      )}

      {/* Detail metrics strip */}
      <StatStrip
        items={[
          { label: 'Executions', value: formatNumber(runs !== null ? runs.length : entry.executions) },
          {
            label: 'Failed Runs',
            value: formatNumber(entry.failedExecutions),
            tone: entry.failedExecutions > 0 ? 'danger' : undefined,
          },
          {
            label: 'Success Rate',
            value: entry.successRate !== null ? formatPercent(entry.successRate) : 'Unavailable',
            tone: entry.health === 'failed' ? 'danger' : entry.health === 'warning' ? 'warning' : undefined,
          },
          {
            label: 'Avg Latency',
            value: entry.avgLatencyMs !== null ? formatMs(entry.avgLatencyMs) : 'Unavailable',
          },
          { label: 'Tokens', value: formatNumber(raw.total_tokens) },
          {
            label: 'Estimated Cost',
            value: numeric(raw.total_cost) > 0 ? formatMoney(raw.total_cost) : 'Unavailable',
          },
        ]}
      />

      {/* Row 1: Latency/Token trends + Configuration & Environment metadata */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="flex flex-col overflow-hidden rounded-[8px] border border-line bg-surface xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
            <div>
              <h2 className="text-[14.5px] font-semibold text-fg">Execution Trends</h2>
              <p className="text-[12px] text-fg-subtle">
                {trendData.length >= 2
                  ? `Chronological profile across latest ${trendData.length} recorded executions`
                  : 'Recorded latency and token usage over time'}
              </p>
            </div>
            <Segmented
              size="sm"
              value={trendMetric}
              onChange={setTrendMetric}
              options={[
                { value: 'latency', label: 'Latency' },
                { value: 'tokens', label: 'Tokens' },
              ]}
            />
          </div>

          <div className="flex-1 p-4">
            {detailLoading && runs === null ? (
              <Skeleton className="h-[230px] w-full" />
            ) : trendData.length < 2 ? (
              <div className="grid h-[230px] place-items-center rounded-[8px] border border-dashed border-line px-6 text-center text-[13px] text-fg-muted">
                Need at least 2 recorded executions with metrics to plot a trend.
              </div>
            ) : (
              <div className="h-[230px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trendData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="label" {...axisProps} minTickGap={24} />
                    <YAxis
                      {...axisProps}
                      width={52}
                      tickFormatter={v => (trendMetric === 'latency' ? formatMs(v) : formatCompact(v))}
                    />
                    <Tooltip
                      content={(
                        <ChartTooltip
                          formatter={value => (trendMetric === 'latency' ? formatMs(value) : formatNumber(value))}
                          labelFormatter={label => `Started ${label}`}
                        />
                      )}
                    />
                    <Bar
                      dataKey={trendMetric === 'latency' ? 'latency' : 'tokens'}
                      name={trendMetric === 'latency' ? 'Latency' : 'Tokens'}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={24}
                    >
                      {trendData.map(point => (
                        <Cell
                          key={point.id}
                          fill={point.status === 'failed' ? 'var(--danger)' : 'var(--chart-1)'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>

        {/* Configuration, Runtime & Environment */}
        <section className="flex flex-col overflow-hidden rounded-[8px] border border-line bg-surface xl:col-span-5">
          <div className="border-b border-line px-5 py-3">
            <h2 className="text-[14.5px] font-semibold text-fg">Configuration & Environment</h2>
            <p className="text-[12px] text-fg-subtle">Agent identity, runtime framework, services, and state scopes.</p>
          </div>
          <div className="space-y-4 p-5">
            <KeyValue
              rows={[
                ['Identifier', <CopyableId key="aid" value={raw.agent_id} full />],
                ['Role', raw.role ?? 'Not specified'],
                ['Current Task', raw.current_task || 'Idle'],
                ['Framework', entry.framework ?? 'Unavailable'],
                ['Environments', environments.length ? environments.join(', ') : 'Unavailable'],
                ['Services', services.length ? services.join(', ') : 'Unavailable'],
                ['Memory Scopes', raw.memory_permissions.length ? raw.memory_permissions.join(', ') : 'None recorded'],
                ['First Seen', raw.created_at ? formatDateTime(raw.created_at) : 'Unavailable'],
                ['Last Active', entry.lastActivityAt ? formatDateTime(entry.lastActivityAt) : 'Unavailable'],
              ]}
            />
            {raw.instructions && (
              <div className="border-t border-line pt-3">
                <div className="mb-1.5 text-[12px] font-medium text-fg-subtle">Recorded Instructions</div>
                <pre className="m-0 max-h-32 overflow-auto rounded-[8px] border border-line bg-canvas p-3 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-fg-muted">
                  {raw.instructions}
                </pre>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Row 2: Detailed sections */}
      <Tabs
        value={detailTab}
        onChange={setDetailTab}
        items={[
          { value: 'history', label: 'Execution History', count: effectiveRuns.length },
          { value: 'failures', label: 'Failure History', count: failureHistory.length },
          { value: 'resources', label: 'Model & Tool Usage', count: modelBreakdown.length + toolBreakdown.length },
          { value: 'sessions', label: 'Traces & Sessions', count: sessionsForAgent.length },
        ]}
      />

      {detailTab === 'history' && (
        <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
          {detailLoading && runs === null ? (
            <div className="space-y-2 p-5">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : (
            <DataTable
              rows={effectiveRuns}
              rowKey={r => r.trace_id}
              columns={runColumns}
              onRow={r => onTrace(r.trace_id)}
              rowClassName={r => (r.status === 'failed' ? 'border-l-2 border-l-danger' : '')}
              maxHeight="max-h-[480px]"
              empty="No execution runs recorded for this agent yet."
            />
          )}
        </section>
      )}

      {detailTab === 'failures' && (
        <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
          {failureHistory.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
              <CheckCircle2 className="size-5 text-success-text" />
              <p className="text-[14px] font-medium text-fg">No failures recorded</p>
              <p className="text-[12.5px] text-fg-muted">Zero failed runs, model errors, or tool errors recorded for {raw.agent_name}.</p>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {failureHistory.map(f => (
                <li key={f.id} className="border-l-2 border-l-danger px-5 py-3.5 transition-colors hover:bg-surface-2/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                      <span className="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-fg-muted">
                        {f.source}
                      </span>
                      <span className="font-mono font-medium text-danger-text">{f.errorType}</span>
                      <span className="text-fg-subtle">in</span>
                      <span className="font-mono text-fg">{f.subject}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[12px]">
                      <span className="font-mono text-fg-subtle" title={formatDateTime(f.timestamp)}>
                        {formatRelative(f.timestamp)}
                      </span>
                      <Button size="xs" variant="ghost" icon={<ArrowUpRight className="size-3.5" />} onClick={() => onTrace(f.traceId)}>
                        Open trace
                      </Button>
                    </div>
                  </div>
                  <pre className="mt-2 m-0 whitespace-pre-wrap break-words font-mono text-[12.5px] text-danger-text">
                    {f.errorMessage}
                  </pre>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {detailTab === 'resources' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-fg">
                <Cpu className="size-4 text-fg-muted" /> Models Used
              </div>
              <span className="font-mono text-[12px] text-fg-subtle">{modelBreakdown.length}</span>
            </div>
            {modelBreakdown.length === 0 ? (
              <div className="px-5 py-8 text-center text-[13px] text-fg-muted">No LLM model calls recorded for this agent.</div>
            ) : (
              <DataTable
                rows={modelBreakdown}
                minWidth={460}
                columns={[
                  {
                    label: 'Model / Provider',
                    sortValue: r => r.model,
                    render: r => (
                      <div className="flex items-center gap-2">
                        <BrandLogo hint={r.provider !== 'unknown' ? r.provider : r.model} className="size-3.5" />
                        <div>
                          <div className="font-mono text-[12.5px] font-medium text-fg">{r.model}</div>
                          <div className="font-mono text-[11px] text-fg-subtle">{r.provider}</div>
                        </div>
                      </div>
                    ),
                  },
                  {
                    label: 'Calls',
                    align: 'right',
                    sortValue: r => r.calls,
                    render: r => (
                      <span className="font-mono text-[12.5px] tabular-nums text-fg">
                        {formatNumber(r.calls)}{r.failed > 0 ? <span className="ml-1 text-danger-text">({r.failed} err)</span> : ''}
                      </span>
                    ),
                  },
                  {
                    label: 'Tokens',
                    align: 'right',
                    sortValue: r => r.totalTok,
                    render: r => <span className="font-mono text-[12.5px] tabular-nums text-fg-muted">{formatCompact(r.totalTok)}</span>,
                  },
                  {
                    label: 'Latency',
                    align: 'right',
                    sortValue: r => r.avgLatency ?? -1,
                    render: r => <span className="font-mono text-[12px] tabular-nums text-fg-muted">{r.avgLatency !== null ? formatMs(r.avgLatency) : '-'}</span>,
                  },
                  {
                    label: 'Cost',
                    align: 'right',
                    sortValue: r => r.cost,
                    render: r => <span className="font-mono text-[12.5px] tabular-nums text-fg">{r.cost > 0 ? formatMoney(r.cost) : '-'}</span>,
                  },
                ]}
              />
            )}
          </section>

          <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-fg">
                <Wrench className="size-4 text-fg-muted" /> Tools Invoked
              </div>
              <span className="font-mono text-[12px] text-fg-subtle">{toolBreakdown.length}</span>
            </div>
            {toolBreakdown.length === 0 ? (
              <div className="px-5 py-8 text-center text-[13px] text-fg-muted">No tool invocations recorded for this agent.</div>
            ) : (
              <DataTable
                rows={toolBreakdown}
                minWidth={440}
                columns={[
                  {
                    label: 'Tool',
                    sortValue: r => r.tool_name,
                    render: r => (
                      <div className="flex items-center gap-2">
                        <BrandLogo hint={r.tool_type === 'mcp' ? 'mcp' : r.tool_name} className="size-3.5" />
                        <div>
                          <div className="font-mono text-[12.5px] font-medium text-fg">{r.tool_name}</div>
                          <div className="font-mono text-[11px] text-fg-subtle">{r.tool_type}</div>
                        </div>
                      </div>
                    ),
                  },
                  {
                    label: 'Calls',
                    align: 'right',
                    sortValue: r => r.calls,
                    render: r => <span className="font-mono text-[12.5px] tabular-nums text-fg">{formatNumber(r.calls)}</span>,
                  },
                  {
                    label: 'Failed',
                    align: 'right',
                    sortValue: r => r.failed,
                    render: r => <span className={cn('font-mono text-[12.5px] tabular-nums', r.failed > 0 ? 'text-danger-text' : 'text-fg-subtle')}>{formatNumber(r.failed)}</span>,
                  },
                  {
                    label: 'Running',
                    align: 'right',
                    sortValue: r => r.running,
                    render: r => <span className="font-mono text-[12.5px] tabular-nums text-fg-subtle">{formatNumber(r.running)}</span>,
                  },
                  {
                    label: 'Avg Duration',
                    align: 'right',
                    sortValue: r => r.avgDuration ?? -1,
                    render: r => <span className="font-mono text-[12px] tabular-nums text-fg-muted">{r.avgDuration !== null ? formatMs(r.avgDuration) : 'Unavailable'}</span>,
                  },
                ]}
              />
            )}
          </section>
        </div>
      )}

      {detailTab === 'sessions' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="overflow-hidden rounded-[8px] border border-line bg-surface lg:col-span-5">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-fg">
                <Layers className="size-4 text-fg-muted" /> Associated Sessions
              </div>
              <span className="font-mono text-[12px] text-fg-subtle">{sessionsForAgent.length}</span>
            </div>
            {sessionsForAgent.length === 0 ? (
              <div className="px-5 py-8 text-center text-[13px] text-fg-muted">No session-scoped runs recorded for this agent.</div>
            ) : (
              <ul className="divide-y divide-line">
                {sessionsForAgent.map(s => (
                  <li key={s.session_id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <CopyableId value={s.session_id} full className="font-mono text-[12.5px] text-fg" />
                      <div className="mt-0.5 font-mono text-[11.5px] text-fg-subtle">
                        {s.runs} {s.runs === 1 ? 'run' : 'runs'}
                        {s.failed > 0 && <span className="text-danger-text"> · {s.failed} failed</span>}
                        {s.cost > 0 && ` · ${formatMoney(s.cost)}`}
                      </div>
                    </div>
                    {onOpenSession && (
                      <Button size="xs" variant="secondary" icon={<ArrowUpRight className="size-3.5" />} onClick={() => onOpenSession(s.session_id)}>
                        Session
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="overflow-hidden rounded-[8px] border border-line bg-surface lg:col-span-7">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-fg">
                <Server className="size-4 text-fg-muted" /> Agent Lifecycle Spans
              </div>
              <span className="font-mono text-[12px] text-fg-subtle">{messages.length}</span>
            </div>
            {messages.length === 0 ? (
              <div className="px-5 py-8 text-center text-[13px] text-fg-muted">No agent lifecycle spans recorded.</div>
            ) : (
              <div className="max-h-[400px] divide-y divide-line overflow-y-auto">
                {messages.slice(0, 40).map(span => {
                  const meta = span.metadata as Record<string, unknown> | undefined
                  const scope = meta?.scope ? String(meta.scope) : null
                  return (
                    <div key={span.span_id} className="space-y-1.5 px-5 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium text-fg">{span.name ?? span.event_type ?? 'agent span'}</span>
                          <span className={cn('font-mono', span.status === 'failed' ? 'text-danger-text' : 'text-fg-muted')}>
                            {span.status}
                          </span>
                          {scope && <span className="font-mono text-[11px] text-fg-subtle">{scope}</span>}
                        </div>
                        <div className="flex items-center gap-2.5 font-mono text-[11.5px] text-fg-subtle">
                          {span.duration_ms != null && <span>{formatMs(span.duration_ms)}</span>}
                          <span>{formatRelative(span.started_at)}</span>
                          <Button size="xs" variant="ghost" icon={<ArrowUpRight className="size-3.5" />} onClick={() => onTrace(span.trace_id)}>
                            Trace
                          </Button>
                        </div>
                      </div>
                      {span.metadata != null && typeof span.metadata === 'object' && Object.keys(span.metadata as Record<string, unknown>).length > 0 && (
                        <JsonViewer value={span.metadata} label="Span metadata" maxHeight="max-h-36" />
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
