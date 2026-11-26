import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Filter,
  FlaskConical,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Section } from '../appTypes'
import { Badge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, EmptyState, KeyValue, Meter, PageHeader } from '../components/ui/Card'
import { CopyableId } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { SearchInput } from '../components/ui/Field'
import { Drawer } from '../components/ui/Overlay'
import { StatStrip } from '../components/ui/Stat'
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
}: {
  summary: EvaluationSummary | null
  evaluations: EvaluationRecord[]
  onRun: () => void
  onTrace: (traceId: string) => void
  onSection: (section: Section) => void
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
    <>
      <PageHeader
        title="Evaluations"
        description="Continuous evaluation metrics, LLM judge scoring, schema validation, and regression test results attached to execution traces."
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={<FlaskConical />}
              onClick={() => onSection('evaluations')}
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
          </div>
        )}
      />

      {/* Compact Quality Metrics Strip */}
      <div className="mb-4">
        <StatStrip
          items={[
            {
              label: 'Task success',
              value: summary?.task_success_score == null ? '-' : formatPercent(summary.task_success_score),
              tone: summary?.task_success_score != null && summary.task_success_score < 0.8 ? 'warning' : undefined,
            },
            {
              label: 'Schema pass rate',
              value: summary?.schema_validation_pass_rate == null ? '-' : formatPercent(summary.schema_validation_pass_rate),
              tone: summary?.schema_validation_pass_rate != null && summary.schema_validation_pass_rate < 0.9 ? 'warning' : undefined,
            },
            {
              label: 'RAG faithfulness',
              value: summary?.rag_faithfulness_score == null ? '-' : formatPercent(summary.rag_faithfulness_score),
            },
            {
              label: 'Regression status',
              value: summary?.regression_status ? summary.regression_status.toUpperCase() : 'HEALTHY',
              tone: summary?.regression_status === 'failing' ? 'danger' : undefined,
            },
            {
              label: 'Evaluations',
              value: formatNumber(summary?.count ?? evaluations.length),
            },
          ]}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
        {/* Quality by Workflow Sidebar Card */}
        <Card title="Workflow Quality" description="Lowest scoring workflows first">
          {quality.length === 0
            ? (
                <EmptyState title="No scored workflows recorded" detail="Evaluations will automatically group by workflow name as traces complete." />
              )
            : (
                <ul className="flex flex-col gap-3">
                  {quality.map((item) => {
                    const isFailing = item.score < 0.7
                    return (
                      <li key={item.name} className="flex flex-col gap-1.5">
                        <div className="flex items-baseline justify-between gap-2 text-[13px]">
                          <span className="truncate font-medium text-fg">{item.name}</span>
                          <span
                            className={cn(
                              'tabular font-semibold text-xs',
                              isFailing ? 'text-danger-text' : 'text-fg',
                            )}
                          >
                            {formatPercent(item.score)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                          <div
                            className={cn(
                              'h-full rounded-full transition-all duration-300',
                              isFailing ? 'bg-danger' : item.score < 0.85 ? 'bg-warning' : 'bg-fg',
                            )}
                            style={{ width: `${Math.max(item.score * 100, 2)}%` }}
                          />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
        </Card>

        {/* Recent Evaluations Table */}
        <Card
          flush
          title="Recorded Evaluations"
          className="xl:col-span-2"
          actions={(
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                size="sm"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: `All (${evaluations.length})` },
                  {
                    value: 'failed',
                    label: `Failed (${failedCount})`,
                  },
                  { value: 'passed', label: 'Passed' },
                ]}
              />
              <SearchInput
                className="w-52"
                value={query}
                onChange={setQuery}
                placeholder="Search evaluators, targets..."
              />
            </div>
          )}
        >
          <DataTable
            rows={filteredEvals}
            rowKey={row => row.evaluation_id}
            minWidth={720}
            onRow={row => setSelectedEval(row)}
            rowClassName={row =>
              cn(
                'cursor-pointer transition-colors hover:bg-surface-2/50',
                row.passed === false && 'shadow-[inset_2px_0_0_var(--danger)] bg-danger-soft/5',
              )}
            empty={(
              <EmptyState
                icon={<ClipboardCheck />}
                title="No evaluations found"
                detail={query || filter !== 'all' ? 'Try clearing your search query or filter.' : 'Run sample evaluation or configure test suites in CI.'}
              />
            )}
            columns={[
              {
                label: 'Evaluator',
                sortValue: row => row.evaluator,
                render: row => (
                  <div className="flex items-center gap-2 py-0.5">
                    <StatusDot
                      status={row.passed === false ? 'failed' : row.passed ? 'succeeded' : 'unknown'}
                    />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate font-medium text-[13px] text-fg">
                        {row.evaluator}
                      </span>
                      <span className="truncate font-mono text-[11px] text-fg-subtle">
                        {row.evaluator_type}
                      </span>
                    </div>
                  </div>
                ),
              },
              {
                label: 'Target',
                sortValue: row => row.workflow_name ?? row.agent_name ?? '',
                render: row => (
                  <span className="truncate text-xs text-fg-muted font-medium">
                    {row.workflow_name ?? row.agent_name ?? '-'}
                  </span>
                ),
              },
              {
                label: 'Score',
                width: '180px',
                sortValue: row => row.score ?? -1,
                render: (row) => {
                  if (row.score == null)
                    return <span className="text-fg-subtle text-xs">-</span>
                  const isLow = row.score < 0.7
                  return (
                    <div className="flex items-center gap-2.5">
                      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-3">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all duration-300',
                            isLow ? 'bg-danger' : row.score < 0.85 ? 'bg-warning' : 'bg-fg',
                          )}
                          style={{ width: `${Math.max(row.score * 100, 2)}%` }}
                        />
                      </div>
                      <span
                        className={cn(
                          'tabular font-mono text-xs font-semibold',
                          isLow ? 'text-danger-text' : 'text-fg',
                        )}
                      >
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
                    return <span className="text-fg-subtle text-xs">-</span>
                  return (
                    <Badge tone={row.passed ? 'success' : 'danger'}>
                      {row.passed ? 'passed' : 'failed'}
                    </Badge>
                  )
                },
              },
              {
                label: 'Timestamp',
                align: 'right',
                sortValue: row => Date.parse(row.created_at),
                render: row => (
                  <span
                    className="whitespace-nowrap text-xs text-fg-subtle"
                    title={formatDateTime(row.created_at)}
                  >
                    {formatRelative(row.created_at)}
                  </span>
                ),
              },
              {
                label: '',
                width: '32px',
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

      {/* Evaluation Inspection Drawer */}
      <Drawer
        open={Boolean(selectedEval)}
        onClose={() => setSelectedEval(null)}
        title={selectedEval?.evaluator ?? 'Evaluation details'}
        description={selectedEval?.evaluator_type}
        width="max-w-xl"
        footer={(
          <div className="flex items-center justify-between w-full">
            <Button variant="ghost" onClick={() => setSelectedEval(null)}>
              Close
            </Button>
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
              <div className="rounded-lg border border-danger/30 bg-danger-soft/10 p-3 text-xs text-danger-text">
                <div className="font-semibold mb-1">Evaluation Failed</div>
                <div>The evaluated score was below the required passing threshold.</div>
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
                      className="text-fg font-medium underline hover:text-fg-muted cursor-pointer"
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
    </>
  )
}
