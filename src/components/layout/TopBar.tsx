"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bell, Command, Flag, Menu, Plus, Presentation, Sparkles } from "lucide-react";
import { RaiseIssueDrawer } from "@/components/issues/RaiseIssue";
import { ReminderRow } from "@/components/experience/Commitments";
import { useReminders } from "@/state/reminders";
import { usePathname } from "next/navigation";
import { pageTitles } from "@/components/layout/navigation";
import { SeverityDot } from "@/components/ui/SignalBits";
import { InboxList, useInbox } from "@/components/layout/Inbox";
import { useDemoStore } from "@/state/demo-store";
import { useUiPreferences } from "@/state/ui-preferences";
import { cn } from "@/lib/utils";

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const pathname = usePathname();
  const { shared, rankedSignals, reviewedSignalIds, settings, markSignalsReviewed } = useDemoStore();
  const [raising, setRaising] = useState(false);
  const mayRaise = shared !== null && (shared.member.permissions.resources.issues?.write ?? "none") !== "none";
  const { presentationMode, setPresentationMode, startGuidedDemo, openPalette } = useUiPreferences();
  const [bellOpen, setBellOpen] = useState(false);
  const reminders = useReminders();
  const [bellTab, setBellTab] = useState<"tasks" | "risks" | "inbox">("tasks");
  const inbox = useInbox();
  const bellRef = useRef<HTMLDivElement>(null);

  const alerts = rankedSignals.filter((s) => (s.severity === "Critical" || s.severity === "High") && !reviewedSignalIds.includes(s.id)).slice(0, 8);

  useEffect(() => {
    if (!bellOpen) return;
    const onClick = (event: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(event.target as Node)) setBellOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [bellOpen]);

  return (
    <>
    <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--background)]/90 backdrop-blur">
      <div className="flex items-center gap-3 px-4 py-2.5 md:px-6">
        <button className="btn btn-ghost p-2 md:hidden" aria-label="Open navigation" onClick={onOpenMenu}>
          <Menu className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-[15px] font-semibold text-[var(--ink-1)]">{pageTitles[pathname] ?? "Titan Brief"}</h1>
          <p className="hidden text-xs text-[var(--ink-3)] sm:block">
            {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
          </p>
        </div>

        <button
          onClick={() => openPalette()}
          className="no-print mx-auto flex w-full min-w-0 max-w-md items-center gap-2 rounded-xl border border-[var(--line-strong)] bg-white px-3 py-2 text-left text-sm text-[var(--ink-3)] shadow-sm hover:border-[var(--accent)]"
        >
          <Sparkles className="h-4 w-4 text-[var(--accent)]" />
          <span className="flex-1 truncate">Ask, capture an action, or search...</span>
          <kbd className="hidden items-center gap-0.5 rounded-md border border-[var(--line)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[10px] font-medium sm:inline-flex">
            <Command className="h-3 w-3" />K
          </kbd>
        </button>

        <div className="no-print flex items-center gap-1">
          <button className="btn btn-primary btn-sm mr-1 hidden sm:inline-flex" onClick={() => openPalette()} title="Add an action, decision or metric update (Ctrl+K)">
            <Plus className="h-3.5 w-3.5" /> New
          </button>
          {mayRaise ? (
            <button type="button" aria-label="Raise an issue" title="Raise an issue" className="btn btn-ghost p-2" onClick={() => setRaising(true)}>
              <Flag className="h-4 w-4" aria-hidden />
              <span className="hidden text-xs lg:inline">Raise an issue</span>
            </button>
          ) : null}
          <div className="relative" ref={bellRef}>
            <button aria-label="Alerts" className="btn btn-ghost relative p-2" onClick={() => setBellOpen((v) => !v)}>
              <Bell className="h-4 w-4" />
              {alerts.length + reminders.count + inbox.unread ? (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--critical)] px-1 text-[9px] font-bold text-white">
                  {alerts.length + reminders.count + inbox.unread}
                </span>
              ) : null}
            </button>
            {bellOpen ? (
              <div className="rise fixed inset-x-2 top-14 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-[22rem] overflow-hidden rounded-xl border border-[var(--line)] bg-white shadow-xl">
                <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-2">
                  <p className="text-sm font-semibold">Needs your attention</p>
                  <div className="seg">
                    <button data-active={bellTab === "tasks"} onClick={() => setBellTab("tasks")}>
                      Due {reminders.count}
                    </button>
                    <button data-active={bellTab === "risks"} onClick={() => setBellTab("risks")}>
                      Risks {alerts.length}
                    </button>
                    {inbox.enabled ? (
                      <button data-active={bellTab === "inbox"} onClick={() => setBellTab("inbox")}>
                        Inbox {inbox.unread}
                      </button>
                    ) : null}
                  </div>
                </div>
                {bellTab === "inbox" ? (
                  <InboxList inbox={inbox} onNavigate={() => setBellOpen(false)} />
                ) : bellTab === "tasks" ? (
                  <>
                    <ul className="max-h-80 overflow-y-auto">
                      {[...reminders.overdue, ...reminders.dueSoon].slice(0, 10).map((item) => (
                        <ReminderRow key={item.key} item={item} showActions={false} />
                      ))}
                      {reminders.count === 0 ? <li className="p-4 text-sm text-[var(--ink-3)]">Nothing overdue or due soon.</li> : null}
                    </ul>
                    <div className="flex items-center justify-between border-t border-[var(--line)] px-3 py-2 text-xs">
                      <Link href="/action-centre?status=Stuck" onClick={() => setBellOpen(false)} className="font-medium text-[var(--accent)]">
                        Open overdue list
                      </Link>
                      <Link href="/settings#notifications" onClick={() => setBellOpen(false)} className="text-[var(--ink-3)] hover:text-[var(--ink-1)]">
                        {reminders.permission === "granted" && settings.notifications.browser ? "Desktop alerts on" : "Turn on desktop alerts"}
                      </Link>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="max-h-80 overflow-y-auto">
                      {alerts.length === 0 ? <p className="p-4 text-sm text-[var(--ink-3)]">You&apos;re all caught up.</p> : null}
                      {alerts.map((alert) => (
                        <Link
                          key={alert.id}
                          href={`/?story=${alert.id}`}
                          onClick={() => setBellOpen(false)}
                          className="flex gap-2 border-b border-[var(--line)] px-3 py-2.5 last:border-0 hover:bg-[var(--surface-2)]"
                        >
                          <SeverityDot severity={alert.severity} className="mt-1.5" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-[var(--ink-1)]">{alert.title}</p>
                            <p className="text-xs text-[var(--ink-3)]">{alert.owner} · {alert.category}</p>
                          </div>
                        </Link>
                      ))}
                    </div>
                    {alerts.length ? (
                      <button className="w-full border-t border-[var(--line)] px-3 py-2 text-left text-xs font-medium text-[var(--accent)]" onClick={() => markSignalsReviewed(alerts.map((a) => a.id))}>
                        Mark all seen
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}
          </div>
          <button
            aria-label="Toggle presentation mode"
            title="Presentation mode"
            // On a phone it makes way for "Raise an issue", unless it is on and needs turning off.
            className={cn("btn btn-ghost p-2", mayRaise && !presentationMode && "hidden sm:inline-flex", presentationMode && "bg-[var(--ink-1)] text-white hover:bg-[var(--ink-1)]")}
            onClick={() => setPresentationMode(!presentationMode)}
          >
            <Presentation className="h-4 w-4" />
          </button>
          <button aria-label="Take the tour" title="Take the tour" className="btn btn-ghost hidden p-2 lg:inline-flex" onClick={startGuidedDemo}>
            <span className="text-xs">Tour</span>
          </button>
          <Link href="/settings" className="ml-1 hidden items-center gap-2 rounded-xl px-2 py-1 hover:bg-[#eceef2] md:flex">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--ink-1)] text-xs font-semibold text-white">{initials(settings.userName)}</span>
            <span className="hidden leading-tight xl:block">
              <span className="block text-[13px] font-semibold text-[var(--ink-1)]">{settings.userName}</span>
              <span className="block text-[11px] text-[var(--ink-3)]">{settings.userRole}</span>
            </span>
          </Link>
        </div>
      </div>
    </header>
    {/* Outside the header: its blur would otherwise trap the panel inside it. */}
    <RaiseIssueDrawer open={raising} onClose={() => setRaising(false)} />
    </>
  );
}
