import {
  Activity,
  AlertOctagon,
  ArrowRight,
  BellRing,
  CheckCircle2,
  Coins,
  Cpu,
  ExternalLink,
  GitFork,
  Plug,
  Radio,
  RotateCcw,
  Timer,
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
import type { DataScope } from '../components/layout/Topbar'
import { Badge, StatusBadge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, EmptyState, Meter, PageHeader, Skeleton } from '../components/ui/Card'
import { axisProps, ChartTooltip, gridProps } from '../components/ui/Chart'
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

export function OverviewPage({
  loaded,
  traces,
  range,
  scope = 'all',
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
    provider => provider.status !== 'not_configured' && provider.status !== 'planned',
  )
  const topModels = [...models]
    .sort((a, b) => numeric(b.estimated_cost) - numeric(a.estimated_cost) || numeric(b.total_tokens) - numeric(a.total_tokens))
    .slice(0, 5)
  const maxModelCost = Math.max(...topModels.map(model => numeric(model.estimated_cost)), 0)
  const maxModelTokens = Math.max(...topModels.map(model => numeric(model.total_tokens)), 0)
  const maxRecentDuration = Math.max(...traces.slice(0, 8).map(t => traceDuration(t)), 1)

  const scopeBadge = scope === 'demo' || (total > 0 && demoCount === total)
    ? <Badge tone="warning" dot title="Showing sample demonstration runs generated locally">Demo dataset ({formatNumber(demoCount)})</Badge>
    : demoCount > 0 && realCount > 0
      ? <Badge outline dot title={`${realCount} real executions and ${demoCount} demo traces`}>Mixed · {formatNumber(realCount)} real / {formatNumber(demoCount)} demo</Badge>
      : realCount > 0
        ? <Badge tone="success" dot title="Showing verified agent execution traces">Live telemetry</Badge>
        : null

  return (
    <div className="flex min-w-0 flex-col gap-6 animate-fade-in">
      {/* 1. Mission Control Header */}
      <PageHeader
        title="Mission Control"
        badge={scopeBadge}
        description={`Real-time execution health, agent topology, and failure attribution across ${rangeTitle.toLowerCase()}.`}
        actions={(
          <>
            {latestFailure && (
              <Button
                size="sm"
                variant="danger"
                icon={<AlertOctagon strokeWidth={1.6} />}
                onClick={() => onTrace(latestFailure.trace_id)}
              >
                Inspect Latest Failure
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              icon={<Plug strokeWidth={1.6} />}
              onClick={() => onSection('connect')}
            >
              Connect SDK
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={<Waypoints strokeWidth={1.6} />}
              onClick={() => onFilterTraces({})}
            >
              Trace Debugger
            </Button>
          </>
        )}
      />

      {/* 2. Compact Zero-Data Onboarding Notice */}
      {total === 0 && (
        <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-line bg-surface px-5 py-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-fg-subtle">
              <Waypoints className="size-4.5" strokeWidth={1.6} />
            </span>
            <div>
              <div className="text-[14px] font-medium text-fg">
                No traces recorded in {rangeTitle.toLowerCase()}
              </div>
              <div className="text-[13px] text-fg-muted">
                Inspect earlier runs in Traces or connect your Python/TypeScript runtime via Faultline SDK or OTLP.
              </div>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => onFilterTraces({})}>
              Historical traces
            </Button>
            <Button size="sm" variant="primary" onClick={() => onSection('connect')}>
              Send first trace →
            </Button>
          </div>
        </div>
      )}

      {/* 3. Hairline Telemetry Spine (replaces 6 identical cards) */}
      <MetricRail
        items={[
          {
            label: 'Executions',
            icon: <Activity />,
            value: formatNumber(total),
            sub: `${formatNumber(total - errors)} ok · ${formatNumber(errors)} failed`,
            spark: windowSeries.map(p => p.runs),
            sparkColor: 'var(--chart-1)',
            tooltip: 'Total traced executions in the selected window & data scope. Click to view traces.',
            onClick: () => onFilterTraces({}),
          },
          {
            label: 'Success Rate',
            icon: <CheckCircle2 />,
            value: total ? formatPercent(successRate) : '—',
            sub: errors > 0 ? `${formatNumber(errors)} failed runs` : 'All executions passing',
            tone: total === 0 ? 'neutral' : successRate < 0.9 ? 'danger' : successRate < 0.98 ? 'warning' : 'success',
            spark: windowSeries.map(p => (p.runs ? Math.round(((p.runs - p.errors) / p.runs) * 100) : 0)),
            sparkColor: errors > 0 ? 'var(--warning)' : 'var(--success)',
            tooltip: 'Percentage of traced runs finishing without errors. Click to filter failed traces.',
            onClick: () => onFilterTraces(errors > 0 ? { status: 'failed' } : {}),
          },
          {
            label: 'p95 Latency',
            icon: <Timer />,
            value: total ? formatMs(p95) : '—',
            sub: total ? `Median p50 ${formatMs(p50)}` : 'No timing data',
            spark: windowSeries.map(p => p.p95),
            sparkColor: 'var(--chart-2)',
            tooltip: '95th percentile end-to-end duration in the selected window.',
            onClick: () => onSection('traces'),
          },
          {
            label: 'Token Volume',
            icon: <Cpu />,
            value: formatCompact(tokens),
            sub: `${formatNumber(overview?.total_tokens ?? tokens)} total cumulative`,
            spark: windowSeries.map(p => p.tokens),
            sparkColor: 'var(--chart-2)',
            tooltip: 'Combined prompt, completion, cached & reasoning tokens. Click for Models.',
            onClick: () => onSection('settings', 'models'),
          },
          {
            label: 'Est. Spend',
            icon: <Coins />,
            value: formatMoney(cost),
            sub: costs?.budget_settings?.monthly_budget
              ? `${formatPercent(costs.budget_used)} of ${formatMoney(Number(costs.budget_settings.monthly_budget))} cap`
              : `${models.length} active models`,
            spark: windowSeries.map(p => p.cost),
            sparkColor: 'var(--chart-1)',
            tooltip: 'Estimated LLM cost attributed from recorded token pricing. Click for Cost Attribution.',
            onClick: () => onSection('settings', 'costs'),
          },
          {
            label: 'Governance',
            icon: <BellRing />,
            value: formatNumber(attention),
            sub: `${firingAlerts} alerts · ${pendingApprovals} approvals · ${activeHaltCount} halts`,
            tone: firingAlerts > 0 || activeHaltCount > 0 ? 'danger' : pendingApprovals > 0 || issues.length > 0 ? 'warning' : 'neutral',
            tooltip: 'Active alerts, pending human approvals, halts, and failure clusters.',
            onClick: () => onSection('guardrails', pendingApprovals > 0 ? 'approvals' : firingAlerts > 0 ? 'alerts' : 'guardrails'),
          },
        ]}
      />

      {/* 4. Asymmetric Hero Mission Workspace: Telemetry Canvas + Interactive Execution Topology */}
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
              <div className="h-[310px] w-full pt-1">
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
                    height={320}
                    graph={topologyGraph}
                    selectedNode={selectedNode?.id ?? ''}
                    onSelect={node => setSelectedNode(node)}
                    onClear={() => setSelectedNode(null)}
                  />
                }
              >
                <ExecutionTopology3D
                  height={320}
                  graph={topologyGraph}
                  selectedNode={selectedNode?.id ?? ''}
                  onSelect={node => setSelectedNode(node)}
                  fallback={
                    <WorkflowGraphView
                      compact
                      height={320}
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
                height={320}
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

      {/* 5. Execution Activity Heatmap */}
      <Card
        title="Execution Activity"
        description="Recorded starts grouped by weekday and hour in the selected data window."
        actions={<span className="font-mono text-[12px] text-fg-subtle">{formatNumber(total)} executions</span>}
      >
        <div className="overflow-x-auto pb-1">
          <div className="min-w-[760px]">
            <div className="mb-2 grid grid-cols-[44px_repeat(24,minmax(18px,1fr))] gap-1 text-[10.5px] text-fg-subtle">
              <span />
              {Array.from({ length: 24 }, (_, hour) => (
                <span key={hour} className={hour % 3 === 0 ? 'text-center' : 'text-center text-transparent'}>
                  {hour % 3 === 0 ? hour : '.'}
                </span>
              ))}
            </div>
            {Array.from({ length: 7 }, (_, dayIndex) => {
              const day = new Date()
              day.setHours(0, 0, 0, 0)
              day.setDate(day.getDate() - (6 - dayIndex))
              const dayName = day.toLocaleDateString(undefined, { weekday: 'short' })
              const counts = Array.from({ length: 24 }, (_, hour) =>
                traces.reduce((count, trace) => {
                  const started = new Date(trace.started_at)
                  return count + (started.getFullYear() === day.getFullYear()
                    && started.getMonth() === day.getMonth()
                    && started.getDate() === day.getDate()
                    && started.getHours() === hour ? 1 : 0)
                }, 0),
              )
              const maxCount = Math.max(...counts, 1)
              return (
                <div key={dayIndex} className="grid grid-cols-[44px_repeat(24,minmax(18px,1fr))] gap-1">
                  <span className="py-0.5 text-[11.5px] text-fg-muted">{dayName}</span>
                  {counts.map((count, hour) => {
                    const intensity = count === 0 ? 0 : 0.18 + (count / maxCount) * 0.82
                    return (
                      <button
                        type="button"
                        key={hour}
                        title={`${dayName} ${hour}:00 · ${count} execution${count === 1 ? '' : 's'}`}
                        onClick={() => onFilterTraces({})}
                        className="h-5 cursor-pointer rounded-[4px] border border-line/40 transition-transform duration-150 hover:scale-125 hover:border-line-strong"
                        style={{ background: count === 0 ? 'var(--surface-2)' : `rgba(96, 165, 250, ${intensity})` }}
                        aria-label={`${dayName} ${hour}:00, ${count} executions`}
                      />
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </Card>

      {/* 6. Operational Investigation Row: Hotspots + Live Feed + Model Economics */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Failure Hotspots */}
        <Card
          flush
          title="Failure Hotspots"
          description={issues.length ? `${issues.length} distinct error pattern${issues.length === 1 ? '' : 's'}` : 'Zero failures'}
          actions={issues.length > 0 && (
            <Button size="xs" variant="ghost" onClick={() => onFilterTraces({ status: 'failed' })}>
              Filter failed <ArrowRight className="size-3" />
            </Button>
          )}
        >
          {issues.length === 0 ? (
            <EmptyState
              className="py-10"
              icon={<CheckCircle2 strokeWidth={1.6} className="text-success-text" />}
              title="No active failures"
              detail="All traced runs in this window completed without errors."
            />
          ) : (
            <ul className="divide-y divide-line">
              {issues.slice(0, 6).map(issue => {
                const latest = issue.traces[0]
                return (
                <li key={issue.key} className="group transition-colors hover:bg-surface-2/45">
                  <button
                    type="button"
                    disabled={!latest}
                    onClick={() => latest && onTrace(latest.trace_id)}
                    className="flex w-full cursor-pointer items-start justify-between gap-3 px-4 py-3 text-left"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="size-2 shrink-0 rounded-full bg-danger" />
                        <span className="truncate text-[13.5px] font-medium text-fg">{issue.errorType}</span>
                      </div>
                      <p className="mt-1 truncate font-mono text-[11.5px] text-fg-muted">{issue.message}</p>
                      <div className="mt-1.5 flex items-center gap-2 text-[11.5px] text-fg-subtle">
                        <span className="truncate">{issue.workflow}</span>
                        <span>·</span>
                        <span>{formatRelative(issue.lastSeen)}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge tone="danger" className="tabular font-mono">{issue.count}×</Badge>
                      <span className="text-[11px] font-medium text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100">
                        Debug →
                      </span>
                    </div>
                  </button>
                </li>
                )
              })}
            </ul>
          )}
        </Card>

        {/* Live Telemetry & Recent Executions */}
        <Card
          flush
          title="Recent Executions"
          description={liveEvents.length > 0 ? `${liveEvents.length} live SSE events received` : 'Click any trace to inspect spans'}
          actions={(
            <Button size="xs" variant="ghost" onClick={() => onFilterTraces({})}>
              All runs <ArrowRight className="size-3" />
            </Button>
          )}
        >
          {liveEvents.length > 0 && (
            <div className="border-b border-line bg-surface-2/35 px-4 py-2">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium tracking-wide uppercase text-success-text">
                <Radio className="size-3 animate-live" />
                Latest Live Stream
              </div>
              <div className="flex flex-wrap gap-1.5">
                {liveEvents.slice(0, 3).map((ev, idx) => (
                  <button
                    key={`${ev.at}-${idx}`}
                    type="button"
                    disabled={!ev.trace_id}
                    onClick={() => ev.trace_id && onTrace(ev.trace_id)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-0.5 font-mono text-[11px] text-fg-muted',
                      ev.trace_id && 'cursor-pointer hover:border-line-strong hover:text-fg',
                    )}
                  >
                    <span>{ev.type}</span>
                    {ev.trace_id && <span className="text-fg-subtle">{shortId(ev.trace_id)}</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          {traces.length === 0 ? (
            <EmptyState
              className="py-10"
              icon={<Waypoints strokeWidth={1.6} />}
              title="No traces yet"
              detail="Recent runs appear here automatically via live stream."
            />
          ) : (
            <ul className="divide-y divide-line">
              {traces.slice(0, 7).map(trace => {
                const dur = traceDuration(trace)
                const barPct = Math.max(4, Math.min(100, (dur / maxRecentDuration) * 100))
                return (
                  <li key={trace.trace_id}>
                    <button
                      type="button"
                      onClick={() => onTrace(trace.trace_id)}
                      className="group flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2/50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <StatusDot status={trace.status} pulse={trace.status === 'running'} />
                          <span className="truncate text-[13.5px] font-medium text-fg">
                            {trace.workflow_name ?? trace.name}
                          </span>
                          {trace.is_demo && <Badge outline className="px-1 py-0 text-[10px]">demo</Badge>}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11.5px] text-fg-subtle">
                          <span className="font-mono">{shortId(trace.trace_id)}</span>
                          {trace.model && (
                            <>
                              <span>·</span>
                              <span className="truncate font-mono">{trace.model}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{formatRelative(trace.started_at)}</span>
                        </div>
                      </div>
                      <div className="flex w-24 shrink-0 flex-col items-end gap-1">
                        <div className="flex items-center gap-2 font-mono text-[12px] text-fg tabular">
                          <span>{formatMs(dur)}</span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-surface-3">
                          <div
                            className={cn('h-full rounded-full', trace.status === 'failed' ? 'bg-danger' : 'bg-fg-muted')}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        {/* Models & Provider Health Matrix */}
        <Card
          title="Models & Provider Health"
          description={topModels.length ? `${topModels.length} models active · ${activeProviders.length} providers wired` : 'No model metrics yet'}
          actions={(
            <Button size="xs" variant="ghost" onClick={() => onSection('settings', 'models')}>
              Inspect <ArrowRight className="size-3" />
            </Button>
          )}
        >
          <div className="flex flex-col gap-5">
            {topModels.length === 0 ? (
              <div className="py-4 text-center text-[13px] text-fg-muted">No model usage recorded in this window.</div>
            ) : (
              <ul className="flex flex-col gap-3.5">
                {topModels.map(model => (
                  <li key={`${model.provider}-${model.model}`} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="truncate font-medium text-fg">
                        {model.model} <span className="font-normal text-fg-subtle">({model.provider})</span>
                      </span>
                      <span className="tabular font-mono text-[12px] font-medium text-fg">
                        {maxModelCost > 0 ? formatMoney(model.estimated_cost) : `${formatCompact(model.total_tokens)}t`}
                      </span>
                    </div>
                    <Meter
                      value={maxModelCost > 0 ? numeric(model.estimated_cost) : numeric(model.total_tokens)}
                      max={maxModelCost > 0 ? maxModelCost : maxModelTokens}
                    />
                    <div className="flex items-center justify-between font-mono text-[11px] text-fg-subtle">
                      <span>{formatNumber(model.calls)} calls · {formatCompact(model.total_tokens)} tok</span>
                      <span>p95 {formatMs(model.p95_latency_ms)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {activeProviders.length > 0 && (
              <div className="border-t border-line pt-3.5">
                <div className="mb-2.5 text-[11px] font-medium tracking-[0.05em] uppercase text-fg-subtle">
                  Configured Providers
                </div>
                <div className="flex flex-wrap gap-2">
                  {activeProviders.map(provider => (
                    <div
                      key={provider.provider}
                      className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface-2/50 px-2.5 py-1.5 text-[12px]"
                    >
                      <StatusDot status={provider.status} pulse={provider.status === 'degraded'} />
                      <span className="font-medium text-fg">{provider.display_name}</span>
                      <StatusBadge status={provider.status} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
