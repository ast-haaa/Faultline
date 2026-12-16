import {
  Background,
  BackgroundVariant,
  MarkerType,
  MiniMap,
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
  Database,
  Focus,
  GitBranch,
  GitFork,
  Map as MapIcon,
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
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import type { SpanRecord, TraceDetail, WorkflowGraph } from '../../types'
import { formatCompact, formatMoney, formatMs, numeric } from '../../utils/format'
import { StatusDot } from '../ui/Badge'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/Card'

type GraphNode = WorkflowGraph['nodes'][number]

export function traceDetailToWorkflowGraph(detail: TraceDetail): WorkflowGraph {
  const spans = detail.spans ?? []
  const byId = new Map<string, SpanRecord>(spans.map(s => [s.span_id, s]))
  const nodes: GraphNode[] = spans.map(span => ({
    id: span.span_id,
    name: span.name ?? span.task_name ?? span.tool_name ?? span.model ?? span.event_type,
    type: span.span_kind ?? span.event_type,
    status: span.status,
    duration_ms: span.duration_ms,
    cost: span.estimated_cost,
    tokens: span.total_tokens,
    error: span.error_message,
    raw: span,
  }))
  const edges: WorkflowGraph['edges'] = []
  for (const span of spans) {
    if (span.parent_span_id && byId.has(span.parent_span_id)) {
      edges.push({ source: span.parent_span_id, target: span.span_id })
    }
  }
  return {
    workflow_id: detail.trace?.workflow_name ?? detail.trace?.name ?? '',
    trace_id: detail.trace?.trace_id ?? '',
    nodes,
    edges,
  }
}

const NODE_WIDTH = 252
const NODE_HEIGHT = 86
const ROW_STEP = NODE_HEIGHT + 26
const COLUMN_GAP = 104
const MAX_ROWS = 10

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

  const layerMap = new Map<number, string[]>()
  for (const n of nodes) {
    const r = rank.get(n.id) ?? 0
    const list = layerMap.get(r) || []
    list.push(n.id)
    layerMap.set(r, list)
  }

  const sortedLayers = [...layerMap.keys()].sort((a, b) => a - b)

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
          x: currentX + chunk * (NODE_WIDTH + 32),
          y: Math.max(0, offset) + row * ROW_STEP,
        })
      })
    }
    currentX += chunks * (NODE_WIDTH + 32) + COLUMN_GAP
  }

  return { positions, rows: tallest, incomingMap, outgoingMap }
}

function getNodeIcon(type: string) {
  const t = type.toLowerCase()
  if (t === 'agent')
    return <Bot className="size-4 text-fg" />
  if (t === 'model' || t === 'llm')
    return <Sparkles className="size-4 text-fg-muted" />
  if (t === 'tool')
    return <Wrench className="size-4 text-fg-muted" />
  if (t === 'memory')
    return <Database className="size-4 text-fg-muted" />
  if (t === 'retrieval' || t === 'rag')
    return <Search className="size-4 text-fg-muted" />
  if (t === 'checkpoint')
    return <Bookmark className="size-4 text-fg-muted" />
  return <GitFork className="size-4 text-fg-muted" />
}

export function WorkflowGraphView(props: {
  graph: WorkflowGraph | null
  selectedNode: string
  onSelect: (node: GraphNode) => void
  onClear?: () => void
  compact?: boolean
  height?: number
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
  onClear,
  compact = false,
  height,
}: {
  graph: WorkflowGraph | null
  selectedNode: string
  onSelect: (node: GraphNode) => void
  onClear?: () => void
  compact?: boolean
  height?: number
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const { fitView, zoomIn, zoomOut, setCenter } = useReactFlow()
  const [playback, setPlayback] = useState(false)
  const [playbackStep, setPlaybackStep] = useState(-1)
  const [showMinimap, setShowMinimap] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [isFullscreen, setIsFullscreen] = useState(false)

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

  // Step through graph nodes sequentially only while user explicitly toggled playback
  const orderedIds = useMemo(() => {
    if (!graph)
      return [] as string[]
    return [...graph.nodes]
      .sort((a, b) => {
        const pa = layoutData.positions.get(a.id) ?? { x: 0, y: 0 }
        const pb = layoutData.positions.get(b.id) ?? { x: 0, y: 0 }
        return pa.x - pb.x || pa.y - pb.y
      })
      .map(n => n.id)
  }, [graph, layoutData.positions])

  useEffect(() => {
    if (!playback || orderedIds.length === 0) {
      return
    }
    if (playbackStep < 0)
      setPlaybackStep(0)
    const timer = window.setInterval(() => {
      setPlaybackStep(step => {
        const next = step + 1
        if (next >= orderedIds.length) {
          setPlayback(false)
          return -1
        }
        return next
      })
    }, 900)
    return () => window.clearInterval(timer)
  }, [playback, orderedIds.length, playbackStep])

  useEffect(() => {
    if (graph && graph.nodes.length > 0) {
      const timer = setTimeout(() => {
        fitView({ padding: compact ? 0.1 : 0.14, maxZoom: 1.1, minZoom: 0.28, duration: 320 })
      }, 60)
      return () => clearTimeout(timer)
    }
  }, [graph, isFullscreen, compact, fitView])

  const activePlaybackId = playback && playbackStep >= 0 ? orderedIds[playbackStep] : undefined

  const { connectedNodeIds, connectedEdgeIds } = useMemo(() => {
    const focusId = activePlaybackId || selectedNode
    if (!focusId || !graph) {
      return { connectedNodeIds: new Set<string>(), connectedEdgeIds: new Set<string>() }
    }
    const incoming = layoutData.incomingMap.get(focusId) || []
    const outgoing = layoutData.outgoingMap.get(focusId) || []
    const nodes = new Set<string>([focusId, ...incoming, ...outgoing])

    const edges = new Set<string>()
    graph.edges.forEach((e, idx) => {
      if (e.source === focusId || e.target === focusId) {
        edges.add(`${e.source}-${e.target}-${idx}`)
      }
    })

    return { connectedNodeIds: nodes, connectedEdgeIds: edges }
  }, [selectedNode, activePlaybackId, graph, layoutData])

  const searchMatches = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase()
    if (!needle || !graph)
      return new Set<string>()
    return new Set(
      graph.nodes
        .filter(n => n.name.toLowerCase().includes(needle) || n.type.toLowerCase().includes(needle))
        .map(n => n.id),
    )
  }, [searchQuery, graph])

  const jumpToMatch = (query: string) => {
    const needle = query.trim().toLowerCase()
    if (!needle || !graph)
      return
    const hit = graph.nodes.find(n => n.name.toLowerCase().includes(needle) || n.type.toLowerCase().includes(needle))
    if (!hit)
      return
    const pos = layoutData.positions.get(hit.id)
    if (pos) {
      void setCenter(pos.x + NODE_WIDTH / 2, pos.y + NODE_HEIGHT / 2, { zoom: 1, duration: 320 })
    }
    onSelect(hit)
  }

  const { nodes, edges } = useMemo(() => {
    if (!graph || graph.nodes.length === 0) {
      return { nodes: [] as FlowNode[], edges: [] as FlowEdge[] }
    }

    const { positions } = layoutData
    const hasFocus = Boolean(activePlaybackId || selectedNode)
    const hasSearch = searchQuery.trim().length > 0

    const flowNodes: FlowNode[] = graph.nodes.map((node) => {
      const isSelected = (activePlaybackId || selectedNode) === node.id
      const isConnected = connectedNodeIds.has(node.id)
      const isFailed = node.status === 'failed' || Boolean(node.error)
      const isRunning = node.status === 'running'
      const isSearchHit = searchMatches.has(node.id)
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
              type="button"
              className={cn(
                'group relative flex h-full w-full cursor-pointer flex-col justify-between rounded-xl border bg-surface px-4 py-3 text-left shadow-card transition-all duration-200 select-none',
                isSelected && 'scale-[1.02] border-accent bg-surface-2 ring-2 ring-accent/30 shadow-pop',
                !isSelected && isConnected && 'border-fg/60 bg-surface-2/85 ring-1 ring-fg/20',
                hasFocus && !isSelected && !isConnected && 'opacity-35 hover:opacity-85',
                hasSearch && !isSearchHit && !isSelected && 'opacity-25 hover:opacity-80',
                hasSearch && isSearchHit && !isSelected && 'border-fg ring-1 ring-fg/40',
                isFailed && 'border-danger/70 bg-danger-soft/10 text-danger-text',
                isRunning && 'ring-1 ring-accent/40',
                !isSelected && !isFailed && !isConnected && !isSearchHit && 'border-line hover:border-line-strong hover:bg-surface-2/60',
              )}
              onClick={() => onSelect(node)}
            >
              <div className="flex w-full items-center gap-2">
                <StatusDot status={node.status} pulse={isRunning || activePlaybackId === node.id} />
                <span className="grid size-6 shrink-0 place-items-center rounded-md border border-line bg-surface-2">
                  {getNodeIcon(node.type)}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-fg" title={node.name}>
                  {node.name}
                </span>
                <span className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10.5px] uppercase text-fg-subtle">
                  {node.type}
                </span>
              </div>

              {isFailed && node.error ? (
                <div className="truncate font-mono text-[12px] text-danger-text" title={node.error}>
                  {node.error}
                </div>
              ) : (
                <div className="flex w-full items-center gap-3 font-mono text-[12px] text-fg-subtle">
                  <span className="tabular">{formatMs(node.duration_ms)}</span>
                  {numeric(node.cost) > 0 && <span className="tabular">{formatMoney(node.cost)}</span>}
                  {numeric(node.tokens) > 0 && <span className="tabular">{formatCompact(node.tokens)}t</span>}
                  {Boolean(node.retry_count && node.retry_count > 0) && (
                    <span className="tabular font-medium text-warning-text">×{node.retry_count}</span>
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
      const isPlaybackEdge = playback && isHighlighted
      const isAnimated = isTargetRunning || isPlaybackEdge

      let strokeColor = 'var(--border-strong)'
      let strokeWidth = 1.6
      let opacity = 0.85

      if (isTargetFailed) {
        strokeColor = 'var(--danger)'
        strokeWidth = 2.2
      }
      else if (isHighlighted) {
        strokeColor = 'var(--fg)'
        strokeWidth = 2.4
        opacity = 1
      }
      else if (hasFocus) {
        opacity = 0.2
        strokeWidth = 1.1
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
  }, [graph, selectedNode, activePlaybackId, searchMatches, searchQuery, connectedNodeIds, connectedEdgeIds, playback, layoutData, onSelect])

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
        detail="Select a workflow or recorded run with span parent-child links to visualize its DAG topology."
      />
    )
  }

  const baseHeight = height ?? (compact ? Math.min(Math.max(320, layoutData.rows * ROW_STEP + 90), 420) : Math.min(Math.max(480, layoutData.rows * ROW_STEP + 140), 780))

  return (
    <div
      ref={containerRef}
      className={cn(
        'group relative flex w-full flex-col overflow-hidden rounded-xl border border-line bg-canvas transition-all',
        isFullscreen && 'fixed inset-0 z-50 h-screen w-screen rounded-none border-none bg-canvas p-5',
      )}
      style={{ height: isFullscreen ? '100vh' : baseHeight }}
    >
      {/* Top Floating Control Bar */}
      <div className="absolute top-3 right-3 z-10 flex flex-wrap items-center gap-1 rounded-xl border border-line bg-surface/90 p-1 shadow-card backdrop-blur-md">
        {searchOpen && (
          <div className="flex items-center border-r border-line pr-1.5 mr-0.5">
            <input
              autoFocus
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter')
                  jumpToMatch(searchQuery)
                else if (e.key === 'Escape') {
                  setSearchOpen(false)
                  setSearchQuery('')
                }
              }}
              placeholder="Find node..."
              aria-label="Filter graph nodes"
              className="h-7 w-32 bg-transparent px-2 text-[12px] text-fg outline-none placeholder:text-fg-subtle"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear node search"
                onClick={() => setSearchQuery('')}
                className="cursor-pointer p-1 text-fg-subtle hover:text-fg"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        )}
        <Button size="icon-sm" variant={searchOpen ? 'secondary' : 'ghost'} title="Search nodes" aria-label="Search nodes" onClick={() => setSearchOpen(v => !v)}>
          <Search className="size-3.5" />
        </Button>
        <Button size="icon-sm" variant="ghost" title="Zoom In" aria-label="Zoom In" onClick={() => zoomIn({ duration: 220 })}>
          <Plus className="size-3.5" />
        </Button>
        <Button size="icon-sm" variant="ghost" title="Zoom Out" aria-label="Zoom Out" onClick={() => zoomOut({ duration: 220 })}>
          <Minus className="size-3.5" />
        </Button>
        <Button size="icon-sm" variant="ghost" title="Fit to View" aria-label="Fit to View" onClick={() => fitView({ padding: 0.14, duration: 320 })}>
          <Focus className="size-3.5" />
        </Button>
        <Button
          size="icon-sm"
          variant={showMinimap ? 'secondary' : 'ghost'}
          title="Toggle minimap"
          aria-label="Toggle minimap"
          onClick={() => setShowMinimap(v => !v)}
        >
          <MapIcon className="size-3.5" />
        </Button>
        <div className="mx-0.5 h-4 w-px bg-line" />
        <Button
          size="xs"
          variant={playback ? 'primary' : 'ghost'}
          title={playback ? 'Pause step highlight' : 'Step through recorded execution'}
          onClick={() => {
            if (playback) {
              setPlayback(false)
              setPlaybackStep(-1)
            }
            else {
              setPlaybackStep(0)
              setPlayback(true)
            }
          }}
          icon={playback ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        >
          {playback ? `Step ${playbackStep + 1}/${orderedIds.length}` : 'Playback'}
        </Button>
        {selectedNode && onClear && (
          <Button
            size="icon-sm"
            variant="ghost"
            title="Clear selection"
            aria-label="Clear selection"
            onClick={onClear}
          >
            <RotateCcw className="size-3.5" />
          </Button>
        )}
        <div className="mx-0.5 h-4 w-px bg-line" />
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

      {/* Canvas */}
      <div className="min-h-0 flex-1 w-full">
        <ReactFlow
          key={`${graph.workflow_id}-${graph.trace_id}`}
          nodes={nodes}
          edges={edges}
          onPaneClick={() => onClear?.()}
          fitView
          fitViewOptions={{ padding: compact ? 0.1 : 0.14, maxZoom: 1.1, minZoom: 0.28 }}
          minZoom={0.18}
          maxZoom={1.8}
          nodesDraggable={false}
          nodesConnectable={false}
          zoomOnDoubleClick={false}
          onlyRenderVisibleElements
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} color="var(--border-strong)" gap={20} size={1.1} />
          {showMinimap && (
            <MiniMap
              nodeColor={n => {
                const rawNode = graph.nodes.find(gn => gn.id === n.id)
                if (rawNode?.status === 'failed' || rawNode?.error)
                  return 'var(--danger)'
                if (rawNode?.status === 'running')
                  return 'var(--success)'
                return 'var(--fg-subtle)'
              }}
              maskColor="rgba(0,0,0,0.55)"
              pannable
              zoomable
            />
          )}
        </ReactFlow>
      </div>

      {/* Bottom Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface/90 px-4 py-2 text-[12px] text-fg-subtle backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <span className="font-mono font-medium text-fg tabular">
            {graph.nodes.length} nodes · {graph.edges.length} edges
          </span>
          {!compact && (
            <>
              <div className="h-3.5 w-px bg-line" />
              <span className="inline-flex items-center gap-1.5"><Bot className="size-3.5 text-fg" /> Agent</span>
              <span className="inline-flex items-center gap-1.5"><Sparkles className="size-3.5 text-fg-muted" /> Model</span>
              <span className="inline-flex items-center gap-1.5"><Wrench className="size-3.5 text-fg-muted" /> Tool</span>
              <span className="inline-flex items-center gap-1.5"><Database className="size-3.5 text-fg-muted" /> Memory</span>
            </>
          )}
        </div>
        <div className="truncate">
          {selectedNode ? 'Click canvas background to reset focus.' : 'Click a node to inspect metrics & upstream edges.'}
        </div>
      </div>
    </div>
  )
}
