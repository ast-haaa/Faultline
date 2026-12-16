import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

export const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)']

export const axisProps = {
  tickLine: false,
  axisLine: false,
  tickMargin: 10,
  fontSize: 12,
  stroke: 'var(--fg-subtle)',
} as const

export const gridProps = {
  stroke: 'var(--chart-grid)',
  strokeDasharray: '0',
  vertical: false,
} as const

interface TooltipEntry {
  name?: string | number
  value?: number | string | Array<number | string>
  color?: string
  dataKey?: string | number
  payload?: Record<string, unknown>
}

/** Recharts tooltip matching the Faultline theme. */
export function ChartTooltip({
  active,
  payload,
  label,
  formatter,
  labelFormatter,
}: {
  active?: boolean
  payload?: TooltipEntry[]
  label?: string | number
  formatter?: (value: number, name: string) => string
  labelFormatter?: (label: string) => string
}) {
  if (!active || !payload?.length)
    return null
  return (
    <div className="min-w-44 rounded-xl border border-line-strong bg-surface px-3.5 py-2.5 text-[13px] shadow-pop">
      {label !== undefined && (
        <div className="mb-2 border-b border-line/60 pb-1.5 font-medium text-fg">
          {labelFormatter ? labelFormatter(String(label)) : label}
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        {payload.map(entry => (
          <div key={String(entry.dataKey ?? entry.name)} className="flex items-center justify-between gap-5">
            <span className="flex items-center gap-2 text-fg-muted">
              <span className="size-2.5 rounded-sm" style={{ background: entry.color }} />
              {entry.name}
            </span>
            <span className="tabular font-mono font-medium text-fg">
              {formatter ? formatter(Number(entry.value), String(entry.name)) : String(entry.value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function ChartLegend({
  items,
  className,
}: {
  items: Array<{ label: string; color: string; value?: ReactNode }>
  className?: string
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-fg-muted', className)}>
      {items.map(item => (
        <span key={item.label} className="inline-flex items-center gap-2">
          <span className="size-2.5 rounded-sm" style={{ background: item.color }} />
          <span>{item.label}</span>
          {item.value !== undefined && <span className="tabular font-medium text-fg">{item.value}</span>}
        </span>
      ))}
    </div>
  )
}
