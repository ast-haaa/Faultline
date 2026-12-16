import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

export interface TabItem<T extends string> {
  value: T
  label: ReactNode
  count?: number | string
  icon?: ReactNode
  disabled?: boolean
}

/** Underlined tabs, inspired by Vercel and Linear workspace navigation. */
export function Tabs<T extends string>({
  value,
  onChange,
  items,
  className,
}: {
  value: T
  onChange: (value: T) => void
  items: Array<TabItem<T>>
  className?: string
}) {
  return (
    <div role="tablist" className={cn('flex min-w-0 items-center gap-1.5 overflow-x-auto overflow-y-hidden border-b border-line', className)}>
      {items.map(item => {
        const active = item.value === value
        return (
          <button
            key={item.value}
            role="tab"
            type="button"
            aria-selected={active}
            disabled={item.disabled}
            className={cn(
              'relative -mb-px inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 border-b-2 px-3 text-[14px] font-medium transition-colors duration-150 disabled:opacity-40 [&_svg]:size-4',
              active ? 'border-accent text-fg' : 'border-transparent text-fg-muted hover:text-fg',
            )}
            onClick={() => onChange(item.value)}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className={cn('tabular rounded-md px-1.5 py-0.5 font-mono text-[12px] transition-colors', active ? 'bg-accent-soft text-fg' : 'bg-surface-2 text-fg-subtle')}>
                {item.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Segmented switch for time ranges, statuses, and chart metrics. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = 'md',
}: {
  value: T
  onChange: (value: T) => void
  options: Array<{ value: T; label: ReactNode; title?: string }>
  className?: string
  size?: 'sm' | 'md'
}) {
  return (
    <div className={cn('inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-line bg-surface-2 p-1', className)}>
      {options.map(option => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            title={option.title}
            aria-pressed={active}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-md font-medium transition-all duration-150 [&_svg]:size-3.5',
              size === 'sm' ? 'h-7 px-2.5 text-[12.5px]' : 'h-8 px-3 text-[13px]',
              active ? 'bg-surface text-fg shadow-card ring-1 ring-line-strong/80' : 'text-fg-muted hover:text-fg',
            )}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
