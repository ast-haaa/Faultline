import {
  Check,
  CheckCircle2,
  CircleDollarSign,
  Cpu,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Lock,
  Monitor,
  Moon,
  Radio,
  Server,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import { getApiKey } from '../api'
import type { ThemeSetting } from '../components/layout/Topbar'
import { Badge, StatusBadge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { PageHeader } from '../components/ui/Card'
import { CopyableId } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { Input } from '../components/ui/Field'
import { ConfirmDialog } from '../components/ui/Overlay'
import { Segmented } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { CostCenterSummary, IntegrationInfo, JsonRecord, ProviderHealth } from '../types'
import { formatDateTime, formatMoney, formatNumber, formatRelative, stringValue } from '../utils/format'

export function SettingsPage({
  auditLogs,
  providers,
  costs,
  integrations,
  theme,
  onTheme,
  onApiKey,
}: {
  auditLogs: JsonRecord[]
  providers: ProviderHealth[]
  costs: CostCenterSummary | null
  integrations: IntegrationInfo | null
  theme: ThemeSetting
  onTheme: (theme: ThemeSetting) => void
  onApiKey: (key: string) => void
}) {
  const [keyInput, setKeyInput] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [confirmForget, setConfirmForget] = useState(false)

  const currentKey = getApiKey()
  const hasKey = Boolean(currentKey)
  const budget = costs?.budget_settings ?? {}
  const authMode = integrations?.auth_mode === 'api_key'

  const handleSaveKey = (event: React.FormEvent) => {
    event.preventDefault()
    if (!keyInput.trim())
      return
    onApiKey(keyInput.trim())
    setKeyInput('')
    setSaveSuccess(true)
    setTimeout(() => setSaveSuccess(false), 2400)
  }

  const handleForgetKey = () => {
    setConfirmForget(false)
    onApiKey('')
    setKeyInput('')
  }

  const money = (value: unknown) =>
    value === null || value === undefined ? <span className="text-fg-subtle">not configured</span> : formatMoney(value)

  return (
    <div className="max-w-5xl space-y-10 pb-12">
      <PageHeader
        title="Settings"
        description="Application preferences, authentication credentials, server endpoints, cost budgets, and security audit logs."
      />

      <ConfirmDialog
        open={confirmForget}
        title="Forget saved API key?"
        description="This will remove the API key from this browser's local storage. You will need to re-enter it to make authenticated requests if API key mode is enabled on the server."
        confirmLabel="Forget key"
        confirmVariant="danger"
        onClose={() => setConfirmForget(false)}
        onConfirm={handleForgetKey}
      />

      {/* SECTION 1: General & Appearance */}
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-fg">Appearance & Interface</h2>
          <p className="text-xs text-fg-subtle">Manage theme display and presentation preferences stored in your browser.</p>
        </div>

        <div className="divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-xs font-medium text-fg">Theme mode</div>
              <div className="text-xs text-fg-subtle">Choose between dark, light, or automatic system appearance.</div>
            </div>
            <Segmented
              value={theme}
              onChange={onTheme}
              options={[
                { value: 'light', label: <><Sun className="size-3.5" />Light</> },
                { value: 'dark', label: <><Moon className="size-3.5" />Dark</> },
                { value: 'system', label: <><Monitor className="size-3.5" />System</> },
              ]}
            />
          </div>

          <div className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-xs font-medium text-fg">Prompt & payload capture</div>
              <div className="text-xs text-fg-subtle">Controls whether full prompt texts and LLM completions are logged.</div>
            </div>
            <div>
              {integrations?.capture_content === 'false' ? (
                <Badge outline>Redacted (FAULTLINE_CAPTURE_CONTENT=false)</Badge>
              ) : (
                <Badge tone="success" dot>Full capture active</Badge>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: Authentication & API Key */}
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-fg">Authentication & Credentials</h2>
          <p className="text-xs text-fg-subtle">
            API key authorization for server requests and browser session management.
          </p>
        </div>

        <div className="divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
          {/* Server Auth Mode Status */}
          <div className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-xs font-medium text-fg">Server authentication mode</div>
              <div className="text-xs text-fg-subtle">
                {authMode
                  ? 'The server requires a valid Bearer token for OTLP ingest and API calls.'
                  : 'Open mode: requests are accepted without authorization (recommended for local development).'}
              </div>
            </div>
            <div>
              {authMode ? (
                <Badge tone="warning" dot>API key required</Badge>
              ) : (
                <Badge outline>Open (local mode)</Badge>
              )}
            </div>
          </div>

          {/* Browser Key Entry */}
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-fg">Browser API key</div>
                <div className="text-xs text-fg-subtle">
                  Saved exclusively in your browser's local storage. Never logged or sent elsewhere.
                </div>
              </div>
              <div>
                {hasKey ? (
                  <Badge tone="success" dot>Key stored in browser</Badge>
                ) : (
                  <Badge outline>No key saved</Badge>
                )}
              </div>
            </div>

            <form onSubmit={handleSaveKey} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Input
                  type={showKey ? 'text' : 'password'}
                  aria-label="API key"
                  placeholder={hasKey ? '••••••••••••••••••••••••' : 'Enter FAULTLINE_API_KEY...'}
                  value={keyInput}
                  onChange={event => setKeyInput(event.target.value)}
                  className="font-mono text-xs pr-10"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowKey(prev => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg transition-colors p-1"
                  aria-label={showKey ? 'Mask API key' : 'Reveal API key'}
                >
                  {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  icon={saveSuccess ? <Check className="size-3.5 text-success" /> : <KeyRound className="size-3.5" />}
                  disabled={!keyInput.trim()}
                  className={cn(saveSuccess && 'border-success/40 text-success')}
                >
                  {saveSuccess ? 'Saved!' : 'Save key'}
                </Button>
                {hasKey && (
                  <Button
                    type="button"
                    variant="ghost"
                    icon={<Trash2 className="size-3.5" />}
                    onClick={() => setConfirmForget(true)}
                  >
                    Forget
                  </Button>
                )}
              </div>
            </form>
          </div>
        </div>
      </section>

      {/* SECTION 3: Server Endpoints & Ingestion */}
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-fg">Server Configuration & Endpoints</h2>
          <p className="text-xs text-fg-subtle">Runtime telemetry ingestion targets and protocol specifications.</p>
        </div>

        <div className="divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
          <div className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-fg-muted">Server version</span>
            <span className="font-mono text-xs text-fg">{integrations?.version ?? '0.5.0'}</span>
          </div>

          <div className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-fg-muted">OTLP traces endpoint</span>
            <CopyableId
              value={integrations?.otlp_traces_endpoint ?? `${window.location.origin}/v1/traces`}
              full
              className="text-xs font-mono text-fg"
            />
          </div>

          <div className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-fg-muted">OTLP base endpoint</span>
            <CopyableId
              value={integrations?.otlp_base_endpoint ?? window.location.origin}
              full
              className="text-xs font-mono text-fg"
            />
          </div>

          <div className="flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-xs text-fg-muted">Protobuf decoder status</span>
            <div>
              {integrations?.protobuf_supported ? (
                <Badge tone="success" dot>Active</Badge>
              ) : (
                <span className="text-xs text-fg-subtle">JSON only · pip install "agentmesh-ai[otlp]"</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 4: Budgets & Cost Controls */}
      <section className="space-y-3">
        <div>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-tight text-fg">Budgets & Cost Governance</h2>
            <Badge outline>Scope: {stringValue(budget.scope) || 'workspace'}</Badge>
          </div>
          <p className="text-xs text-fg-subtle">Configured spending thresholds and run constraints.</p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <div className="text-xs text-fg-subtle">Daily budget</div>
            <div className="mt-1 font-mono text-sm font-semibold text-fg">{money(budget.daily_budget)}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <div className="text-xs text-fg-subtle">Monthly budget</div>
            <div className="mt-1 font-mono text-sm font-semibold text-fg">{money(budget.monthly_budget)}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <div className="text-xs text-fg-subtle">Max cost per run</div>
            <div className="mt-1 font-mono text-sm font-semibold text-fg">{money(budget.max_cost_per_run)}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <div className="text-xs text-fg-subtle">Max tokens per run</div>
            <div className="mt-1 font-mono text-sm font-semibold text-fg">
              {budget.max_tokens_per_run == null ? <span className="text-fg-subtle font-sans text-xs">not set</span> : formatNumber(budget.max_tokens_per_run)}
            </div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <div className="text-xs text-fg-subtle">Workflow budget</div>
            <div className="mt-1 font-mono text-sm font-semibold text-fg">{money(budget.workflow_budget)}</div>
          </div>
          <div className="rounded-xl border border-line bg-surface p-3.5 shadow-card">
            <div className="text-xs text-fg-subtle">Agent budget</div>
            <div className="mt-1 font-mono text-sm font-semibold text-fg">{money(budget.agent_budget)}</div>
          </div>
        </div>

        {Boolean(budget.updated_at) && (
          <div className="text-right text-[11px] text-fg-subtle">
            Budgets updated {formatRelative(stringValue(budget.updated_at))}
          </div>
        )}
      </section>

      {/* SECTION 5: Model Providers */}
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-fg">Connected Model Providers</h2>
          <p className="text-xs text-fg-subtle">Provider status, availability, and recorded model invocations.</p>
        </div>

        <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
          <DataTable
            rows={providers}
            rowKey={row => row.provider}
            minWidth={480}
            columns={[
              {
                label: 'Provider',
                sortValue: row => row.display_name,
                render: row => (
                  <div className="flex flex-col">
                    <span className="font-medium text-xs text-fg">{row.display_name}</span>
                    <span className="font-mono text-[11px] text-fg-subtle">{row.provider}</span>
                  </div>
                ),
              },
              {
                label: 'Status',
                sortValue: row => row.status,
                render: row => <StatusBadge status={row.status} />,
              },
              {
                label: 'Calls recorded',
                align: 'right',
                sortValue: row => row.calls,
                render: row => <span className="tabular font-mono text-xs text-fg">{formatNumber(row.calls)}</span>,
              },
            ]}
          />
        </div>
      </section>

      {/* SECTION 6: Audit Log */}
      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-fg">Security & System Audit Log</h2>
          <p className="text-xs text-fg-subtle">Audit trail for policy changes, approvals, halt operations, and trace exports.</p>
        </div>

        <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
          <DataTable
            rows={auditLogs}
            minWidth={720}
            empty={
              <div className="p-8 text-center text-xs text-fg-subtle">
                No administrative or audit events recorded yet.
              </div>
            }
            columns={[
              {
                label: 'Action',
                sortValue: row => stringValue(row.action),
                render: row => (
                  <span className="font-mono text-xs font-medium text-fg">
                    {stringValue(row.action)}
                  </span>
                ),
              },
              {
                label: 'Actor',
                sortValue: row => stringValue(row.actor),
                render: row => <span className="text-xs text-fg-muted">{stringValue(row.actor) || 'system'}</span>,
              },
              {
                label: 'Resource',
                render: row => <span className="text-xs text-fg-muted">{stringValue(row.resource) || '-'}</span>,
              },
              {
                label: 'Trace ID',
                render: row =>
                  row.trace_id ? (
                    <CopyableId value={stringValue(row.trace_id)} className="text-xs font-mono" />
                  ) : (
                    <span className="text-xs text-fg-subtle">-</span>
                  ),
              },
              {
                label: 'Timestamp',
                align: 'right',
                sortValue: row => Date.parse(stringValue(row.timestamp)) || 0,
                render: row => (
                  <span className="whitespace-nowrap text-xs text-fg-muted" title={formatDateTime(stringValue(row.timestamp))}>
                    {formatRelative(stringValue(row.timestamp))}
                  </span>
                ),
              },
            ]}
          />
        </div>
      </section>
    </div>
  )
}
