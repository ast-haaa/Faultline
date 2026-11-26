import {
  Activity,
  AlertOctagon,
  ArrowRight,
  BellRing,
  CheckCircle2,
  ChevronDown,
  Coins,
  Cpu,
  Gauge,
  Plug,
  Radio,
  Timer,
  Waypoints,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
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
import type { LiveEventRecord, Section } from '../appTypes'
import { Badge, StatusBadge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, EmptyState, Meter, Skeleton } from '../components/ui/Card'
import { axisProps, ChartTooltip, gridProps } from '../components/ui/Chart'
import { Segmented } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { CostCenterSummary, ModelUsage, OverviewData, ProviderHealth, TraceSummary } from '../types'
import {
  formatCompact,
  formatMoney,
  formatMs,
  formatNumber,
  formatPercent,
  formatRelative,
  numeric,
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

type MetricTab = 'volume' | 'latency' | 'tokens' | 'cost'

export function OverviewPage({
  loaded,
  traces,
  range,
  overview,
  providers,
  models,
  costs,
  liveEvents,
  pendingApprovals,
  firingAlerts,
  onTrace,
  onSection,
  onFilterTraces,
}: {
  loaded: boolean
  traces: TraceSummary[]
  range: TimeRange
  overview: OverviewData | null
  providers: ProviderHealth[]
  models: ModelUsage[]
  costs: CostCenterSummary | null
  liveEvents: LiveEventRecord[]
  pendingApprovals: number
  firingAlerts: number
  onTrace: (traceId: string) => void
  onSection: (section: Section) => void
  onFilterTraces: (filters: TraceFilters) => void
}) {
  const [metricTab, setMetricTab] = useState<MetricTab>('volume')
  const [showDetails, setShowDetails] = useState(false)

  const series = useMemo(() => buildSeries(traces, range), [traces, range])
  const issues = useMemo(() => groupIssues(traces), [traces])
  const rangeTitle = TIME_RANGES.find(item => item.value === range)?.title ?? ''

  const total = traces.length
  const errors = traces.filter(trace => trace.status === 'failed').length
  const errorRate = total ? errors / total : 0
  const durations = traces.map(traceDuration).filter(Boolean)
  const p95 = percentile(durations, 95)
  const p50 = percentile(durations, 50)
  const tokens = traces.reduce((sum, trace) => sum + numeric(trace.total_tokens), 0)
  const cost = traces.reduce((sum, trace) => sum + numeric(trace.estimated_cost), 0)
  const attention = firingAlerts + pendingApprovals + issues.length

  if (!loaded) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl" />
        </div>
      </div>
    )
  }

  const activeProviders = providers.filter(
    provider => provider.status !== 'not_configured' && provider.status !== 'planned',
  )
  const idleProviders = providers.length - activeProviders.length
  const topModels = [...models]
    .sort((a, b) => numeric(b.estimated_cost) - numeric(a.estimated_cost) || numeric(b.total_tokens) - numeric(a.total_tokens))
    .slice(0, 6)
  const maxModelCost = Math.max(...topModels.map(model => numeric(model.estimated_cost)), 0)
  const maxModelTokens = Math.max(...topModels.map(model => numeric(model.total_tokens)), 0)

  return (
    <div className="flex min-w-0 flex-col gap-6 animate-fade-in">
      {/* 1. Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-fg">Overview</h1>
          <p className="mt-0.5 text-xs text-fg-subtle">
            Execution telemetry and failure diagnosis for the {rangeTitle.toLowerCase()}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            icon={<Plug className="size-3.5" strokeWidth={1.5} />}
            onClick={() => onSection('connect')}
          >
            Connect SDK
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<Waypoints className="size-3.5" strokeWidth={1.5} />}
            onClick={() => onFilterTraces({})}
          >
            Explore Traces
          </Button>
        </div>
      </div>

      {/* 2. Compact Onboarding / Zero-data notice (Replaces oversized empty container) */}
      {total === 0 && (
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 rounded-lg border border-line/60 bg-surface-2/30 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5">
            <Waypoints className="size-4 text-fg-subtle shrink-0" strokeWidth={1.5} />
            <span className="text-fg-muted">
              No traces recorded in <span className="font-medium text-fg">{rangeTitle.toLowerCase()}</span>.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="xs" variant="secondary" onClick={() => onFilterTraces({})}>
              View historical traces
            </Button>
            <Button size="xs" variant="ghost" onClick={() => onSection('connect')}>
              Send first trace →
            </Button>
          </div>
        </div>
      )}

      {/* 3. Compact Horizontal Metrics Strip */}
      <div className="rounded-xl border border-line/60 bg-surface/40 backdrop-blur-xs p-1">
        <div className="grid grid-cols-2 divide-y divide-line/40 sm:grid-cols-3 sm:divide-y-0 sm:divide-x md:grid-cols-6 divide-line/40">
          {/* Traces */}
          <MetricCell
            label="Traces"
            value={formatNumber(total)}
            sub={`${formatNumber(total - errors)} ok · ${formatNumber(errors)} err`}
            onClick={() => onFilterTraces({})}
          />

          {/* Error Rate */}
          <MetricCell
            label="Error Rate"
            value={formatPercent(errorRate)}
            sub={errors > 0 ? `${errors} failed runs` : 'No failures'}
            highlight={errorRate > 0.05 ? 'danger' : errorRate > 0 ? 'warning' : undefined}
            onClick={() => onFilterTraces({ status: 'failed' })}
          />

          {/* Latency */}
          <MetricCell
            label="p95 Latency"
            value={formatMs(p95)}
            sub={`p50 ${formatMs(p50)}`}
          />

          {/* Tokens */}
          <MetricCell
            label="Tokens"
            value={formatCompact(tokens)}
            sub={`${formatNumber(overview?.total_tokens ?? tokens)} total`}
          />

          {/* Cost */}
          <MetricCell
            label="Est. Cost"
            value={formatMoney(cost)}
            sub={costs ? `${formatPercent(costs.budget_used)} budget` : 'all models'}
            onClick={() => onSection('settings')}
          />

          {/* Attention */}
          <MetricCell
            label="Attention"
            value={formatNumber(attention)}
            sub={`${firingAlerts} alerts · ${pendingApprovals} apprv`}
            highlight={firingAlerts > 0 ? 'danger' : pendingApprovals > 0 ? 'warning' : undefined}
            onClick={() => onSection(firingAlerts ? 'guardrails' : pendingApprovals ? 'guardrails' : 'traces')}
          />
        </div>
      </div>

      {/* 4. Prominent Interactive Multi-Metric Execution Chart */}
      <div className="rounded-xl border border-line/60 bg-surface/40 p-4 md:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4">
          <div>
            <h2 className="text-sm font-semibold text-fg tracking-tight">Execution Activity</h2>
            <p className="text-xs text-fg-subtle">
              {metricTab === 'volume' && `${formatNumber(total)} total executions (${formatNumber(total - errors)} succeeded, ${formatNumber(errors)} failed)`}
              {metricTab === 'latency' && `p95 latency ${formatMs(p95)} · p50 ${formatMs(p50)} across intervals`}
              {metricTab === 'tokens' && `${formatCompact(tokens)} total tokens consumed across model calls`}
              {metricTab === 'cost' && `${formatMoney(cost)} estimated spend across providers`}
            </p>
          </div>

          <div className="flex items-center gap-3">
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
        </div>

        {total === 0 ? (
          <div className="flex h-56 flex-col items-center justify-center gap-2 text-center">
            <Waypoints className="size-6 text-fg-subtle/40" strokeWidth={1.5} />
            <p className="text-xs font-medium text-fg">No activity recorded for this timeframe</p>
            <p className="text-[11px] text-fg-subtle">Widen your range or run an agent workflow.</p>
          </div>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {metricTab === 'volume' ? (
                <BarChart data={series} barCategoryGap={3} margin={{ top: 8, right: 4, bottom: 0, left: -20 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={40} />
                  <YAxis {...axisProps} allowDecimals={false} width={40} />
                  <Tooltip
                    cursor={{ fill: 'rgba(255, 255, 255, 0.04)' }}
                    content={<ChartTooltip formatter={(v, n) => `${formatNumber(v)} ${n.toLowerCase()}`} />}
                  />
                  <Bar dataKey="ok" name="Success" stackId="runs" fill="#F5F5F5" radius={[0, 0, 0, 0]} maxBarSize={24} />
                  <Bar dataKey="errors" name="Failed" stackId="runs" fill="#EF4444" radius={[2, 2, 0, 0]} maxBarSize={24} />
                </BarChart>
              ) : metricTab === 'latency' ? (
                <AreaChart data={series} margin={{ top: 8, right: 4, bottom: 0, left: -10 }}>
                  <defs>
                    <linearGradient id="latency-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.12} />
                      <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={40} />
                  <YAxis {...axisProps} width={50} tickFormatter={v => formatMs(v)} />
                  <Tooltip
                    content={<ChartTooltip formatter={v => formatMs(v)} />}
                  />
                  <Area
                    type="monotone"
                    dataKey={point => point.runs ? point.p95 : null}
                    name="p95"
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                    fill="url(#latency-grad)"
                    dot={false}
                    connectNulls
                  />
                  <Area
                    type="monotone"
                    dataKey={point => point.runs ? point.avg : null}
                    name="avg"
                    stroke="#71717A"
                    strokeWidth={1.25}
                    strokeDasharray="3 3"
                    fill="transparent"
                    dot={false}
                    connectNulls
                  />
                </AreaChart>
              ) : metricTab === 'tokens' ? (
                <AreaChart data={series} margin={{ top: 8, right: 4, bottom: 0, left: -10 }}>
                  <defs>
                    <linearGradient id="token-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.12} />
                      <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={40} />
                  <YAxis {...axisProps} width={50} tickFormatter={v => formatCompact(v)} />
                  <Tooltip
                    content={<ChartTooltip formatter={v => formatNumber(v) + ' tokens'} />}
                  />
                  <Area
                    type="monotone"
                    dataKey="tokens"
                    name="Tokens"
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                    fill="url(#token-grad)"
                    dot={false}
                  />
                </AreaChart>
              ) : (
                <AreaChart data={series} margin={{ top: 8, right: 4, bottom: 0, left: -10 }}>
                  <defs>
                    <linearGradient id="cost-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.12} />
                      <stop offset="100%" stopColor="#FFFFFF" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={40} />
                  <YAxis {...axisProps} width={50} tickFormatter={v => formatMoney(v)} />
                  <Tooltip
                    content={<ChartTooltip formatter={v => formatMoney(v)} />}
                  />
                  <Area
                    type="monotone"
                    dataKey="cost"
                    name="Cost"
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                    fill="url(#cost-grad)"
                    dot={false}
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* 5. Two Columns: Recent Execution Feed & Failure Summary */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Recent Executions */}
        <div className="rounded-xl border border-line/60 bg-surface/40 p-4 md:p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-line/40">
            <div>
              <h3 className="text-sm font-semibold text-fg">Recent Executions</h3>
              <p className="text-xs text-fg-subtle">Latest agent runs and workflows</p>
            </div>
            <Button
              size="xs"
              variant="ghost"
              className="text-fg-subtle hover:text-fg text-xs"
              onClick={() => onFilterTraces({})}
            >
              All traces <ArrowRight className="size-3 ml-1" />
            </Button>
          </div>

          {traces.length === 0 ? (
            <div className="py-12 text-center text-xs text-fg-subtle">
              No executions yet. Run an agent or test trace to populate this feed.
            </div>
          ) : (
            <ul className="divide-y divide-line/30">
              {traces.slice(0, 6).map(trace => (
                <li key={trace.trace_id}>
                  <button
                    onClick={() => onTrace(trace.trace_id)}
                    className="group flex w-full items-center justify-between gap-3 py-2.5 px-1 text-left transition-colors hover:bg-surface-2/40 rounded-md"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <StatusDot status={trace.status} />
                      <div className="min-w-0">
                        <span className="block truncate text-[12.5px] font-medium text-fg group-hover:text-white">
                          {trace.workflow_name ?? trace.name}
                        </span>
                        {trace.error_message ? (
                          <span className="block truncate text-[11px] text-danger-text">
                            {trace.error_message}
                          </span>
                        ) : (
                          <span className="block truncate text-[11px] text-fg-subtle">
                            {trace.provider ? `${trace.provider} · ` : ''}{trace.model ?? 'execution'}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-right font-mono text-[11px] text-fg-subtle">
                      <span>{formatMs(traceDuration(trace))}</span>
                      <span className="hidden sm:inline opacity-70">
                        {numeric(trace.total_tokens) ? `${formatCompact(trace.total_tokens)}t` : '-'}
                      </span>
                      <span className="w-16 text-right text-fg-muted font-sans text-[11px]">
                        {formatRelative(trace.started_at)}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Failure Summary */}
        <div className="rounded-xl border border-line/60 bg-surface/40 p-4 md:p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-line/40">
            <div>
              <h3 className="text-sm font-semibold text-fg">Failure Summary</h3>
              <p className="text-xs text-fg-subtle">Error clusters from actual executions</p>
            </div>
            {issues.length > 0 && (
              <Button
                size="xs"
                variant="ghost"
                className="text-danger-text hover:text-danger hover:bg-danger-soft text-xs"
                onClick={() => onFilterTraces({ status: 'failed' })}
              >
                Failed traces ({errors}) <ArrowRight className="size-3 ml-1" />
              </Button>
            )}
          </div>

          {issues.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <CheckCircle2 className="size-6 text-success opacity-80 mb-2" strokeWidth={1.5} />
              <p className="text-xs font-semibold text-fg">Zero Failures Detected</p>
              <p className="text-[11px] text-fg-subtle mt-0.5">
                All executions in the {rangeTitle.toLowerCase()} succeeded cleanly.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-line/30">
              {issues.slice(0, 5).map(issue => (
                <li key={issue.key}>
                  <button
                    onClick={() => onTrace(issue.traces[0].trace_id)}
                    className="group flex w-full items-center justify-between gap-3 py-2.5 px-1 text-left transition-colors hover:bg-surface-2/40 rounded-md"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="grid size-6 shrink-0 place-items-center rounded bg-danger-soft text-danger-text">
                        <AlertOctagon className="size-3.5" strokeWidth={1.5} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[12px] font-medium text-fg truncate">
                            {issue.errorType}
                          </span>
                          <span className="text-[11px] text-fg-subtle truncate">
                            in {issue.workflow}
                          </span>
                        </div>
                        <span className="block truncate text-[11px] text-fg-subtle">
                          {issue.message || 'No error message attached'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="rounded bg-danger-soft/60 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-danger-text">
                        {issue.count} {issue.count === 1 ? 'run' : 'runs'}
                      </span>
                      <span className="hidden sm:inline text-xs text-fg-subtle">
                        {formatRelative(issue.lastSeen)}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* 6. Contextual Expandable Section: Model & Provider Breakdown */}
      <div className="border-t border-line/40 pt-2">
        <button
          onClick={() => setShowDetails(!showDetails)}
          className="flex items-center gap-2 py-2 text-xs font-medium text-fg-subtle hover:text-fg transition-colors select-none"
        >
          <ChevronDown
            className={cn('size-3.5 transition-transform duration-200', showDetails && 'rotate-180')}
            strokeWidth={1.5}
          />
          <span>{showDetails ? 'Hide model & provider breakdown' : 'Show model & provider breakdown'}</span>
          <span className="text-[10px] text-fg-subtle/70">
            ({models.length} models · {activeProviders.length} active providers)
          </span>
        </button>

        {showDetails && (
          <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2 animate-fade-in">
            {/* Model Breakdown */}
            <div className="rounded-xl border border-line/60 bg-surface/30 p-4">
              <div className="flex items-center justify-between pb-3 border-b border-line/40">
                <span className="text-xs font-semibold text-fg">Model Usage & Cost</span>
                <Button size="xs" variant="ghost" onClick={() => onSection('settings')}>
                  Settings <ArrowRight className="size-3 ml-1" />
                </Button>
              </div>

              {topModels.length === 0 ? (
                <div className="py-8 text-center text-xs text-fg-subtle">No model calls recorded yet.</div>
              ) : (
                <ul className="mt-3 flex flex-col gap-3">
                  {topModels.map(model => (
                    <li key={`${model.provider}-${model.model}`} className="flex flex-col gap-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-fg truncate">
                          {model.model} <span className="text-fg-subtle font-normal">({model.provider})</span>
                        </span>
                        <span className="font-mono text-fg-muted font-medium">
                          {maxModelCost > 0 ? formatMoney(model.estimated_cost) : `${formatCompact(model.total_tokens)}t`}
                        </span>
                      </div>
                      <Meter
                        value={maxModelCost > 0 ? numeric(model.estimated_cost) : numeric(model.total_tokens)}
                        max={maxModelCost > 0 ? maxModelCost : maxModelTokens}
                      />
                      <div className="flex gap-3 text-[10.5px] text-fg-subtle">
                        <span>{formatNumber(model.calls)} calls</span>
                        <span>{formatCompact(model.total_tokens)} tokens</span>
                        <span>p95 {formatMs(model.p95_latency_ms)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Provider Health & Live Activity */}
            <div className="flex flex-col gap-4">
              <div className="rounded-xl border border-line/60 bg-surface/30 p-4">
                <div className="flex items-center justify-between pb-3 border-b border-line/40">
                  <span className="text-xs font-semibold text-fg">Configured Providers</span>
                  {idleProviders > 0 && (
                    <span className="text-[11px] text-fg-subtle">{idleProviders} unconfigured</span>
                  )}
                </div>
                {activeProviders.length === 0 ? (
                  <div className="py-6 text-center text-xs text-fg-subtle">No active providers.</div>
                ) : (
                  <ul className="mt-2 divide-y divide-line/30">
                    {activeProviders.map(provider => (
                      <li key={provider.provider} className="flex items-center justify-between py-2 text-xs">
                        <div className="flex items-center gap-2">
                          <StatusDot status={provider.status} pulse={provider.status === 'degraded'} />
                          <span className="font-medium text-fg">{provider.display_name}</span>
                        </div>
                        <div className="flex items-center gap-3 font-mono text-[11px] text-fg-subtle">
                          <span>{formatNumber(provider.calls)} calls</span>
                          <span>p95 {formatMs(provider.p95_latency_ms)}</span>
                          <StatusBadge status={provider.status} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Stream events */}
              {liveEvents.length > 0 && (
                <div className="rounded-xl border border-line/60 bg-surface/30 p-4">
                  <div className="flex items-center gap-2 pb-2 text-xs font-semibold text-fg border-b border-line/40">
                    <Radio className="size-3 text-fg-subtle" />
                    <span>Live Stream Events</span>
                  </div>
                  <ul className="mt-2 max-h-36 overflow-y-auto divide-y divide-line/20 text-xs">
                    {liveEvents.slice(0, 6).map((event, i) => (
                      <li key={`${event.at}-${i}`} className="flex items-center justify-between py-1.5">
                        <span className="truncate text-fg-muted font-mono text-[11px]">{event.type}</span>
                        <span className="text-[10px] text-fg-subtle">{formatRelative(event.at)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function MetricCell({
  label,
  value,
  sub,
  highlight,
  onClick,
}: {
  label: string
  value: string
  sub: string
  highlight?: 'danger' | 'warning'
  onClick?: () => void
}) {
  const [pulse, setPulse] = useState(false)

  useEffect(() => {
    setPulse(true)
    const timer = window.setTimeout(() => setPulse(false), 600)
    return () => window.clearTimeout(timer)
  }, [value])

  const content = (
    <div
      className={cn(
        'group flex flex-col p-3 transition-colors',
        onClick && 'cursor-pointer hover:bg-surface-2/40 rounded-lg',
      )}
      onClick={onClick}
    >
      <span className="text-[10.5px] font-medium tracking-[0.06em] uppercase text-fg-subtle select-none">
        {label}
      </span>
      <span
        className={cn(
          'mt-1 font-mono text-xl font-semibold tracking-tight tabular transition-colors duration-300',
          highlight === 'danger'
            ? 'text-danger-text'
            : highlight === 'warning'
              ? 'text-warning-text'
              : 'text-fg',
          pulse && 'opacity-70',
        )}
      >
        {value}
      </span>
      <span className="mt-0.5 truncate text-[11px] text-fg-subtle">{sub}</span>
    </div>
  )

  return content
}
