"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { Field } from "@/components/account/AccountShell";
import { formatWhen } from "@/components/issues/shared";
import { cn } from "@/lib/utils";

export interface Notice {
  id: string; kind: string; category: string; title: string; body: string; link: string | null; critical: boolean;
  read_at: string | null; acknowledged_at: string | null; archived_at: string | null; snoozed_until: string | null; created_at: string;
}
export type Action = "read" | "unread" | "acknowledge" | "archive" | "restore" | "snooze";

function morning(daysAhead: number) {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  date.setHours(8, 0, 0, 0);
  return date;
}

const choices: Array<{ id: string; label: string; when: () => Date }> = [
  { id: "later", label: "Later (in 3 hours)", when: () => new Date(Date.now() + 3 * 3_600_000) },
  { id: "tomorrow", label: "Tomorrow morning (08:00)", when: () => morning(1) },
  // The coming Monday.
  { id: "week", label: "Next week (Monday 08:00)", when: () => morning((8 - new Date().getDay()) % 7 || 7) },
];

export function NotificationItem({ notice: n, snoozed, zone, busy, act }: { notice: Notice; snoozed: boolean; zone: string; busy: boolean; act: (action: Action, until?: string) => void }) {
  const [snoozing, setSnoozing] = useState(false);
  const [custom, setCustom] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const archived = Boolean(n.archived_at);

  const snooze = (when: Date) => {
    setSnoozing(false);
    setProblem(null);
    act("snooze", when.toISOString());
  };
  const chooseTime = (event: FormEvent) => {
    event.preventDefault();
    const when = new Date(custom);
    if (!(when.getTime() > Date.now())) return setProblem("Choose a time in the future.");
    snooze(when);
  };
  const button = (label: string, action: Action) => (
    <button type="button" className="btn btn-sm" aria-label={`${label}: ${n.title}`} disabled={busy} onClick={() => act(action)}>{label}</button>
  );

  return (
    <li className="space-y-2 border-t border-[var(--line)] px-4 py-3 first:border-t-0 [overflow-wrap:anywhere]">
      <div>
        <p className={cn("text-sm", !n.read_at && "font-semibold")}>
          {!n.read_at ? <span className="chip chip-ai mr-2">Unread</span> : null}
          {n.critical ? <span className="chip chip-critical mr-2">Critical</span> : null}
          {n.title}
        </p>
        {n.body ? <p className="whitespace-pre-line text-sm text-[var(--ink-2)]">{n.body}</p> : null}
        <p className="text-xs text-[var(--ink-3)]">
          {formatWhen(n.created_at, zone)}
          {n.acknowledged_at ? " · Acknowledged" : ""}
          {snoozed ? ` · Snoozed until ${formatWhen(n.snoozed_until!, zone)}` : ""}
          {archived ? " · Archived" : ""}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {n.link ? (
          <Link href={n.link} className="btn btn-sm btn-primary" aria-label={`Open: ${n.title}`} onClick={() => { if (!n.read_at) act("read"); }}>Open</Link>
        ) : null}
        {n.read_at ? button("Mark unread", "unread") : button("Mark read", "read")}
        {!n.acknowledged_at ? button("Acknowledge", "acknowledge") : null}
        {!archived ? (
          <button type="button" className="btn btn-sm" aria-label={`Snooze: ${n.title}`} aria-expanded={snoozing} disabled={busy} onClick={() => setSnoozing(!snoozing)}>Snooze</button>
        ) : null}
        {archived || snoozed ? button("Restore", "restore") : null}
        {!archived ? button("Archive", "archive") : null}
      </div>
      {snoozing && !archived ? (
        <div className="space-y-2 rounded-lg bg-[var(--surface-2)] p-3">
          <p className="text-xs text-[var(--ink-3)]">Snoozing only hides this message. The deadline does not change.</p>
          <div className="flex flex-wrap gap-1.5">
            {choices.map((c) => (
              <button key={c.id} type="button" className="btn btn-sm" disabled={busy} onClick={() => snooze(c.when())}>{c.label}</button>
            ))}
          </div>
          <form onSubmit={chooseTime} className="flex flex-wrap items-end gap-2">
            <Field label="Or choose a time" type="datetime-local" required value={custom} onChange={(e) => setCustom(e.target.value)} />
            <button type="submit" className="btn" disabled={busy}>Snooze until then</button>
          </form>
          {problem ? <p role="alert" className="text-sm text-[var(--critical-ink)]">{problem}</p> : null}
        </div>
      ) : null}
    </li>
  );
}
