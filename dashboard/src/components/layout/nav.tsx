import {
  Bot,
  ClipboardCheck,
  LayoutDashboard,
  Plug,
  RotateCcw,
  Settings,
  ShieldHalf,
  Waypoints,
} from 'lucide-react'
import type { ReactNode } from 'react'
import type { Section } from '../../appTypes'

export interface NavItem {
  id: Section
  label: string
  description: string
  icon: ReactNode
}

export interface NavGroup {
  label: string | null
  items: NavItem[]
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: null,
    items: [
      { id: 'overview', label: 'Overview', description: 'Health, cost, and failures across every agent', icon: <LayoutDashboard strokeWidth={1.5} /> },
      { id: 'traces', label: 'Traces', description: 'Runs, sessions, tools, memory, and prompts', icon: <Waypoints strokeWidth={1.5} /> },
      { id: 'agents', label: 'Agents', description: 'Agents, swarms, and workflows', icon: <Bot strokeWidth={1.5} /> },
      { id: 'replay', label: 'Replay', description: 'Re-run a trace from recorded outputs', icon: <RotateCcw strokeWidth={1.5} /> },
      { id: 'evaluations', label: 'Evaluations', description: 'Scores, datasets, and experiments', icon: <ClipboardCheck strokeWidth={1.5} /> },
      { id: 'guardrails', label: 'Guardrails', description: 'Policies, approvals, alerts, and access', icon: <ShieldHalf strokeWidth={1.5} /> },
    ],
  },
]

export const FOOTER_ITEMS: NavItem[] = [
  { id: 'connect', label: 'Connect', description: 'Send traces from any framework or SDK', icon: <Plug strokeWidth={1.5} /> },
  { id: 'settings', label: 'Settings', description: 'Models, costs, providers, and configuration', icon: <Settings strokeWidth={1.5} /> },
]

export const ALL_NAV_ITEMS: NavItem[] = [...NAV_GROUPS.flatMap(group => group.items), ...FOOTER_ITEMS]

export function navItem(section: Section): NavItem {
  return ALL_NAV_ITEMS.find(item => item.id === section) ?? ALL_NAV_ITEMS[0]
}

export function navGroupLabel(section: Section): string | null {
  return NAV_GROUPS.find(group => group.items.some(item => item.id === section))?.label ?? null
}
