import {
  Activity,
  Bell,
  Bot,
  ClipboardCheck,
  Coins,
  Cpu,
  Database,
  FileCode2,
  GitFork,
  GlobeLock,
  LayoutDashboard,
  MessagesSquare,
  Network,
  Plug,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShieldHalf,
  Waypoints,
  Wrench,
} from 'lucide-react'
import type { ReactNode } from 'react'
import type { Section } from '../../appTypes'

export interface NavItem {
  id: Section
  label: string
  description: string
  icon: ReactNode
}

export interface SubNavTarget {
  id: string
  section: Section
  tab: string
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
    label: 'Observe',
    items: [
      { id: 'overview', label: 'Overview', description: 'Mission control, telemetry & hotspots', icon: <LayoutDashboard strokeWidth={1.5} /> },
      { id: 'traces', label: 'Traces', description: 'Waterfall debugger, sessions, tools & prompts', icon: <Waypoints strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Orchestrate',
    items: [
      { id: 'agents', label: 'Agents', description: 'Agent directory, swarms & DAG topology', icon: <Bot strokeWidth={1.5} /> },
      { id: 'replay', label: 'Replay', description: 'Recorded execution scrubbing & checkpoints', icon: <RotateCcw strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Govern',
    items: [
      { id: 'evaluations', label: 'Evaluations', description: 'Rubrics, test datasets & experiment diffs', icon: <ClipboardCheck strokeWidth={1.5} /> },
      { id: 'guardrails', label: 'Guardrails', description: 'Policies, approvals, alerts & egress audit', icon: <ShieldHalf strokeWidth={1.5} /> },
    ],
  },
]

export const FOOTER_ITEMS: NavItem[] = [
  { id: 'connect', label: 'Connect', description: 'SDK setup, OTLP endpoints & live check', icon: <Plug strokeWidth={1.5} /> },
  { id: 'settings', label: 'Settings', description: 'Models, budgets, providers & audit logs', icon: <Settings strokeWidth={1.5} /> },
]

export const SUB_NAV_ITEMS: SubNavTarget[] = [
  { id: 'sub-sessions', section: 'traces', tab: 'sessions', label: 'Sessions', description: 'Multi-turn conversation threads', icon: <MessagesSquare strokeWidth={1.5} /> },
  { id: 'sub-tools', section: 'traces', tab: 'tools', label: 'Tools & MCP', description: 'Tool execution timing and arguments', icon: <Wrench strokeWidth={1.5} /> },
  { id: 'sub-memory', section: 'traces', tab: 'memory', label: 'Memory & RAG', description: 'Vector chunks & context operations', icon: <Database strokeWidth={1.5} /> },
  { id: 'sub-prompts', section: 'traces', tab: 'prompts', label: 'Prompts', description: 'Prompt versions & template diffs', icon: <FileCode2 strokeWidth={1.5} /> },
  { id: 'sub-swarms', section: 'agents', tab: 'swarms', label: 'Swarms', description: 'Multi-agent delegation & budgets', icon: <Network strokeWidth={1.5} /> },
  { id: 'sub-workflows', section: 'agents', tab: 'workflows', label: 'Workflows', description: 'Interactive React Flow execution graphs', icon: <GitFork strokeWidth={1.5} /> },
  { id: 'sub-datasets', section: 'evaluations', tab: 'datasets', label: 'Datasets & Experiments', description: 'Regression suites & baseline diffs', icon: <Database strokeWidth={1.5} /> },
  { id: 'sub-approvals', section: 'guardrails', tab: 'approvals', label: 'Human Approvals', description: 'Pending human-in-the-loop gate requests', icon: <ShieldCheck strokeWidth={1.5} /> },
  { id: 'sub-alerts', section: 'guardrails', tab: 'alerts', label: 'Alerts & Webhooks', description: 'Alerting rules & webhook delivery log', icon: <Bell strokeWidth={1.5} /> },
  { id: 'sub-access', section: 'guardrails', tab: 'access', label: 'External Access', description: 'Outbound domains, MCP servers & destinations', icon: <GlobeLock strokeWidth={1.5} /> },
  { id: 'sub-models', section: 'settings', tab: 'models', label: 'Models & Calls', description: 'LLM usage & parameter distribution', icon: <Cpu strokeWidth={1.5} /> },
  { id: 'sub-costs', section: 'settings', tab: 'costs', label: 'Cost Attribution', description: 'Budget caps & spend per workflow/agent', icon: <Coins strokeWidth={1.5} /> },
  { id: 'sub-telemetry', section: 'overview', tab: 'overview', label: 'Live Telemetry', description: 'Real-time SSE event stream', icon: <Activity strokeWidth={1.5} /> },
]

export const ALL_NAV_ITEMS: NavItem[] = [...NAV_GROUPS.flatMap(group => group.items), ...FOOTER_ITEMS]

export function navItem(section: Section): NavItem {
  return ALL_NAV_ITEMS.find(item => item.id === section) ?? ALL_NAV_ITEMS[0]
}

export function navGroupLabel(section: Section): string | null {
  return NAV_GROUPS.find(group => group.items.some(item => item.id === section))?.label ?? null
}
