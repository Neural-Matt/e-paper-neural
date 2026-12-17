import {
  BarChart3,
  Building2,
  CircleDollarSign,
  Cog,
  Database,
  LayoutDashboard,
  MessageSquareText,
  Newspaper,
  Target,
  Workflow,
} from "lucide-react";

export const navGroups = [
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
      { label: "Settings", href: "/settings", icon: Cog },
    ],
  },
];

export const navItems = navGroups.flatMap((group) => group.items);

export const pageTitles: Record<string, string> = Object.fromEntries(navItems.map((item) => [item.href, item.label]));
