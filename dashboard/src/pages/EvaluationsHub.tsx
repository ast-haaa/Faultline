/**
 * EvaluationsHub — consolidated Evaluations section.
 * Tabs: Evaluations | Datasets
 */
import { ClipboardCheck, FlaskConical } from 'lucide-react'
import { useState } from 'react'
import type { Section } from '../appTypes'
import { Tabs } from '../components/ui/Tabs'
import type { EvaluationRecord, EvaluationSummary } from '../types'
import { DatasetsPage } from './DatasetsPage'
import { EvaluationsPage } from './EvaluationsPage'

type TabId = 'evaluations' | 'datasets'

const TAB_ITEMS = [
  { value: 'evaluations' as TabId, label: 'Evaluations', icon: <ClipboardCheck /> },
  { value: 'datasets' as TabId, label: 'Datasets', icon: <FlaskConical /> },
]

export function EvaluationsHub({
  initialTab,
  summary,
  evaluations,
  onRun,
  onTrace,
  onSection,
  refreshKey,
  initialExperimentId,
}: {
  initialTab?: TabId
  summary: EvaluationSummary | null
  evaluations: EvaluationRecord[]
  onRun: () => void
  onTrace: (traceId: string) => void
  onSection: (section: Section) => void
  refreshKey: string | null
  initialExperimentId?: string
}) {
  const [tab, setTab] = useState<TabId>(initialTab ?? 'evaluations')

  return (
    <div className="flex min-w-0 flex-col gap-0">
      <Tabs value={tab} onChange={setTab} items={TAB_ITEMS} className="mb-6" />
      {tab === 'evaluations'
        ? (
            <EvaluationsPage
              summary={summary}
              evaluations={evaluations}
              onRun={onRun}
              onTrace={onTrace}
              onSection={onSection}
              onOpenDatasets={() => setTab('datasets')}
            />
          )
        : (
            <DatasetsPage
              refreshKey={refreshKey}
              initialExperimentId={initialExperimentId}
              onTraceSelect={onTrace}
            />
          )}
    </div>
  )
}
