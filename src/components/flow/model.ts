import type { Value } from "@/lib/formula";
import type { Filter, Row, TrackerField } from "@/lib/tracker";
import { money, num } from "@/components/trackers/ui";
import { formatDay } from "@/components/commitments/shared";
import { collections, defaultRoles } from "@/server/permissions";
import type { CollectionKey } from "@/data/types";

// Shapes of GET /api/v1/workflows, /requests and /delegations.
export type Who = { kind: "requester" | "manager" | "head" | "executive" | "owner" } | { kind: "member" | "role" | "field"; id: string };
export type Cadence = "daily" | "weekly" | "monthly" | "quarterly" | "annual";
export type DaysPast = { field: string; days: number } | null;
export type Trigger =
  | { kind: "request" }
  | { kind: "tracker"; trackerId: string; when: Filter[]; daysPast: DaysPast }
  | { kind: "record"; collection: CollectionKey; when: Filter[]; daysPast: DaysPast }
  | { kind: "schedule"; cadence: Cadence; dueDay: number };
export type Priority = "Low" | "Medium" | "High" | "Critical";
export type Step = { name: string; when: Filter[] } & (
  | { type: "approval"; approvers: Who[]; mode: "all" | "any"; hours: number; escalateTo: Who | null }
  | { type: "commitment"; title: string; owner: Who; days: number; priority: Priority }
  | { type: "notify"; people: Who[]; message: string }
);
export interface Definition {
  id?: string; version?: number; name: string; description: string; fields: TrackerField[]; amountField: string | null;
  currency: string; trigger: Trigger; steps: Step[]; active: boolean;
}
export interface Workflow {
  id: string; name: string; description: string; fields: TrackerField[]; amountField: string | null; currency: string; kind: Trigger["kind"];
  active: boolean; version: number; owner: string; trigger: Trigger | null; steps: Step[] | null; runs: number | null; canEdit: boolean;
}
export type RunStatus = "open" | "approved" | "done" | "rejected" | "returned" | "cancelled" | "needs_attention";
export interface Approval {
  id: string; step: number; round: number; approver_id: string; approver: string; status: "pending" | "approved" | "rejected" | "returned" | "void";
  due_at: string | null; escalated_to: string | null; note: string | null; decidedBy: string | null; delegation_id: string | null; decided_at: string | null;
}
export interface RequestItem {
  id: string; ref: string; name: string; fields: TrackerField[]; steps: Array<{ name: string; type: Step["type"] }>; data: Row; amount: number | null; currency: string;
  requester_id: string | null; requester: string | null; step: number; round: number; status: RunStatus; problem: string; createdAt: string; finishedAt: string | null;
  approvals: Approval[]; myTurn: boolean; onBehalfOf: string | null; can: { cancel: boolean; retry: boolean; resubmit: boolean };
}
export interface RunEvent { kind: string; actor: string | null; detail: Record<string, unknown>; at: string }
export interface Delegation {
  id: string; fromId: string; from: string; toId: string; to: string; startsOn: string; endsOn: string; workflowIds: string[];
  limitAmount: number | null; currency: string; reason: string; revokedAt: string | null; status: "ended early" | "expired" | "not started" | "active"; decisions: number;
}

export const statusLabels: Record<RunStatus, string> = {
  open: "Waiting for approval", approved: "Approved", done: "Finished", rejected: "Not approved", returned: "Sent back for changes", cancelled: "Cancelled", needs_attention: "Needs attention",
};
export const statusChip = (s: RunStatus) =>
  s === "approved" || s === "done" ? "chip chip-good" : s === "rejected" || s === "needs_attention" ? "chip chip-critical" : s === "returned" ? "chip chip-warn" : "chip";

export function shown(field: TrackerField | undefined, value: Value | undefined, currency: string) {
  if (value === undefined || value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return field?.type === "currency" ? money(value, currency) : field?.type === "percent" ? `${num(value)}%` : num(value);
  return field?.type === "date" ? formatDay(String(value)) : String(value);
}

const field = (key: string, label: string, type: TrackerField["type"], options?: string[]): TrackerField => ({ key, label, type, ...(options && { options }) });
const priority = ["Low", "Medium", "High", "Critical"];
export const collectionLabels: Record<CollectionKey, string> = {
  users: "Contacts", tasks: "Tasks", actions: "Actions and commitments", decisions: "Decisions", projects: "Projects", opportunities: "Opportunities",
  kpis: "Dashboard measures", financeMetrics: "Finance measures", financeLedger: "Budget lines", receivables: "Receivables", operationMetrics: "Operations measures", dataSources: "Data sources",
};
/** The parts of each Titan record that a workflow can test. */
export const recordFields: Partial<Record<CollectionKey, TrackerField[]>> = {
  tasks: [field("title", "Title", "text"), field("owner", "Owner", "person"), field("department", "Department", "text"), field("priority", "Priority", "choice", priority), field("status", "Status", "choice", ["Open", "In Progress", "Blocked", "Completed"]), field("dueDate", "Due date", "date")],
  actions: [field("title", "Title", "text"), field("owner", "Owner", "person"), field("department", "Department", "text"), field("priority", "Priority", "choice", priority), field("status", "Status", "choice", ["Open", "In Progress", "Blocked", "Completed", "Overdue"]), field("dueDate", "Due date", "date")],
  decisions: [field("title", "Title", "text"), field("owner", "Owner", "person"), field("businessArea", "Business area", "text"), field("status", "Status", "choice", ["Pending", "Approved", "Deferred", "Delegated"]), field("deadline", "Deadline", "date")],
  projects: [field("name", "Name", "text"), field("owner", "Owner", "person"), field("department", "Department", "text"), field("status", "Status", "choice", ["On Track", "At Risk", "Delayed", "Completed"]), field("progress", "Progress", "percent"), field("budget", "Budget", "currency"), field("budgetSpent", "Budget spent", "currency"), field("dueDate", "Due date", "date")],
  opportunities: [field("account", "Account", "text"), field("owner", "Owner", "person"), field("stage", "Stage", "choice", ["Lead", "Qualified", "Discovery", "Proposal", "Commercial Review", "Negotiation", "Won", "Lost"]), field("value", "Value", "currency"), field("probability", "Probability", "percent"), field("daysInStage", "Days in stage", "number"), field("expectedCloseDate", "Expected close date", "date")],
  receivables: [field("account", "Account", "text"), field("amount", "Amount", "currency"), field("dueDate", "Due date", "date"), field("owner", "Owner", "person"), field("status", "Status", "choice", ["Current", "Overdue"])],
  financeLedger: [field("category", "Category", "text"), field("owner", "Owner", "person"), field("department", "Department", "text"), field("budget", "Budget", "currency"), field("actual", "Actual", "currency")],
};
/** The server stores only lower-case keys with a workflow, so other record fields are left off the saved list. */
export const storable = (fields: TrackerField[]) => fields.filter((f) => /^[a-z][a-z0-9_]{0,40}$/.test(f.key));
export const recordCollections = collections.filter((c) => recordFields[c]);

export interface Names { member: (id: string) => string; role: (key: string) => string }
export const roleName = (key: string) => defaultRoles.find((r) => r.key === key)?.name ?? key.replaceAll("_", " ");

export function whoWords(who: Who, fields: TrackerField[], names: Names): string {
  switch (who.kind) {
    case "requester": return "the person who asked";
    case "manager": return "their line manager";
    case "head": return "their department head";
    case "executive": return "the executive contact";
    case "owner": return "whoever last saved this workflow";
    case "member": return who.id ? names.member(who.id) : "(choose a person)";
    case "role": return `everyone with the role ${names.role(who.id)}`;
    case "field": return `the person named in "${fields.find((f) => f.key === who.id)?.label ?? who.id}"`;
  }
}
const opWords: Record<Filter["op"], string> = { is: "is", is_not: "is not", above: "is above or after", below: "is below or before", blank: "is blank", not_blank: "is not blank" };
export const conditionWords = (when: Filter[], fields: TrackerField[]) =>
  when.map((f) => `${fields.find((x) => x.key === f.field)?.label ?? f.field} ${opWords[f.op]}${f.op === "blank" || f.op === "not_blank" ? "" : ` ${f.value === "true" ? "Yes" : f.value === "false" ? "No" : f.value || "(no value)"}`}`).join(" and ");

const list = (items: string[], joiner: string) => (items.length < 2 ? (items[0] ?? "nobody") : `${items.slice(0, -1).join(", ")} ${joiner} ${items.at(-1)}`);

export function triggerWords(trigger: Trigger, fields: TrackerField[], trackerName?: string) {
  if (trigger.kind === "request") return "Starts when someone fills in the form.";
  if (trigger.kind === "schedule") {
    const every = { daily: "every working day", weekly: "every week", monthly: "every month", quarterly: "every quarter", annual: "every year" }[trigger.cadence];
    return `Starts ${every}${trigger.cadence === "daily" ? "" : `, due day ${trigger.dueDay}`}.`;
  }
  const source = trigger.kind === "tracker" ? `a row in the tracker ${trackerName ?? ""}`.trim() : `a record in ${collectionLabels[trigger.collection]}`;
  const parts = [conditionWords(trigger.when, fields)];
  if (trigger.daysPast) parts.push(`${fields.find((f) => f.key === trigger.daysPast!.field)?.label ?? trigger.daysPast.field} is more than ${trigger.daysPast.days} days past`);
  const tests = parts.filter(Boolean).join(" and ");
  return `Starts once for ${source}${tests ? ` where ${tests}` : ""}.`;
}

export function stepWords(step: Step, fields: TrackerField[], names: Names) {
  const only = step.when.length ? `Only if ${conditionWords(step.when, fields)}: ` : "";
  const who = (w: Who) => whoWords(w, fields, names);
  if (step.type === "approval")
    return `${only}${step.name || "Approval"}. ${step.mode === "all" ? list(step.approvers.map(who), "and") + (step.approvers.length > 1 ? " must all approve" : " must approve") : `Any one of ${list(step.approvers.map(who), "or")} can approve`}. It is late after ${step.hours} working hours, and then ${step.escalateTo ? who(step.escalateTo) : "the approver's manager or the executive contact"} is told.`;
  if (step.type === "commitment")
    return `${only}${step.name || "Commitment"}. Give ${who(step.owner)} the ${step.priority.toLowerCase()} priority commitment "${step.title}", due in ${step.days} days.`;
  return `${only}${step.name || "Notify"}. Tell ${list(step.people.map(who), "and")}: "${step.message}"`;
}
