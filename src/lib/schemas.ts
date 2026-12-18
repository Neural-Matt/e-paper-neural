import { daysFromNow, localDate, localStamp } from "@/lib/date";
import { CollectionKey, DemoDataBundle } from "@/data/types";
import { formatKpiValue } from "@/lib/metric-update";
import { attainment } from "@/lib/metrics";

export type FieldType = "text" | "textarea" | "number" | "date" | "datetime" | "select" | "boolean" | "person" | "department";

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  required?: boolean;
  list?: boolean;
  format?: "money" | "percent";
  placeholder?: string;
  half?: boolean;
}

export interface CollectionSchema {
  key: CollectionKey;
  label: string;
  singular: string;
  titleField: string;
  fields: FieldDef[];
  defaults: () => Record<string, unknown>;
}

const today = () => localDate();
const inDays = (d: number) => daysFromNow(d);
const nowStamp = () => localStamp();

const priority = ["Low", "Medium", "High", "Critical"];

export const schemas: Record<CollectionKey, CollectionSchema> = {
  users: {
    key: "users",
    label: "People",
    singular: "person",
    titleField: "name",
    fields: [
      { key: "name", label: "Name", type: "text", required: true, list: true },
      { key: "email", label: "Email", type: "text", list: true, placeholder: "name@company.com" },
      { key: "role", label: "Role", type: "text", list: true, half: true },
      { key: "department", label: "Department", type: "department", list: true, half: true },
    ],
    defaults: () => ({ role: "", email: "" }),
  },
  actions: {
    key: "actions",
    label: "Actions",
    singular: "action",
    titleField: "title",
    fields: [
      { key: "title", label: "Action", type: "text", required: true, list: true },
      { key: "owner", label: "Owner", type: "person", list: true, half: true },
      { key: "department", label: "Department", type: "department", half: true },
      { key: "dueDate", label: "Due date", type: "date", list: true, half: true },
      { key: "priority", label: "Priority", type: "select", options: priority, list: true, half: true },
      { key: "status", label: "Status", type: "select", options: ["Open", "In Progress", "Blocked", "Overdue", "Completed"], list: true },
      { key: "story", label: "Related story", type: "text" },
      { key: "impact", label: "Business impact", type: "textarea" },
      { key: "comment", label: "Latest update", type: "textarea" },
    ],
    defaults: () => ({ priority: "Medium", status: "Open", dueDate: inDays(7), story: "Manual action", impact: "", comment: "" }),
  },
  decisions: {
    key: "decisions",
    label: "Decisions",
    singular: "decision",
    titleField: "title",
    fields: [
      { key: "title", label: "Decision", type: "text", required: true, list: true },
      { key: "owner", label: "Decision owner", type: "person", list: true, half: true },
      { key: "businessArea", label: "Business area", type: "department", list: true, half: true },
      { key: "deadline", label: "Deadline", type: "date", list: true, half: true },
      { key: "status", label: "Status", type: "select", options: ["Pending", "Approved", "Deferred", "Delegated"], list: true, half: true },
      { key: "impact", label: "Impact", type: "textarea" },
      { key: "outcomeNote", label: "Outcome note", type: "textarea" },
    ],
    defaults: () => ({ status: "Pending", deadline: inDays(3), impact: "" }),
  },
  tasks: {
    key: "tasks",
    label: "Tasks",
    singular: "task",
    titleField: "title",
    fields: [
      { key: "title", label: "Task", type: "text", required: true, list: true },
      { key: "owner", label: "Owner", type: "person", list: true, half: true },
      { key: "department", label: "Department", type: "department", list: true, half: true },
      { key: "priority", label: "Priority", type: "select", options: priority, half: true },
      { key: "status", label: "Status", type: "select", options: ["Open", "In Progress", "Blocked", "Completed"], list: true, half: true },
      { key: "dueDate", label: "Due date", type: "date", list: true, half: true },
      { key: "source", label: "Source system", type: "text", half: true },
    ],
    defaults: () => ({ priority: "Medium", status: "Open", dueDate: inDays(7), source: "Manual entry" }),
  },
  projects: {
    key: "projects",
    label: "Projects",
    singular: "project",
    titleField: "name",
    fields: [
      { key: "name", label: "Project", type: "text", required: true, list: true },
      { key: "owner", label: "Owner", type: "person", list: true, half: true },
      { key: "department", label: "Department", type: "department", half: true },
      { key: "status", label: "Status", type: "select", options: ["On Track", "At Risk", "Delayed", "Completed"], list: true, half: true },
      { key: "dueDate", label: "Due date", type: "date", list: true, half: true },
      { key: "progress", label: "Progress %", type: "number", list: true, half: true, format: "percent" },
      { key: "expectedProgress", label: "Expected %", type: "number", half: true, format: "percent" },
      { key: "budget", label: "Budget", type: "number", half: true, format: "money" },
      { key: "budgetSpent", label: "Spent", type: "number", half: true, format: "money" },
      { key: "milestone", label: "Next milestone", type: "text", half: true },
      { key: "milestoneDueDate", label: "Milestone date", type: "date", half: true },
      { key: "blockerSeverity", label: "Blocker severity", type: "select", options: ["None", "Medium", "High", "Critical"], half: true },
      { key: "strategicImportance", label: "Strategic importance (0-100)", type: "number", half: true },
      { key: "blockers", label: "Blockers", type: "textarea" },
    ],
    defaults: () => ({ status: "On Track", progress: 0, expectedProgress: 0, budget: 0, budgetSpent: 0, dueDate: inDays(60), blockers: "None", blockerSeverity: "None", milestone: "", strategicImportance: 70 }),
  },
  opportunities: {
    key: "opportunities",
    label: "Pipeline",
    singular: "opportunity",
    titleField: "account",
    fields: [
      { key: "account", label: "Account", type: "text", required: true, list: true },
      { key: "sector", label: "Sector", type: "text", half: true },
      { key: "stage", label: "Stage", type: "select", options: ["Lead", "Qualified", "Discovery", "Proposal", "Commercial Review", "Negotiation", "Won", "Lost"], list: true, half: true },
      { key: "value", label: "Value", type: "number", list: true, half: true, format: "money" },
      { key: "probability", label: "Probability %", type: "number", list: true, half: true, format: "percent" },
      { key: "owner", label: "Owner", type: "person", list: true, half: true },
      { key: "expectedCloseDate", label: "Expected close", type: "date", half: true },
      { key: "daysInStage", label: "Days in stage", type: "number", half: true },
      { key: "atRisk", label: "Flag as at risk", type: "boolean", half: true },
      { key: "nextAction", label: "Next action", type: "text" },
    ],
    defaults: () => ({ stage: "Lead", value: 0, probability: 10, daysInStage: 0, atRisk: false, expectedCloseDate: inDays(45), department: "Commercial", sector: "" }),
  },
  kpis: {
    key: "kpis",
    label: "KPIs",
    singular: "KPI",
    titleField: "label",
    fields: [
      { key: "label", label: "KPI", type: "text", required: true, list: true },
      { key: "actual", label: "Actual", type: "number", list: true, half: true },
      { key: "target", label: "Target", type: "number", list: true, half: true },
      { key: "unit", label: "Unit", type: "select", options: ["count", "percent", "currency"], half: true },
      { key: "owner", label: "Owner", type: "person", list: true, half: true },
      { key: "department", label: "Department", type: "department", half: true },
      { key: "source", label: "Source", type: "text", half: true },
      { key: "context", label: "Commentary", type: "textarea" },
    ],
    defaults: () => ({ unit: "count", context: "", delta: "new", deltaDirection: "flat", tone: "neutral", value: "", strategicImportance: 70 }),
  },
  operationMetrics: {
    key: "operationMetrics",
    label: "Operations metrics",
    singular: "metric",
    titleField: "label",
    fields: [
      { key: "label", label: "Metric", type: "text", required: true, list: true },
      { key: "actual", label: "Actual", type: "number", list: true, half: true },
      { key: "target", label: "Target", type: "number", list: true, half: true },
      { key: "department", label: "Department / team", type: "text", list: true, half: true },
      { key: "source", label: "Source", type: "text", half: true },
      { key: "value", label: "Display value (auto)", type: "text", placeholder: "Leave blank to compute" },
    ],
    defaults: () => ({ tone: "neutral", value: "" }),
  },
  financeMetrics: {
    key: "financeMetrics",
    label: "Finance headline metrics",
    singular: "finance metric",
    titleField: "label",
    fields: [
      { key: "label", label: "Metric", type: "text", required: true, list: true },
      { key: "value", label: "Value", type: "text", list: true, half: true, placeholder: "e.g. K5.8M" },
      { key: "delta", label: "Change / note", type: "text", list: true, half: true, placeholder: "e.g. +6.1%" },
      { key: "tone", label: "Status", type: "select", options: ["positive", "neutral", "warning", "critical"], list: true },
    ],
    defaults: () => ({ tone: "neutral", delta: "" }),
  },
  financeLedger: {
    key: "financeLedger",
    label: "Budget lines",
    singular: "budget line",
    titleField: "category",
    fields: [
      { key: "category", label: "Cost line", type: "text", required: true, list: true },
      { key: "budget", label: "Budget", type: "number", list: true, half: true, format: "money" },
      { key: "actual", label: "Actual", type: "number", list: true, half: true, format: "money" },
      { key: "owner", label: "Owner", type: "person", list: true, half: true },
      { key: "department", label: "Department", type: "department", half: true },
    ],
    defaults: () => ({ budget: 0, actual: 0 }),
  },
  receivables: {
    key: "receivables",
    label: "Receivables",
    singular: "receivable",
    titleField: "account",
    fields: [
      { key: "account", label: "Account", type: "text", required: true, list: true },
      { key: "amount", label: "Amount", type: "number", list: true, half: true, format: "money" },
      { key: "dueDate", label: "Due date", type: "date", list: true, half: true },
      { key: "owner", label: "Owner", type: "person", half: true },
      { key: "status", label: "Status", type: "select", options: ["Current", "Overdue"], list: true, half: true },
    ],
    defaults: () => ({ amount: 0, status: "Current", dueDate: inDays(30) }),
  },
  dataSources: {
    key: "dataSources",
    label: "Data sources",
    singular: "data source",
    titleField: "name",
    fields: [
      { key: "name", label: "Source", type: "text", required: true, list: true },
      { key: "status", label: "Status", type: "select", options: ["Healthy", "Delayed", "Error"], list: true, half: true },
      { key: "owner", label: "Owner", type: "person", list: true, half: true },
      { key: "frequency", label: "Refresh frequency", type: "select", options: ["Hourly", "Daily", "Weekly", "Monthly"], half: true },
      { key: "expectedFreshnessHours", label: "Expected freshness (hours)", type: "number", half: true },
      { key: "records", label: "Records", type: "number", half: true },
      { key: "health", label: "Health %", type: "number", half: true },
      { key: "lastRefreshed", label: "Last refreshed", type: "datetime", list: true },
    ],
    defaults: () => ({ status: "Healthy", frequency: "Daily", expectedFreshnessHours: 24, records: 0, health: 100, lastRefreshed: nowStamp() }),
  },
};

/** Fill derived fields (display values, tone, timestamps) so hand-entered records behave like system records. */
export function normalizeRecord(collection: CollectionKey, record: Record<string, unknown>, previous?: Record<string, unknown>): Record<string, unknown> {
  const r = { ...record };
  const stamp = nowStamp();
  const num = (k: string) => (r[k] === "" || r[k] === undefined || r[k] === null ? undefined : Number(r[k]));

  switch (collection) {
    case "users":
      r.initials = String(r.name ?? "")
        .split(/\s+/)
        .filter(Boolean)
        .map((part) => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();
      r.email = String(r.email ?? "").trim().toLowerCase();
      break;
    case "tasks":
      r.updatedAt = stamp;
      r.createdAt ??= stamp;
      break;
    case "actions":
      r.updatedAt = stamp;
      r.createdAt ??= stamp;
      break;
    case "projects":
      r.lastUpdated = stamp;
      break;
    case "opportunities":
      r.lastActivityAt = stamp;
      if (previous && previous.stage !== r.stage) {
        r.previousStage = previous.stage;
        r.stageChangedAt = stamp;
        r.daysInStage = 0;
      }
      break;
    case "kpis": {
      const actual = num("actual");
      const target = num("target");
      const prevActual = previous ? (previous.actual as number | undefined) : undefined;
      if (actual !== undefined) {
        const unit = r.unit as "count" | "percent" | "currency";
        r.value = formatKpiValue(unit, actual);
        if (prevActual !== undefined && prevActual !== actual) {
          const diff = actual - prevActual;
          r.previousActual = prevActual;
          r.delta = `${diff >= 0 ? "+" : "-"}${formatKpiValue(unit, Math.abs(diff))}`;
          r.deltaDirection = diff > 0 ? "up" : "down";
        }
        const ratio = attainment(String(r.label), actual, target);
        r.tone = ratio === undefined ? "neutral" : ratio >= 1 ? "positive" : ratio >= 0.95 ? "warning" : "critical";
      }
      r.lastUpdated = stamp;
      break;
    }
    case "operationMetrics": {
      const actual = num("actual");
      const target = num("target");
      if (actual !== undefined) {
        if (!r.value || (previous && previous.actual !== actual)) {
          const wasPercent = String(previous?.value ?? r.value ?? "").includes("%");
          r.value = wasPercent ? `${actual}%` : actual.toLocaleString();
        }
        const ratio = attainment(String(r.label), actual, target);
        r.tone = ratio === undefined ? "neutral" : ratio >= 1 ? "positive" : ratio >= 0.95 ? "warning" : "critical";
      }
      r.lastUpdated = stamp;
      break;
    }
    case "receivables":
      if (r.status === "Current" && typeof r.dueDate === "string" && r.dueDate < today()) r.status = "Overdue";
      break;
    default:
      break;
  }
  return r;
}

export function listRows(data: DemoDataBundle, collection: CollectionKey) {
  return data[collection] as unknown as Array<Record<string, unknown> & { id: string }>;
}
