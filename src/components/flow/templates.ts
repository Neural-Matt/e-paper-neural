import type { TrackerField } from "@/lib/tracker";
import type { Definition, Priority, Step, Who } from "./model";

type Type = TrackerField["type"];
const q = (key: string, label: string, type: Type, required = false, extra: Partial<TrackerField> = {}): TrackerField => ({ key, label, type, required, ...extra });
const choice = (key: string, label: string, options: string[], required = true) => q(key, label, "choice", required, { options });
const requester: Who = { kind: "requester" }, manager: Who = { kind: "manager" }, head: Who = { kind: "head" }, executive: Who = { kind: "executive" }, owner: Who = { kind: "owner" };
const approval = (name: string, approvers: Who[], extra: Partial<Extract<Step, { type: "approval" }>> = {}): Step => ({ type: "approval", name, when: [], approvers, mode: "all", hours: 24, escalateTo: null, ...extra });
const task = (name: string, title: string, to: Who, days: number, priority: Priority = "Medium", when: Step["when"] = []): Step => ({ type: "commitment", name, when, title, owner: to, days, priority });
const tell = (name: string, people: Who[], message: string, when: Step["when"] = []): Step => ({ type: "notify", name, when, people, message });
const above = (field: string, value: string): Step["when"] => [{ field, op: "above", value }];

export interface Template { name: string; summary: string; build: (currency: string) => Definition }
const form = (name: string, description: string, fields: TrackerField[], steps: Step[], amountField: string | null = null): Template => ({
  name, summary: description,
  build: (currency) => ({ name, description, fields: structuredClone(fields), amountField, currency, trigger: { kind: "request" }, steps: structuredClone(steps), active: true }),
});

export const templates: Template[] = [
  form("Purchase requisition", "Ask to buy goods or services.",
    [q("item", "What is needed", "text", true), q("quantity", "Quantity", "number", true, { min: 1 }), q("unit_cost", "Unit cost", "currency", true, { min: 0 }), q("total", "Total", "formula", false, { formula: "[Quantity] * [Unit cost]" }), q("supplier", "Preferred supplier", "text"), q("needed_by", "Needed by", "date"), q("reason", "Why it is needed", "long", true)],
    [approval("Department head", [head]), approval("Senior approval", [executive], { when: above("total", "10000") }), task("Place the order", "Order [What is needed]", requester, 5)], "total"),
  form("Expense", "Claim back money spent on work.",
    [q("what", "What it was for", "text", true), q("amount", "Amount", "currency", true, { min: 0 }), q("spent_on", "Date spent", "date", true), choice("category", "Category", ["Travel", "Accommodation", "Meals", "Supplies", "Other"]), q("receipt", "Receipt number or where the receipt is kept", "text")],
    [approval("Line manager", [manager]), approval("Department head", [head], { when: above("amount", "5000") })], "amount"),
  form("Recruitment request", "Ask to hire into a role.",
    [q("role_title", "Job title", "text", true), choice("contract", "Contract type", ["Permanent", "Fixed term", "Temporary", "Intern"]), q("salary", "Yearly salary budget", "currency", false, { min: 0 }), q("start_by", "Wanted start date", "date"), q("case", "Why the role is needed", "long", true)],
    [approval("Department head", [head]), approval("Executive approval", [executive]), task("Start recruitment", "Recruit a [Job title]", requester, 14)], "salary"),
  form("Leave request", "Ask for time off.",
    [choice("type", "Type of leave", ["Annual", "Sick", "Compassionate", "Parental", "Study", "Unpaid"]), q("first", "First day", "date", true), q("last", "Last day", "date", true), q("days", "Calendar days", "formula", false, { formula: "DAYS([Last day], [First day]) + 1" }), q("cover", "Who will cover", "person"), q("note", "Note", "long")],
    [approval("Line manager", [manager]), tell("Tell the person covering", [{ kind: "field", id: "cover" }], "You are covering leave from [First day] to [Last day]", [{ field: "cover", op: "not_blank" }])]),
  form("Employee onboarding", "Prepare for a new starter.",
    [q("starter", "New starter's name", "text", true), q("job", "Job title", "text", true), q("start_date", "Start date", "date", true), q("buddy", "Buddy", "person"), q("equipment", "Equipment and access needed", "long")],
    [approval("Department head", [head]), task("Equipment and access", "Set up equipment and access for [New starter's name]", requester, 5, "High"), task("First week plan", "Plan the first week for [New starter's name]", manager, 5), tell("Tell the buddy", [{ kind: "field", id: "buddy" }], "You are the buddy for [New starter's name], starting [Start date]", [{ field: "buddy", op: "not_blank" }])]),
  form("Contract approval", "Approve a contract before it is signed.",
    [q("party", "Other party", "text", true), q("subject", "What the contract covers", "text", true), q("value", "Contract value", "currency", true, { min: 0 }), q("start", "Start date", "date"), q("end", "End date", "date"), q("risks", "Main risks and unusual terms", "long")],
    [approval("Department head", [head]), approval("Executive approval", [executive]), task("Sign and file", "Sign and file the contract with [Other party]", requester, 7, "High")], "value"),
  form("Invoice approval", "Approve a supplier invoice for payment.",
    [q("supplier", "Supplier", "text", true), q("number", "Invoice number", "text", true), q("amount", "Amount", "currency", true, { min: 0 }), q("due", "Payment due", "date", true), q("matches", "Goods or services received", "yesno", true)],
    [approval("Department head", [head]), approval("Senior approval", [executive], { when: above("amount", "20000") }), task("Arrange payment", "Pay [Supplier] invoice [Invoice number]", requester, 3)], "amount"),
  form("Customer escalation", "Raise a customer problem that needs senior help.",
    [q("customer", "Customer", "text", true), q("problem", "What happened", "long", true), choice("impact", "Impact", ["Low", "Medium", "High", "Critical"]), q("wanted", "What the customer wants", "long")],
    [tell("Tell the department head", [head], "Customer escalation: [Customer] ([Impact])"), task("Respond to the customer", "Respond to [Customer]", head, 1, "High"), approval("Agree the resolution", [head], { hours: 8 })]),
  form("Incident management", "Record and deal with an incident.",
    [q("title", "What happened", "text", true), q("when", "Date of the incident", "date", true), choice("severity", "Severity", ["Low", "Medium", "High", "Critical"]), q("detail", "Details and action taken so far", "long", true)],
    [tell("Alert", [head], "Incident ([Severity]): [What happened]"), tell("Alert senior management", [executive], "Critical incident: [What happened]", [{ field: "severity", op: "is", value: "Critical" }]), task("Contain and investigate", "Investigate: [What happened]", head, 2, "High"), approval("Close the incident", [head], { hours: 40 })]),
  form("Corrective action plan", "Agree how a problem will be put right.",
    [q("problem", "Problem", "text", true), q("cause", "Root cause", "long", true), q("action", "Corrective action", "long", true), q("person", "Who will do it", "person", true), q("done_by", "To be done by", "date", true)],
    [approval("Department head", [head]), task("Do the corrective action", "Corrective action: [Problem]", { kind: "field", id: "person" }, 14, "High")]),
  form("Legal and compliance review", "Have something checked before going ahead.",
    [q("subject", "What needs review", "text", true), choice("type", "Type", ["Contract", "Policy", "Regulatory", "Data protection", "Other"]), q("needed_by", "Needed by", "date"), q("background", "Background and questions", "long", true)],
    [approval("Department head", [head]), task("Carry out the review", "Review: [What needs review]", owner, 7), approval("Sign off", [owner], { hours: 40 })]),
  form("New project approval", "Ask to start a project.",
    [q("name", "Project name", "text", true), q("goal", "What it will achieve", "long", true), q("budget", "Budget", "currency", true, { min: 0 }), q("lead", "Project lead", "person", true), q("start", "Start date", "date"), q("end", "Target finish date", "date")],
    [approval("Department head", [head]), approval("Executive approval", [executive]), task("Set up the project", "Set up the project [Project name]", { kind: "field", id: "lead" }, 7, "High")], "budget"),
  form("Management directive", "Issue an instruction and track that it is carried out.",
    [q("directive", "Directive", "text", true), q("detail", "Details", "long"), q("person", "Who must act", "person", true)],
    [task("Carry out", "[Directive]", { kind: "field", id: "person" }, 7, "High"), tell("Tell the sender", [requester], "Directive issued: [Directive]")]),
  {
    name: "Overdue invoice collection",
    summary: "Chase large receivables that are well past their due date.",
    build: (currency) => ({
      name: "Overdue invoice collection", description: "Chase large receivables that are well past their due date.", currency, amountField: "amount", active: true, fields: [],
      trigger: { kind: "record", collection: "receivables", when: [{ field: "amount", op: "above", value: "50000" }], daysPast: { field: "dueDate", days: 30 } },
      steps: [task("Collect the money", "Collect [Amount] from [Account]", { kind: "field", id: "owner" }, 7, "High"), tell("Tell the workflow owner", [owner], "[Account] is overdue")],
    }),
  },
];
