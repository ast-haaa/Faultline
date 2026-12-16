/**
 * SettingsHub — consolidated Settings section.
 * Tabs: Settings | Models | Costs
 */
import { CircleDollarSign, Cpu, Settings } from 'lucide-react'
import { useState } from 'react'
import type { ThemeSetting } from '../components/layout/Topbar'
import { Tabs } from '../components/ui/Tabs'
import { CostsPage } from './CostsPage'
import { ModelsPage } from './ModelsPage'
import { SettingsPage } from './SettingsPage'
import type {
  AuthMe,
  CostCenterSummary,
  IntegrationInfo,
  JsonRecord,
  ModelCallRecord,
  ModelUsage,
  ProviderHealth,
  TraceSummary,
} from '../types'
import type { TimeRange } from '../utils/traces'

type TabId = 'settings' | 'models' | 'costs'

const TAB_ITEMS = [
  { value: 'settings' as TabId, label: 'Settings', icon: <Settings /> },
  { value: 'models' as TabId, label: 'Models', icon: <Cpu /> },
  { value: 'costs' as TabId, label: 'Costs', icon: <CircleDollarSign /> },
]

export function SettingsHub({
  initialTab,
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
  models,
  modelCalls,
  onTrace,
  traces,
  range,
  costByWorkflow,
  costByAgent,
  costByModel,
  costByProvider,
  costByFailedRun,
}: {
  initialTab?: TabId
  auditLogs: JsonRecord[]
  providers: ProviderHealth[]
  costs: CostCenterSummary | null
  integrations: IntegrationInfo | null
  theme: ThemeSetting
  onTheme: (t: ThemeSetting) => void
  onApiKey: (key: string) => void
  authMe?: AuthMe | null
  onSwitchWorkspace?: (workspaceId: string) => void
  onLogout?: () => void
  models: ModelUsage[]
  modelCalls: ModelCallRecord[]
  onTrace: (traceId: string) => void
  traces: TraceSummary[]
  range: TimeRange
  costByWorkflow: JsonRecord[]
  costByAgent: JsonRecord[]
  costByModel: JsonRecord[]
  costByProvider: JsonRecord[]
  costByFailedRun: JsonRecord[]
}) {
  const [tab, setTab] = useState<TabId>(initialTab ?? 'settings')

  return (
    <div className="flex min-w-0 flex-col gap-0">
      <Tabs value={tab} onChange={setTab} items={TAB_ITEMS} className="mb-6" />
      {tab === 'settings'
        ? (
            <SettingsPage
              auditLogs={auditLogs}
              providers={providers}
              costs={costs}
              integrations={integrations}
              theme={theme}
              onTheme={onTheme}
              onApiKey={onApiKey}
              authMe={authMe}
              onSwitchWorkspace={onSwitchWorkspace}
              onLogout={onLogout}
            />
          )
        : tab === 'models'
          ? (
              <ModelsPage
                providers={providers}
                models={models}
                modelCalls={modelCalls}
                onTrace={onTrace}
              />
            )
          : (
              <CostsPage
                summary={costs}
                traces={traces}
                range={range}
                byWorkflow={costByWorkflow}
                byAgent={costByAgent}
                byModel={costByModel}
                byProvider={costByProvider}
                byFailedRun={costByFailedRun}
                onTrace={onTrace}
              />
            )}
    </div>
  )
}
