import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

export function Card({
  title,
  description,
  icon,
  actions,
  children,
  className,
  bodyClassName,
  flush = false,
}: {
  title?: ReactNode
  description?: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
  bodyClassName?: string
  /** Remove body padding, for tables and lists that run edge to edge. */
  flush?: boolean
}) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-xl border border-line bg-surface shadow-card', className)}>
      {(title || actions) && (
        <header className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line/80 bg-surface-2 text-fg-muted [&_svg]:size-4">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-[18px] leading-[1.3] font-semibold tracking-[-0.015em] text-fg">{title}</h2>
              {description && <p className="mt-0.5 truncate text-[13px] text-fg-muted">{description}</p>}
            </div>
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn('min-w-0 flex-1', !flush && 'p-5', bodyClassName)}>{children}</div>
    </section>
  )
}

export function PageHeader({
  title,
  description,
  badge,
  actions,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  badge?: ReactNode
  actions?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[28px] sm:text-[30px] leading-[1.18] font-semibold tracking-[-0.025em] text-fg">{title}</h1>
            {badge}
          </div>
          {description && <p className="mt-1.5 max-w-3xl text-[14.5px] leading-[1.5] text-fg-muted">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>}
      </div>
      {children}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  detail,
  action,
  className,
}: {
  icon?: ReactNode
  title: string
  detail?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center', className)}>
      <div className="grid size-11 place-items-center rounded-xl border border-line bg-surface-2 text-fg-subtle [&_svg]:size-5">
        {icon ?? <Inbox strokeWidth={1.6} />}
      </div>
      <div className="text-[16px] font-semibold tracking-tight text-fg">{title}</div>
      {detail && <div className="max-w-md text-[14px] leading-relaxed text-fg-muted">{detail}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-lg', className)} />
}

export function KeyValue({ rows, className }: { rows: Array<[string, ReactNode]>; className?: string }) {
  const visible = rows.filter(([, value]) => value !== undefined && value !== null && value !== '')
  return (
    <dl className={cn('grid grid-cols-[minmax(112px,auto)_1fr] gap-x-6 gap-y-2.5 text-[14px]', className)}>
      {visible.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-[13px] font-medium text-fg-subtle">{label}</dt>
          <dd className="min-w-0 break-words text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A thin horizontal bar showing a share of the largest value. */
export function Meter({
  value,
  max,
  tone = 'accent',
  className,
}: {
  value: number
  max: number
  tone?: 'accent' | 'success' | 'danger' | 'warning' | 'info'
  className?: string
}) {
  const width = max > 0 ? Math.max(Math.min((value / max) * 100, 100), value > 0 ? 2 : 0) : 0
  const color = {
    accent: 'bg-accent',
    success: 'bg-success',
    danger: 'bg-danger',
    warning: 'bg-warning',
    info: 'bg-info',
  }[tone]
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-surface-3', className)}>
      <div className={cn('h-full rounded-full transition-[width] duration-300 ease-out', color)} style={{ width: `${width}%` }} />
    </div>
  )
}

export function Callout({
  tone = 'info',
  icon,
  title,
  children,
  actions,
}: {
  tone?: 'info' | 'danger' | 'warning' | 'success'
  icon?: ReactNode
  title: ReactNode
  children?: ReactNode
  actions?: ReactNode
}) {
  const palette = {
    info: 'border-line bg-surface-2/80 text-fg',
    danger: 'border-danger/35 bg-danger-soft text-danger-text',
    warning: 'border-warning/35 bg-warning-soft text-warning-text',
    success: 'border-success/35 bg-success-soft text-success-text',
  }[tone]
  return (
    <div className={cn('flex flex-col gap-3 rounded-xl border px-5 py-4 sm:flex-row sm:items-center sm:justify-between', palette)}>
      <div className="flex min-w-0 items-start gap-3">
        {icon && <span className="mt-0.5 shrink-0 [&_svg]:size-4.5">{icon}</span>}
        <div className="min-w-0">
          <div className="text-[14px] font-semibold">{title}</div>
          {children && <div className="mt-0.5 text-[13.5px] leading-relaxed text-fg-muted">{children}</div>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
