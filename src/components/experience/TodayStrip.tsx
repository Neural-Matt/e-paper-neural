"use client";

import Link from "next/link";
import { AlertOctagon, Clock3, Gavel, Radar } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";
import { useReminders } from "@/state/reminders";

/** Four answers to "what needs me today?", each one click from the list behind it. */
export function TodayStrip() {
  const { storyPack, rankedSignals, reviewedSignalIds, settings } = useDemoStore();
  const { overdue, dueSoon } = useReminders();
  const newRisks = rankedSignals.filter((s) => (s.severity === "Critical" || s.severity === "High") && !reviewedSignalIds.includes(s.id)).length;
  const days = settings.notifications.dueSoonDays;

  const tiles = [
    {
      label: "Overdue",
      value: overdue.length,
      hint: overdue.length ? `Oldest: ${overdue[0].title}` : "Nothing late",
      href: "/action-centre?status=Stuck",
      icon: AlertOctagon,
      tone: overdue.length ? "critical" : "good",
    },
    {
      label: `Due in ${days} ${days === 1 ? "day" : "days"}`,
      value: dueSoon.length,
      hint: dueSoon.length ? `Next: ${dueSoon[0].title}` : "Clear runway",
      href: "/action-centre?status=This+week",
      icon: Clock3,
      tone: dueSoon.length ? "warn" : "good",
    },
    {
      label: "Decisions waiting",
      value: storyPack.decisionsRequired.length,
      hint: storyPack.decisionsRequired[0]?.title ?? "No decisions pending",
      href: "/action-centre?tab=decisions",
      icon: Gavel,
      tone: storyPack.decisionsRequired.length ? "ai" : "good",
    },
    {
      label: "New risks",
      value: newRisks,
      hint: newRisks ? "Critical or high, not yet reviewed" : "All reviewed",
      href: "/#priorities-list",
      icon: Radar,
      tone: newRisks ? "warn" : "good",
    },
  ] as const;

  const toneCls = {
    critical: "bg-[var(--critical-soft)] text-[var(--critical-ink)]",
    warn: "bg-[var(--warn-soft)] text-[var(--warn-ink)]",
    ai: "bg-[var(--accent-soft)] text-[var(--accent-ink)]",
    good: "bg-[var(--good-soft)] text-[var(--good-ink)]",
  } as const;

  return (
    <section id="today" className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Today at a glance">
      {tiles.map((t) => (
        <Link key={t.label} href={t.href} className="card card-pad group flex items-start gap-3 transition hover:-translate-y-0.5 hover:shadow-md">
          <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", toneCls[t.tone])}>
            <t.icon className="h-5 w-5" />
          </span>
          <span className="min-w-0">
            <span className="block text-xs font-medium text-[var(--ink-3)]">{t.label}</span>
            <span className="block text-2xl font-semibold tabular-nums leading-tight text-[var(--ink-1)]">{t.value}</span>
            <span className="block truncate text-xs text-[var(--ink-3)] group-hover:text-[var(--ink-2)]">{t.hint}</span>
          </span>
        </Link>
      ))}
    </section>
  );
}
