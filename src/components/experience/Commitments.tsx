"use client";

import Link from "next/link";
import { AlarmClock, BellRing, Check, Mail } from "lucide-react";
import { CalendarButton } from "@/components/experience/CalendarButton";
import { useToast } from "@/components/ui/Toast";
import { TaskItem } from "@/data/types";
import { dueLabel, WorkItem } from "@/lib/reminders";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";
import { useReminders } from "@/state/reminders";

/** Complete an action or a task, with Undo. */
export function useCompleteItem() {
  const { updateAction, upsertRecord } = useDemoStore();
  const { pushToast } = useToast();
  return (item: WorkItem) => {
    const previous = item.record;
    if (item.collection === "actions") updateAction(item.id, { status: "Completed" });
    else upsertRecord("tasks", { ...(previous as TaskItem), status: "Completed" });
    pushToast(`Closed: ${item.title}`, {
      action: { label: "Undo", onClick: () => upsertRecord(item.collection, previous as never) },
    });
  };
}

export function useNudge() {
  const { nudge } = useReminders();
  const { pushToast } = useToast();
  return async (item: WorkItem) => {
    const result = await nudge(item);
    if (result === "sent") pushToast(`Reminder emailed to ${item.owner}`);
    else if (result === "no-email") pushToast(`No email on file for ${item.owner}. Add it in Settings → People`, { tone: "error" });
  };
}

export function ReminderRow({ item, showActions = true }: { item: WorkItem; showActions?: boolean }) {
  const complete = useCompleteItem();
  const nudge = useNudge();
  const late = item.daysLeft < 0;
  return (
    <li className="group flex items-center gap-3 border-b border-[var(--line)] px-5 py-2.5 last:border-0 row-hover">
      <button
        type="button"
        onClick={() => complete(item)}
        aria-label={`Close ${item.title}`}
        title="Mark as done"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] text-transparent hover:border-[var(--good)] hover:text-[var(--good)]"
      >
        <Check className="h-3 w-3" />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-[var(--ink-1)]">{item.title}</p>
        <p className="truncate text-xs text-[var(--ink-3)]">
          {item.owner} · <span className={cn(late ? "font-medium text-[var(--critical-ink)]" : item.daysLeft <= 1 ? "font-medium text-[var(--warn-ink)]" : "")}>{dueLabel(item.daysLeft)}</span>
          {item.collection === "tasks" ? " · task" : ""}
        </p>
      </div>
      {showActions ? (
        <div className="flex shrink-0 items-center gap-0.5">
          <button type="button" className="btn btn-ghost btn-sm px-2" title={`Remind ${item.owner}`} aria-label={`Remind ${item.owner}`} onClick={() => void nudge(item)}>
            <Mail className="h-3.5 w-3.5" />
          </button>
          <CalendarButton item={item} />
        </div>
      ) : null}
    </li>
  );
}

/** "Close these soon": overdue then due-soon commitments, with one-click close, remind and calendar. */
export function CommitmentsCard() {
  const { overdue, dueSoon } = useReminders();
  const { settings } = useDemoStore();
  const days = settings.notifications.dueSoonDays;
  const sections = [
    { key: "overdue", label: "Overdue", tone: "text-[var(--critical-ink)]", items: overdue.slice(0, 8) , total: overdue.length },
    { key: "soon", label: `Due in the next ${days} ${days === 1 ? "day" : "days"}`, tone: "text-[var(--warn-ink)]", items: dueSoon.slice(0, 8), total: dueSoon.length },
  ];

  return (
    <article id="commitments" className="card flex flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-5 py-3.5">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <AlarmClock className="h-4 w-4 text-[var(--ink-3)]" /> Commitments to close
          </h3>
          <p className="text-xs text-[var(--ink-3)]">○ close · ✉ remind owner · 📅 add to calendar</p>
        </div>
        <Link href="/settings#notifications" className="btn btn-ghost btn-sm px-2" title="Reminder settings" aria-label="Reminder settings">
          <BellRing className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div className="max-h-[26rem] flex-1 overflow-y-auto">
        {sections.map((section) => (
          <div key={section.key}>
            <p className={cn("sticky top-0 z-[1] flex justify-between border-b border-[var(--line)] bg-[var(--surface-2)] px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wide", section.tone)}>
              {section.label}
              <span className="tabular-nums text-[var(--ink-3)]">{section.total}</span>
            </p>
            <ul>
              {section.items.map((item) => (
                <ReminderRow key={item.key} item={item} />
              ))}
              {section.total === 0 ? (
                <li className="px-5 py-3 text-xs text-[var(--ink-3)]">{section.key === "overdue" ? "Nothing overdue." : "Nothing due in this window."}</li>
              ) : null}
            </ul>
          </div>
        ))}
      </div>
      <Link href="/action-centre" className="border-t border-[var(--line)] px-5 py-2.5 text-xs font-medium text-[var(--accent)] hover:bg-[var(--surface-2)]">
        Open all actions →
      </Link>
    </article>
  );
}
