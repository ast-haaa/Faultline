import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Database,
  FastForward,
  GitFork,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getReplay } from '../api'
import { Badge, StatusBadge, StatusDot } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Callout, Card, EmptyState, KeyValue, PageHeader } from '../components/ui/Card'
import { CopyableId, JsonViewer } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { Select } from '../components/ui/Field'
import { StatStrip } from '../components/ui/Stat'
import { Segmented, Tabs } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { Checkpoint, ReplayDetail, ReplayRun, SpanRecord, TraceEvent, TraceSummary } from '../types'
import {
  formatCompact,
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
  onReplay: (traceId: string, spanId?: string) => void
  onTrace: (traceId: string) => void
}) {
  const [picked, setPickedTraceId] = useState('')
  const traceId = picked || replay?.source_trace_id || trace?.trace_id || traces[0]?.trace_id || ''
  const source = traces.find(item => item.trace_id === traceId) ?? trace
  const spanForSource = selectedSpan && selectedSpan.trace_id === traceId ? selectedSpan : null

  // Replay data loaded from backend API or replay result
  const [replayData, setReplayData] = useState<ReplayDetail | null>(null)
  const [loadingReplay, setLoadingReplay] = useState(false)
  const [isExecuting, setIsExecuting] = useState(false)

  // Timeline player state
  const [currentStepIndex, setCurrentStepIndex] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1)
  const [viewTab, setViewTab] = useState<'timeline' | 'checkpoints' | 'raw'>('timeline')
  const [showAllCheckpoints, setShowAllCheckpoints] = useState(false)

  const stepListRef = useRef<HTMLDivElement>(null)

  // Fetch recorded execution events for selected trace
  useEffect(() => {
    if (!traceId) {
      setReplayData(null)
      return
    }
    let cancelled = false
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
      .catch(() => {
        if (!cancelled) {
          setLoadingReplay(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [traceId])

  // Sync replay prop when backend re-execution finishes
  useEffect(() => {
    if (replay && replay.source_trace_id === traceId && replay.result) {
      const res = replay.result as ReplayDetail
      if (res.events && res.events.length > 0) {
        setReplayData(res)
        setCurrentStepIndex(0)
      }
      setIsExecuting(false)
    }
  }, [replay, traceId])

  // Extract events and checkpoints
  const events: TraceEvent[] = useMemo(() => {
    if (replayData?.events && replayData.events.length > 0) {
      return replayData.events
    }
    // Fallback to replay prop if available
    const res = (replay?.result ?? {}) as ReplayDetail
    if (res.events && res.events.length > 0) {
      return res.events
    }
    return []
  }, [replayData, replay])

  const traceCheckpoints = useMemo(() => {
    return checkpoints.filter(c => c.trace_id === traceId)
  }, [checkpoints, traceId])

  // Map step_id to checkpoint for visual connection
  const checkpointsByStep = useMemo(() => {
    const map = new Map<string, Checkpoint>()
    for (const ckpt of traceCheckpoints) {
      if (ckpt.step_id) {
        map.set(ckpt.step_id, ckpt)
      }
    }
    return map
  }, [traceCheckpoints])

  // Auto-advance playback timer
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

  // Auto-scroll timeline to active step
  useEffect(() => {
    if (stepListRef.current) {
      const activeEl = stepListRef.current.querySelector<HTMLElement>(`[data-step-index="${currentStepIndex}"]`)
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }
    }
  }, [currentStepIndex])

  // Trigger backend replay execution
  const handleTriggerReplay = useCallback(
    (targetSpanId?: string) => {
      if (!traceId)
        return
      setIsExecuting(true)
      setIsPlaying(false)
      onReplay(traceId, targetSpanId)
    },
    [traceId, onReplay],
  )

  const activeStep: TraceEvent | undefined = events[currentStepIndex]
  const matchedCheckpoint = activeStep
    ? checkpointsByStep.get(activeStep.span_id)
      || traceCheckpoints.find(
        c =>
          c.checkpoint_id
          === (activeStep.payload as Record<string, unknown>)?.checkpoint_id,
      )
    : undefined

  // Timeline progress percentage
  const progressPercent = events.length > 0 ? ((currentStepIndex + 1) / events.length) * 100 : 0

  return (
    <>
      <PageHeader
        title="Replay Workspace"
        description="Deterministic execution playback, step-by-step state inspection, and hermetic re-execution with side-effect prevention."
      />

      <div className="flex flex-col gap-4">
        {/* Top Control Bar: Source Trace Selector & Global Replay Actions */}
        <Card flush className="p-3 sm:p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {/* Left: Source Trace Selection */}
            <div className="flex flex-1 min-w-0 flex-wrap items-center gap-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-fg-subtle shrink-0">
                Source Trace:
              </span>
              <Select
                className="w-full sm:w-96 text-xs font-medium"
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
                <div className="flex items-center gap-2 text-xs">
                  <StatusBadge status={source.status} />
                  <span className="text-fg-muted">{formatMs(source.duration_ms)}</span>
                  {numeric(source.estimated_cost) > 0 && (
                    <span className="text-fg-muted">· {formatMoney(source.estimated_cost)}</span>
                  )}
                </div>
              )}
            </div>

            {/* Right: Side Effect Shield & Backend Execution Trigger */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs text-fg-muted"
                title="Model calls and tools return recorded responses without invoking external APIs or modifying outside state."
              >
                <ShieldCheck className="size-3.5 text-success" />
                <span className="font-medium text-fg">Side effects prevented</span>
              </div>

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
                {isExecuting ? 'Replaying...' : 'Re-run in sandbox'}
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

        {/* Backend Replay Run Status Alert (if active replay run completed) */}
        {replay && replay.source_trace_id === traceId && (
          <div className="rounded-xl border border-line bg-surface-2/60 p-3.5 transition-all">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="size-4 text-success shrink-0" />
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-fg">
                      Backend Replay Run Completed
                    </span>
                    <Badge tone="success" className="text-[10px]">
                      {replay.mode}
                    </Badge>
                    <CopyableId value={replay.replay_id} />
                  </div>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    Execution verified against recorded states with 0 external network requests or side effects.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 text-xs text-fg-subtle">
                <span>{events.length} steps reproduced</span>
                <span>·</span>
                <span>{formatDateTime(replay.created_at)}</span>
              </div>
            </div>
          </div>
        )}

        {/* Main Replay Workspace Body */}
        {loadingReplay && !replayData
          ? (
              <Card>
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <RotateCcw className="size-6 text-fg-subtle animate-spin mb-3" />
                  <div className="text-sm font-medium text-fg">Loading recorded trace trajectory...</div>
                  <div className="text-xs text-fg-muted mt-1">Retrieving step sequence and checkpoint data.</div>
                </div>
              </Card>
            )
          : events.length === 0
            ? (
                <Card>
                  <EmptyState
                    icon={<RotateCcw />}
                    title="No execution events found for this trace"
                    detail="Select a trace that contains recorded model calls, tool executions, or state checkpoints."
                  />
                </Card>
              )
            : (
                <div className="flex flex-col gap-4">
                  {/* Interactive Playback Control Bar */}
                  <Card flush className="p-3">
                    <div className="flex flex-col gap-3">
                      {/* Top Scrubber & Progress */}
                      <div className="flex items-center gap-3">
                        <div className="h-1.5 flex-1 rounded-full bg-surface-3 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-fg transition-all duration-300 ease-out"
                            style={{ width: `${progressPercent}%` }}
                          />
                        </div>
                        <span className="tabular text-xs font-mono font-medium text-fg whitespace-nowrap">
                          Step {currentStepIndex + 1} / {events.length}
                        </span>
                      </div>

                      {/* Controls Row */}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-1.5">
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
                            <RotateCcw className="size-3.5" />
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
                            <ChevronLeft className="size-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            className="px-3"
                            icon={isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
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
                            <ChevronRight className="size-4" />
                          </Button>

                          <div className="mx-1 h-3.5 w-px bg-line" />

                          {/* Speed Selector */}
                          <div className="flex items-center gap-1 text-xs">
                            <span className="text-fg-subtle mr-1 text-[11px]">Speed:</span>
                            {([0.5, 1, 2, 4] as PlaybackSpeed[]).map(s => (
                              <button
                                key={s}
                                className={cn(
                                  'h-6 rounded px-1.5 font-mono text-xs transition-colors cursor-pointer',
                                  playbackSpeed === s
                                    ? 'bg-surface-3 font-semibold text-fg'
                                    : 'text-fg-muted hover:text-fg hover:bg-surface-2',
                                )}
                                onClick={() => setPlaybackSpeed(s)}
                              >
                                {s}x
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* View Switcher Tabs */}
                        <div className="flex items-center gap-2">
                          <Segmented
                            size="sm"
                            value={viewTab}
                            onChange={setViewTab}
                            options={[
                              { value: 'timeline', label: 'Step Timeline' },
                              {
                                value: 'checkpoints',
                                label: `Checkpoints (${traceCheckpoints.length})`,
                              },
                              { value: 'raw', label: 'Raw Payload' },
                            ]}
                          />
                        </div>
                      </div>
                    </div>
                  </Card>

                  {/* Main Split-Pane Workspace: Timeline on Left, Inspection on Right */}
                  {viewTab === 'timeline' && (
                    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[400px_minmax(0,1fr)]">
                      {/* Left: Execution Steps Timeline */}
                      <Card
                        flush
                        title={(
                          <div className="flex items-center justify-between w-full">
                            <span className="text-[13px] font-semibold text-fg">Recorded Steps</span>
                            <span className="text-xs text-fg-subtle">{events.length} total</span>
                          </div>
                        )}
                      >
                        <div
                          ref={stepListRef}
                          className="max-h-[68vh] divide-y divide-line overflow-y-auto"
                        >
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
                                data-step-index={idx}
                                className={cn(
                                  'group flex w-full flex-col gap-1.5 px-3.5 py-2.5 text-left transition-all cursor-pointer select-none',
                                  isCurrent
                                    ? 'bg-surface-2 shadow-[inset_2px_0_0_var(--accent)] font-medium'
                                    : 'hover:bg-surface-2/60',
                                  tone === 'danger' && 'bg-danger-soft/10',
                                )}
                                onClick={() => {
                                  setIsPlaying(false)
                                  setCurrentStepIndex(idx)
                                }}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-mono text-[11px] text-fg-subtle shrink-0">
                                      #{idx + 1}
                                    </span>
                                    <span className="grid size-5 place-items-center rounded bg-surface-2 border border-line shrink-0">
                                      {icon}
                                    </span>
                                    <span
                                      className={cn(
                                        'truncate text-xs',
                                        isCurrent ? 'font-semibold text-fg' : 'text-fg',
                                      )}
                                    >
                                      {title}
                                    </span>
                                  </div>
                                  <span className="font-mono text-[10.5px] text-fg-subtle whitespace-nowrap shrink-0">
                                    {formatTime(event.timestamp)}
                                  </span>
                                </div>

                                {summary && (
                                  <p className="line-clamp-1 font-mono text-[11px] text-fg-muted pl-7">
                                    {summary}
                                  </p>
                                )}

                                {hasCheckpoint && (
                                  <div className="pl-7 mt-0.5">
                                    <span className="inline-flex items-center gap-1 rounded border border-line bg-surface-3/80 px-1.5 py-0.5 font-mono text-[10px] text-fg">
                                      <Bookmark className="size-2.5 text-fg-muted" />
                                      Checkpoint saved
                                    </span>
                                  </div>
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </Card>

                      {/* Right: Selected Step Inspector */}
                      <div className="flex min-w-0 flex-col gap-4">
                        {activeStep
                          ? (
                              <StepDetailCard
                                step={activeStep}
                                stepIndex={currentStepIndex}
                                totalSteps={events.length}
                                traceId={traceId}
                                matchedCheckpoint={matchedCheckpoint}
                                onResumeSpan={spanId => handleTriggerReplay(spanId)}
                              />
                            )
                          : (
                              <Card>
                                <EmptyState title="Select a step to inspect recorded parameters" />
                              </Card>
                            )}
                      </div>
                    </div>
                  )}

                  {/* Checkpoints Tab */}
                  {viewTab === 'checkpoints' && (
                    <Card
                      flush
                      title="State Checkpoints"
                      description="Recorded snapshots allowing step-level re-execution without re-evaluating previous nodes."
                      actions={(
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setShowAllCheckpoints(!showAllCheckpoints)}
                        >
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
                                <Bookmark className="size-3.5 text-fg-muted" />
                                <Badge tone={row.checkpoint_type.includes('fail') ? 'danger' : 'neutral'}>
                                  {row.checkpoint_type}
                                </Badge>
                              </div>
                            ),
                          },
                          {
                            label: 'Target Step / Span',
                            render: row => (
                              <span className="font-mono text-xs text-fg">
                                {row.step_id ?? 'workflow root'}
                              </span>
                            ),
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
                              <span
                                className="text-xs text-fg-subtle whitespace-nowrap"
                                title={formatDateTime(row.created_at)}
                              >
                                {formatRelative(row.created_at)}
                              </span>
                            ),
                          },
                          {
                            label: 'Action',
                            align: 'right',
                            render: row => (
                              <Button
                                size="xs"
                                variant="secondary"
                                icon={<RotateCcw />}
                                onClick={() => handleTriggerReplay(row.step_id ?? undefined)}
                              >
                                Resume here
                              </Button>
                            ),
                          },
                        ]}
                      />
                    </Card>
                  )}

                  {/* Raw Replay JSON Tab */}
                  {viewTab === 'raw' && (
                    <Card flush title="Recorded Replay Payload">
                      <div className="p-3">
                        <JsonViewer value={replayData ?? replay} label="Replay Result" />
                      </div>
                    </Card>
                  )}
                </div>
              )}
      </div>
    </>
  )
}

/**
 * Detailed Inspector for the actively highlighted step in the replay timeline
 */
function StepDetailCard({
  step,
  stepIndex,
  totalSteps,
  traceId,
  matchedCheckpoint,
  onResumeSpan,
}: {
  step: TraceEvent
  stepIndex: number
  totalSteps: number
  traceId: string
  matchedCheckpoint?: Checkpoint
  onResumeSpan: (spanId: string) => void
}) {
  const p = (step.payload ?? {}) as Record<string, unknown>
  const { title, icon, tone } = getEventMeta(step)

  const isModelCall = step.event_type.startsWith('model.')
  const isToolCall = step.event_type.startsWith('tool.')
  const isCheckpoint = step.event_type.startsWith('checkpoint.')
  const isError = step.event_type.includes('fail') || step.event_type.includes('error') || Boolean(p.error)

  return (
    <Card
      title={(
        <div className="flex items-center gap-2">
          <span className="grid size-6 place-items-center rounded bg-surface-2 border border-line">
            {icon}
          </span>
          <span className="font-semibold text-fg text-sm">{title}</span>
          <Badge outline className="font-mono text-[10px]">
            Step {stepIndex + 1}/{totalSteps}
          </Badge>
        </div>
      )}
      description={`Actor: ${step.actor} · Span: ${shortId(step.span_id)}`}
      actions={(
        <div className="flex items-center gap-2">
          <CopyableId value={step.span_id} />
          <Button
            size="sm"
            variant="secondary"
            icon={<RotateCcw />}
            onClick={() => onResumeSpan(step.span_id)}
          >
            Resume from this step
          </Button>
        </div>
      )}
    >
      <div className="flex flex-col gap-4">
        {/* Checkpoint Connection Banner */}
        {matchedCheckpoint && (
          <div className="flex items-center justify-between rounded-lg border border-line bg-surface-2 p-3">
            <div className="flex items-center gap-2.5">
              <Bookmark className="size-4 text-fg" />
              <div>
                <div className="text-xs font-semibold text-fg">
                  Associated State Checkpoint: {matchedCheckpoint.checkpoint_type}
                </div>
                <div className="font-mono text-[11px] text-fg-subtle">
                  ID: {matchedCheckpoint.checkpoint_id}
                </div>
              </div>
            </div>
            <Button
              size="xs"
              variant="secondary"
              icon={<RotateCcw />}
              onClick={() => onResumeSpan(matchedCheckpoint.step_id ?? step.span_id)}
            >
              Resume from checkpoint
            </Button>
          </div>
        )}

        {/* Error Diagnostics Callout */}
        {isError && (
          <Callout tone="danger" title="Step Execution Error">
            <div className="font-mono text-xs break-all">
              {String(p.error || p.message || 'An error occurred during this step.')}
            </div>
          </Callout>
        )}

        {/* Key Event Metadata */}
        <KeyValue
          rows={[
            ['Event Type', <Badge key="type" outline>{step.event_type}</Badge>],
            ['Actor', step.actor],
            ['Recorded At', formatDateTime(step.timestamp)],
            ['Span ID', <CopyableId key="span" value={step.span_id} />],
            [
              'Parent Span',
              step.parent_span_id ? <CopyableId key="parent" value={step.parent_span_id} /> : '-',
            ],
          ]}
        />

        {/* Model Call Inputs & Outputs */}
        {isModelCall && (
          <div className="flex flex-col gap-3">
            {Boolean(p.model || p.provider) && (
              <StatStrip
                items={[
                  { label: 'Model', value: String(p.model ?? p.provider ?? '-') },
                  {
                    label: 'Tokens',
                    value: p.total_tokens ? formatNumber(Number(p.total_tokens)) : '-',
                  },
                  {
                    label: 'Cost',
                    value: numeric(p.cost_usd ?? p.estimated_cost)
                      ? formatMoney(Number(p.cost_usd ?? p.estimated_cost))
                      : '-',
                  },
                  {
                    label: 'Latency',
                    value: p.latency_ms ? formatMs(Number(p.latency_ms)) : '-',
                  },
                ]}
              />
            )}

            {Boolean(p.prompt || p.system) && (
              <div>
                <div className="mb-1 text-xs font-semibold text-fg">Recorded Prompt Input</div>
                <div className="rounded-md border border-line bg-surface-2 p-3 font-mono text-xs text-fg max-h-48 overflow-y-auto whitespace-pre-wrap">
                  {typeof p.prompt === 'string'
                    ? p.prompt
                    : JSON.stringify(p.prompt ?? p.system, null, 2)}
                </div>
              </div>
            )}

            {p.output !== undefined && (
              <div>
                <div className="mb-1 text-xs font-semibold text-fg">Recorded Model Output</div>
                <div className="rounded-md border border-line bg-surface-2 p-3 font-mono text-xs text-fg max-h-48 overflow-y-auto whitespace-pre-wrap">
                  {typeof p.output === 'string' ? p.output : JSON.stringify(p.output, null, 2)}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tool Call Inputs & Outputs */}
        {isToolCall && (
          <div className="flex flex-col gap-3">
            {Boolean(p.tool || p.tool_name) && (
              <div className="text-xs font-semibold text-fg">
                Tool: <code className="font-mono text-xs text-fg">{String(p.tool || p.tool_name)}</code>
              </div>
            )}
            {p.input !== undefined && (
              <div>
                <div className="mb-1 text-xs font-semibold text-fg">Tool Arguments</div>
                <JsonViewer value={p.input} label="Input arguments" />
              </div>
            )}
            {p.output !== undefined && (
              <div>
                <div className="mb-1 text-xs font-semibold text-fg">Tool Return Value</div>
                <JsonViewer value={p.output} label="Tool output" />
              </div>
            )}
          </div>
        )}

        {/* Full Payload */}
        <div>
          <div className="mb-1 text-xs font-semibold text-fg">Full Recorded Payload</div>
          <JsonViewer value={p} label="Event Payload" />
        </div>
      </div>
    </Card>
  )
}

function getEventMeta(event: TraceEvent) {
  const p = (event.payload ?? {}) as Record<string, unknown>
  const type = event.event_type
  let title = type
  let icon = <GitFork className="size-3.5 text-fg-muted" />
  let tone: 'default' | 'danger' | 'warning' | 'success' | 'accent' = 'default'
  let summary = ''

  if (type.startsWith('model.')) {
    icon = <Sparkles className="size-3.5 text-fg" />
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
    icon = <Wrench className="size-3.5 text-fg-muted" />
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
    icon = <Bookmark className="size-3.5 text-fg-muted" />
    title = `Checkpoint · ${p.checkpoint_type || 'state'}`
    summary = `Step: ${p.step_id || 'workflow'}`
  }
  else if (type.startsWith('agent.')) {
    icon = <Bot className="size-3.5 text-fg" />
    const agent = (p.agent as string) || (p.role as string) || event.actor
    title = `Agent · ${agent} (${type.split('.')[1] || 'event'})`
    if (p.output) {
      summary = typeof p.output === 'string' ? p.output : JSON.stringify(p.output)
    }
  }
  else if (type.includes('fail') || type.includes('error')) {
    icon = <AlertCircle className="size-3.5 text-danger-text" />
    tone = 'danger'
    title = `Failure · ${type}`
    summary = (p.error as string) || (p.message as string) || 'Error occurred'
  }
  else if (type.startsWith('workflow.')) {
    icon = <Layers className="size-3.5 text-fg-muted" />
    title = `Workflow · ${type.split('.')[1] || 'event'}`
  }

  return { title, icon, tone, summary }
}
