import { AlertCircle, ArrowUpRight, Check, CheckCircle2, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { useState } from 'react'
import { Badge, StatusBadge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, EmptyState, PageHeader } from '../components/ui/Card'
import { JsonViewer } from '../components/ui/Code'
import { ConfirmDialog } from '../components/ui/Overlay'
import { StatStrip } from '../components/ui/Stat'
import { Tabs } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { ApprovalRecord } from '../types'
import { formatDateTime, formatRelative } from '../utils/format'

export const PENDING_APPROVAL = new Set(['pending', 'waiting_approval', 'requested'])

interface ConfirmAction {
  id: string
  action: 'approve' | 'reject'
  tool: string
  agent: string
}

export function ApprovalsPage({
  approvals,
  onApprove,
  onReject,
  onTrace,
}: {
  approvals: ApprovalRecord[]
  onApprove: (id: string) => void
  onReject: (id: string) => void
  onTrace: (traceId: string) => void
}) {
  const pending = approvals.filter(approval => PENDING_APPROVAL.has(approval.status))
  const resolved = approvals.filter(approval => !PENDING_APPROVAL.has(approval.status))
  const [tab, setTab] = useState<'pending' | 'resolved'>(pending.length ? 'pending' : 'resolved')
  const [confirmTarget, setConfirmTarget] = useState<ConfirmAction | null>(null)
  
  const highRiskPending = pending.filter(a => a.risk_level === 'high').length
  const rows = tab === 'pending' ? pending : resolved

  const statItems: Array<{ label: string; value: React.ReactNode; tone?: 'danger' | 'success' | 'warning' }> = [
    { label: 'Pending reviews', value: pending.length, tone: pending.length ? 'warning' : undefined },
    { label: 'High risk pending', value: highRiskPending, tone: highRiskPending ? 'danger' : undefined },
    { label: 'Total resolved', value: resolved.length },
  ]

  return (
    <>
      <PageHeader
        title="Approvals"
        description="Risky tool calls and sensitive operations pause here awaiting human authorization."
      />

      {/* Confirmation modal for sensitive approval/rejection actions */}
      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.action === 'approve'
            ? `Approve "${confirmTarget.tool}" execution?`
            : `Reject "${confirmTarget?.tool}" call?`
        }
        description={
          confirmTarget?.action === 'approve'
            ? `This will authorize agent "${confirmTarget.agent}" to run tool "${confirmTarget.tool}" with its inspected arguments.`
            : `This will deny tool "${confirmTarget?.tool}" for agent "${confirmTarget?.agent}". The agent will receive an authorization failure.`
        }
        confirmLabel={confirmTarget?.action === 'approve' ? 'Approve tool call' : 'Reject tool call'}
        confirmVariant={confirmTarget?.action === 'approve' ? 'primary' : 'danger'}
        onClose={() => setConfirmTarget(null)}
        onConfirm={() => {
          if (confirmTarget) {
            const { id, action } = confirmTarget
            setConfirmTarget(null)
            if (action === 'approve')
              onApprove(id)
            else
              onReject(id)
          }
        }}
      />

      {/* Summary strip */}
      <StatStrip items={statItems} className="mb-4" />

      {/* High-visibility pending banner if items need immediate decision */}
      {pending.length > 0 && tab === 'pending' && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-warning-text">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="size-4 shrink-0 text-warning-text" />
            <div className="text-xs">
              <span className="font-semibold">{pending.length} tool {pending.length === 1 ? 'call requires' : 'calls require'} human authorization</span>
              {highRiskPending > 0 && (
                <span className="ml-1.5 text-danger-text font-medium">({highRiskPending} high risk)</span>
              )}
            </div>
          </div>
          <span className="text-xs text-fg-subtle">Unanswered approvals may time out</span>
        </div>
      )}

      <Card flush bodyClassName="flex flex-col">
        <div className="border-b border-line px-3 py-2">
          <Tabs
            className="border-b-0"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'pending', label: 'Pending', count: pending.length },
              { value: 'resolved', label: 'Resolved', count: resolved.length },
            ]}
          />
        </div>
        {rows.length === 0
          ? (
              <EmptyState
                icon={<ShieldCheck />}
                title={tab === 'pending' ? 'Nothing waiting for review' : 'No resolved approvals'}
                detail={tab === 'pending' ? 'When an agent requests a tool call subject to guardrail approval, it will appear here.' : undefined}
              />
            )
          : (
              <ul className="divide-y divide-line">
                {rows.map(approval => {
                  const risk = approval.risk_level ?? 'medium'
                  const isPending = PENDING_APPROVAL.has(approval.status)
                  const isHighRisk = risk === 'high'

                  return (
                    <li
                      key={approval.approval_id}
                      className={cn(
                        'flex flex-col gap-3.5 px-4 py-4 transition-colors',
                        isPending && isHighRisk && 'bg-danger-soft/10 shadow-[inset_3px_0_0_var(--danger)]',
                        isPending && !isHighRisk && 'shadow-[inset_3px_0_0_var(--warning)]',
                      )}
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[14px] font-semibold text-fg">{approval.tool}</span>
                            <Badge tone={risk === 'high' ? 'danger' : risk === 'low' ? 'neutral' : 'warning'}>
                              {risk} risk
                            </Badge>
                            <StatusBadge status={approval.status} />
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
                            <span>
                              Requested by <span className="font-medium text-fg">{approval.agent}</span>
                            </span>
                            {approval.workflow && <span>in <span className="text-fg">{approval.workflow}</span></span>}
                            <span title={formatDateTime(approval.created_at)}>{formatRelative(approval.created_at)}</span>
                            {approval.resolved_at && (
                              <span className="text-fg-subtle">
                                Resolved {formatRelative(approval.resolved_at)}
                              </span>
                            )}
                          </div>

                          {approval.reason && (
                            <div className="mt-2 rounded-md border border-line bg-surface-2/40 px-3 py-1.5 text-xs text-fg">
                              <span className="font-semibold text-fg-muted mr-1">Reason:</span>
                              {approval.reason}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {approval.trace_id && (
                            <Button variant="ghost" size="sm" onClick={() => onTrace(approval.trace_id!)}>
                              Trace<ArrowUpRight className="size-3.5" />
                            </Button>
                          )}
                          {isPending && (
                            <>
                              <Button
                                variant="danger"
                                size="sm"
                                icon={<X />}
                                onClick={() => setConfirmTarget({
                                  id: approval.approval_id,
                                  action: 'reject',
                                  tool: approval.tool,
                                  agent: approval.agent,
                                })}
                              >
                                Reject
                              </Button>
                              <Button
                                variant="primary"
                                size="sm"
                                icon={<Check />}
                                onClick={() => setConfirmTarget({
                                  id: approval.approval_id,
                                  action: 'approve',
                                  tool: approval.tool,
                                  agent: approval.agent,
                                })}
                              >
                                Approve
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Operation Arguments */}
                      <div className="mt-1">
                        <JsonViewer
                          value={approval.input_args ?? approval.arguments}
                          label="Operation arguments"
                          maxHeight="max-h-52"
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
      </Card>
    </>
  )
}
