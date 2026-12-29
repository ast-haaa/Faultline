import { ChevronDown, ChevronRight, FolderGit2, LogOut, Menu as MenuIcon, Monitor, Moon, RefreshCw, Search, Settings, Sun, User } from 'lucide-react'
import type { LiveStatus, Section } from '../../appTypes'
import { cn } from '../../lib/utils'
import type { AuthMe } from '../../types'
import { TIME_RANGES, type TimeRange } from '../../utils/traces'
import { Button, Kbd } from '../ui/Button'
import { Select } from '../ui/Field'
import { Menu } from '../ui/Overlay'
import { navGroupLabel, navItem } from './nav'

export type ThemeSetting = 'system' | 'light' | 'dark'
export type DataScope = 'all' | 'real' | 'demo'

export function ContextToolbar({
  range,
  onRange,
  scope,
  onScope,
  loading,
  onRefresh,
}: {
  range: TimeRange
  onRange: (range: TimeRange) => void
  scope: DataScope
  onScope: (scope: DataScope) => void
  loading: boolean
  onRefresh: () => void
}) {
  return (
    <div className="flex min-h-10 items-center justify-end gap-2">
      <Select
        aria-label="Data source"
        className="w-[104px]"
        value={scope}
        onChange={event => onScope(event.target.value as DataScope)}
      >
        <option value="all">All data</option>
        <option value="real">Real runs</option>
        <option value="demo">Demo only</option>
      </Select>
      <Select
        aria-label="Time range"
        className="w-[82px]"
        value={range}
        onChange={event => onRange(event.target.value as TimeRange)}
      >
        {TIME_RANGES.map(option => (
          <option key={option.value} value={option.value} title={option.title}>{option.label}</option>
        ))}
      </Select>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Refresh"
        title="Refresh dashboard data"
        onClick={onRefresh}
        className="text-fg-subtle hover:text-fg"
      >
        <RefreshCw className={cn(loading && 'animate-spin')} strokeWidth={1.6} />
      </Button>
    </div>
  )
}

export function Topbar({
  section,
  sectionTab,
  crumb,
  onCrumbRoot,
  onOpenCommand,
  liveStatus,
  theme,
  onTheme,
  onMobileMenu,
  authMe,
  onSwitchWorkspace,
  onLogout,
  onWorkspaceSettings,
}: {
  section: Section
  sectionTab?: string
  crumb?: string
  onCrumbRoot?: () => void
  onOpenCommand: () => void
  liveStatus: LiveStatus
  theme: ThemeSetting
  onTheme: (theme: ThemeSetting) => void
  onMobileMenu: () => void
  authMe?: AuthMe | null
  onSwitchWorkspace?: (workspaceId: string) => void
  onLogout?: () => void
  onWorkspaceSettings?: () => void
}) {
  const item = navItem(section, sectionTab)
  const group = navGroupLabel(section, sectionTab)

  return (
    <header className="sticky top-0 z-30 bg-canvas/95 backdrop-blur-md">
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

        {/* Grouped Controls */}
        <div className="ml-auto flex items-center gap-2">
          {/* Global Command Search Trigger */}
          <button
            type="button"
            className="hidden h-8 w-44 cursor-pointer items-center gap-2 rounded-md px-2.5 text-[12.5px] text-fg-subtle transition-colors hover:bg-surface-2 hover:text-fg-muted md:flex xl:w-56"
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

          {/* Connection status */}
          <div
            className={cn(
              'hidden text-[12px] select-none xl:inline',
              liveStatus === 'disconnected' ? 'text-warning-text' : 'text-fg-subtle',
            )}
            title={liveStatus === 'connected' ? 'Live trace connection active' : `Live trace connection ${liveStatus}`}
          >
            {liveStatus === 'connected' ? 'Connected' : liveStatus === 'connecting' ? 'Connecting' : 'Connection interrupted'}
          </div>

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
                  className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md text-fg transition-opacity hover:opacity-80"
                >
                  {authMe.user!.avatar_url ? (
                    <img
                      src={authMe.user!.avatar_url}
                      alt=""
                      className="size-7 shrink-0 rounded-full"
                    />
                  ) : (
                    <span className="grid size-7 place-items-center rounded-full bg-surface-2 text-fg-subtle">
                      <User className="size-3.5" strokeWidth={1.6} />
                    </span>
                  )}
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
                  label: 'Workspace settings',
                  icon: <Settings strokeWidth={1.6} />,
                  onSelect: () => onWorkspaceSettings?.(),
                },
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

    </header>
  )
}
