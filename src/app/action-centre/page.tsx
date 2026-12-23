"use client";

import { Suspense, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, CalendarPlus, Download, ListPlus, Loader2, Mail, CornerDownLeft, Search, Sparkles } from "lucide-react";
import { CalendarButton } from "@/components/experience/CalendarButton";
import { useNudge } from "@/components/experience/Commitments";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { downloadText } from "@/lib/csv";
import { eventDraft, toIcs } from "@/lib/calendar";
import { workItems, WorkItem } from "@/lib/reminders";
import { useCalendar } from "@/state/calendar";
import { useReminders } from "@/state/reminders";
import { RecordEditor, EditorTarget } from "@/components/data/RecordEditor";
import { RecordTable } from "@/components/data/RecordTable";
import { DecisionsPanel } from "@/components/experience/DecisionsPanel";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusChip } from "@/components/ui/SignalBits";
import { useExport } from "@/components/data/use-export";
import { useToast } from "@/components/ui/Toast";
import { ActionItem } from "@/data/types";
import { isPastDate, daysFromNow } from "@/lib/date";
import { parseCapture, people } from "@/lib/quick-capture";
import { cn } from "@/lib/utils";
import { useDemoStore } from "@/state/demo-store";

const cycle: Record<ActionItem["status"], ActionItem["status"]> = {
  Open: "In Progress",
  "In Progress": "Blocked",
  Blocked: "Open",
  Overdue: "In Progress",
  Completed: "Open",
};

const views = ["Open", "Mine", "Stuck", "This week", "Completed", "All"] as const;
type View = (typeof views)[number];

export default function ActionCentrePage() {
  return (
    <Suspense fallback={null}>
      <ActionCentreContent />
    </Suspense>
  );
}

function effectiveStatus(a: ActionItem): ActionItem["status"] {
  if (a.status === "Completed" || a.status === "Blocked") return a.status;
  if (isPastDate(a.dueDate)) return "Overdue";
  // A stored "Overdue" whose date has been moved out is simply open again.
  return a.status === "Overdue" ? "Open" : a.status;
}

function relativeDue(date: string) {
  const days = Math.round((new Date(`${date}T00:00:00`).getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  if (days < 0) return `${-days}d late`;
  if (days < 7) return new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "short" });
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function ActionCentreContent() {
  const { pushToast } = useToast();
  const exporter = useExport();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data, actions, settings, storyPack, createAction, updateAction, removeRecord } = useDemoStore();
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const calendar = useCalendar();
  const reminders = useReminders();
  const nudge = useNudge();
  const itemsByKey = useMemo(() => new Map(workItems(data).map((w) => [w.key, w])), [data]);
  const itemFor = (a: ActionItem): WorkItem | undefined => itemsByKey.get(`actions:${a.id}`);

  const tab = searchParams.get("tab") === "decisions" ? "decisions" : "actions";
  const statusParam = searchParams.get("status");
  const view: View = (views as readonly string[]).includes(statusParam ?? "") ? (statusParam as View) : "Open";
  const search = searchParams.get("search") ?? "";
  const owner = searchParams.get("owner") ?? "";

  const setParam = (key: string, value?: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    const q = params.toString();
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
  };

  const preview = draft.trim().length > 2 ? parseCapture(draft, data, settings.userName) : null;

  const counts = useMemo(() => {
    const weekEnd = daysFromNow(7);
    const match = (a: ActionItem, v: View) => {
      const s = effectiveStatus(a);
      switch (v) {
        case "Open":
          return s !== "Completed";
        case "Mine":
          return s !== "Completed" && a.owner === settings.userName;
        case "Stuck":
          return s === "Overdue" || s === "Blocked";
        case "This week":
          return s !== "Completed" && a.dueDate <= weekEnd;
        case "Completed":
          return s === "Completed";
        default:
          return true;
      }
    };
    return { match, count: Object.fromEntries(views.map((v) => [v, actions.filter((a) => match(a, v)).length])) as Record<View, number> };
  }, [actions, settings.userName]);

  const filtered = actions
    .filter((a) => counts.match(a, view))
    .filter((a) => !search || `${a.title} ${a.story} ${a.comment}`.toLowerCase().includes(search.toLowerCase()))
    .filter((a) => !owner || a.owner === owner)
    .sort((a, b) => (effectiveStatus(a) === "Completed" ? 1 : 0) - (effectiveStatus(b) === "Completed" ? 1 : 0) || a.dueDate.localeCompare(b.dueDate));

  const addFromDraft = () => {
    if (!preview || preview.kind === "question" || preview.kind === "metric") return;
    const owner = preview.owner ?? settings.userName;
    const directory = people(data, settings.userName);
    const a = createAction({
      title: preview.title,
      owner,
      department: preview.department ?? directory.get(owner) ?? "Executive Office",
      dueDate: preview.dueDate ?? daysFromNow(7),
      priority: preview.priority,
      story: "Quick capture",
      status: "Open",
      impact: "",
      comment: "",
    });
    setDraft("");
    pushToast(`Added for ${owner}`, { action: { label: "Undo", onClick: () => removeRecord("actions", a.id) } });
  };

  const toggleComplete = (a: ActionItem) => {
    const done = a.status === "Completed";
    updateAction(a.id, { status: done ? "Open" : "Completed" });
    if (!done) pushToast("Marked complete", { action: { label: "Undo", onClick: () => updateAction(a.id, { status: a.status }) } });
  };

  const ownersInUse = Array.from(new Set(actions.map((a) => a.owner))).sort();

  const groups = useMemo(() => {
    const today = daysFromNow(0);
    const week = daysFromNow(7);
    const buckets: Array<{ key: string; label: string; tone: string; items: ActionItem[] }> = [
      { key: "late", label: "Overdue", tone: "text-[var(--critical-ink)]", items: [] },
      { key: "today", label: "Due today", tone: "text-[var(--warn-ink)]", items: [] },
      { key: "week", label: "Next 7 days", tone: "text-[var(--ink-2)]", items: [] },
      { key: "later", label: "Later", tone: "text-[var(--ink-3)]", items: [] },
      { key: "done", label: "Completed", tone: "text-[var(--good-ink)]", items: [] },
    ];
    for (const a of filtered) {
      const due = a.dueDate.slice(0, 10);
      const idx = a.status === "Completed" ? 4 : due < today ? 0 : due === today ? 1 : due <= week ? 2 : 3;
      buckets[idx].items.push(a);
    }
    return buckets.filter((b) => b.items.length);
  }, [filtered]);

  const openItems = filtered.map(itemFor).filter((w): w is WorkItem => !!w && !w.done);
  const unsyncedOpen = calendar.provider ? openItems.filter((w) => !calendar.isSynced(w)) : [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Actions & decisions"
        description="Every commitment, grouped by when it is due. Type to add · tick to close · click a status to change it · click a row to edit."
        actions={
          <div className="seg">
            <button data-active={tab === "actions"} onClick={() => setParam("tab")}>
              Actions
            </button>
            <button data-active={tab === "decisions"} onClick={() => setParam("tab", "decisions")}>
              Decisions {storyPack.decisionsRequired.length ? `(${storyPack.decisionsRequired.length})` : ""}
            </button>
          </div>
        }
      />

      {tab === "decisions" ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,26rem)_1fr]">
          <DecisionsPanel decisions={storyPack.decisionsRequired} />
          <RecordTable collection="decisions" title="Decision log" description="Full history including approved, deferred and delegated decisions" />
        </div>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addFromDraft();
            }}
            className="card ai-glow p-3"
          >
            <div className="flex items-center gap-3">
              <ListPlus className="ml-1 h-5 w-5 text-[var(--accent)]" />
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder='Add an action in plain English, e.g. "Ruth to rebaseline ExpoDial plan by Thursday, high"'
                aria-label="New action"
                className="w-full bg-transparent py-1.5 text-[15px] outline-none placeholder:text-[var(--ink-3)]"
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={!preview || preview.kind === "question" || preview.kind === "metric"}>
                Add <CornerDownLeft className="h-3.5 w-3.5" />
              </button>
            </div>
            {preview ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-9">
                <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                {preview.kind === "question" || preview.kind === "metric" ? (
                  <span className="text-xs text-[var(--ink-3)]">That looks like a {preview.kind === "metric" ? "metric update" : "question"}. Use Ctrl+K for it.</span>
                ) : (
                  <>
                    <span className="chip chip-ai">{preview.title}</span>
                    {preview.understood.slice(1).map((u) => (
                      <span key={u} className="chip">
                        {u}
                      </span>
                    ))}
                  </>
                )}
              </div>
            ) : null}
          </form>

          <div className="flex flex-wrap items-center gap-2">
            {views.map((v) => (
              <button
                key={v}
                onClick={() => setParam("status", v === "Open" ? undefined : v)}
                className={cn("chip px-3 py-1 text-xs", view === v ? "bg-[var(--ink-1)] text-white" : "hover:bg-[#e2e5ea]")}
              >
                {v} <span className={cn("tabular-nums", view === v ? "text-slate-300" : "text-[var(--ink-3)]")}>{counts.count[v]}</span>
              </button>
            ))}
            <div className="ml-auto flex items-center gap-2">
              <select aria-label="Owner filter" className="input w-auto py-1.5 text-xs" value={owner} onChange={(e) => setParam("owner", e.target.value || undefined)}>
                <option value="">Everyone</option>
                {ownersInUse.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
              <Menu
                width="w-72"
                trigger={({ toggle }) => (
                  <button className="btn btn-sm" onClick={toggle}>
                    {calendar.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarDays className="h-3.5 w-3.5" />} Calendar
                  </button>
                )}
              >
                {(close) => (
                  <>
                    {calendar.provider ? (
                      <MenuItem
                        icon={<CalendarPlus className="h-4 w-4" />}
                        hint={unsyncedOpen.length ? `Creates events and invites each owner` : "Everything in this list is already in your calendar"}
                        disabled={!unsyncedOpen.length || calendar.busy}
                        onClick={async () => {
                          close();
                          const r = await calendar.syncItems(unsyncedOpen);
                          pushToast(r.failed ? `${r.ok} synced, ${r.failed} failed: ${calendar.lastError ?? ""}` : `${r.ok} items added to your calendar`, { tone: r.failed ? "error" : "success" });
                        }}
                      >
                        Sync {unsyncedOpen.length} open {unsyncedOpen.length === 1 ? "item" : "items"} to calendar
                      </MenuItem>
                    ) : (
                      <MenuItem icon={<CalendarPlus className="h-4 w-4" />} hint="Google Calendar or Outlook, one-time setup" onClick={() => { close(); router.push("/settings#calendar"); }}>
                        Connect a calendar
                      </MenuItem>
                    )}
                    <MenuItem
                      icon={<Download className="h-4 w-4" />}
                      hint="Import into any calendar app"
                      disabled={!openItems.length || !exporter.allowed}
                      onClick={() => {
                        close();
                        const origin = window.location.origin;
                        void exporter.run({ name: "Actions calendar", rows: openItems.length }, () => downloadText("titan-actions.ics", toIcs(openItems.map((w) => ({ uid: w.key, draft: eventDraft(w, reminders.ownerEmail(w.owner), origin) }))), "text/calendar"));
                      }}
                    >
                      Download {openItems.length} as .ics
                    </MenuItem>
                    <MenuItem
                      icon={<Mail className="h-4 w-4" />}
                      hint={reminders.emailConfigured ? "Emails each owner their overdue and due-soon items" : "Opens a pre-written email in your mail app"}
                      onClick={async () => {
                        close();
                        const r = await reminders.sendDigest(owner ? [owner] : undefined);
                        if (r.viaMailApp) return;
                        pushToast(
                          r.error ? `Reminders: ${r.error}` : `Reminders sent to ${r.sent} ${r.sent === 1 ? "person" : "people"}${r.missingEmail.length ? `; no email for ${r.missingEmail.join(", ")}` : ""}`,
                          { tone: r.error || r.missingEmail.length ? "error" : "success" },
                        );
                      }}
                    >
                      Send reminders{owner ? ` to ${owner.split(" ")[0]}` : " to owners"}
                    </MenuItem>
                  </>
                )}
              </Menu>
              <label className="flex items-center gap-2 rounded-lg border border-[var(--line-strong)] bg-white px-2.5 py-1.5">
                <Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />
                <input value={search} onChange={(e) => setParam("search", e.target.value || undefined)} placeholder="Search" aria-label="Search actions" className="w-28 bg-transparent text-xs outline-none" />
              </label>
            </div>
          </div>

          <section className="space-y-4">
            {groups.map((group) => (
              <div key={group.key} className="card overflow-hidden">
                <div className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--surface-2)] px-4 py-2">
                  <h3 className={cn("text-xs font-semibold uppercase tracking-wide", group.tone)}>
                    {group.label} <span className="ml-1 tabular-nums text-[var(--ink-3)]">{group.items.length}</span>
                  </h3>
                  {group.key === "late" ? <span className="text-xs text-[var(--ink-3)]">Envelope = remind the owner</span> : null}
                </div>
                <ul>
                  {group.items.map((a) => {
                    const status = effectiveStatus(a);
                    const done = status === "Completed";
                    const late = status === "Overdue";
                    const item = itemFor(a);
                    return (
                      <li key={a.id} className="group flex items-center gap-3 border-b border-[var(--line)] px-4 py-2.5 last:border-0 row-hover">
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={() => toggleComplete(a)}
                          aria-label={done ? `Reopen ${a.title}` : `Complete ${a.title}`}
                          title={done ? "Reopen" : "Mark as done"}
                          className="h-4 w-4 shrink-0 cursor-pointer rounded accent-[var(--good)]"
                        />
                        <button className="min-w-0 flex-1 text-left" onClick={() => setEditing({ collection: "actions", record: a as never })} title="Click to edit">
                          <p className={cn("truncate text-sm font-medium", done ? "text-[var(--ink-3)] line-through" : "text-[var(--ink-1)]")}>{a.title}</p>
                          <p className="truncate text-xs text-[var(--ink-3)]">
                            {a.owner} · {a.department}
                            {a.comment ? ` · ${a.comment}` : ""}
                          </p>
                        </button>
                        {a.priority === "Critical" || a.priority === "High" ? <span className={cn("chip hidden sm:inline-flex", a.priority === "Critical" ? "chip-critical" : "chip-warn")}>{a.priority}</span> : null}
                        <span className={cn("hidden w-20 text-right text-xs tabular-nums sm:block", late ? "font-medium text-[var(--critical-ink)]" : "text-[var(--ink-3)]")}>{relativeDue(a.dueDate)}</span>
                        <div className="w-24 text-right">
                          <StatusChip status={status} title="Click to change status" onClick={() => updateAction(a.id, { status: cycle[status] })} />
                        </div>
                        {item && !done ? (
                          <div className="flex shrink-0 items-center">
                            <button type="button" className="btn btn-ghost btn-sm px-2" title={`Remind ${a.owner}`} aria-label={`Remind ${a.owner}`} onClick={() => void nudge(item)}>
                              <Mail className="h-3.5 w-3.5" />
                            </button>
                            <CalendarButton item={item} />
                          </div>
                        ) : (
                          <span className="w-[4.5rem] shrink-0" />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {filtered.length === 0 ? <div className="card px-4 py-10 text-center text-sm text-[var(--ink-3)]">Nothing here. Add an action above or try another filter.</div> : null}
          </section>
        </>
      )}

      <RecordEditor target={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
