/**
 * AgentsHub — consolidated Agents section.
 * Tabs: Agents | Swarms | Workflows
 */
import { Bot, GitBranch, Network } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Tabs } from '../components/ui/Tabs'
import { AgentsPage } from './AgentsPage'
import { SwarmsPage } from './SwarmsPage'
import { WorkflowsPage } from './WorkflowsPage'
import type {
  AgentSummary,
  ApprovalRecord,
  Checkpoint,
  ModelCallRecord,
  ToolCallRecord,
  TraceSummary,
  WorkflowGraph,
  WorkflowSummary,
} from '../types'
import type { TimeRange } from '../utils/traces'

type TabId = 'agents' | 'swarms' | 'workflows'

const TAB_ITEMS = [
  { value: 'agents' as TabId, label: 'Agents', icon: <Bot /> },
  { value: 'swarms' as TabId, label: 'Swarms', icon: <Network /> },
  { value: 'workflows' as TabId, label: 'Workflows', icon: <GitBranch /> },
]

export function AgentsHub({
  initialTab,
  agents,
  traces,
  modelCalls,
  toolCalls,
  onTrace,
  onOpenSession,
  // swarms
  refreshKey,
  range,
  selectedSwarmId,
  onSelectSwarm,
  // workflows
  workflows,
  approvals,
  checkpoints,
  activeGraph,
  onGraph,
  onNodeReplay,
}: {
  initialTab?: TabId
  agents: AgentSummary[]
  traces: TraceSummary[]
  modelCalls: ModelCallRecord[]
  toolCalls: ToolCallRecord[]
  onTrace: (traceId: string) => void
  onOpenSession?: (sessionId: string) => void
  refreshKey: string | null
  range: TimeRange
  selectedSwarmId: string
  onSelectSwarm: (id: string) => void
  workflows: WorkflowSummary[]
  approvals: ApprovalRecord[]
  checkpoints: Checkpoint[]
  activeGraph: WorkflowGraph | null
  onGraph: (workflowId: string) => void
  onNodeReplay: (traceId: string, spanId?: string) => void
}) {
  const [tab, setTab] = useState<TabId>(initialTab ?? 'agents')

  useEffect(() => {
    if (initialTab)
      setTab(initialTab)
  }, [initialTab])

  return (
    <div className="flex min-w-0 flex-col gap-0">
      <Tabs value={tab} onChange={setTab} items={TAB_ITEMS} className="mb-6" />
      {tab === 'agents'
        ? (
            <AgentsPage
              agents={agents}
              traces={traces}
              modelCalls={modelCalls}
              toolCalls={toolCalls}
              onTrace={onTrace}
              onOpenSession={onOpenSession}
            />
          )
        : tab === 'swarms'
          ? (
              <SwarmsPage
                refreshKey={refreshKey}
                range={range}
                selectedId={selectedSwarmId}
                onSelect={onSelectSwarm}
                onTrace={onTrace}
              />
            )
          : (
              <WorkflowsPage
                workflows={workflows}
                traces={traces}
                approvals={approvals}
                checkpoints={checkpoints}
                activeGraph={activeGraph}
                onGraph={onGraph}
                onNodeReplay={onNodeReplay}
                onTrace={onTrace}
              />
            )}
    </div>
  )
}
