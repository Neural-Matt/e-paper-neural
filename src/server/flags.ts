import { z } from "zod";
import type { CollectionKey } from "@/data/types";
import type { Database, Tx } from "./db";
import { lineOf, logEvent, nextRef, notify } from "./notify";
import { can, collections, scopeFor } from "./permissions";
import { getPolicy, isDay, Policy, Severity, slaDates } from "./policy";
import { inScope } from "./records";
import { Actor, AppError, withTenant } from "./tenancy";

export const flagCategories = ["For Attention", "For Action", "Decision Required", "Approval Required", "At Risk", "Blocked", "Urgent", "Critical", "Financial Exposure", "Customer Escalation",
  "Operational Failure", "Compliance Concern", "Suspected Fraud or Misconduct", "Data Quality Concern", "Confidential Concern", "Improvement Opportunity"] as const;
const alwaysConfidential: string[] = ["Suspected Fraud or Misconduct", "Confidential Concern"];

export interface Flag {
  id: string; tenant_id: string; ref: string; category: string; severity: Severity; title: string; description: string; impact: string; evidence: string; confidential: boolean; implicated: string[];
  related_collection: string | null; related_id: string | null; department: string | null; reporter_id: string; owner_id: string | null; escalate_to: string | null; status: string;
  corrective_action: string; root_cause: string; resolution: string; target_date: string | null; ack_due: string; resolve_due: string; acknowledged_at: string | null; resolved_at: string | null; closed_at: string | null; closed_by: string | null; version: number; created_at: string;
}

const long = z.string().trim().max(8000);
const reason = z.string().trim().min(3, "Give a reason.").max(2000);
const member = z.string().min(1).max(100);
export const raiseSchema = z.object({
  category: z.enum(flagCategories), severity: z.enum(["P1", "P2", "P3", "P4"]), title: z.string().trim().min(1, "Describe the issue in a few words.").max(300),
  description: long.default(""), impact: long.default(""), evidence: long.default(""), confidential: z.boolean().default(false), implicated: z.array(member).max(20).default([]),
  relatedCollection: z.string().max(50).optional(), relatedId: z.string().max(200).optional(), department: z.string().max(200).default(""), ownerId: member.nullable().default(null),
  targetDate: z.string().refine((v) => !v || isDay(v), "Choose a valid date.").default(""),
});
export const flagActionSchema = z.discriminatedUnion("action", [
  z.object({ id: member, action: z.literal("acknowledge") }),
  z.object({ id: member, action: z.literal("assign"), ownerId: member, reason }),
  z.object({ id: member, action: z.literal("severity"), severity: z.enum(["P1", "P2", "P3", "P4"]), reason }),
  z.object({ id: member, action: z.literal("update"), corrective_action: long.optional(), root_cause: z.string().trim().max(2000).optional(), target_date: z.string().refine((v) => !v || isDay(v), "Choose a valid date.").optional(), note: z.string().trim().max(2000).default("") }),
  z.object({ id: member, action: z.literal("resolve"), resolution: z.string().trim().min(3, "Say how it was resolved.").max(8000), root_cause: z.string().trim().max(2000).optional() }),
  z.object({ id: member, action: z.literal("close"), note: z.string().trim().max(2000).default("") }),
  z.object({ id: member, action: z.literal("return"), reason }),
  z.object({ id: member, action: z.literal("accept_risk"), reason }),
  z.object({ id: member, action: z.literal("reopen"), reason }),
]);

const scopeOf = (actor: Actor, mode: "read" | "write") => actor.permissions.resources.issues?.[mode] ?? "none";

/** The single rule for who can see a flag. Nobody named in a confidential report can see it, whatever their role. */
const visibleSql = `(case when f.confidential then not ($1 = any(f.implicated)) and ($1 in (f.reporter_id, coalesce(f.owner_id, ''), coalesce(f.escalate_to, '')) or $2)
  else $1 in (f.reporter_id, coalesce(f.owner_id, ''), coalesce(f.escalate_to, '')) or $3 = 'all' or ($3 = 'department' and f.department = any($4::text[])) end)`;
const visibleArgs = (actor: Actor) => [actor.membershipId, can(actor.permissions, "issues.confidential"), scopeOf(actor, "read"), actor.departments];

/** People who manage a flag: they assign, close and accept risk. Never the person resolving it. */
function handles(actor: Actor, f: Flag) {
  if (f.confidential) return f.escalate_to === actor.membershipId || can(actor.permissions, "issues.confidential");
  const scope = scopeOf(actor, "write");
  return f.escalate_to === actor.membershipId || scope === "all" || (scope === "department" && f.department !== null && actor.departments.includes(f.department));
}

const link = (id: string) => `/issues?id=${encodeURIComponent(id)}`;
/** Confidential flags are announced without saying what they are about. */
export function flagNote(f: Pick<Flag, "id" | "ref" | "title" | "severity" | "status" | "confidential">, kind: string, heading: string, action: string, key: string) {
  return {
    kind, category: "flags" as const, title: f.confidential ? `${heading}: confidential report ${f.ref}` : `${heading}: ${f.title}`, body: f.confidential ? "Open Titan to read it." : `${f.ref}, ${f.severity}.`,
    link: link(f.id), key: `flag:${f.id}:${key}`, critical: f.severity === "P1", private: f.confidential, meta: { ref: f.ref, status: f.status, priority: f.severity, action },
  };
}

async function activeAmong(tx: Tx, ids: Array<string | null | undefined>, not: string[]) {
  for (const id of ids) if (id && !not.includes(id) && (await tx.query("select 1 from membership where id = $1 and status = 'active'", [id])).length) return id;
  return null;
}
/** Active members holding the right to handle confidential reports, most senior roles first. */
async function confidentialHandlers(tx: Tx) {
  return (await tx.query<{ id: string }>(
    `select m.id from membership m join role r on r.key = m.role_key where m.status = 'active' and r.permissions->'capabilities' ? 'issues.confidential'
     order by case m.role_key when 'group_ceo' then 0 when 'ceo' then 1 when 'super_admin' then 3 else 2 end, m.created_at`)).map((r) => r.id);
}

async function route(tx: Tx, policy: Policy, input: z.infer<typeof raiseSchema>, confidential: boolean, reporter: string) {
  const out = confidential ? input.implicated : [];
  if (confidential) {
    // Falls back to the reporter's own choice only; a manager is never told automatically, because they may be involved.
    const handlers = await confidentialHandlers(tx);
    const owner = await activeAmong(tx, [input.ownerId, policy.confidentialOwnerId, ...handlers.filter((h) => h !== reporter)], out);
    return { owner, escalate: await activeAmong(tx, [policy.confidentialOwnerId, ...handlers], [...out, reporter, ...(owner ? [owner] : [])]) };
  }
  const [unit] = input.department ? await tx.query<{ head: string | null }>(
    `select coalesce(o.head_id, (select id from membership m where m.org_unit_id = o.id and m.role_key = 'head_of_department' and m.status = 'active' order by created_at limit 1)) as head from org_unit o where o.name = official_department(o.tenant_id, $1)`, [input.department]) : [];
  const owner = await activeAmong(tx, [input.ownerId, unit?.head, policy.issueOwnerId], []);
  const line = owner ? await lineOf(tx, owner) : null;
  return { owner, escalate: await activeAmong(tx, [line?.manager, line?.head, policy.executiveId], owner ? [owner] : []) };
}

export const raiseFlag = (db: Database, actor: Actor, input: z.infer<typeof raiseSchema>) => withTenant(db, actor, (tx) => raiseIn(tx, actor, input));

export async function raiseIn(tx: Tx, actor: Actor, input: z.infer<typeof raiseSchema>) {
  if (scopeOf(actor, "write") === "none") throw new AppError(403, "You do not have permission to raise issues.", "forbidden");
  const { policy, timezone } = await getPolicy(tx, actor.tenantId);
  const confidential = input.confidential || alwaysConfidential.includes(input.category);
  if (input.implicated.length && !confidential) throw new AppError(400, "Only confidential reports name the people involved.");
  if (input.ownerId && input.implicated.includes(input.ownerId)) throw new AppError(400, "Someone named in the report cannot handle it.");
  if (confidential && input.ownerId === actor.membershipId) throw new AppError(400, "Someone else has to handle a confidential report you raise.");
  if (input.implicated.includes(actor.membershipId)) throw new AppError(400, "You cannot name yourself in a report you raise.");
  if (input.relatedCollection || input.relatedId) {
    if (!collections.includes(input.relatedCollection as CollectionKey)) throw new AppError(400, "Unknown record type.");
    const [r] = await tx.query<{ owner_id: string | null; department: string | null; participants: string[] }>("select owner_id, department, participants from record where collection = $1 and id = $2 and deleted_at is null", [input.relatedCollection, input.relatedId]);
    if (!r || !inScope(actor, scopeFor(actor.permissions, input.relatedCollection as CollectionKey, "read"), r, true)) throw new AppError(404, "The related record was not found.", "not_found");
  }
  const { owner, escalate } = await route(tx, policy, input, confidential, actor.membershipId);
  // An unrouted confidential report would sit unseen, so the reporter is told instead of being given false comfort.
  if (confidential && !owner && !escalate) throw new AppError(409, "Nobody is set up to receive this confidential report without a conflict of interest. Choose a person to handle it.", "no_handler");
  const now = new Date();
  const due = slaDates(input.severity, now, policy, timezone);
  const ref = await nextRef(tx, actor.tenantId, "ISS");
  const [flag] = await tx.query<Flag>(
    `insert into flag(tenant_id, ref, category, severity, title, description, impact, evidence, confidential, implicated, related_collection, related_id, department, reporter_id, owner_id, escalate_to, target_date, ack_due, resolve_due, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[], $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) returning *`,
    [actor.tenantId, ref, input.category, input.severity, input.title, input.description, input.impact, input.evidence, confidential, input.implicated, input.relatedCollection ?? null, input.relatedId ?? null,
      input.department || null, actor.membershipId, owner, escalate, input.targetDate || null, due.ack, due.resolve, now]);
  await logEvent(tx, actor.tenantId, actor.membershipId, "flag", flag.id, "raised", { severity: input.severity });
  if (owner) await notify(tx, actor.tenantId, { to: owner, ...flagNote(flag, "flag_raised", "Issue raised", "Acknowledge the issue.", "raised") });
  if (escalate && (input.severity === "P1" || !owner)) await notify(tx, actor.tenantId, { to: escalate, ...flagNote(flag, "flag_raised", owner ? "Critical issue" : "Issue has no owner", owner ? "Make sure it is being handled." : "Assign someone to resolve it.", "raised") });
  return { id: flag.id, ref: flag.ref };
}

export function listFlags(db: Database, actor: Actor) {
  return withTenant(db, actor, async (tx) => {
    const rows = await tx.query<Flag & Record<string, unknown>>(
      `select f.*, r.display_name as reporter, o.display_name as owner, e.display_name as "escalateTo", rec.data->>'title' as related_title,
         f.status = 'raised' and f.ack_due < now() as "ackBreached", f.status not in ('resolved', 'closed', 'accepted') and f.resolve_due < now() as "resolveBreached",
         f.status not in ('resolved', 'closed', 'accepted') and f.resolve_due >= now() and now() > f.created_at + (f.resolve_due - f.created_at) * 0.75 as "nearBreach",
         exists (select 1 from record_event v where v.collection = 'flag' and v.record_id = f.id and v.kind = 'escalated') as escalated
       from flag f join membership r on r.id = f.reporter_id left join membership o on o.id = f.owner_id left join membership e on e.id = f.escalate_to
         left join record rec on rec.collection = f.related_collection and rec.id = f.related_id and rec.deleted_at is null and f.reporter_id = $1
       where ${visibleSql} order by f.created_at desc limit 5000`, visibleArgs(actor));
    return rows.map((f) => {
      const manage = handles(actor, f);
      const rest: Record<string, unknown> = { ...f, mine: { owner: f.owner_id === actor.membershipId, reporter: f.reporter_id === actor.membershipId, handler: manage } };
      delete rest.tenant_id;
      // Only handlers and the reporter see who was named.
      if (!manage && f.reporter_id !== actor.membershipId) delete rest.implicated;
      return rest;
    });
  });
}

export async function canSeeFlag(tx: Tx, actor: Actor, id: string) {
  return (await tx.query(`select 1 from flag f where ${visibleSql} and f.id = $5`, [...visibleArgs(actor), id])).length > 0;
}

async function loadFlag(tx: Tx, actor: Actor, id: string, lock = false) {
  const [f] = await tx.query<Flag>(`select f.* from flag f where ${visibleSql} and f.id = $5 ${lock ? "for update" : ""}`, [...visibleArgs(actor), id]);
  if (!f) throw new AppError(404, "Issue not found.", "not_found");
  return f;
}

export function flagHistory(db: Database, actor: Actor, id: string) {
  return withTenant(db, actor, async (tx) => {
    await loadFlag(tx, actor, id);
    return tx.query("select e.id::text as id, e.kind, m.display_name as actor, e.detail, e.at from record_event e left join membership m on m.id = e.actor_id where e.collection = 'flag' and e.record_id = $1 order by e.id desc limit 500", [id]);
  });
}

export function actOnFlag(db: Database, actor: Actor, input: z.infer<typeof flagActionSchema>) {
  return withTenant(db, actor, async (tx) => {
    const f = await loadFlag(tx, actor, input.id, true);
    const owner = f.owner_id === actor.membershipId, handler = handles(actor, f);
    const need = (ok: boolean, message: string) => { if (!ok) throw new AppError(403, message, "forbidden"); };
    const open = ["raised", "acknowledged", "in_progress"].includes(f.status);
    const wrong = () => { throw new AppError(409, "This issue has moved on. Refresh to see its current status.", "wrong_state"); };
    const set = (sql: string, ...args: unknown[]) => tx.query(`update flag set ${sql}, version = version + 1, updated_at = now() where id = $1`, [f.id, ...args]);
    const log = (kind: string, detail: Record<string, unknown> = {}) => logEvent(tx, actor.tenantId, actor.membershipId, "flag", f.id, kind, detail);
    const tell = async (to: Array<string | null>, kind: string, heading: string, action: string) => {
      for (const id of new Set(to)) if (id && id !== actor.membershipId && !f.implicated.includes(id)) await notify(tx, actor.tenantId, { to: id, ...flagNote(f, kind, heading, action, `${kind}:${Date.now()}`) });
    };
    const ack = "acknowledged_at = coalesce(acknowledged_at, now())";
    switch (input.action) {
      case "acknowledge":
        need(owner || handler, "Only the person resolving this can acknowledge it.");
        if (f.status !== "raised") wrong();
        await set(`status = 'acknowledged', ${ack}`);
        await log("acknowledged");
        await tell([f.reporter_id], "flag_acknowledged", "Acknowledged", "No action needed.");
        break;
      case "assign": {
        need(handler || owner, "You cannot assign this issue.");
        if (!open) wrong();
        if (f.implicated.includes(input.ownerId)) throw new AppError(400, "Someone named in the report cannot handle it.");
        if (!(await activeAmong(tx, [input.ownerId], []))) throw new AppError(400, "Choose an active member.");
        const line = await lineOf(tx, input.ownerId);
        const { policy } = await getPolicy(tx, actor.tenantId);
        const escalate = f.confidential
          ? await activeAmong(tx, [f.escalate_to, ...(await confidentialHandlers(tx))], [...f.implicated, input.ownerId, f.reporter_id])
          : await activeAmong(tx, [line.manager, line.head, policy.executiveId, f.escalate_to], [input.ownerId]);
        await set("owner_id = $2, escalate_to = $3, status = 'raised', acknowledged_at = null", input.ownerId, escalate);
        // The clock keeps running from when the issue was raised: passing it on does not buy time.
        const [person] = await tx.query<{ name: string }>("select display_name as name from membership where id = $1", [input.ownerId]);
        await log("assigned", { to: person.name, reason: input.reason });
        await tell([input.ownerId], "flag_assigned", "Issue assigned to you", "Acknowledge the issue.");
        break;
      }
      case "severity": {
        need(handler, "Only someone managing this issue can change its severity.");
        if (!open) wrong();
        const { policy, timezone } = await getPolicy(tx, actor.tenantId);
        const due = slaDates(input.severity, new Date(f.created_at), policy, timezone);
        await set("severity = $2, ack_due = $3, resolve_due = $4", input.severity, due.ack, due.resolve);
        await log("severity", { from: f.severity, to: input.severity, reason: input.reason });
        f.severity = input.severity;
        await tell([f.owner_id], "flag_severity", `Severity changed to ${input.severity}`, "Check the new deadline.");
        break;
      }
      case "update":
        need(owner || handler, "You cannot update this issue.");
        if (!open) wrong();
        await set(`status = 'in_progress', ${ack}, corrective_action = coalesce($2, corrective_action), root_cause = coalesce($3, root_cause), target_date = coalesce($4, target_date)`, input.corrective_action ?? null, input.root_cause ?? null, input.target_date ?? null);
        await log("updated", { note: input.note, fields: Object.keys(input).filter((k) => !["id", "action", "note"].includes(k)) });
        break;
      case "resolve":
        need(owner || handler, "Only the person resolving this can mark it resolved.");
        if (!open) wrong();
        await set(`status = 'resolved', ${ack}, resolved_at = now(), resolution = $2, root_cause = coalesce($3, root_cause)`, input.resolution, input.root_cause ?? null);
        await log("resolved");
        await tell([f.reporter_id, f.escalate_to], "flag_resolved", "Resolved, please check", "Confirm it is fixed, or send it back.");
        break;
      case "close":
        if (f.status !== "resolved") wrong();
        need(!owner && (handler || f.reporter_id === actor.membershipId), "Someone other than the person who resolved it must close it.");
        await set("status = 'closed', closed_at = now(), closed_by = $2", actor.membershipId);
        await log("closed", { note: input.note });
        await tell([f.owner_id, f.reporter_id], "flag_closed", "Closed", "No action needed.");
        break;
      case "return":
        if (f.status !== "resolved") wrong();
        need(!owner && (handler || f.reporter_id === actor.membershipId), "You cannot send this back.");
        await set("status = 'in_progress', resolved_at = null");
        await log("returned", { reason: input.reason });
        await tell([f.owner_id], "flag_returned", "Not resolved yet", "Look at it again.");
        break;
      case "accept_risk":
        need(handler && !owner, "Only someone managing this issue can accept the risk.");
        if (!open && f.status !== "resolved") wrong();
        await set("status = 'accepted', closed_at = now(), closed_by = $2, resolution = $3", actor.membershipId, input.reason);
        await log("accepted", { reason: input.reason });
        await tell([f.owner_id, f.reporter_id], "flag_closed", "Risk accepted", "No action needed.");
        break;
      case "reopen":
        if (!["closed", "accepted"].includes(f.status)) wrong();
        need(handler || f.reporter_id === actor.membershipId, "You cannot reopen this issue.");
        await set("status = 'in_progress', resolved_at = null, closed_at = null, closed_by = null");
        await log("reopened", { reason: input.reason });
        await tell([f.owner_id, f.escalate_to], "flag_reopened", "Reopened", "Look at it again.");
        break;
    }
    return {};
  });
}
