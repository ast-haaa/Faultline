import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  Sun,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import { getApiKey } from '../api'
import type { ThemeSetting } from '../components/layout/Topbar'
import { WorkspaceApiKeyManager } from '../components/settings/WorkspaceApiKeyManager'
import { Badge, StatusBadge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { PageHeader } from '../components/ui/Card'
import { CopyableId } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { Input } from '../components/ui/Field'
import { ConfirmDialog } from '../components/ui/Overlay'
import { Segmented } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type {
  AuthMe,
  CostCenterSummary,
  IntegrationInfo,
  JsonRecord,
  ProviderHealth,
} from '../types'
import { formatDateTime, formatMoney, formatNumber, formatRelative, stringValue } from '../utils/format'

export function SettingsPage({
  auditLogs,
  providers,
  costs,
  integrations,
  theme,
  onTheme,
  onApiKey,
  authMe,
  onSwitchWorkspace,
  onLogout,
}: {
  auditLogs: JsonRecord[]
  providers: ProviderHealth[]
  costs: CostCenterSummary | null
  integrations: IntegrationInfo | null
  theme: ThemeSetting
  onTheme: (theme: ThemeSetting) => void
  onApiKey: (key: string) => void
  authMe?: AuthMe | null
  onSwitchWorkspace?: (workspaceId: string) => void
  onLogout?: () => void
}) {
  const [keyInput, setKeyInput] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)
  const [confirmForget, setConfirmForget] = useState(false)

  const currentKey = getApiKey()
  const hasKey = Boolean(currentKey)
  const budget = costs?.budget_settings ?? {}
  const serverAuthMode = integrations?.auth_mode ?? authMe?.auth_mode ?? 'none'
  const oauthMode = serverAuthMode === 'oauth' || serverAuthMode === 'github'
  const authMode = serverAuthMode === 'api_key'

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
    value === null || value === undefined ? <span className="font-sans text-[13px] font-normal text-fg-subtle">not configured</span> : formatMoney(value)

  return (
    <div className="flex max-w-5xl flex-col gap-10 pb-12 animate-fade-in">
      <PageHeader
        title="Settings"
        description="Application appearance, browser authentication credentials, server ingestion configuration, budgets, and audit history."
      />

      <ConfirmDialog
        open={confirmForget}
        title="Forget saved API key?"
        description="This removes the API key from local browser storage. Re-enter it anytime if server API key auth is active."
        confirmLabel="Forget key"
        confirmVariant="danger"
        onClose={() => setConfirmForget(false)}
        onConfirm={handleForgetKey}
      />

      {/* Section 1: Appearance */}
      <section className="space-y-3.5">
        <div>
          <h2 className="text-[19px] font-semibold tracking-tight text-fg">Appearance & Interface</h2>
          <p className="mt-0.5 text-[13.5px] text-fg-muted">Theme display and capture preferences active for this workspace.</p>
        </div>

        <div className="divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-[14.5px] font-medium text-fg">Theme Mode</div>
              <div className="mt-0.5 text-[13px] text-fg-muted">Choose dark monochrome, clean light, or follow your OS preference.</div>
            </div>
            <Segmented
              value={theme}
              onChange={onTheme}
              options={[
                { value: 'light', label: <><Sun className="size-4" />Light</> },
                { value: 'dark', label: <><Moon className="size-4" />Dark</> },
                { value: 'system', label: <><Monitor className="size-4" />System</> },
              ]}
            />
          </div>

          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-[14.5px] font-medium text-fg">Prompt & Payload Capture</div>
              <div className="mt-0.5 text-[13px] text-fg-muted">Controls whether full prompt texts and LLM responses are persisted.</div>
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

      {/* Section 2: Authentication */}
      <section className="space-y-3.5">
        <div>
          <h2 className="text-[19px] font-semibold tracking-tight text-fg">Authentication & Credentials</h2>
          <p className="mt-0.5 text-[13.5px] text-fg-muted">API key authorization mode and browser token settings.</p>
        </div>

        <div className="divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
          {authMe?.authenticated && authMe.user && authMe.workspace && (
            <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-[14.5px] font-medium text-fg">
                  @{authMe.user.github_login} · {authMe.workspace.name}
                </div>
                <div className="mt-0.5 text-[13px] text-fg-muted">
                  Workspace role: {authMe.workspace.role} · ID {authMe.workspace.workspace_id}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {authMe.workspaces.length > 1 && onSwitchWorkspace && (
                  <select
                    aria-label="Switch workspace"
                    className="h-8 rounded-lg border border-line bg-surface-2 px-2.5 text-[12.5px] text-fg"
                    value={authMe.workspace.workspace_id}
                    onChange={event => onSwitchWorkspace(event.target.value)}
                  >
                    {authMe.workspaces.map(ws => (
                      <option key={ws.workspace_id} value={ws.workspace_id}>
                        {ws.name}
                      </option>
                    ))}
                  </select>
                )}
                {onLogout && (
                  <Button type="button" variant="ghost" size="sm" icon={<LogOut />} onClick={onLogout}>
                    Sign out
                  </Button>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-[14.5px] font-medium text-fg">Server Authentication Mode</div>
              <div className="mt-0.5 text-[13px] text-fg-muted">
                {oauthMode
                  ? 'GitHub OAuth session active; remote ingestion requires a workspace API key.'
                  : authMode
                    ? 'A valid Bearer token is required for API calls and OTLP ingest.'
                    : 'Open mode: requests are accepted locally without Bearer authentication.'}
              </div>
            </div>
            <div>
              {oauthMode ? (
                <Badge tone="success" dot>GitHub OAuth + Workspace Keys</Badge>
              ) : authMode ? (
                <Badge tone="warning" dot>API key required</Badge>
              ) : (
                <Badge outline>Open (local mode)</Badge>
              )}
            </div>
          </div>

          {authMe?.authenticated && authMe.workspace && (
            <div className="p-5">
              <WorkspaceApiKeyManager
                workspaceId={authMe.workspace.workspace_id}
                workspaceName={authMe.workspace.name}
              />
            </div>
          )}

          {!oauthMode && (
            <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[14.5px] font-medium text-fg">Browser API Key</div>
                <div className="mt-0.5 text-[13px] text-fg-muted">Stored strictly in local browser storage and masked by default.</div>
              </div>
              <div>
                {hasKey ? (
                  <Badge tone="success" dot>Key stored in browser</Badge>
                ) : (
                  <Badge outline>No key stored</Badge>
                )}
              </div>
            </div>

            <form onSubmit={handleSaveKey} className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Input
                  type={showKey ? 'text' : 'password'}
                  aria-label="API key"
                  placeholder={hasKey ? '••••••••••••••••••••••••' : 'Enter FAULTLINE_API_KEY...'}
                  value={keyInput}
                  onChange={event => setKeyInput(event.target.value)}
                  className="pr-10 font-mono text-[13px]"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowKey(prev => !prev)}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer p-1 text-fg-subtle transition-colors hover:text-fg"
                  aria-label={showKey ? 'Hide API key' : 'Reveal API key'}
                >
                  {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  icon={saveSuccess ? <Check className="text-success" /> : <KeyRound />}
                  disabled={!keyInput.trim()}
                  className={cn(saveSuccess && 'border-success/40')}
                >
                  {saveSuccess ? 'Saved!' : 'Save key'}
                </Button>
                {hasKey && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 />}
                    onClick={() => setConfirmForget(true)}
                  >
                    Forget
                  </Button>
                )}
              </div>
            </form>
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Server Endpoints */}
      <section className="space-y-3.5">
        <div>
          <h2 className="text-[19px] font-semibold tracking-tight text-fg">Server Configuration & Endpoints</h2>
          <p className="mt-0.5 text-[13.5px] text-fg-muted">Runtime version, ingestion targets, and protocol capabilities.</p>
        </div>

        <div className="divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
          <div className="flex flex-col gap-1 p-5 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[14px] text-fg-muted">Server Version</span>
            <span className="font-mono text-[13.5px] font-medium text-fg">{integrations?.version ?? '0.5.0'}</span>
          </div>

          <div className="flex flex-col gap-1 p-5 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[14px] text-fg-muted">OTLP Traces Endpoint</span>
            <CopyableId
              value={integrations?.otlp_traces_endpoint ?? `${window.location.origin}/v1/traces`}
              full
              className="font-mono text-[13px] text-fg"
            />
          </div>

          <div className="flex flex-col gap-1 p-5 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[14px] text-fg-muted">OTLP Base Endpoint</span>
            <CopyableId
              value={integrations?.otlp_base_endpoint ?? window.location.origin}
              full
              className="font-mono text-[13px] text-fg"
            />
          </div>

          <div className="flex flex-col gap-1 p-5 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[14px] text-fg-muted">Protobuf Decoder Status</span>
            <div>
              {integrations?.protobuf_supported ? (
                <Badge tone="success" dot>Active</Badge>
              ) : (
                <span className="text-[13px] text-fg-subtle">JSON only · pip install -e ".[otlp]"</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Budgets */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[19px] font-semibold tracking-tight text-fg">Budgets & Cost Governance</h2>
            <p className="mt-0.5 text-[13.5px] text-fg-muted">Configured workspace spend thresholds and run constraints.</p>
          </div>
          <Badge outline>Scope: {stringValue(budget.scope) || 'workspace'}</Badge>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
          {[
            ['Daily Budget', money(budget.daily_budget)],
            ['Monthly Budget', money(budget.monthly_budget)],
            ['Max Cost per Run', money(budget.max_cost_per_run)],
            ['Max Tokens per Run', budget.max_tokens_per_run == null ? <span className="font-sans text-[13px] font-normal text-fg-subtle">not set</span> : formatNumber(budget.max_tokens_per_run)],
            ['Workflow Budget', money(budget.workflow_budget)],
            ['Agent Budget', money(budget.agent_budget)],
          ].map(([label, val]) => (
            <div key={String(label)} className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <div className="text-[12.5px] font-medium text-fg-muted">{label}</div>
              <div className="tabular mt-1.5 font-mono text-[18px] font-semibold text-fg">{val}</div>
            </div>
          ))}
        </div>

        {Boolean(budget.updated_at) && (
          <div className="text-right text-[12px] text-fg-subtle">
            Budgets updated {formatRelative(stringValue(budget.updated_at))}
          </div>
        )}
      </section>

      {/* Section 5: Model Providers */}
      <section className="space-y-3.5">
        <div>
          <h2 className="text-[19px] font-semibold tracking-tight text-fg">Connected Model Providers</h2>
          <p className="mt-0.5 text-[13.5px] text-fg-muted">Provider availability and recorded invocation counts.</p>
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
                    <span className="text-[14px] font-medium text-fg">{row.display_name}</span>
                    <span className="font-mono text-[12px] text-fg-subtle">{row.provider}</span>
                  </div>
                ),
              },
              {
                label: 'Status',
                sortValue: row => row.status,
                render: row => <StatusBadge status={row.status} />,
              },
              {
                label: 'Calls Recorded',
                align: 'right',
                sortValue: row => row.calls,
                render: row => <span className="tabular font-mono text-[13.5px] text-fg">{formatNumber(row.calls)}</span>,
              },
            ]}
          />
        </div>
      </section>

      {/* Section 6: Audit Log */}
      <section className="space-y-3.5">
        <div>
          <h2 className="text-[19px] font-semibold tracking-tight text-fg">Security & System Audit Log</h2>
          <p className="mt-0.5 text-[13.5px] text-fg-muted">Chronological log of policy changes, approvals, halts, and exports.</p>
        </div>

        <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
          <DataTable
            rows={auditLogs}
            minWidth={720}
            empty={
              <div className="p-10 text-center text-[14px] text-fg-muted">
                No administrative or audit events recorded yet.
              </div>
            }
            columns={[
              {
                label: 'Action',
                sortValue: row => stringValue(row.action),
                render: row => (
                  <span className="font-mono text-[13px] font-medium text-fg">
                    {stringValue(row.action)}
                  </span>
                ),
              },
              {
                label: 'Actor',
                sortValue: row => stringValue(row.actor),
                render: row => <span className="text-[13.5px] text-fg-muted">{stringValue(row.actor) || 'system'}</span>,
              },
              {
                label: 'Resource',
                render: row => <span className="text-[13.5px] text-fg-muted">{stringValue(row.resource) || '-'}</span>,
              },
              {
                label: 'Trace ID',
                render: row =>
                  row.trace_id ? (
                    <CopyableId value={stringValue(row.trace_id)} />
                  ) : (
                    <span className="text-fg-subtle">-</span>
                  ),
              },
              {
                label: 'Timestamp',
                align: 'right',
                sortValue: row => Date.parse(stringValue(row.timestamp)) || 0,
                render: row => (
                  <span className="whitespace-nowrap text-[13px] text-fg-muted" title={formatDateTime(stringValue(row.timestamp))}>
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
