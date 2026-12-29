import { ArrowUpRight, Code2, GitCompare, History, Layers } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { comparePrompts, listPromptHistory } from '../api'
import { Button } from '../components/ui/Button'
import { EmptyState, PageHeader, Skeleton } from '../components/ui/Card'
import { CopyButton, CopyableId, JsonViewer } from '../components/ui/Code'
import { SearchInput, Select } from '../components/ui/Field'
import { BrandLogo } from '../components/ui/ProviderLogo'
import { StatStrip } from '../components/ui/Stat'
import { Segmented } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { PromptCompareResult, PromptSummary, PromptVersion } from '../types'
import { formatDateTime, formatDecimal, formatMoney, formatMs, formatNumber, formatRelative } from '../utils/format'

type ViewMode = 'inspect' | 'compare'

interface DiffRow {
  kind: 'same' | 'removed' | 'added'
  text: string
}

function buildLineDiff(beforeText: string | null | undefined, afterText: string | null | undefined): DiffRow[] {
  const left = (beforeText ?? '').split('\n')
  const right = (afterText ?? '').split('\n')
  const m = left.length
  const n = right.length
  // Keep DP bounded for very large prompts so UI remains instant.
  if (m * n > 90_000) {
    return [
      ...left.map(text => ({ kind: 'removed' as const, text })),
      ...right.map(text => ({ kind: 'added' as const, text })),
    ]
  }
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0))
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = left[i] === right[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const out: DiffRow[] = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (left[i] === right[j]) {
      out.push({ kind: 'same', text: left[i] })
      i += 1
      j += 1
    }
    else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ kind: 'removed', text: left[i] })
      i += 1
    }
    else {
      out.push({ kind: 'added', text: right[j] })
      j += 1
    }
  }
  while (i < m) {
    out.push({ kind: 'removed', text: left[i] })
    i += 1
  }
  while (j < n) {
    out.push({ kind: 'added', text: right[j] })
    j += 1
  }
  return out
}

function formatSignedCost(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return 'Unavailable'
  if (value === 0)
    return '$0.00'
  return `${value > 0 ? '+' : '-'}${formatMoney(Math.abs(value))}`
}

export function PromptsPage({
  prompts,
  onTrace,
}: {
  prompts: PromptSummary[]
  onTrace?: (traceId: string) => void
}) {
  const [search, setSearch] = useState('')
  const [onlyMultiVersion, setOnlyMultiVersion] = useState(false)
  const [selectedKey, setSelectedKey] = useState<string>('')
  const [history, setHistory] = useState<PromptVersion[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [inspectedId, setInspectedId] = useState<string>('')
  const [mode, setMode] = useState<ViewMode>('inspect')
  const [leftId, setLeftId] = useState('')
  const [rightId, setRightId] = useState('')
  const [comparison, setComparison] = useState<PromptCompareResult | null>(null)
  const [compareLoading, setCompareLoading] = useState(false)

  const filteredPrompts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return prompts.filter(p => {
      if (onlyMultiVersion && (p.version_count ?? 1) < 2)
        return false
      if (!q)
        return true
      const hay = `${p.prompt_name} ${p.owner} ${p.prompt_hash} ${(p.models ?? []).join(' ')}`.toLowerCase()
      return hay.includes(q)
    })
  }, [prompts, search, onlyMultiVersion])

  // Keep selected prompt synced cleanly on async updates or filtering.
  const selected = useMemo(() => {
    if (!prompts.length)
      return null
    const exact = prompts.find(p => p.latest_version === selectedKey)
    if (exact)
      return exact
    return filteredPrompts[0] ?? prompts[0]
  }, [prompts, filteredPrompts, selectedKey])

  useEffect(() => {
    if (selected && selected.latest_version !== selectedKey)
      setSelectedKey(selected.latest_version)
  }, [selected, selectedKey])

  useEffect(() => {
    if (!selected) {
      setHistory([])
      setInspectedId('')
      return
    }
    let active = true
    setHistoryLoading(true)
    listPromptHistory(selected.latest_version)
      .then(items => {
        if (!active)
          return
        setHistory(items)
        setInspectedId(items[0]?.prompt_id ?? '')
        // Prefer comparing two distinct content hashes when available.
        const newest = items[0]
        const distinctOlder = items.find(v => v.prompt_hash !== newest?.prompt_hash) ?? items[1] ?? newest
        setRightId(newest?.prompt_id ?? '')
        setLeftId(distinctOlder?.prompt_id ?? '')
      })
      .finally(() => {
        if (active)
          setHistoryLoading(false)
      })
    return () => { active = false }
  }, [selected?.latest_version])

  useEffect(() => {
    if (mode !== 'compare' || !leftId || !rightId) {
      setComparison(null)
      return
    }
    let active = true
    setCompareLoading(true)
    comparePrompts(leftId, rightId)
      .then(result => {
        if (active)
          setComparison(result)
      })
      .finally(() => {
        if (active)
          setCompareLoading(false)
      })
    return () => { active = false }
  }, [mode, leftId, rightId])

  const inspectedVersion = useMemo(
    () => history.find(v => v.prompt_id === inspectedId) ?? history[0] ?? null,
    [history, inspectedId],
  )

  const distinctContentVersions = useMemo(() => {
    return new Set(history.map(v => v.prompt_hash)).size
  }, [history])

  const multiVersionGroupCount = useMemo(
    () => prompts.filter(p => (p.version_count ?? 1) >= 2).length,
    [prompts],
  )

  if (!prompts.length) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Prompts" description="Recorded system and user prompt templates, revisions, and execution cost." />
        <EmptyState
          icon={<Code2 />}
          title="No prompt versions recorded yet"
          detail="Run an observed agent call or pass prompt metadata (such as prompt_name) so revisions can be inspected and compared here."
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Prompts"
        description={`${formatNumber(prompts.length)} prompt ${prompts.length === 1 ? 'identity' : 'identities'} · Grouped strictly where reliable identifiers or matching hashes exist.`}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[320px_1fr] lg:items-start">
        {/* Left prompt directory */}
        <aside className="overflow-hidden rounded-[8px] border border-line bg-surface lg:sticky lg:top-6">
          <div className="space-y-2 border-b border-line px-3.5 py-3">
            <div className="flex items-center justify-between text-[12px] font-medium text-fg-muted">
              <span>Prompt directory</span>
              <span className="font-mono tabular-nums text-fg-subtle">{filteredPrompts.length}</span>
            </div>
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search name, agent, model, hash..."
              className="w-full [&_input]:h-8.5 [&_input]:text-[13px]"
            />
            {multiVersionGroupCount > 0 && (
              <button
                type="button"
                onClick={() => setOnlyMultiVersion(v => !v)}
                className={cn(
                  'inline-flex w-full cursor-pointer items-center justify-between rounded-md border px-2.5 py-1.5 text-[12px] transition-colors',
                  onlyMultiVersion ? 'border-line-strong bg-surface-3 text-fg' : 'border-line bg-surface-2/40 text-fg-muted hover:text-fg',
                )}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="size-3.5" /> Multi-revision identities
                </span>
                <span className="font-mono tabular-nums">{multiVersionGroupCount}</span>
              </button>
            )}
          </div>

          <div className="max-h-[calc(100vh-300px)] divide-y divide-line overflow-y-auto">
            {filteredPrompts.length === 0 ? (
              <div className="px-4 py-6 text-center text-[13px] text-fg-muted">
                No prompts match your search.
              </div>
            ) : filteredPrompts.map(item => {
              const active = selected?.latest_version === item.latest_version
              const primaryModel = item.models?.[0]
              const primaryProvider = item.providers?.[0] ?? primaryModel
              const revisions = item.version_count ?? 1
              return (
                <button
                  key={item.latest_version}
                  type="button"
                  onClick={() => setSelectedKey(item.latest_version)}
                  className={cn(
                    'flex w-full cursor-pointer flex-col gap-1.5 px-3.5 py-3 text-left transition-colors',
                    active ? 'bg-surface-3 text-fg' : 'hover:bg-surface-2/70 text-fg-muted',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-2 text-[13px] font-medium text-fg">
                      {item.prompt_name}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-fg-subtle">
                      {formatRelative(item.last_updated)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-fg-subtle">
                    <span className="font-mono text-fg-muted">{item.owner}</span>
                    {primaryModel && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <BrandLogo hint={primaryProvider} className="size-3" />
                        {primaryModel}
                      </span>
                    )}
                    {item.identity_source === 'explicit' && (
                      <span className="rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10.5px] text-fg-muted">
                        named series
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 font-mono text-[11.5px] tabular-nums text-fg-subtle">
                    <span>
                      {revisions > 1 ? `${revisions} revisions · ` : ''}
                      {formatNumber(item.usage_count)} {item.usage_count === 1 ? 'run' : 'runs'}
                    </span>
                    <span className="flex items-center gap-2">
                      {item.avg_quality_score != null && (
                        <span className="text-fg-muted">score {formatDecimal(item.avg_quality_score)}</span>
                      )}
                      <span>{item.avg_cost != null ? formatMoney(item.avg_cost) : 'No cost'}</span>
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </aside>

        {/* Right inspection / comparison workspace */}
        {selected && (
          <div className="min-w-0 flex flex-col gap-4">
            <section className="overflow-hidden rounded-[8px] border border-line bg-surface">
              {/* Top prompt identity header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[16px] font-semibold tracking-tight text-fg">{selected.prompt_name}</h2>
                    <span className="rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-fg-muted">
                      {selected.identity_source === 'explicit' ? 'Explicit identifier' : 'Content-hash group'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-fg-muted">
                    <span>Agent <span className="font-mono text-fg">{selected.owner}</span></span>
                    <span className="inline-flex items-center gap-1">
                      Hash <CopyableId value={selected.prompt_hash} />
                    </span>
                    <span>Updated <span className="font-mono">{formatRelative(selected.last_updated)}</span></span>
                    {selected.models && selected.models.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {selected.models.map((modelName, idx) => (
                          <span
                            key={modelName}
                            className="inline-flex items-center gap-1.5 rounded border border-line bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-fg"
                          >
                            <BrandLogo hint={selected.providers?.[idx] ?? selected.providers?.[0] ?? modelName} className="size-3" />
                            {modelName}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <Segmented
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: 'inspect', label: 'Inspect' },
                    { value: 'compare', label: `Compare (${history.length})` },
                  ]}
                />
              </div>

              {/* Metrics strip using real linked telemetry */}
              <StatStrip
                items={[
                  {
                    label: 'Revisions',
                    value: formatNumber(distinctContentVersions || (selected.version_count ?? 1)),
                  },
                  {
                    label: 'Executions',
                    value: formatNumber(selected.usage_count),
                  },
                  {
                    label: 'Total Tokens',
                    value: selected.total_tokens !== null && selected.total_tokens !== undefined
                      ? formatNumber(selected.total_tokens)
                      : 'Unavailable',
                  },
                  {
                    label: 'Avg Cost',
                    value: selected.avg_cost !== null && selected.avg_cost !== undefined
                      ? formatMoney(selected.avg_cost)
                      : 'Unavailable',
                  },
                  {
                    label: 'Eval Score',
                    value: selected.avg_quality_score !== null && selected.avg_quality_score !== undefined
                      ? formatDecimal(selected.avg_quality_score)
                      : 'Unavailable',
                    hint: selected.eval_count ? `${selected.eval_count} trace evals` : undefined,
                  },
                ]}
              />

              {historyLoading ? (
                <div className="space-y-3 p-5" aria-busy="true">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-32 w-full" />
                  <Skeleton className="h-40 w-full" />
                </div>
              ) : mode === 'inspect' ? (
                <div className="grid grid-cols-1 divide-y divide-line xl:grid-cols-[260px_1fr] xl:divide-x xl:divide-y-0">
                  {/* Version history rail */}
                  <div className="flex flex-col">
                    <div className="flex items-center justify-between border-b border-line bg-surface-2/40 px-4 py-2.5 text-[12px] font-medium text-fg-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <History className="size-3.5" /> Recorded Versions
                      </span>
                      <span className="font-mono tabular-nums text-fg-subtle">{history.length}</span>
                    </div>
                    <div className="max-h-[480px] divide-y divide-line overflow-y-auto">
                      {history.map((version, index) => {
                        const active = inspectedVersion?.prompt_id === version.prompt_id
                        const versionNumber = history.length - index
                        return (
                          <button
                            key={version.prompt_id}
                            type="button"
                            onClick={() => setInspectedId(version.prompt_id)}
                            className={cn(
                              'flex w-full cursor-pointer flex-col gap-1 px-4 py-2.5 text-left transition-colors',
                              active ? 'bg-surface-3 text-fg' : 'hover:bg-surface-2/60 text-fg-muted',
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[12px] font-medium text-fg">
                                v{versionNumber} · {version.prompt_hash.slice(0, 8)}
                              </span>
                              <span className="font-mono text-[11px] text-fg-subtle">
                                {formatRelative(version.created_at)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-fg-subtle">
                              <span className="inline-flex items-center gap-1 truncate">
                                <BrandLogo hint={version.provider ?? version.model} className="size-3" />
                                {version.model ?? 'Model unavailable'}
                              </span>
                              <span>
                                {version.estimated_cost !== null && version.estimated_cost !== undefined
                                  ? formatMoney(version.estimated_cost)
                                  : 'No cost'}
                              </span>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Selected version content & execution telemetry */}
                  {inspectedVersion ? (
                    <div className="min-w-0 space-y-4 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                        <div className="flex flex-wrap items-center gap-2 text-[12px]">
                          <CopyableId value={inspectedVersion.prompt_id} full className="font-mono text-fg" />
                          <span className="text-fg-subtle">·</span>
                          <span className="font-mono text-fg-muted">{formatDateTime(inspectedVersion.created_at)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          {history.length >= 2 && (
                            <Button
                              size="xs"
                              variant="ghost"
                              icon={<GitCompare className="size-3.5" />}
                              onClick={() => {
                                setRightId(inspectedVersion.prompt_id)
                                const other = history.find(v => v.prompt_id !== inspectedVersion.prompt_id)
                                if (other)
                                  setLeftId(other.prompt_id)
                                setMode('compare')
                              }}
                            >
                              Compare
                            </Button>
                          )}
                          {inspectedVersion.trace_id && onTrace && (
                            <Button
                              size="xs"
                              variant="secondary"
                              icon={<ArrowUpRight className="size-3.5" />}
                              onClick={() => onTrace(inspectedVersion.trace_id!)}
                            >
                              Open trace
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Recorded execution details for THIS version */}
                      <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 rounded-[8px] border border-line bg-surface-2/40 px-4 py-3">
                        <MetaTile
                          label="Model"
                          value={inspectedVersion.model ? (
                            <span className="inline-flex items-center gap-1.5 font-mono">
                              <BrandLogo hint={inspectedVersion.provider ?? inspectedVersion.model} className="size-3.5" />
                              {inspectedVersion.model}
                            </span>
                          ) : 'Unavailable'}
                          muted={!inspectedVersion.model}
                        />
                        <MetaTile
                          label="Tokens (In / Out)"
                          value={inspectedVersion.total_tokens !== null && inspectedVersion.total_tokens !== undefined
                            ? `${formatNumber(inspectedVersion.prompt_tokens ?? 0)} / ${formatNumber(inspectedVersion.completion_tokens ?? 0)}`
                            : 'Unavailable'}
                          muted={inspectedVersion.total_tokens === null || inspectedVersion.total_tokens === undefined}
                        />
                        <MetaTile
                          label="Cost"
                          value={inspectedVersion.estimated_cost !== null && inspectedVersion.estimated_cost !== undefined
                            ? formatMoney(inspectedVersion.estimated_cost)
                            : 'Unavailable'}
                          muted={inspectedVersion.estimated_cost === null || inspectedVersion.estimated_cost === undefined}
                        />
                        <MetaTile
                          label="Latency"
                          value={inspectedVersion.latency_ms ? formatMs(inspectedVersion.latency_ms) : 'Unavailable'}
                          muted={!inspectedVersion.latency_ms}
                        />
                        <MetaTile
                          label="Eval Score"
                          value={inspectedVersion.eval_score !== null && inspectedVersion.eval_score !== undefined
                            ? formatDecimal(inspectedVersion.eval_score)
                            : 'Unavailable'}
                          muted={inspectedVersion.eval_score === null || inspectedVersion.eval_score === undefined}
                        />
                      </div>

                      {/* Recorded prompt content */}
                      <PromptContentPanel
                        title="System Prompt"
                        content={inspectedVersion.system_prompt}
                        emptyText="No system prompt recorded for this execution."
                      />
                      <PromptContentPanel
                        title="User Prompt"
                        content={inspectedVersion.user_prompt}
                        emptyText="No user prompt recorded for this execution."
                      />

                      {inspectedVersion.metadata != null &&
                        typeof inspectedVersion.metadata === 'object' &&
                        Object.keys(inspectedVersion.metadata as Record<string, unknown>).length > 0 && (
                        <div>
                          <div className="mb-1.5 text-[12px] font-medium text-fg-subtle">Recorded Metadata</div>
                          <JsonViewer value={inspectedVersion.metadata} label="Metadata" maxHeight="max-h-48" />
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : (
                /* Compare mode */
                <div className="space-y-4 p-5">
                  {history.length < 2 ? (
                    <div className="rounded-[8px] border border-dashed border-line px-5 py-6 text-center text-[13px] text-fg-muted">
                      Only one recorded execution exists for this prompt identity. Version comparison becomes available when multiple revisions share an explicit prompt identifier (such as <span className="font-mono text-fg">prompt_name</span>).
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="flex flex-col gap-1.5 text-[12px] font-medium text-fg-muted">
                          <span>Baseline version</span>
                          <Select value={leftId} onChange={e => setLeftId(e.target.value)}>
                            {history.map((version, idx) => (
                              <option key={version.prompt_id} value={version.prompt_id}>
                                v{history.length - idx} · {version.prompt_hash.slice(0, 8)} · {formatRelative(version.created_at)}
                              </option>
                            ))}
                          </Select>
                        </label>
                        <label className="flex flex-col gap-1.5 text-[12px] font-medium text-fg-muted">
                          <span>Candidate version</span>
                          <Select value={rightId} onChange={e => setRightId(e.target.value)}>
                            {history.map((version, idx) => (
                              <option key={version.prompt_id} value={version.prompt_id}>
                                v{history.length - idx} · {version.prompt_hash.slice(0, 8)} · {formatRelative(version.created_at)}
                              </option>
                            ))}
                          </Select>
                        </label>
                      </div>

                      {compareLoading ? (
                        <Skeleton className="h-44 w-full" />
                      ) : comparison ? (
                        <>
                          <StatStrip
                            items={[
                              {
                                label: 'Content Diff',
                                value: comparison.text_changed ? 'Changed' : 'Identical',
                              },
                              {
                                label: 'Cost Delta',
                                value: formatSignedCost(comparison.cost_difference),
                                tone: comparison.cost_difference !== null && comparison.cost_difference > 0
                                  ? 'warning'
                                  : comparison.cost_difference !== null && comparison.cost_difference < 0
                                    ? 'success'
                                    : undefined,
                              },
                              {
                                label: 'Token Delta',
                                value: comparison.token_difference !== null && comparison.token_difference !== undefined
                                  ? `${comparison.token_difference > 0 ? '+' : ''}${formatNumber(comparison.token_difference)}`
                                  : 'Unavailable',
                              },
                              {
                                label: 'Eval Delta',
                                value: comparison.quality_difference !== null && comparison.quality_difference !== undefined
                                  ? `${comparison.quality_difference > 0 ? '+' : ''}${comparison.quality_difference.toFixed(3)}`
                                  : 'Unavailable',
                                tone: comparison.quality_difference !== null && comparison.quality_difference > 0
                                  ? 'success'
                                  : comparison.quality_difference !== null && comparison.quality_difference < 0
                                    ? 'danger'
                                    : undefined,
                              },
                            ]}
                          />

                          <PromptDiffBlock
                            title="System Prompt Diff"
                            left={comparison.left?.system_prompt}
                            right={comparison.right?.system_prompt}
                          />
                          <PromptDiffBlock
                            title="User Prompt Diff"
                            left={comparison.left?.user_prompt}
                            right={comparison.right?.user_prompt}
                          />
                        </>
                      ) : null}
                    </>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}

function MetaTile({ label, value, muted = false }: { label: string; value: ReactNode; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-medium uppercase tracking-[0.04em] text-fg-subtle">{label}</div>
      <div className={cn('mt-0.5 font-mono text-[12.5px]', muted ? 'text-fg-subtle' : 'text-fg')}>
        {value}
      </div>
    </div>
  )
}

function PromptContentPanel({
  title,
  content,
  emptyText,
}: {
  title: string
  content: string | null | undefined
  emptyText: string
}) {
  const lines = content ? content.split('\n') : []
  return (
    <div className="overflow-hidden rounded-[8px] border border-line bg-canvas">
      <div className="flex items-center justify-between border-b border-line bg-surface-2/50 px-3.5 py-2">
        <span className="text-[12px] font-medium text-fg-muted">{title}</span>
        {content && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-fg-subtle">
              {lines.length} {lines.length === 1 ? 'line' : 'lines'} · {formatNumber(content.length)} chars
            </span>
            <CopyButton text={content} label="Copy" />
          </div>
        )}
      </div>
      {content ? (
        <div className="max-h-72 overflow-auto py-2.5 font-mono text-[12.5px] leading-[1.6] text-fg">
          {lines.map((line, idx) => (
            <div key={idx} className="grid grid-cols-[40px_1fr] gap-2 px-3 hover:bg-surface-2/50">
              <span className="select-none text-right text-[11.5px] text-fg-subtle">{idx + 1}</span>
              <span className="whitespace-pre-wrap break-words">{line || ' '}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="px-4 py-4 text-[12.5px] italic text-fg-subtle">{emptyText}</div>
      )}
    </div>
  )
}

function PromptDiffBlock({
  title,
  left,
  right,
}: {
  title: string
  left: string | null | undefined
  right: string | null | undefined
}) {
  const hasBoth = left !== null && left !== undefined && right !== null && right !== undefined
  const rows = useMemo(() => (hasBoth ? buildLineDiff(left, right) : []), [hasBoth, left, right])
  const changed = (left ?? '') !== (right ?? '')

  return (
    <div className="overflow-hidden rounded-[8px] border border-line bg-canvas">
      <div className="flex items-center justify-between border-b border-line bg-surface-2/50 px-3.5 py-2">
        <span className="text-[12px] font-medium text-fg-muted">{title}</span>
        <span className="font-mono text-[11px] text-fg-subtle">
          {!hasBoth ? 'Missing recorded content on one or both versions' : changed ? 'Modified' : 'Identical'}
        </span>
      </div>
      {!hasBoth ? (
        <div className="px-4 py-3 text-[12.5px] text-fg-subtle">
          {left == null && right == null
            ? 'Neither version recorded this prompt.'
            : 'Comparison requires recorded content on both selected versions.'}
        </div>
      ) : (
        <div className="max-h-64 overflow-auto py-2 font-mono text-[12px] leading-[1.6]">
          {rows.map((row, idx) => (
            <div
              key={idx}
              className={cn(
                'flex gap-2.5 px-3.5',
                row.kind === 'removed' && 'bg-danger-soft text-danger-text',
                row.kind === 'added' && 'bg-success-soft text-success-text',
                row.kind === 'same' && 'text-fg-muted',
              )}
            >
              <span className="w-3 shrink-0 select-none text-center">
                {row.kind === 'removed' ? '-' : row.kind === 'added' ? '+' : ' '}
              </span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{row.text || ' '}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
