import { Bot, CornerDownLeft, GitFork, Keyboard, MessagesSquare, Moon, RefreshCw, Search, Sun } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Section } from '../../appTypes'
import { cn } from '../../lib/utils'
import type { AgentSummary, SessionSummary, TraceSummary, WorkflowSummary } from '../../types'
import { formatRelative, shortId } from '../../utils/format'
import { StatusDot } from '../ui/Badge'
import { Kbd } from '../ui/Button'
import { ALL_NAV_ITEMS, SUB_NAV_ITEMS } from './nav'

interface Command {
  id: string
  group: string
  label: string
  detail?: string
  icon: ReactNode
  keywords: string
  run: () => void
}

export function CommandPalette({
  open,
  onClose,
  traces,
  sessions,
  agents = [],
  workflows = [],
  onSection,
  onTrace,
  onSession,
  onRefresh,
  onToggleTheme,
  onShowShortcuts,
  dark,
}: {
  open: boolean
  onClose: () => void
  traces: TraceSummary[]
  sessions: SessionSummary[]
  agents?: AgentSummary[]
  workflows?: WorkflowSummary[]
  onSection: (section: Section, tab?: string) => void
  onTrace: (traceId: string) => void
  onSession: (sessionId: string) => void
  onRefresh: () => void
  onToggleTheme: () => void
  onShowShortcuts: () => void
  dark: boolean
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
    }
  }, [open])

  const commands = useMemo<Command[]>(() => [
    ...ALL_NAV_ITEMS.map(item => ({
      id: `page-${item.id}`,
      group: 'Navigation',
      label: item.label,
      detail: item.description,
      icon: item.icon,
      keywords: `${item.label} ${item.description}`,
      run: () => onSection(item.id),
    })),
    ...SUB_NAV_ITEMS.map(item => ({
      id: item.id,
      group: 'Workspaces',
      label: item.label,
      detail: item.description,
      icon: item.icon,
      keywords: `${item.label} ${item.description} ${item.section} ${item.tab}`,
      run: () => onSection(item.section, item.tab),
    })),
    {
      id: 'action-theme',
      group: 'Actions',
      label: dark ? 'Switch to light theme' : 'Switch to dark theme',
      icon: dark ? <Sun strokeWidth={1.6} /> : <Moon strokeWidth={1.6} />,
      keywords: 'theme dark light appearance',
      run: onToggleTheme,
    },
    { id: 'action-refresh', group: 'Actions', label: 'Refresh dashboard data', icon: <RefreshCw strokeWidth={1.6} />, keywords: 'refresh reload sync', run: onRefresh },
    { id: 'action-shortcuts', group: 'Actions', label: 'Keyboard shortcuts', detail: 'Press ? anywhere', icon: <Keyboard strokeWidth={1.6} />, keywords: 'keyboard shortcuts hotkeys help', run: onShowShortcuts },
    ...agents.slice(0, 40).map(agent => ({
      id: `agent-${agent.agent_id}`,
      group: 'Agents',
      label: agent.agent_name,
      detail: `${agent.model ?? 'agent'} · ${agent.model_calls} calls · ${Math.round(agent.success_rate * 100)}% ok`,
      icon: <Bot strokeWidth={1.5} />,
      keywords: `agent ${agent.agent_name} ${agent.model ?? ''} ${agent.role ?? ''}`,
      run: () => onSection('agents', 'agents'),
    })),
    ...workflows.slice(0, 40).map(workflow => ({
      id: `workflow-${workflow.workflow_id}`,
      group: 'Workflows',
      label: workflow.workflow_name ?? workflow.workflow_id,
      detail: `${workflow.runs} runs · ${workflow.failed_runs ? `${workflow.failed_runs} failed` : 'healthy'}`,
      icon: <GitFork strokeWidth={1.5} />,
      keywords: `workflow dag graph ${workflow.workflow_name ?? ''} ${workflow.workflow_id}`,
      run: () => onSection('agents', 'workflows'),
    })),
    ...traces.slice(0, 200).map(trace => ({
      id: `trace-${trace.trace_id}`,
      group: 'Traces',
      label: trace.workflow_name ?? trace.name,
      detail: `${shortId(trace.trace_id)} · ${formatRelative(trace.started_at)}${trace.error_message ? ` · ${trace.error_message}` : ''}`,
      icon: <StatusDot status={trace.status} />,
      keywords: `${trace.name} ${trace.workflow_name ?? ''} ${trace.trace_id} ${trace.status} ${trace.error_type ?? ''} ${trace.model ?? ''} ${trace.session_id ?? ''}`,
      run: () => onTrace(trace.trace_id),
    })),
    ...sessions.slice(0, 50).map(session => ({
      id: `session-${session.session_id}`,
      group: 'Sessions',
      label: session.session_id,
      detail: `${session.trace_count} turns${session.user_id ? ` · ${session.user_id}` : ''}`,
      icon: <MessagesSquare strokeWidth={1.6} />,
      keywords: `session ${session.session_id} ${session.user_id ?? ''}`,
      run: () => onSession(session.session_id),
    })),
  ], [traces, sessions, agents, workflows, dark, onSection, onTrace, onSession, onRefresh, onToggleTheme, onShowShortcuts])

  const results = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    const matched = terms.length ? commands.filter(command => terms.every(term => command.keywords.toLowerCase().includes(term))) : commands.filter(command => command.group !== 'Sessions' && command.group !== 'Workspaces' && command.group !== 'Agents' && command.group !== 'Workflows')
    const limited: Command[] = []
    const perGroup = new Map<string, number>()
    for (const command of matched) {
      const count = perGroup.get(command.group) ?? 0
      if (count < (terms.length ? 8 : command.group === 'Traces' ? 5 : 20)) {
        limited.push(command)
        perGroup.set(command.group, count + 1)
      }
    }
    return limited
  }, [commands, query])

  useEffect(() => {
    setActive(0)
  }, [query])

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open)
    return null

  const run = (command: Command | undefined) => {
    if (!command)
      return
    onClose()
    command.run()
  }

  let lastGroup = ''
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[11vh]">
      <button type="button" aria-label="Close search" className="animate-fade-in absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="Command palette" className="animate-scale-in relative w-full max-w-2xl overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-pop">
        <div className="flex items-center gap-3 border-b border-line px-5">
          <Search className="size-4.5 shrink-0 text-fg-subtle" />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setActive(value => Math.min(value + 1, results.length - 1))
              }
              else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setActive(value => Math.max(value - 1, 0))
              }
              else if (event.key === 'Enter') {
                event.preventDefault()
                run(results[active])
              }
              else if (event.key === 'Escape') {
                onClose()
              }
            }}
            placeholder="Search pages, traces, sessions, and actions..."
            className="h-14 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-fg-subtle"
          />
          <Kbd>Esc</Kbd>
        </div>
        <div ref={listRef} className="max-h-[54vh] overflow-y-auto p-2">
          {results.length === 0 && (
            <div className="px-4 py-10 text-center text-[14px] text-fg-subtle">
              No results matching "{query}"
            </div>
          )}
          {results.map((command, index) => {
            const header = command.group !== lastGroup
            lastGroup = command.group
            return (
              <div key={command.id}>
                {header && (
                  <div className="px-3 pt-2.5 pb-1 text-[11.5px] font-medium tracking-[0.05em] uppercase text-fg-subtle">
                    {command.group}
                  </div>
                )}
                <button
                  type="button"
                  data-index={index}
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors [&_svg]:size-4',
                    index === active ? 'bg-surface-2 text-fg' : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg',
                  )}
                  onMouseMove={() => setActive(index)}
                  onClick={() => run(command)}
                >
                  <span className="grid size-6 shrink-0 place-items-center text-fg-subtle">{command.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-fg">{command.label}</span>
                    {command.detail && <span className="block truncate text-[12.5px] text-fg-subtle">{command.detail}</span>}
                  </span>
                  {index === active && <CornerDownLeft className="size-4 shrink-0 text-fg-subtle" />}
                </button>
              </div>
            )
          })}
        </div>
        <div className="flex items-center justify-between border-t border-line bg-surface-2/40 px-5 py-2.5 text-[12px] text-fg-subtle">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> Navigate</span>
            <span className="inline-flex items-center gap-1.5"><Kbd>Enter</Kbd> Open</span>
          </div>
          <span>Press <Kbd>?</Kbd> for all shortcuts</span>
        </div>
      </div>
    </div>
  )
}
