import { ChevronRight, Menu as MenuIcon, Monitor, Moon, RefreshCw, Search, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { LiveStatus, Section } from '../../appTypes'
import { cn } from '../../lib/utils'
import { formatRelative } from '../../utils/format'
import { TIME_RANGES, type TimeRange } from '../../utils/traces'
import { Button, Kbd } from '../ui/Button'
import { Select } from '../ui/Field'
import { Menu } from '../ui/Overlay'
import { Segmented } from '../ui/Tabs'
import { navItem } from './nav'

export type ThemeSetting = 'system' | 'light' | 'dark'
export type DataScope = 'all' | 'real' | 'demo'

export function Topbar({
  section,
  crumb,
  onCrumbRoot,
  onOpenCommand,
  range,
  onRange,
  scope,
  onScope,
  liveStatus,
  lastUpdated,
  loading,
  onRefresh,
  theme,
  onTheme,
  onMobileMenu,
}: {
  section: Section
  crumb?: string
  onCrumbRoot?: () => void
  onOpenCommand: () => void
  range: TimeRange
  onRange: (range: TimeRange) => void
  scope: DataScope
  onScope: (scope: DataScope) => void
  liveStatus: LiveStatus
  lastUpdated: string | null
  loading: boolean
  onRefresh: () => void
  theme: ThemeSetting
  onTheme: (theme: ThemeSetting) => void
  onMobileMenu: () => void
}) {
  const item = navItem(section)
  const [, tick] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => tick(value => value + 1), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <header className="sticky top-0 z-30 border-b border-line/60 bg-canvas/80 backdrop-blur-md">
      <div className="flex h-12 items-center gap-3 px-4 lg:px-6">
        {/* Mobile menu trigger */}
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 lg:hidden text-fg-subtle hover:text-fg"
          aria-label="Open menu"
          onClick={onMobileMenu}
        >
          <MenuIcon className="size-4" strokeWidth={1.5} />
        </Button>

        {/* Breadcrumb / Page Title */}
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
          {crumb ? (
            <>
              <button
                className="truncate text-fg-muted hover:text-fg transition-colors"
                onClick={onCrumbRoot}
              >
                {item.label}
              </button>
              <ChevronRight className="size-3 shrink-0 text-fg-subtle" strokeWidth={1.5} />
              <span className="truncate font-semibold text-fg tracking-tight">{crumb}</span>
            </>
          ) : (
            <span className="truncate font-semibold text-fg tracking-tight">{item.label}</span>
          )}
        </nav>

        {/* Right side controls grouped logically */}
        <div className="ml-auto flex items-center gap-2">
          {/* Search Trigger */}
          <button
            className="hidden h-7.5 w-44 items-center gap-2 rounded-md border border-line/70 bg-surface-2/40 px-2.5 text-xs text-fg-subtle transition-all duration-150 hover:border-line-strong hover:bg-surface-2/70 hover:text-fg-muted md:flex xl:w-56"
            onClick={onOpenCommand}
            title="Search or jump to... (Ctrl K)"
          >
            <Search className="size-3.5 text-fg-subtle" strokeWidth={1.5} />
            <span className="flex-1 text-left truncate">Search or jump to...</span>
            <Kbd className="h-4.5 px-1 text-[10px]">Ctrl K</Kbd>
          </button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7 md:hidden text-fg-subtle hover:text-fg"
            aria-label="Search"
            onClick={onOpenCommand}
          >
            <Search className="size-3.5" strokeWidth={1.5} />
          </Button>

          {/* Scope Selector */}
          <Select
            aria-label="Data scope"
            className="hidden sm:inline-flex text-xs"
            value={scope}
            onChange={event => onScope(event.target.value as DataScope)}
          >
            <option value="all">All data</option>
            <option value="real">Real runs</option>
            <option value="demo">Demo only</option>
          </Select>

          {/* Time Range Selector */}
          <Segmented
            size="sm"
            className="hidden sm:inline-flex"
            value={range}
            onChange={onRange}
            options={TIME_RANGES.map(option => ({ value: option.value, label: option.label, title: option.title }))}
          />

          {/* Divider */}
          <div className="hidden h-3.5 w-px bg-line/60 sm:block" />

          {/* Live Status */}
          <div
            className="hidden h-7.5 items-center gap-2 rounded-md px-1.5 text-xs text-fg-subtle transition-colors xl:flex select-none"
            title={liveStatus === 'connected' ? 'Receiving live trace events' : `Live stream ${liveStatus}`}
          >
            <span className="relative inline-flex size-1.5">
              {liveStatus === 'connected' && <span className="animate-live absolute inset-0 rounded-full bg-success opacity-60" />}
              <span className={cn('relative size-1.5 rounded-full', liveStatus === 'connected' ? 'bg-success' : liveStatus === 'connecting' ? 'bg-warning' : 'bg-danger')} />
            </span>
            <span className="font-mono text-[11px]">{liveStatus === 'connected' ? 'Live' : liveStatus === 'connecting' ? 'Connecting' : 'Offline'}</span>
            {lastUpdated && <span className="text-[10.5px] opacity-60">· {formatRelative(lastUpdated)}</span>}
          </div>

          {/* Divider */}
          <div className="hidden h-3.5 w-px bg-line/60 xl:block" />

          {/* Utility Actions */}
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7 text-fg-subtle hover:text-fg hover:bg-surface-2"
            aria-label="Refresh"
            title="Refresh data"
            onClick={onRefresh}
          >
            <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} strokeWidth={1.5} />
          </Button>

          <Menu
            trigger={({ toggle }) => (
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-7 text-fg-subtle hover:text-fg hover:bg-surface-2"
                aria-label="Theme"
                title="Theme"
                onClick={toggle}
              >
                {theme === 'dark' ? <Moon className="size-3.5" strokeWidth={1.5} /> : theme === 'light' ? <Sun className="size-3.5" strokeWidth={1.5} /> : <Monitor className="size-3.5" strokeWidth={1.5} />}
              </Button>
            )}
            items={[
              { label: 'Light', icon: <Sun className="size-3.5" strokeWidth={1.5} />, onSelect: () => onTheme('light'), hint: theme === 'light' ? 'on' : undefined },
              { label: 'Dark', icon: <Moon className="size-3.5" strokeWidth={1.5} />, onSelect: () => onTheme('dark'), hint: theme === 'dark' ? 'on' : undefined },
              { label: 'System', icon: <Monitor className="size-3.5" strokeWidth={1.5} />, onSelect: () => onTheme('system'), hint: theme === 'system' ? 'on' : undefined },
            ]}
          />
        </div>
      </div>

      {/* Mobile sub-header */}
      <div className="flex items-center gap-2 border-t border-line/60 bg-surface-2/20 px-4 py-1.5 sm:hidden">
        <Segmented size="sm" value={range} onChange={onRange} options={TIME_RANGES.map(option => ({ value: option.value, label: option.label, title: option.title }))} />
        <Select aria-label="Data scope" className="ml-auto w-24 text-xs" value={scope} onChange={event => onScope(event.target.value as DataScope)}>
          <option value="all">All</option>
          <option value="real">Real</option>
          <option value="demo">Demo</option>
        </Select>
      </div>
    </header>
  )
}
