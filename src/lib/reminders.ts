import { ActionItem, DemoDataBundle, TaskItem } from "@/data/types";
import { localDate } from "@/lib/date";

/** A dated commitment from either the Actions or Tasks collection, normalised for reminders and calendar sync. */
export interface WorkItem {
  key: string;
  collection: "actions" | "tasks";
  id: string;
  title: string;
  owner: string;
  department: string;
  dueDate: string;
  status: string;
  priority: string;
  detail: string;
  done: boolean;
  /** Whole days until due: negative when overdue, 0 when due today. */
  daysLeft: number;
  record: ActionItem | TaskItem;
}

export interface ReminderSummary {
  overdue: WorkItem[];
  dueSoon: WorkItem[];
  /** Everything with a due date that is still open. */
  open: WorkItem[];
}

function dayDiff(date: string): number {
  const due = new Date(`${date.slice(0, 10)}T00:00:00`).getTime();
  const today = new Date(`${localDate()}T00:00:00`).getTime();
  return Math.round((due - today) / 86400000);
}

export function workItems(data: DemoDataBundle): WorkItem[] {
  const fromActions = data.actions
    .filter((a) => a.dueDate)
    .map<WorkItem>((a) => ({
      key: `actions:${a.id}`,
      collection: "actions",
      id: a.id,
      title: a.title,
      owner: a.owner,
      department: a.department,
      dueDate: a.dueDate.slice(0, 10),
      status: a.status,
      priority: a.priority,
      detail: [a.impact, a.comment].filter(Boolean).join(" · "),
      done: a.status === "Completed",
      daysLeft: dayDiff(a.dueDate),
      record: a,
    }));
  const fromTasks = data.tasks
    .filter((t) => t.dueDate)
    .map<WorkItem>((t) => ({
      key: `tasks:${t.id}`,
      collection: "tasks",
      id: t.id,
      title: t.title,
      owner: t.owner ?? "Unassigned",
      department: t.department,
      dueDate: t.dueDate!.slice(0, 10),
      status: t.status,
      priority: t.priority,
      detail: `From ${t.source}`,
      done: t.status === "Completed",
      daysLeft: dayDiff(t.dueDate!),
      record: t,
    }));
  return [...fromActions, ...fromTasks];
}

const priorityRank: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };

export function computeReminders(data: DemoDataBundle, dueSoonDays: number): ReminderSummary {
  const open = workItems(data).filter((w) => !w.done);
  const byUrgency = (a: WorkItem, b: WorkItem) => a.daysLeft - b.daysLeft || (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9);
  return {
    overdue: open.filter((w) => w.daysLeft < 0).sort(byUrgency),
    dueSoon: open.filter((w) => w.daysLeft >= 0 && w.daysLeft <= dueSoonDays).sort(byUrgency),
    open: open.sort(byUrgency),
  };
}

/** "3 days overdue", "due today", "due tomorrow", "due in 4 days". */
export function dueLabel(daysLeft: number): string {
  if (daysLeft < -1) return `${-daysLeft} days overdue`;
  if (daysLeft === -1) return "1 day overdue";
  if (daysLeft === 0) return "due today";
  if (daysLeft === 1) return "due tomorrow";
  return `due in ${daysLeft} days`;
}

/** Groups reminders by owner, for digests and nudges. */
export function groupByOwner(items: WorkItem[]): Map<string, WorkItem[]> {
  const map = new Map<string, WorkItem[]>();
  for (const item of items) {
    const list = map.get(item.owner) ?? [];
    list.push(item);
    map.set(item.owner, list);
  }
  return map;
}

export function emailFor(data: DemoDataBundle, name: string, selfName: string, selfEmail: string): string | undefined {
  if (name === selfName && selfEmail) return selfEmail;
  const email = data.users.find((u) => u.name === name)?.email?.trim();
  return email || undefined;
}
