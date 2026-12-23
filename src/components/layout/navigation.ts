import {
  BarChart3,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Compass,
  Building2,
  Cable,
  FileClock,
  LineChart,
  Network,
  CircleDollarSign,
  CheckCheck,
  ClipboardList,
  Flag,
  Inbox,
  MessagesSquare,
  UserRound,
  Cog,
  Database,
  FileSignature,
  FileText,
  Gauge,
  Table2,
  LayoutDashboard,
  MessageSquareText,
  Newspaper,
  ShieldCheck,
  Target,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { can, Capability, PermissionSet } from "@/server/permissions";

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Shown only in shared mode, to someone with at least one of these. */
  capabilities?: Capability[];
  /** Needs a shared workspace. */
  shared?: boolean;
}

export const navGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Brief",
    items: [
      { label: "Command Centre", href: "/", icon: LayoutDashboard },
      { label: "Daily Brief", href: "/daily-brief", icon: Newspaper },
      { label: "Automatic briefs", href: "/briefs", icon: FileClock, shared: true },
      { label: "Ask Titan", href: "/ask-titan", icon: MessageSquareText },
      { label: "My Workspace", href: "/workspace", icon: UserRound, shared: true },
      { label: "Inbox", href: "/inbox", icon: Inbox, shared: true },
      { label: "Messages", href: "/messages", icon: MessagesSquare, shared: true },
    ],
  },
  {
    label: "Execute",
    items: [
      { label: "Actions & Decisions", href: "/action-centre", icon: Target },
      { label: "Commitments", href: "/commitments", icon: CheckCheck, shared: true },
      { label: "Requests and approvals", href: "/approvals", icon: ClipboardCheck, shared: true },
      { label: "Meetings", href: "/meetings", icon: CalendarDays, shared: true },
      { label: "Updates", href: "/updates", icon: ClipboardList, shared: true },
      { label: "Issues", href: "/issues", icon: Flag, shared: true },
      { label: "Trackers", href: "/trackers", icon: Table2, shared: true },
    ],
  },
  {
    label: "Business",
    items: [
      { label: "Strategy", href: "/strategy", icon: Compass, shared: true },
      { label: "Departments", href: "/departments", icon: Network, shared: true },
      { label: "Projects", href: "/projects", icon: Workflow },
      { label: "Commercial", href: "/commercial", icon: Building2 },
      { label: "Finance", href: "/finance", icon: CircleDollarSign },
      { label: "Operations", href: "/operations", icon: BarChart3 },
      { label: "KPIs and scorecards", href: "/kpis", icon: Gauge, shared: true },
      { label: "Forecasts and scenarios", href: "/forecasts", icon: LineChart, shared: true },
      { label: "Contracts", href: "/contracts", icon: FileSignature, shared: true },
      { label: "Client reports", href: "/client-reports", icon: FileText, shared: true },
      { label: "Knowledge", href: "/knowledge", icon: BookOpen, shared: true },
    ],
  },
  {
    label: "Workspace",
    items: [
      { label: "Data & Imports", href: "/data-sources", icon: Database },
      { label: "Connections", href: "/connections", icon: Cable, capabilities: ["data.import"] },
      { label: "Administration", href: "/administration", icon: ShieldCheck, capabilities: ["members.manage", "tenant.manage", "roles.manage", "audit.read"] },
      { label: "Settings", href: "/settings", icon: Cog },
    ],
  },
];

export const navItems = navGroups.flatMap((group) => group.items);

/** `permissions` is undefined in browser mode. */
export const isVisible = (item: NavItem, permissions: PermissionSet | undefined) =>
  (!item.shared || permissions !== undefined) &&
  (!item.capabilities || item.capabilities.some((c) => permissions && can(permissions, c)));

export const pageTitles: Record<string, string> = Object.fromEntries(navItems.map((item) => [item.href, item.label]));
