import { ArrowUpRight, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Section } from '../../appTypes'
import { cn } from '../../lib/utils'
import { FaultlineLogo } from '../ui/FaultlineLogo'
import { FOOTER_ITEMS, NAV_GROUPS, type NavItem } from './nav'

export function Sidebar({
  section,
  sectionTab,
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
  sectionTab?: string
  onSection: (section: Section, tab?: string) => void
  collapsed: boolean
  onToggleCollapsed: () => void
  badges: Partial<Record<Section, { value: number | string; tone?: 'danger' | 'warning' | 'neutral' }>>
  version?: string
  footer?: ReactNode
  mobileOpen: boolean
  onMobileClose: () => void
  onNavigateLanding?: () => void
}) {
  const select = (item: NavItem) => {
    onSection(item.id, item.tab)
    onMobileClose()
  }

  const content = (compact: boolean) => (
    <div className="flex h-full flex-col select-none">
      {/* Brand Header */}
      <div
        className={cn(
          'flex h-[52px] shrink-0 items-center border-b border-line transition-colors',
          compact ? 'justify-center px-2' : 'gap-2.5 px-4',
        )}
      >
        <button
          type="button"
          onClick={onNavigateLanding}
          title="Return to Faultline Website"
          className={cn(
            'flex min-w-0 cursor-pointer items-center rounded-lg py-1 transition-opacity hover:opacity-80',
            compact ? 'justify-center px-1' : 'flex-1 gap-2.5 px-0.5',
          )}
        >
          <FaultlineLogo size={19} showWordmark={false} glow={false} className="shrink-0" />
          {!compact && (
            <span className="truncate text-[13.5px] font-semibold tracking-[0.09em] uppercase text-fg">
              Faultline
            </span>
          )}
        </button>
        {mobileOpen && (
          <button
            type="button"
            aria-label="Close menu"
            className="grid size-8 place-items-center rounded-lg text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg lg:hidden"
            onClick={onMobileClose}
          >
            <X className="size-4.5" strokeWidth={1.6} />
          </button>
        )}
      </div>

      {/* Primary Navigation */}
      <nav className={cn('flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto py-3.5', compact ? 'px-2' : 'px-3')} aria-label="Main">
        {NAV_GROUPS.map((group, groupIndex) => (
          <div key={group.label ?? groupIndex} className="flex flex-col gap-0.5">
            {!compact && group.label && (
              <div className="px-3 pb-1 text-[10.5px] font-medium tracking-[0.08em] uppercase text-fg-subtle">
                {group.label}
              </div>
            )}
            {compact && groupIndex > 0 && <div className="mx-2 my-1 h-px bg-line" />}
            {group.items.map(item => (
              <NavButton
                key={`${item.id}-${item.tab ?? 'root'}`}
                item={item}
                active={isNavItemActive(item, section, sectionTab)}
                compact={compact}
                badge={badges[item.id]}
                onClick={() => select(item)}
              />
            ))}
          </div>
        ))}
      </nav>

      {/* Footer Navigation */}
      <div className={cn('flex shrink-0 flex-col gap-1 border-t border-line py-3', compact ? 'px-2' : 'px-3')}>
        {onNavigateLanding && (
          <button
            type="button"
            onClick={onNavigateLanding}
            className={cn(
              'group relative flex h-10 cursor-pointer items-center gap-3 rounded-lg px-3 text-[14px] font-medium text-fg-muted transition-all duration-150 hover:bg-surface-2/70 hover:text-fg',
              compact ? 'justify-center px-0' : 'w-full',
            )}
            aria-label="Website"
          >
            <ArrowUpRight
              className="size-[18px] shrink-0 text-fg-subtle transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-fg"
              strokeWidth={1.6}
            />
            {!compact && <span className="truncate">Website</span>}
            {compact && <CompactTooltip label="Website" />}
          </button>
        )}

        {FOOTER_ITEMS.map(item => (
          <NavButton
            key={item.id}
            item={item}
            active={section === item.id}
            compact={compact}
            badge={badges[item.id]}
            onClick={() => select(item)}
          />
        ))}

        {footer && !compact && <div className="px-2 pt-2">{footer}</div>}

        <button
          type="button"
          className={cn(
            'group relative mt-1 hidden h-10 cursor-pointer items-center gap-3 rounded-lg px-3 text-[14px] font-medium text-fg-subtle transition-all duration-150 hover:bg-surface-2/70 hover:text-fg lg:flex',
            compact ? 'justify-center px-0' : 'w-full',
          )}
          onClick={onToggleCollapsed}
          aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {compact ? (
            <>
              <PanelLeftOpen className="size-[18px] shrink-0 text-fg-subtle transition-colors group-hover:text-fg" strokeWidth={1.6} />
              <CompactTooltip label="Expand sidebar" />
            </>
          ) : (
            <>
              <PanelLeftClose className="size-[18px] shrink-0 text-fg-subtle transition-colors group-hover:text-fg" strokeWidth={1.6} />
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
          'sticky top-0 hidden h-dvh shrink-0 border-r border-line bg-surface/50 transition-[width] duration-200 ease-out lg:block',
          collapsed ? 'w-[64px]' : 'w-[232px]',
        )}
      >
        {content(collapsed)}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="animate-fade-in fixed inset-0 bg-black/65 backdrop-blur-xs" onClick={onMobileClose} />
          <div className="animate-slide-in relative flex w-68 max-w-[calc(100vw-3rem)] flex-col border-r border-line bg-surface shadow-pop">
            {content(false)}
          </div>
        </div>
      )}
    </>
  )
}

function isNavItemActive(item: NavItem, section: Section, sectionTab?: string) {
  if (item.tab)
    return section === item.id && sectionTab === item.tab
  if (section !== item.id)
    return false
  const defaultTabs: Partial<Record<Section, string>> = {
    overview: 'overview',
    traces: 'traces',
    agents: 'agents',
    replay: 'replay',
    evaluations: 'evaluations',
    guardrails: 'guardrails',
    connect: 'connect',
    settings: 'settings',
  }
  return !sectionTab || sectionTab === defaultTabs[section]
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
      type="button"
      onClick={onClick}
      aria-label={item.label}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex h-10 cursor-pointer items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition-all duration-150',
        compact ? 'justify-center px-0' : 'w-full',
        active
          ? 'bg-surface-2 text-fg ring-1 ring-line/80 shadow-card'
          : 'text-fg-muted hover:bg-surface-2/60 hover:text-fg',
      )}
    >
      {active && (
        <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-accent transition-all" />
      )}

      <span className={cn('grid size-[18px] shrink-0 place-items-center transition-colors [&_svg]:size-[18px]', active ? 'text-fg' : 'text-fg-subtle group-hover:text-fg')}>
        {item.icon}
      </span>

      {!compact && <span className="truncate">{item.label}</span>}

      {!compact && hasBadge && (
        <span
          className={cn(
            'tabular ml-auto rounded-md px-1.5 py-0.5 font-mono text-[11.5px] font-medium',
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

      {compact && hasBadge && (
        <span
          className={cn(
            'absolute top-2 right-2 size-2 rounded-full ring-2 ring-canvas',
            badge?.tone === 'danger' ? 'bg-danger' : badge?.tone === 'warning' ? 'bg-warning' : 'bg-fg-subtle',
          )}
        />
      )}

      {compact && <CompactTooltip label={item.label} count={hasBadge ? count : undefined} />}
    </button>
  )
}

function CompactTooltip({ label, count }: { label: string; count?: number | string }) {
  return (
    <div className="animate-fade-in pointer-events-none absolute left-full z-50 ml-3 hidden rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-[12.5px] font-medium whitespace-nowrap text-fg shadow-pop group-hover:block group-focus-visible:block">
      {label}
      {count !== undefined && <span className="ml-1.5 text-fg-muted">({count})</span>}
    </div>
  )
}
