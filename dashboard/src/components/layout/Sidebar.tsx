import { Globe, Home, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Section } from '../../appTypes'
import { cn } from '../../lib/utils'
import { FaultlineLogo } from '../landing/FaultlineLogo'
import { FOOTER_ITEMS, NAV_GROUPS, type NavItem } from './nav'

export function Logo({ className }: { className?: string }) {
  return <FaultlineLogo size={24} className={className} glow />
}

export function Sidebar({
  section,
  onSection,
  collapsed,
  onToggleCollapsed,
  badges,
  version,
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
  const content = (compact: boolean) => (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          'flex h-14 shrink-0 items-center gap-2.5 border-b border-line cursor-pointer select-none transition-colors hover:bg-surface-2',
          compact ? 'justify-center px-2' : 'px-4',
        )}
        onClick={onNavigateLanding}
        title="Go to Faultline homepage"
      >
        <Logo className="size-7 shrink-0" />
        {!compact && (
          <div className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="truncate text-[14.5px] font-semibold tracking-tight text-fg">Faultline</span>
            {version && <span className="font-mono text-[10.5px] text-fg-subtle">v{version}</span>}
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
            <X className="size-4" />
          </button>
        )}
      </div>
      <nav className={cn('flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto py-3', compact ? 'px-2' : 'px-2.5')} aria-label="Main">
        {NAV_GROUPS.map((group, index) => (
          <div key={group.label ?? index} className="flex flex-col gap-0.5">
            {group.label && !compact && <div className="px-2 pb-1 text-[11px] font-medium tracking-wide text-fg-subtle uppercase">{group.label}</div>}
            {group.label && compact && <div className="mx-2 mb-1 border-t border-line" />}
            {group.items.map(item => <NavButton key={item.id} item={item} active={section === item.id} compact={compact} badge={badges[item.id]} onClick={() => select(item.id)} />)}
          </div>
        ))}
      </nav>
      <div className={cn('flex shrink-0 flex-col gap-0.5 border-t border-line py-2', compact ? 'px-2' : 'px-2.5')}>
        {/* Back to Home Link */}
        {onNavigateLanding && (
          <button
            onClick={onNavigateLanding}
            className={cn(
              'flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-amber-500/90 hover:bg-amber-500/10 hover:text-amber-400 transition-colors',
              compact && 'justify-center',
            )}
            title="Return to Faultline Website"
          >
            <Home className="size-4 shrink-0" />
            {!compact && <span className="font-medium">Landing Page</span>}
          </button>
        )}
        {FOOTER_ITEMS.map(item => <NavButton key={item.id} item={item} active={section === item.id} compact={compact} badge={badges[item.id]} onClick={() => select(item.id)} />)}
        {footer && !compact && <div className="px-2 pt-2">{footer}</div>}
        <button
          className={cn('mt-1 hidden h-8 items-center gap-2 rounded-md px-2 text-[13px] text-fg-subtle hover:bg-surface-2 hover:text-fg lg:flex', compact && 'justify-center')}
          onClick={onToggleCollapsed}
          aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
          title={compact ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {compact ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" />Collapse</>}
        </button>
      </div>
    </div>
  )
  return (
    <>
      <aside className={cn('sticky top-0 hidden h-dvh shrink-0 border-r border-line bg-surface transition-[width] duration-200 lg:block', collapsed ? 'w-14' : 'w-60')}>
        {content(collapsed)}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity" onClick={onMobileClose} />
          <div className="relative flex w-64 max-w-[calc(100vw-3rem)] flex-col bg-surface shadow-pop">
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
      title={compact ? item.label : undefined}
      aria-label={item.label}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium transition-colors',
        compact ? 'justify-center' : 'w-full',
        active
          ? 'bg-accent-soft text-accent-text font-semibold'
          : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
      )}
    >
      <span className={cn('grid size-4 shrink-0 place-items-center [&_svg]:size-4', active ? 'text-accent-text' : 'text-fg-subtle group-hover:text-fg')}>
        {item.icon}
      </span>
      {!compact && <span className="truncate">{item.label}</span>}
      {!compact && hasBadge && (
        <span
          className={cn(
            'ml-auto rounded-full px-1.5 py-0.2 text-[10.5px] font-medium tabular',
            badge?.tone === 'danger'
              ? 'bg-danger-soft text-danger-text'
              : badge?.tone === 'warning'
                ? 'bg-warning-soft text-warning-text'
                : 'bg-surface-3 text-fg-muted',
          )}
        >
          {count}
        </span>
      )}
      {compact && hasBadge && (
        <span
          className={cn(
            'absolute top-1.5 right-1.5 size-1.5 rounded-full',
            badge?.tone === 'danger' ? 'bg-danger' : badge?.tone === 'warning' ? 'bg-warning' : 'bg-fg-subtle',
          )}
        />
      )}
    </button>
  )
}
