import {
  ArrowUpRight,
  ChevronRight,
  GitBranch,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
} from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Badge, StatusBadge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Callout, Card, EmptyState, KeyValue, PageHeader } from '../components/ui/Card'
import { CopyableId, JsonViewer } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { SearchInput, Select } from '../components/ui/Field'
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
    <div className="flex flex-col gap-6 animate-fade-in">
      <PageHeader
        title="Workflows"
        description="Interactive execution DAG: explore agent dispatch, tool invocation edges, state checkpoints, and failing nodes."
        actions={(
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={sidebarOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
              onClick={() => setSidebarOpen(!sidebarOpen)}
            >
              {sidebarOpen ? 'Hide list' : `Workflows (${workflows.length})`}
            </Button>
            {activeGraph?.trace_id && (
              <Button
                variant="primary"
                size="sm"
                icon={<ArrowUpRight />}
                onClick={() => onTrace(activeGraph.trace_id!)}
              >
                Inspect latest trace
              </Button>
            )}
          </>
        )}
      />

      <div
        className={cn(
          'grid grid-cols-1 items-start gap-5 transition-all duration-300',
          sidebarOpen ? 'xl:grid-cols-[310px_minmax(0,1fr)]' : 'xl:grid-cols-1',
        )}
      >
        {/* Searchable Workflow Sidebar */}
        {sidebarOpen && (
          <Card
            flush
            className="xl:sticky xl:top-20"
            title="Workflows"
            description={`${workflows.length} recorded workflows`}
          >
            <div className="border-b border-line p-3">
              <SearchInput
                value={workflowSearch}
                onChange={setWorkflowSearch}
                placeholder="Filter workflows..."
                className="w-full"
              />
            </div>
            {filteredWorkflows.length === 0 ? (
              <EmptyState icon={<GitBranch />} title="No workflows found" detail="Adjust your search query." />
            ) : (
              <ul className="max-h-[68vh] divide-y divide-line overflow-y-auto">
                {filteredWorkflows.map((item) => {
                  const active = item.workflow_id === activeGraph?.workflow_id
                  const failureRate = item.runs ? item.failed_runs / item.runs : 0
                  return (
                    <li key={item.workflow_id}>
                      <button
                        type="button"
                        className={cn(
                          'group flex w-full cursor-pointer flex-col gap-1.5 px-4 py-3 text-left transition-colors',
                          active
                            ? 'bg-surface-2 font-medium shadow-[inset_3px_0_0_var(--accent)]'
                            : 'hover:bg-surface-2/60',
                        )}
                        onClick={() => {
                          setSelectedNode(null)
                          onGraph(item.workflow_id)
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={cn('truncate text-[14px]', active ? 'font-semibold text-fg' : 'font-medium text-fg')}>
                            {item.workflow_name}
                          </span>
                          {item.active_runs > 0 && (
                            <Badge tone="info">{item.active_runs} active</Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-fg-subtle">
                          <span>{formatNumber(item.runs)} runs</span>
                          <span>·</span>
                          <span className={failureRate > 0 ? 'font-medium text-danger-text' : ''}>
                            {formatPercent(failureRate)} failed
                          </span>
                          <span>·</span>
                          <span className="font-mono">{formatMs(item.avg_latency_ms)}</span>
                          {numeric(item.total_cost) > 0 && (
                            <>
                              <span>·</span>
                              <span className="font-mono">{formatMoney(item.total_cost)}</span>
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

        {/* Execution DAG & History Column */}
        <div className="flex min-w-0 flex-col gap-5">
          <Card
            flush
            title={
              <span className="flex min-w-0 flex-wrap items-center gap-2.5">
                <span className="truncate">{currentWorkflow?.workflow_name ?? 'Execution Graph'}</span>
                {activeGraph?.trace_id && <CopyableId value={activeGraph.trace_id} />}
              </span>
            }
            icon={<GitBranch />}
            actions={(
              <div className="flex items-center gap-2">
                {!sidebarOpen && (
                  <Select
                    aria-label="Select workflow"
                    className="w-52"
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
                  </Select>
                )}
                {activeGraph?.trace_id && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onTrace(activeGraph.trace_id!)}
                    icon={<ArrowUpRight />}
                  >
                    Inspect trace
                  </Button>
                )}
              </div>
            )}
          >
            <div className="p-3">
              <WorkflowGraphView
                graph={activeGraph}
                selectedNode={selectedNode?.id ?? ''}
                onSelect={onSelect}
              />
            </div>
          </Card>

          <Card flush>
            <div className="border-b border-line px-3">
              <Tabs
                className="border-b-0"
                value={tab}
                onChange={setTab}
                items={[
                  { value: 'runs', label: 'Recent Runs', count: runs.length },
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
                empty={<EmptyState title="No recorded runs in this window" />}
                columns={[
                  {
                    label: 'Run / Trace ID',
                    render: row => (
                      <span className="flex items-center gap-2.5">
                        <StatusDot status={row.status} />
                        <CopyableId value={row.trace_id} />
                      </span>
                    ),
                  },
                  {
                    label: 'Status',
                    width: '120px',
                    sortValue: row => row.status,
                    render: row => <StatusBadge status={row.status} />,
                  },
                  {
                    label: 'Duration',
                    align: 'right',
                    sortValue: row => numeric(row.duration_ms),
                    render: row => <span className="tabular font-mono text-[13.5px] text-fg-muted">{formatMs(row.duration_ms)}</span>,
                  },
                  {
                    label: 'Cost',
                    align: 'right',
                    sortValue: row => numeric(row.estimated_cost),
                    render: row => (
                      <span className="tabular font-mono text-[13.5px] font-medium text-fg">
                        {numeric(row.estimated_cost) ? formatMoney(row.estimated_cost) : '-'}
                      </span>
                    ),
                  },
                  {
                    label: 'Started',
                    align: 'right',
                    sortValue: row => Date.parse(row.started_at),
                    render: row => (
                      <span className="text-[13px] whitespace-nowrap text-fg-muted">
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
                    label: 'Target Step',
                    render: row => <span className="font-mono text-[13px] text-fg">{row.step_id ?? 'workflow root'}</span>,
                  },
                  {
                    label: 'Created',
                    align: 'right',
                    render: row => (
                      <span className="text-[13px] whitespace-nowrap text-fg-muted">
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
                    render: row => <span className="font-mono text-[13.5px] font-medium text-fg">{row.tool}</span>,
                  },
                  {
                    label: 'Agent',
                    render: row => <span className="text-[13.5px] text-fg-muted">{row.agent}</span>,
                  },
                  {
                    label: 'Status',
                    render: row => <StatusBadge status={row.status} />,
                  },
                  {
                    label: 'Requested',
                    align: 'right',
                    render: row => (
                      <span className="text-[13px] whitespace-nowrap text-fg-muted">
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

      {/* Node Inspection Drawer */}
      <Drawer
        open={Boolean(selectedNode)}
        onClose={() => setSelectedNode(null)}
        title={selectedNode?.name ?? 'Node inspection'}
        description={selectedNode?.type ? `Execution node kind: ${selectedNode.type}` : 'Execution step details'}
        width="max-w-2xl"
        footer={(
          <div className="flex w-full items-center justify-between">
            <Button variant="ghost" onClick={() => setSelectedNode(null)}>
              Close
            </Button>
            <div className="flex items-center gap-2.5">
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
            <StatStrip
              items={[
                { label: 'Status', value: selectedNode.status },
                { label: 'Duration', value: formatMs(selectedNode.duration_ms) },
                { label: 'Cost', value: numeric(selectedNode.cost) ? formatMoney(selectedNode.cost) : '-' },
                { label: 'Tokens', value: numeric(selectedNode.tokens) ? formatCompact(selectedNode.tokens) : '-' },
                {
                  label: 'Retries',
                  value: String(selectedNode.retry_count ?? 0),
                  tone: selectedNode.retry_count ? 'warning' : undefined,
                },
              ]}
            />

            {selectedNode.error && (
              <Callout tone="danger" title="Step Failure">
                <div className="font-mono text-[13px] break-all">{selectedNode.error}</div>
              </Callout>
            )}

            <KeyValue
              rows={[
                ['Node ID', <CopyableId key="id" value={selectedNode.id} />],
                ['Kind', <Badge key="type" outline>{selectedNode.type}</Badge>],
                ['Status', <StatusBadge key="status" status={selectedNode.status} />],
                ['Duration', formatMs(selectedNode.duration_ms)],
                ['Retries', selectedNode.retry_count || '0'],
              ]}
            />

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface-2/40 p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-fg">Upstream Triggers</span>
                  <span className="text-[12px] text-fg-subtle">{upstreamNodes.length}</span>
                </div>
                {upstreamNodes.length === 0 ? (
                  <span className="text-[13px] italic text-fg-muted">Root node</span>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {upstreamNodes.map(parent => (
                      <li key={parent.id}>
                        <button
                          type="button"
                          className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-surface-2"
                          onClick={() => setSelectedNode(parent)}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <StatusDot status={parent.status} />
                            <span className="truncate font-medium text-fg">{parent.name}</span>
                          </span>
                          <ChevronRight className="size-4 shrink-0 text-fg-subtle" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-line bg-surface-2/40 p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-fg">Downstream Calls</span>
                  <span className="text-[12px] text-fg-subtle">{downstreamNodes.length}</span>
                </div>
                {downstreamNodes.length === 0 ? (
                  <span className="text-[13px] italic text-fg-muted">Leaf node</span>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {downstreamNodes.map(child => (
                      <li key={child.id}>
                        <button
                          type="button"
                          className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-surface-2"
                          onClick={() => setSelectedNode(child)}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <StatusDot status={child.status} />
                            <span className="truncate font-medium text-fg">{child.name}</span>
                          </span>
                          <ChevronRight className="size-4 shrink-0 text-fg-subtle" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div>
              <div className="mb-2 text-[13px] font-semibold text-fg">Step Execution Parameters</div>
              <JsonViewer value={selectedNode.raw ?? selectedNode} label="Payload" />
            </div>
          </div>
        )}
      </Drawer>
    </div>
  )
}
