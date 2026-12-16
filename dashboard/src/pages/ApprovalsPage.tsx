import { ArrowUpRight, Check, CheckCircle2, Clock, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { useState } from 'react'
import { Badge, StatusBadge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, EmptyState, PageHeader } from '../components/ui/Card'
import { JsonViewer } from '../components/ui/Code'
import { ConfirmDialog } from '../components/ui/Overlay'
import { StatCard } from '../components/ui/Stat'
import { Tabs } from '../components/ui/Tabs'
import { cn } from '../lib/utils'
import type { ApprovalRecord } from '../types'
import { formatDateTime, formatNumber, formatRelative } from '../utils/format'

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

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      <PageHeader
        title="Approvals"
        description="High-risk tool invocations and policy-gated actions pause here awaiting explicit human authorization."
      />

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.action === 'approve'
            ? `Approve "${confirmTarget.tool}" execution?`
            : `Reject "${confirmTarget?.tool}" call?`
        }
        description={
          confirmTarget?.action === 'approve'
            ? `This authorizes agent "${confirmTarget.agent}" to execute "${confirmTarget.tool}" with the inspected arguments.`
            : `This blocks tool "${confirmTarget?.tool}" for agent "${confirmTarget?.agent}". The agent receives an authorization failure.`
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

      {/* Individual Spacious KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Pending Reviews"
          icon={<Clock />}
          value={formatNumber(pending.length)}
          tone={pending.length ? 'warning' : 'neutral'}
          sub="Awaiting human response"
        />
        <StatCard
          label="High Risk Pending"
          icon={<ShieldAlert />}
          value={formatNumber(highRiskPending)}
          tone={highRiskPending ? 'danger' : 'neutral'}
          sub="Sensitive or destructive operations"
        />
        <StatCard
          label="Resolved Decisions"
          icon={<CheckCircle2 />}
          value={formatNumber(resolved.length)}
          sub="Approved or rejected historically"
        />
      </div>

      {pending.length > 0 && tab === 'pending' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/35 bg-warning-soft px-5 py-3.5 text-warning-text">
          <div className="flex items-center gap-3">
            <ShieldAlert className="size-4.5 shrink-0" />
            <div className="text-[14px]">
              <span className="font-semibold">{pending.length} tool {pending.length === 1 ? 'call requires' : 'calls require'} human authorization</span>
              {highRiskPending > 0 && (
                <span className="ml-2 font-medium text-danger-text">({highRiskPending} high risk)</span>
              )}
            </div>
          </div>
          <span className="text-[12.5px] text-fg-muted">Unanswered requests may time out automatically</span>
        </div>
      )}

      <Card flush bodyClassName="flex flex-col">
        <div className="border-b border-line px-3">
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
        {rows.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck />}
            title={tab === 'pending' ? 'Nothing waiting for approval' : 'No resolved approval requests'}
            detail={tab === 'pending' ? 'When a policy pauses a tool call with require_approval, the request appears here.' : undefined}
          />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map(approval => {
              const risk = approval.risk_level ?? 'medium'
              const isPending = PENDING_APPROVAL.has(approval.status)
              const isHighRisk = risk === 'high'

              return (
                <li
                  key={approval.approval_id}
                  className={cn(
                    'flex flex-col gap-4 px-5 py-5 transition-colors',
                    isPending && isHighRisk && 'bg-danger-soft/10 shadow-[inset_3px_0_0_var(--danger)]',
                    isPending && !isHighRisk && 'shadow-[inset_3px_0_0_var(--warning)]',
                  )}
                >
                  <div className="flex flex-col gap-3.5 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-[16px] font-semibold text-fg">{approval.tool}</span>
                        <Badge tone={risk === 'high' ? 'danger' : risk === 'low' ? 'neutral' : 'warning'}>
                          {risk} risk
                        </Badge>
                        <StatusBadge status={approval.status} />
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-fg-muted">
                        <span>
                          Requested by <span className="font-medium text-fg">{approval.agent}</span>
                        </span>
                        {approval.workflow && <span>in <span className="text-fg">{approval.workflow}</span></span>}
                        <span title={formatDateTime(approval.created_at)}>{formatRelative(approval.created_at)}</span>
                        {approval.resolved_at && (
                          <span className="text-fg-subtle">Resolved {formatRelative(approval.resolved_at)}</span>
                        )}
                      </div>

                      {approval.reason && (
                        <div className="mt-2.5 rounded-lg border border-line bg-surface-2/50 px-3.5 py-2 text-[13.5px] text-fg">
                          <span className="mr-1.5 font-semibold text-fg-muted">Policy reason:</span>
                          {approval.reason}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                      {approval.trace_id && (
                        <Button variant="ghost" size="sm" onClick={() => onTrace(approval.trace_id!)}>
                          Open trace
                          <ArrowUpRight className="size-3.5" />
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

                  <JsonViewer
                    value={approval.input_args ?? approval.arguments}
                    label="Operation Arguments"
                    maxHeight="max-h-56"
                  />
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </div>
  )
}
