import { Bot, Brain, CircleDot, Database, Flag, GitBranch, RotateCcw, Save, Search, ShieldCheck, Wrench } from 'lucide-react'
import { cn } from '../../lib/utils'
import type { SpanKind } from '../../utils/traces'

export const KIND_META: Record<SpanKind, { label: string; className: string; bar: string }> = {
  workflow: { label: 'Workflow', className: 'bg-surface-3 text-fg-subtle', bar: 'bg-fg-muted/40' },
  agent: { label: 'Agent', className: 'bg-surface-2 text-fg', bar: 'bg-fg/90' },
  llm: { label: 'LLM', className: 'bg-surface-2 text-fg font-medium', bar: 'bg-fg' },
  tool: { label: 'Tool', className: 'bg-surface-3 text-fg-muted', bar: 'bg-fg-subtle' },
  retrieval: { label: 'Retrieval', className: 'bg-surface-3 text-fg-subtle', bar: 'bg-fg-muted/50' },
  memory: { label: 'Memory', className: 'bg-surface-3 text-fg-subtle', bar: 'bg-fg-muted/50' },
  approval: { label: 'Approval', className: 'bg-surface-2 text-fg', bar: 'bg-fg/80' },
  checkpoint: { label: 'Checkpoint', className: 'bg-surface-3 text-fg-subtle', bar: 'bg-fg-muted/40' },
  replay: { label: 'Replay', className: 'bg-surface-2 text-fg', bar: 'bg-fg/80' },
  span: { label: 'Span', className: 'bg-surface-3 text-fg-subtle', bar: 'bg-fg-muted/40' },
}

export function SpanKindIcon({ kind, failed = false, className }: { kind: SpanKind; failed?: boolean; className?: string }) {
  const icon = {
    workflow: <GitBranch />,
    agent: <Bot />,
    llm: <Brain />,
    tool: <Wrench />,
    retrieval: <Search />,
    memory: <Database />,
    approval: <ShieldCheck />,
    checkpoint: <Save />,
    replay: <RotateCcw />,
    span: <CircleDot />,
  }[kind]
  return (
    <span
      title={KIND_META[kind].label}
      className={cn('grid size-5 shrink-0 place-items-center rounded-[5px] [&_svg]:size-3', failed ? 'bg-danger-soft text-danger-text' : KIND_META[kind].className, className)}
    >
      {failed ? <Flag /> : icon}
    </span>
  )
}
