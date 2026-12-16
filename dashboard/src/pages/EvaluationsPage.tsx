import {
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  FlaskConical,
  Play,
  ShieldAlert,
  ShieldCheck,
  Target,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Section } from '../appTypes'
import { Badge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, EmptyState, KeyValue, PageHeader } from '../components/ui/Card'
import { CopyableId } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { SearchInput } from '../components/ui/Field'
import { Drawer } from '../components/ui/Overlay'
import { StatCard, StatStrip } from '../components/ui/Stat'
import { Segmented } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { EvaluationRecord, EvaluationSummary } from '../types'
import { formatDateTime, formatNumber, formatPercent, formatRelative } from '../utils/format'

type EvalFilter = 'all' | 'failed' | 'passed'

export function EvaluationsPage({
  summary,
  evaluations,
  onRun,
  onTrace,
  onSection,
  onOpenDatasets,
}: {
  summary: EvaluationSummary | null
  evaluations: EvaluationRecord[]
  onRun: () => void
  onTrace: (traceId: string) => void
  onSection: (section: Section) => void
  onOpenDatasets?: () => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<EvalFilter>('all')
  const [selectedEval, setSelectedEval] = useState<EvaluationRecord | null>(null)

  const quality = useMemo(() => {
    return [...(summary?.quality_by_workflow ?? [])].sort((a, b) => a.score - b.score)
  }, [summary])

  const filteredEvals = useMemo(() => {
    const term = query.trim().toLowerCase()
    return evaluations.filter((item) => {
      if (filter === 'failed' && item.passed !== false)
        return false
      if (filter === 'passed' && item.passed !== true)
        return false
      if (!term)
        return true
      const haystack = `${item.evaluator} ${item.evaluator_type} ${item.workflow_name ?? ''} ${item.agent_name ?? ''} ${item.status}`.toLowerCase()
      return haystack.includes(term)
    })
  }, [evaluations, query, filter])

  const failedCount = useMemo(() => {
    return evaluations.filter(e => e.passed === false).length
  }, [evaluations])

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      <PageHeader
        title="Evaluations"
        description="Automated quality scoring, schema validation, RAG faithfulness checks, and regression gates attached to execution traces."
        actions={(
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<FlaskConical />}
              onClick={() => onOpenDatasets ? onOpenDatasets() : onSection('evaluations')}
            >
              Datasets & experiments
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Play />}
              onClick={onRun}
            >
              Run sample evaluation
            </Button>
          </>
        )}
      />

      {/* Individual Spacious Quality KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          label="Task Success"
          icon={<Target />}
          value={summary?.task_success_score == null ? '-' : formatPercent(summary.task_success_score)}
          tone={summary?.task_success_score != null && summary.task_success_score < 0.8 ? 'warning' : 'neutral'}
          sub="Goal completion rate"
        />
        <StatCard
          label="Schema Pass Rate"
          icon={<CheckCircle2 />}
          value={summary?.schema_validation_pass_rate == null ? '-' : formatPercent(summary.schema_validation_pass_rate)}
          tone={summary?.schema_validation_pass_rate != null && summary.schema_validation_pass_rate < 0.9 ? 'warning' : 'neutral'}
          sub="Structured output checks"
        />
        <StatCard
          label="RAG Faithfulness"
          icon={<ShieldCheck />}
          value={summary?.rag_faithfulness_score == null ? '-' : formatPercent(summary.rag_faithfulness_score)}
          sub="Context grounding score"
        />
        <StatCard
          label="Regression Status"
          icon={<ShieldAlert />}
          value={summary?.regression_status ? summary.regression_status.toUpperCase() : 'HEALTHY'}
          tone={summary?.regression_status === 'failing' ? 'danger' : 'success'}
          sub="Baseline threshold state"
        />
        <StatCard
          label="Total Evaluations"
          icon={<ClipboardCheck />}
          value={formatNumber(summary?.count ?? evaluations.length)}
          sub={`${failedCount} failed assertions`}
          tone={failedCount > 0 ? 'warning' : 'neutral'}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
        {/* Workflow Quality Card */}
        <Card title="Workflow Quality" description="Sorted lowest quality score first">
          {quality.length === 0 ? (
            <EmptyState
              title="No scored workflows yet"
              detail="Evaluations automatically group by workflow name once scored runs complete."
            />
          ) : (
            <ul className="flex flex-col gap-4">
              {quality.map((item) => {
                const isFailing = item.score < 0.7
                return (
                  <li key={item.name} className="flex flex-col gap-2">
                    <div className="flex items-baseline justify-between gap-2 text-[14px]">
                      <span className="truncate font-medium text-fg">{item.name}</span>
                      <span className={cn('tabular font-mono text-[13px] font-semibold', isFailing ? 'text-danger-text' : 'text-fg')}>
                        {formatPercent(item.score)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-3">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all duration-300',
                          isFailing ? 'bg-danger' : item.score < 0.85 ? 'bg-warning' : 'bg-fg',
                        )}
                        style={{ width: `${Math.max(item.score * 100, 3)}%` }}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        {/* Recorded Evaluations Table */}
        <Card
          flush
          title="Recorded Evaluations"
          actions={(
            <div className="flex flex-wrap items-center gap-2.5">
              <Segmented
                size="sm"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: `All (${evaluations.length})` },
                  { value: 'failed', label: `Failed (${failedCount})` },
                  { value: 'passed', label: 'Passed' },
                ]}
              />
              <SearchInput
                className="w-56"
                value={query}
                onChange={setQuery}
                placeholder="Search evaluators..."
              />
            </div>
          )}
        >
          <DataTable
            rows={filteredEvals}
            rowKey={row => row.evaluation_id}
            minWidth={580}
            onRow={row => setSelectedEval(row)}
            rowClassName={row =>
              cn(
                row.passed === false && 'shadow-[inset_3px_0_0_var(--danger)] bg-danger-soft/5',
              )}
            empty={(
              <EmptyState
                icon={<ClipboardCheck />}
                title="No evaluations found"
                detail={query || filter !== 'all' ? 'Try adjusting your search or filter.' : 'Run a sample evaluation or execute dataset suites in CI.'}
              />
            )}
            columns={[
              {
                label: 'Evaluator',
                sortValue: row => row.evaluator,
                render: row => (
                  <div className="flex items-center gap-3 py-0.5">
                    <StatusDot status={row.passed === false ? 'failed' : row.passed ? 'succeeded' : 'unknown'} />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-[14px] font-medium text-fg">{row.evaluator}</span>
                      <span className="truncate font-mono text-[12px] text-fg-subtle">{row.evaluator_type}</span>
                    </div>
                  </div>
                ),
              },
              {
                label: 'Target',
                sortValue: row => row.workflow_name ?? row.agent_name ?? '',
                render: row => (
                  <span className="block max-w-[160px] truncate text-[13.5px] font-medium text-fg-muted" title={row.workflow_name ?? row.agent_name ?? ''}>
                    {row.workflow_name ?? row.agent_name ?? '-'}
                  </span>
                ),
              },
              {
                label: 'Score',
                width: '150px',
                sortValue: row => row.score ?? -1,
                render: (row) => {
                  if (row.score == null)
                    return <span className="text-[13px] text-fg-subtle">-</span>
                  const isLow = row.score < 0.7
                  return (
                    <div className="flex items-center gap-2.5">
                      <div className="h-2 w-16 overflow-hidden rounded-full bg-surface-3">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all duration-300',
                            isLow ? 'bg-danger' : row.score < 0.85 ? 'bg-warning' : 'bg-fg',
                          )}
                          style={{ width: `${Math.max(row.score * 100, 3)}%` }}
                        />
                      </div>
                      <span className={cn('tabular font-mono text-[13.5px] font-semibold', isLow ? 'text-danger-text' : 'text-fg')}>
                        {row.score.toFixed(2)}
                      </span>
                    </div>
                  )
                },
              },
              {
                label: 'Status',
                sortValue: row => String(row.passed),
                render: (row) => {
                  if (row.passed == null)
                    return <span className="text-[13px] text-fg-subtle">-</span>
                  return (
                    <Badge tone={row.passed ? 'success' : 'danger'}>
                      {row.passed ? 'passed' : 'failed'}
                    </Badge>
                  )
                },
              },
              {
                label: 'Recorded',
                align: 'right',
                sortValue: row => Date.parse(row.created_at),
                render: row => (
                  <span className="text-[13px] whitespace-nowrap text-fg-muted" title={formatDateTime(row.created_at)}>
                    {formatRelative(row.created_at)}
                  </span>
                ),
              },
              {
                label: '',
                width: '36px',
                align: 'right',
                render: row =>
                  row.trace_id ? (
                    <ArrowUpRight className="size-4 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" />
                  ) : null,
              },
            ]}
          />
        </Card>
      </div>

      {/* Inspection Drawer */}
      <Drawer
        open={Boolean(selectedEval)}
        onClose={() => setSelectedEval(null)}
        title={selectedEval?.evaluator ?? 'Evaluation details'}
        description={selectedEval?.evaluator_type}
        width="max-w-xl"
        footer={(
          <div className="flex w-full items-center justify-between">
            <Button variant="ghost" onClick={() => setSelectedEval(null)}>Close</Button>
            {selectedEval?.trace_id && (
              <Button
                variant="primary"
                icon={<ArrowUpRight />}
                onClick={() => {
                  const id = selectedEval.trace_id!
                  setSelectedEval(null)
                  onTrace(id)
                }}
              >
                Inspect trace
              </Button>
            )}
          </div>
        )}
      >
        {selectedEval && (
          <div className="flex flex-col gap-5">
            <StatStrip
              items={[
                {
                  label: 'Score',
                  value: selectedEval.score != null ? selectedEval.score.toFixed(2) : '-',
                  tone: selectedEval.score != null && selectedEval.score < 0.7 ? 'danger' : undefined,
                },
                {
                  label: 'Result',
                  value: selectedEval.passed ? 'PASSED' : 'FAILED',
                  tone: selectedEval.passed ? 'success' : 'danger',
                },
                { label: 'Type', value: selectedEval.evaluator_type },
              ]}
            />

            {selectedEval.passed === false && (
              <div className="rounded-xl border border-danger/35 bg-danger-soft/15 p-4 text-[13.5px] text-danger-text">
                <div className="mb-1 font-semibold">Evaluation Failed</div>
                <div>The score did not meet the required assertion threshold.</div>
              </div>
            )}

            <KeyValue
              rows={[
                ['Evaluator', selectedEval.evaluator],
                ['Evaluator Type', selectedEval.evaluator_type],
                ['Target Workflow', selectedEval.workflow_name || '-'],
                ['Target Agent', selectedEval.agent_name || '-'],
                ['Evaluation ID', <CopyableId key="id" value={selectedEval.evaluation_id} />],
                [
                  'Associated Trace',
                  selectedEval.trace_id ? (
                    <button
                      key="trace"
                      type="button"
                      className="cursor-pointer font-mono text-[13px] font-medium text-fg underline hover:text-fg-muted"
                      onClick={() => {
                        const id = selectedEval.trace_id!
                        setSelectedEval(null)
                        onTrace(id)
                      }}
                    >
                      {selectedEval.trace_id}
                    </button>
                  ) : '-',
                ],
                ['Status', selectedEval.status || (selectedEval.passed ? 'passed' : 'failed')],
                ['Recorded', formatDateTime(selectedEval.created_at)],
              ]}
            />
          </div>
        )}
      </Drawer>
    </div>
  )
}
