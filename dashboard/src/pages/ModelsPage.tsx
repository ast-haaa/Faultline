import { Cpu } from 'lucide-react'
import { useState } from 'react'
import { Badge, CostStatusBadge, StatusBadge, StatusDot } from '../components/ui/Badge'
import { Card, EmptyState, Meter, PageHeader } from '../components/ui/Card'
import { DataTable } from '../components/ui/DataTable'
import { cn } from '../lib/utils'
import type { ModelCallRecord, ModelUsage, ProviderHealth } from '../types'
import { formatCompact, formatMoney, formatMs, formatNumber, formatPercent, formatRelative, numeric } from '../utils/format'

export function ModelsPage({ providers, models, modelCalls, onTrace }: { providers: ProviderHealth[]; models: ModelUsage[]; modelCalls: ModelCallRecord[]; onTrace: (traceId: string) => void }) {
  const [showIdle, setShowIdle] = useState(false)
  const active = providers.filter(provider => provider.status !== 'not_configured' && provider.status !== 'planned')
  const idle = providers.filter(provider => !active.includes(provider))
  const maxTokens = Math.max(...models.map(model => numeric(model.total_tokens)), 0)

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      <PageHeader title="Models" description="Provider health, p95 latency, token throughput, and usage across every LLM endpoint." />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-4">
        {active.map(provider => (
          <div key={provider.provider} className={cn('flex flex-col gap-4 rounded-xl border bg-surface p-5 shadow-card transition-colors', provider.status === 'degraded' ? 'border-danger/45' : 'border-line hover:border-line-strong')}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <StatusDot status={provider.status} pulse={provider.status === 'degraded'} />
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-semibold text-fg">{provider.display_name}</div>
                  <div className="font-mono text-[12px] text-fg-subtle">{provider.provider}</div>
                </div>
              </div>
              <StatusBadge status={provider.status} />
            </div>
            <dl className="grid grid-cols-3 gap-3 text-[13px]">
              <Metric label="Calls" value={formatNumber(provider.calls)} />
              <Metric label="p95 Latency" value={formatMs(provider.p95_latency_ms)} />
              <Metric label="Error Rate" value={formatPercent(provider.error_rate)} danger={provider.error_rate > 0} />
              <Metric label="Tokens" value={formatCompact(provider.tokens)} />
              <Metric label="Spend" value={formatMoney(provider.cost_usd)} />
              <Metric label="Rate Limits" value={formatNumber(provider.rate_limit_events)} danger={provider.rate_limit_events > 0} />
            </dl>
            {provider.last_error && <div className="truncate rounded-lg bg-danger-soft px-3 py-1.5 text-[12.5px] text-danger-text" title={provider.last_error}>{provider.last_error}</div>}
            <div className="text-[12px] text-fg-subtle">Last call {provider.updated_at ? formatRelative(provider.updated_at) : 'never'}</div>
          </div>
        ))}
        {active.length === 0 && <Card className="md:col-span-2 2xl:col-span-4"><EmptyState icon={<Cpu />} title="No provider traffic recorded yet" /></Card>}
      </div>

      {idle.length > 0 && (
        <div className="-mt-2 flex flex-wrap items-center gap-2 text-[13px] text-fg-subtle">
          <button type="button" className="cursor-pointer transition-colors hover:text-fg" onClick={() => setShowIdle(value => !value)}>
            {idle.length} unconfigured providers {showIdle ? '▾' : '▸'}
          </button>
          {showIdle && idle.map(provider => <Badge key={provider.provider} outline>{provider.display_name}</Badge>)}
        </div>
      )}

      <Card flush title="Model Usage">
        <DataTable
          rows={models}
          minWidth={900}
          initialSort={{ column: 2 }}
          empty={<EmptyState title="No model calls recorded yet" />}
          columns={[
            { label: 'Model', sortValue: row => row.model, render: row => <span className="flex flex-col"><span className="text-[14px] font-medium text-fg">{row.model}</span><span className="text-[12px] text-fg-subtle">{row.provider}{row.endpoint_alias ? ` · ${row.endpoint_alias}` : ''}</span></span> },
            { label: 'Calls', align: 'right', sortValue: row => row.calls, render: row => <span className="font-mono text-[13.5px]">{formatNumber(row.calls)}</span> },
            {
              label: 'Tokens',
              width: '210px',
              sortValue: row => numeric(row.total_tokens),
              render: row => (
                <span className="flex items-center gap-3">
                  <Meter value={numeric(row.total_tokens)} max={maxTokens} tone="info" />
                  <span className="tabular w-14 shrink-0 text-right font-mono text-[13px]">{formatCompact(row.total_tokens)}</span>
                </span>
              ),
            },
            { label: 'Cost', align: 'right', sortValue: row => numeric(row.estimated_cost), render: row => <span className="font-mono text-[13.5px] font-medium">{numeric(row.estimated_cost) ? formatMoney(row.estimated_cost) : <span className="text-fg-subtle">{row.provider === 'ollama' || row.provider === 'mock' ? 'free' : '-'}</span>}</span> },
            { label: 'Avg', align: 'right', sortValue: row => row.avg_latency_ms, render: row => <span className="font-mono text-[13.5px]">{formatMs(row.avg_latency_ms)}</span> },
            { label: 'p95', align: 'right', sortValue: row => row.p95_latency_ms, render: row => <span className="font-mono text-[13.5px]">{formatMs(row.p95_latency_ms)}</span> },
            { label: 'Success', align: 'right', sortValue: row => row.success_rate, render: row => <span className={cn('font-mono text-[13.5px]', row.success_rate < 1 ? 'text-warning-text font-medium' : 'text-fg')}>{formatPercent(row.success_rate)}</span> },
            { label: 'Context', align: 'right', sortValue: row => numeric(row.context_window), render: row => <span className="font-mono text-[13px] text-fg-muted">{row.context_window ? formatCompact(row.context_window) : '-'}</span> },
          ]}
        />
      </Card>

      <Card flush title="Recent Model Calls" description="Click any call row to inspect its trace">
        <DataTable
          rows={modelCalls.slice(0, 100)}
          rowKey={row => row.model_call_id}
          minWidth={900}
          onRow={row => onTrace(row.trace_id)}
          empty={<EmptyState title="No recent model calls" />}
          columns={[
            { label: 'Model', sortValue: row => row.model ?? '', render: row => <span className="flex items-center gap-2.5"><StatusDot status={row.status} /><span className="text-[14px] font-medium text-fg">{row.model ?? '-'}</span></span> },
            { label: 'Agent', sortValue: row => row.agent_name ?? '', render: row => <span className="text-[13.5px] text-fg-muted">{row.agent_name ?? '-'}</span> },
            { label: 'Input', align: 'right', sortValue: row => row.prompt_tokens, render: row => <span className="font-mono text-[13px]">{formatCompact(row.prompt_tokens)}</span> },
            { label: 'Output', align: 'right', sortValue: row => row.completion_tokens, render: row => <span className="font-mono text-[13px]">{formatCompact(row.completion_tokens)}</span> },
            { label: 'Cost', align: 'right', sortValue: row => row.estimated_cost, render: row => <span className="inline-flex items-center gap-2 font-mono text-[13.5px]">{numeric(row.estimated_cost) ? formatMoney(row.estimated_cost) : '-'}{row.cost_status !== 'estimated' && <CostStatusBadge status={row.cost_status} />}</span> },
            { label: 'Latency', align: 'right', sortValue: row => numeric(row.duration_ms), render: row => <span className="font-mono text-[13.5px]">{formatMs(row.duration_ms)}</span> },
            { label: 'When', align: 'right', sortValue: row => Date.parse(row.started_at), render: row => <span className="text-[13px] text-fg-muted">{formatRelative(row.started_at)}</span> },
          ]}
        />
      </Card>
    </div>
  )
}

function Metric({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-fg-subtle">{label}</dt>
      <dd className={cn('tabular mt-0.5 truncate font-mono text-[15px] font-semibold', danger ? 'text-danger-text' : 'text-fg')}>{value}</dd>
    </div>
  )
}
