import { HelpCircle } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'

export function Sparkline({
  values,
  color = 'var(--chart-1)',
  height = 36,
  className,
  fill = true,
}: {
  values: number[]
  color?: string
  height?: number
  className?: string
  fill?: boolean
}) {
  const id = useId().replaceAll(':', '')
  const width = 120
  if (values.length < 2 || values.every(value => value === 0)) {
    return (
      <svg className={className} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" height={height} aria-hidden>
        <line x1="0" x2={width} y1={height - 2} y2={height - 2} stroke="var(--border-strong)" strokeDasharray="3 3" />
      </svg>
    )
  }
  const max = Math.max(...values)
  const min = Math.min(...values, 0)
  const span = max - min || 1
  const step = width / (values.length - 1)
  const points = values.map((value, index) => [index * step, height - 2 - ((value - min) / span) * (height - 4)] as const)
  const line = points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  return (
    <svg className={className} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" height={height} aria-hidden>
      <defs>
        <linearGradient id={`spark-${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.26} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      {fill && <path d={`${line} L${width},${height} L0,${height} Z`} fill={`url(#spark-${id})`} />}
      <path d={line} fill="none" stroke={color} strokeWidth={1.65} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  spark,
  sparkColor,
  tooltip,
  tone = 'neutral',
  onClick,
  className,
}: {
  label: string
  value: ReactNode
  sub?: ReactNode
  icon?: ReactNode
  spark?: number[]
  sparkColor?: string
  tooltip?: string
  tone?: 'neutral' | 'success' | 'danger' | 'warning'
  onClick?: () => void
  className?: string
}) {
  const [pulse, setPulse] = useState(false)
  useEffect(() => {
    setPulse(true)
    const timer = window.setTimeout(() => setPulse(false), 380)
    return () => window.clearTimeout(timer)
  }, [value])

  const valueColor = {
    neutral: 'text-fg',
    success: 'text-success-text',
    danger: 'text-danger-text',
    warning: 'text-warning-text',
  }[tone]

  const Tag = onClick ? 'button' : 'div'
  const showSpark = Boolean(spark && spark.length >= 2 && spark.some(v => v > 0))

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      title={tooltip}
      className={cn(
        'group flex min-w-0 flex-col justify-between gap-3.5 rounded-xl border border-line bg-surface p-5 text-left shadow-card transition-all duration-150',
        onClick && 'cursor-pointer hover:border-line-strong hover:bg-surface-2/45 focus-visible:border-accent',
        className,
      )}
      onClick={onClick}
    >
      <div className="flex items-center justify-between gap-2.5">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-fg-muted">
          <span className="truncate">{label}</span>
          {tooltip && <HelpCircle className="size-3.5 shrink-0 text-fg-subtle opacity-65 group-hover:opacity-100" aria-label={tooltip} />}
        </span>
        {icon && (
          <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line/80 bg-surface-2 text-fg-subtle transition-colors group-hover:border-line-strong group-hover:text-fg [&_svg]:size-4">
            {icon}
          </span>
        )}
      </div>
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className={cn('tabular text-[26px] sm:text-[28px] leading-[1.15] font-semibold tracking-tight whitespace-nowrap transition-opacity duration-200', valueColor, pulse && 'opacity-75')}>
            {value}
          </div>
          <div className="mt-1.5 truncate text-[13px] text-fg-subtle">{sub ?? '\u00a0'}</div>
        </div>
        {showSpark && spark && (
          <Sparkline values={spark} color={sparkColor} className="hidden h-10 w-24 shrink-0 sm:block" />
        )}
      </div>
    </Tag>
  )
}

/** Inline strip of labelled summary numbers, for secondary headers and drawers. */
export function StatStrip({
  items,
  className,
}: {
  items: Array<{ label: string; value: ReactNode; tone?: 'danger' | 'success' | 'warning'; hint?: string; onClick?: () => void }>
  className?: string
}) {
  return (
    <div className={cn('grid grid-cols-2 divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-card sm:grid-cols-3 lg:flex lg:divide-x', className)}>
      {items.map(item => {
        const Tag = item.onClick ? 'button' : 'div'
        return (
          <Tag
            key={item.label}
            type={item.onClick ? 'button' : undefined}
            title={item.hint}
            onClick={item.onClick}
            className={cn(
              'min-w-0 flex-1 border-b border-line px-5 py-3.5 text-left lg:border-b-0',
              item.onClick && 'cursor-pointer transition-colors hover:bg-surface-2/60',
            )}
          >
            <div className="truncate text-[12px] font-medium text-fg-muted">{item.label}</div>
            <div
              className={cn(
                'tabular mt-1 truncate text-[18px] leading-tight font-semibold tracking-tight',
                item.tone === 'danger' ? 'text-danger-text' : item.tone === 'success' ? 'text-success-text' : item.tone === 'warning' ? 'text-warning-text' : 'text-fg',
              )}
            >
              {item.value}
            </div>
          </Tag>
        )
      })}
    </div>
  )
}

export interface MetricRailItem {
  label: string
  value: ReactNode
  sub?: ReactNode
  icon?: ReactNode
  spark?: number[]
  sparkColor?: string
  tooltip?: string
  tone?: 'neutral' | 'success' | 'danger' | 'warning'
  onClick?: () => void
}

/**
 * Full-width Mission Control telemetry spine with hairline vertical separators and prominent numerics.
 */
export function MetricRail({ items, className }: { items: MetricRailItem[]; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 divide-y divide-x divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-card sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0', className)}>
      {items.map((item) => {
        const Tag = item.onClick ? 'button' : 'div'
        const valueColor = item.tone === 'success'
          ? 'text-success-text'
          : item.tone === 'danger'
            ? 'text-danger-text'
            : item.tone === 'warning'
              ? 'text-warning-text'
              : 'text-fg'
        const showSpark = Boolean(item.spark && item.spark.length >= 2 && item.spark.some(v => v > 0))
        return (
          <Tag
            key={item.label}
            type={item.onClick ? 'button' : undefined}
            title={item.tooltip}
            onClick={item.onClick}
            className={cn(
              'group relative flex min-w-0 flex-col justify-between gap-2.5 px-5 py-4 text-left transition-colors',
              item.onClick && 'cursor-pointer hover:bg-surface-2/55 focus-visible:bg-surface-2',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] font-medium tracking-[0.02em] text-fg-muted">
                <span className="truncate">{item.label}</span>
              </span>
              {item.icon && (
                <span className="text-fg-subtle transition-colors group-hover:text-fg [&_svg]:size-3.5">
                  {item.icon}
                </span>
              )}
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div key={String(item.value)} className={cn('animate-value-in tabular text-[26px] xl:text-[30px] leading-[1.08] font-semibold tracking-[-0.025em] whitespace-nowrap', valueColor)}>
                  {item.value}
                </div>
                <div className="mt-1.5 truncate text-[12px] text-fg-subtle">{item.sub ?? '\u00a0'}</div>
              </div>
              {showSpark && item.spark && (
                <Sparkline values={item.spark} color={item.sparkColor} className="hidden h-8 w-14 shrink-0 xl:block" />
              )}
            </div>
          </Tag>
        )
      })}
    </div>
  )
}
