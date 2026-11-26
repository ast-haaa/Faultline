import { ArrowUpRight, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Section } from '../../appTypes'
import { cn } from '../../lib/utils'
import { FaultlineLogo } from '../landing/FaultlineLogo'
import { FOOTER_ITEMS, NAV_GROUPS, type NavItem } from './nav'

export function Sidebar({
  section,
  onSection,
  collapsed,
  onToggleCollapsed,
  badges,
  footer,
  mobileOpen,
  onMobileClose,
  onNavigateLanding,
}: {
  section: Section
  onSection: (section: Section) => void
  collapsed: boolean
  onToggleCollapsed: () => void
  badges: Partial<Record<Section, { value: number | string; tone?: 'danger' | 'warning' | 'neutral' }>>
  version?: string
  footer?: ReactNode
  mobileOpen: boolean
  onMobileClose: () => void
  onNavigateLanding?: () => void
}) {
  const select = (id: Section) => {
    onSection(id)
    onMobileClose()
  }

  const primaryItems = NAV_GROUPS.flatMap(group => group.items)

  const content = (compact: boolean) => (
    <div className="flex h-full flex-col select-none">
      {/* Brand Header */}
      <div
        className={cn(
          'flex h-12 shrink-0 items-center border-b border-line/60 cursor-pointer transition-colors hover:bg-surface-2/50',
          compact ? 'justify-center px-2' : 'px-3.5 gap-2.5',
        )}
        onClick={onNavigateLanding}
        title="Return to Faultline Website"
      >
        <FaultlineLogo size={18} showWordmark={false} glow={false} className="shrink-0" />
        {!compact && (
          <div className="flex min-w-0 flex-1 items-center">
            <span className="truncate text-[12.5px] font-black uppercase tracking-[0.08em] text-fg">
              Faultline
            </span>
          </div>
        )}
        {mobileOpen && (
          <button
            aria-label="Close menu"
            className="grid size-7 place-items-center rounded-md text-fg-muted hover:bg-surface-2 lg:hidden"
            onClick={(e) => {
              e.stopPropagation()
              onMobileClose()
            }}
          >
            <X className="size-4" strokeWidth={1.5} />
          </button>
        )}
      </div>

      {/* Primary Navigation */}
      <nav className={cn('flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto py-3', compact ? 'px-2' : 'px-2.5')} aria-label="Main">
        {primaryItems.map(item => (
          <NavButton
            key={item.id}
            item={item}
            active={section === item.id}
            compact={compact}
            badge={badges[item.id]}
            onClick={() => select(item.id)}
          />
        ))}
      </nav>

      {/* Footer Navigation */}
      <div className={cn('flex shrink-0 flex-col gap-0.5 border-t border-line/60 py-2.5', compact ? 'px-2' : 'px-2.5')}>
        {/* Website link */}
        {onNavigateLanding && (
          <button
            onClick={onNavigateLanding}
            className={cn(
              'group relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[12.5px] font-medium text-fg-subtle transition-all duration-150 hover:bg-surface-2 hover:text-fg',
              compact ? 'justify-center' : 'w-full',
            )}
            title={compact ? 'Website' : undefined}
            aria-label="Website"
          >
            <ArrowUpRight
              className="size-3.5 shrink-0 text-fg-subtle transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-fg"
              strokeWidth={1.5}
            />
            {!compact && <span className="truncate">Website</span>}
            {compact && (
              <div className="pointer-events-none absolute left-full ml-2.5 z-50 hidden rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg shadow-pop whitespace-nowrap group-hover:block animate-fade-in">
                Website
              </div>
            )}
          </button>
        )}

        {FOOTER_ITEMS.map(item => (
          <NavButton
            key={item.id}
            item={item}
            active={section === item.id}
            compact={compact}
            badge={badges[item.id]}
            onClick={() => select(item.id)}
          />
        ))}

        {footer && !compact && <div className="px-2 pt-2">{footer}</div>}

        {/* Sidebar Collapse Toggle */}
        <button
          className={cn(
            'group relative mt-1 hidden h-8 items-center gap-2.5 rounded-md px-2 text-[12.5px] font-medium text-fg-subtle transition-all duration-150 hover:bg-surface-2 hover:text-fg lg:flex',
            compact ? 'justify-center' : 'w-full',
          )}
          onClick={onToggleCollapsed}
          aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
          title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {compact ? (
            <>
              <PanelLeftOpen className="size-3.5 shrink-0 text-fg-subtle group-hover:text-fg" strokeWidth={1.5} />
              <div className="pointer-events-none absolute left-full ml-2.5 z-50 hidden rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg shadow-pop whitespace-nowrap group-hover:block animate-fade-in">
                Expand sidebar
              </div>
            </>
          ) : (
            <>
              <PanelLeftClose className="size-3.5 shrink-0 text-fg-subtle group-hover:text-fg" strokeWidth={1.5} />
              <span className="truncate">Collapse</span>
            </>
          )}
        </button>
      </div>
    </div>
  )

  return (
    <>
      <aside
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 border-r border-line/60 bg-canvas transition-[width] duration-200 ease-out lg:block',
          collapsed ? 'w-14' : 'w-56',
        )}
      >
        {content(collapsed)}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity" onClick={onMobileClose} />
          <div className="relative flex w-60 max-w-[calc(100vw-3rem)] flex-col bg-surface shadow-pop animate-slide-in">
            {content(false)}
          </div>
        </div>
      )}
    </>
  )
}

function NavButton({
  item,
  active,
  compact,
  badge,
  onClick,
}: {
  item: NavItem
  active: boolean
  compact: boolean
  badge?: { value: number | string; tone?: 'danger' | 'warning' | 'neutral' }
  onClick: () => void
}) {
  const count = badge?.value
  const hasBadge = count !== undefined && count !== 0 && count !== ''

  return (
    <button
      onClick={onClick}
      title={compact ? undefined : undefined}
      aria-label={item.label}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[12.5px] font-medium transition-all duration-150',
        compact ? 'justify-center' : 'w-full',
        active
          ? 'bg-surface-2 text-fg font-medium'
          : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg',
      )}
    >
      {/* Active Left Indicator bar */}
      {active && !compact && (
        <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-white" />
      )}
      {active && compact && (
        <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-white" />
      )}

      {/* Icon */}
      <span className={cn('grid size-4 shrink-0 place-items-center [&_svg]:size-4', active ? 'text-fg' : 'text-fg-subtle group-hover:text-fg')}>
        {item.icon}
      </span>

      {/* Text Label */}
      {!compact && <span className="truncate">{item.label}</span>}

      {/* Expanded Badge */}
      {!compact && hasBadge && (
        <span
          className={cn(
            'ml-auto rounded px-1.5 py-0.2 text-[10px] font-mono tabular',
            badge?.tone === 'danger'
              ? 'bg-danger-soft text-danger-text'
              : badge?.tone === 'warning'
                ? 'bg-warning-soft text-warning-text'
                : 'bg-surface-3 text-fg-subtle',
          )}
        >
          {count}
        </span>
      )}

      {/* Compact Dot Badge */}
      {compact && hasBadge && (
        <span
          className={cn(
            'absolute top-1.5 right-1.5 size-1.5 rounded-full',
            badge?.tone === 'danger' ? 'bg-danger' : badge?.tone === 'warning' ? 'bg-warning' : 'bg-fg-subtle',
          )}
        />
      )}

      {/* Tooltip on Compact hover */}
      {compact && (
        <div className="pointer-events-none absolute left-full ml-2.5 z-50 hidden rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg shadow-pop whitespace-nowrap group-hover:block animate-fade-in">
          {item.label}
          {hasBadge && <span className="ml-1.5 opacity-60">({count})</span>}
        </div>
      )}
    </button>
  )
}
