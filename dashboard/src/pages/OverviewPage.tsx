import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  GitFork,
  RotateCcw,
  Waypoints,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { getOverviewTimeseries, getWorkflowGraph } from '../api'
import type { LiveEventRecord, Section } from '../appTypes'
import { ContextToolbar, type DataScope } from '../components/layout/Topbar'
import { Badge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, EmptyState, PageHeader, Skeleton } from '../components/ui/Card'
import { axisProps, ChartTooltip, gridProps } from '../components/ui/Chart'
import { DataTable } from '../components/ui/DataTable'
import { Select } from '../components/ui/Field'
import { MetricRail } from '../components/ui/Stat'
import { Segmented } from '../components/ui/Tabs'
import { WorkflowGraphView } from '../components/workflow/WorkflowGraphView'
import { cn } from '../lib/utils'
import type {
  CostCenterSummary,
  ModelUsage,
  OverviewData,
  ProviderHealth,
  TimeseriesData,
  TraceSummary,
  WorkflowGraph,
  WorkflowSummary,
} from '../types'
import {
  formatCompact,
  formatMoney,
  formatMs,
  formatNumber,
  formatPercent,
  formatRelative,
  numeric,
  shortId,
} from '../utils/format'
import {
  buildSeries,
  groupIssues,
  percentile,
  TIME_RANGES,
  traceDuration,
  type TimeRange,
} from '../utils/traces'
import type { TraceFilters } from './TracesPage'

const ExecutionTopology3D = lazy(() =>
  import('../components/workflow/ExecutionTopology3D').then(module => ({ default: module.ExecutionTopology3D })),
)

type MetricTab = 'volume' | 'latency' | 'tokens' | 'cost'
type SeriesSource = 'window' | 'hourly'
type GraphNode = WorkflowGraph['nodes'][number]

function providerStatusLabel(status: string): 'Online' | 'Requires attention' | 'Offline' | 'Unknown' {
  const value = status.trim().toLowerCase()
  if (['healthy', 'ok', 'succeeded', 'success', 'connected', 'active', 'available'].includes(value))
    return 'Online'
  if (['degraded', 'warning', 'rate_limited', 'partial', 'retrying'].includes(value))
    return 'Requires attention'
  if (['offline', 'down', 'disconnected', 'failed', 'error', 'unavailable'].includes(value))
    return 'Offline'
  return 'Unknown'
}

function providerStatusClass(status: 'Online' | 'Requires attention' | 'Offline' | 'Unknown'): string {
  if (status === 'Online')
    return 'text-[#4ADE80]'
  if (status === 'Requires attention' || status === 'Offline')
    return 'text-[#F87171]'
  return 'text-fg-subtle'
}

function providerDisplayName(provider: string, fallback?: string): string {
  const value = provider.trim().toLowerCase()
  const names: Record<string, string> = {
    anthropic: 'Anthropic',
    openai: 'OpenAI',
    'openai-compatible': 'OpenAI-compatible',
    ollama: 'Ollama',
    gemini: 'Gemini',
    'azure-openai': 'Azure OpenAI',
    azure: 'Azure',
    bedrock: 'Amazon Bedrock',
    aws: 'Amazon Web Services',
    vllm: 'vLLM',
    mock: 'Mock provider',
  }
  return names[value] ?? (fallback || provider.replaceAll('-', ' ').replace(/\b\w/g, letter => letter.toUpperCase()))
}

function ProviderLogo({ provider }: { provider: string }) {
  const value = provider.trim().toLowerCase()
  if (value.includes('anthropic')) {
    return (
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-label="Anthropic" role="img">
        <rect width="32" height="32" rx="7" fill="#D97757" />
        <path d="M10.2 21.8h11.6l1.6 4h-14.8l1.6-4Zm1.9-4.8h7.8l-3.9-9.6-3.9 9.6Z" fill="#18130F" />
      </svg>
    )
  }
  if (value.includes('openai')) {
    return (
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-label="OpenAI" role="img">
        <path d="M16 3.5c2.2-1.5 5.2-1.2 7.1.7 1.7 1.7 2.2 4.2 1.3 6.3 2.2.7 3.9 2.6 4.1 5 .2 2.4-1.1 4.6-3.2 5.7.1 2.3-1.2 4.5-3.4 5.5-2.1 1-4.6.7-6.4-.8-1.8 1.5-4.3 1.8-6.4.8-2.2-1-3.5-3.2-3.4-5.5-2.1-1.1-3.4-3.3-3.2-5.7.2-2.4 1.9-4.3 4.1-5-.9-2.1-.4-4.6 1.3-6.3 1.9-1.9 4.9-2.2 7.1-.7Z" fill="none" stroke="#F4F4F5" strokeWidth="2" strokeLinejoin="round" />
        <circle cx="16" cy="16" r="3.2" fill="#F4F4F5" />
      </svg>
    )
  }
  if (value.includes('ollama')) {
    return (
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-label="Ollama" role="img">
        <rect width="32" height="32" rx="7" fill="#F4F4F5" />
        <path d="M8.5 20.2c0-5.6 3.1-9.9 7.5-9.9s7.5 4.3 7.5 9.9c0 3.1-2.4 5.2-5.4 5.2h-4.2c-3 0-5.4-2.1-5.4-5.2Z" fill="#171719" />
        <circle cx="12.7" cy="17.2" r="1" fill="#F4F4F5" />
        <circle cx="19.3" cy="17.2" r="1" fill="#F4F4F5" />
        <path d="M13.5 21.2c1.6 1.2 3.4 1.2 5 0" fill="none" stroke="#F4F4F5" strokeWidth="1" strokeLinecap="round" />
      </svg>
    )
  }
  if (value.includes('gemini')) {
    return (
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-label="Gemini" role="img">
        <defs><linearGradient id="gemini-gradient" x1="4" y1="28" x2="28" y2="4" gradientUnits="userSpaceOnUse"><stop stopColor="#4285F4"/><stop offset=".5" stopColor="#A855F7"/><stop offset="1" stopColor="#EA4335"/></linearGradient></defs>
        <path d="M16 3c0 7.18 5.82 13 13 13-7.18 0-13 5.82-13 13 0-7.18-5.82-13-13-13 7.18 0 13-5.82 13-13Z" fill="url(#gemini-gradient)" />
      </svg>
    )
  }
  if (value.includes('azure') || value.includes('bedrock') || value.includes('aws')) {
    return (
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-label="Cloud provider" role="img">
        <rect width="32" height="32" rx="7" fill="#2F80ED" />
        <path d="M8 21.5 13.2 10h5.6l5.2 11.5H8Zm6.7-8.9-2.3 5.4h4.8l-2.5-5.4Z" fill="#FFFFFF" />
      </svg>
    )
  }
  if (value.includes('mock')) {
    return (
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-label="Mock provider" role="img">
        <rect width="32" height="32" rx="7" fill="#7C3AED" />
        <path d="M16 7.5 23 11v10l-7 3.5L9 21V11l7-3.5Z" fill="none" stroke="#DDD6FE" strokeWidth="1.8"/>
        <circle cx="16" cy="16" r="2.5" fill="#DDD6FE" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-label="Provider" role="img">
      <rect width="32" height="32" rx="7" fill="#3B82F6" />
      <circle cx="16" cy="16" r="7" fill="none" stroke="#DBEAFE" strokeWidth="2"/>
      <circle cx="16" cy="16" r="2" fill="#DBEAFE"/>
    </svg>
  )
}

export function OverviewPage({
  loaded,
  traces,
  range,
  scope = 'all',
  loading,
  onRange,
  onScope,
  onRefresh,
  overview,
  providers,
  models,
  costs,
  workflows = [],
  activeGraph = null,
  liveEvents,
  pendingApprovals,
  firingAlerts,
  activeHaltCount = 0,
  onTrace,
  onSection,
  onFilterTraces,
  onReplay,
}: {
  loaded: boolean
  traces: TraceSummary[]
  range: TimeRange
  scope?: DataScope
  loading: boolean
  onRange: (range: TimeRange) => void
  onScope: (scope: DataScope) => void
  onRefresh: () => void
  overview: OverviewData | null
  providers: ProviderHealth[]
  models: ModelUsage[]
  costs: CostCenterSummary | null
  workflows?: WorkflowSummary[]
  activeGraph?: WorkflowGraph | null
  liveEvents: LiveEventRecord[]
  pendingApprovals: number
  firingAlerts: number
  activeHaltCount?: number
  onTrace: (traceId: string) => void
  onSection: (section: Section, tab?: string) => void
  onFilterTraces: (filters: TraceFilters) => void
  onReplay?: (traceId: string) => void
}) {
  const [metricTab, setMetricTab] = useState<MetricTab>('volume')
  const [seriesSource, setSeriesSource] = useState<SeriesSource>('window')
  const [hourlyData, setHourlyData] = useState<TimeseriesData | null>(null)
  const [showSuccessBars, setShowSuccessBars] = useState(true)
  const [showFailedBars, setShowFailedBars] = useState(true)
  const [showP95Line, setShowP95Line] = useState(true)
  const [showAvgLine, setShowAvgLine] = useState(true)
  const [failuresExpanded, setFailuresExpanded] = useState(false)

  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>('')
  const [topologyGraph, setTopologyGraph] = useState<WorkflowGraph | null>(activeGraph)
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)
  const [topologyMode, setTopologyMode] = useState<'3d' | '2d'>('3d')

  useEffect(() => {
    if (seriesSource !== 'hourly')
      return
    let active = true
    void getOverviewTimeseries()
      .then((res) => { if (active) setHourlyData(res) })
      .catch(() => { if (active) setHourlyData({ points: [] }) })
    return () => { active = false }
  }, [seriesSource, traces.length])

  useEffect(() => {
    if (!selectedWorkflowId && workflows.length > 0) {
      setSelectedWorkflowId(workflows[0].workflow_id)
    }
  }, [workflows, selectedWorkflowId])

  useEffect(() => {
    if (!selectedWorkflowId) {
      setTopologyGraph(activeGraph)
      return
    }
    if (activeGraph?.workflow_id === selectedWorkflowId) {
      setTopologyGraph(activeGraph)
      return
    }
    let active = true
    void getWorkflowGraph(selectedWorkflowId)
      .then((graph) => {
        if (active) {
          setTopologyGraph(graph)
          setSelectedNode(null)
        }
      })
      .catch(() => { if (active) setTopologyGraph(null) })
    return () => { active = false }
  }, [selectedWorkflowId, activeGraph])

  const windowSeries = useMemo(() => buildSeries(traces, range), [traces, range])

  const activeSeries = useMemo(() => {
    if (seriesSource === 'hourly' && hourlyData?.points?.length) {
      return hourlyData.points.map((pt, idx) => ({
        start: Date.parse(pt.bucket) || idx,
        label: pt.bucket.length >= 13 ? `${pt.bucket.slice(11, 13)}:00` : pt.bucket,
        runs: pt.runs,
        ok: Math.max(0, pt.runs - pt.failures),
        errors: pt.failures,
        p95: pt.latency,
        avg: pt.latency,
        tokens: pt.tokens,
        cost: pt.cost,
      }))
    }
    return windowSeries
  }, [seriesSource, hourlyData, windowSeries])

  const issues = useMemo(() => groupIssues(traces), [traces])
  const rangeTitle = TIME_RANGES.find(item => item.value === range)?.title ?? ''

  const total = traces.length
  const demoCount = traces.filter(trace => trace.is_demo).length
  const realCount = total - demoCount
  const errors = traces.filter(trace => trace.status === 'failed').length
  const successRate = total ? (total - errors) / total : 0
  const durations = traces.map(traceDuration).filter(Boolean)
  const p95 = percentile(durations, 95)
  const p50 = percentile(durations, 50)
  const tokens = traces.reduce((sum, trace) => sum + numeric(trace.total_tokens), 0)
  const cost = traces.reduce((sum, trace) => sum + numeric(trace.estimated_cost), 0)
  const attention = firingAlerts + pendingApprovals + activeHaltCount + issues.length
  const latestFailure = traces.find(trace => trace.status === 'failed')

  if (!loaded) {
    return (
      <div className="flex flex-col gap-6">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <Skeleton className="h-[420px] rounded-xl xl:col-span-7" />
          <Skeleton className="h-[420px] rounded-xl xl:col-span-5" />
        </div>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      </div>
    )
  }

  const activeProviders = providers.filter(
    provider => provider.calls > 0
      && provider.status !== 'not_configured'
      && provider.status !== 'planned',
  )
  const topModels = [...models]
    .sort((a, b) => numeric(b.estimated_cost) - numeric(a.estimated_cost) || numeric(b.total_tokens) - numeric(a.total_tokens))
    .slice(0, 5)

  return (
    <div className="flex min-w-0 flex-col gap-5 animate-fade-in">
      {/* 1. Overview Header */}
      <PageHeader
        title="Overview"
        description={`${rangeTitle} · Selected window`}
        actions={(
          <div className="flex flex-wrap items-center justify-end gap-2">
            <ContextToolbar
              range={range}
              onRange={onRange}
              scope={scope}
              onScope={onScope}
              loading={loading}
              onRefresh={onRefresh}
            />
            {latestFailure && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => onTrace(latestFailure.trace_id)}
              >
                Inspect Latest Failure
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onSection('connect')}
            >
              Connect SDK
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onFilterTraces({})}
            >
              Trace Debugger
            </Button>
          </div>
        )}
      />

      {/* 3. Hairline Telemetry Spine (replaces 6 identical cards) */}
      <MetricRail
        items={[
          {
            label: 'Executions',
            value: formatNumber(total),
            sub: total ? `${formatNumber(total - errors)} ok · ${formatNumber(errors)} failed` : 'Unavailable · no executions',
            tooltip: 'Total traced executions in the selected window & data scope. Click to view traces.',
            onClick: () => onFilterTraces({}),
          },
          {
            label: 'Success Rate',
            value: total ? formatPercent(successRate) : '—',
            sub: total ? (errors > 0 ? `${formatNumber(errors)} failed runs` : 'No failed runs') : 'Unavailable · no executions',
            tone: total === 0 ? 'neutral' : successRate < 0.9 ? 'danger' : successRate < 0.98 ? 'warning' : 'neutral',
            tooltip: 'Percentage of traced runs finishing without errors. Click to filter failed traces.',
            onClick: () => onFilterTraces(errors > 0 ? { status: 'failed' } : {}),
          },
          {
            label: 'p95 Latency',
            value: total ? formatMs(p95) : '—',
            sub: total ? `Median p50 ${formatMs(p50)} · selected window` : 'Unavailable · no timing data',
            tooltip: '95th percentile end-to-end duration in the selected window.',
            onClick: () => onSection('traces'),
          },
          {
            label: 'Token Volume',
            value: formatCompact(tokens),
            sub: `${formatCompact(overview?.total_tokens ?? tokens)} cumulative`,
            tooltip: 'Combined prompt, completion, cached & reasoning tokens. Click for Models.',
            onClick: () => onSection('settings', 'models'),
          },
          {
            label: 'Est. Spend',
            value: formatMoney(cost),
            sub: costs?.total_spend_month != null
              ? `${formatMoney(costs.total_spend_month)} cumulative this month`
              : 'Selected-window estimate',
            tooltip: 'Estimated LLM cost attributed from recorded token pricing. Click for Cost Attribution.',
            onClick: () => onSection('settings', 'costs'),
          },
          {
            label: 'Governance',
            value: formatNumber(attention),
            sub: `${firingAlerts} alerts · ${pendingApprovals} approvals · ${activeHaltCount} halts`,
            tone: firingAlerts > 0 || activeHaltCount > 0 ? 'danger' : pendingApprovals > 0 || issues.length > 0 ? 'warning' : 'neutral',
            tooltip: 'Active alerts, pending human approvals, halts, and failure clusters.',
            onClick: () => onSection('guardrails', pendingApprovals > 0 ? 'approvals' : firingAlerts > 0 ? 'alerts' : 'guardrails'),
          },
        ]}
      />

      {/* 4. Asymmetric Mission Workspace: Telemetry + Execution Topology */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Card
          className="xl:col-span-7"
          title="Telemetry Observatory"
          description={
            metricTab === 'volume'
              ? `${formatNumber(total)} runs (${formatNumber(total - errors)} ok, ${formatNumber(errors)} failed)`
              : metricTab === 'latency'
                ? `p95 ${formatMs(p95)} · p50 ${formatMs(p50)}`
                : metricTab === 'tokens'
                  ? `${formatCompact(tokens)} tokens across model calls`
                  : `${formatMoney(cost)} attributed spend`
          }
          actions={(
            <div className="flex flex-wrap items-center gap-2">
              {metricTab === 'volume' && total > 0 && (
                <div className="flex items-center gap-1 text-[12px]">
                  <button
                    type="button"
                    aria-pressed={showSuccessBars}
                    onClick={() => setShowSuccessBars(v => !v)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 transition-colors',
                      showSuccessBars ? 'border-line-strong bg-surface-2 text-fg' : 'border-line text-fg-subtle opacity-55',
                    )}
                  >
                    <span className="size-2 rounded-xs bg-[var(--chart-1)]" />
                    <span>OK</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={showFailedBars}
                    onClick={() => setShowFailedBars(v => !v)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 transition-colors',
                      showFailedBars ? 'border-line-strong bg-surface-2 text-fg' : 'border-line text-fg-subtle opacity-55',
                    )}
                  >
                    <span className="size-2 rounded-xs bg-[var(--danger)]" />
                    <span>Fail</span>
                  </button>
                </div>
              )}
              {metricTab === 'latency' && total > 0 && (
                <div className="flex items-center gap-1 text-[12px]">
                  <button
                    type="button"
                    aria-pressed={showP95Line}
                    onClick={() => setShowP95Line(v => !v)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 transition-colors',
                      showP95Line ? 'border-line-strong bg-surface-2 text-fg' : 'border-line text-fg-subtle opacity-55',
                    )}
                  >
                    <span className="h-0.5 w-3 bg-fg" />
                    <span>p95</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={showAvgLine}
                    onClick={() => setShowAvgLine(v => !v)}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 transition-colors',
                      showAvgLine ? 'border-line-strong bg-surface-2 text-fg' : 'border-line text-fg-subtle opacity-55',
                    )}
                  >
                    <span className="h-0.5 w-3 border-b border-dashed border-fg-muted" />
                    <span>Avg</span>
                  </button>
                </div>
              )}
              <Segmented
                size="sm"
                value={seriesSource}
                onChange={setSeriesSource}
                options={[
                  { value: 'window', label: 'Window', title: 'Aggregate loaded traces in current window' },
                  { value: 'hourly', label: 'Server 48h', title: 'Server-bucketed hourly telemetry' },
                ]}
              />
              <Segmented
                size="sm"
                value={metricTab}
                onChange={setMetricTab}
                options={[
                  { value: 'volume', label: 'Volume' },
                  { value: 'latency', label: 'Latency' },
                  { value: 'tokens', label: 'Tokens' },
                  { value: 'cost', label: 'Cost' },
                ]}
              />
            </div>
          )}
        >
          {total === 0 && activeSeries.every(p => p.runs === 0) ? (
            <EmptyState
              className="py-14"
              icon={<Waypoints strokeWidth={1.6} />}
              title="No telemetry points in this window"
              detail="Select another range in the top bar or connect an agent runtime."
            />
          ) : (
            <div className="flex flex-col gap-3">
              <div className="h-[240px] w-full pt-1">
                <ResponsiveContainer width="100%" height="100%">
                  {metricTab === 'volume' ? (
                    <BarChart data={activeSeries} barCategoryGap={4} margin={{ top: 10, right: 6, bottom: 0, left: -14 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={40} />
                      <YAxis {...axisProps} allowDecimals={false} width={42} />
                      <Tooltip
                        cursor={{ fill: 'var(--surface-2)', opacity: 0.7 }}
                        content={<ChartTooltip formatter={(v, n) => `${formatNumber(v)} ${n.toLowerCase()}`} />}
                      />
                      {showSuccessBars && (
                        <Bar
                          dataKey="ok"
                          name="Succeeded"
                          stackId="runs"
                          fill="var(--chart-1)"
                          radius={showFailedBars ? [0, 0, 0, 0] : [3, 3, 0, 0]}
                          maxBarSize={26}
                          className="cursor-pointer"
                          onClick={() => onFilterTraces({ status: 'succeeded' })}
                        />
                      )}
                      {showFailedBars && (
                        <Bar
                          dataKey="errors"
                          name="Failed"
                          stackId="runs"
                          fill="var(--danger)"
                          radius={[3, 3, 0, 0]}
                          maxBarSize={26}
                          className="cursor-pointer"
                          onClick={() => onFilterTraces({ status: 'failed' })}
                        />
                      )}
                    </BarChart>
                  ) : metricTab === 'latency' ? (
                    <AreaChart data={activeSeries} margin={{ top: 10, right: 6, bottom: 0, left: -4 }}>
                      <defs>
                        <linearGradient id="mc-latency-grad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--fg)" stopOpacity={0.16} />
                          <stop offset="100%" stopColor="var(--fg)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={40} />
                      <YAxis {...axisProps} width={52} tickFormatter={v => formatMs(v)} />
                      <Tooltip content={<ChartTooltip formatter={v => formatMs(v)} />} />
                      {showP95Line && (
                        <Area
                          type="monotone"
                          dataKey={point => point.runs ? point.p95 : null}
                          name="p95 Latency"
                          stroke="var(--fg)"
                          strokeWidth={2}
                          fill="url(#mc-latency-grad)"
                          dot={false}
                          connectNulls
                        />
                      )}
                      {showAvgLine && (
                        <Area
                          type="monotone"
                          dataKey={point => point.runs ? point.avg : null}
                          name="Avg Latency"
                          stroke="var(--chart-2)"
                          strokeWidth={1.5}
                          strokeDasharray="4 4"
                          fill="transparent"
                          dot={false}
                          connectNulls
                        />
                      )}
                    </AreaChart>
                  ) : metricTab === 'tokens' ? (
                    <AreaChart data={activeSeries} margin={{ top: 10, right: 6, bottom: 0, left: -6 }}>
                      <defs>
                        <linearGradient id="mc-tokens-grad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.18} />
                          <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={40} />
                      <YAxis {...axisProps} width={50} tickFormatter={v => formatCompact(v)} />
                      <Tooltip content={<ChartTooltip formatter={v => `${formatNumber(v)} tokens`} />} />
                      <Area
                        type="monotone"
                        dataKey="tokens"
                        name="Tokens"
                        stroke="var(--chart-1)"
                        strokeWidth={2}
                        fill="url(#mc-tokens-grad)"
                        dot={false}
                      />
                    </AreaChart>
                  ) : (
                    <AreaChart data={activeSeries} margin={{ top: 10, right: 6, bottom: 0, left: -4 }}>
                      <defs>
                        <linearGradient id="mc-cost-grad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--warning)" stopOpacity={0.16} />
                          <stop offset="100%" stopColor="var(--warning)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={40} />
                      <YAxis {...axisProps} width={54} tickFormatter={v => formatMoney(v)} />
                      <Tooltip content={<ChartTooltip formatter={v => formatMoney(v)} />} />
                      <Area
                        type="monotone"
                        dataKey="cost"
                        name="Cost"
                        stroke="var(--chart-1)"
                        strokeWidth={2}
                        fill="url(#mc-cost-grad)"
                        dot={false}
                      />
                    </AreaChart>
                  )}
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[12px] text-fg-subtle">
                <span>
                  {seriesSource === 'hourly' ? 'Server-aggregated 48h hourly buckets' : 'Windowed across matching executions · click bars to filter traces'}
                </span>
                <button
                  type="button"
                  onClick={() => onFilterTraces(errors > 0 ? { status: 'failed' } : {})}
                  className="inline-flex cursor-pointer items-center gap-1 font-medium text-fg hover:underline"
                >
                  {errors > 0 ? `Inspect ${errors} failed runs` : 'View all traces'} <ArrowRight className="size-3" />
                </button>
              </div>
            </div>
          )}
        </Card>

        {/* Right Hero Panel: Interactive Execution Topology */}
        <Card
          className="xl:col-span-5"
          flush
          title="Execution Topology"
          icon={<GitFork />}
          actions={(
            <div className="flex items-center gap-2">
              <Segmented
                size="sm"
                value={topologyMode}
                onChange={setTopologyMode}
                options={[
                  { value: '3d', label: '3D', title: 'Interactive WebGL execution topology' },
                  { value: '2d', label: '2D', title: 'Accessible lightweight topology' },
                ]}
              />
              {workflows.length > 0 && (
                <Select
                  aria-label="Select workflow topology"
                  className="h-8 w-44 text-[12.5px]"
                  value={selectedWorkflowId}
                  onChange={e => setSelectedWorkflowId(e.target.value)}
                >
                  {workflows.map(wf => (
                    <option key={wf.workflow_id} value={wf.workflow_id}>
                      {wf.workflow_name ?? wf.workflow_id} ({wf.runs})
                    </option>
                  ))}
                </Select>
              )}
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onSection('agents', 'workflows')}
              >
                Full Graph <ExternalLink className="size-3" />
              </Button>
            </div>
          )}
        >
          <div className="flex flex-col">
            {topologyMode === '3d' ? (
              <Suspense
                fallback={
                  <WorkflowGraphView
                    compact
                    height={240}
                    graph={topologyGraph}
                    selectedNode={selectedNode?.id ?? ''}
                    onSelect={node => setSelectedNode(node)}
                    onClear={() => setSelectedNode(null)}
                  />
                }
              >
                <ExecutionTopology3D
                  height={240}
                  graph={topologyGraph}
                  selectedNode={selectedNode?.id ?? ''}
                  onSelect={node => setSelectedNode(node)}
                  fallback={
                    <WorkflowGraphView
                      compact
                      height={240}
                      graph={topologyGraph}
                      selectedNode={selectedNode?.id ?? ''}
                      onSelect={node => setSelectedNode(node)}
                      onClear={() => setSelectedNode(null)}
                    />
                  }
                />
              </Suspense>
            ) : (
              <WorkflowGraphView
                compact
                height={240}
                graph={topologyGraph}
                selectedNode={selectedNode?.id ?? ''}
                onSelect={node => setSelectedNode(node)}
                onClear={() => setSelectedNode(null)}
              />
            )}
            {selectedNode ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface-2/50 px-4 py-3 text-[12.5px]">
                <div className="flex min-w-0 items-center gap-2">
                  <StatusDot status={selectedNode.status} />
                  <span className="truncate font-semibold text-fg">{selectedNode.name}</span>
                  <Badge outline className="font-mono text-[10.5px] uppercase">{selectedNode.type}</Badge>
                  <span className="tabular font-mono text-fg-muted">{formatMs(selectedNode.duration_ms)}</span>
                  {numeric(selectedNode.cost) > 0 && (
                    <span className="tabular font-mono text-fg-subtle">{formatMoney(selectedNode.cost)}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {topologyGraph?.trace_id && (
                    <Button size="xs" variant="secondary" onClick={() => onTrace(topologyGraph.trace_id!)}>
                      Open trace
                    </Button>
                  )}
                  {onReplay && topologyGraph?.trace_id && (
                    <Button size="xs" variant="ghost" icon={<RotateCcw />} onClick={() => onReplay(topologyGraph.trace_id!)}>
                      Replay
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-[12px] text-fg-subtle">
                <span>Click any node to inspect latency, cost &amp; trace provenance</span>
                {topologyGraph?.trace_id && (
                  <button
                    type="button"
                    onClick={() => onTrace(topologyGraph.trace_id!)}
                    className="cursor-pointer font-mono text-fg-muted hover:text-fg"
                  >
                    trace {shortId(topologyGraph.trace_id)}
                  </button>
                )}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* 3. Failure Summary */}
      <section className="border-y border-line py-3">
        {issues.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="size-4 text-fg-muted" strokeWidth={1.6} />
              <span className="text-[13.5px] font-medium text-fg">No failures</span>
              <span className="text-[12.5px] text-fg-subtle">in the selected window</span>
            </div>
            <Button size="xs" variant="ghost" onClick={() => onFilterTraces({})}>View traces <ArrowRight className="size-3" /></Button>
          </div>
        ) : (
          <div>
            <button type="button" onClick={() => setFailuresExpanded(value => !value)} className="flex w-full cursor-pointer items-center justify-between gap-3 text-left">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-[13.5px] font-medium text-danger-text">{issues.length} failure pattern{issues.length === 1 ? '' : 's'}</span>
                <span className="text-[12.5px] text-fg-subtle">{issues.reduce((sum, issue) => sum + issue.count, 0)} affected executions</span>
              </div>
              <span className="text-[12.5px] text-fg-muted">{failuresExpanded ? 'Collapse' : 'Expand'}</span>
            </button>
            {failuresExpanded && (
              <div className="mt-2 divide-y divide-line border-t border-line">
                {issues.slice(0, 8).map(issue => (
                  <button key={issue.key} type="button" onClick={() => issue.traces[0] && onTrace(issue.traces[0].trace_id)} className="grid w-full grid-cols-[minmax(180px,1fr)_minmax(180px,1fr)_70px_100px] gap-4 py-2.5 text-left text-[12.5px] hover:text-fg">
                    <span className="truncate font-medium text-danger-text">{issue.errorType}</span>
                    <span className="truncate font-mono text-fg-muted">{issue.message}</span>
                    <span className="tabular text-right text-fg">{issue.count}×</span>
                    <span className="text-right text-fg-subtle">{formatRelative(issue.lastSeen)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Recent Executions */}
      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-fg">Recent executions</h2>
          <Button size="xs" variant="ghost" onClick={() => onFilterTraces({})}>View all <ArrowRight className="size-3" /></Button>
        </div>
        <DataTable
          rows={traces.slice(0, 12)}
          rowKey={row => row.trace_id}
          minWidth={720}
          onRow={row => onTrace(row.trace_id)}
          empty={<div className="border-y border-line py-8 text-center text-[13px] text-fg-muted">No executions in the selected window.</div>}
          columns={[
            { label: 'Execution', sortValue: row => row.workflow_name ?? row.name, render: row => <span className="font-medium text-fg">{row.workflow_name ?? row.name}</span> },
            { label: 'Trace', sortValue: row => row.trace_id, render: row => <span className="font-mono text-[12.5px] text-fg-muted">{row.trace_id}</span> },
            { label: 'Status', width: '110px', sortValue: row => row.status, render: row => <span className={cn('text-[12.5px] font-medium', row.status === 'failed' ? 'text-[#F87171]' : 'text-fg-muted')}>{row.status === 'failed' ? 'Failed' : row.status === 'running' ? 'Running' : 'Succeeded'}</span> },
            { label: 'Duration', align: 'right', width: '110px', sortValue: row => traceDuration(row), render: row => <span className="tabular font-mono text-[12.5px]">{formatMs(traceDuration(row))}</span> },
            { label: 'Recorded', align: 'right', width: '130px', sortValue: row => Date.parse(row.started_at), render: row => <span className="text-[12.5px] text-fg-muted">{formatRelative(row.started_at)}</span> },
          ]}
        />
      </section>

      {/* 5. Model usage and providers */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(320px,2fr)]">
        <section className="min-w-0 rounded-[8px] border border-[#292929] bg-[#101012] p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-fg">Model usage</h2>
              <p className="mt-1 text-[12.5px] text-fg-subtle">Selected-window calls, token volume, latency, and cost.</p>
            </div>
            <Button size="xs" variant="ghost" onClick={() => onSection('settings', 'models')}>Inspect <ArrowRight className="size-3" /></Button>
          </div>
          <DataTable
            rows={topModels}
            rowKey={row => `${row.provider}-${row.model}`}
            minWidth={620}
            className="overview-model-table"
            empty={<div className="border-t border-[#292929] py-8 text-center text-[13px] text-fg-muted">No model usage in the selected window.</div>}
            columns={[
              { label: 'Model', sortValue: row => row.model, render: row => <span className="font-medium text-fg">{row.model}</span> },
              { label: 'Provider', sortValue: row => row.provider, render: row => <span className="text-[12.5px] text-fg-muted">{providerDisplayName(row.provider)}</span> },
              { label: 'Calls', align: 'right', width: '80px', sortValue: row => row.calls, render: row => <span className="tabular font-mono text-[12.5px]">{formatNumber(row.calls)}</span> },
              { label: 'Tokens', align: 'right', width: '100px', sortValue: row => numeric(row.total_tokens), render: row => <span className="tabular font-mono text-[12.5px]">{formatCompact(row.total_tokens)}</span> },
              { label: 'Latency', align: 'right', width: '100px', sortValue: row => row.p95_latency_ms, render: row => <span className="tabular font-mono text-[12.5px]">{formatMs(row.p95_latency_ms)}</span> },
              { label: 'Cost', align: 'right', width: '90px', sortValue: row => numeric(row.estimated_cost), render: row => <span className="tabular font-mono text-[12.5px]">{formatMoney(row.estimated_cost)}</span> },
            ]}
          />
        </section>

        <section className="min-w-0 rounded-[8px] border border-[#292929] bg-[#101012] p-5">
          <div className="mb-4">
            <h2 className="text-[15px] font-semibold text-fg">Provider health</h2>
            <p className="mt-1 text-[12.5px] text-fg-subtle">Connection status and selected-window usage.</p>
          </div>
          {activeProviders.length === 0 ? (
            <div className="border-t border-[#292929] py-8 text-center text-[13px] text-fg-muted">No configured provider health available.</div>
          ) : (
            <div className="divide-y divide-[#292929] border-t border-[#292929]">
              {activeProviders.map(provider => {
                const status = providerStatusLabel(provider.status)
                return (
                  <div key={provider.provider} className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-3 py-3.5">
                    <ProviderLogo provider={provider.provider} />
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-medium text-fg">{providerDisplayName(provider.provider, provider.display_name)}</div>
                      <div className="mt-0.5 text-[12px] text-fg-subtle">{formatNumber(provider.calls)} calls · p95 {formatMs(provider.p95_latency_ms)}</div>
                    </div>
                    <span className={cn('text-right text-[12.5px] font-medium whitespace-nowrap', providerStatusClass(status))}>{status}</span>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* 6. Execution Activity */}
      <section className="border-t border-line pt-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-fg">Execution activity</h2>
          <span className="tabular font-mono text-[12px] text-fg-subtle">{formatNumber(total)} executions</span>
        </div>
        {total === 0 ? (
          <div className="py-5 text-[13px] text-fg-muted">No activity in the selected window.</div>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[680px]">
              {Array.from({ length: 7 }, (_, dayIndex) => {
                const day = new Date()
                day.setHours(0, 0, 0, 0)
                day.setDate(day.getDate() - (6 - dayIndex))
                const dayName = day.toLocaleDateString(undefined, { weekday: 'short' })
                const counts = Array.from({ length: 24 }, (_, hour) =>
                  traces.reduce((count, trace) => {
                    const started = new Date(trace.started_at)
                    return count + (started.getFullYear() === day.getFullYear() && started.getMonth() === day.getMonth() && started.getDate() === day.getDate() && started.getHours() === hour ? 1 : 0)
                  }, 0),
                )
                const maxCount = Math.max(...counts, 1)
                return (
                  <div key={dayIndex} className="grid grid-cols-[44px_repeat(24,minmax(18px,1fr))] gap-1 py-0.5">
                    <span className="text-[11.5px] text-fg-muted">{dayName}</span>
                    {counts.map((count, hour) => (
                      <button key={hour} type="button" title={`${dayName} ${hour}:00 · ${count} executions`} onClick={() => onFilterTraces({})} className="h-3.5 cursor-pointer rounded-[2px] border border-line/40 hover:border-line-strong" style={{ background: count === 0 ? 'var(--surface-2)' : `rgba(96, 165, 250, ${0.18 + (count / maxCount) * 0.82})` }} aria-label={`${dayName} ${hour}:00, ${count} executions`} />
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
