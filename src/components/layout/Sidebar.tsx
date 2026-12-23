"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen, Sparkles, X } from "lucide-react";
import { isVisible, navGroups } from "@/components/layout/navigation";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";
import { useAi } from "@/state/use-ai";
import { useReminders } from "@/state/reminders";

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: (value: boolean) => void;
  mobileOpen: boolean;
  setMobileOpen: (value: boolean) => void;
}

function NavList({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { shared, storyPack, reviewedSignalIds } = useDemoStore();
  const { count: needsClosing } = useReminders();
  const openActions = needsClosing;
  const unreviewed = storyPack.topFiveStories.filter((s) => !reviewedSignalIds.includes(s.id)).length;
  const badges: Record<string, number> = { "/action-centre": openActions, "/": unreviewed };

  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {navGroups.map((group) => (
        <div key={group.label}>
          {!collapsed ? <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">{group.label}</p> : null}
          <div className="space-y-0.5">
            {group.items.filter((item) => isVisible(item, shared?.member.permissions)).map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              const badge = badges[item.href];
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  title={collapsed ? item.label : undefined}
                  className={cn(
                    "group flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium",
                    active ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5 hover:text-slate-100",
                  )}
                >
                  <Icon className={cn("h-4 w-4 shrink-0", active ? "text-indigo-300" : "")} />
                  {!collapsed ? <span className="flex-1">{item.label}</span> : null}
                  {!collapsed && badge ? (
                    <span
                      title={item.href === "/action-centre" ? "Overdue or due soon" : "New risks to review"}
                      className={cn("rounded-full px-1.5 text-[10px] font-semibold", item.href === "/action-centre" ? "bg-[var(--critical)] text-white" : "bg-white/10 text-slate-200")}
                    >
                      {badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function AiStatus({ collapsed }: { collapsed: boolean }) {
  const ai = useAi();
  if (collapsed) {
    return (
      <div className="flex justify-center pb-4" title={ai.label}>
        <span className={cn("h-2 w-2 rounded-full", ai.enabled ? "bg-emerald-400" : "bg-slate-500")} />
      </div>
    );
  }
  return (
    <Link href="/settings#ai" className="mx-3 mb-4 block rounded-xl border border-white/10 bg-white/5 p-3 hover:bg-white/10">
      <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
        <Sparkles className="h-3.5 w-3.5 text-indigo-300" />
        {ai.enabled ? "AI connected" : "Local intelligence"}
        <span className={cn("ml-auto h-2 w-2 rounded-full", ai.enabled ? "bg-emerald-400" : "bg-slate-500")} />
      </div>
      <p className="mt-1 truncate text-[11px] text-slate-400">{ai.enabled ? ai.label : "Connect DeepSeek, Ollama or any model"}</p>
    </Link>
  );
}

function Brand({ collapsed }: { collapsed: boolean }) {
  const { data } = useDemoStore();
  return (
    <div className={cn("flex items-center gap-2.5", collapsed && "justify-center")}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-sky-500 text-sm font-bold text-white">T</span>
      {!collapsed ? (
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white">Titan Brief</p>
          <p className="truncate text-[11px] text-slate-400">{data.organisationName}</p>
        </div>
      ) : null}
    </div>
  );
}

export function Sidebar({ collapsed, setCollapsed, mobileOpen, setMobileOpen }: SidebarProps) {
  return (
    <>
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col bg-[var(--sidebar)] md:flex",
          collapsed ? "md:w-[68px]" : "md:w-60",
        )}
      >
        <div className={cn("flex items-center justify-between px-4 py-4", collapsed && "flex-col gap-3 px-2")}>
          <Brand collapsed={collapsed} />
          <button
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed(!collapsed)}
            className="rounded-md p-1.5 text-slate-500 hover:bg-white/10 hover:text-slate-200"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>
        <NavList collapsed={collapsed} />
        <AiStatus collapsed={collapsed} />
      </aside>

      <div
        className={cn("fixed inset-0 z-40 bg-slate-900/50 transition md:hidden", mobileOpen ? "opacity-100" : "pointer-events-none opacity-0")}
        onClick={() => setMobileOpen(false)}
      />
      <aside
        className={cn(
          "fixed left-0 top-0 z-50 flex h-screen w-64 flex-col bg-[var(--sidebar)] transition-transform md:hidden",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between px-4 py-4">
          <Brand collapsed={false} />
          <button aria-label="Close navigation" onClick={() => setMobileOpen(false)} className="rounded-md p-1.5 text-slate-400 hover:bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>
        <NavList collapsed={false} onNavigate={() => setMobileOpen(false)} />
        <AiStatus collapsed={false} />
      </aside>
    </>
  );
}
