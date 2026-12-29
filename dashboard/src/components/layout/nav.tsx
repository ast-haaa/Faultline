import {
  Activity,
  Bell,
  Bot,
  ClipboardCheck,
  CircleDollarSign,
  Coins,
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
  Cpu,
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
  tab?: string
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
    label: null,
    items: [
      { id: 'overview', label: 'Overview', description: 'System health, activity & hotspots', icon: <LayoutDashboard strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Observe',
    items: [
      { id: 'traces', label: 'Traces', description: 'Trace explorer and execution details', icon: <Waypoints strokeWidth={1.5} /> },
      { id: 'agents', label: 'Agents', description: 'Agent health, swarms and workflows', icon: <Bot strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Debug',
    items: [
      { id: 'replay', label: 'Replay', description: 'Recorded execution timelines and checkpoints', icon: <RotateCcw strokeWidth={1.5} /> },
    ],
  },
  {
    label: 'Evaluate',
    items: [
      { id: 'evaluations', label: 'Evaluations', description: 'Results, scores and run comparisons', icon: <ClipboardCheck strokeWidth={1.5} /> },
      { id: 'evaluations', label: 'Datasets', description: 'Regression datasets and experiments', icon: <Database strokeWidth={1.5} />, tab: 'datasets' },
    ],
  },
  {
    label: 'Safety',
    items: [
      { id: 'guardrails', label: 'Guardrails', description: 'Policies, runtime gates and egress controls', icon: <ShieldHalf strokeWidth={1.5} /> },
      { id: 'guardrails', label: 'Approvals', description: 'Pending human-in-the-loop requests', icon: <ShieldCheck strokeWidth={1.5} />, tab: 'approvals' },
      { id: 'guardrails', label: 'Alerts', description: 'Alert rules and firing events', icon: <Bell strokeWidth={1.5} />, tab: 'alerts' },
      { id: 'guardrails', label: 'Access', description: 'Outbound domains and MCP destinations', icon: <GlobeLock strokeWidth={1.5} />, tab: 'access' },
    ],
  },
  {
    label: 'Usage',
    items: [
      { id: 'settings', label: 'Costs', description: 'Spend attribution and budgets', icon: <CircleDollarSign strokeWidth={1.5} />, tab: 'costs' },
      { id: 'settings', label: 'Models', description: 'Provider health and model usage', icon: <Cpu strokeWidth={1.5} />, tab: 'models' },
    ],
  },
  {
    label: 'Configuration',
    items: [
      { id: 'connect', label: 'Connect', description: 'SDK setup, OTLP endpoints and live check', icon: <Plug strokeWidth={1.5} /> },
      { id: 'settings', label: 'Settings', description: 'Workspace, provider and audit configuration', icon: <Settings strokeWidth={1.5} />, tab: 'settings' },
    ],
  },
]

export const FOOTER_ITEMS: NavItem[] = []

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

export function navItem(section: Section, tab?: string): NavItem {
  if (tab)
    return ALL_NAV_ITEMS.find(item => item.id === section && item.tab === tab)
      ?? ALL_NAV_ITEMS.find(item => item.id === section && !item.tab)
      ?? ALL_NAV_ITEMS[0]
  return ALL_NAV_ITEMS.find(item => item.id === section && !item.tab)
    ?? ALL_NAV_ITEMS.find(item => item.id === section)
    ?? ALL_NAV_ITEMS[0]
}

export function navGroupLabel(section: Section, tab?: string): string | null {
  if (tab)
    return NAV_GROUPS.find(group => group.items.some(item => item.id === section && item.tab === tab))?.label
      ?? NAV_GROUPS.find(group => group.items.some(item => item.id === section))?.label
      ?? null
  return NAV_GROUPS.find(group => group.items.some(item => item.id === section && !item.tab))?.label
    ?? NAV_GROUPS.find(group => group.items.some(item => item.id === section))?.label
    ?? null
}
