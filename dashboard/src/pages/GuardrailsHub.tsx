/**
 * GuardrailsHub — consolidated Guardrails section.
 * Tabs: Guardrails | Approvals | Alerts | Access
 * Badge counts are merged: takes max of pending approvals, firing alerts, active halts.
 */
import { BellRing, Globe, ShieldCheck, ShieldHalf } from 'lucide-react'
import { useState } from 'react'
import { Tabs } from '../components/ui/Tabs'
import { AccessPage } from './AccessPage'
import { AlertsPage } from './AlertsPage'
import { ApprovalsPage } from './ApprovalsPage'
import { GuardrailsPage } from './GuardrailsPage'
import type { ApprovalRecord } from '../types'
import type { TimeRange } from '../utils/traces'

type TabId = 'guardrails' | 'approvals' | 'alerts' | 'access'

export function GuardrailsHub({
  initialTab,
  refreshKey,
  onTrace,
  onHaltsChanged,
  approvals,
  onApprove,
  onReject,
  onAlertsChanged,
  range,
  pendingApprovals,
  firingAlerts,
}: {
  initialTab?: TabId
  refreshKey: string | null
  onTrace: (traceId: string) => void
  onHaltsChanged: (count: number) => void
  approvals: ApprovalRecord[]
  onApprove: (id: string) => void
  onReject: (id: string) => void
  onAlertsChanged: () => void
  range: TimeRange
  pendingApprovals: number
  firingAlerts: number
}) {
  const [tab, setTab] = useState<TabId>(initialTab ?? 'guardrails')

  const TAB_ITEMS = [
    { value: 'guardrails' as TabId, label: 'Guardrails', icon: <ShieldHalf /> },
    { value: 'approvals' as TabId, label: 'Approvals', icon: <ShieldCheck />, count: pendingApprovals || undefined },
    { value: 'alerts' as TabId, label: 'Alerts', icon: <BellRing />, count: firingAlerts || undefined },
    { value: 'access' as TabId, label: 'Access', icon: <Globe /> },
  ]

  return (
    <div className="flex min-w-0 flex-col gap-0">
      <Tabs value={tab} onChange={setTab} items={TAB_ITEMS} className="mb-6" />
      {tab === 'guardrails'
        ? <GuardrailsPage refreshKey={refreshKey} onTrace={onTrace} onHaltsChanged={onHaltsChanged} />
        : tab === 'approvals'
          ? <ApprovalsPage approvals={approvals} onTrace={onTrace} onApprove={onApprove} onReject={onReject} />
          : tab === 'alerts'
            ? <AlertsPage refreshKey={refreshKey} onChanged={onAlertsChanged} onTrace={onTrace} />
            : <AccessPage refreshKey={refreshKey} range={range} onTrace={onTrace} />}
    </div>
  )
}
