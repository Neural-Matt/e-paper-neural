"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { navItems } from "@/components/layout/navigation";
import { cn } from "@/lib/utils";
import { useUiPreferences } from "@/state/ui-preferences";

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: (value: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (value: boolean) => void;
}

export function Sidebar({ collapsed, setCollapsed, mobileOpen, setMobileOpen }: SidebarProps) {
  const pathname = usePathname();
  const { presentationMode } = useUiPreferences();
  const visibleItems = presentationMode
    ? navItems.filter((item) => ["/", "/daily-brief", "/ask-titan", "/action-centre", "/data-sources"].includes(item.href))
    : navItems;

  return (
    <>
      <aside
        className={cn(
          "hidden h-screen border-r border-slate-800 bg-[#0f1727] text-slate-100 md:flex md:flex-col",
          collapsed ? "md:w-20" : "md:w-72",
        )}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-4">
          <div className={cn("min-w-0", collapsed && "hidden")}>
            <p className="font-serif text-xl text-[#f6f2e7]">Titan Brief</p>
            <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Executive Intelligence</p>
            <p className="mt-1 text-[10px] uppercase tracking-[0.14em] text-slate-500">Demonstration data</p>
          </div>
          <button
            aria-label="Collapse sidebar"
            onClick={() => setCollapsed(!collapsed)}
            className="rounded-lg border border-slate-700 p-2 text-slate-200 hover:bg-slate-800"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition",
                  active ? "bg-slate-100 text-slate-900" : "text-slate-300 hover:bg-slate-800 hover:text-white",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed ? <span>{item.label}</span> : null}
              </Link>
            );
          })}
        </nav>
      </aside>

      <div
        className={cn(
          "fixed inset-0 z-40 bg-slate-900/50 transition md:hidden",
          mobileOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={() => setMobileOpen(false)}
      />
      <aside
        className={cn(
          "fixed left-0 top-0 z-50 flex h-screen w-72 flex-col border-r border-slate-800 bg-[#0f1727] text-slate-100 transition-transform md:hidden",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-4">
          <div>
            <p className="font-serif text-xl">Titan Brief</p>
            <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Executive Intelligence</p>
          </div>
          <button onClick={() => setMobileOpen(false)} className="rounded-lg border border-slate-700 p-2">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition",
                  active ? "bg-slate-100 text-slate-900" : "text-slate-300 hover:bg-slate-800 hover:text-white",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
