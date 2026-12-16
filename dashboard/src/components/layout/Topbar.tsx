import { ChevronDown, ChevronRight, FolderGit2, LogOut, Menu as MenuIcon, Monitor, Moon, Radio, RefreshCw, Search, Sun, User } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { LiveEventRecord, LiveStatus, Section } from '../../appTypes'
import { cn } from '../../lib/utils'
import type { AuthMe } from '../../types'
import { formatRelative, shortId } from '../../utils/format'
import { TIME_RANGES, type TimeRange } from '../../utils/traces'
import { Button, Kbd } from '../ui/Button'
import { Select } from '../ui/Field'
import { Menu } from '../ui/Overlay'
import { Segmented } from '../ui/Tabs'
import { navGroupLabel, navItem } from './nav'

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
  latestLiveEvent,
  onOpenTrace,
  loading,
  onRefresh,
  theme,
  onTheme,
  onMobileMenu,
  authMe,
  onSwitchWorkspace,
  onLogout,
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
  latestLiveEvent?: LiveEventRecord | null
  onOpenTrace?: (traceId: string) => void
  loading: boolean
  onRefresh: () => void
  theme: ThemeSetting
  onTheme: (theme: ThemeSetting) => void
  onMobileMenu: () => void
  authMe?: AuthMe | null
  onSwitchWorkspace?: (workspaceId: string) => void
  onLogout?: () => void
}) {
  const item = navItem(section)
  const group = navGroupLabel(section)
  const [, tick] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => tick(value => value + 1), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
      <div className="flex h-[52px] items-center gap-3 px-4 lg:px-7">
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-fg-muted hover:text-fg lg:hidden"
          aria-label="Open menu"
          onClick={onMobileMenu}
        >
          <MenuIcon strokeWidth={1.6} />
        </Button>

        {/* Breadcrumb / Page Title */}
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13.5px]">
          {group && !crumb && (
            <>
              <span className="hidden text-fg-subtle sm:inline">{group}</span>
              <ChevronRight className="hidden size-3.5 shrink-0 text-fg-subtle/70 sm:inline" strokeWidth={1.6} />
            </>
          )}
          {crumb ? (
            <>
              <button
                type="button"
                className="cursor-pointer truncate text-fg-muted transition-colors hover:text-fg"
                onClick={onCrumbRoot}
              >
                {item.label}
              </button>
              <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" strokeWidth={1.6} />
              <span className="truncate font-semibold tracking-tight text-fg">{crumb}</span>
            </>
          ) : (
            <span className="truncate font-semibold tracking-tight text-fg">{item.label}</span>
          )}
        </nav>

        {/* Latest Real Live Event Chip (only renders when SSE pushed an event) */}
        {latestLiveEvent?.trace_id && onOpenTrace && (
          <button
            type="button"
            onClick={() => onOpenTrace(latestLiveEvent.trace_id!)}
            title={`Latest event on ${latestLiveEvent.trace_id} — click to inspect`}
            className="hidden 2xl:inline-flex h-7 max-w-xs cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 font-mono text-[11.5px] text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
          >
            <Radio className="size-3 shrink-0 text-success" />
            <span className="truncate text-fg">{latestLiveEvent.type}</span>
            <span className="shrink-0 text-fg-subtle">· {shortId(latestLiveEvent.trace_id)}</span>
          </button>
        )}

        {/* Grouped Controls */}
        <div className="ml-auto flex items-center gap-2">
          {/* Global Command Search Trigger */}
          <button
            type="button"
            className="hidden h-8.5 w-48 cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-[12.5px] text-fg-subtle shadow-card transition-all duration-150 hover:border-line-strong hover:bg-surface-2 hover:text-fg-muted md:flex xl:w-60"
            onClick={onOpenCommand}
            title="Search pages, traces, agents, workflows (Ctrl+K)"
          >
            <Search className="size-3.5 shrink-0 text-fg-subtle" strokeWidth={1.6} />
            <span className="flex-1 truncate text-left">Jump to...</span>
            <Kbd>Ctrl K</Kbd>
          </button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-fg-muted hover:text-fg md:hidden"
            aria-label="Search"
            onClick={onOpenCommand}
          >
            <Search strokeWidth={1.6} />
          </Button>

          {/* Data Scope Selector */}
          <Select
            aria-label="Data scope"
            className={cn(
              'hidden sm:inline-flex w-28 text-[12.5px] h-8.5',
              scope === 'demo' && 'border-warning/40 text-warning-text',
            )}
            value={scope}
            onChange={event => onScope(event.target.value as DataScope)}
          >
            <option value="all">All data</option>
            <option value="real">Real runs</option>
            <option value="demo">Demo only</option>
          </Select>

          {/* Time Range Control */}
          <Segmented
            size="sm"
            className="hidden sm:inline-flex"
            value={range}
            onChange={onRange}
            options={TIME_RANGES.map(option => ({ value: option.value, label: option.label, title: option.title }))}
          />

          <div className="hidden h-4 w-px bg-line xl:block" />

          {/* Live Stream Status Pill */}
          <div
            className="hidden h-8 items-center gap-2 rounded-lg border border-line/80 bg-surface px-2.5 text-[12px] text-fg-muted select-none xl:flex"
            title={liveStatus === 'connected' ? 'Receiving live trace events via SSE' : `Live stream ${liveStatus}`}
          >
            <span className="relative inline-flex size-2">
              {liveStatus === 'connected' && <span className="animate-live absolute inset-0 rounded-full bg-success opacity-60" />}
              <span className={cn('relative size-2 rounded-full', liveStatus === 'connected' ? 'bg-success' : liveStatus === 'connecting' ? 'bg-warning' : 'bg-danger')} />
            </span>
            <span className="font-mono font-medium text-fg">
              {liveStatus === 'connected' ? 'Live' : liveStatus === 'connecting' ? 'Connecting' : 'Offline'}
            </span>
            {lastUpdated && <span className="text-fg-subtle">· {formatRelative(lastUpdated)}</span>}
          </div>

          {/* Utility Buttons */}
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-fg-muted hover:text-fg"
            aria-label="Refresh"
            title="Refresh dashboard data"
            onClick={onRefresh}
          >
            <RefreshCw className={cn(loading && 'animate-spin')} strokeWidth={1.6} />
          </Button>

          <Menu
            trigger={({ toggle }) => (
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-fg-muted hover:text-fg"
                aria-label="Theme"
                title="Switch color theme"
                onClick={toggle}
              >
                {theme === 'dark' ? <Moon strokeWidth={1.6} /> : theme === 'light' ? <Sun strokeWidth={1.6} /> : <Monitor strokeWidth={1.6} />}
              </Button>
            )}
            items={[
              { label: 'Dark', icon: <Moon strokeWidth={1.6} />, onSelect: () => onTheme('dark'), hint: theme === 'dark' ? 'active' : undefined },
              { label: 'Light', icon: <Sun strokeWidth={1.6} />, onSelect: () => onTheme('light'), hint: theme === 'light' ? 'active' : undefined },
              { label: 'System', icon: <Monitor strokeWidth={1.6} />, onSelect: () => onTheme('system'), hint: theme === 'system' ? 'active' : undefined },
            ]}
          />

          {authMe?.authenticated && authMe.user && authMe.workspace && (
            <Menu
              trigger={({ toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  title={`Signed in as @${authMe.user!.github_login} · Workspace: ${authMe.workspace!.name}`}
                  className="inline-flex h-8 max-w-[220px] cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-medium text-fg transition-colors hover:border-line-strong hover:bg-surface-2"
                >
                  <User className="size-3.5 shrink-0 text-fg-subtle" strokeWidth={1.6} />
                  <span className="truncate">{authMe.workspace!.name}</span>
                  <span className="hidden text-fg-subtle md:inline">(@{authMe.user!.github_login})</span>
                  <ChevronDown className="size-3 shrink-0 text-fg-subtle" strokeWidth={1.6} />
                </button>
              )}
              items={[
                {
                  label: `@${authMe.user.github_login}`,
                  icon: <User strokeWidth={1.6} />,
                  hint: authMe.workspace.role,
                  onSelect: () => undefined,
                },
                ...authMe.workspaces.map(ws => ({
                  label: ws.name,
                  icon: <FolderGit2 strokeWidth={1.6} />,
                  hint: ws.workspace_id === authMe.workspace?.workspace_id ? 'active' : ws.role,
                  onSelect: () => {
                    if (ws.workspace_id !== authMe.workspace?.workspace_id)
                      onSwitchWorkspace?.(ws.workspace_id)
                  },
                })),
                {
                  label: 'Sign out',
                  icon: <LogOut strokeWidth={1.6} />,
                  danger: true,
                  onSelect: () => onLogout?.(),
                },
              ]}
            />
          )}
        </div>
      </div>

      {/* Compact Mobile Toolbar */}
      <div className="flex items-center gap-2 border-t border-line bg-surface/50 px-4 py-2 sm:hidden">
        <Segmented size="sm" value={range} onChange={onRange} options={TIME_RANGES.map(option => ({ value: option.value, label: option.label, title: option.title }))} />
        <Select aria-label="Data scope" className="ml-auto w-28 text-[13px]" value={scope} onChange={event => onScope(event.target.value as DataScope)}>
          <option value="all">All data</option>
          <option value="real">Real runs</option>
          <option value="demo">Demo only</option>
        </Select>
      </div>
    </header>
  )
}
