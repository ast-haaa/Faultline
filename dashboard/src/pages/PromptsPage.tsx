import { Code2, Layers, Sparkles, Users } from 'lucide-react'
import { Card, EmptyState, Meter, PageHeader } from '../components/ui/Card'
import { CopyableId } from '../components/ui/Code'
import { DataTable } from '../components/ui/DataTable'
import { StatCard } from '../components/ui/Stat'
import type { PromptSummary } from '../types'
import { formatMoney, formatNumber, formatPercent, formatRelative, numeric } from '../utils/format'

export function PromptsPage({ prompts }: { prompts: PromptSummary[] }) {
  const uses = prompts.reduce((sum, prompt) => sum + prompt.usage_count, 0)
  const scored = prompts.filter(prompt => prompt.avg_quality_score !== null)
  const maxUses = Math.max(...prompts.map(prompt => prompt.usage_count), 0)
  const promptCount = new Set(prompts.map(prompt => prompt.prompt_name)).size
  const ownerCount = new Set(prompts.map(prompt => prompt.owner)).size

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      <PageHeader
        title="Prompts"
        description={`${formatNumber(prompts.length)} recorded versions across ${promptCount} prompt templates with quality scores and token cost efficiency.`}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Prompt Versions" icon={<Code2 />} value={formatNumber(prompts.length)} sub={`${promptCount} distinct templates`} />
        <StatCard label="Total Invocations" icon={<Layers />} value={formatNumber(uses)} sub="Tracked prompt runs" />
        <StatCard label="Owners" icon={<Users />} value={formatNumber(ownerCount)} sub="Prompt maintainers" />
        <StatCard label="Avg Quality" icon={<Sparkles />} value={scored.length ? formatPercent(scored.reduce((sum, prompt) => sum + numeric(prompt.avg_quality_score), 0) / scored.length) : '-'} sub={`${scored.length} versions scored`} />
      </div>

      <Card flush title="Prompt Versions">
        <DataTable
          rows={prompts}
          rowKey={(row, index) => `${row.prompt_hash}-${index}`}
          minWidth={820}
          initialSort={{ column: 2 }}
          empty={<EmptyState icon={<Code2 />} title="No prompts recorded" detail="Prompt versions are captured automatically when agents send system and user prompts through the SDK." />}
          columns={[
            { label: 'Prompt', sortValue: row => row.prompt_name, render: row => <span className="flex flex-col"><span className="text-[14px] font-medium text-fg">{row.prompt_name}</span><CopyableId value={row.prompt_hash} /></span> },
            { label: 'Owner', sortValue: row => row.owner, render: row => <span className="text-[13.5px] text-fg-muted">{row.owner}</span> },
            { label: 'Uses', width: '190px', sortValue: row => row.usage_count, render: row => <span className="flex items-center gap-3"><Meter value={row.usage_count} max={maxUses} /><span className="tabular w-10 text-right font-mono text-[13px]">{row.usage_count}</span></span> },
            { label: 'Avg Cost', align: 'right', sortValue: row => row.avg_cost, render: row => <span className="font-mono text-[13.5px]">{numeric(row.avg_cost) ? formatMoney(row.avg_cost) : <span className="text-fg-subtle">-</span>}</span> },
            { label: 'Quality', align: 'right', sortValue: row => row.avg_quality_score ?? -1, render: row => <span className="font-mono text-[13.5px] font-medium">{row.avg_quality_score === null ? <span className="text-fg-subtle">-</span> : formatPercent(row.avg_quality_score)}</span> },
            { label: 'Version', render: row => <CopyableId value={row.latest_version} /> },
            { label: 'Updated', align: 'right', sortValue: row => Date.parse(row.last_updated), render: row => <span className="text-[13px] text-fg-muted">{formatRelative(row.last_updated)}</span> },
          ]}
        />
      </Card>
    </div>
  )
}
