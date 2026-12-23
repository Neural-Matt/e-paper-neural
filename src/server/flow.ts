import { z } from "zod";
import type { CollectionKey } from "@/data/types";
import { calculate, checkFields, cleanValue, matches, Row, TrackerField } from "@/lib/tracker";
import { createIn } from "./commitments";
import type { Database, Tx } from "./db";
import { lineOf, logEvent, nextRef, notify } from "./notify";
import { can, collections, PermissionSet, scopeFor } from "./permissions";
import { addDays, addWorkMinutes, dateIn, getPolicy, isDay, Policy } from "./policy";
import { Actor, AppError, requireCapability, withTenant } from "./tenancy";
import { fieldSchema, openTracker, today } from "./trackers";
import { nextDue } from "./updates";

const id = z.string().min(1).max(100), key = z.string().regex(/^[a-z][a-z0-9_]{0,40}$/i);
const filters = z.array(z.object({ field: key, op: z.enum(["is", "is_not", "above", "below", "blank", "not_blank"]), value: z.string().max(200).optional() })).max(10).default([]);
const who = z.discriminatedUnion("kind", [z.object({ kind: z.enum(["requester", "manager", "head", "executive", "owner"]) }), z.object({ kind: z.literal("member"), id }), z.object({ kind: z.literal("role"), id }), z.object({ kind: z.literal("field"), id: key })]);
type Who = z.infer<typeof who>;
const stepBase = { name: z.string().trim().min(1, "Name every step.").max(120), when: filters };
const stepSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("approval"), ...stepBase, approvers: z.array(who).min(1, "Choose who approves.").max(10), mode: z.enum(["all", "any"]).default("all"), hours: z.number().int().min(1).max(2000).default(24), escalateTo: who.nullable().default(null) }),
  z.object({ type: z.literal("commitment"), ...stepBase, title: z.string().trim().min(1).max(200), owner: who, days: z.number().int().min(0).max(365).default(7), priority: z.enum(["Low", "Medium", "High", "Critical"]).default("Medium") }),
  z.object({ type: z.literal("notify"), ...stepBase, people: z.array(who).min(1).max(10), message: z.string().trim().min(1).max(500) }),
]);
const triggerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("request") }),
  z.object({ kind: z.literal("tracker"), trackerId: id, when: filters, daysPast: z.object({ field: key, days: z.number().int().min(0).max(3650) }).nullable().default(null) }),
  z.object({ kind: z.literal("record"), collection: z.enum(collections as [CollectionKey, ...CollectionKey[]]), when: filters, daysPast: z.object({ field: key, days: z.number().int().min(0).max(3650) }).nullable().default(null) }),
  z.object({ kind: z.literal("schedule"), cadence: z.enum(["daily", "weekly", "monthly", "quarterly", "annual"]), dueDay: z.number().int().min(0).max(31) }),
]);
export const workflowSchema = z.object({
  id: id.optional(), version: z.number().int().optional(), name: z.string().trim().min(1, "Name the workflow.").max(120), description: z.string().trim().max(1000).default(""), fields: z.array(fieldSchema).max(50).default([]),
  amountField: key.nullable().default(null), currency: z.string().regex(/^[A-Z]{3}$/), trigger: triggerSchema, steps: z.array(stepSchema).min(1, "Add at least one step.").max(20), active: z.boolean().default(true),
});
type Step = z.infer<typeof stepSchema>;
interface Workflow { id: string; name: string; fields: TrackerField[]; amount_field: string | null; currency: string; trigger: z.infer<typeof triggerSchema>; steps: Step[]; owner_id: string; active: boolean; version: number }
interface Run { id: string; workflow_id: string; ref: string; name: string; fields: TrackerField[]; steps: Step[]; data: Row; amount: number | null; currency: string; requester_id: string | null; step: number; round: number; status: string; problem: string; owner_id: string }
interface Approval { id: string; run_id: string; step: number; round: number; approver_id: string; status: string; due_at: string | null; escalated_to: string | null }
const runColumns = "r.id, r.workflow_id, r.ref, r.name, r.fields, r.steps, r.data, r.amount::float8 as amount, r.currency, r.requester_id, r.step, r.round, r.status, r.problem, w.owner_id";

const insider = (actor: Actor) => scopeFor(actor.permissions, "users", "read") === "all";

/** The access a member has right now, for automatic steps that run on their behalf. */
export async function actorIn(tx: Tx, tenantId: string, memberId: string): Promise<Actor | null> {
  const [m] = await tx.query<{ user_id: string; display_name: string; role_key: string; permissions: PermissionSet; org_unit_id: string | null }>("select m.user_id, m.display_name, m.role_key, r.permissions, m.org_unit_id from membership m join role r on r.key = m.role_key where m.id = $1 and m.status = 'active'", [memberId]);
  if (!m) return null;
  const units = await tx.query<{ name: string }>("with recursive tree as (select id, name from org_unit where id = $1 union select o.id, o.name from org_unit o join tree on o.parent_id = tree.id) select name from tree", [m.org_unit_id]);
  return { tenantId, membershipId: memberId, userId: m.user_id, name: m.display_name, roleKey: m.role_key, permissions: m.permissions, departments: units.map((u) => u.name) };
}

/** Rows a workflow would start on. Its author must be able to read them. */
async function candidates(tx: Tx, actor: Actor, trigger: Workflow["trigger"]): Promise<Array<{ key: string; data: Row }>> {
  if (trigger.kind !== "tracker" && trigger.kind !== "record") return [];
  const now = await today(tx);
  let rows: Array<{ key: string; data: Row }>;
  if (trigger.kind === "tracker") {
    const t = await openTracker(tx, actor, trigger.trackerId, "view");
    const found = await tx.query<{ id: string; data: Row }>("select id, data from tracker_row where tracker_id = $1 and deleted_at is null order by position", [t.id]);
    const data = calculate(t.fields, found.map((r) => r.data), now);
    rows = found.map((r, i) => ({ key: r.id, data: data[i] }));
  } else {
    if (scopeFor(actor.permissions, trigger.collection, "read") !== "all") throw new AppError(403, "You can only automate records that you can see in full.", "forbidden");
    rows = (await tx.query<{ id: string; data: Row }>("select id, data from record where collection = $1 and deleted_at is null order by created_at", [trigger.collection])).map((r) => ({ key: `${trigger.collection}:${r.id}`, data: r.data }));
  }
  const late = trigger.daysPast;
  return rows.filter(({ data }) => matches(data, trigger.when) && (!late || (isDay(String(data[late.field] ?? "").slice(0, 10)) && addDays(String(data[late.field]).slice(0, 10), late.days) < now)));
}

/** Seeing everyone's requests is a right of its own. Building workflows is not enough. */
const seesAll = (actor: Actor) => can(actor.permissions, "requests.view_all");
/** Who may step in on a request: whoever runs its workflow, or someone who manages workflows and sees every request. */
const runs = (actor: Actor, run: { owner_id: string | null }) => can(actor.permissions, "workflows.manage") && (run.owner_id === actor.membershipId || seesAll(actor));

export function saveWorkflow(db: Database, actor: Actor, input: z.infer<typeof workflowSchema>, preview = false) {
  requireCapability(actor, "workflows.manage");
  return withTenant(db, actor, async (tx) => {
    const problem = input.fields.length ? checkFields(input.fields) : null;
    if (problem) throw new AppError(400, problem, "invalid");
    if (input.trigger.kind === "request" && !input.fields.length) throw new AppError(400, "Add at least one question to the request form.");
    if (input.amountField && !input.fields.some((f) => f.key === input.amountField) && input.trigger.kind === "request") throw new AppError(400, "The amount uses a question that does not exist.");
    const people = input.steps.flatMap((s) => (s.type === "approval" ? [...s.approvers, s.escalateTo] : s.type === "notify" ? s.people : [s.owner]));
    for (const p of people) {
      if (p?.kind === "member" && !(await tx.query("select 1 from membership where id = $1 and status = 'active'", [p.id])).length) throw new AppError(400, "Choose active members only.");
      if (p?.kind === "role" && !(await tx.query("select 1 from role where key = $1", [p.id])).length) throw new AppError(400, "Unknown role.");
    }
    const waiting = await candidates(tx, actor, input.trigger);
    if (preview) return { matching: waiting.length, examples: waiting.slice(0, 5).map((r) => r.data) };
    const values = [input.name, input.description, JSON.stringify(input.fields), input.amountField, input.currency, JSON.stringify(input.trigger), JSON.stringify(input.steps), actor.membershipId, input.active];
    if (input.id) {
      // Whoever saves a workflow owns it and sees its requests, so only its owner or someone who sees them all may change it.
      const [old] = await tx.query<{ owner_id: string }>("select owner_id from workflow where id = $1", [input.id]);
      if (old && !runs(actor, old)) throw new AppError(403, "Only this workflow's owner, or someone who can see every request, can change it.", "forbidden");
      const rows = await tx.query("update workflow set name = $3, description = $4, fields = $5::jsonb, amount_field = $6, currency = $7, trigger = $8::jsonb, steps = $9::jsonb, owner_id = $10, active = $11, version = version + 1 where id = $1 and version = $2 returning id", [input.id, input.version ?? -1, ...values]);
      if (!rows.length) throw new AppError(409, "Someone else changed this workflow. Reload to see the latest version.", "conflict");
      return { id: input.id };
    }
    const [w] = await tx.query<{ id: string }>("insert into workflow(tenant_id, name, description, fields, amount_field, currency, trigger, steps, owner_id, active) values ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb, $8::jsonb, $9, $10) returning id", [actor.tenantId, ...values]);
    return { id: w.id };
  });
}
export function listWorkflows(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => {
    const manage = can(actor.permissions, "workflows.manage");
    if (!insider(actor)) return [];
    return tx.query(`select w.id, w.name, w.description, w.fields, w.amount_field as "amountField", w.currency, w.trigger->>'kind' as kind, w.active, w.version, m.display_name as owner, $1 and (w.owner_id = $2 or $3) as "canEdit",
      case when $1 then w.trigger end as trigger, case when $1 then w.steps end as steps, case when $1 and (w.owner_id = $2 or $3) then (select count(*)::int from workflow_run r where r.workflow_id = w.id) end as runs
      from workflow w join membership m on m.id = w.owner_id where $1 or (w.active and w.trigger->>'kind' = 'request') order by w.name`, [manage, actor.membershipId, seesAll(actor)]);
  });
}

async function resolve(tx: Tx, run: Run, policy: Policy, p: Who): Promise<string[]> {
  const active = async (ids: Array<string | null | undefined>) => (await tx.query<{ id: string }>("select id from membership where id = any($1::text[]) and status = 'active'", [ids.filter(Boolean)])).map((m) => m.id);
  if (p.kind === "member") return active([p.id]);
  if (p.kind === "role") return (await tx.query<{ id: string }>("select id from membership where role_key = $1 and status = 'active' order by created_at", [p.id])).map((m) => m.id);
  if (p.kind === "requester") return active([run.requester_id]);
  if (p.kind === "owner") return active([run.owner_id]);
  if (p.kind === "executive") return active([policy.executiveId]);
  if (p.kind === "field") return (await tx.query<{ id: string }>("select id from membership where status = 'active' and (id = $1 or lower(display_name) = lower($1))", [String(run.data[p.id] ?? "")])).map((m) => m.id);
  const line = run.requester_id ? await lineOf(tx, run.requester_id) : null;
  return active([p.kind === "manager" ? (line?.manager ?? line?.head) : line?.head]);
}
/** Nobody approves their own request. Their place goes to their manager, department head or the executive contact. */
async function approversFor(tx: Tx, run: Run, policy: Policy, step: Extract<Step, { type: "approval" }>) {
  const out: string[] = [];
  for (const p of step.approvers) {
    const found = await resolve(tx, run, policy, p), others = found.filter((m) => m !== run.requester_id);
    if (!others.length && run.requester_id) {
      const line = await lineOf(tx, run.requester_id);
      const [next] = (found.length || p.kind === "manager" || p.kind === "head" ? [line.manager, line.head, policy.executiveId] : []).filter((m): m is string => Boolean(m) && m !== run.requester_id);
      if (next) others.push(next);
    }
    // With "all", one unfilled place must stop the request instead of quietly dropping an approval.
    if (!others.length && step.mode === "all") return [];
    out.push(...others);
  }
  return [...new Set(out)];
}

/** Delegations that let someone else act for this approver on this request today. */
const delegates = (tx: Tx, run: Run, approverId: string, day: string) => tx.query<{ id: string; to_id: string }>(
  `select d.id, d.to_id from delegation d join membership m on m.id = d.to_id and m.status = 'active' where d.from_id = $1 and d.revoked_at is null and $2 between d.starts_on and d.ends_on
     and (d.workflow_ids = '{}' or $3 = any(d.workflow_ids)) and (d.limit_amount is null or (d.currency = $5 and $4::numeric is not null and $4::numeric <= d.limit_amount)) and d.to_id is distinct from $6`,
  [approverId, day, run.workflow_id, run.amount, run.currency, run.requester_id]);

async function askApprovers(tx: Tx, tenantId: string, run: Run, approval: Approval, day: string) {
  const note = { kind: "approval_request", category: "approvals" as const, title: `Approval needed: ${run.name}`, body: `${run.ref}.`, link: `/approvals?id=${run.id}`, meta: { ref: run.ref, action: "Approve, reject or send back." } };
  let sent = Number(await notify(tx, tenantId, { ...note, to: approval.approver_id, key: `approval:${approval.id}` }));
  for (const d of await delegates(tx, run, approval.approver_id, day)) sent += Number(await notify(tx, tenantId, { ...note, to: d.to_id, title: `Approval needed on someone's behalf: ${run.name}`, key: `approval:${approval.id}:${d.id}` }));
  return sent;
}

const fill = (template: string, run: Run) => template.replace(/\[([^\]]+)\]/g, (whole, name: string) => {
  const f = run.fields.find((x) => x.label.toLowerCase() === name.trim().toLowerCase()), v = run.data[f?.key ?? name.trim()];
  return v === undefined ? whole : v === null ? "(blank)" : String(v);
});
const log = (tx: Tx, tenantId: string, run: Run, actorId: string | null, kind: string, detail: Record<string, unknown> = {}) => logEvent(tx, tenantId, actorId, "workflow_run", run.id, kind, detail);

async function finish(tx: Tx, tenantId: string, run: Run, status: "approved" | "done" | "rejected" | "returned" | "cancelled") {
  await tx.query("update workflow_run set status = $2, step = $3, problem = '', finished_at = case when $2 = 'returned' then null else now() end where id = $1", [run.id, status, run.step]);
  await tx.query("update approval set status = 'void' where run_id = $1 and status = 'pending'", [run.id]);
  const words = { approved: "Approved", done: "Finished", rejected: "Not approved", returned: "Changes needed", cancelled: "Cancelled" };
  if (run.requester_id && status !== "cancelled") await notify(tx, tenantId, { to: run.requester_id, kind: `request_${status}`, category: "approvals", title: `${words[status]}: ${run.name}`, body: run.ref, link: `/approvals?id=${run.id}`, key: `run:${run.id}:${run.round}:${status}`, meta: { ref: run.ref, status: words[status] } });
}
/** Stops safely and tells the workflow's owner, instead of skipping a step that could not be done. */
async function halt(tx: Tx, tenantId: string, run: Run, problem: string) {
  await tx.query("update workflow_run set status = 'needs_attention', problem = $2, step = $3 where id = $1", [run.id, problem, run.step]);
  await log(tx, tenantId, run, null, "problem", { problem });
  await notify(tx, tenantId, { to: run.owner_id, kind: "workflow_problem", category: "approvals", title: `A workflow needs attention: ${run.name}`, body: `${run.ref}. ${problem}`, link: `/approvals?id=${run.id}`, key: `run:${run.id}:${run.round}:${run.step}:problem`, meta: { ref: run.ref, action: "Fix the cause, then try again." } });
}

/** Moves a request forward until it needs a person, or ends. */
async function advance(tx: Tx, tenantId: string, run: Run) {
  const { policy, timezone } = await getPolicy(tx, tenantId), day = dateIn(timezone, new Date());
  for (; run.step < run.steps.length; run.step++) {
    const step = run.steps[run.step];
    if (!matches(run.data, step.when)) { await log(tx, tenantId, run, null, "skipped", { step: step.name }); continue; }
    if (step.type === "approval") {
      let rows = await tx.query<Approval>("select * from approval where run_id = $1 and step = $2 and round = $3", [run.id, run.step, run.round]);
      if (!rows.length) {
        const people = await approversFor(tx, run, policy, step);
        if (!people.length) return halt(tx, tenantId, run, `Nobody can approve "${step.name}".`);
        const due = addWorkMinutes(new Date(), step.hours * 60, policy, timezone);
        rows = [];
        for (const p of people) rows.push(...await tx.query<Approval>("insert into approval(tenant_id, run_id, step, round, approver_id, due_at) values ($1, $2, $3, $4, $5, $6) returning *", [tenantId, run.id, run.step, run.round, p, due]));
        await tx.query("update workflow_run set status = 'open', problem = '', step = $2 where id = $1", [run.id, run.step]);
        await log(tx, tenantId, run, null, "asked", { step: step.name, people });
        for (const a of rows) await askApprovers(tx, tenantId, run, a, day);
        return;
      }
      const approved = rows.filter((a) => a.status === "approved").length;
      if (step.mode === "all" ? approved < rows.length : !approved) return;
      await tx.query("update approval set status = 'void' where run_id = $1 and step = $2 and round = $3 and status = 'pending'", [run.id, run.step, run.round]);
      continue;
    }
    if (step.type === "notify") {
      const people = new Set<string>();
      for (const p of step.people) for (const m of await resolve(tx, run, policy, p)) people.add(m);
      if (!people.size) return halt(tx, tenantId, run, `Nobody to tell in "${step.name}".`);
      for (const to of people) await notify(tx, tenantId, { to, kind: "workflow_note", category: "approvals", title: fill(step.message, run), body: run.ref, link: `/approvals?id=${run.id}`, key: `run:${run.id}:${run.round}:${run.step}`, meta: { ref: run.ref } });
      await log(tx, tenantId, run, null, "notified", { step: step.name, people: [...people] });
      continue;
    }
    const owner = await actorIn(tx, tenantId, run.owner_id), [person] = await resolve(tx, run, policy, step.owner);
    if (!owner) return halt(tx, tenantId, run, "The person this workflow runs as is no longer active.");
    if (!person) return halt(tx, tenantId, run, `Nobody to assign in "${step.name}".`);
    await tx.query("savepoint workflow_step");
    try {
      const { created } = await createIn(tx, owner, { title: fill(step.title, run).slice(0, 300), owners: [person], dueDate: addDays(day, step.days), department: "", priority: step.priority }, { source: `Workflow ${run.ref}` });
      await log(tx, tenantId, run, null, "commitment", { step: step.name, ref: created[0].ref, id: created[0].id });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      await tx.query("rollback to savepoint workflow_step");
      return halt(tx, tenantId, run, `"${step.name}" could not be done: ${error.message}`);
    }
  }
  const [any] = await tx.query("select 1 from approval where run_id = $1 and round = $2 and status = 'approved' limit 1", [run.id, run.round]);
  await finish(tx, tenantId, run, any ? "approved" : "done");
  await log(tx, tenantId, run, null, "finished", {});
}

async function begin(tx: Tx, tenantId: string, w: Workflow, data: Row, requesterId: string | null, sourceKey: string | null) {
  const amount = w.amount_field ? data[w.amount_field] : null;
  const ref = await nextRef(tx, tenantId, "APR");
  const [row] = await tx.query<{ id: string }>("insert into workflow_run(tenant_id, workflow_id, ref, name, fields, steps, data, amount, currency, requester_id, source_key) values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10, $11) returning id",
    [tenantId, w.id, ref, w.name, JSON.stringify(w.fields), JSON.stringify(w.steps), JSON.stringify(data), typeof amount === "number" ? amount : null, w.currency, requesterId, sourceKey]);
  const run = await loadRun(tx, row.id);
  await log(tx, tenantId, run, requesterId, "started");
  await advance(tx, tenantId, run);
  return { id: row.id, ref };
}
async function loadRun(tx: Tx, runId: string): Promise<Run> {
  const [run] = await tx.query<Run>(`select ${runColumns} from workflow_run r join workflow w on w.id = r.workflow_id where r.id = $1 for update of r`, [runId]);
  if (!run) throw new AppError(404, "Request not found.", "not_found");
  return run;
}
function cleanForm(fields: TrackerField[], input: Record<string, unknown>, day: string): Row {
  const errors: string[] = [];
  const data = Object.fromEntries(fields.filter((f) => f.type !== "formula").map((f) => { const { value, error } = cleanValue(f, input[f.key]); if (error) errors.push(error); return [f.key, value]; }));
  if (errors.length) throw new AppError(400, errors[0], "invalid");
  return calculate(fields, [data], day)[0];
}

export const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), workflowId: id, data: z.record(z.string(), z.unknown()) }),
  z.object({ action: z.literal("resubmit"), id, data: z.record(z.string(), z.unknown()) }),
  z.object({ action: z.enum(["approve", "reject", "return"]), id, note: z.string().trim().max(2000).default("") }),
  z.object({ action: z.literal("cancel"), id }),
  z.object({ action: z.literal("retry"), id }),
]);
export function handleRequest(db: Database, actor: Actor, input: z.infer<typeof requestSchema>) {
  return withTenant(db, actor, async (tx) => {
    const me = actor.membershipId, day = await today(tx);
    if (input.action === "start") {
      const [w] = await tx.query<Workflow>("select * from workflow where id = $1 and active and trigger->>'kind' = 'request'", [input.workflowId]);
      if (!w || !insider(actor)) throw new AppError(404, "Request form not found.", "not_found");
      return begin(tx, actor.tenantId, w, cleanForm(w.fields, input.data, day), me, null);
    }
    const run = await loadRun(tx, input.id);
    const manage = runs(actor, run) && run.requester_id !== me;
    if (!(await visible(tx, actor, run, day))) throw new AppError(404, "Request not found.", "not_found");
    if (input.action === "resubmit") {
      if (run.requester_id !== me) throw new AppError(403, "Only the person who asked can change the request.", "forbidden");
      if (run.status !== "returned") throw new AppError(409, "This request was not sent back to you.", "wrong_state");
      const [w] = await tx.query<Workflow>("select * from workflow where id = $1", [run.workflow_id]);
      const data = cleanForm(run.fields, input.data, day), amount = w.amount_field ? data[w.amount_field] : null;
      // Changed facts need every approval again.
      await tx.query("update workflow_run set data = $2::jsonb, amount = $3, status = 'open', step = 0, round = round + 1 where id = $1", [run.id, JSON.stringify(data), typeof amount === "number" ? amount : null]);
      const next = await loadRun(tx, run.id);
      await log(tx, actor.tenantId, next, me, "resubmitted"); await advance(tx, actor.tenantId, next);
      return {};
    }
    if (input.action === "cancel") {
      if (run.requester_id !== me && !manage) throw new AppError(403, "Only the person who asked can cancel this.", "forbidden");
      if (!["open", "returned", "needs_attention"].includes(run.status)) throw new AppError(409, "This request is already finished.", "wrong_state");
      await finish(tx, actor.tenantId, run, "cancelled"); await log(tx, actor.tenantId, run, me, "cancelled");
      return {};
    }
    if (input.action === "retry") {
      if (!manage) throw new AppError(403, "Only someone who manages workflows, and did not make the request, can do this.", "forbidden");
      if (run.status !== "needs_attention") throw new AppError(409, "This request does not need attention.", "wrong_state");
      await log(tx, actor.tenantId, run, me, "retried"); await advance(tx, actor.tenantId, run);
      return {};
    }
    if (run.status !== "open") throw new AppError(409, "This request is not waiting for approval.", "wrong_state");
    if (run.requester_id === me) throw new AppError(403, "You cannot approve your own request.", "self_approval");
    const waiting = await tx.query<Approval>("select * from approval where run_id = $1 and step = $2 and round = $3 and status = 'pending' for update", [run.id, run.step, run.round]);
    let mine = waiting.find((a) => a.approver_id === me), delegation: string | null = null;
    for (const a of mine ? [] : waiting) {
      const d = (await delegates(tx, run, a.approver_id, day)).find((x) => x.to_id === me);
      if (d) { mine = a; delegation = d.id; break; }
    }
    if (!mine) throw new AppError(403, "This is not waiting for you.", "forbidden");
    // One person may not fill two places in the same step.
    const step = run.steps[run.step];
    if (step.type === "approval" && step.mode === "all" && (await tx.query("select 1 from approval where run_id = $1 and step = $2 and round = $3 and decided_by = $4 and status = 'approved'", [run.id, run.step, run.round, me])).length) throw new AppError(403, "You have already approved this step. A different person has to give the other approval.", "forbidden");
    if (input.action !== "approve" && input.note.length < 3) throw new AppError(400, "Say why, so they know what to do.");
    const status = { approve: "approved", reject: "rejected", return: "returned" }[input.action];
    await tx.query("update approval set status = $2, note = $3, decided_by = $4, delegation_id = $5, decided_at = now() where id = $1", [mine.id, status, input.note, me, delegation]);
    await log(tx, actor.tenantId, run, me, status, { step: step.name, note: input.note, ...(delegation && { for: mine.approver_id, delegation }) });
    if (input.action === "approve") await advance(tx, actor.tenantId, run);
    else await finish(tx, actor.tenantId, run, input.action === "reject" ? "rejected" : "returned");
    return {};
  });
}

async function visible(tx: Tx, actor: Actor, run: Run, day: string) {
  const me = actor.membershipId;
  if (run.requester_id === me || run.owner_id === me || seesAll(actor)) return true;
  const rows = await tx.query<Approval & { decided_by: string | null }>("select * from approval where run_id = $1", [run.id]);
  if (rows.some((a) => a.approver_id === me || a.decided_by === me || a.escalated_to === me)) return true;
  for (const a of rows) if (a.status === "pending" && (await delegates(tx, run, a.approver_id, day)).some((d) => d.to_id === me)) return true;
  return false;
}
export function listRequests(db: Database, actor: Actor, only?: string) {
  return withTenant(db, actor, async (tx) => {
    const me = actor.membershipId, day = await today(tx), all = seesAll(actor);
    const found = await tx.query<Run & { requester: string | null }>(
      `select ${runColumns}, r.created_at as "createdAt", r.finished_at as "finishedAt", m.display_name as requester from workflow_run r join workflow w on w.id = r.workflow_id left join membership m on m.id = r.requester_id
       where ($3::text is null or r.id = $3) and ($1 or $2 in (r.requester_id, w.owner_id) or exists (select 1 from approval a where a.run_id = r.id and ($2 in (a.approver_id, a.decided_by, a.escalated_to)
         or (a.status = 'pending' and exists (select 1 from delegation d where d.from_id = a.approver_id and d.to_id = $2 and d.revoked_at is null and $4 between d.starts_on and d.ends_on))))) order by r.created_at desc limit 1000`, [all, me, only ?? null, day]);
    const approvals = await tx.query<Approval & { approver: string }>(`select a.*, m.display_name as approver, d.display_name as "decidedBy" from approval a join membership m on m.id = a.approver_id left join membership d on d.id = a.decided_by where a.run_id = any($1::text[]) order by a.round, a.step, a.created_at`, [found.map((r) => r.id)]);
    const out = [];
    for (const r of found) {
      const rows = approvals.filter((a) => a.run_id === r.id), waiting = rows.filter((a) => a.status === "pending");
      let onBehalfOf: string | null = null, myTurn = waiting.some((a) => a.approver_id === me);
      if (!myTurn && r.requester_id !== me) for (const a of waiting) if ((await delegates(tx, r, a.approver_id, day)).some((d) => d.to_id === me)) { myTurn = true; onBehalfOf = a.approver; break; }
      // A delegate sees only what their delegation covers.
      if (!myTurn && !all && ![r.requester_id, r.owner_id].includes(me) && !rows.some((a) => [a.approver_id, (a as { decided_by?: string }).decided_by, a.escalated_to].includes(me))) continue;
      out.push({ ...r, steps: r.steps.map((s) => ({ name: s.name, type: s.type })), approvals: rows, myTurn: myTurn && r.requester_id !== me, onBehalfOf, can: { cancel: ["open", "returned", "needs_attention"].includes(r.status) && (r.requester_id === me || runs(actor, r)), retry: r.status === "needs_attention" && runs(actor, r) && r.requester_id !== me, resubmit: r.status === "returned" && r.requester_id === me } });
    }
    const history = only && out.length ? await tx.query(`select e.kind, m.display_name as actor, e.detail, e.at from record_event e left join membership m on m.id = e.actor_id where e.collection = 'workflow_run' and e.record_id = $1 order by e.id`, [only]) : [];
    return { requests: out, history };
  });
}

export const delegationSchema = z.object({
  toId: id, startsOn: z.string().refine(isDay, "Choose a start date."), endsOn: z.string().refine(isDay, "Choose an end date."), workflowIds: z.array(id).max(100).default([]),
  limitAmount: z.number().positive().max(1e15).nullable().default(null), currency: z.string().regex(/^[A-Z]{3}$/).or(z.literal("")).default(""), reason: z.string().trim().min(3, "Give a reason, such as leave or travel.").max(500),
}).refine((d) => d.endsOn >= d.startsOn, "It must end after it starts.").refine((d) => !d.limitAmount || d.currency, "Choose the currency for the limit.");
/** People can only hand over their own authority, never someone else's, and it always ends. */
export function createDelegation(db: Database, actor: Actor, input: z.infer<typeof delegationSchema>) {
  return withTenant(db, actor, async (tx) => {
    const now = await today(tx);
    if (input.toId === actor.membershipId) throw new AppError(400, "Choose someone else.");
    if (input.endsOn < now) throw new AppError(400, "The end date has passed.");
    if (input.endsOn > addDays(input.startsOn, 366)) throw new AppError(400, "A delegation can last up to one year.");
    const [to] = await tx.query<{ permissions: PermissionSet }>("select r.permissions from membership m join role r on r.key = m.role_key where m.id = $1 and m.status = 'active'", [input.toId]);
    if (!to || scopeFor(to.permissions, "users", "read") !== "all") throw new AppError(400, "Choose an active member of staff.");
    if ((await tx.query("select 1 from workflow where id = any($1::text[])", [input.workflowIds])).length !== new Set(input.workflowIds).size) throw new AppError(400, "Unknown workflow.");
    const [d] = await tx.query<{ id: string }>("insert into delegation(tenant_id, from_id, to_id, starts_on, ends_on, workflow_ids, limit_amount, currency, reason) values ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9) returning id", [actor.tenantId, actor.membershipId, input.toId, input.startsOn, input.endsOn, input.workflowIds, input.limitAmount, input.currency, input.reason]);
    await notify(tx, actor.tenantId, { to: input.toId, kind: "delegation", category: "approvals", title: `${actor.name} has asked you to approve on their behalf`, body: `From ${input.startsOn} to ${input.endsOn}.`, link: "/approvals?tab=delegation", key: `delegation:${d.id}`, meta: { due: input.endsOn, action: "Check what you can approve." } });
    return { id: d.id };
  });
}
export function revokeDelegation(db: Database, actor: Actor, delegationId: string) {
  return withTenant(db, actor, async (tx) => {
    const rows = await tx.query("update delegation set revoked_at = now(), revoked_by = $2 where id = $1 and revoked_at is null and (from_id = $2 or $3) returning id", [delegationId, actor.membershipId, can(actor.permissions, "tenant.manage")]);
    if (!rows.length) throw new AppError(404, "Delegation not found.", "not_found");
    return {};
  });
}
export function listDelegations(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => tx.query(
    `select d.id, d.from_id as "fromId", f.display_name as "from", d.to_id as "toId", t.display_name as "to", d.starts_on as "startsOn", d.ends_on as "endsOn", d.workflow_ids as "workflowIds", d.limit_amount::float8 as "limitAmount", d.currency, d.reason, d.revoked_at as "revokedAt",
       case when d.revoked_at is not null then 'ended early' when d.ends_on < $2 then 'expired' when d.starts_on > $2 then 'not started' else 'active' end as status, (select count(*)::int from approval a where a.delegation_id = d.id) as decisions
     from delegation d join membership f on f.id = d.from_id join membership t on t.id = d.to_id where $1 in (d.from_id, d.to_id) or $3 order by d.created_at desc limit 500`, [actor.membershipId, await today(tx), can(actor.permissions, "tenant.manage") || can(actor.permissions, "audit.read")]));
}

/** Starts automatic workflows, tells new delegates what is waiting, and escalates late approvals. */
export async function runFlows(tx: Tx, tenantId: string, now: Date, awake: boolean): Promise<number> {
  const { policy, timezone } = await getPolicy(tx, tenantId), day = dateIn(timezone, now);
  let sent = 0;
  for (const w of await tx.query<Workflow>("select * from workflow where active and trigger->>'kind' <> 'request'")) {
    const owner = await actorIn(tx, tenantId, w.owner_id);
    if (!owner) continue;
    if (w.trigger.kind === "schedule") {
      if (awake && nextDue({ cadence: w.trigger.cadence, due_day: w.trigger.dueDay }, day, policy) === day && !(await tx.query("select 1 from workflow_run where workflow_id = $1 and source_key = $2", [w.id, day])).length) await begin(tx, tenantId, w, {}, null, day);
      continue;
    }
    let rows: Awaited<ReturnType<typeof candidates>>;
    try { rows = await candidates(tx, owner, w.trigger); } catch (error) {
      if (!(error instanceof AppError)) throw error;
      await notify(tx, tenantId, { to: w.owner_id, kind: "workflow_problem", category: "approvals", title: `A workflow cannot run: ${w.name}`, body: error.message, link: "/approvals?tab=workflows", key: `workflow:${w.id}:${w.version}:blocked` });
      continue;
    }
    const done = new Set((await tx.query<{ source_key: string }>("select source_key from workflow_run where workflow_id = $1", [w.id])).map((r) => r.source_key));
    // Each row starts a workflow once. A large backlog is worked through over several runs.
    for (const r of rows.filter((x) => !done.has(x.key)).slice(0, 50)) await begin(tx, tenantId, w, r.data, null, r.key);
  }
  for (const a of await tx.query<Approval>("select a.* from approval a join workflow_run r on r.id = a.run_id where a.status = 'pending' and r.status = 'open'")) {
    const run = await loadRun(tx, a.run_id);
    sent += await askApprovers(tx, tenantId, run, a, day);
    if (!awake || !a.due_at || new Date(a.due_at) > now) continue;
    const step = run.steps[a.step], late = { kind: "approval_late", category: "approvals" as const, link: `/approvals?id=${run.id}`, meta: { ref: run.ref, status: "Late" } };
    if (await notify(tx, tenantId, { ...late, to: a.approver_id, title: `Approval overdue: ${run.name}`, body: run.ref, key: `approval:${a.id}:late` })) sent++;
    if (a.escalated_to || step.type !== "approval") continue;
    const [next] = (step.escalateTo ? await resolve(tx, run, policy, step.escalateTo) : [(await lineOf(tx, a.approver_id)).manager ?? policy.executiveId]).filter((m): m is string => Boolean(m) && m !== a.approver_id && m !== run.requester_id);
    if (!next) continue;
    // The senior person is told and can see it, but approval authority itself only moves by delegation.
    await tx.query("update approval set escalated_to = $2 where id = $1", [a.id, next]);
    await log(tx, tenantId, run, null, "escalated", { step: step.name, to: next });
    if (await notify(tx, tenantId, { ...late, to: next, title: `Escalated: an approval is late for ${run.name}`, body: run.ref, key: `approval:${a.id}:escalated` })) sent++;
  }
  return sent;
}
