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
import { Focus, Map as MapIcon, Minus, Network, Plus, RotateCcw, Search, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import type { SwarmDetail, SwarmEdgeKind } from '../../types'
import { formatMoney, formatNumber } from '../../utils/format'
import { StatusDot } from '../ui/Badge'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/Card'

const NODE_WIDTH = 236
const NODE_HEIGHT = 76
const MAX_ROWS = 10
const ROW_STEP = NODE_HEIGHT + 22
const COLUMN_GAP = 104

export const EDGE_STYLE: Record<SwarmEdgeKind, { color: string; dash?: string; label: string }> = {
  spawn: { color: 'var(--border-strong)', label: 'started' },
  message: { color: 'var(--fg-muted)', dash: '5 4', label: 'message' },
  handoff: { color: 'var(--fg-subtle)', label: 'handoff' },
  link: { color: 'var(--border)', dash: '2 4', label: 'link' },
}

interface GraphItem {
  id: string
  name: string
  depth: number
  order: string
  status: string
  kind: 'agent' | 'trace' | 'role'
  instances?: number
  failed?: number
  running?: number
  calls: number
  cost: number
  errors: number
}

function layout(items: GraphItem[]): { positions: Map<string, { x: number; y: number }>; rows: number } {
  const columns = new Map<number, GraphItem[]>()
  for (const item of items)
    columns.set(item.depth, [...(columns.get(item.depth) ?? []), item])
  const positions = new Map<string, { x: number; y: number }>()
  const tallest = Math.min(Math.max(...[...columns.values()].map(column => column.length), 1), MAX_ROWS)
  let x = 0
  for (const depth of [...columns.keys()].sort((a, b) => a - b)) {
    const column = (columns.get(depth) ?? []).sort((a, b) => a.order.localeCompare(b.order))
    const chunks = Math.ceil(column.length / MAX_ROWS)
    for (let chunk = 0; chunk < chunks; chunk++) {
      const slice = column.slice(chunk * MAX_ROWS, (chunk + 1) * MAX_ROWS)
      const offset = ((tallest - slice.length) * ROW_STEP) / 2
      slice.forEach((item, row) => positions.set(item.id, { x: x + chunk * (NODE_WIDTH + 32), y: offset + row * ROW_STEP }))
    }
    x += chunks * (NODE_WIDTH + 32) + COLUMN_GAP
  }
  return { positions, rows: tallest }
}

export function SwarmGraph(props: {
  detail: SwarmDetail
  view: 'agents' | 'roles'
  selected: string | null
  onSelect: (id: string) => void
  onClear?: () => void
}) {
  return (
    <ReactFlowProvider>
      <SwarmGraphInner {...props} />
    </ReactFlowProvider>
  )
}

function SwarmGraphInner({
  detail,
  view,
  selected,
  onSelect,
  onClear,
}: {
  detail: SwarmDetail
  view: 'agents' | 'roles'
  selected: string | null
  onSelect: (id: string) => void
  onClear?: () => void
}) {
  const { fitView, zoomIn, zoomOut, setCenter } = useReactFlow()
  const [showMinimap, setShowMinimap] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const graph = useMemo(() => {
    let items: GraphItem[]
    let rawEdges: Array<{ source: string; target: string; kind: SwarmEdgeKind; count: number }>
    if (view === 'roles') {
      items = detail.roles.nodes.map(role => ({
        id: role.name,
        name: role.name,
        depth: role.min_depth,
        order: role.name,
        status: role.running ? 'running' : role.failed ? 'failed' : 'succeeded',
        kind: 'role',
        instances: role.instances,
        failed: role.failed,
        running: role.running,
        calls: role.llm_calls + role.tool_calls,
        cost: role.cost,
        errors: role.failed,
      }))
      rawEdges = detail.roles.edges
    }
    else {
      const byKey = new Map(detail.nodes.map(node => [node.key, node]))
      const orderOf = (key: string | null, guard = 0): string => {
        const node = key ? byKey.get(key) : undefined
        if (!node || guard > 32)
          return ''
        return `${orderOf(node.parent_key, guard + 1)}/${node.started_at ?? ''}${node.key}`
      }
      items = detail.nodes.map(node => ({
        id: node.key,
        name: node.name,
        depth: node.depth,
        order: orderOf(node.key),
        status: node.status,
        kind: node.kind,
        calls: node.llm_calls + node.tool_calls,
        cost: node.cost,
        errors: node.errors,
      }))
      rawEdges = detail.edges
    }
    const known = new Set(items.map(item => item.id))
    const running = new Set(items.filter(item => item.status === 'running').map(item => item.id))
    const filteredEdges = rawEdges.filter(edge => known.has(edge.source) && known.has(edge.target))
    const { positions, rows } = layout(items)

    const connected = new Set<string>()
    if (selected) {
      connected.add(selected)
      for (const edge of filteredEdges) {
        if (edge.source === selected)
          connected.add(edge.target)
        if (edge.target === selected)
          connected.add(edge.source)
      }
    }
    const needle = searchQuery.trim().toLowerCase()
    const hasSearch = needle.length > 0
    const searchHits = new Set(hasSearch ? items.filter(item => item.name.toLowerCase().includes(needle)).map(i => i.id) : [])

    return {
      items,
      positions,
      rows,
      nodes: items.map((item): FlowNode => {
        const isSelected = selected === item.id
        const isNeighbor = selected ? connected.has(item.id) && !isSelected : false
        const isDimmed = (Boolean(selected) && !connected.has(item.id)) || (hasSearch && !searchHits.has(item.id) && !isSelected)
        return {
          id: item.id,
          position: positions.get(item.id) ?? { x: 0, y: 0 },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          draggable: false,
          selectable: false,
          style: { background: 'transparent', border: 0, padding: 0, width: NODE_WIDTH, height: NODE_HEIGHT },
          data: {
            label: (
              <button
                type="button"
                className={cn(
                  'group flex h-full w-full cursor-pointer flex-col justify-between rounded-xl border bg-surface px-3.5 py-2.5 text-left shadow-card transition-all',
                  isSelected
                    ? 'scale-[1.02] border-accent bg-surface-2 ring-2 ring-accent/30 shadow-pop'
                    : isNeighbor
                      ? 'border-fg/55 bg-surface-2/80 ring-1 ring-fg/20'
                      : item.status === 'failed' || item.failed
                        ? 'border-danger/60 bg-danger-soft/5 hover:border-danger'
                        : hasSearch && searchHits.has(item.id)
                          ? 'border-fg ring-1 ring-fg/40'
                          : 'border-line hover:border-line-strong hover:bg-surface-2/60',
                  isDimmed && 'opacity-35 hover:opacity-85',
                  item.status === 'running' && 'ring-1 ring-accent/30',
                )}
                onClick={() => onSelect(item.id)}
              >
                <span className="flex w-full items-center gap-2">
                  <StatusDot status={item.status} pulse={item.status === 'running'} />
                  <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-fg" title={item.name}>{item.name}</span>
                  {item.kind === 'role'
                    ? <span className="tabular rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-fg-muted">×{formatNumber(item.instances)}</span>
                    : <span className={cn('rounded-md border border-line px-1.5 py-0.5 font-mono text-[10.5px] uppercase', item.kind === 'agent' ? 'bg-surface-2 text-fg' : 'bg-surface-3 text-fg-muted')}>{item.kind}</span>}
                </span>
                <span className="flex w-full items-center gap-2.5 font-mono text-[12px] text-fg-subtle">
                  <span className="tabular">{formatNumber(item.calls)} calls</span>
                  {item.cost > 0 && <span className="tabular">{formatMoney(item.cost)}</span>}
                  {item.kind === 'role' && item.failed ? <span className="tabular font-medium text-danger-text">{formatNumber(item.failed)} failed</span> : item.errors ? <span className="tabular font-medium text-danger-text">{formatNumber(item.errors)} errors</span> : null}
                </span>
              </button>
            ),
          },
        }
      }),
      edges: filteredEdges.map((edge, index): FlowEdge => {
        const style = EDGE_STYLE[edge.kind] ?? EDGE_STYLE.link
        const isEdgeHighlighted = Boolean(selected && (edge.source === selected || edge.target === selected))
        const isEdgeActive = running.has(edge.target) || (edge.kind !== 'spawn' && (running.has(edge.source) || running.has(edge.target)))
        const stroke = isEdgeHighlighted || isEdgeActive ? 'var(--fg)' : style.color
        return {
          id: `${edge.kind}-${edge.source}-${edge.target}-${index}`,
          source: edge.source,
          target: edge.target,
          type: edge.kind === 'spawn' ? 'smoothstep' : 'default',
          animated: isEdgeActive,
          label: edge.count > 1 ? `×${edge.count}` : edge.kind === 'handoff' ? 'handoff' : undefined,
          labelStyle: { fontSize: 11, fill: 'var(--fg-muted)' },
          labelBgStyle: { fill: 'var(--surface)' },
          markerEnd: edge.kind === 'spawn' ? undefined : { type: MarkerType.ArrowClosed, color: stroke, width: 14, height: 14 },
          style: {
            stroke,
            strokeWidth: isEdgeHighlighted ? 2.2 : edge.kind === 'spawn' ? 1.6 : 1.35,
            strokeDasharray: style.dash,
            opacity: selected && !isEdgeHighlighted ? 0.2 : 0.9,
          },
        }
      }),
    }
  }, [detail, view, selected, searchQuery, onSelect])

  useEffect(() => {
    if (graph.nodes.length > 0) {
      const timer = window.setTimeout(() => {
        fitView({ padding: 0.14, maxZoom: 1.1, duration: 300 })
      }, 60)
      return () => window.clearTimeout(timer)
    }
  }, [detail.swarm_id, view, graph.nodes.length, fitView])

  const jumpToSearch = (query: string) => {
    const needle = query.trim().toLowerCase()
    if (!needle)
      return
    const hit = graph.items.find(item => item.name.toLowerCase().includes(needle))
    if (!hit)
      return
    const pos = graph.positions.get(hit.id)
    if (pos)
      void setCenter(pos.x + NODE_WIDTH / 2, pos.y + NODE_HEIGHT / 2, { zoom: 1, duration: 320 })
    onSelect(hit.id)
  }

  if (graph.nodes.length === 0)
    return <EmptyState icon={<Network />} title="No agents yet" detail="Agents appear in the swarm topology as their spans arrive." />
  const height = Math.min(Math.max(460, graph.rows * ROW_STEP * 0.78 + 120), 760)
  return (
    <div className="relative min-w-0 bg-canvas" style={{ height }}>
      <div className="absolute top-3 right-3 z-10 flex items-center gap-1 rounded-xl border border-line bg-surface/90 p-1 shadow-card backdrop-blur-md">
        {searchOpen && (
          <div className="flex items-center border-r border-line pr-1.5 mr-0.5">
            <input
              autoFocus
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter')
                  jumpToSearch(searchQuery)
                else if (e.key === 'Escape') {
                  setSearchOpen(false)
                  setSearchQuery('')
                }
              }}
              placeholder="Find node..."
              aria-label="Find swarm node"
              className="h-7 w-32 bg-transparent px-2 text-[12px] text-fg outline-none placeholder:text-fg-subtle"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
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
        <Button size="icon-sm" variant="ghost" title="Fit to View" aria-label="Fit to View" onClick={() => fitView({ padding: 0.14, duration: 300 })}>
          <Focus className="size-3.5" />
        </Button>
        <Button size="icon-sm" variant={showMinimap ? 'secondary' : 'ghost'} title="Toggle minimap" aria-label="Toggle minimap" onClick={() => setShowMinimap(v => !v)}>
          <MapIcon className="size-3.5" />
        </Button>
        {selected && onClear && (
          <Button size="icon-sm" variant="ghost" title="Clear selection" aria-label="Clear selection" onClick={onClear}>
            <RotateCcw className="size-3.5" />
          </Button>
        )}
      </div>

      <ReactFlow
        key={`${detail.swarm_id}-${view}`}
        nodes={graph.nodes}
        edges={graph.edges}
        onPaneClick={() => onClear?.()}
        fitView
        fitViewOptions={{ padding: 0.12, maxZoom: 1.1 }}
        minZoom={0.12}
        maxZoom={1.6}
        nodesDraggable={false}
        nodesConnectable={false}
        zoomOnDoubleClick={false}
        onlyRenderVisibleElements
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} color="var(--border-strong)" gap={20} size={1.1} />
        {showMinimap && <MiniMap maskColor="rgba(0,0,0,0.55)" pannable zoomable />}
      </ReactFlow>
    </div>
  )
}
