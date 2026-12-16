import { Activity, AlertTriangle, ArrowUpRight, Bot, CheckCircle2, ChevronRight, Coins, Wrench } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, EmptyState, KeyValue, PageHeader } from '../components/ui/Card'
import { DataTable } from '../components/ui/DataTable'
import { SearchInput } from '../components/ui/Field'
import { Drawer } from '../components/ui/Overlay'
import { StatCard, StatStrip } from '../components/ui/Stat'
import { Segmented } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { AgentSummary, ModelCallRecord, ToolCallRecord, TraceSummary } from '../types'
import { formatCompact, formatMoney, formatMs, formatNumber, formatPercent, formatRelative, numeric } from '../utils/format'

type AgentFilter = 'all' | 'healthy' | 'unhealthy'

export function AgentsPage({
  agents,
  traces,
  modelCalls,
  toolCalls,
  onTrace,
}: {
  agents: AgentSummary[]
  traces: TraceSummary[]
  modelCalls: ModelCallRecord[]
  toolCalls: ToolCallRecord[]
  onTrace: (traceId: string) => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<AgentFilter>('all')
  const [selected, setSelected] = useState<AgentSummary | null>(null)

  const totals = useMemo(() => {
    let calls = 0
    let cost = 0
    let healthyCount = 0
    let unhealthyCount = 0
    let totalSuccess = 0

    for (const agent of agents) {
      calls += agent.model_calls
      cost += numeric(agent.total_cost)
      totalSuccess += agent.success_rate
      const isUnhealthy = agent.success_rate < 0.85 || agent.status === 'failed'
      if (isUnhealthy) {
        unhealthyCount++
      }
      else {
        healthyCount++
      }
    }

    const avgSuccess = agents.length > 0 ? totalSuccess / agents.length : 1
    return { calls, cost, healthyCount, unhealthyCount, avgSuccess }
  }, [agents])

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase()
    return agents.filter((agent) => {
      const isUnhealthy = agent.success_rate < 0.85 || agent.status === 'failed'
      if (filter === 'healthy' && isUnhealthy)
        return false
      if (filter === 'unhealthy' && !isUnhealthy)
        return false
      if (!term)
        return true
      const haystack = `${agent.agent_name} ${agent.role ?? ''} ${agent.model ?? ''} ${agent.provider ?? ''}`.toLowerCase()
      return haystack.includes(term)
    })
  }, [agents, query, filter])

  const agentTraces = useMemo(() => {
    if (!selected)
      return []
    const ids = new Set(
      [...modelCalls, ...toolCalls]
        .filter(call => call.agent_name === selected.agent_name)
        .map(call => call.trace_id),
    )
    return traces.filter(trace => ids.has(trace.trace_id))
  }, [selected, modelCalls, toolCalls, traces])

  const agentModels = useMemo(() => {
    if (!selected)
      return []
    return [...new Set(modelCalls.filter(call => call.agent_name === selected.agent_name).map(call => call.model).filter(Boolean))]
  }, [selected, modelCalls])

  const agentTools = useMemo(() => {
    if (!selected)
      return []
    return [...new Set(toolCalls.filter(call => call.agent_name === selected.agent_name).map(call => call.tool_name).filter(Boolean))]
  }, [selected, toolCalls])

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      <PageHeader
        title="Agents"
        description={`${agents.length} monitored ${agents.length === 1 ? 'agent' : 'agents'} across recorded execution traces. Select any agent to inspect runs, models, and tools.`}
        actions={(
          <div className="flex flex-wrap items-center gap-2.5">
            <Segmented
              size="sm"
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: `All (${agents.length})` },
                { value: 'healthy', label: `Healthy (${totals.healthyCount})` },
                { value: 'unhealthy', label: `Degraded (${totals.unhealthyCount})` },
              ]}
            />
            <SearchInput
              className="w-64"
              value={query}
              onChange={setQuery}
              placeholder="Search agents, models, roles..."
            />
          </div>
        )}
      />

      {/* Individual Spacious KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Registered Agents" icon={<Bot />} value={formatNumber(agents.length)} sub={`${totals.healthyCount} healthy`} />
        <StatCard label="Model Calls" icon={<Activity />} value={formatNumber(totals.calls)} sub="Across active agents" />
        <StatCard
          label="Avg Success Rate"
          icon={<CheckCircle2 />}
          value={agents.length ? formatPercent(totals.avgSuccess) : '-'}
          tone={agents.length && totals.avgSuccess < 0.9 ? 'warning' : 'neutral'}
          sub="Mean completion reliability"
        />
        <StatCard label="Cumulative Spend" icon={<Coins />} value={totals.cost ? formatMoney(totals.cost) : '-'} sub="Estimated token cost" />
        <StatCard
          label="Needs Attention"
          icon={<AlertTriangle />}
          value={formatNumber(totals.unhealthyCount)}
          tone={totals.unhealthyCount > 0 ? 'danger' : 'neutral'}
          sub="Success < 85% or failed"
        />
      </div>

      {agents.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Bot />}
            title="No agents monitored yet"
            detail="Agents register automatically once spans carry gen_ai.agent.name or a Faultline SDK agent context."
          />
        </Card>
      ) : (
        <Card flush title="Agent Directory">
          <DataTable
            rows={filtered}
            rowKey={agent => agent.agent_id}
            minWidth={900}
            onRow={agent => setSelected(agent)}
            selectedRow={agent => selected?.agent_id === agent.agent_id}
            rowClassName={agent =>
              cn(
                (agent.success_rate < 0.7 || agent.status === 'failed') && 'shadow-[inset_3px_0_0_var(--danger)] bg-danger-soft/5',
              )}
            empty={(
              <EmptyState
                title="No matching agents"
                detail="Try clearing your search query or switching health filters."
                action={query || filter !== 'all' ? <Button size="sm" variant="secondary" onClick={() => { setQuery(''); setFilter('all') }}>Clear filters</Button> : undefined}
              />
            )}
            columns={[
              {
                label: 'Agent',
                sortValue: row => row.agent_name,
                render: row => (
                  <div className="flex items-center gap-3 py-0.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-surface-2 text-fg-muted">
                      <Bot className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[14px] font-medium text-fg">
                          {row.agent_name}
                        </span>
                        <StatusDot status={row.status} pulse={row.status === 'running'} />
                      </div>
                      <div className="mt-0.5 truncate text-[12.5px] text-fg-subtle">
                        {row.role || 'Autonomous worker'}
                      </div>
                    </div>
                  </div>
                ),
              },
              {
                label: 'Model / Provider',
                sortValue: row => row.model ?? row.provider ?? '',
                render: row => (
                  <span className="truncate font-mono text-[13px] text-fg-muted" title={row.model ?? row.provider ?? ''}>
                    {row.model ?? row.provider ?? '-'}
                  </span>
                ),
              },
              {
                label: 'Calls',
                align: 'right',
                sortValue: row => row.model_calls,
                render: row => (
                  <div className="tabular text-right">
                    <span className="font-mono text-[13.5px] font-medium text-fg">{formatNumber(row.model_calls)}</span>
                    {row.total_tokens > 0 && (
                      <span className="ml-1.5 text-[12px] text-fg-subtle" title={`${formatNumber(row.total_tokens)} tokens`}>
                        ({formatCompact(row.total_tokens)})
                      </span>
                    )}
                  </div>
                ),
              },
              {
                label: 'Success Rate',
                align: 'right',
                sortValue: row => row.success_rate,
                render: (row) => {
                  const rate = row.success_rate
                  const tone = rate < 0.7 ? 'danger' : rate < 0.9 ? 'warning' : 'healthy'
                  return (
                    <div className="inline-flex items-center justify-end gap-3">
                      <span
                        className={cn(
                          'tabular font-mono text-[13px] font-semibold',
                          tone === 'danger' && 'text-danger-text',
                          tone === 'warning' && 'text-warning-text',
                          tone === 'healthy' && 'text-fg',
                        )}
                      >
                        {formatPercent(rate)}
                      </span>
                      <div className="h-2 w-16 overflow-hidden rounded-full bg-surface-3">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all duration-300',
                            tone === 'danger' ? 'bg-danger' : tone === 'warning' ? 'bg-warning' : 'bg-fg',
                          )}
                          style={{ width: `${Math.max(rate * 100, 3)}%` }}
                        />
                      </div>
                    </div>
                  )
                },
              },
              {
                label: 'Avg Latency',
                align: 'right',
                sortValue: row => row.avg_latency_ms,
                render: row => <span className="tabular font-mono text-[13.5px] text-fg-muted">{formatMs(row.avg_latency_ms)}</span>,
              },
              {
                label: 'Cost',
                align: 'right',
                sortValue: row => numeric(row.total_cost),
                render: row => (
                  <span className="tabular font-mono text-[13.5px] font-medium text-fg">
                    {numeric(row.total_cost) ? formatMoney(row.total_cost) : '-'}
                  </span>
                ),
              },
              {
                label: 'Tools',
                align: 'right',
                sortValue: row => row.tools_available,
                render: row => (
                  <span className="inline-flex items-center gap-1 text-[13px] text-fg-subtle">
                    <Wrench className="size-3.5" />
                    <span className="tabular font-mono">{row.tools_available}</span>
                  </span>
                ),
              },
              {
                label: '',
                width: '40px',
                align: 'right',
                render: () => (
                  <ChevronRight className="size-4 text-fg-subtle opacity-40 transition-opacity group-hover:opacity-100" />
                ),
              },
            ]}
          />
        </Card>
      )}

      {/* Agent Inspection Drawer */}
      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.agent_name ?? 'Agent details'}
        description={selected?.role ?? 'Execution profile, models, toolset, and recent traces'}
        width="max-w-2xl"
      >
        {selected && (
          <div className="flex flex-col gap-6">
            <StatStrip
              items={[
                { label: 'LLM Calls', value: formatNumber(selected.model_calls) },
                { label: 'Tokens', value: formatCompact(selected.total_tokens) },
                { label: 'Spend', value: numeric(selected.total_cost) ? formatMoney(selected.total_cost) : '-' },
                {
                  label: 'Success',
                  value: formatPercent(selected.success_rate),
                  tone: selected.success_rate < 0.9 ? 'warning' : undefined,
                },
                { label: 'Avg Latency', value: formatMs(selected.avg_latency_ms) },
              ]}
            />

            <KeyValue
              rows={[
                [
                  'Status',
                  (
                    <span className="inline-flex items-center gap-2 font-medium">
                      <StatusDot status={selected.status} pulse={selected.status === 'running'} />
                      <span>{selected.status}</span>
                    </span>
                  ),
                ],
                ['Provider', selected.provider ?? '-'],
                [
                  'Models Used',
                  agentModels.length > 0
                    ? (
                        <span className="flex flex-wrap gap-1.5">
                          {agentModels.map(model => (
                            <Badge key={model} outline className="font-mono">
                              {model}
                            </Badge>
                          ))}
                        </span>
                      )
                    : (selected.model ?? '-'),
                ],
                [
                  'Tools Invoked',
                  agentTools.length > 0
                    ? (
                        <span className="flex flex-wrap gap-1.5">
                          {agentTools.map(tool => (
                            <Badge key={tool} outline className="font-mono">
                              {tool}
                            </Badge>
                          ))}
                        </span>
                      )
                    : `${selected.tools_available} configured`,
                ],
                [
                  'Memory Permissions',
                  selected.memory_permissions.length > 0 ? selected.memory_permissions.join(', ') : 'None recorded',
                ],
                ['Current Task', selected.current_task || 'Idle'],
              ]}
            />

            <div>
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-fg">Recent Execution Traces</h3>
                <span className="text-[12.5px] text-fg-subtle">{agentTraces.length} recorded</span>
              </div>
              <Card flush>
                <DataTable
                  rows={agentTraces.slice(0, 30)}
                  rowKey={row => row.trace_id}
                  minWidth={440}
                  onRow={(row) => {
                    setSelected(null)
                    onTrace(row.trace_id)
                  }}
                  empty={<EmptyState title="No traces in the current window" />}
                  columns={[
                    {
                      label: 'Trace / Workflow',
                      render: row => (
                        <span className="flex items-center gap-2.5">
                          <StatusDot status={row.status} />
                          <span className="text-[13.5px] font-medium text-fg">
                            {row.workflow_name ?? row.name ?? row.trace_id}
                          </span>
                        </span>
                      ),
                    },
                    {
                      label: 'Duration',
                      align: 'right',
                      render: row => <span className="tabular font-mono text-[13px] text-fg-muted">{formatMs(row.duration_ms)}</span>,
                    },
                    {
                      label: 'Started',
                      align: 'right',
                      render: row => <span className="text-[12.5px] text-fg-subtle">{formatRelative(row.started_at)}</span>,
                    },
                  ]}
                />
              </Card>
            </div>

            {agentTraces[0] && (
              <Button
                className="self-start"
                variant="primary"
                icon={<ArrowUpRight />}
                onClick={() => {
                  const id = agentTraces[0].trace_id
                  setSelected(null)
                  onTrace(id)
                }}
              >
                Open latest trace
              </Button>
            )}
          </div>
        )}
      </Drawer>
    </div>
  )
}
