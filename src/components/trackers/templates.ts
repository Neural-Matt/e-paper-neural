import type { FieldType, Measure, TrackerField, Widget } from "@/lib/tracker";
import { emptyDef, Rule, TrackerDef } from "./shared";

// Column shorthand: [name, type, choices or formula]. Formulas refer to columns by name.
type Column = [string, FieldType, (string[] | string)?];
type Chart = [string, Widget["type"], Measure, string?, string?];
interface Template { id: string; name: string; group: string; description: string; columns: Column[]; key?: string; charts: Chart[]; rules?: Array<[string, Rule["op"], string | undefined, Rule["colour"]]> }

const priority = ["Low", "Medium", "High", "Critical"];
const rag = ["Green", "Amber", "Red"];

export const templates: Template[] = [
  { id: "receivables", group: "Business", name: "Finance: receivables", description: "Invoices, payments and what is still owed.", key: "Invoice number",
    columns: [["Invoice number", "text"], ["Customer", "text"], ["Invoice date", "date"], ["Due date", "date"], ["Invoiced", "currency"], ["Paid", "currency"], ["Outstanding", "formula", "[Invoiced] - [Paid]"], ["Days overdue", "formula", 'IF([Outstanding] > 0, MAX(DAYS(TODAY(), [Due date]), 0), 0)'], ["Owner", "person"]],
    charts: [["Total outstanding", "number", "sum", "Outstanding"], ["Outstanding by customer", "bar", "sum", "Outstanding", "Customer"], ["Invoiced by month", "line", "sum", "Invoiced", "Invoice date"]],
    rules: [["Days overdue", "above", "30", "critical"], ["Days overdue", "above", "0", "warn"]] },
  { id: "pipeline", group: "Business", name: "Sales pipeline", description: "Opportunities by stage, with weighted value.",
    columns: [["Opportunity", "text"], ["Client", "text"], ["Stage", "choice", ["Lead", "Qualified", "Proposal", "Negotiation", "Won", "Lost"]], ["Value", "currency"], ["Probability", "percent"], ["Weighted value", "formula", "[Value] * [Probability] / 100"], ["Expected close", "date"], ["Owner", "person"], ["Next step", "long"]],
    charts: [["Pipeline value", "number", "sum", "Value"], ["Value by stage", "bar", "sum", "Value", "Stage"], ["Weighted value by close month", "line", "sum", "Weighted value", "Expected close"]] },
  { id: "recruitment", group: "Business", name: "HR: recruitment", description: "Vacancies and candidates.",
    columns: [["Candidate", "text"], ["Role", "text"], ["Stage", "choice", ["Applied", "Screening", "Interview", "Offer", "Hired", "Not taken forward"]], ["Applied on", "date"], ["Interview date", "date"], ["Start date", "date"], ["Recruiter", "person"], ["Notes", "long"]],
    charts: [["Candidates", "number", "count"], ["Candidates by stage", "bar", "count", undefined, "Stage"], ["Applications by month", "line", "count", undefined, "Applied on"]] },
  { id: "sla", group: "Operations", name: "Operations: SLA log", description: "Requests and whether they were answered in time.", key: "Reference",
    columns: [["Reference", "text"], ["Request", "text"], ["Priority", "choice", priority], ["Received", "date"], ["Due", "date"], ["Completed", "date"], ["Met target", "formula", 'IF(ISBLANK([Completed]), "Open", IF(DAYS([Completed], [Due]) <= 0, "Yes", "No"))'], ["Owner", "person"]],
    charts: [["Requests", "number", "count"], ["Met target", "pie", "count", undefined, "Met target"], ["Requests by month", "line", "count", undefined, "Received"]],
    rules: [["Met target", "is", "No", "critical"]] },
  { id: "obligations", group: "Governance", name: "Legal: regulatory obligations", description: "What must be filed or done, and by when.",
    columns: [["Obligation", "text"], ["Regulator", "text"], ["Frequency", "choice", ["Once", "Monthly", "Quarterly", "Annual"]], ["Due date", "date"], ["Status", "choice", ["Not started", "In progress", "Done", "Overdue"]], ["Owner", "person"], ["Evidence", "long"]],
    charts: [["Obligations by status", "bar", "count", undefined, "Status"], ["Due by month", "line", "count", undefined, "Due date"]],
    rules: [["Status", "is", "Overdue", "critical"]] },
  { id: "procurement", group: "Operations", name: "Procurement: purchase requests", description: "Requests from raising to delivery.", key: "Request number",
    columns: [["Request number", "text"], ["Item", "text"], ["Requested by", "person"], ["Department", "text"], ["Supplier", "text"], ["Quantity", "number"], ["Unit price", "currency"], ["Total", "formula", "[Quantity] * [Unit price]"], ["Status", "choice", ["Requested", "Approved", "Ordered", "Delivered", "Rejected"]], ["Requested on", "date"], ["Needed by", "date"]],
    charts: [["Total requested", "number", "sum", "Total"], ["Value by status", "bar", "sum", "Total", "Status"], ["Value by supplier", "bar", "sum", "Total", "Supplier"]] },
  { id: "projects", group: "Business", name: "Projects", description: "Projects, progress and health.",
    columns: [["Project", "text"], ["Lead", "person"], ["Status", "choice", ["Planned", "Active", "On hold", "Done"]], ["Health", "choice", rag], ["Start date", "date"], ["End date", "date"], ["Progress", "percent"], ["Budget", "currency"], ["Spent", "currency"], ["Remaining", "formula", "[Budget] - [Spent]"], ["Next milestone", "long"]],
    charts: [["Projects by health", "pie", "count", undefined, "Health"], ["Average progress", "number", "average", "Progress"], ["Budget by status", "bar", "sum", "Budget", "Status"]],
    rules: [["Health", "is", "Red", "critical"], ["Health", "is", "Amber", "warn"]] },
  { id: "risks", group: "Governance", name: "Risk register", description: "Risks scored by likelihood and impact.",
    columns: [["Risk", "text"], ["Category", "choice", ["Strategic", "Financial", "Operational", "Legal", "Technology", "People"]], ["Likelihood", "number"], ["Impact", "number"], ["Score", "formula", "[Likelihood] * [Impact]"], ["Owner", "person"], ["Response", "long"], ["Review date", "date"]],
    charts: [["Risks by category", "bar", "count", undefined, "Category"], ["Average score", "number", "average", "Score"]],
    rules: [["Score", "above", "14", "critical"], ["Score", "above", "7", "warn"]] },
  { id: "compliance", group: "Governance", name: "Compliance", description: "Controls, checks and findings.",
    columns: [["Control", "text"], ["Area", "text"], ["Result", "choice", ["Pass", "Partly", "Fail", "Not tested"]], ["Last checked", "date"], ["Next check", "date"], ["Owner", "person"], ["Finding", "long"]],
    charts: [["Controls by result", "pie", "count", undefined, "Result"], ["Checks due by month", "line", "count", undefined, "Next check"]],
    rules: [["Result", "is", "Fail", "critical"], ["Result", "is", "Partly", "warn"]] },
  { id: "clients", group: "Business", name: "Client management", description: "Clients, contacts and follow-ups.", key: "Client",
    columns: [["Client", "text"], ["Contact", "text"], ["Email", "text"], ["Phone", "text"], ["Status", "choice", ["Prospect", "Active", "Dormant"]], ["Health", "choice", rag], ["Account owner", "person"], ["Last contact", "date"], ["Next follow-up", "date"], ["Notes", "long"]],
    charts: [["Clients by status", "bar", "count", undefined, "Status"], ["Clients by health", "pie", "count", undefined, "Health"]],
    rules: [["Health", "is", "Red", "critical"]] },
  { id: "contracts", group: "Governance", name: "Contract register", description: "A simple list of agreements and end dates.", key: "Reference",
    columns: [["Reference", "text"], ["Counterparty", "text"], ["Subject", "text"], ["Start date", "date"], ["End date", "date"], ["Value", "currency"], ["Days to end", "formula", "DAYS([End date], TODAY())"], ["Status", "choice", ["Draft", "Active", "Ended"]], ["Owner", "person"]],
    charts: [["Contracts by status", "bar", "count", undefined, "Status"], ["Value by end month", "line", "sum", "Value", "End date"]],
    rules: [["Days to end", "below", "90", "warn"]] },
  { id: "strategy", group: "Governance", name: "Strategy execution", description: "Objectives, initiatives and progress.",
    columns: [["Initiative", "text"], ["Objective", "text"], ["Owner", "person"], ["Status", "choice", ["Not started", "On track", "At risk", "Off track", "Done"]], ["Progress", "percent"], ["Target date", "date"], ["Update", "long"]],
    charts: [["Initiatives by status", "bar", "count", undefined, "Status"], ["Average progress by objective", "bar", "average", "Progress", "Objective"]],
    rules: [["Status", "is", "Off track", "critical"], ["Status", "is", "At risk", "warn"]] },
  { id: "call_centre", group: "BPO", name: "Call centre daily performance", description: "Calls, answer rate and handling time by day.",
    columns: [["Date", "date"], ["Team", "text"], ["Calls offered", "number"], ["Calls answered", "number"], ["Answer rate", "formula", "ROUND([Calls answered] / [Calls offered] * 100, 1)"], ["Average handling time (seconds)", "number"], ["Quality score", "percent"], ["Agents on shift", "number"]],
    charts: [["Calls answered", "number", "sum", "Calls answered"], ["Answer rate by month", "line", "average", "Answer rate", "Date"], ["Calls offered by team", "bar", "sum", "Calls offered", "Team"]] },
  { id: "outbound", group: "BPO", name: "Outbound campaigns", description: "Dials, contacts and sales.",
    columns: [["Date", "date"], ["Campaign", "text"], ["Agent", "person"], ["Dials", "number"], ["Contacts", "number"], ["Sales", "number"], ["Contact rate", "formula", "ROUND([Contacts] / [Dials] * 100, 1)"], ["Conversion rate", "formula", "ROUND([Sales] / [Contacts] * 100, 1)"]],
    charts: [["Sales", "number", "sum", "Sales"], ["Sales by campaign", "bar", "sum", "Sales", "Campaign"], ["Dials by month", "line", "sum", "Dials", "Date"]] },
  { id: "acquisition", group: "BPO", name: "Field acquisition", description: "Field agents' sign-ups and activations.",
    columns: [["Date", "date"], ["Agent", "person"], ["Territory", "text"], ["Visits", "number"], ["Sign-ups", "number"], ["Activations", "number"], ["Activation rate", "formula", "ROUND([Activations] / [Sign-ups] * 100, 1)"]],
    charts: [["Activations", "number", "sum", "Activations"], ["Sign-ups by territory", "bar", "sum", "Sign-ups", "Territory"], ["Activations by month", "line", "sum", "Activations", "Date"]] },
  { id: "mobile_money", group: "BPO", name: "Mobile money operations", description: "Transactions, float and exceptions.",
    columns: [["Date", "date"], ["Agent or outlet", "text"], ["Cash in", "currency"], ["Cash out", "currency"], ["Net flow", "formula", "[Cash in] - [Cash out]"], ["Transactions", "number"], ["Failed transactions", "number"], ["Float balance", "currency"], ["Exception", "long"]],
    charts: [["Transactions", "number", "sum", "Transactions"], ["Net flow by month", "line", "sum", "Net flow", "Date"], ["Failed transactions by outlet", "bar", "sum", "Failed transactions", "Agent or outlet"]] },
  { id: "commission", group: "BPO", name: "Commission reconciliation", description: "Expected against paid commission.",
    columns: [["Period", "date"], ["Agent", "text"], ["Expected commission", "currency"], ["Paid commission", "currency"], ["Difference", "formula", "[Expected commission] - [Paid commission]"], ["Status", "choice", ["To check", "Disputed", "Agreed", "Paid"]], ["Note", "long"]],
    charts: [["Total difference", "number", "sum", "Difference"], ["Difference by agent", "bar", "sum", "Difference", "Agent"]],
    rules: [["Status", "is", "Disputed", "warn"]] },
  { id: "shrinkage", group: "BPO", name: "Workforce shrinkage and attrition", description: "Scheduled against available hours, and leavers.",
    columns: [["Month", "date"], ["Team", "text"], ["Scheduled hours", "number"], ["Lost hours", "number"], ["Shrinkage", "formula", "ROUND([Lost hours] / [Scheduled hours] * 100, 1)"], ["Headcount", "number"], ["Leavers", "number"], ["Attrition", "formula", "ROUND([Leavers] / [Headcount] * 100, 1)"]],
    charts: [["Shrinkage by month", "line", "average", "Shrinkage", "Month"], ["Leavers by team", "bar", "sum", "Leavers", "Team"]] },
  { id: "availability", group: "BPO", name: "System availability", description: "Outages and uptime by system.",
    columns: [["Date", "date"], ["System", "text"], ["Planned minutes", "number"], ["Down minutes", "number"], ["Availability", "formula", "ROUND(([Planned minutes] - [Down minutes]) / [Planned minutes] * 100, 2)"], ["Cause", "long"], ["Owner", "person"]],
    charts: [["Minutes down", "number", "sum", "Down minutes"], ["Availability by system", "bar", "average", "Availability", "System"], ["Availability by month", "line", "average", "Availability", "Date"]] },
];

/** Turns a template into a tracker definition. It holds columns, formulas and charts only. */
export function fromTemplate(t: Template): TrackerDef {
  const key = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "").slice(0, 40);
  const fields: TrackerField[] = t.columns.map(([label, type, extra]) => ({ key: key(label), label, type, ...(Array.isArray(extra) ? { options: extra } : extra ? { formula: extra } : {}) }));
  return {
    ...emptyDef,
    name: t.name, description: t.description, fields, keyField: t.key ? key(t.key) : null,
    widgets: t.charts.map(([title, type, measure, field, groupBy], i) => ({ id: `w${i + 1}`, title, type, measure, ...(field ? { field: key(field) } : {}), ...(groupBy ? { groupBy: key(groupBy) } : {}) })),
    rules: (t.rules ?? []).map(([field, op, value, colour]) => ({ field: key(field), op, value, colour })),
  };
}
