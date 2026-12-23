import {
  BarChart3,
  Building2,
  CircleDollarSign,
  Cog,
  Database,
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
}

export const navGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: "Brief",
    items: [
      { label: "Command Centre", href: "/", icon: LayoutDashboard },
      { label: "Daily Brief", href: "/daily-brief", icon: Newspaper },
      { label: "Ask Titan", href: "/ask-titan", icon: MessageSquareText },
    ],
  },
  {
    label: "Execute",
    items: [{ label: "Actions & Decisions", href: "/action-centre", icon: Target }],
  },
  {
    label: "Business",
    items: [
      { label: "Projects", href: "/projects", icon: Workflow },
      { label: "Commercial", href: "/commercial", icon: Building2 },
      { label: "Finance", href: "/finance", icon: CircleDollarSign },
      { label: "Operations", href: "/operations", icon: BarChart3 },
    ],
  },
  {
    label: "Workspace",
    items: [
      { label: "Data & Imports", href: "/data-sources", icon: Database },
      { label: "Administration", href: "/administration", icon: ShieldCheck, capabilities: ["members.manage", "tenant.manage", "roles.manage", "audit.read"] },
      { label: "Settings", href: "/settings", icon: Cog },
    ],
  },
];

export const navItems = navGroups.flatMap((group) => group.items);

/** `permissions` is undefined in browser mode. */
export const isVisible = (item: NavItem, permissions: PermissionSet | undefined) =>
  !item.capabilities || item.capabilities.some((c) => permissions && can(permissions, c));

export const pageTitles: Record<string, string> = Object.fromEntries(navItems.map((item) => [item.href, item.label]));
