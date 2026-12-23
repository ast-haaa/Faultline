import {
  AlertCircle,
  ArrowUpRight,
  Bookmark,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GitFork,
  Layers,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getReplay } from '../api'
import { Badge, StatusBadge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Callout, Card, EmptyState, KeyValue, PageHeader } from '../components/ui/Card'
import { CopyableId, JsonViewer } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { Select } from '../components/ui/Field'
import { StatStrip } from '../components/ui/Stat'
import { Segmented } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { Checkpoint, ReplayDetail, ReplayRun, SpanRecord, TraceEvent, TraceSummary } from '../types'
import {
  errorText,
  formatDateTime,
  formatMoney,
  formatMs,
  formatNumber,
  formatRelative,
  formatTime,
  numeric,
  shortId,
} from '../utils/format'

type PlaybackSpeed = 0.5 | 1 | 2 | 4

export function ReplayPage({
  checkpoints,
  replay,
  traces,
  trace,
  selectedSpan,
  onReplay,
  onTrace,
}: {
  checkpoints: Checkpoint[]
  replay: ReplayRun | null
  traces: TraceSummary[]
  trace: TraceSummary | null
  selectedSpan: SpanRecord | null
  onReplay: (traceId: string, spanId?: string) => Promise<void>
  onTrace: (traceId: string) => void
}) {
  const [picked, setPickedTraceId] = useState('')
  const traceId = picked || replay?.source_trace_id || trace?.trace_id || traces[0]?.trace_id || ''
  const source = traces.find(item => item.trace_id === traceId) ?? (trace?.trace_id === traceId ? trace : null)
  const spanForSource = selectedSpan && selectedSpan.trace_id === traceId ? selectedSpan : null

  const [replayData, setReplayData] = useState<ReplayDetail | null>(null)
  const [loadingReplay, setLoadingReplay] = useState(false)
  const [replayError, setReplayError] = useState('')
  const [isExecuting, setIsExecuting] = useState(false)

  const [currentStepIndex, setCurrentStepIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1)
  const [viewTab, setViewTab] = useState<'timeline' | 'checkpoints' | 'raw'>('timeline')
  const [showAllCheckpoints, setShowAllCheckpoints] = useState(false)

  const stepListRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!traceId) {
      setReplayData(null)
      return
    }
    let cancelled = false
    setReplayData(null)
    setReplayError('')
    setCurrentStepIndex(0)
    setIsPlaying(false)
    setLoadingReplay(true)

    getReplay(traceId)
      .then((data) => {
        if (!cancelled) {
          setReplayData(data)
          setCurrentStepIndex(0)
          setIsPlaying(false)
          setLoadingReplay(false)
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setReplayError(errorText(caught))
          setLoadingReplay(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [traceId])

  useEffect(() => {
    if (replay && replay.source_trace_id === traceId && replay.result) {
      const res = replay.result as ReplayDetail
      if (Array.isArray(res.events) && res.events.length > 0) {
        setReplayData(res)
        setCurrentStepIndex(0)
      }
      setIsExecuting(false)
    }
  }, [replay, traceId])

  const events: TraceEvent[] = useMemo(() => {
    if (replayData?.trace_id === traceId && Array.isArray(replayData.events)) {
      return replayData.events
    }
    const res = (replay?.source_trace_id === traceId ? replay.result ?? {} : {}) as ReplayDetail
    return Array.isArray(res.events) ? res.events : []
  }, [replayData, replay, traceId])

  const traceCheckpoints = useMemo(() => {
    return checkpoints.filter(c => c.trace_id === traceId)
  }, [checkpoints, traceId])

  const checkpointsByStep = useMemo(() => {
    const map = new Map<string, Checkpoint>()
    for (const ckpt of traceCheckpoints) {
      if (ckpt.step_id) {
        map.set(ckpt.step_id, ckpt)
      }
    }
    return map
  }, [traceCheckpoints])

  useEffect(() => {
    if (!isPlaying || events.length === 0)
      return
    const intervalTime = Math.max(250, 1000 / playbackSpeed)
    const timer = setInterval(() => {
      setCurrentStepIndex((prev) => {
        if (prev >= events.length - 1) {
          setIsPlaying(false)
          return prev
        }
        return prev + 1
      })
    }, intervalTime)

    return () => clearInterval(timer)
  }, [isPlaying, playbackSpeed, events.length])

  useEffect(() => {
    if (stepListRef.current) {
      const activeEl = stepListRef.current.querySelector<HTMLElement>(`[data-step-index="${currentStepIndex}"]`)
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }
    }
  }, [currentStepIndex])

  const handleTriggerReplay = useCallback(
    async (targetSpanId?: string) => {
      if (!traceId)
        return
      setIsExecuting(true)
      setIsPlaying(false)
      try {
        await onReplay(traceId, targetSpanId)
      } finally {
        setIsExecuting(false)
      }
    },
    [traceId, onReplay],
  )

  const activeStep: TraceEvent | undefined = events[currentStepIndex]
  const matchedCheckpoint = activeStep
    ? checkpointsByStep.get(activeStep.span_id)
      || traceCheckpoints.find(
        c => c.checkpoint_id === (activeStep.payload as Record<string, unknown>)?.checkpoint_id,
      )
    : undefined

  const progressPercent = events.length > 0 ? ((currentStepIndex + 1) / events.length) * 100 : 0

  return (
    <div className="flex flex-col gap-5 animate-fade-in">
      <PageHeader
        title="Replay Workspace"
        badge={
          <Badge tone="success" dot title="Recorded model and tool outputs are replayed without calling external APIs">
            Side effects prevented
          </Badge>
        }
        description="Step-by-step inspection of recorded execution trajectories and checkpoint snapshots without live code re-execution."
      />

      {/* Top Control Bar: Source Trace Selector & Actions */}
      <Card flush className="p-4 sm:p-5">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
            <span className="shrink-0 text-[12px] font-semibold tracking-[0.05em] uppercase text-fg-subtle">
              Source Trace
            </span>
            <Select
              className="w-full font-medium sm:w-96"
              value={traceId}
              onChange={e => setPickedTraceId(e.target.value)}
            >
              {traces.map(t => (
                <option key={t.trace_id} value={t.trace_id}>
                  {t.workflow_name ?? t.name} · {shortId(t.trace_id)} · {t.status}
                </option>
              ))}
            </Select>

            {source && (
              <div className="flex items-center gap-2.5 text-[13px]">
                <StatusBadge status={source.status} />
                <span className="font-mono text-fg-muted">{formatMs(source.duration_ms)}</span>
                {numeric(source.estimated_cost) > 0 && (
                  <span className="font-mono text-fg-muted">· {formatMoney(source.estimated_cost)}</span>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {spanForSource && (
              <Button
                variant="secondary"
                size="sm"
                icon={<RotateCcw />}
                disabled={isExecuting}
                onClick={() => handleTriggerReplay(spanForSource.span_id)}
              >
                Replay from span ({shortId(spanForSource.span_id)})
              </Button>
            )}

            <Button
              variant="primary"
              size="sm"
              icon={<Play />}
              disabled={!traceId || isExecuting}
              onClick={() => handleTriggerReplay()}
            >
              {isExecuting ? 'Verifying...' : 'Verify recorded replay'}
            </Button>

            {source && (
              <Button
                variant="ghost"
                size="sm"
                icon={<ArrowUpRight />}
                onClick={() => onTrace(source.trace_id)}
              >
                Open trace
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Mode Clarity Notice: Completed Backend Replay vs Recorded Playback */}
      {replay && replay.source_trace_id === traceId ? (
        <div className="rounded-xl border border-success/30 bg-success-soft/15 px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="size-5 shrink-0 text-success" />
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="text-[14px] font-semibold text-fg">
                    Recorded Trajectory Replay Ready
                  </span>
                  <Badge tone="success">{replay.mode}</Badge>
                  <CopyableId value={replay.replay_id} />
                </div>
                <p className="mt-0.5 text-[13px] text-fg-muted">
                  Reconstructed from recorded model responses, tool outputs, and checkpoints with zero external API calls or live side effects.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 text-[13px] text-fg-subtle">
              <span>{events.length} steps reproduced</span>
              <span>·</span>
              <span>{formatDateTime(replay.created_at)}</span>
            </div>
          </div>
        </div>
      ) : events.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface px-5 py-3 text-[13px] text-fg-muted">
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-fg-subtle" />
            Viewing recorded trace timeline. Click <strong className="font-medium text-fg">Verify recorded replay</strong> above to record a replay inspection snapshot from storage.
          </span>
        </div>
      )}

      {replayError && (
        <Callout tone="danger" title="Could not load recorded trace">
          {replayError}
        </Callout>
      )}

      {loadingReplay && !replayData ? (
        <Card>
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <RotateCcw className="mb-3 size-6 animate-spin text-fg-subtle" />
            <div className="text-[15px] font-medium text-fg">Loading recorded trace trajectory...</div>
            <div className="mt-1 text-[13px] text-fg-muted">Retrieving chronological events and checkpoint snapshots.</div>
          </div>
        </Card>
      ) : events.length === 0 ? (
        <Card>
          <EmptyState
            icon={<RotateCcw />}
            title="No execution events found"
            detail="Pick a trace containing model calls, tool invocations, or state checkpoints to step through playback."
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Interactive Playback Control Bar */}
          <Card flush className="p-4">
            <div className="flex flex-col gap-3.5">
              <div className="flex items-center gap-3.5">
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-3">
                  <div
                    className="h-full rounded-full bg-fg transition-all duration-300 ease-out"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <span className="tabular font-mono text-[13px] font-medium whitespace-nowrap text-fg">
                  Step {currentStepIndex + 1} / {events.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title="Jump to start"
                    disabled={currentStepIndex === 0}
                    onClick={() => {
                      setIsPlaying(false)
                      setCurrentStepIndex(0)
                    }}
                  >
                    <RotateCcw />
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title="Previous step"
                    disabled={currentStepIndex === 0}
                    onClick={() => {
                      setIsPlaying(false)
                      setCurrentStepIndex(i => Math.max(0, i - 1))
                    }}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={isPlaying ? <Pause /> : <Play />}
                    onClick={() => {
                      if (currentStepIndex >= events.length - 1) {
                        setCurrentStepIndex(0)
                      }
                      setIsPlaying(!isPlaying)
                    }}
                  >
                    {isPlaying ? 'Pause' : 'Play Timeline'}
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    title="Next step"
                    disabled={currentStepIndex >= events.length - 1}
                    onClick={() => {
                      setIsPlaying(false)
                      setCurrentStepIndex(i => Math.min(events.length - 1, i + 1))
                    }}
                  >
                    <ChevronRight />
                  </Button>

                  <div className="mx-1.5 h-4 w-px bg-line" />

                  <div className="flex items-center gap-1.5 text-[13px]">
                    <span className="mr-0.5 text-[12px] text-fg-subtle">Speed</span>
                    {([0.5, 1, 2, 4] as PlaybackSpeed[]).map(s => (
                      <button
                        key={s}
                        type="button"
                        className={cn(
                          'h-7 cursor-pointer rounded-md px-2 font-mono text-[12.5px] transition-colors',
                          playbackSpeed === s
                            ? 'bg-surface-3 font-semibold text-fg'
                            : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                        )}
                        onClick={() => setPlaybackSpeed(s)}
                      >
                        {s}x
                      </button>
                    ))}
                  </div>
                </div>

                <Segmented
                  size="sm"
                  value={viewTab}
                  onChange={setViewTab}
                  options={[
                    { value: 'timeline', label: 'Step Timeline' },
                    { value: 'checkpoints', label: `Checkpoints (${traceCheckpoints.length})` },
                    { value: 'raw', label: 'Raw Payload' },
                  ]}
                />
              </div>
            </div>
          </Card>

          {viewTab === 'timeline' && (
            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[420px_minmax(0,1fr)]">
              <Card
                flush
                title="Recorded Steps"
                description={`${events.length} chronological execution steps`}
              >
                <div ref={stepListRef} className="max-h-[68vh] divide-y divide-line overflow-y-auto">
                  {events.map((event, idx) => {
                    const isCurrent = idx === currentStepIndex
                    const { title, icon, tone, summary } = getEventMeta(event)
                    const hasCheckpoint = Boolean(
                      checkpointsByStep.has(event.span_id)
                      || (event.payload as Record<string, unknown>)?.checkpoint_id,
                    )

                    return (
                      <button
                        key={event.event_id || idx}
                        type="button"
                        data-step-index={idx}
                        className={cn(
                          'group flex w-full cursor-pointer flex-col gap-1.5 px-4 py-3.5 text-left transition-colors select-none',
                          isCurrent
                            ? 'bg-surface-2 font-medium shadow-[inset_3px_0_0_var(--accent)]'
                            : 'hover:bg-surface-2/60',
                          tone === 'danger' && 'bg-danger-soft/10',
                        )}
                        onClick={() => {
                          setIsPlaying(false)
                          setCurrentStepIndex(idx)
                        }}
                      >
                        <div className="flex items-center justify-between gap-2.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="shrink-0 font-mono text-[12px] text-fg-subtle">
                              #{idx + 1}
                            </span>
                            <span className="grid size-6 shrink-0 place-items-center rounded-md border border-line bg-surface-2">
                              {icon}
                            </span>
                            <span className={cn('truncate text-[13.5px] text-fg', isCurrent && 'font-semibold')}>
                              {title}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[12px] whitespace-nowrap text-fg-subtle">
                            {formatTime(event.timestamp)}
                          </span>
                        </div>

                        {summary && (
                          <p className="line-clamp-1 pl-8 font-mono text-[12px] text-fg-muted">
                            {summary}
                          </p>
                        )}

                        {hasCheckpoint && (
                          <div className="mt-0.5 pl-8">
                            <span className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-3 px-2 py-0.5 font-mono text-[11.5px] text-fg">
                              <Bookmark className="size-3 text-fg-muted" />
                              Checkpoint anchored
                            </span>
                          </div>
                        )}
                      </button>
                    )
                  })}
                </div>
              </Card>

              <div className="flex min-w-0 flex-col gap-5">
                {activeStep ? (
                  <StepDetailCard
                    step={activeStep}
                    stepIndex={currentStepIndex}
                    totalSteps={events.length}
                    matchedCheckpoint={matchedCheckpoint}
                    onResumeSpan={spanId => handleTriggerReplay(spanId)}
                  />
                ) : (
                  <Card>
                    <EmptyState title="Select a step to inspect recorded parameters" />
                  </Card>
                )}
              </div>
            </div>
          )}

          {viewTab === 'checkpoints' && (
            <Card
              flush
              title="State Checkpoints"
              description="Saved execution snapshots stored during the run for state inspection and external resume workflows"
              actions={(
                <Button variant="ghost" size="sm" onClick={() => setShowAllCheckpoints(!showAllCheckpoints)}>
                  {showAllCheckpoints ? 'Show this trace only' : 'Show all traces'}
                </Button>
              )}
            >
              <DataTable
                rows={showAllCheckpoints ? checkpoints : traceCheckpoints}
                rowKey={row => row.checkpoint_id}
                minWidth={640}
                empty={<EmptyState title="No checkpoints recorded" />}
                columns={[
                  {
                    label: 'Checkpoint Type',
                    sortValue: row => row.checkpoint_type,
                    render: row => (
                      <div className="flex items-center gap-2">
                        <Bookmark className="size-4 text-fg-muted" />
                        <Badge tone={row.checkpoint_type.includes('fail') ? 'danger' : 'neutral'}>
                          {row.checkpoint_type}
                        </Badge>
                      </div>
                    ),
                  },
                  {
                    label: 'Target Step / Span',
                    render: row => <span className="font-mono text-[13px] text-fg">{row.step_id ?? 'workflow root'}</span>,
                  },
                  {
                    label: 'Checkpoint ID',
                    render: row => <CopyableId value={row.checkpoint_id} />,
                  },
                  {
                    label: 'Created',
                    align: 'right',
                    sortValue: row => Date.parse(row.created_at),
                    render: row => (
                      <span className="text-[13px] whitespace-nowrap text-fg-muted" title={formatDateTime(row.created_at)}>
                        {formatRelative(row.created_at)}
                      </span>
                    ),
                  },
                  {
                    label: 'Action',
                    align: 'right',
                    render: row => (
                      <Button size="xs" variant="secondary" icon={<RotateCcw />} onClick={() => handleTriggerReplay(row.step_id ?? undefined)}>
                        Resume here
                      </Button>
                    ),
                  },
                ]}
              />
            </Card>
          )}

          {viewTab === 'raw' && (
            <Card flush title="Recorded Replay Payload">
              <div className="p-4">
                <JsonViewer value={replayData?.trace_id === traceId ? replayData : replay?.source_trace_id === traceId ? replay : null} label="Replay Result" />
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}

function StepDetailCard({
  step,
  stepIndex,
  totalSteps,
  matchedCheckpoint,
  onResumeSpan,
}: {
  step: TraceEvent
  stepIndex: number
  totalSteps: number
  matchedCheckpoint?: Checkpoint
  onResumeSpan: (spanId: string) => void
}) {
  const p = (step.payload ?? {}) as Record<string, unknown>
  const { title, icon } = getEventMeta(step)

  const isModelCall = step.event_type.startsWith('model.')
  const isToolCall = step.event_type.startsWith('tool.')
  const isError = step.event_type.includes('fail') || step.event_type.includes('error') || Boolean(p.error)

  return (
    <Card
      title={(
        <span className="flex flex-wrap items-center gap-2.5">
          <span className="grid size-7 place-items-center rounded-md border border-line bg-surface-2">
            {icon}
          </span>
          <span>{title}</span>
          <Badge outline className="font-mono">
            Step {stepIndex + 1}/{totalSteps}
          </Badge>
        </span>
      )}
      description={`Actor: ${step.actor} · Span: ${shortId(step.span_id)}`}
      actions={(
        <>
          <CopyableId value={step.span_id} />
          <Button size="sm" variant="primary" icon={<RotateCcw />} onClick={() => onResumeSpan(step.span_id)}>
            Resume from step
          </Button>
        </>
      )}
    >
      <div className="flex flex-col gap-5">
        {matchedCheckpoint && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-4">
            <div className="flex items-center gap-3">
              <Bookmark className="size-4.5 shrink-0 text-fg" />
              <div>
                <div className="text-[13.5px] font-semibold text-fg">
                  Connected Checkpoint: {matchedCheckpoint.checkpoint_type}
                </div>
                <div className="mt-0.5 font-mono text-[12px] text-fg-subtle">
                  ID: {matchedCheckpoint.checkpoint_id}
                </div>
              </div>
            </div>
            <Button size="sm" variant="secondary" icon={<RotateCcw />} onClick={() => onResumeSpan(matchedCheckpoint.step_id ?? step.span_id)}>
              Resume from checkpoint
            </Button>
          </div>
        )}

        {isError && (
          <Callout tone="danger" title="Step Execution Error">
            <div className="font-mono text-[13px] break-all">
              {eventErrorText(p) || 'An error occurred during this execution step.'}
            </div>
          </Callout>
        )}

        <KeyValue
          rows={[
            ['Event Type', <Badge key="type" outline>{step.event_type}</Badge>],
            ['Actor', step.actor],
            ['Recorded At', formatDateTime(step.timestamp)],
            ['Span ID', <CopyableId key="span" value={step.span_id} />],
            ['Parent Span', step.parent_span_id ? <CopyableId key="parent" value={step.parent_span_id} /> : '-'],
          ]}
        />

        {isModelCall && (
          <div className="flex flex-col gap-4">
            {Boolean(p.model || p.provider) && (
              <StatStrip
                items={[
                  { label: 'Model', value: String(p.model ?? p.provider ?? '-') },
                  { label: 'Tokens', value: p.total_tokens ? formatNumber(Number(p.total_tokens)) : '-' },
                  { label: 'Cost', value: numeric(p.cost_usd ?? p.estimated_cost) ? formatMoney(Number(p.cost_usd ?? p.estimated_cost)) : '-' },
                  { label: 'Latency', value: p.latency_ms ? formatMs(Number(p.latency_ms)) : '-' },
                ]}
              />
            )}

            {Boolean(p.prompt || p.system) && (
              <div>
                <div className="mb-2 text-[13px] font-semibold text-fg">Recorded Prompt Input</div>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-line bg-surface-2 p-4 font-mono text-[13px] leading-[1.6] whitespace-pre-wrap text-fg">
                  {typeof p.prompt === 'string' ? p.prompt : JSON.stringify(p.prompt ?? p.system, null, 2)}
                </div>
              </div>
            )}

            {p.output !== undefined && (
              <div>
                <div className="mb-2 text-[13px] font-semibold text-fg">Recorded Model Output</div>
                <div className="max-h-56 overflow-y-auto rounded-xl border border-line bg-surface-2 p-4 font-mono text-[13px] leading-[1.6] whitespace-pre-wrap text-fg">
                  {typeof p.output === 'string' ? p.output : JSON.stringify(p.output, null, 2)}
                </div>
              </div>
            )}
          </div>
        )}

        {isToolCall && (
          <div className="flex flex-col gap-4">
            {Boolean(p.tool || p.tool_name) && (
              <div className="text-[13.5px] font-semibold text-fg">
                Tool: <code className="font-mono text-fg">{String(p.tool || p.tool_name)}</code>
              </div>
            )}
            {(p.arguments !== undefined || p.input !== undefined) && (
              <div>
                <div className="mb-2 text-[13px] font-semibold text-fg">Tool Arguments</div>
                <JsonViewer value={p.arguments ?? p.input} label="Input arguments" />
              </div>
            )}
            {(p.result !== undefined || p.output !== undefined) && (
              <div>
                <div className="mb-2 text-[13px] font-semibold text-fg">Tool Return Value</div>
                <JsonViewer value={p.result ?? p.output} label="Tool output" />
              </div>
            )}
          </div>
        )}

        <div>
          <div className="mb-2 text-[13px] font-semibold text-fg">Full Recorded Payload</div>
          <JsonViewer value={p} label="Event Payload" />
        </div>
      </div>
    </Card>
  )
}

// Ingested errors are structured JSON, not always strings. React must
// never receive the raw error object as a child.
function eventErrorText(payload: Record<string, unknown>): string {
  const error = payload.error ?? payload.message
  if (error == null)
    return ''
  if (typeof error === 'string')
    return error
  if (typeof error === 'object' && 'message' in error && typeof error.message === 'string')
    return error.message
  return JSON.stringify(error) ?? String(error)
}

function getEventMeta(event: TraceEvent) {
  const p = (event.payload ?? {}) as Record<string, unknown>
  const type = event.event_type
  let title = type
  let icon = <GitFork className="size-4 text-fg-muted" />
  let tone: 'default' | 'danger' | 'warning' | 'success' | 'accent' = 'default'
  let summary = ''

  if (type.startsWith('model.')) {
    icon = <Sparkles className="size-4 text-fg" />
    tone = 'accent'
    const model = (p.model as string) || (p.provider as string) || 'LLM'
    title = type === 'model.call' ? `LLM Call · ${model}` : `LLM Response · ${model}`
    if (p.output) {
      summary = typeof p.output === 'string' ? p.output : JSON.stringify(p.output)
    }
    else if (p.prompt) {
      summary = typeof p.prompt === 'string' ? p.prompt : JSON.stringify(p.prompt)
    }
  }
  else if (type.startsWith('tool.')) {
    icon = <Wrench className="size-4 text-fg-muted" />
    tone = type.includes('fail') ? 'danger' : 'default'
    const tool = (p.tool_name as string) || (p.tool as string) || 'Tool'
    title = `Tool · ${tool}`
    if (p.output) {
      summary = typeof p.output === 'string' ? p.output : JSON.stringify(p.output)
    }
    else if (p.input) {
      summary = typeof p.input === 'string' ? p.input : JSON.stringify(p.input)
    }
  }
  else if (type.startsWith('checkpoint.')) {
    icon = <Bookmark className="size-4 text-fg-muted" />
    title = `Checkpoint · ${p.checkpoint_type || 'state'}`
    summary = `Step: ${p.step_id || 'workflow'}`
  }
  else if (type.startsWith('agent.')) {
    icon = <Bot className="size-4 text-fg" />
    const agent = (p.agent as string) || (p.role as string) || event.actor
    title = `Agent · ${agent} (${type.split('.')[1] || 'event'})`
    if (p.output) {
      summary = typeof p.output === 'string' ? p.output : JSON.stringify(p.output)
    }
  }
  else if (type.includes('fail') || type.includes('error')) {
    icon = <AlertCircle className="size-4 text-danger-text" />
    tone = 'danger'
    title = `Failure · ${type}`
    summary = eventErrorText(p) || 'Error occurred'
  }
  else if (type.startsWith('workflow.')) {
    icon = <Layers className="size-4 text-fg-muted" />
    title = `Workflow · ${type.split('.')[1] || 'event'}`
  }

  if (type.includes('fail') || type.includes('error') || p.error) {
    tone = 'danger'
    summary = eventErrorText(p) || summary || 'Error occurred'
  }

  return { title, icon, tone, summary }
}
