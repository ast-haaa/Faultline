import { ArrowUpRight, CheckCircle2, ChevronDown, ChevronRight, MessagesSquare, XCircle } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { getSession } from '../api'
import { BrandLogo } from '../components/ui/ProviderLogo'
import { Button } from '../components/ui/Button'
import { Callout, EmptyState, PageHeader, Skeleton } from '../components/ui/Card'
import { CopyButton, CopyableId } from '../components/ui/Code'
import { SearchInput } from '../components/ui/Field'
import { StatStrip } from '../components/ui/Stat'
import { Segmented } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { ScoreRecord, SessionDetail, SessionSummary, TraceSummary } from '../types'
import { formatMoney, formatMs, formatNumber, formatRelative } from '../utils/format'

type TurnFilter = 'all' | 'succeeded' | 'failed'

function isTurnFailed(trace: TraceSummary): boolean {
  const status = (trace.status ?? '').toLowerCase()
  return status === 'failed' || status === 'error'
}

function isTurnSucceeded(trace: TraceSummary): boolean {
  const status = (trace.status ?? '').toLowerCase()
  return status === 'succeeded' || status === 'success' || status === 'completed'
}

function formatPayloadText(value: unknown): string {
  if (value === null || value === undefined || value === '')
    return ''
  if (typeof value === 'string')
    return value
  try {
    return JSON.stringify(value, null, 2)
  }
  catch {
    return String(value)
  }
}

export function SessionsPage({
  sessions,
  initialSessionId,
  onTraceSelect,
}: {
  sessions: SessionSummary[]
  initialSessionId?: string
  onTraceSelect: (traceId: string) => void
}) {
  const [selectedId, setSelectedId] = useState(initialSessionId ?? '')
  const [sessionQuery, setSessionQuery] = useState('')
  const [turnFilter, setTurnFilter] = useState<TurnFilter>('all')
  const [turnSearch, setTurnSearch] = useState('')
  const [expandAllTurns, setExpandAllTurns] = useState(false)
  const [detail, setDetail] = useState<SessionDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (initialSessionId)
      setSelectedId(initialSessionId)
  }, [initialSessionId])

  const filteredSessions = useMemo(() => {
    const q = sessionQuery.trim().toLowerCase()
    if (!q)
      return sessions
    return sessions.filter(item =>
      `${item.session_id} ${item.user_id ?? ''}`.toLowerCase().includes(q),
    )
  }, [sessions, sessionQuery])

  const activeId = selectedId && sessions.some(item => item.session_id === selectedId)
    ? selectedId
    : filteredSessions[0]?.session_id ?? sessions[0]?.session_id ?? ''

  useEffect(() => {
    if (!activeId) {
      setDetail(null)
      return
    }
    let active = true
    setLoading(true)
    setError('')
    getSession(activeId)
      .then(result => {
        if (active)
          setDetail(result)
      })
      .catch(caught => {
        if (active)
          setError(caught instanceof Error ? caught.message : 'Failed to load conversation turns.')
      })
      .finally(() => {
        if (active)
          setLoading(false)
      })
    return () => { active = false }
  }, [activeId])

  const isSwitching = loading || (Boolean(activeId) && detail?.session_id !== activeId)

  const counts = useMemo(() => {
    const list = detail?.traces ?? []
    let succeeded = 0
    let failed = 0
    for (const trace of list) {
      if (isTurnFailed(trace))
        failed += 1
      else if (isTurnSucceeded(trace))
        succeeded += 1
    }
    return { all: list.length, succeeded, failed }
  }, [detail])

  const filteredTurns = useMemo(() => {
    const list = detail?.traces ?? []
    const q = turnSearch.trim().toLowerCase()
    return list
      .map((trace, idx) => ({ trace, turnNumber: idx + 1 }))
      .filter(({ trace }) => {
        if (turnFilter === 'failed' && !isTurnFailed(trace))
          return false
        if (turnFilter === 'succeeded' && !isTurnSucceeded(trace))
          return false
        if (!q)
          return true
        const hay = `${trace.trace_id} ${trace.workflow_name ?? ''} ${trace.name} ${trace.model ?? ''} ${trace.error_message ?? ''} ${formatPayloadText(trace.input)} ${formatPayloadText(trace.output)}`.toLowerCase()
        return hay.includes(q)
      })
  }, [detail, turnFilter, turnSearch])

  const totalDurationMs = useMemo(() => {
    if (!detail)
      return 0
    return detail.total_duration_ms ?? detail.traces.reduce((sum, trace) => sum + Number(trace.duration_ms ?? 0), 0)
  }, [detail])

  const scoresByTrace = useMemo(() => {
    const map = new Map<string, ScoreRecord[]>()
    for (const score of detail?.scores ?? []) {
      const current = map.get(score.trace_id) ?? []
      current.push(score)
      map.set(score.trace_id, current)
    }
    return map
  }, [detail])

  if (!sessions.length) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title="Sessions"
          description="Multi-turn agent conversations grouped by session ID."
        />
        <EmptyState
          icon={<MessagesSquare />}
          title="No conversations recorded yet"
          detail="Set session_id on traces or spans to group related user inputs, responses, and scores into a conversation timeline."
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Sessions"
        description={`${formatNumber(sessions.length)} recorded ${sessions.length === 1 ? 'conversation' : 'conversations'} · Each turn links directly to its execution trace.`}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px_1fr] lg:items-start">
        {/* Sticky session selector */}
        <aside className="overflow-hidden rounded-[8px] border border-line bg-surface lg:sticky lg:top-6">
          <div className="border-b border-line px-3.5 py-3">
            <div className="mb-2 flex items-center justify-between text-[12px] font-medium text-fg-muted">
              <span>Conversations</span>
              <span className="font-mono tabular-nums text-fg-subtle">{filteredSessions.length}</span>
            </div>
            <SearchInput
              value={sessionQuery}
              onChange={setSessionQuery}
              placeholder="Filter session or user..."
              className="w-full [&_input]:h-8.5 [&_input]:text-[13px]"
            />
          </div>

          <div className="max-h-[calc(100vh-270px)] divide-y divide-line overflow-y-auto">
            {filteredSessions.length === 0 ? (
              <div className="px-4 py-6 text-center text-[13px] text-fg-muted">
                No matching conversations.
              </div>
            ) : filteredSessions.map(item => {
              const selected = item.session_id === activeId
              return (
                <button
                  key={item.session_id}
                  type="button"
                  onClick={() => {
                    setSelectedId(item.session_id)
                    setTurnFilter('all')
                    setTurnSearch('')
                  }}
                  className={cn(
                    'flex w-full cursor-pointer flex-col gap-1 px-3.5 py-2.5 text-left transition-colors',
                    selected ? 'bg-surface-3 text-fg' : 'hover:bg-surface-2/70 text-fg-muted',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-[12.5px] font-medium text-fg">
                      {item.session_id}
                    </span>
                    <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-fg-subtle">
                      {formatRelative(item.last_activity_at)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[12px] text-fg-subtle">
                    <span className="truncate">
                      {item.user_id ? `user:${item.user_id} · ` : ''}
                      <span className="font-mono tabular-nums">{item.trace_count}</span> {item.trace_count === 1 ? 'turn' : 'turns'}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 font-mono text-[11.5px] tabular-nums">
                      {item.failed_traces > 0 && (
                        <span className="text-danger-text">{item.failed_traces} err</span>
                      )}
                      {Number(item.estimated_cost ?? 0) > 0 && (
                        <span>{formatMoney(item.estimated_cost)}</span>
                      )}
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </aside>

        {/* Main conversation debugging timeline */}
        <div className="min-w-0 flex flex-col gap-4">
          {error && (
            <Callout tone="danger" title="Failed to load session turns">
              {error}
            </Callout>
          )}

          {isSwitching ? (
            <div className="flex flex-col gap-4 rounded-[8px] border border-line bg-surface p-5" aria-busy="true">
              <div className="flex items-center justify-between gap-4">
                <Skeleton className="h-6 w-56" />
                <Skeleton className="h-5 w-28" />
              </div>
              <Skeleton className="h-16 w-full" />
              <div className="space-y-3 pt-2">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            </div>
          ) : detail ? (
            <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
              {/* Session header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <CopyableId value={detail.session_id} full className="font-mono text-[15px] font-semibold text-fg" />
                    {detail.user_id && (
                      <span className="rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[11.5px] text-fg-muted">
                        user:{detail.user_id}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[12.5px] text-fg-muted">
                    Started <span className="font-mono">{formatRelative(detail.started_at)}</span> · Last active{' '}
                    <span className="font-mono">{formatRelative(detail.last_activity_at)}</span>
                  </p>
                </div>

                {detail.scores.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {detail.scores.slice(0, 4).map(score => {
                      const failedScore = score.passed === false || score.value === 0
                      const passedScore = score.passed === true || (score.value !== null && score.value !== undefined && score.value > 0)
                      return (
                        <span
                          key={score.score_id}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11.5px]',
                            failedScore
                              ? 'border-danger/30 bg-danger-soft text-danger-text'
                              : passedScore
                                ? 'border-success/25 bg-success-soft text-success-text'
                                : 'border-line bg-surface-2 text-fg-muted',
                          )}
                        >
                          {score.name}: {score.label ?? (score.value !== null && score.value !== undefined ? String(score.value) : '-')}
                        </span>
                      )
                    })}
                    {detail.scores.length > 4 && (
                      <span className="text-[11.5px] text-fg-subtle">+{detail.scores.length - 4} more</span>
                    )}
                  </div>
                )}
              </div>

              {/* Compact horizontal metrics strip */}
              <StatStrip
                items={[
                  { label: 'Turns', value: formatNumber(detail.trace_count) },
                  { label: 'Failed', value: formatNumber(detail.failed_traces), tone: detail.failed_traces > 0 ? 'danger' : undefined },
                  { label: 'Tokens', value: formatNumber(detail.total_tokens) },
                  { label: 'Cost', value: Number(detail.estimated_cost ?? 0) > 0 ? formatMoney(detail.estimated_cost) : 'Unavailable' },
                  { label: 'Total Duration', value: totalDurationMs > 0 ? formatMs(totalDurationMs) : '-' },
                  { label: 'Feedback Scores', value: detail.scores.length > 0 ? formatNumber(detail.scores.length) : 'None' },
                ]}
              />

              {/* Timeline filter bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-2/40 px-5 py-2.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Segmented
                    value={turnFilter}
                    onChange={setTurnFilter}
                    options={[
                      { value: 'all', label: `All (${counts.all})` },
                      { value: 'succeeded', label: `Successful (${counts.succeeded})` },
                      { value: 'failed', label: `Failed (${counts.failed})` },
                    ]}
                  />
                  <SearchInput
                    value={turnSearch}
                    onChange={setTurnSearch}
                    placeholder="Search turns, errors..."
                    className="w-60 [&_input]:h-8 [&_input]:text-[12.5px]"
                  />
                </div>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setExpandAllTurns(value => !value)}
                >
                  {expandAllTurns ? 'Compact payloads' : 'Expand all payloads'}
                </Button>
              </div>

              {/* Conversation trace turns */}
              {filteredTurns.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
                  <p className="text-[13.5px] font-medium text-fg">No turns match the current filter</p>
                  <p className="text-[12.5px] text-fg-muted">
                    {turnFilter !== 'all'
                      ? `No ${turnFilter} turns recorded in this session.`
                      : 'No turns match your search query.'}
                  </p>
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => { setTurnFilter('all'); setTurnSearch('') }}
                  >
                    Reset filters
                  </Button>
                </div>
              ) : (
                <ol className="divide-y divide-line">
                  {filteredTurns.map(({ trace, turnNumber }) => {
                    const failed = isTurnFailed(trace)
                    const succeeded = isTurnSucceeded(trace)
                    const turnScores = scoresByTrace.get(trace.trace_id) ?? []
                    const modelLabel = trace.model && trace.model !== 'unknown' ? trace.model : null
                    const userText = formatPayloadText(trace.input)
                    const agentText = failed
                      ? (trace.error_message || formatPayloadText(trace.output) || 'Execution failed without error message.')
                      : formatPayloadText(trace.output)

                    return (
                      <li
                        key={trace.trace_id}
                        className={cn(
                          'px-5 py-3 transition-colors hover:bg-surface-2/30',
                          failed && 'border-l-2 border-l-danger',
                        )}
                      >
                        {/* Turn metadata row */}
                        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
                          <span className="font-mono font-medium tabular-nums text-fg-subtle">
                            #{String(turnNumber).padStart(2, '0')}
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-medium text-fg">
                            {trace.workflow_name ?? trace.name}
                          </span>
                          {modelLabel && (
                            <span className="inline-flex items-center gap-1.5 rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-fg-muted">
                              <BrandLogo hint={trace.provider ?? modelLabel} className="size-3" />
                              {modelLabel}
                            </span>
                          )}
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 font-medium',
                              failed ? 'text-danger-text' : succeeded ? 'text-success-text' : 'text-fg-muted',
                            )}
                          >
                            {failed ? <XCircle className="size-3.5" /> : succeeded ? <CheckCircle2 className="size-3.5" /> : null}
                            {failed ? (trace.error_type ? `Failed · ${trace.error_type}` : 'Failed') : succeeded ? 'Successful' : trace.status}
                          </span>

                          <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11.5px] tabular-nums text-fg-subtle">
                            <span>{formatRelative(trace.started_at)}</span>
                            {Number(trace.duration_ms ?? 0) > 0 && <span>{formatMs(trace.duration_ms)}</span>}
                            {Number(trace.total_tokens ?? 0) > 0 && <span>{formatNumber(trace.total_tokens)} tok</span>}
                            {Number(trace.estimated_cost ?? 0) > 0 && <span>{formatMoney(trace.estimated_cost)}</span>}
                          </div>

                          {turnScores.map(score => {
                            const bad = score.passed === false || score.value === 0
                            return (
                              <span
                                key={score.score_id}
                                className={cn(
                                  'rounded border px-1.5 py-0.5 font-mono text-[11px]',
                                  bad ? 'border-danger/30 text-danger-text' : 'border-line text-fg-muted',
                                )}
                              >
                                {score.name}: {score.label ?? String(score.value)}
                              </span>
                            )
                          })}

                          <button
                            type="button"
                            onClick={() => onTraceSelect(trace.trace_id)}
                            className="ml-auto inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-fg-muted transition-colors hover:text-fg"
                          >
                            Trace <ArrowUpRight className="size-3.5" />
                          </button>
                        </div>

                        {/* Compact debugging exchange lines */}
                        <div className="space-y-1.5 rounded-[8px] border border-line bg-canvas/60 px-3 py-2">
                          <TurnLine
                            role="User"
                            value={userText}
                            forceExpanded={expandAllTurns}
                          />
                          <div className="border-t border-line/70 pt-1.5">
                            <TurnLine
                              role="Agent"
                              value={agentText}
                              danger={failed}
                              forceExpanded={expandAllTurns}
                            />
                          </div>
                        </div>
                      </li>
                    )
                  })}
                </ol>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function TurnLine({
  role,
  value,
  danger = false,
  forceExpanded = false,
}: {
  role: 'User' | 'Agent'
  value: string
  danger?: boolean
  forceExpanded?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const isLong = value.length > 260 || value.split('\n').length > 4
  const open = forceExpanded || expanded
  const shown = open || !isLong ? value : `${value.slice(0, 260).trimEnd()}…`

  return (
    <div className="group flex items-start gap-3 text-[13px] leading-relaxed">
      <span
        className={cn(
          'mt-0.5 w-12 shrink-0 font-mono text-[11px] font-medium uppercase tracking-wide',
          role === 'User' ? 'text-fg-subtle' : danger ? 'text-danger-text' : 'text-fg-muted',
        )}
      >
        {role}
      </span>
      <div className="min-w-0 flex-1">
        {value ? (
          <pre
            className={cn(
              'm-0 whitespace-pre-wrap break-words font-sans text-[13px] leading-[1.5]',
              danger ? 'text-danger-text' : role === 'User' ? 'text-fg-muted' : 'text-fg',
            )}
          >
            {shown}
          </pre>
        ) : (
          <span className="text-[12.5px] italic text-fg-subtle">Not captured</span>
        )}
        {isLong && !forceExpanded && (
          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            className="mt-1 inline-flex cursor-pointer items-center gap-1 text-[11.5px] text-fg-subtle hover:text-fg"
          >
            {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            {open ? 'Collapse' : `Show full (${formatNumber(value.length)} chars)`}
          </button>
        )}
      </div>
      {value && (
        <CopyButton
          text={value}
          className="h-6 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
        />
      )}
    </div>
  )
}
