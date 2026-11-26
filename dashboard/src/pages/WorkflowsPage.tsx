import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Bot,
  ChevronRight,
  GitBranch,
  GitFork,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Badge, StatusBadge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Callout, Card, EmptyState, KeyValue, PageHeader } from '../components/ui/Card'
import { CopyableId, JsonViewer } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { SearchInput } from '../components/ui/Field'
import { Drawer } from '../components/ui/Overlay'
import { StatStrip } from '../components/ui/Stat'
import { Tabs } from '../components/ui/Tabs'
import { WorkflowGraphView } from '../components/workflow/WorkflowGraphView'
import { cn } from '../lib/utils'
import type { ApprovalRecord, Checkpoint, TraceSummary, WorkflowGraph, WorkflowSummary } from '../types'
import {
  formatCompact,
  formatMoney,
  formatMs,
  formatNumber,
  formatPercent,
  formatRelative,
  numeric,
} from '../utils/format'

type GraphNode = WorkflowGraph['nodes'][number]

export function WorkflowsPage({
  workflows,
  traces,
  approvals,
  checkpoints,
  activeGraph,
  onGraph,
  onNodeReplay,
  onTrace,
}: {
  workflows: WorkflowSummary[]
  traces: TraceSummary[]
  approvals: ApprovalRecord[]
  checkpoints: Checkpoint[]
  activeGraph: WorkflowGraph | null
  onGraph: (workflowId: string) => void
  onNodeReplay: (traceId: string, spanId?: string) => void
  onTrace: (traceId: string) => void
}) {
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)
  const [tab, setTab] = useState<'runs' | 'checkpoints' | 'approvals'>('runs')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [workflowSearch, setWorkflowSearch] = useState('')

  const onSelect = useCallback((node: GraphNode) => setSelectedNode(node), [])

  const currentWorkflow = workflows.find(item => item.workflow_id === activeGraph?.workflow_id)

  const filteredWorkflows = useMemo(() => {
    const term = workflowSearch.trim().toLowerCase()
    if (!term)
      return workflows
    return workflows.filter(
      w =>
        w.workflow_name.toLowerCase().includes(term)
        || w.workflow_id.toLowerCase().includes(term),
    )
  }, [workflows, workflowSearch])

  const runs = useMemo(() => {
    if (!activeGraph)
      return []
    return traces.filter(
      trace =>
        trace.workflow_id === activeGraph.workflow_id
        || (currentWorkflow && trace.workflow_name === currentWorkflow.workflow_name),
    )
  }, [traces, activeGraph, currentWorkflow])

  const graphCheckpoints = useMemo(
    () => checkpoints.filter(checkpoint => runs.some(run => run.trace_id === checkpoint.trace_id)),
    [checkpoints, runs],
  )

  const graphApprovals = useMemo(
    () =>
      approvals.filter(
        approval =>
          runs.some(run => run.trace_id === approval.trace_id)
          || approval.workflow === currentWorkflow?.workflow_name,
      ),
    [approvals, runs, currentWorkflow],
  )

  // Dependencies for the selected node (Upstream & Downstream)
  const { upstreamNodes, downstreamNodes } = useMemo(() => {
    if (!selectedNode || !activeGraph) {
      return { upstreamNodes: [] as GraphNode[], downstreamNodes: [] as GraphNode[] }
    }
    const nodeMap = new Map(activeGraph.nodes.map(n => [n.id, n]))
    const upIds = activeGraph.edges.filter(e => e.target === selectedNode.id).map(e => e.source)
    const downIds = activeGraph.edges.filter(e => e.source === selectedNode.id).map(e => e.target)

    return {
      upstreamNodes: upIds.map(id => nodeMap.get(id)).filter(Boolean) as GraphNode[],
      downstreamNodes: downIds.map(id => nodeMap.get(id)).filter(Boolean) as GraphNode[],
    }
  }, [selectedNode, activeGraph])

  return (
    <>
      <PageHeader
        title="Workflows"
        description="Interactive execution DAG: inspect agent dispatch, tool execution paths, state checkpoints, and failure points."
        actions={(
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={sidebarOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
              onClick={() => setSidebarOpen(!sidebarOpen)}
            >
              {sidebarOpen ? 'Collapse list' : `Workflows (${workflows.length})`}
            </Button>
            {activeGraph?.trace_id && (
              <Button
                variant="primary"
                size="sm"
                icon={<ArrowUpRight />}
                onClick={() => onTrace(activeGraph.trace_id!)}
              >
                Open latest trace
              </Button>
            )}
          </div>
        )}
      />

      <div
        className={cn(
          'grid grid-cols-1 items-start gap-4 transition-all duration-300',
          sidebarOpen ? 'xl:grid-cols-[290px_minmax(0,1fr)]' : 'xl:grid-cols-1',
        )}
      >
        {/* Collapsible & Searchable Workflow Navigation Sidebar */}
        {sidebarOpen && (
          <Card
            flush
            className="xl:sticky xl:top-20"
            title={(
              <div className="flex items-center justify-between w-full pr-1">
                <span className="text-[13.5px] font-semibold text-fg">Workflows</span>
                <span className="text-xs text-fg-subtle">{workflows.length} total</span>
              </div>
            )}
          >
            <div className="border-b border-line p-2.5">
              <SearchInput
                value={workflowSearch}
                onChange={setWorkflowSearch}
                placeholder="Filter workflows..."
                className="w-full text-xs"
              />
            </div>
            {filteredWorkflows.length === 0
              ? (
                  <EmptyState icon={<GitBranch />} title="No workflows found" detail="Try a different search term." />
                )
              : (
                  <ul className="max-h-[68vh] divide-y divide-line overflow-y-auto">
                    {filteredWorkflows.map((item) => {
                      const active = item.workflow_id === activeGraph?.workflow_id
                      const failureRate = item.runs ? item.failed_runs / item.runs : 0
                      return (
                        <li key={item.workflow_id}>
                          <button
                            className={cn(
                              'group flex w-full flex-col gap-1 px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                              active
                                ? 'bg-surface-2 shadow-[inset_2px_0_0_var(--accent)] font-medium'
                                : 'hover:bg-surface-2/60',
                            )}
                            onClick={() => {
                              setSelectedNode(null)
                              onGraph(item.workflow_id)
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={cn(
                                  'truncate text-[13px]',
                                  active ? 'font-semibold text-fg' : 'text-fg font-medium',
                                )}
                              >
                                {item.workflow_name}
                              </span>
                              {item.active_runs > 0 && (
                                <Badge tone="info" className="text-[10px]">
                                  {item.active_runs} active
                                </Badge>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-fg-subtle">
                              <span>{formatNumber(item.runs)} runs</span>
                              <span>·</span>
                              <span className={failureRate > 0 ? 'text-danger-text font-medium' : ''}>
                                {formatPercent(failureRate)} failed
                              </span>
                              <span>·</span>
                              <span>{formatMs(item.avg_latency_ms)}</span>
                              {numeric(item.total_cost) > 0 && (
                                <>
                                  <span>·</span>
                                  <span>{formatMoney(item.total_cost)}</span>
                                </>
                              )}
                            </div>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
          </Card>
        )}

        {/* Main Graph & Execution Details Column */}
        <div className="flex min-w-0 flex-col gap-4">
          {/* Execution Graph Card */}
          <Card
            flush
            title={(
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <GitBranch className="size-4 text-fg" />
                <span className="truncate font-semibold text-fg text-sm">
                  {currentWorkflow?.workflow_name ?? 'Execution Graph'}
                </span>
                {activeGraph?.trace_id && (
                  <span className="flex items-center gap-1 text-xs text-fg-subtle">
                    <span>·</span>
                    <CopyableId value={activeGraph.trace_id} />
                  </span>
                )}
              </div>
            )}
            actions={(
              <div className="flex items-center gap-2">
                {!sidebarOpen && (
                  <select
                    className="h-7 rounded-md border border-line bg-surface px-2 text-xs font-medium text-fg focus:outline-none"
                    value={activeGraph?.workflow_id ?? ''}
                    onChange={(e) => {
                      if (e.target.value) {
                        setSelectedNode(null)
                        onGraph(e.target.value)
                      }
                    }}
                  >
                    {workflows.map(w => (
                      <option key={w.workflow_id} value={w.workflow_id}>
                        {w.workflow_name}
                      </option>
                    ))}
                  </select>
                )}
                {activeGraph?.trace_id && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onTrace(activeGraph.trace_id!)}
                    icon={<ArrowUpRight />}
                  >
                    Inspect trace
                  </Button>
                )}
              </div>
            )}
          >
            <div className="p-2 sm:p-3">
              <WorkflowGraphView
                graph={activeGraph}
                selectedNode={selectedNode?.id ?? ''}
                onSelect={onSelect}
              />
            </div>
          </Card>

          {/* Execution History & Artifacts Tabs */}
          <Card flush>
            <div className="border-b border-line px-2">
              <Tabs
                className="border-b-0"
                value={tab}
                onChange={setTab}
                items={[
                  { value: 'runs', label: 'Runs', count: runs.length },
                  { value: 'checkpoints', label: 'Checkpoints', count: graphCheckpoints.length },
                  { value: 'approvals', label: 'Approvals', count: graphApprovals.length },
                ]}
              />
            </div>

            {tab === 'runs' && (
              <DataTable
                rows={runs}
                rowKey={row => row.trace_id}
                minWidth={600}
                onRow={row => onTrace(row.trace_id)}
                rowClassName={() => 'cursor-pointer transition-colors hover:bg-surface-2/50'}
                empty={<EmptyState title="No recorded runs in the current time range" />}
                columns={[
                  {
                    label: 'Run / Trace ID',
                    render: row => (
                      <span className="flex items-center gap-2">
                        <StatusDot status={row.status} />
                        <CopyableId value={row.trace_id} />
                      </span>
                    ),
                  },
                  {
                    label: 'Status',
                    width: '100px',
                    sortValue: row => row.status,
                    render: row => <StatusBadge status={row.status} />,
                  },
                  {
                    label: 'Duration',
                    align: 'right',
                    sortValue: row => numeric(row.duration_ms),
                    render: row => <span className="tabular text-xs text-fg-muted">{formatMs(row.duration_ms)}</span>,
                  },
                  {
                    label: 'Cost',
                    align: 'right',
                    sortValue: row => numeric(row.estimated_cost),
                    render: row => (
                      <span className="tabular text-xs font-medium text-fg">
                        {numeric(row.estimated_cost) ? formatMoney(row.estimated_cost) : '-'}
                      </span>
                    ),
                  },
                  {
                    label: 'Started',
                    align: 'right',
                    sortValue: row => Date.parse(row.started_at),
                    render: row => (
                      <span className="text-xs text-fg-subtle whitespace-nowrap">
                        {formatRelative(row.started_at)}
                      </span>
                    ),
                  },
                ]}
              />
            )}

            {tab === 'checkpoints' && (
              <DataTable
                rows={graphCheckpoints}
                rowKey={row => row.checkpoint_id}
                minWidth={560}
                empty={<EmptyState title="No checkpoints recorded for this workflow" />}
                columns={[
                  {
                    label: 'Type',
                    render: row => (
                      <Badge tone={row.checkpoint_type.includes('fail') ? 'danger' : 'neutral'}>
                        {row.checkpoint_type}
                      </Badge>
                    ),
                  },
                  {
                    label: 'Step Target',
                    render: row => <span className="font-mono text-xs text-fg">{row.step_id ?? 'workflow root'}</span>,
                  },
                  {
                    label: 'Created',
                    align: 'right',
                    render: row => (
                      <span className="text-xs text-fg-subtle whitespace-nowrap">
                        {formatRelative(row.created_at)}
                      </span>
                    ),
                  },
                  {
                    label: '',
                    align: 'right',
                    render: row => (
                      <Button
                        size="xs"
                        variant="secondary"
                        icon={<RotateCcw />}
                        onClick={() => onNodeReplay(row.trace_id, row.step_id ?? undefined)}
                      >
                        Replay
                      </Button>
                    ),
                  },
                ]}
              />
            )}

            {tab === 'approvals' && (
              <DataTable
                rows={graphApprovals}
                rowKey={row => row.approval_id}
                minWidth={560}
                empty={<EmptyState title="No tool approval gates encountered" />}
                columns={[
                  {
                    label: 'Tool',
                    render: row => <span className="font-mono text-xs font-medium text-fg">{row.tool}</span>,
                  },
                  {
                    label: 'Agent',
                    render: row => <span className="text-xs text-fg-muted">{row.agent}</span>,
                  },
                  {
                    label: 'Status',
                    render: row => <StatusBadge status={row.status} />,
                  },
                  {
                    label: 'Requested',
                    align: 'right',
                    render: row => (
                      <span className="text-xs text-fg-subtle whitespace-nowrap">
                        {formatRelative(row.created_at)}
                      </span>
                    ),
                  },
                ]}
              />
            )}
          </Card>
        </div>
      </div>

      {/* Contextual Node Inspection Drawer */}
      <Drawer
        open={Boolean(selectedNode)}
        onClose={() => setSelectedNode(null)}
        title={selectedNode?.name ?? 'Node inspection'}
        description={selectedNode?.type ? `Step kind: ${selectedNode.type}` : 'Execution node details'}
        width="max-w-2xl"
        footer={(
          <div className="flex items-center justify-between w-full">
            <Button variant="ghost" onClick={() => setSelectedNode(null)}>
              Close
            </Button>
            <div className="flex items-center gap-2">
              {activeGraph?.trace_id && (
                <Button
                  variant="secondary"
                  icon={<ArrowUpRight />}
                  onClick={() => {
                    const traceId = activeGraph.trace_id!
                    setSelectedNode(null)
                    onTrace(traceId)
                  }}
                >
                  Inspect trace
                </Button>
              )}
              {activeGraph?.trace_id && selectedNode && (
                <Button
                  variant="primary"
                  icon={<RotateCcw />}
                  onClick={() => onNodeReplay(activeGraph.trace_id!, selectedNode.id)}
                >
                  Replay from this node
                </Button>
              )}
            </div>
          </div>
        )}
      >
        {selectedNode && (
          <div className="flex flex-col gap-5">
            {/* Execution Metrics Strip */}
            <StatStrip
              items={[
                { label: 'Status', value: selectedNode.status },
                { label: 'Duration', value: formatMs(selectedNode.duration_ms) },
                {
                  label: 'Cost',
                  value: numeric(selectedNode.cost) ? formatMoney(selectedNode.cost) : '-',
                },
                {
                  label: 'Tokens',
                  value: numeric(selectedNode.tokens) ? formatCompact(selectedNode.tokens) : '-',
                },
                {
                  label: 'Retries',
                  value: String(selectedNode.retry_count ?? 0),
                  tone: selectedNode.retry_count ? 'warning' : undefined,
                },
              ]}
            />

            {/* Error Diagnostics Alert */}
            {selectedNode.error && (
              <Callout tone="danger" title="Step Failure">
                <div className="font-mono text-xs break-all">{selectedNode.error}</div>
              </Callout>
            )}

            {/* Key Value Metadata */}
            <KeyValue
              rows={[
                ['Node ID', <CopyableId key="id" value={selectedNode.id} />],
                ['Kind', <Badge key="type" outline>{selectedNode.type}</Badge>],
                ['Status', <StatusBadge key="status" status={selectedNode.status} />],
                ['Duration', formatMs(selectedNode.duration_ms)],
                ['Retries', selectedNode.retry_count || '0'],
              ]}
            />

            {/* Contextual Dependencies (Upstream & Downstream) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-line bg-surface p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-fg">Triggered by (Upstream)</span>
                  <span className="text-[11px] text-fg-subtle">{upstreamNodes.length}</span>
                </div>
                {upstreamNodes.length === 0
                  ? (
                      <span className="text-xs text-fg-muted italic">Root node (no parents)</span>
                    )
                  : (
                      <ul className="flex flex-col gap-1.5">
                        {upstreamNodes.map(parent => (
                          <li key={parent.id}>
                            <button
                              className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs hover:bg-surface-2 cursor-pointer transition-colors"
                              onClick={() => setSelectedNode(parent)}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                <StatusDot status={parent.status} />
                                <span className="truncate text-fg font-medium">{parent.name}</span>
                              </span>
                              <ChevronRight className="size-3.5 text-fg-subtle shrink-0" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
              </div>

              <div className="rounded-lg border border-line bg-surface p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-fg">Triggers (Downstream)</span>
                  <span className="text-[11px] text-fg-subtle">{downstreamNodes.length}</span>
                </div>
                {downstreamNodes.length === 0
                  ? (
                      <span className="text-xs text-fg-muted italic">Leaf node (no outgoing edges)</span>
                    )
                  : (
                      <ul className="flex flex-col gap-1.5">
                        {downstreamNodes.map(child => (
                          <li key={child.id}>
                            <button
                              className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs hover:bg-surface-2 cursor-pointer transition-colors"
                              onClick={() => setSelectedNode(child)}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                <StatusDot status={child.status} />
                                <span className="truncate text-fg font-medium">{child.name}</span>
                              </span>
                              <ChevronRight className="size-3.5 text-fg-subtle shrink-0" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
              </div>
            </div>

            {/* Raw JSON Parameters */}
            <div>
              <div className="mb-2 text-xs font-semibold text-fg">Step Execution Parameters</div>
              <JsonViewer value={selectedNode.raw ?? selectedNode} label="Payload" />
            </div>
          </div>
        )}
      </Drawer>
    </>
  )
}
