import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LandingPage } from './components/landing/LandingPage'
import {
  approveRequest,
  createReplay,
  createReplayFromSpan,
  exportTrace,
  getCostBreakdown,
  getCostCenterSummary,
  getEvaluationSummary,
  getHealth,
  getIntegrations,
  getOverview,
  getTrace,
  getWorkflowGraph,
  listAgents,
  listAlertRules,
  listApprovals,
  listAuditLogs,
  listCheckpoints,
  listEvaluations,
  listHalts,
  listMemory,
  listMemoryOperations,
  listModelCalls,
  listModels,
  listPrompts,
  listProviders,
  listRagRetrievals,
  listSessions,
  listToolCalls,
  listTraces,
  listWorkflows,
  rejectRequest,
  runEvaluation,
  setApiKey,
  subscribeLiveEvents,
} from './api'
import type { ConnectionState, Section } from './appTypes'
import { emptyData, type DashboardData, type LiveEventRecord, LEGACY_REDIRECT } from './appTypes'
import { CommandPalette } from './components/layout/CommandPalette'
import { ConnectionBanner } from './components/layout/ConnectionBanner'
import { ShortcutsDialog } from './components/layout/ShortcutsDialog'
import { useShortcuts } from './lib/shortcuts'
import { ALL_NAV_ITEMS } from './components/layout/nav'
import { Sidebar } from './components/layout/Sidebar'
import { Topbar, type DataScope, type ThemeSetting } from './components/layout/Topbar'
import { Skeleton } from './components/ui/Card'
import { Toast } from './components/ui/Overlay'
import { ApprovalsPage, PENDING_APPROVAL } from './pages/ApprovalsPage'
import { ConnectPage } from './pages/ConnectPage'
import { OverviewPage } from './pages/OverviewPage'
import { ReplayPage } from './pages/ReplayPage'
import { TracesHub } from './pages/TracesHub'
import { AgentsHub } from './pages/AgentsHub'
import { EvaluationsHub } from './pages/EvaluationsHub'
import { GuardrailsHub } from './pages/GuardrailsHub'
import { SettingsHub } from './pages/SettingsHub'
import { type TraceFilters } from './pages/TracesPage'
import type { AlertRule, HaltRecord, JsonRecord, ReplayRun, SpanRecord, TraceDetail, TraceSummary, WorkflowGraph } from './types'
import { errorText, parseFailedEndpoint, stringValue } from './utils/format'
import { defaultSpan, rangeStart, TIME_RANGES, type TimeRange } from './utils/traces'

const SECTIONS = ALL_NAV_ITEMS.map(item => item.id)
const THEME_KEY = 'faultline.theme'
const SIDEBAR_KEY = 'faultline.sidebarCollapsed'
/** The server returns at most 500 traces per request. */
const TRACE_PAGE_SIZE = 500
const TRACE_FILTER_KEYS = ['q', 'status', 'workflow', 'model', 'provider', 'agent', 'tool', 'error_type', 'session_id'] as const
/** Second key of the "g" shortcuts — 8 consolidated sections. */
const GO_TO: Record<string, Section> = { o: 'overview', t: 'traces', a: 'agents', r: 'replay', e: 'evaluations', g: 'guardrails', c: 'connect', s: 'settings' }

/** Deep links: ?trace=<id>, ?page=<section|legacySection>, ?page=swarms&swarm=<id>, ?page=datasets&experiment=<id>, &range=7d, plus trace filters. */
function initialLink(): { section: Section; traceId: string; experimentId?: string; swarmId: string; range: TimeRange; filters: TraceFilters; initialTab?: string } {
  const params = new URLSearchParams(window.location.search)
  const rawPage = params.get('page')
  const traceId = params.get('trace') ?? ''
  // Resolve legacy page names to consolidated sections
  let section: Section = 'overview'
  let initialTab: string | undefined
  if (traceId) {
    section = 'traces'
  } else if (rawPage) {
    if (SECTIONS.includes(rawPage as Section)) {
      section = rawPage as Section
    } else if (rawPage in LEGACY_REDIRECT) {
      const redirect = LEGACY_REDIRECT[rawPage as keyof typeof LEGACY_REDIRECT]
      section = redirect.section
      initialTab = redirect.tab
    }
  }
  const range = params.get('range') as TimeRange | null
  const filters: TraceFilters = {}
  for (const key of TRACE_FILTER_KEYS) {
    const value = params.get(key)
    if (value)
      filters[key] = value
  }
  return { section, traceId, experimentId: params.get('experiment') ?? undefined, swarmId: params.get('swarm') ?? '', range: range && TIME_RANGES.some(item => item.value === range) ? range : '24h', filters, initialTab }
}

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  }
  catch {
    return null
  }
}

function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  }
  catch {
    // Storage can be blocked; the preference then lasts for this page only.
  }
}

function initialTheme(): ThemeSetting {
  const param = new URLSearchParams(window.location.search).get('theme')
  const stored = param ?? readStorage(THEME_KEY) ?? readStorage('agentmesh.theme')
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
}

function DashboardApp({ onNavigateLanding }: { onNavigateLanding: () => void }) {
  const [link] = useState(initialLink)
  const [section, setSection] = useState<Section>(link.section)
  const [sectionTab, setSectionTab] = useState<string | undefined>(link.initialTab)
  const [theme, setThemeState] = useState<ThemeSetting>(initialTheme)
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  const [collapsed, setCollapsed] = useState(() => readStorage(SIDEBAR_KEY) === '1')
  const [mobileNav, setMobileNav] = useState(false)
  const [commandOpen, setCommandOpen] = useState(false)
  const [range, setRange] = useState<TimeRange>(link.range)
  const [scope, setScope] = useState<DataScope>('all')
  const [traceFilters, setTraceFilters] = useState<TraceFilters>(link.filters)
  const [data, setData] = useState<DashboardData>(emptyData)
  const [alertRules, setAlertRules] = useState<AlertRule[]>([])
  const [activeHalts, setActiveHalts] = useState(0)
  const [selectedTraceId, setSelectedTraceId] = useState(link.traceId)
  const [traceDetail, setTraceDetail] = useState<TraceDetail | null>(null)
  const [traceLoading, setTraceLoading] = useState(false)
  const [selectedSpan, setSelectedSpan] = useState<SpanRecord | null>(null)
  const [workflowGraph, setWorkflowGraph] = useState<WorkflowGraph | null>(null)
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [connection, setConnection] = useState<ConnectionState>({
    backendStatus: 'checking',
    liveStatus: 'connecting',
    lastSuccessfulRefresh: null,
    lastFailedEndpoint: null,
    lastError: null,
    lastUpdated: null,
    lastLiveEvent: null,
    retryCount: 0,
  })
  const [liveEvents, setLiveEvents] = useState<LiveEventRecord[]>([])
  const [replayResult, setReplayResult] = useState<ReplayRun | null>(null)
  const [olderTraces, setOlderTraces] = useState<{ rows: TraceSummary[]; lastPageFull: boolean; loading: boolean }>({ rows: [], lastPageFull: false, loading: false })
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [apiKeyVersion, setApiKeyVersion] = useState(0)
  const [focusedSession, setFocusedSession] = useState('')
  const [selectedSwarmId, setSelectedSwarmId] = useState(link.swarmId)
  const [toast, setToast] = useState<{ message: string; tone?: 'neutral' | 'danger' | 'success' }>({ message: '' })
  const [version, setVersion] = useState<string | undefined>()
  const liveRefreshTimer = useRef<number | null>(null)

  const dark = theme === 'dark' || (theme === 'system' && systemDark)
  const notify = useCallback((message: string, tone: 'neutral' | 'danger' | 'success' = 'neutral') => setToast({ message, tone }), [])
  const clearToast = useCallback(() => setToast({ message: '' }), [])

  const traceQuery = useMemo<JsonRecord>(() => {
    const query: JsonRecord = { limit: TRACE_PAGE_SIZE, ...traceFilters }
    const after = rangeStart(range)
    if (after)
      query.started_after = after
    if (scope === 'demo')
      query.is_demo = 'true'
    if (scope === 'real')
      query.is_demo = 'false'
    return query
  }, [traceFilters, range, scope])
  const queryRef = useRef(traceQuery)
  queryRef.current = traceQuery
  const selectedRef = useRef({ traceId: selectedTraceId, spanId: selectedSpan?.span_id })
  selectedRef.current = { traceId: selectedTraceId, spanId: selectedSpan?.span_id }

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media)
      return
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const setTheme = useCallback((next: ThemeSetting) => {
    setThemeState(next)
    writeStorage(THEME_KEY, next)
  }, [])

  const loadTrace = useCallback(async (traceId: string, keepSpanId?: string) => {
    if (!traceId)
      return
    setTraceLoading(true)
    try {
      const detail = await getTrace(traceId)
      if (selectedRef.current.traceId !== traceId)
        return
      setTraceDetail(detail)
      const rootCause = detail.insights?.findings.find(finding => finding.kind === 'root_cause')?.span_id
      setSelectedSpan(detail.spans.find(span => span.span_id === keepSpanId) ?? defaultSpan(detail.spans, rootCause))
    }
    catch (caught) {
      notify(`Could not load trace: ${errorText(caught)}`, 'danger')
    }
    finally {
      setTraceLoading(false)
    }
  }, [notify])

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [
        health,
        overview,
        traces,
        workflows,
        agents,
        providers,
        models,
        modelCalls,
        costs,
        costByWorkflow,
        costByAgent,
        costByModel,
        costByProvider,
        costByFailedRun,
        toolCalls,
        memoryRecords,
        memoryOperations,
        ragRetrievals,
        prompts,
        evaluations,
        evaluationSummary,
        approvals,
        checkpoints,
        auditLogs,
        sessions,
        integrations,
        rules,
        halts,
      ] = await Promise.all([
        getHealth(),
        getOverview(),
        listTraces(queryRef.current),
        listWorkflows(),
        listAgents(),
        listProviders(),
        listModels(),
        listModelCalls(),
        getCostCenterSummary(),
        getCostBreakdown('workflow'),
        getCostBreakdown('agent'),
        getCostBreakdown('model'),
        getCostBreakdown('provider'),
        getCostBreakdown('failed-run'),
        listToolCalls(),
        listMemory(),
        listMemoryOperations(),
        listRagRetrievals(),
        listPrompts(),
        listEvaluations(),
        getEvaluationSummary(),
        listApprovals(),
        listCheckpoints(),
        listAuditLogs(),
        listSessions(),
        getIntegrations(),
        listAlertRules().catch(() => [] as AlertRule[]),
        // Older servers have no guardrails endpoints.
        listHalts().catch(() => [] as HaltRecord[]),
      ])
      setVersion(integrations.version || stringValue(health.version) || undefined)
      setData({ overview, traces, workflows, agents, providers, models, modelCalls, costs, costByWorkflow, costByAgent, costByModel, costByProvider, costByFailedRun, toolCalls, memoryRecords, memoryOperations, ragRetrievals, prompts, evaluations, evaluationSummary, approvals, checkpoints, auditLogs, sessions, integrations })
      setAlertRules(rules)
      setActiveHalts(halts.length)
      const now = new Date().toISOString()
      setConnection(current => ({ ...current, backendStatus: 'ok', lastSuccessfulRefresh: now, lastUpdated: now, lastFailedEndpoint: null, lastError: null }))
      if (selectedRef.current.traceId)
        await loadTrace(selectedRef.current.traceId, selectedRef.current.spanId)
    }
    catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Dashboard request failed'
      setError(message)
      setConnection(current => ({
        ...current,
        backendStatus: 'failed',
        retryCount: current.retryCount + 1,
        lastFailedEndpoint: parseFailedEndpoint(message),
        lastError: message,
      }))
    }
    finally {
      setLoading(false)
      setLoaded(true)
    }
  }, [loadTrace])

  useEffect(() => {
    void refresh()
  }, [traceQuery, apiKeyVersion, refresh])

  // Open the first workflow graph once workflows are known.
  useEffect(() => {
    const first = data.workflows[0]?.workflow_id
    if (first && !workflowGraph)
      void getWorkflowGraph(first).then(setWorkflowGraph).catch(() => undefined)
  }, [data.workflows, workflowGraph])

  useEffect(() => {
    const onLiveEvent = (type: string, payloadText: string) => {
      if (type !== 'trace_event')
        return
      const now = new Date().toISOString()
      let traceId: string | undefined
      let liveType = type
      try {
        const payload = JSON.parse(payloadText) as JsonRecord
        traceId = stringValue(payload.trace_id) || undefined
        liveType = stringValue(payload.live_event || type)
      }
      catch {
        traceId = undefined
      }
      setLiveEvents(current => [{ type: liveType, at: now, trace_id: traceId }, ...current].slice(0, 40))
      setConnection(current => ({ ...current, liveStatus: 'connected', lastLiveEvent: now }))
      if (liveRefreshTimer.current === null) {
        liveRefreshTimer.current = window.setTimeout(() => {
          liveRefreshTimer.current = null
          void refresh()
        }, 1800)
      }
    }
    const close = subscribeLiveEvents({
      onOpen: () => setConnection(current => ({ ...current, liveStatus: 'connected' })),
      onEvent: onLiveEvent,
      onError: () => setConnection(current => ({ ...current, liveStatus: 'disconnected' })),
    })
    return () => {
      if (liveRefreshTimer.current !== null)
        window.clearTimeout(liveRefreshTimer.current)
      close()
    }
  }, [refresh, apiKeyVersion])

  // Keep the address bar shareable: ?page=..., ?trace=..., the time range, and trace filters.
  useEffect(() => {
    const params = new URLSearchParams()
    if (section === 'traces' && selectedTraceId)
      params.set('trace', selectedTraceId)
    else if (section !== 'overview')
      params.set('page', section)
    if (section === 'agents' && selectedSwarmId)
      params.set('swarm', selectedSwarmId)
    if (range !== '24h')
      params.set('range', range)
    if (section === 'traces' && !selectedTraceId) {
      for (const key of TRACE_FILTER_KEYS) {
        if (traceFilters[key])
          params.set(key, traceFilters[key]!)
      }
    }
    const currentPath = window.location.pathname.startsWith('/dashboard') ? window.location.pathname : '/dashboard'
    const next = `${currentPath}${params.toString() ? `?${params}` : ''}`
    if (next !== `${window.location.pathname}${window.location.search}`)
      window.history.replaceState(null, '', next)
  }, [section, selectedTraceId, selectedSwarmId, range, traceFilters])

  useEffect(() => {
    setOlderTraces({ rows: [], lastPageFull: false, loading: false })
  }, [traceQuery])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setCommandOpen(value => !value)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // "g" then a letter jumps to a page, as in GitHub and Linear; "?" lists every shortcut.
  const pendingGo = useRef<number | null>(null)
  useShortcuts({
    '?': () => setShortcutsOpen(true),
    '/': () => setCommandOpen(true),
    g: () => {
      if (pendingGo.current !== null)
        window.clearTimeout(pendingGo.current)
      pendingGo.current = window.setTimeout(() => { pendingGo.current = null }, 1200)
    },
    ...Object.fromEntries(Object.entries(GO_TO).map(([key, target]) => [key, () => {
      if (pendingGo.current === null)
        return
      window.clearTimeout(pendingGo.current)
      pendingGo.current = null
      navigate(target)
    }])),
  })

  // Opening a page from the sidebar or palette always shows its top level, so Traces returns to the list.
  const navigate = useCallback((next: Section) => {
    setSection(next)
    setSectionTab(undefined)
    setSelectedTraceId('')
    setFocusedSession('')
    setSelectedSwarmId('')
    window.scrollTo({ top: 0 })
  }, [])

  const openTrace = useCallback((traceId: string, spanId?: string) => {
    setSection('traces')
    setSelectedTraceId(traceId)
    selectedRef.current = { traceId, spanId }
    setTraceDetail(current => current?.trace?.trace_id === traceId ? current : null)
    window.scrollTo({ top: 0 })
    void loadTrace(traceId, spanId)
  }, [loadTrace])

  const openSwarm = useCallback((swarmId: string) => {
    setSection('agents')
    setSectionTab('swarms')
    setSelectedSwarmId(swarmId)
    window.scrollTo({ top: 0 })
  }, [])

  const openSession = useCallback((sessionId: string) => {
    setSection('traces')
    setSectionTab('sessions')
    setFocusedSession(sessionId)
  }, [])

  const closeTrace = useCallback(() => {
    setSelectedTraceId('')
    setTraceDetail(null)
    setSelectedSpan(null)
  }, [])

  async function handleExport(traceId: string, format: 'json' | 'otel-json' = 'json') {
    try {
      const payload = await exportTrace(traceId, format)
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = format === 'otel-json' ? `${traceId}.otel.json` : `${traceId}.json`
      anchor.click()
      URL.revokeObjectURL(url)
    }
    catch (caught) {
      notify(`Export failed: ${errorText(caught)}`, 'danger')
    }
  }

  async function handleReplay(traceId: string, spanId?: string) {
    try {
      const replay = spanId
        ? await createReplayFromSpan(traceId, spanId, { mode: 'deterministic-from-span', side_effects_disabled: true })
        : await createReplay(traceId, { mode: 'deterministic', side_effects_disabled: true })
      setReplayResult(replay)
      navigate('replay')
    }
    catch (caught) {
      notify(`Replay failed: ${errorText(caught)}`, 'danger')
    }
  }

  // The first page of traces comes with every refresh; older pages load on request and reset when the query changes.
  const allTraces = useMemo(() => [...data.traces, ...olderTraces.rows], [data.traces, olderTraces.rows])
  const hasMoreTraces = olderTraces.rows.length ? olderTraces.lastPageFull : data.traces.length >= TRACE_PAGE_SIZE

  async function loadMoreTraces() {
    setOlderTraces(current => ({ ...current, loading: true }))
    try {
      const page = await listTraces({ ...traceQuery, offset: allTraces.length })
      setOlderTraces(current => {
        const known = new Set([...data.traces, ...current.rows].map(trace => trace.trace_id))
        return { rows: [...current.rows, ...page.filter(trace => !known.has(trace.trace_id))], lastPageFull: page.length >= TRACE_PAGE_SIZE, loading: false }
      })
    }
    catch (caught) {
      setOlderTraces(current => ({ ...current, loading: false }))
      notify(`Could not load more traces: ${errorText(caught)}`, 'danger')
    }
  }

  const pendingApprovals = data.approvals.filter(approval => PENDING_APPROVAL.has(approval.status)).length
  const firingAlerts = alertRules.filter(rule => rule.enabled && rule.state === 'firing').length
  const traceIndex = allTraces.findIndex(trace => trace.trace_id === selectedTraceId)
  const traceOpen = section === 'traces' && Boolean(selectedTraceId)

  const page = (() => {
    switch (section) {
      case 'overview':
        return <OverviewPage loaded={loaded} traces={data.traces} range={range} overview={data.overview} providers={data.providers} models={data.models} costs={data.costs} liveEvents={liveEvents} pendingApprovals={pendingApprovals} firingAlerts={firingAlerts} onTrace={openTrace} onSection={navigate} onFilterTraces={filters => { setTraceFilters(filters); navigate('traces') }} />
      case 'traces':
        return (
          <TracesHub
            key={section}
            initialTab={sectionTab as 'traces' | 'sessions' | 'tools' | 'memory' | 'prompts' | undefined}
            loading={loading && !loaded}
            traces={allTraces}
            hasMore={hasMoreTraces}
            loadingMore={olderTraces.loading}
            onLoadMore={() => void loadMoreTraces()}
            filters={traceFilters}
            onFilters={setTraceFilters}
            workflows={data.workflows}
            providers={data.providers}
            models={data.models}
            range={range}
            onOpen={openTrace}
            sessions={data.sessions}
            initialSessionId={focusedSession}
            onTraceSelect={openTrace}
            toolCalls={data.toolCalls}
            memoryRecords={data.memoryRecords}
            memoryOperations={data.memoryOperations}
            ragRetrievals={data.ragRetrievals}
            prompts={data.prompts}
            traceDetail={traceDetail?.trace?.trace_id === selectedTraceId ? traceDetail : null}
            traceLoading={traceLoading}
            selectedSpan={selectedSpan}
            traceIndex={traceIndex}
            allTraces={allTraces}
            onSelectSpan={setSelectedSpan}
            onClose={closeTrace}
            onPrev={traceIndex > 0 ? () => openTrace(allTraces[traceIndex - 1].trace_id) : undefined}
            onNext={traceIndex >= 0 && traceIndex < allTraces.length - 1 ? () => openTrace(allTraces[traceIndex + 1].trace_id) : undefined}
            onExport={handleExport}
            onReplay={handleReplay}
            onOpenTrace={openTrace}
            onValidate={traceId => {
              void navigator.clipboard?.writeText(`faultline validate traces --trace ${traceId}`)
              notify('Copied the validation command to the clipboard.', 'success')
            }}
            onOpenSession={openSession}
            onOpenSwarm={openSwarm}
            onNotify={notify}
          />
        )
      case 'agents':
        return (
          <AgentsHub
            key={section}
            initialTab={sectionTab as 'agents' | 'swarms' | 'workflows' | undefined}
            agents={data.agents}
            traces={data.traces}
            modelCalls={data.modelCalls}
            toolCalls={data.toolCalls}
            onTrace={openTrace}
            refreshKey={connection.lastSuccessfulRefresh}
            range={range}
            selectedSwarmId={selectedSwarmId}
            onSelectSwarm={setSelectedSwarmId}
            workflows={data.workflows}
            approvals={data.approvals}
            checkpoints={data.checkpoints}
            activeGraph={workflowGraph}
            onGraph={workflowId => void getWorkflowGraph(workflowId).then(setWorkflowGraph)}
            onNodeReplay={handleReplay}
          />
        )
      case 'replay':
        return <ReplayPage checkpoints={data.checkpoints} replay={replayResult} traces={data.traces} trace={traceDetail?.trace ?? null} selectedSpan={selectedSpan} onReplay={handleReplay} onTrace={openTrace} />
      case 'evaluations':
        return (
          <EvaluationsHub
            key={section}
            initialTab={sectionTab as 'evaluations' | 'datasets' | undefined}
            summary={data.evaluationSummary}
            evaluations={data.evaluations}
            onRun={() => void runEvaluation({ evaluator: 'mock-evaluator', evaluator_type: 'deterministic_mock', score: 0.9, passed: true }).then(() => refresh())}
            onTrace={openTrace}
            onSection={navigate}
            refreshKey={connection.lastSuccessfulRefresh}
            initialExperimentId={link.experimentId}
          />
        )
      case 'guardrails':
        return (
          <GuardrailsHub
            key={section}
            initialTab={sectionTab as 'guardrails' | 'approvals' | 'alerts' | 'access' | undefined}
            refreshKey={connection.lastSuccessfulRefresh}
            onTrace={openTrace}
            onHaltsChanged={setActiveHalts}
            approvals={data.approvals}
            onApprove={id => void approveRequest(id).then(() => { notify('Approved.', 'success'); return refresh() })}
            onReject={id => void rejectRequest(id).then(() => { notify('Rejected.'); return refresh() })}
            onAlertsChanged={() => void listAlertRules().then(setAlertRules).catch(() => undefined)}
            range={range}
            pendingApprovals={pendingApprovals}
            firingAlerts={firingAlerts}
          />
        )
      case 'connect':
        return <ConnectPage integrations={data.integrations} hasTraces={data.traces.length > 0} />
      default:
        return (
          <SettingsHub
            key={section}
            initialTab={sectionTab as 'settings' | 'models' | 'costs' | undefined}
            auditLogs={data.auditLogs}
            providers={data.providers}
            costs={data.costs}
            integrations={data.integrations}
            theme={theme}
            onTheme={setTheme}
            onApiKey={key => { setApiKey(key); setApiKeyVersion(value => value + 1) }}
            models={data.models}
            modelCalls={data.modelCalls}
            onTrace={openTrace}
            traces={data.traces}
            range={range}
            costByWorkflow={data.costByWorkflow}
            costByAgent={data.costByAgent}
            costByModel={data.costByModel}
            costByProvider={data.costByProvider}
            costByFailedRun={data.costByFailedRun}
          />
        )
    }
  })()

  return (
    <div className="flex min-h-dvh bg-canvas text-fg">
      <Sidebar
        section={section}
        onSection={navigate}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed(value => {
          writeStorage(SIDEBAR_KEY, value ? '0' : '1')
          return !value
        })}
        badges={{
          guardrails: (pendingApprovals || firingAlerts || activeHalts) ? { value: pendingApprovals + firingAlerts + activeHalts, tone: firingAlerts || activeHalts ? 'danger' : 'warning' } : undefined,
        }}
        version={version}
        mobileOpen={mobileNav}
        onMobileClose={() => setMobileNav(false)}
        onNavigateLanding={onNavigateLanding}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          section={section}
          crumb={traceOpen ? traceDetail?.trace?.workflow_name ?? traceDetail?.trace?.name ?? 'Trace' : undefined}
          onCrumbRoot={closeTrace}
          onOpenCommand={() => setCommandOpen(true)}
          range={range}
          onRange={setRange}
          scope={scope}
          onScope={setScope}
          liveStatus={connection.liveStatus}
          lastUpdated={connection.lastUpdated}
          loading={loading}
          onRefresh={() => void refresh()}
          theme={theme}
          onTheme={setTheme}
          onMobileMenu={() => setMobileNav(true)}
        />
        <main className="mx-auto flex w-full max-w-[1600px] min-w-0 flex-1 flex-col gap-5 px-4 py-5 lg:px-6 lg:py-6">
          <ConnectionBanner
            connection={connection}
            error={error}
            onRetry={() => void refresh()}
            onApiKey={key => {
              setApiKey(key)
              setApiKeyVersion(value => value + 1)
            }}
          />
          {/* Until the first successful load, show placeholders rather than empty pages full of zeros. */}
          {connection.lastSuccessfulRefresh || section === 'settings'
            ? (
                <div key={traceOpen ? `trace-${selectedTraceId}` : section} className="animate-fade-in flex min-w-0 flex-col gap-5">
                  {page}
                </div>
              )
            : !error && (
                <div className="flex flex-col gap-5" aria-busy="true">
                  <Skeleton className="h-10 w-72" />
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-[106px] rounded-xl" />)}</div>
                  <div className="grid grid-cols-1 gap-4 xl:grid-cols-3"><Skeleton className="h-72 rounded-xl xl:col-span-2" /><Skeleton className="h-72 rounded-xl" /></div>
                </div>
              )}
        </main>
      </div>
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        traces={data.traces}
        sessions={data.sessions}
        onSection={navigate}
        onTrace={openTrace}
        onSession={openSession}
        onRefresh={() => void refresh()}
        onToggleTheme={() => setTheme(dark ? 'light' : 'dark')}
        onShowShortcuts={() => setShortcutsOpen(true)}
        dark={dark}
      />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <Toast message={toast.message} tone={toast.tone} onDone={clearToast} />
    </div>
  )
}

export function App() {
  const [isDashboard, setIsDashboard] = useState(() => {
    if (typeof window === 'undefined') return false
    const pathname = window.location.pathname
    const search = window.location.search
    return pathname.startsWith('/dashboard') || search.includes('view=dashboard')
  })

  useEffect(() => {
    const handlePopState = () => {
      const pathname = window.location.pathname
      const search = window.location.search
      setIsDashboard(pathname.startsWith('/dashboard') || search.includes('view=dashboard'))
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const launchDashboard = useCallback(() => {
    if (!window.location.pathname.startsWith('/dashboard')) {
      window.history.pushState(null, '', '/dashboard')
    }
    setIsDashboard(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const navigateLanding = useCallback(() => {
    window.history.pushState(null, '', '/')
    setIsDashboard(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  if (!isDashboard) {
    return <LandingPage onLaunchDashboard={launchDashboard} />
  }

  return <DashboardApp onNavigateLanding={navigateLanding} />
}

