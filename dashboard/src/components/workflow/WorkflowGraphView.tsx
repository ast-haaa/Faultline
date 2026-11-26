import {
  Background,
  BackgroundVariant,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge as FlowEdge,
  type Node as FlowNode,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import {
  Bookmark,
  Bot,
  Cpu,
  Database,
  GitBranch,
  GitFork,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import type { WorkflowGraph } from '../../types'
import { formatCompact, formatMoney, formatMs, numeric } from '../../utils/format'
import { StatusDot } from '../ui/Badge'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/Card'

type GraphNode = WorkflowGraph['nodes'][number]

const NODE_WIDTH = 236
const NODE_HEIGHT = 78
const ROW_STEP = NODE_HEIGHT + 24 // 102px
const COLUMN_GAP = 96
const MAX_ROWS = 10

/**
 * Cycle-safe topological ranking and cross-minimization layout for DAG execution graphs.
 */
function layout(graph: WorkflowGraph): {
  positions: Map<string, { x: number; y: number }>
  rows: number
  incomingMap: Map<string, string[]>
  outgoingMap: Map<string, string[]>
} {
  const nodes = graph.nodes
  const edges = graph.edges
  const nodeMap = new Map(nodes.map(n => [n.id, n]))
  const incomingMap = new Map<string, string[]>()
  const outgoingMap = new Map<string, string[]>()

  for (const n of nodes) {
    incomingMap.set(n.id, [])
    outgoingMap.set(n.id, [])
  }

  for (const e of edges) {
    if (nodeMap.has(e.source) && nodeMap.has(e.target)) {
      incomingMap.get(e.target)?.push(e.source)
      outgoingMap.get(e.source)?.push(e.target)
    }
  }

  // Calculate layer depth (longest path from root) with cycle avoidance
  const rank = new Map<string, number>()
  const visiting = new Set<string>()

  function getRank(id: string): number {
    if (rank.has(id))
      return rank.get(id)!
    if (visiting.has(id))
      return 0
    visiting.add(id)
    const parents = incomingMap.get(id) || []
    const val = parents.length > 0 ? Math.max(...parents.map(p => getRank(p) + 1)) : 0
    visiting.delete(id)
    rank.set(id, val)
    return val
  }

  nodes.forEach(n => getRank(n.id))

  // Group nodes by layer/depth
  const layerMap = new Map<number, string[]>()
  for (const n of nodes) {
    const r = rank.get(n.id) ?? 0
    const list = layerMap.get(r) || []
    list.push(n.id)
    layerMap.set(r, list)
  }

  const sortedLayers = [...layerMap.keys()].sort((a, b) => a - b)

  // Order nodes in layers to reduce edge crossings (barycenter heuristic)
  const orderMap = new Map<string, number>()
  if (sortedLayers.length > 0) {
    const layer0 = layerMap.get(sortedLayers[0]) || []
    layer0.forEach((id, idx) => orderMap.set(id, idx))
  }

  for (let i = 1; i < sortedLayers.length; i++) {
    const l = sortedLayers[i]
    const ids = layerMap.get(l) || []
    ids.sort((a, b) => {
      const parentsA = incomingMap.get(a) || []
      const parentsB = incomingMap.get(b) || []
      const avgA
        = parentsA.length > 0
          ? parentsA.reduce((sum, p) => sum + (orderMap.get(p) ?? 0), 0) / parentsA.length
          : 0
      const avgB
        = parentsB.length > 0
          ? parentsB.reduce((sum, p) => sum + (orderMap.get(p) ?? 0), 0) / parentsB.length
          : 0
      return avgA - avgB
    })
    ids.forEach((id, idx) => orderMap.set(id, idx))
  }

  // Find max nodes in any column (capped for wrapping)
  const maxInColumn = Math.max(...[...layerMap.values()].map(ids => ids.length), 1)
  const tallest = Math.min(maxInColumn, MAX_ROWS)

  const positions = new Map<string, { x: number; y: number }>()
  let currentX = 0

  for (const l of sortedLayers) {
    const ids = layerMap.get(l) || []
    const chunks = Math.ceil(ids.length / MAX_ROWS)
    for (let chunk = 0; chunk < chunks; chunk++) {
      const slice = ids.slice(chunk * MAX_ROWS, (chunk + 1) * MAX_ROWS)
      const offset = ((tallest - slice.length) * ROW_STEP) / 2
      slice.forEach((id, row) => {
        positions.set(id, {
          x: currentX + chunk * (NODE_WIDTH + 28),
          y: Math.max(0, offset) + row * ROW_STEP,
        })
      })
    }
    currentX += chunks * (NODE_WIDTH + 28) + COLUMN_GAP
  }

  return {
    positions,
    rows: tallest,
    incomingMap,
    outgoingMap,
  }
}

function getNodeIcon(type: string) {
  const t = type.toLowerCase()
  if (t === 'agent')
    return <Bot className="size-3.5 text-fg" />
  if (t === 'model' || t === 'llm')
    return <Sparkles className="size-3.5 text-fg-muted" />
  if (t === 'tool')
    return <Wrench className="size-3.5 text-fg-muted" />
  if (t === 'memory')
    return <Database className="size-3.5 text-fg-muted" />
  if (t === 'retrieval' || t === 'rag')
    return <Search className="size-3.5 text-fg-muted" />
  if (t === 'checkpoint')
    return <Bookmark className="size-3.5 text-fg-muted" />
  return <GitFork className="size-3.5 text-fg-muted" />
}

export function WorkflowGraphView(props: {
  graph: WorkflowGraph | null
  selectedNode: string
  onSelect: (node: GraphNode) => void
}) {
  return (
    <ReactFlowProvider>
      <WorkflowGraphInner {...props} />
    </ReactFlowProvider>
  )
}

function WorkflowGraphInner({
  graph,
  selectedNode,
  onSelect,
}: {
  graph: WorkflowGraph | null
  selectedNode: string
  onSelect: (node: GraphNode) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const { fitView, zoomIn, zoomOut } = useReactFlow()
  const [playback, setPlayback] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  // Layout calculations
  const layoutData = useMemo(() => {
    if (!graph || graph.nodes.length === 0) {
      return {
        positions: new Map<string, { x: number; y: number }>(),
        rows: 0,
        incomingMap: new Map<string, string[]>(),
        outgoingMap: new Map<string, string[]>(),
      }
    }
    return layout(graph)
  }, [graph])

  // Automatically fit graph to view on graph load or fullscreen toggle
  useEffect(() => {
    if (graph && graph.nodes.length > 0) {
      const timer = setTimeout(() => {
        fitView({ padding: 0.14, maxZoom: 1.1, minZoom: 0.35, duration: 400 })
      }, 60)
      return () => clearTimeout(timer)
    }
  }, [graph, isFullscreen, fitView])

  // Connected nodes and edges highlighting set
  const { connectedNodeIds, connectedEdgeIds } = useMemo(() => {
    if (!selectedNode || !graph) {
      return { connectedNodeIds: new Set<string>(), connectedEdgeIds: new Set<string>() }
    }
    const incoming = layoutData.incomingMap.get(selectedNode) || []
    const outgoing = layoutData.outgoingMap.get(selectedNode) || []
    const nodes = new Set<string>([selectedNode, ...incoming, ...outgoing])

    const edges = new Set<string>()
    graph.edges.forEach((e, idx) => {
      if (e.source === selectedNode || e.target === selectedNode) {
        edges.add(`${e.source}-${e.target}-${idx}`)
      }
    })

    return { connectedNodeIds: nodes, connectedEdgeIds: edges }
  }, [selectedNode, graph, layoutData])

  // Nodes & Edges construction
  const { nodes, edges } = useMemo(() => {
    if (!graph || graph.nodes.length === 0) {
      return { nodes: [] as FlowNode[], edges: [] as FlowEdge[] }
    }

    const { positions } = layoutData
    const hasSelection = Boolean(selectedNode)

    const flowNodes: FlowNode[] = graph.nodes.map((node) => {
      const isSelected = selectedNode === node.id
      const isConnected = connectedNodeIds.has(node.id)
      const isFailed = node.status === 'failed' || Boolean(node.error)
      const isRunning = node.status === 'running'
      const pos = positions.get(node.id) ?? { x: 0, y: 0 }

      return {
        id: node.id,
        position: pos,
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        draggable: false,
        selectable: false,
        style: {
          background: 'transparent',
          border: 0,
          padding: 0,
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
        },
        data: {
          label: (
            <button
              className={cn(
                'group relative flex h-full w-full flex-col justify-between rounded-lg border bg-surface/95 px-3 py-2 text-left shadow-card transition-all duration-200 cursor-pointer select-none',
                // Selected state
                isSelected && 'border-accent ring-2 ring-accent/30 bg-surface-2 shadow-pop scale-[1.02]',
                // Connected highlight
                !isSelected && isConnected && 'border-fg/60 ring-1 ring-fg/20 bg-surface-2/80',
                // Dim non-connected nodes when something is selected
                hasSelection && !isSelected && !isConnected && 'opacity-35 hover:opacity-85',
                // Failed state
                isFailed && 'border-danger/70 bg-danger-soft/10 text-danger-text',
                // Running state
                isRunning && 'ring-1 ring-accent/40 animate-pulse',
                // Default border hover
                !isSelected && !isFailed && !isConnected && 'border-line hover:border-line-strong hover:bg-surface-2/60',
              )}
              onClick={() => onSelect(node)}
            >
              <div className="flex w-full items-center gap-2">
                <StatusDot status={node.status} pulse={isRunning} />
                <span className="grid size-5 shrink-0 place-items-center rounded bg-surface-2 border border-line">
                  {getNodeIcon(node.type)}
                </span>
                <span
                  className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-fg"
                  title={node.name}
                >
                  {node.name}
                </span>
                <span className="rounded border border-line/60 bg-surface-2 px-1 py-0.5 font-mono text-[9.5px] uppercase text-fg-subtle">
                  {node.type}
                </span>
              </div>

              {isFailed && node.error
                ? (
                    <div className="truncate font-mono text-[11px] text-danger-text" title={node.error}>
                      {node.error}
                    </div>
                  )
                : (
                    <div className="flex w-full items-center gap-2 text-[11px] text-fg-subtle">
                      <span className="tabular">{formatMs(node.duration_ms)}</span>
                      {numeric(node.cost) > 0 && (
                        <span className="tabular">{formatMoney(node.cost)}</span>
                      )}
                      {numeric(node.tokens) > 0 && (
                        <span className="tabular">{formatCompact(node.tokens)} tok</span>
                      )}
                      {Boolean(node.retry_count && node.retry_count > 0) && (
                        <span className="tabular text-warning-text font-medium">
                          ×{node.retry_count}
                        </span>
                      )}
                    </div>
                  )}
            </button>
          ),
        },
      }
    })

    const flowEdges: FlowEdge[] = graph.edges.map((edge, index) => {
      const edgeId = `${edge.source}-${edge.target}-${index}`
      const isHighlighted = connectedEdgeIds.has(edgeId)
      const targetNode = graph.nodes.find(n => n.id === edge.target)
      const isTargetFailed = targetNode?.status === 'failed' || Boolean(targetNode?.error)
      const isTargetRunning = targetNode?.status === 'running'

      // Edge animations run when target is actively running, or when user started playback
      const isAnimated = isTargetRunning || playback

      // Color and opacity rules
      let strokeColor = 'var(--border-strong)'
      let strokeWidth = 1.5
      let opacity = 0.85

      if (isTargetFailed) {
        strokeColor = 'var(--danger)'
        strokeWidth = 2
      }
      else if (isHighlighted) {
        strokeColor = 'var(--fg)'
        strokeWidth = 2.2
        opacity = 1
      }
      else if (hasSelection) {
        opacity = 0.2
        strokeWidth = 1
      }

      return {
        id: edgeId,
        source: edge.source,
        target: edge.target,
        type: 'smoothstep',
        animated: isAnimated,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: strokeColor,
          width: 14,
          height: 14,
        },
        style: {
          stroke: strokeColor,
          strokeWidth,
          opacity,
          transition: 'all 0.2s ease',
        },
      }
    })

    return { nodes: flowNodes, edges: flowEdges }
  }, [graph, selectedNode, connectedNodeIds, connectedEdgeIds, playback, layoutData, onSelect])

  // Handle ESC key for fullscreen
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isFullscreen])

  if (!graph || graph.nodes.length === 0) {
    return (
      <EmptyState
        icon={<GitBranch />}
        title="No workflow execution graph"
        detail="Select a workflow from the list to visualize its recorded DAG trajectory, spans, and dependencies."
      />
    )
  }

  // Adaptive canvas height based on node structure
  const baseHeight = Math.min(Math.max(460, layoutData.rows * ROW_STEP + 120), 760)

  return (
    <div
      ref={containerRef}
      className={cn(
        'group relative flex flex-col w-full overflow-hidden rounded-xl border border-line bg-[#08080a] transition-all',
        isFullscreen && 'fixed inset-0 z-50 rounded-none border-none h-screen w-screen p-4 bg-[#08080a]',
      )}
      style={{ height: isFullscreen ? '100vh' : baseHeight }}
    >
      {/* Top Floating Control Bar */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5 rounded-lg border border-line bg-surface/90 px-2 py-1 shadow-card backdrop-blur-md">
        <Button
          size="icon-sm"
          variant="ghost"
          title="Zoom In"
          aria-label="Zoom In"
          onClick={() => zoomIn({ duration: 250 })}
        >
          <Plus className="size-3.5" />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          title="Zoom Out"
          aria-label="Zoom Out"
          onClick={() => zoomOut({ duration: 250 })}
        >
          <Minus className="size-3.5" />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          title="Fit to View"
          aria-label="Fit to View"
          onClick={() => fitView({ padding: 0.14, duration: 400 })}
        >
          <Maximize2 className="size-3.5" />
        </Button>
        <div className="mx-1 h-3.5 w-px bg-line" />
        <Button
          size="sm"
          variant={playback ? 'primary' : 'ghost'}
          title={playback ? 'Pause flow animation' : 'Simulate execution flow'}
          onClick={() => setPlayback(!playback)}
          icon={playback ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        >
          {playback ? 'Playing' : 'Playback'}
        </Button>
        <div className="mx-1 h-3.5 w-px bg-line" />
        <Button
          size="icon-sm"
          variant="ghost"
          title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Fullscreen'}
          aria-label="Toggle Fullscreen"
          onClick={() => setIsFullscreen(!isFullscreen)}
        >
          {isFullscreen ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
        </Button>
      </div>

      {/* React Flow Canvas */}
      <div className="h-full w-full">
        <ReactFlow
          key={`${graph.workflow_id}-${graph.trace_id}`}
          nodes={nodes}
          edges={edges}
          fitView
          fitViewOptions={{ padding: 0.14, maxZoom: 1.1, minZoom: 0.35 }}
          minZoom={0.2}
          maxZoom={1.8}
          nodesDraggable={false}
          nodesConnectable={false}
          zoomOnDoubleClick={false}
          onlyRenderVisibleElements
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            color="var(--border-strong)"
            gap={18}
            size={1.1}
          />
        </ReactFlow>
      </div>

      {/* Bottom Bar: Node Type Legend & Metadata */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface/85 px-4 py-2 text-xs text-fg-subtle backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="flex items-center gap-1.5 font-medium text-fg">
            <span>{graph.nodes.length} nodes</span>
            <span>·</span>
            <span>{graph.edges.length} edges</span>
          </span>
          <div className="h-3 w-px bg-line" />
          <span className="inline-flex items-center gap-1">
            <Bot className="size-3 text-fg" /> Agent
          </span>
          <span className="inline-flex items-center gap-1">
            <Sparkles className="size-3 text-fg-muted" /> Model
          </span>
          <span className="inline-flex items-center gap-1">
            <Wrench className="size-3 text-fg-muted" /> Tool
          </span>
          <span className="inline-flex items-center gap-1">
            <Database className="size-3 text-fg-muted" /> Memory
          </span>
        </div>
        <div className="text-[11px] text-fg-muted">
          Click any node to inspect parameters, dependencies, and replay options.
        </div>
      </div>
    </div>
  )
}
