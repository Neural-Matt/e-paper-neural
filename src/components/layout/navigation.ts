import {
  BarChart3,
  Briefcase,
  Building2,
  CircleDollarSign,
  Cog,
  Database,
  Home,
  MessageSquare,
  Target,
  Workflow,
} from "lucide-react";

export const navItems = [
  { label: "Executive Home", href: "/", icon: Home },
  { label: "Daily Brief", href: "/daily-brief", icon: Briefcase },
  { label: "Ask Titan", href: "/ask-titan", icon: MessageSquare },
  { label: "Action Centre", href: "/action-centre", icon: Target },
  { label: "Projects", href: "/projects", icon: Workflow },
  { label: "Commercial", href: "/commercial", icon: Building2 },
  { label: "Finance", href: "/finance", icon: CircleDollarSign },
  { label: "Operations", href: "/operations", icon: BarChart3 },
  { label: "Data Sources", href: "/data-sources", icon: Database },
  { label: "Settings", href: "/settings", icon: Cog },
];

export const pageTitles: Record<string, string> = {
  "/": "Executive Home",
  "/daily-brief": "Daily Brief",
  "/ask-titan": "Ask Titan",
  "/action-centre": "Action Centre",
  "/projects": "Projects",
  "/commercial": "Commercial",
  "/finance": "Finance",
  "/operations": "Operations",
  "/data-sources": "Data Sources",
  "/settings": "Settings",
};
