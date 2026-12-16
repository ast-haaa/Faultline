import {
  AlertTriangle,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Code2,
  Database,
  FlaskConical,
  GitCompare,
  Plus,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import {
  addDatasetItems,
  compareExperiments,
  createDataset,
  deleteDatasetItem,
  getDataset,
  getExperiment,
  listDatasets,
  listExperiments,
} from '../api'
import { Badge, StatusBadge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, EmptyState, KeyValue, PageHeader, Skeleton } from '../components/ui/Card'
import { CodeBlock, CodeTabs, CopyableId } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { Field, SearchInput, Select, Textarea, TextField } from '../components/ui/Field'
import { Drawer } from '../components/ui/Overlay'
import { StatStrip } from '../components/ui/Stat'
import { Tabs } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type {
  ComparedResult,
  DatasetDetail,
  DatasetSummary,
  EvaluatorScore,
  ExperimentComparison,
  ExperimentDetail,
  ExperimentSummary,
  ScoreStats,
} from '../types'
import {
  errorText,
  formatDateTime,
  formatMoney,
  formatMs,
  formatNumber,
  formatPercent,
  formatRelative,
  jsonPreview,
  numeric,
} from '../utils/format'

type View =
  | { kind: 'experiments' }
  | { kind: 'items' }
  | { kind: 'experiment'; id: string }
  | { kind: 'compare'; base: string; candidate: string }

export function DatasetsPage({
  refreshKey,
  initialExperimentId,
  onTraceSelect,
}: {
  refreshKey: string | null
  initialExperimentId?: string
  onTraceSelect: (traceId: string) => void
}) {
  const [datasets, setDatasets] = useState<DatasetSummary[] | null>(null)
  const [selected, setSelected] = useState('')
  const [datasetSearch, setDatasetSearch] = useState('')
  const [dataset, setDataset] = useState<DatasetDetail | null>(null)
  const [experiments, setExperiments] = useState<ExperimentSummary[]>([])
  const [view, setView] = useState<View>(
    initialExperimentId ? { kind: 'experiment', id: initialExperimentId } : { kind: 'experiments' },
  )
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion(value => value + 1), [])

  useEffect(() => {
    listDatasets()
      .then(setDatasets)
      .catch(caught => setError(errorText(caught)))
  }, [refreshKey, version])

  const activeName = selected || datasets?.[0]?.name || ''

  useEffect(() => {
    if (!activeName) {
      setDataset(null)
      setExperiments([])
      return
    }
    let cancelled = false
    Promise.all([getDataset(activeName), listExperiments(activeName)])
      .then(([detail, runs]) => {
        if (cancelled)
          return
        setDataset(detail)
        setExperiments(runs)
        setError('')
      })
      .catch((caught) => {
        if (!cancelled)
          setError(errorText(caught))
      })
    return () => {
      cancelled = true
    }
  }, [activeName, refreshKey, version])

  // Deep links (?experiment=...)
  useEffect(() => {
    if (!initialExperimentId)
      return
    getExperiment(initialExperimentId)
      .then((detail) => {
        if (detail.dataset_name)
          setSelected(detail.dataset_name)
      })
      .catch(() => undefined)
  }, [initialExperimentId])

  const filteredDatasets = useMemo(() => {
    const term = datasetSearch.trim().toLowerCase()
    if (!datasets)
      return []
    if (!term)
      return datasets
    return datasets.filter(d => d.name.toLowerCase().includes(term))
  }, [datasets, datasetSearch])

  const newDatasetAction = (
    <Button variant="primary" size="sm" icon={<Plus />} onClick={() => setCreating(true)}>
      New dataset
    </Button>
  )

  return (
      <div className="flex flex-col gap-6 animate-fade-in">
      <PageHeader
        title="Datasets & Experiments"
        description="Curate golden regression test sets, evaluate agent iterations side-by-side, and gate CI releases."
        actions={newDatasetAction}
      />
      <NewDatasetDrawer
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(name) => {
          setCreating(false)
          setSelected(name)
          setView({ kind: 'items' })
          reload()
        }}
      />

      {datasets === null && !error && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
          <Skeleton className="h-80 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      )}

      {datasets?.length === 0 && (
        <Card>
          <EmptyState
            icon={<Database />}
            title="No datasets created yet"
            detail="Datasets hold input/expected output pairs to test model and agent behavior across changes."
            action={newDatasetAction}
          />
        </Card>
      )}

      {error && !dataset && (
        <Card>
          <EmptyState title="Could not load datasets" detail={error} />
        </Card>
      )}

      {datasets && datasets.length > 0 && (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
          {/* Compact Dataset Selection Sidebar */}
          <Card
            flush
            className="xl:sticky xl:top-20"
            title={(
              <div className="flex items-center justify-between w-full">
                <span className="text-[13.5px] font-semibold text-fg">Datasets</span>
                <span className="text-xs text-fg-subtle">{datasets.length} total</span>
              </div>
            )}
          >
            <div className="border-b border-line p-3">
              <SearchInput
                value={datasetSearch}
                onChange={setDatasetSearch}
                placeholder="Filter datasets..."
                className="w-full"
              />
            </div>
            <ul className="max-h-[68vh] divide-y divide-line overflow-y-auto">
              {filteredDatasets.map((item) => {
                const active = item.name === activeName
                return (
                  <li key={item.dataset_id}>
                    <button
                      type="button"
                      className={cn(
                        'flex w-full cursor-pointer flex-col gap-1 px-4 py-3 text-left transition-colors',
                        active
                          ? 'bg-surface-2 font-medium shadow-[inset_3px_0_0_var(--accent)]'
                          : 'hover:bg-surface-2/60',
                      )}
                      onClick={() => {
                        setSelected(item.name)
                        setView({ kind: 'experiments' })
                      }}
                    >
                      <span className={cn('truncate text-[14px]', active ? 'font-semibold text-fg' : 'text-fg')}>
                        {item.name}
                      </span>
                      <span className="text-[12.5px] text-fg-subtle">
                        {item.item_count} items · {item.experiment_count} runs
                        {item.last_experiment_at ? ` · ${formatRelative(item.last_experiment_at)}` : ''}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </Card>

          {/* Dataset Details & Active View */}
          {dataset
            ? (
                <div className="flex min-w-0 flex-col gap-4">
                  {/* Dataset Header Bar */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2.5">
                      <FlaskConical className="size-4.5 text-fg" />
                      <h2 className="text-[20px] font-semibold tracking-tight text-fg">{dataset.name}</h2>
                      <CopyableId value={dataset.dataset_id} />
                    </div>
                    {dataset.description && (
                      <p className="text-[14px] text-fg-muted">{dataset.description}</p>
                    )}
                  </div>

                  {/* Navigation Tabs */}
                  <div className="border-b border-line pb-0">
                    <Tabs
                      className="border-b-0"
                      value={view.kind === 'items' ? 'items' : 'experiments'}
                      onChange={kind => setView({ kind })}
                      items={[
                        {
                          value: 'experiments',
                          label: 'Experiment Runs',
                          count: experiments.length,
                        },
                        { value: 'items', label: 'Test Items', count: dataset.item_count },
                      ]}
                    />
                  </div>

                  {view.kind === 'experiments' && (
                    <ExperimentsView
                      key={dataset.dataset_id}
                      dataset={dataset.name}
                      experiments={experiments}
                      onOpen={id => setView({ kind: 'experiment', id })}
                      onCompare={(base, candidate) => setView({ kind: 'compare', base, candidate })}
                    />
                  )}
                  {view.kind === 'items' && (
                    <ItemsView
                      dataset={dataset}
                      onChanged={reload}
                      onTraceSelect={onTraceSelect}
                    />
                  )}
                  {view.kind === 'experiment' && (
                    <ExperimentView
                      id={view.id}
                      onBack={() => setView({ kind: 'experiments' })}
                      onTraceSelect={onTraceSelect}
                    />
                  )}
                  {view.kind === 'compare' && (
                    <CompareView
                      base={view.base}
                      candidate={view.candidate}
                      onBack={() => setView({ kind: 'experiments' })}
                      onTraceSelect={onTraceSelect}
                    />
                  )}
                </div>
              )
            : (
                <Skeleton className="h-80 rounded-xl" />
              )}
        </div>
      )}
      </div>
  )
}

function ExperimentsView({
  dataset,
  experiments,
  onOpen,
  onCompare,
}: {
  dataset: string
  experiments: ExperimentSummary[]
  onOpen: (id: string) => void
  onCompare: (base: string, candidate: string) => void
}) {
  const [base, setBase] = useState('')
  const [candidate, setCandidate] = useState('')
  const [showCliSnippet, setShowCliSnippet] = useState(false)

  const evaluators = useMemo(
    () => [...new Set(experiments.flatMap(exp => Object.keys(exp.summary.scores ?? {})))],
    [experiments],
  )

  if (experiments.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={<FlaskConical />}
          title="No experiments executed on this dataset yet"
          detail="Run your agent over the dataset items and score completions across evaluators:"
        />
        <div className="mt-4">
          <RunSnippet dataset={dataset} />
        </div>
      </Card>
    )
  }

  const listed = (id: string) => experiments.some(exp => exp.experiment_id === id)
  const baseId = listed(base) ? base : experiments[1]?.experiment_id ?? experiments[0].experiment_id
  const candidateId = listed(candidate) ? candidate : experiments[0].experiment_id

  return (
    <Card flush>
      {/* Comparison Selector Strip */}
      {experiments.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-3 bg-surface-2/40">
          <div className="flex flex-1 flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-fg-subtle shrink-0">Baseline:</span>
              <ExperimentSelect value={baseId} experiments={experiments} onChange={setBase} />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-fg-subtle shrink-0">Candidate:</span>
              <ExperimentSelect value={candidateId} experiments={experiments} onChange={setCandidate} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              icon={<GitCompare />}
              disabled={baseId === candidateId}
              onClick={() => onCompare(baseId, candidateId)}
            >
              Compare runs
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<Terminal />}
              onClick={() => setShowCliSnippet(!showCliSnippet)}
            >
              CI instructions
            </Button>
          </div>
        </div>
      )}

      {/* Expandable CI Instructions Drawer / Panel */}
      {showCliSnippet && (
        <div className="border-b border-line bg-surface p-4 transition-all">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Terminal className="size-4 text-fg" />
              <span className="text-xs font-semibold text-fg">CI Regression Gate</span>
            </div>
            <Button size="xs" variant="ghost" onClick={() => setShowCliSnippet(false)}>
              Close
            </Button>
          </div>
          <CodeBlock
            language="shell"
            code={`# Run in CI pipeline to block regressions:\nfaultline experiments run --dataset ${dataset} --task app.py:answer --evaluator exact_match --fail-under exact_match=0.9`}
          />
        </div>
      )}

      {/* Experiments Table */}
      <DataTable
        rows={experiments}
        rowKey={row => row.experiment_id}
        minWidth={780}
        onRow={row => onOpen(row.experiment_id)}
        rowClassName={() => 'cursor-pointer transition-colors hover:bg-surface-2/50'}
        columns={[
          {
            label: 'Experiment',
            sortValue: row => Date.parse(row.started_at),
            render: row => (
              <span className="flex flex-col py-0.5">
                <span className="font-medium text-[13px] text-fg">{row.name}</span>
                <span className="text-[11px] text-fg-subtle">
                  {formatRelative(row.started_at)}
                  {row.metadata?.sdk ? ` · ${String(row.metadata.sdk)}` : ''}
                </span>
              </span>
            ),
          },
          {
            label: 'Status',
            width: '100px',
            sortValue: row => row.status,
            render: row => (
              <StatusBadge
                status={row.status === 'completed' ? 'succeeded' : row.status}
                label={row.status === 'completed' ? 'Completed' : undefined}
              />
            ),
          },
          {
            label: 'Items',
            align: 'right',
            sortValue: row => row.summary.items,
            render: row => (
              <span className="inline-flex items-center gap-1.5 tabular text-xs text-fg">
                {row.summary.items}
                {row.summary.errors ? (
                  <Badge tone="danger" className="text-[10px]">
                    {row.summary.errors} err
                  </Badge>
                ) : null}
              </span>
            ),
          },
          ...evaluators.map(name => ({
            label: name,
            width: '160px',
            render: (row: ExperimentSummary) => <ScoreCell stats={row.summary.scores?.[name]} />,
            sortValue: (row: ExperimentSummary) => row.summary.scores?.[name]?.mean ?? -1,
          })),
          {
            label: 'Avg Latency',
            align: 'right',
            sortValue: row => row.summary.avg_latency_ms ?? 0,
            render: row => <span className="tabular text-xs text-fg-muted">{formatMs(row.summary.avg_latency_ms)}</span>,
          },
          {
            label: 'Cost',
            align: 'right',
            sortValue: row => row.total_cost,
            render: row => (
              <span className="tabular font-medium text-xs text-fg">
                {numeric(row.total_cost) ? formatMoney(row.total_cost) : '-'}
              </span>
            ),
          },
        ]}
      />
    </Card>
  )
}

function RunSnippet({ dataset }: { dataset: string }) {
  return (
    <div className="mx-auto w-full max-w-2xl">
      <CodeTabs
        samples={[
          {
            label: 'Python',
            language: 'python',
            code: `result = faultline.run_experiment(\n    "${dataset}",\n    task=my_agent,\n    evaluators=[ExactMatch(), LLMJudge("correctness", judge=call_llm)],\n    name="prompt-v2",\n)`,
          },
          {
            label: 'TypeScript',
            language: 'typescript',
            code: `await runExperiment({\n  dataset: "${dataset}",\n  task: myAgent,\n  evaluators: [exactMatch(), llmJudge({ judge })],\n})`,
          },
          {
            label: 'CLI',
            language: 'shell',
            code: `faultline experiments run --dataset ${dataset} --task app.py:answer --evaluator exact_match`,
          },
        ]}
      />
    </div>
  )
}

function ExperimentSelect({
  value,
  experiments,
  onChange,
}: {
  value: string
  experiments: ExperimentSummary[]
  onChange: (id: string) => void
}) {
  return (
    <Select
      className="text-xs font-medium"
      value={value}
      onChange={event => onChange(event.target.value)}
    >
      {experiments.map(experiment => (
        <option key={experiment.experiment_id} value={experiment.experiment_id}>
          {experiment.name} ({formatRelative(experiment.started_at)})
        </option>
      ))}
    </Select>
  )
}

function scoreTone(value: number): 'success' | 'warning' | 'danger' {
  return value >= 0.8 ? 'success' : value >= 0.5 ? 'warning' : 'danger'
}

function ScoreCell({ stats }: { stats?: ScoreStats }) {
  if (!stats || stats.mean === null)
    return <span className="text-fg-subtle text-xs">-</span>
  const tone = scoreTone(stats.mean)
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="tabular font-semibold text-fg">{stats.mean.toFixed(2)}</span>
        {stats.pass_rate !== null && (
          <span className="text-[10.5px] text-fg-subtle">{Math.round(stats.pass_rate * 100)}% pass</span>
        )}
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-300',
            tone === 'success' ? 'bg-fg' : tone === 'warning' ? 'bg-warning' : 'bg-danger',
          )}
          style={{ width: `${Math.max(Math.min(stats.mean, 1), 0) * 100}%` }}
        />
      </div>
    </div>
  )
}

function ExperimentView({
  id,
  onBack,
  onTraceSelect,
}: {
  id: string
  onBack: () => void
  onTraceSelect: (traceId: string) => void
}) {
  const [detail, setDetail] = useState<ExperimentDetail | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    getExperiment(id)
      .then(setDetail)
      .catch(caught => setError(errorText(caught)))
  }, [id])

  if (error)
    return <Card><EmptyState title="Could not load experiment" detail={error} /></Card>
  if (!detail)
    return <Skeleton className="h-72 rounded-xl" />

  return (
    <>
      <BackBar
        onBack={onBack}
        title={detail.name}
        extra={<CopyableId value={detail.experiment_id} />}
      />

      {/* Summary Metrics Strip */}
      <StatStrip
        items={[
          { label: 'Test items', value: detail.summary.items },
          {
            label: 'Errors',
            value: detail.summary.errors,
            tone: detail.summary.errors ? 'danger' : undefined,
          },
          ...Object.entries(detail.summary.scores ?? {}).map(([name, stats]) => ({
            label: name,
            value: stats.mean === null ? '-' : stats.mean.toFixed(2),
            tone: stats.mean === null ? undefined : scoreTone(stats.mean) === 'danger' ? ('danger' as const) : undefined,
          })),
          { label: 'Avg latency', value: formatMs(detail.summary.avg_latency_ms) },
          { label: 'Cost', value: numeric(detail.total_cost) ? formatMoney(detail.total_cost) : '-' },
        ]}
      />

      <Card flush>
        <DataTable
          rows={detail.results}
          rowKey={row => row.result_id}
          minWidth={860}
          rowClassName={row => cn(row.error && 'shadow-[inset_2px_0_0_var(--danger)] bg-danger-soft/5')}
          columns={[
            {
              label: 'Input',
              sortValue: row => jsonPreview(row.input),
              render: row => <Preview value={row.input} />,
            },
            {
              label: 'Expected',
              sortValue: row => jsonPreview(row.expected),
              render: row => <Preview value={row.expected} muted />,
            },
            {
              label: 'Output',
              sortValue: row => jsonPreview(row.output),
              render: row =>
                row.error ? (
                  <span className="text-xs text-danger-text font-mono">{row.error}</span>
                ) : (
                  <Preview value={row.output} />
                ),
            },
            {
              label: 'Scores',
              sortValue: row => averageScore(row.scores),
              render: row => <Scores scores={row.scores} />,
            },
            {
              label: 'Latency',
              align: 'right',
              sortValue: row => row.duration_ms ?? 0,
              render: row => <span className="tabular text-xs text-fg-muted">{formatMs(row.duration_ms)}</span>,
            },
            {
              label: '',
              align: 'right',
              render: row =>
                row.trace_id ? (
                  <Button size="xs" variant="ghost" onClick={() => onTraceSelect(row.trace_id!)}>
                    Trace <ArrowUpRight className="size-3" />
                  </Button>
                ) : null,
            },
          ]}
        />
      </Card>
    </>
  )
}

/**
 * CompareView: Visual comparison between baseline and candidate experiments
 */
function CompareView({
  base,
  candidate,
  onBack,
  onTraceSelect,
}: {
  base: string
  candidate: string
  onBack: () => void
  onTraceSelect: (traceId: string) => void
}) {
  const [comparison, setComparison] = useState<ExperimentComparison | null>(null)
  const [error, setError] = useState('')
  const [selectedItem, setSelectedItem] = useState<ExperimentComparison['items'][number] | null>(null)

  useEffect(() => {
    compareExperiments(base, candidate)
      .then(setComparison)
      .catch(caught => setError(errorText(caught)))
  }, [base, candidate])

  if (error)
    return <Card><EmptyState title="Could not compare experiments" detail={error} /></Card>
  if (!comparison)
    return <Skeleton className="h-72 rounded-xl" />

  const { counts } = comparison

  return (
    <>
      <BackBar
        onBack={onBack}
        title={(
          <div className="flex items-center gap-2 text-sm">
            <span className="text-fg-muted">Baseline: {comparison.base.name}</span>
            <ArrowRight className="size-3 text-fg-subtle" />
            <span className="font-semibold text-fg">Candidate: {comparison.candidate.name}</span>
          </div>
        )}
      />

      {/* Regression & Improvement Summary Strip */}
      <StatStrip
        items={[
          {
            label: 'Regressed',
            value: counts.regressed,
            tone: counts.regressed > 0 ? 'danger' : undefined,
          },
          {
            label: 'Improved',
            value: counts.improved,
            tone: counts.improved > 0 ? 'success' : undefined,
          },
          { label: 'Unchanged', value: counts.unchanged },
          { label: 'Added / removed', value: `${counts.added} / ${counts.removed}` },
          {
            label: 'Cost change',
            value: signed(comparison.cost_delta, formatMoney, 0.00005),
            tone: comparison.cost_delta > 0.00005 ? 'warning' : undefined,
          },
          {
            label: 'Latency change',
            value: comparison.latency_delta_ms === null ? '-' : signed(comparison.latency_delta_ms, formatMs, 0.5),
          },
        ]}
      />

      {/* Evaluator Score Deltas */}
      {Object.keys(comparison.score_deltas).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {Object.entries(comparison.score_deltas).map(([name, delta]) => (
            <div
              key={name}
              className="flex items-center gap-2.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs shadow-card"
            >
              <span className="font-medium text-fg">{name}</span>
              <span className="tabular font-mono text-fg-muted">
                {delta.base?.toFixed(2) ?? '-'} → {delta.candidate?.toFixed(2) ?? '-'}
              </span>
              {delta.delta !== null && <DeltaBadge value={delta.delta} />}
            </div>
          ))}
        </div>
      )}

      {/* Items Comparison Table with Clickable Detail Drawer */}
      <Card flush title="Item-level Differences" description="Click any row to inspect side-by-side prompt output diffs">
        <DataTable
          rows={comparison.items}
          rowKey={row => row.item_id}
          minWidth={920}
          initialSort={{ column: 0, desc: false }}
          onRow={row => setSelectedItem(row)}
          rowClassName={row =>
            cn(
              'cursor-pointer transition-colors',
              row.change === 'regressed' && 'bg-danger-soft/20 shadow-[inset_2px_0_0_var(--danger)] hover:bg-danger-soft/30',
              row.change === 'improved' && 'bg-success-soft/20 shadow-[inset_2px_0_0_var(--success)] hover:bg-success-soft/30',
              row.change === 'unchanged' && 'hover:bg-surface-2/50',
            )}
          columns={[
            {
              label: 'Change',
              width: '130px',
              sortValue: row =>
                ['regressed', 'improved', 'added', 'removed', 'unchanged'].indexOf(row.change),
              render: row => <ChangeBadge change={row.change} />,
            },
            {
              label: 'Input',
              sortValue: row => jsonPreview(row.input),
              render: row => <Preview value={row.input} />,
            },
            {
              label: 'Expected',
              render: row => <Preview value={row.expected} muted />,
            },
            {
              label: 'Baseline Result',
              render: row => <ComparedCell result={row.base} onTraceSelect={onTraceSelect} />,
            },
            {
              label: 'Candidate Result',
              render: row => <ComparedCell result={row.candidate} onTraceSelect={onTraceSelect} />,
            },
          ]}
        />
      </Card>

      {/* Expandable Item-Level Comparison Drawer */}
      <Drawer
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title="Test Item Comparison"
        description={selectedItem ? `Item change: ${selectedItem.change.toUpperCase()}` : ''}
        width="max-w-3xl"
      >
        {selectedItem && (
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-2">
              <ChangeBadge change={selectedItem.change} />
              <span className="font-mono text-xs text-fg-subtle">
                ID: {selectedItem.item_id}
              </span>
            </div>

            {/* Input & Expected */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-line bg-surface p-3">
                <div className="text-xs font-semibold text-fg mb-1">Test Input</div>
                <div className="rounded bg-surface-2 p-2 font-mono text-xs text-fg whitespace-pre-wrap max-h-40 overflow-y-auto">
                  {typeof selectedItem.input === 'string'
                    ? selectedItem.input
                    : JSON.stringify(selectedItem.input, null, 2)}
                </div>
              </div>
              <div className="rounded-lg border border-line bg-surface p-3">
                <div className="text-xs font-semibold text-fg mb-1">Expected Output</div>
                <div className="rounded bg-surface-2 p-2 font-mono text-xs text-fg-muted whitespace-pre-wrap max-h-40 overflow-y-auto">
                  {selectedItem.expected !== undefined
                    ? typeof selectedItem.expected === 'string'
                      ? selectedItem.expected
                      : JSON.stringify(selectedItem.expected, null, 2)
                    : 'None specified'}
                </div>
              </div>
            </div>

            {/* Side-by-side Output Diff: Baseline vs Candidate */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Baseline */}
              <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-fg-muted">Baseline Output</span>
                  {selectedItem.base?.trace_id && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => onTraceSelect(selectedItem.base!.trace_id!)}
                    >
                      Inspect trace <ArrowUpRight className="size-3" />
                    </Button>
                  )}
                </div>
                <div className="rounded bg-surface-2 p-2.5 font-mono text-xs text-fg whitespace-pre-wrap min-h-24 max-h-60 overflow-y-auto">
                  {selectedItem.base
                    ? selectedItem.base.error
                      ? <span className="text-danger-text">{selectedItem.base.error}</span>
                      : typeof selectedItem.base.output === 'string'
                        ? selectedItem.base.output
                        : JSON.stringify(selectedItem.base.output, null, 2)
                    : <span className="text-fg-subtle">Not run</span>}
                </div>
                {selectedItem.base?.scores && (
                  <div className="mt-1">
                    <Scores scores={selectedItem.base.scores} />
                  </div>
                )}
              </div>

              {/* Candidate */}
              <div
                className={cn(
                  'flex flex-col gap-2 rounded-lg border p-3',
                  selectedItem.change === 'regressed'
                    ? 'border-danger/40 bg-danger-soft/10'
                    : selectedItem.change === 'improved'
                      ? 'border-success/40 bg-success-soft/10'
                      : 'border-line bg-surface',
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-fg">Candidate Output</span>
                  {selectedItem.candidate?.trace_id && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => onTraceSelect(selectedItem.candidate!.trace_id!)}
                    >
                      Inspect trace <ArrowUpRight className="size-3" />
                    </Button>
                  )}
                </div>
                <div className="rounded bg-surface-2 p-2.5 font-mono text-xs text-fg whitespace-pre-wrap min-h-24 max-h-60 overflow-y-auto">
                  {selectedItem.candidate
                    ? selectedItem.candidate.error
                      ? <span className="text-danger-text">{selectedItem.candidate.error}</span>
                      : typeof selectedItem.candidate.output === 'string'
                        ? selectedItem.candidate.output
                        : JSON.stringify(selectedItem.candidate.output, null, 2)
                    : <span className="text-fg-subtle">Not run</span>}
                </div>
                {selectedItem.candidate?.scores && (
                  <div className="mt-1">
                    <Scores scores={selectedItem.candidate.scores} />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </>
  )
}

function ComparedCell({
  result,
  onTraceSelect,
}: {
  result: ComparedResult | null
  onTraceSelect: (traceId: string) => void
}) {
  if (!result)
    return <span className="text-fg-subtle text-xs">not run</span>
  return (
    <div className="flex max-w-64 flex-col gap-1.5 py-0.5">
      {result.error ? (
        <span className="text-xs text-danger-text font-mono">{result.error}</span>
      ) : (
        <Preview value={result.output} />
      )}
      <div className="flex flex-wrap items-center gap-1">
        {result.scores?.length > 0 && <Scores scores={result.scores} />}
        {result.trace_id && (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => onTraceSelect(result.trace_id!)}
          >
            Trace <ArrowUpRight className="size-3" />
          </Button>
        )}
      </div>
    </div>
  )
}

function ItemsView({
  dataset,
  onChanged,
  onTraceSelect,
}: {
  dataset: DatasetDetail
  onChanged: () => void
  onTraceSelect: (traceId: string) => void
}) {
  const [adding, setAdding] = useState(false)
  const [input, setInput] = useState('')
  const [expected, setExpected] = useState('')
  const [error, setError] = useState('')

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    try {
      await addDatasetItems(dataset.name, [
        {
          input: parseLoose(input),
          expected: expected.trim() ? parseLoose(expected) : undefined,
        },
      ])
      setInput('')
      setExpected('')
      setError('')
      setAdding(false)
      onChanged()
    }
    catch (caught) {
      setError(errorText(caught))
    }
  }

  return (
    <Card
      flush
      title={`${dataset.item_count} test items`}
      actions={(
        <Button size="sm" icon={<Plus />} onClick={() => setAdding(true)}>
          Add item
        </Button>
      )}
    >
      <Drawer
        open={adding}
        onClose={() => setAdding(false)}
        title="Add Test Item"
        description={`Add an evaluation input to ${dataset.name}.`}
        footer={(
          <>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              icon={<Plus />}
              disabled={!input.trim()}
              onClick={() => void submit()}
            >
              Add item
            </Button>
          </>
        )}
      >
        <form className="flex flex-col gap-4" onSubmit={event => void submit(event)}>
          <Field label="Input" hint="JSON object or raw prompt text.">
            <Textarea
              rows={6}
              value={input}
              onChange={event => setInput(event.target.value)}
              placeholder='{"question": "How do refunds work?"}'
              autoFocus
            />
          </Field>
          <Field label="Expected Output" hint="Optional gold reference for evaluators.">
            <Textarea
              rows={4}
              value={expected}
              onChange={event => setExpected(event.target.value)}
              placeholder="Refunds take 5 business days."
            />
          </Field>
          {error && <p className="text-xs text-danger-text">{error}</p>}
        </form>
      </Drawer>

      <DataTable
        rows={dataset.items}
        rowKey={row => row.item_id}
        minWidth={760}
        empty={<EmptyState title="No items in this dataset" detail="Add items here or save directly from traces in the Traces hub." />}
        columns={[
          {
            label: 'Input',
            sortValue: row => jsonPreview(row.input),
            render: row => <Preview value={row.input} />,
          },
          {
            label: 'Expected',
            sortValue: row => jsonPreview(row.expected),
            render: row => <Preview value={row.expected} muted />,
          },
          {
            label: 'Source',
            render: row =>
              row.source_trace_id ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => onTraceSelect(row.source_trace_id!)}
                >
                  From trace <ArrowUpRight className="size-3" />
                </Button>
              ) : (
                <Badge outline className="text-[10px]">manual</Badge>
              ),
          },
          {
            label: 'Added',
            align: 'right',
            sortValue: row => Date.parse(row.created_at),
            render: row => (
              <span className="text-xs text-fg-muted whitespace-nowrap">
                {formatRelative(row.created_at)}
              </span>
            ),
          },
          {
            label: '',
            align: 'right',
            render: row => (
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Remove item"
                className="opacity-0 group-hover:opacity-100 focus:opacity-100"
                onClick={() => void deleteDatasetItem(dataset.name, row.item_id).then(onChanged)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            ),
          },
        ]}
      />
    </Card>
  )
}

function NewDatasetDrawer({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (name: string) => void
}) {
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    try {
      const created = await createDataset({
        name: name.trim(),
        description: description.trim() || undefined,
      })
      setName('')
      setDescription('')
      setError('')
      onCreated(created.name)
    }
    catch (caught) {
      setError(errorText(caught))
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Create Dataset"
      description="Named collection of test cases with evaluation criteria."
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={<Plus />}
            disabled={!name.trim()}
            onClick={() => void submit()}
          >
            Create dataset
          </Button>
        </>
      )}
    >
      <form className="flex flex-col gap-4" onSubmit={event => void submit(event)}>
        <TextField
          label="Dataset Name"
          value={name}
          onChange={setName}
          placeholder="e.g. refund-edge-cases"
          hint="Letters, numbers, and dashes. No slashes or spaces."
        />
        <TextField
          label="Description"
          value={description}
          onChange={setDescription}
          placeholder="Golden test cases with approved outputs"
        />
        {error && <p className="text-xs text-danger-text">{error}</p>}
      </form>
    </Drawer>
  )
}

function BackBar({
  onBack,
  title,
  extra,
}: {
  onBack: () => void
  title: ReactNode
  extra?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 mb-1">
      <Button size="sm" variant="ghost" icon={<ArrowLeft />} onClick={onBack}>
        Experiments
      </Button>
      <span className="text-[13.5px] font-semibold text-fg">{title}</span>
      {extra}
    </div>
  )
}

function Scores({ scores }: { scores: EvaluatorScore[] }) {
  if (!scores?.length)
    return <span className="text-fg-subtle text-xs">-</span>
  return (
    <span className="flex flex-wrap gap-1">
      {scores.map((score) => {
        const isFailed = score.passed === false || score.score === 0 || score.label === 'error'
        const isPassed = score.passed === true || (score.score ?? 0) >= 0.8
        return (
          <Badge
            key={score.name}
            title={score.comment ?? undefined}
            tone={isFailed ? 'danger' : isPassed ? 'success' : 'warning'}
            className="text-[10.5px]"
          >
            {score.name}{' '}
            {score.score !== null && score.score !== undefined
              ? score.score.toFixed(2)
              : score.label ?? String(score.passed)}
          </Badge>
        )
      })}
    </span>
  )
}

function ChangeBadge({ change }: { change: string }) {
  if (change === 'regressed') {
    return (
      <Badge tone="danger" className="gap-1 font-mono text-[11px]">
        <ArrowDownRight className="size-3" />
        regressed
      </Badge>
    )
  }
  if (change === 'improved') {
    return (
      <Badge tone="success" className="gap-1 font-mono text-[11px]">
        <ArrowUpRight className="size-3" />
        improved
      </Badge>
    )
  }
  return <Badge outline className="text-[11px] font-mono">{change}</Badge>
}

function DeltaBadge({ value }: { value: number }) {
  if (Math.abs(value) < 1e-9)
    return <Badge outline className="font-mono text-[10.5px]">±0.00</Badge>
  return (
    <Badge
      tone={value > 0 ? 'success' : 'danger'}
      className="font-mono text-[10.5px]"
    >
      {value > 0 ? '+' : ''}
      {value.toFixed(2)}
    </Badge>
  )
}

function Preview({ value, muted = false }: { value: unknown; muted?: boolean }) {
  if (value === null || value === undefined || value === '')
    return <span className="text-fg-subtle text-xs">-</span>
  const text = typeof value === 'string' ? value : jsonPreview(value)
  return (
    <span
      className={cn(
        'line-clamp-2 max-w-72 text-xs leading-4.5 whitespace-pre-wrap break-words font-mono',
        muted ? 'text-fg-muted' : 'text-fg',
      )}
      title={text}
    >
      {text}
    </span>
  )
}

function signed(value: number, format: (value: number) => string, epsilon: number): string {
  if (Math.abs(value) < epsilon)
    return 'no change'
  return `${value > 0 ? '+' : '-'}${format(Math.abs(value))}`
}

function averageScore(scores: EvaluatorScore[]): number {
  const values = scores.map(score => score.score).filter((score): score is number => typeof score === 'number')
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : -1
}

function parseLoose(text: string): unknown {
  try {
    return JSON.parse(text)
  }
  catch {
    return text
  }
}
